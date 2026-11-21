//! Achar o jogo no site e esvaziar a fila de registros.

use std::sync::OnceLock;

use super::store::{Action, Backloggd, Item};
use super::{Client, KEY_SESSION, Log, Page};
use crate::library::{Db, DbError, Game, Games};
use crate::metadata::{Igdb, MetadataProvider, ProviderError, score};
use crate::sys::credentials::{Credentials, KEY_IGDB_CLIENT_ID, KEY_IGDB_CLIENT_SECRET};

pub const STATE_KEY: &str = "backloggd.state";
/// O slug achado (ou "sem correspondência") vale por isso.
const STALE_SECS: i64 = 30 * 86_400;
/// Com o site "mudado", o envio só tenta de novo depois disso (a menos que a pessoa peça).
const SITE_CHANGED_RETRY_SECS: i64 = 86_400;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Outcome {
    /// Nada vencido na fila.
    Idle,
    /// `n` registros enviados.
    Sent(usize),
    /// Sem conta ou sessão vencida.
    SignIn,
    /// O jogo é achado pelo IGDB e as chaves dele faltam ou foram recusadas; a fila espera.
    NoIgdb,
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
            Outcome::NoIgdb => Some("no_igdb"),
            Outcome::SiteChanged => Some("site_changed"),
            Outcome::Idle | Outcome::Retry => None,
        }
    }
}

/// De onde veio a falha: o IGDB (achar o jogo) ou o Backloggd.
enum Fail {
    Igdb(ProviderError),
    Site(ProviderError),
}

impl From<DbError> for Fail {
    fn from(e: DbError) -> Fail {
        Fail::Site(ProviderError::Network(e.to_string()))
    }
}

fn classify(f: &Fail) -> Outcome {
    match f {
        Fail::Igdb(ProviderError::NoCredentials | ProviderError::Http(400 | 401 | 403)) => Outcome::NoIgdb,
        Fail::Igdb(_) => Outcome::Retry,
        Fail::Site(ProviderError::Http(401 | 403) | ProviderError::NoCredentials) => Outcome::SignIn,
        // Endereço ou formulário que o site não aceita mais: não passa sozinho, como o formato mudado.
        Fail::Site(ProviderError::Parse(_) | ProviderError::Http(404 | 405 | 422)) => Outcome::SiteChanged,
        Fail::Site(_) => Outcome::Retry,
    }
}

impl std::fmt::Display for Fail {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Fail::Igdb(e) => write!(f, "igdb: {e}"),
            Fail::Site(e) => write!(f, "{e}"),
        }
    }
}

pub fn set_state(db: &Db, state: &str, now: i64) {
    crate::hltb::put_state(db, STATE_KEY, state, now);
}

/// `ok`, `sign_in`, `no_igdb` ou `site_changed` (e desde quando).
pub fn state(db: &Db) -> (String, i64) {
    crate::hltb::get_state(db, STATE_KEY)
}

/// Envia o que está vencido na fila, um registro por vez, parando na primeira falha.
pub async fn process_queue(db: &Db, client: &Client, igdb: &Igdb, creds: &dyn Credentials, now: i64) -> Outcome {
    // Um envio por vez: "jogando" é liga/desliga no site, e dois envios juntos desligariam o que o outro ligou.
    static RUNNING: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();
    let _one = RUNNING.get_or_init(Default::default).lock().await;
    let (state, at) = state(db);
    if state == "site_changed" && now - at < SITE_CHANGED_RETRY_SECS {
        return Outcome::SiteChanged;
    }
    let due = match Backloggd::due(db, now) {
        Ok(d) if !d.is_empty() => d,
        _ => return Outcome::Idle,
    };
    if creds.get(KEY_IGDB_CLIENT_ID).is_none() || creds.get(KEY_IGDB_CLIENT_SECRET).is_none() {
        return finish(db, Outcome::NoIgdb, now);
    }
    let Some(cookie) = creds.get(KEY_SESSION) else {
        set_state(db, "sign_in", now);
        return Outcome::SignIn;
    };
    if let Err(e) = client.signed_in(&cookie).await {
        return finish(db, classify(&Fail::Site(e)), now);
    }
    let mut sent = 0;
    for item in due {
        match send(db, client, igdb, &cookie, &item, now).await {
            Ok(true) => sent += 1,
            Ok(false) => {}
            Err(f) => {
                let out = classify(&f);
                if out == Outcome::Retry {
                    log_db(Backloggd::failed(db, item.id, now));
                }
                tracing::warn!(game = item.game_id, error = %f, "backloggd: registro não enviado");
                return finish(db, out, now);
            }
        }
    }
    finish(db, Outcome::Sent(sent), now)
}

