//! Busca dos tempos de um jogo e esvaziamento da fila de sessões.

use super::store::Hltb;
use super::{Client, KEY_SESSION, Times};
use crate::library::{Db, Game, Settings};
use crate::metadata::{Candidate, Decision, ProviderError, decide, score};
use crate::sys::credentials::Credentials;

pub const STATE_KEY: &str = "hltb.state";
const STATE_AT_KEY: &str = "hltb.state_at";
/// Os tempos de um jogo são buscados de novo depois disso.
const STALE_SECS: i64 = 30 * 86_400;
/// Com o site "mudado", o envio só tenta de novo depois disso (a menos que a pessoa peça).
const SITE_CHANGED_RETRY_SECS: i64 = 86_400;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Outcome {
    /// Nada vencido na fila.
    Idle,
    /// Sessões de `n` jogos enviadas.
    Sent(usize),
    /// Sem conta ou sessão vencida.
    SignIn,
    /// O site respondeu algo que o Prisma não entende; a fila ficou parada.
    SiteChanged,
    /// Falha passageira (rede, limite de uso); a fila tenta de novo mais tarde.
    Retry,
}

impl Outcome {
    fn state(self) -> Option<&'static str> {
        match self {
            Outcome::Sent(_) => Some("ok"),
            Outcome::SignIn => Some("sign_in"),
            Outcome::SiteChanged => Some("site_changed"),
            Outcome::Idle | Outcome::Retry => None,
        }
    }
}

fn classify(e: &ProviderError) -> Outcome {
    match e {
        ProviderError::Http(401 | 403) | ProviderError::NoCredentials => Outcome::SignIn,
        ProviderError::Parse(_) => Outcome::SiteChanged,
        _ => Outcome::Retry,
    }
}

pub fn set_state(db: &Db, state: &str, now: i64) {
    let _ = Settings::set(db, STATE_KEY, state);
    let _ = Settings::set(db, STATE_AT_KEY, &now.to_string());
}

/// `ok`, `sign_in` ou `site_changed` (e há quanto tempo).
pub fn state(db: &Db) -> (String, i64) {
    let get = |k| Settings::get(db, k).ok().flatten();
    let state = get(STATE_KEY).unwrap_or_else(|| "ok".into());
    let at = get(STATE_AT_KEY).and_then(|s| s.parse().ok()).unwrap_or(0);
    (state, at)
}

/// Os tempos do jogo: da cópia guardada, se tem menos de 30 dias; senão do site. Só vale correspondência
/// segura (`decide` = `Apply`); sem ela `None`, lembrado para não buscar a cada abertura. Falha de rede ou do
/// site não grava nada.
pub async fn lookup(db: &Db, client: &Client, game: &Game, now: i64) -> Result<Option<Times>, ProviderError> {
    if let Some(row) = Hltb::row(db, game.id).map_err(|e| ProviderError::Network(e.to_string()))?
        && now - row.fetched_at < STALE_SECS
    {
        return Ok((row.hltb_id > 0).then_some(row));
    }
    let hits = client.search(&game.name).await?;
    let cands: Vec<Candidate> = hits
        .iter()
        .map(|h| Candidate {
            provider: "hltb",
            provider_id: h.game_id.to_string(),
            name: h.game_name.clone(),
            year: (h.release_world > 0).then_some(h.release_world),
            cover_url: None,
            confidence: score(&game.name, &h.game_name).max(score(&game.name, &h.game_alias)),
        })
        .collect();
    let save = |r: Result<(), crate::library::DbError>| r.map_err(|e| ProviderError::Network(e.to_string()));
    // Um único nome idêntico basta, mesmo com continuação parecida na lista ("Hades" e "Hades II"), que o
    // `decide` genérico deixaria para confirmar. Dois idênticos (remake com o mesmo nome) continuam sem resposta.
    let only_exact = {
        let mut it = cands.iter().filter(|c| c.confidence >= 1.0);
        match (it.next(), it.next()) {
            (Some(c), None) => Some(c.clone()),
            _ => None,
        }
    };
    let decision = only_exact.map(Decision::Apply).unwrap_or_else(|| decide(cands));
    match decision {
        Decision::Apply(c) => {
            let h = hits.iter().find(|h| h.game_id.to_string() == c.provider_id).ok_or_else(|| {
                ProviderError::Parse("resultado escolhido sumiu da lista".into())
            })?;
            let t = Times {
                hltb_id: h.game_id,
                name: h.game_name.clone(),
                main: h.comp_main,
                plus: h.comp_plus,
                full: h.comp_100,
                all: h.comp_all,
                fetched_at: now,
            };
            save(Hltb::save_times(db, game.id, &t))?;
            Ok(Some(t))
        }
        _ => {
            save(Hltb::save_no_match(db, game.id, now))?;
            Ok(None)
        }
    }
}

/// Envia o que está vencido na fila, um jogo por vez, parando na primeira falha.
pub async fn process_queue(db: &Db, client: &Client, creds: &dyn Credentials, now: i64) -> Outcome {
    let (state, at) = state(db);
    if state == "site_changed" && now - at < SITE_CHANGED_RETRY_SECS {
        return Outcome::SiteChanged;
    }
    let due = match Hltb::due(db, now) {
        Ok(d) if !d.is_empty() => d,
        _ => return Outcome::Idle,
    };
    let Some(cookie) = creds.get(KEY_SESSION) else {
        set_state(db, "sign_in", now);
        return Outcome::SignIn;
    };
    let user = match client.user(&cookie).await {
        Ok(u) => u,
        Err(e) => return finish(db, classify(&e), now),
    };
    let mut sent = 0;
    for q in due {
        let Some(row) = Hltb::row(db, q.game_id).ok().flatten().filter(|r| r.hltb_id > 0) else {
            // Jogo sem correspondência segura: não há onde lançar o tempo.
            let _ = Hltb::done(db, &q.sessions);
            continue;
        };
        match client.add_progress(&cookie, &user, row.hltb_id, &row.name, q.seconds).await {
            Ok(()) => {
                let _ = Hltb::done(db, &q.sessions);
                sent += 1;
            }
            Err(e) => {
                let out = classify(&e);
                if out == Outcome::Retry {
                    let _ = Hltb::failed(db, &q.sessions, now);
                }
                tracing::warn!(game = q.game_id, error = %e, "hltb: sessão não enviada");
                return finish(db, out, now);
            }
        }
    }
    finish(db, Outcome::Sent(sent), now)
}

fn finish(db: &Db, out: Outcome, now: i64) -> Outcome {
    if let Some(s) = out.state() {
        set_state(db, s, now);
    }
    out
}
