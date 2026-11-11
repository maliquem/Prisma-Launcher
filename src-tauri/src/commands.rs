use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use launcher_core::library::{Collection, Game};
use launcher_core::metadata::Candidate;
use launcher_core::{CoreError, GameDetail};
use tauri::{AppHandle, State};

use crate::error::CommandError;
use crate::state::AppState;
use crate::tray;

type CmdResult<T> = Result<T, CommandError>;

/// Solta a marca de "atualizando" mesmo se a tarefa falhar no meio.
struct RefreshGuard(Arc<AtomicBool>);

impl Drop for RefreshGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

#[tauri::command]
pub async fn list_games(state: State<'_, AppState>) -> CmdResult<Vec<Game>> {
    Ok(state.core.list_games()?)
}

#[tauri::command]
pub async fn get_game(state: State<'_, AppState>, id: i64) -> CmdResult<GameDetail> {
    Ok(state.core.game_detail(id)?)
}

/// Devolve na hora; importa as fontes e depois busca metadados em segundo plano,
/// avisando pelo evento `core-event`. Chamadas durante uma atualização em curso não fazem nada.
#[tauri::command]
pub async fn refresh_library(state: State<'_, AppState>) -> CmdResult<()> {
    if state.refreshing.swap(true, Ordering::SeqCst) {
        return Ok(());
    }
    let guard = RefreshGuard(state.refreshing.clone());
    let core = state.core.clone();
    tauri::async_runtime::spawn(async move {
        let _guard = guard;
        let importer = core.clone();
        if let Err(e) =
            tauri::async_runtime::spawn_blocking(move || importer.import_library()).await
        {
            tracing::error!("import task failed: {e}");
            return;
        }
        core.process_metadata().await;
    });
    Ok(())
}

#[tauri::command]
pub async fn launch_game(app: AppHandle, state: State<'_, AppState>, id: i64) -> CmdResult<()> {
    state.core.launch_game(id)?;
    // Padrão "true": só um valor explícito diferente mantém a janela aberta.
    let on_launch = state.core.get_setting("tray.on_launch").ok().flatten();
    if on_launch.as_deref().unwrap_or("true") == "true" {
        tray::hide_main(&app);
    }
    Ok(())
}

#[tauri::command]
pub async fn set_favorite(state: State<'_, AppState>, id: i64, on: bool) -> CmdResult<()> {
    Ok(state.core.set_favorite(id, on)?)
}

#[tauri::command]
pub async fn set_hidden(state: State<'_, AppState>, id: i64, on: bool) -> CmdResult<()> {
    Ok(state.core.set_hidden(id, on)?)
}

#[tauri::command]
pub async fn set_override(
    state: State<'_, AppState>,
    id: i64,
    key: String,
    value: Option<String>,
) -> CmdResult<()> {
    Ok(state.core.set_override(id, &key, value.as_deref())?)
}

#[tauri::command]
pub async fn add_manual_game(
    state: State<'_, AppState>,
    exe: String,
    name: Option<String>,
) -> CmdResult<i64> {
    Ok(state.core.add_manual_game(&PathBuf::from(exe), name)?)
}

#[tauri::command]
pub async fn scan_folder(state: State<'_, AppState>, path: String) -> CmdResult<Vec<String>> {
    let core = state.core.clone();
    let found =
        tauri::async_runtime::spawn_blocking(move || core.scan_folder(&PathBuf::from(path)))
            .await
            .map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))??;
    Ok(found.into_iter().map(|p| p.to_string_lossy().into_owned()).collect())
}

#[tauri::command]
pub async fn metadata_candidates(
    state: State<'_, AppState>,
    id: i64,
) -> CmdResult<Vec<Candidate>> {
    Ok(state.core.metadata_candidates(id).await?)
}

#[tauri::command]
pub async fn choose_candidate(
    state: State<'_, AppState>,
    id: i64,
    provider: String,
    provider_id: String,
) -> CmdResult<()> {
    Ok(state.core.choose_candidate(id, &provider, &provider_id).await?)
}

#[tauri::command]
pub async fn set_credential(
    state: State<'_, AppState>,
    key: String,
    value: String,
) -> CmdResult<()> {
    Ok(state.core.set_credential(&key, &value)?)
}

#[tauri::command]
pub async fn clear_credential(state: State<'_, AppState>, key: String) -> CmdResult<()> {
    Ok(state.core.clear_credential(&key)?)
}

/// Só diz se a chave existe; o valor nunca sai do cofre.
#[tauri::command]
pub async fn has_credential(state: State<'_, AppState>, key: String) -> CmdResult<bool> {
    Ok(state.core.has_credential(&key)?)
}

#[tauri::command]
pub async fn get_setting(state: State<'_, AppState>, key: String) -> CmdResult<Option<String>> {
    Ok(state.core.get_setting(&key)?)
}

#[tauri::command]
pub async fn set_setting(state: State<'_, AppState>, key: String, value: String) -> CmdResult<()> {
    Ok(state.core.set_setting(&key, &value)?)
}

#[tauri::command]
pub async fn tag_game(state: State<'_, AppState>, id: i64, name: String) -> CmdResult<()> {
    Ok(state.core.tag_game(id, &name)?)
}

#[tauri::command]
pub async fn untag_game(state: State<'_, AppState>, id: i64, name: String) -> CmdResult<()> {
    Ok(state.core.untag_game(id, &name)?)
}

#[tauri::command]
pub async fn list_tags(state: State<'_, AppState>) -> CmdResult<Vec<String>> {
    Ok(state.core.list_tags()?)
}

#[tauri::command]
pub async fn list_collections(state: State<'_, AppState>) -> CmdResult<Vec<Collection>> {
    Ok(state.core.list_collections()?)
}

#[tauri::command]
pub async fn create_collection(state: State<'_, AppState>, name: String) -> CmdResult<i64> {
    Ok(state.core.create_collection(&name)?)
}

#[tauri::command]
pub async fn rename_collection(
    state: State<'_, AppState>,
    id: i64,
    name: String,
) -> CmdResult<()> {
    Ok(state.core.rename_collection(id, &name)?)
}

#[tauri::command]
pub async fn delete_collection(state: State<'_, AppState>, id: i64) -> CmdResult<()> {
    Ok(state.core.delete_collection(id)?)
}

#[tauri::command]
pub async fn add_to_collection(state: State<'_, AppState>, id: i64, game_id: i64) -> CmdResult<()> {
    Ok(state.core.add_to_collection(id, game_id)?)
}

#[tauri::command]
pub async fn remove_from_collection(
    state: State<'_, AppState>,
    id: i64,
    game_id: i64,
) -> CmdResult<()> {
    Ok(state.core.remove_from_collection(id, game_id)?)
}
