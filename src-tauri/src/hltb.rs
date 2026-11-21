//! How Long to Beat: comandos, janela de login e envio em segundo plano.

use std::sync::Arc;
use std::time::Duration;

use launcher_core::Core;
use launcher_core::hltb::{HltbStatus, Times};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

use crate::error::CommandError;
use crate::state::AppState;

type CmdResult<T> = Result<T, CommandError>;

const LOGIN_WINDOW: &str = "hltb-login";
const LOGIN_URL: &str = "https://howlongtobeat.com/login";
const SITE_URL: &str = "https://howlongtobeat.com/";
/// A janela de login é fechada sozinha se ninguém entrar nesse tempo.
const LOGIN_TIMEOUT_SECS: u64 = 600;
/// Tentativas de guardar a sessão depois de o site abrir a página da conta.
const LOGIN_TRIES: u32 = 3;
const FLUSH_EVERY_SECS: u64 = 3600;
/// Aviso para a interface atualizar o estado e os tempos.
const CHANGED: &str = "hltb-changed";

fn io(message: impl ToString) -> CommandError {
    CommandError { code: "io".into(), params: serde_json::json!({ "message": message.to_string() }) }
}

#[tauri::command]
pub async fn hltb_status(state: State<'_, AppState>) -> CmdResult<HltbStatus> {
    Ok(state.core.hltb_status()?)
}

#[tauri::command]
pub async fn hltb_set_enabled(app: AppHandle, state: State<'_, AppState>, on: bool) -> CmdResult<()> {
    state.core.hltb_set_enabled(on)?;
    let _ = app.emit(CHANGED, ());
    Ok(())
}

/// Tempos do jogo; `None` com a integração desligada ou sem correspondência segura.
#[tauri::command]
pub async fn hltb_game(state: State<'_, AppState>, id: i64) -> CmdResult<Option<Times>> {
    Ok(state.core.hltb_game(id).await?)
}

#[tauri::command]
pub async fn hltb_logout(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    state.core.hltb_logout()?;
    let _ = app.emit(CHANGED, ());
    Ok(())
}

#[tauri::command]
pub async fn hltb_clear(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    state.core.hltb_clear()?;
    let _ = app.emit(CHANGED, ());
    Ok(())
}

/// "Tentar de novo" (`force`) e "Enviar agora": esvazia a fila.
#[tauri::command]
pub async fn hltb_flush(app: AppHandle, state: State<'_, AppState>, force: bool) -> CmdResult<HltbStatus> {
    let status = state.core.hltb_flush(force).await?;
    let _ = app.emit(CHANGED, ());
    Ok(status)
}

/// Abre a página de login do site numa janela do launcher. A pessoa digita usuário, senha e resolve o captcha
/// lá; o Prisma só lê o cookie da sessão quando o site abre a página da conta.
#[tauri::command]
pub async fn hltb_login(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    if let Some(w) = app.get_webview_window(LOGIN_WINDOW) {
        let _ = w.set_focus();
        return Ok(());
    }
    let url = LOGIN_URL.parse().map_err(io)?;
    let win = WebviewWindowBuilder::new(&app, LOGIN_WINDOW, WebviewUrl::External(url))
        .title("How Long to Beat")
        .inner_size(520.0, 760.0)
        .build()
        .map_err(io)?;
    let core = state.core.clone();
    tauri::async_runtime::spawn(async move {
        watch_login(app, win, core).await;
    });
    Ok(())
}

async fn watch_login(app: AppHandle, win: tauri::WebviewWindow, core: Arc<Core>) {
    let mut tries = 0;
    for _ in 0..LOGIN_TIMEOUT_SECS / 2 {
        tokio::time::sleep(Duration::from_secs(2)).await;
        // Janela fechada pela pessoa: desistiu.
        let Ok(url) = win.url() else { return };
        if !url.path().starts_with("/user/") || tries >= LOGIN_TRIES {
            continue;
        }
        tries += 1;
        let Ok(site) = SITE_URL.parse() else { return };
        let Ok(cookies) = win.cookies_for_url(site) else { continue };
        let header = cookies.iter().map(|c| format!("{}={}", c.name(), c.value())).collect::<Vec<_>>().join("; ");
        match core.hltb_save_login(&header).await {
            Ok(name) => {
                tracing::info!("hltb: conta {name} ligada");
                let _ = win.close();
                let _ = app.emit(CHANGED, ());
                // Sessões que esperavam a conta saem agora.
                let _ = core.hltb_flush(false).await;
                let _ = app.emit(CHANGED, ());
                return;
            }
            Err(e) => tracing::warn!("hltb: sessão do site não aceita: {e}"),
        }
    }
    let _ = win.close();
}

/// Fim de uma sessão de jogo: entra na fila e é enviada, se a integração estiver ligada.
pub fn on_session_end(app: &AppHandle, core: Arc<Core>, game_id: i64) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = core.hltb_session_ended(game_id).await {
            tracing::warn!("hltb: sessão não enfileirada: {e}");
        }
        let _ = app.emit(CHANGED, ());
    });
}

/// Esvazia a fila de hora em hora (rede que voltou, espera vencida).
pub fn spawn_hourly_flush(app: &AppHandle, core: Arc<Core>) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(FLUSH_EVERY_SECS)).await;
            if core.hltb_flush(false).await.is_ok() {
                let _ = app.emit(CHANGED, ());
            }
        }
    });
}
