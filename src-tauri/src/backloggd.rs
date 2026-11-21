//! Backloggd: comandos, janela de login e envio em segundo plano (o mesmo jeito do How Long to Beat).

use std::sync::Arc;
use std::time::Duration;

use launcher_core::Core;
use launcher_core::backloggd::BackloggdStatus;
use tauri::{AppHandle, Emitter, State};

use crate::error::CommandError;
use crate::site_login::{self, Site};
use crate::state::AppState;

type CmdResult<T> = Result<T, CommandError>;

const LOGIN_URL: &str = "https://www.backloggd.com/users/sign_in";
const SITE_URL: &str = "https://www.backloggd.com/";
const FLUSH_EVERY_SECS: u64 = 3600;
/// Aviso para a interface atualizar o estado.
const CHANGED: &str = "backloggd-changed";

fn io(message: impl ToString) -> CommandError {
    CommandError { code: "io".into(), params: serde_json::json!({ "message": message.to_string() }) }
}

#[tauri::command]
pub async fn backloggd_status(state: State<'_, AppState>) -> CmdResult<BackloggdStatus> {
    Ok(state.core.backloggd_status()?)
}

#[tauri::command]
pub async fn backloggd_set_enabled(app: AppHandle, state: State<'_, AppState>, on: bool) -> CmdResult<()> {
    state.core.backloggd_set_enabled(on)?;
    let _ = app.emit(CHANGED, ());
    Ok(())
}

/// O slug do jogo no site, se já foi achado (para "Abrir no Backloggd").
#[tauri::command]
pub async fn backloggd_game(state: State<'_, AppState>, id: i64) -> CmdResult<Option<String>> {
    Ok(state.core.backloggd_game(id)?)
}

#[tauri::command]
pub async fn backloggd_logout(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    state.core.backloggd_logout()?;
    let _ = app.emit(CHANGED, ());
    Ok(())
}

#[tauri::command]
pub async fn backloggd_clear(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    state.core.backloggd_clear()?;
    let _ = app.emit(CHANGED, ());
    Ok(())
}

/// "Tentar de novo" (`force`): esvazia a fila.
#[tauri::command]
pub async fn backloggd_flush(app: AppHandle, state: State<'_, AppState>, force: bool) -> CmdResult<BackloggdStatus> {
    let status = state.core.backloggd_flush(force).await?;
    let _ = app.emit(CHANGED, ());
    Ok(status)
}

/// Página do jogo: a pessoa escolheu Jogado, Zerado, Aposentado, Na estante ou Abandonado. Entra na fila e sai
/// em segundo plano.
#[tauri::command]
pub async fn backloggd_mark(app: AppHandle, state: State<'_, AppState>, id: i64, status: i64) -> CmdResult<()> {
    state.core.backloggd_mark(id, status)?;
    spawn_flush(&app, state.core.clone());
    Ok(())
}

/// Abre a página de entrar do site numa janela do launcher; a pessoa digita a conta lá. O Prisma só lê os
/// cookies quando o site sai da página de entrar.
#[tauri::command]
pub async fn backloggd_login(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    let core = state.core.clone();
    let site = Site {
        label: "backloggd-login",
        title: "Backloggd",
        login_url: LOGIN_URL,
        site_url: SITE_URL,
        ready: |u| !u.path().starts_with("/users/"),
    };
    let saved = site_login::run(&app, site, |cookies| {
        let core = core.clone();
        async move { core.backloggd_save_login(&cookies).await.map_err(|e| e.to_string()) }
    })
    .await
    .map_err(io)?;
    if saved {
        tracing::info!("backloggd: conta ligada");
        let _ = app.emit(CHANGED, ());
        let _ = core.backloggd_flush(false).await;
        let _ = app.emit(CHANGED, ());
    }
    Ok(())
}

/// Começo de uma sessão: "Jogando" entra na fila na hora (só banco) e sai em segundo plano.
pub fn on_session_start(app: &AppHandle, core: Arc<Core>, game_id: i64) {
    match core.backloggd_session_started(game_id) {
        Ok(true) => spawn_flush(app, core),
        Ok(false) => {}
        Err(e) => tracing::warn!("backloggd: sessão não enfileirada: {e}"),
    }
}

fn spawn_flush(app: &AppHandle, core: Arc<Core>) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = core.backloggd_flush(false).await;
        let _ = app.emit(CHANGED, ());
    });
}

/// Esvazia a fila de hora em hora (rede que voltou, espera vencida).
pub fn spawn_hourly_flush(app: &AppHandle, core: Arc<Core>) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(FLUSH_EVERY_SECS)).await;
            if core.backloggd_flush(false).await.is_ok() {
                let _ = app.emit(CHANGED, ());
            }
        }
    });
}