/// Um registro: acha o jogo, lê o que a conta já tem, escreve só o que falta e confere. `Ok(false)`: o jogo saiu
/// da biblioteca ou não tem correspondência segura, e o registro é descartado.
async fn send(db: &Db, client: &Client, igdb: &Igdb, cookie: &str, item: &Item, now: i64) -> Result<bool, Fail> {
    let found = match Games::get(db, item.game_id)? {
        Some(game) => resolve(db, client, igdb, cookie, &game, now).await?,
        None => None,
    };
    let Some((slug, page)) = found else {
        log_db(Backloggd::done(db, item));
        return Ok(false);
    };
    let site = Fail::Site;
    let before = client.logs(cookie, &slug, &page).await.map_err(site)?;
    let ok: fn(&Log) -> bool = match item.action {
        Action::Playing => {
            if !before.is_playing {
                client.log(cookie, &slug, &page, "playing").await.map_err(site)?;
            }
            |l| l.is_playing
        }
        Action::Played(status) => {
            if !before.is_play {
                client.log(cookie, &slug, &page, "play").await.map_err(site)?;
            }
            client.set_status(cookie, &slug, &page, status).await.map_err(site)?;
            |l| l.is_play
        }
    };
    let after = client.logs(cookie, &slug, &page).await.map_err(site)?;
    if !ok(&after) {
        // Escreveu e o site não mostra: o formato mudou. Descarta para nunca ligar e desligar de novo a cada dia.
        log_db(Backloggd::done(db, item));
        return Err(site(ProviderError::Parse("o registro não apareceu na conta".into())));
    }
    log_db(Backloggd::done(db, item));
    Ok(true)
}

/// O slug e a página do jogo. Achado pelo IGDB (loja, senão nome com correspondência segura), conferido no site
/// pelo nome; guardado por 30 dias, inclusive "sem correspondência".
async fn resolve(
    db: &Db,
    client: &Client,
    igdb: &Igdb,
    cookie: &str,
    game: &Game,
    now: i64,
) -> Result<Option<(String, Page)>, Fail> {
    let none = |db: &Db| Backloggd::save_link(db, game.id, "", now).map(|_| None).map_err(Fail::from);
    if let Some((slug, at)) = Backloggd::link(db, game.id)?
        && now - at < STALE_SECS
    {
        if slug.is_empty() {
            return Ok(None);
        }
        // O site tirou a página: sem correspondência por 30 dias, em vez de tentar para sempre.
        return match client.game_page(cookie, &slug).await {
            Err(ProviderError::Http(404)) => none(db),
            r => Ok(Some((slug, r.map_err(Fail::Site)?))),
        };
    }
    let search = crate::platform::search_game(game);
    let cands = igdb.find(&search).await.map_err(Fail::Igdb)?;
    let Some(c) = crate::hltb::pick(cands) else { return none(db) };
    let id = c.provider_id.parse().map_err(|_| Fail::Igdb(ProviderError::Parse("id do IGDB inválido".into())))?;
    let Some(slug) = igdb.slug(id).await.map_err(Fail::Igdb)? else { return none(db) };
    let page = match client.game_page(cookie, &slug).await {
        Err(ProviderError::Http(404)) => return none(db),
        r => r.map_err(Fail::Site)?,
    };
    // Os dois nomes vêm do IGDB: só nome igual (sem pontuação e caixa). "Hades II" passaria num limite de 0,9.
    if score(&c.name, &page.name) < 1.0 {
        return none(db);
    }
    Backloggd::save_link(db, game.id, &slug, now)?;
    Ok(Some((slug, page)))
}

/// Erro do banco depois de o site já ter recebido: não desfaz o envio, só fica no log.
fn log_db(r: Result<(), DbError>) {
    if let Err(e) = r {
        tracing::warn!(error = %e, "backloggd: fila não atualizada");
    }
}

fn finish(db: &Db, out: Outcome, now: i64) -> Outcome {
    if let Some(s) = out.state() {
        set_state(db, s, now);
    }
    out
}
