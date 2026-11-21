//! A parte do Backloggd que `src-tauri` usa, na fachada `Core`.

use std::sync::{Arc, OnceLock};
use std::time::Duration;

use serde::Serialize;

use super::work::{self, set_state, state};
use super::{BASE_URL, Backloggd, Client, KEY_SESSION, STATUSES};
use crate::hltb::cookie_candidates;
use crate::library::{Db, DbError, Settings};
use crate::metadata::{Http, IGDB_API_URL, IGDB_TOKEN_URL, Igdb, ProviderError};
use crate::sys::credentials::Credentials;
use crate::{Core, CoreError};

const ENABLED_KEY: &str = "backloggd.enabled";

/// O que a tela de Configurações mostra.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackloggdStatus {
    pub enabled: bool,
    /// Há sessão do site guardada (o Backloggd não diz o nome da conta sem abrir o perfil).
    pub signed_in: bool,
    /// Registros esperando para ir à conta.
    pub queued: i64,
    /// `ok`, `sign_in`, `no_igdb` ou `site_changed`.
    pub state: String,
}

/// Um cliente para o processo todo: o espaçamento entre requisições vale para todos os usos.
fn http() -> Arc<Http> {
    static HTTP: OnceLock<Arc<Http>> = OnceLock::new();
    HTTP.get_or_init(|| Arc::new(Http::new(Duration::from_millis(1_500)))).clone()
}

fn client() -> Client {
    Client::new(http(), BASE_URL)
}

fn enabled(db: &Db) -> bool {
    Settings::get(db, ENABLED_KEY).ok().flatten().as_deref() == Some("1")
}

impl Core {
    pub fn backloggd_status(&self) -> Result<BackloggdStatus, CoreError> {
        Ok(BackloggdStatus {
            enabled: enabled(&self.db),
            signed_in: self.credentials.get(KEY_SESSION).is_some(),
            queued: Backloggd::len(&self.db)?,
            state: state(&self.db).0,
        })
    }

    pub fn backloggd_set_enabled(&self, on: bool) -> Result<(), CoreError> {
        Settings::set(&self.db, ENABLED_KEY, if on { "1" } else { "0" })?;
        Ok(())
    }

    /// O slug do jogo no site, se já foi achado (só banco, sem rede): a página do jogo mostra "Abrir no Backloggd".
    pub fn backloggd_game(&self, id: i64) -> Result<Option<String>, CoreError> {
        if !enabled(&self.db) {
            return Ok(None);
        }
        Ok(Backloggd::link(&self.db, id)?.map(|(slug, _)| slug).filter(|s| !s.is_empty()))
    }

    /// Guarda a sessão do site que a pessoa abriu na janela de login (os cookies que a janela tem).
    pub async fn backloggd_save_login(&self, cookies: &[(String, String)]) -> Result<(), CoreError> {
        save_login(&self.db, self.credentials.as_ref(), &client(), cookies, self.clock.now()).await
    }

    /// Sai da conta: apaga o cookie. Os registros que esperavam ficam para quando a pessoa entrar de novo.
    pub fn backloggd_logout(&self) -> Result<(), CoreError> {
        self.credentials.delete(KEY_SESSION).map_err(CoreError::Credentials)?;
        set_state(&self.db, "ok", self.clock.now());
        Ok(())
    }

    /// "Limpar dados do Backloggd": jogos achados e fila.
    pub fn backloggd_clear(&self) -> Result<(), CoreError> {
        Ok(Backloggd::clear_all(&self.db)?)
    }

    /// Começo de uma sessão: "Jogando" entra na fila (só banco). Devolve se entrou.
    pub fn backloggd_session_started(&self, game_id: i64) -> Result<bool, CoreError> {
        Ok(enqueue_playing(&self.db, self.credentials.as_ref(), game_id)?)
    }

    /// A pessoa marcou o jogo na página dele: Jogado, Zerado, Aposentado, Na estante ou Abandonado.
    pub fn backloggd_mark(&self, game_id: i64, status: i64) -> Result<(), CoreError> {
        if !STATUSES.contains(&status) {
            return Err(CoreError::InvalidArgument(format!("status {status}")));
        }
        self.game(game_id)?;
        Backloggd::enqueue_played(&self.db, game_id, status)?;
        Ok(())
    }

    /// Envia a fila. `force` ("Tentar de novo"): libera as esperas e o estado "site mudou".
    pub async fn backloggd_flush(&self, force: bool) -> Result<BackloggdStatus, CoreError> {
        let now = self.clock.now();
        if force {
            Backloggd::retry_now(&self.db)?;
            set_state(&self.db, "ok", now);
        }
        if enabled(&self.db) {
            let igdb =
                Igdb::new(http(), self.credentials.clone(), self.clock.clone(), IGDB_TOKEN_URL, IGDB_API_URL);
            work::process_queue(&self.db, &client(), &igdb, self.credentials.as_ref(), now).await;
        }
        self.backloggd_status()
    }
}

pub(super) fn enqueue_playing(db: &Db, creds: &dyn Credentials, game_id: i64) -> Result<bool, DbError> {
    if !enabled(db) || creds.get(KEY_SESSION).is_none() {
        return Ok(false);
    }
    Backloggd::enqueue_playing(db, game_id)
}

/// Tenta os cookies do menor conjunto (só os da sessão) ao maior; o primeiro que o site aceita vai ao cofre.
pub(super) async fn save_login(
    db: &Db,
    creds: &dyn Credentials,
    client: &Client,
    cookies: &[(String, String)],
    now: i64,
) -> Result<(), CoreError> {
    let session = |k: &str| k.starts_with("_backloggd") || k.starts_with("remember_user");
    let mut last = ProviderError::NoCredentials;
    for cookie in cookie_candidates(cookies, session) {
        match client.signed_in(&cookie).await {
            Ok(()) => {
                creds.set(KEY_SESSION, &cookie).map_err(CoreError::Credentials)?;
                set_state(db, "ok", now);
                return Ok(());
            }
            Err(e) => last = e,
        }
    }
    Err(CoreError::Io(std::io::Error::other(format!("backloggd: a conta não foi reconhecida ({last})"))))
}
