//! A parte do HLTB que `src-tauri` usa, na fachada `Core`.

use std::sync::{Arc, OnceLock};
use std::time::Duration;

use serde::Serialize;

use super::work::{self, set_state, state};
use super::{BASE_URL, Client, Hltb, KEY_SESSION, Times, cookie_candidates};
use crate::library::{Db, DbError, Sessions, Settings};
use crate::sys::credentials::Credentials;
use crate::metadata::{Http, ProviderError};
use crate::{Core, CoreError};

const ENABLED_KEY: &str = "hltb.enabled";
const USER_KEY: &str = "hltb.user_name";
const MISSES_KEY: &str = "hltb.misses_forgotten";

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

    /// Duração do jogo. Desligado ou sem correspondência segura: `None` (a página mostra o aviso certo). Busca que
    /// falhou (rede, site, limite) é erro, nunca "sem duração": nada é gravado e a próxima abertura tenta de novo;
    /// só uma cópia antiga com tempos é devolvida no lugar do erro. Site que mudou deixa o aviso nas Configurações.
    pub async fn hltb_game(&self, id: i64) -> Result<Option<Times>, CoreError> {
        if !enabled(&self.db) {
            return Ok(None);
        }
        let game = self.game(id)?;
        let now = self.clock.now();
        forget_old_misses(&self.db)?;
        match work::lookup(&self.db, &client(), &game, now).await {
            Ok(t) => Ok(t),
            Err(e) => {
                tracing::warn!(game = id, error = %e, "hltb: busca falhou");
                if matches!(e, ProviderError::Parse(_)) {
                    set_state(&self.db, "site_changed", now);
                }
                match Hltb::row(&self.db, id)?.filter(|t| t.hltb_id > 0) {
                    Some(old) => Ok(Some(old)),
                    None => Err(e.into()),
                }
            }
        }
    }

    /// Guarda a sessão do site que a pessoa abriu na janela de login (os cookies que a janela tem). Devolve o
    /// nome da conta.
    pub async fn hltb_save_login(&self, cookies: &[(String, String)]) -> Result<String, CoreError> {
        save_login(&self.db, self.credentials.as_ref(), &client(), cookies, self.clock.now()).await
    }

    /// Sai da conta: apaga o cookie. As sessões que esperavam ficam para quando a pessoa entrar de novo.
    pub fn hltb_logout(&self) -> Result<(), CoreError> {
        self.credentials.delete(KEY_SESSION).map_err(CoreError::Credentials)?;
        set_state(&self.db, "ok", self.clock.now());
        Ok(())
    }

    /// "Limpar dados do HLTB": tempos guardados e fila.
    pub fn hltb_clear(&self) -> Result<(), CoreError> {
        Ok(Hltb::clear_all(&self.db)?)
    }

    /// Fim de uma sessão: com a integração ligada e a conta entrada, a sessão entra na fila. Só banco, sem
    /// rede, para valer também na saída do launcher (que fecha as sessões abertas e sai em seguida); a busca do
    /// jogo no site fica para o envio ([`Core::hltb_flush`]). Devolve se entrou.
    pub fn hltb_session_ended(&self, game_id: i64) -> Result<bool, CoreError> {
        Ok(enqueue_last(&self.db, self.credentials.as_ref(), game_id)?)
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

/// Uma vez só: apaga os "sem correspondência" guardados por versões que escondiam a falha da busca (o HLTB passou
/// a exigir `Origin` e `Referer`), para o jogo ser buscado de novo.
pub(super) fn forget_old_misses(db: &Db) -> Result<(), DbError> {
    if Settings::get(db, MISSES_KEY)?.is_some() {
        return Ok(());
    }
    Hltb::forget_misses(db)?;
    Settings::set(db, MISSES_KEY, "1")
}

/// Põe na fila a última sessão do jogo (a que acabou de fechar), se a integração está ligada e há conta.
pub(super) fn enqueue_last(db: &Db, creds: &dyn Credentials, game_id: i64) -> Result<bool, DbError> {
    if !enabled(db) || creds.get(KEY_SESSION).is_none() {
        return Ok(false);
    }
    match Sessions::window(db, game_id, i64::MAX, 1)?.into_iter().next() {
        Some(last) => {
            // O tempo ausente não vai ao perfil, como não conta nos totais (salvo no modo "à parte").
            let afk = if Settings::get(db, "sessions.afk_mode")?.as_deref() == Some("apart") { 0 } else { last.afk_secs };
            Hltb::enqueue(db, last.id, game_id, last.seconds - afk)
        }
        None => Ok(false),
    }
}

/// Tenta os cookies do menor conjunto (só os da sessão, `hltb*`) ao maior; o primeiro que o site reconhece vai
/// ao cofre. O cookie só é guardado depois de o site confirmar de quem ele é.
pub(super) async fn save_login(
    db: &Db,
    creds: &dyn Credentials,
    client: &Client,
    cookies: &[(String, String)],
    now: i64,
) -> Result<String, CoreError> {
    let mut last = ProviderError::NoCredentials;
    for cookie in cookie_candidates(cookies, |k| k.starts_with("hltb")) {
        match client.user(&cookie).await {
            Ok(user) => {
                creds.set(KEY_SESSION, &cookie).map_err(CoreError::Credentials)?;
                Settings::set(db, USER_KEY, &user.name)?;
                set_state(db, "ok", now);
                return Ok(user.name);
            }
            Err(e) => last = e,
        }
    }
    Err(CoreError::Io(std::io::Error::other(format!("hltb: a conta não foi reconhecida ({last})"))))
}
