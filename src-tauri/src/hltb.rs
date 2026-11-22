//! How Long to Beat: comandos, janela de login e envio em segundo plano.

use std::sync::Arc;
use std::time::Duration;

use launcher_core::Core;
use launcher_core::hltb::{HltbStatus, Times};
use tauri::{AppHandle, Emitter, State};

use crate::error::CommandError;
use crate::site_login::{self, Site};
use crate::state::AppState;

type CmdResult<T> = Result<T, CommandError>;

const LOGIN_URL: &str = "https://howlongtobeat.com/login";
const SITE_URL: &str = "https://howlongtobeat.com/";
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

/// Tempos do jogo; `None` com a integração desligada ou sem correspondência segura; erro se a busca falhou.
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

/// Abre a página de login do site numa janela do launcher e espera a pessoa entrar. A pessoa digita usuário,
/// senha e resolve o captcha lá; o Prisma só lê os cookies quando o site abre a página da conta. Falha ao
/// guardar a sessão volta como erro para a tela avisar.
#[tauri::command]
pub async fn hltb_login(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    let core = state.core.clone();
    let site = Site {
        label: "hltb-login",
        title: "How Long to Beat",
        login_url: LOGIN_URL,
        site_url: SITE_URL,
        ready: |u| u.path().starts_with("/user/"),
    };
    let saved = site_login::run(&app, site, |cookies| {
        let core = core.clone();
        async move { core.hltb_save_login(&cookies).await.map(|_| ()).map_err(|e| e.to_string()) }
    })
    .await
    .map_err(io)?;
    if saved {
        tracing::info!("hltb: conta ligada");
        let _ = app.emit(CHANGED, ());
        // Sessões que esperavam a conta saem agora.
        let _ = core.hltb_flush(false).await;
        let _ = app.emit(CHANGED, ());
    }
    Ok(())
}

/// Fim de uma sessão de jogo: grava na fila na hora (só banco, vale também na saída do launcher) e envia em
/// segundo plano.
pub fn on_session_end(app: &AppHandle, core: Arc<Core>, game_id: i64) {
    match core.hltb_session_ended(game_id) {
        Ok(false) => return,
        Ok(true) => {}
        Err(e) => {
            tracing::warn!("hltb: sessão não enfileirada: {e}");
            return;
        }
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = core.hltb_flush(false).await;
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
