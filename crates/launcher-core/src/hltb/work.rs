//! Busca dos tempos de um jogo e esvaziamento da fila de sessões.

use std::sync::OnceLock;

use super::store::{Hltb, Pending, Queued};
use super::{Client, KEY_SESSION, Times, User, progress_secs};
use crate::library::{Db, Game, Games, Settings};
use crate::metadata::{Candidate, Decision, ProviderError, decide, score};
use crate::sys::credentials::Credentials;

pub const STATE_KEY: &str = "hltb.state";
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
    put_state(db, STATE_KEY, state, now);
}

/// `ok`, `sign_in` ou `site_changed` (e há quanto tempo).
pub fn state(db: &Db) -> (String, i64) {
    get_state(db, STATE_KEY)
}

/// Estado de uma integração nas configurações: `key` e, em `<key>_at`, desde quando.
pub(crate) fn put_state(db: &Db, key: &str, state: &str, now: i64) {
    let _ = Settings::set(db, key, state);
    let _ = Settings::set(db, &format!("{key}_at"), &now.to_string());
}

pub(crate) fn get_state(db: &Db, key: &str) -> (String, i64) {
    let get = |k: &str| Settings::get(db, k).ok().flatten();
    let state = get(key).unwrap_or_else(|| "ok".into());
    let at = get(&format!("{key}_at")).and_then(|s| s.parse().ok()).unwrap_or(0);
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
    let search = crate::platform::search_game(game);
    let hits = client.search(&search.name).await?;
    let cands: Vec<Candidate> = hits
        .iter()
        .map(|h| Candidate {
            provider: "hltb",
            provider_id: h.game_id.to_string(),
            name: h.game_name.clone(),
            year: (h.release_world > 0).then_some(h.release_world),
            cover_url: None,
            confidence: score(&search.name, &h.game_name).max(score(&search.name, &h.game_alias)),
        })
        .collect();
    let save = |r: Result<(), crate::library::DbError>| r.map_err(|e| ProviderError::Network(e.to_string()));
    match pick(cands) {
        Some(c) => {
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
        None => {
            save(Hltb::save_no_match(db, game.id, now))?;
            Ok(None)
        }
    }
}

/// A correspondência segura entre os resultados de uma busca, ou nenhuma. Um único nome idêntico basta, mesmo com
/// continuação parecida na lista ("Hades" e "Hades II"), que o `decide` genérico deixaria para confirmar. Dois
/// idênticos (remake com o mesmo nome) continuam sem resposta.
pub(crate) fn pick(cands: Vec<Candidate>) -> Option<Candidate> {
    let only_exact = {
        let mut it = cands.iter().filter(|c| c.confidence >= 1.0);
        match (it.next(), it.next()) {
            (Some(c), None) => Some(c.clone()),
            _ => None,
        }
    };
    match only_exact.map(Decision::Apply).unwrap_or_else(|| decide(cands)) {
        Decision::Apply(c) => Some(c),
        _ => None,
    }
}

/// Envia o que está vencido na fila, um jogo por vez, parando na primeira falha.
pub async fn process_queue(db: &Db, client: &Client, creds: &dyn Credentials, now: i64) -> Outcome {
    // Fim de sessão, envio de hora em hora, botão e login podem disparar juntos: um envio por vez, e quem
    // esperou encontra a fila já vazia (sem isso a mesma sessão iria duas vezes ao perfil).
    static RUNNING: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();
    let _one = RUNNING.get_or_init(Default::default).lock().await;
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
        match send_game(db, client, &cookie, &user, &q, now).await {
            Ok(true) => sent += 1,
            Ok(false) => {}
            Err(e) => {
                let out = classify(&e);
                if out == Outcome::Retry {
                    log_db(Hltb::failed(db, &q.ids(), now));
                }
                tracing::warn!(game = q.game_id, error = %e, "hltb: sessão não enviada");
                return finish(db, out, now);
            }
        }
    }
    finish(db, Outcome::Sent(sent), now)
}

/// Um jogo da fila: acha o jogo no site, lê o tempo do perfil e grava o novo total. `Ok(false)`: o jogo saiu
/// da biblioteca ou não tem correspondência segura, e as sessões são descartadas (não há onde lançá-las).
async fn send_game(
    db: &Db,
    client: &Client,
    cookie: &str,
    user: &User,
    q: &Queued,
    now: i64,
) -> Result<bool, ProviderError> {
    let db_err = |e: crate::library::DbError| ProviderError::Network(e.to_string());
    let found = match Games::get(db, q.game_id).map_err(db_err)? {
        Some(game) => lookup(db, client, &game, now).await?,
        None => None,
    };
    let Some(t) = found else {
        log_db(Hltb::done(db, &q.ids()));
        return Ok(false);
    };
    let edit = client.edit_form(cookie, user, t.hltb_id, &t.name).await?;
    let before = progress_secs(&edit)?;
    // Envio anterior com resposta duvidosa que o site gravou: o perfil já tem o total esperado, não somar de
    // novo. Folga de 59 s para o site que arredonda os segundos (toda sessão na fila tem pelo menos 60).
    let (applied, rest): (Vec<&Pending>, Vec<&Pending>) =
        q.sessions.iter().partition(|p| p.target.is_some_and(|target| before >= target - 59));
    if !applied.is_empty() {
        log_db(Hltb::done(db, &applied.iter().map(|p| p.id).collect::<Vec<_>>()));
    }
    if rest.is_empty() {
        return Ok(true);
    }
    let ids: Vec<i64> = rest.iter().map(|p| p.id).collect();
    let total = before + rest.iter().map(|p| p.seconds).sum::<i64>();
    Hltb::set_target(db, &ids, total).map_err(db_err)?;
    client.submit(cookie, user, t.hltb_id, &edit, total).await?;
    log_db(Hltb::done(db, &ids));
    Ok(true)
}

/// Erro do banco depois de o site já ter recebido: não desfaz o envio, só fica no log.
fn log_db(r: Result<(), crate::library::DbError>) {
    if let Err(e) = r {
        tracing::warn!(error = %e, "hltb: fila não atualizada");
    }
}

fn finish(db: &Db, out: Outcome, now: i64) -> Outcome {
    if let Some(s) = out.state() {
        set_state(db, s, now);
    }
    out
}
