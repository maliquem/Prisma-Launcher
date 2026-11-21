//! A parte do HLTB que `src-tauri` usa, na fachada `Core`.

use std::sync::{Arc, OnceLock};
use std::time::Duration;

use serde::Serialize;

use super::work::{self, set_state, state};
use super::{BASE_URL, Client, Hltb, KEY_SESSION, Times};
use crate::library::{Db, Sessions, Settings};
use crate::metadata::{Http, ProviderError};
use crate::{Core, CoreError};

const ENABLED_KEY: &str = "hltb.enabled";
const USER_KEY: &str = "hltb.user_name";

/// O que a tela de Configurações mostra.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HltbStatus {
    pub enabled: bool,
    /// Nome da conta ligada, se houver.
    pub user: Option<String>,
    /// Sessões esperando para ir ao perfil.
    pub queued: i64,
    /// `ok`, `sign_in` ou `site_changed`.
    pub state: String,
}

/// Um cliente para o processo todo: o espaçamento entre requisições vale para todos os usos.
fn client() -> Client {
    static HTTP: OnceLock<Arc<Http>> = OnceLock::new();
    let http = HTTP.get_or_init(|| Arc::new(Http::new(Duration::from_millis(1_500))));
    Client::new(http.clone(), BASE_URL)
}

fn enabled(db: &Db) -> bool {
    Settings::get(db, ENABLED_KEY).ok().flatten().as_deref() == Some("1")
}

impl Core {
    pub fn hltb_status(&self) -> Result<HltbStatus, CoreError> {
        let logged_in = self.credentials.get(KEY_SESSION).is_some();
        Ok(HltbStatus {
            enabled: enabled(&self.db),
            user: if logged_in { Settings::get(&self.db, USER_KEY)? } else { None },
            queued: Hltb::len(&self.db)?,
            state: state(&self.db).0,
        })
    }

    pub fn hltb_set_enabled(&self, on: bool) -> Result<(), CoreError> {
        Settings::set(&self.db, ENABLED_KEY, if on { "1" } else { "0" })?;
        Ok(())
    }

    /// Duração do jogo. Desligado, sem correspondência segura ou com o site fora do ar: `None`, sem erro (a
    /// página do jogo não mostra o bloco). Site que mudou deixa o aviso nas Configurações e devolve o que já
    /// estava guardado.
    pub async fn hltb_game(&self, id: i64) -> Result<Option<Times>, CoreError> {
        if !enabled(&self.db) {
            return Ok(None);
        }
        let game = self.game(id)?;
        let now = self.clock.now();
        match work::lookup(&self.db, &client(), &game, now).await {
            Ok(t) => Ok(t),
            Err(e) => {
                tracing::warn!(game = id, error = %e, "hltb: busca falhou");
                if matches!(e, ProviderError::Parse(_)) {
                    set_state(&self.db, "site_changed", now);
                }
                Ok(Hltb::row(&self.db, id)?.filter(|t| t.hltb_id > 0))
            }
        }
    }

    /// Guarda a sessão do site que a pessoa abriu na janela de login. O cookie só entra no cofre depois de o
    /// site confirmar de quem ele é. Devolve o nome da conta.
    pub async fn hltb_save_login(&self, cookie: &str) -> Result<String, CoreError> {
        let user = client()
            .user(cookie)
            .await
            .map_err(|e| CoreError::Io(std::io::Error::other(format!("hltb: {e}"))))?;
        self.credentials.set(KEY_SESSION, cookie).map_err(CoreError::Credentials)?;
        Settings::set(&self.db, USER_KEY, &user.name)?;
        set_state(&self.db, "ok", self.clock.now());
        Ok(user.name)
    }

    /// Sai da conta: apaga o cookie e as sessões que esperavam.
    pub fn hltb_logout(&self) -> Result<(), CoreError> {
        self.credentials.delete(KEY_SESSION).map_err(CoreError::Credentials)?;
        Hltb::clear_queue(&self.db)?;
        set_state(&self.db, "ok", self.clock.now());
        Ok(())
    }

    /// "Limpar dados do HLTB": tempos guardados e fila.
    pub fn hltb_clear(&self) -> Result<(), CoreError> {
        Ok(Hltb::clear_all(&self.db)?)
    }

    /// Fim de uma sessão: com a integração ligada e a conta entrada, entra na fila (se o jogo tem
    /// correspondência segura) e a fila é esvaziada.
    pub async fn hltb_session_ended(&self, game_id: i64) -> Result<(), CoreError> {
        if !enabled(&self.db) || self.credentials.get(KEY_SESSION).is_none() {
            return Ok(());
        }
        let game = self.game(game_id)?;
        let now = self.clock.now();
        // A última sessão do jogo é a que acabou de fechar.
        let Some(last) = Sessions::window(&self.db, game_id, i64::MAX, 1)?.into_iter().next() else {
            return Ok(());
        };
        if let Ok(Some(_)) = work::lookup(&self.db, &client(), &game, now).await {
            Hltb::enqueue(&self.db, last.id, game_id, last.seconds)?;
        }
        self.hltb_flush(false).await?;
        Ok(())
    }

    /// Envia a fila. `force` ("Tentar de novo"): libera as esperas e o estado "site mudou".
    pub async fn hltb_flush(&self, force: bool) -> Result<HltbStatus, CoreError> {
        let now = self.clock.now();
        if force {
            Hltb::retry_now(&self.db)?;
            set_state(&self.db, "ok", now);
        }
        if enabled(&self.db) {
            work::process_queue(&self.db, &client(), self.credentials.as_ref(), now).await;
        }
        self.hltb_status()
    }
}
