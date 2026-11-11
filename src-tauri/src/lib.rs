mod commands;
mod error;
mod state;
mod tray;

use std::sync::Arc;
use std::sync::atomic::AtomicBool;

use launcher_core::Core;
use launcher_core::events::{CoreEvent, EventSink};
use tauri::{Emitter, Manager, WindowEvent};

use state::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let paths = state::resolve_paths(app.handle())?;
            let log_guard = launcher_core::init_logging(&paths.logs);

            let handle = app.handle().clone();
            let sink: EventSink = Arc::new(move |event: CoreEvent| {
                // A janela some ao abrir o jogo; se ele não abrir, ela volta.
                if matches!(event, CoreEvent::LaunchTimedOut { .. }) {
                    tray::show_main(&handle);
                }
                if let Err(e) = handle.emit("core-event", event) {
                    tracing::warn!("emitting core-event failed: {e}");
                }
            });
            let core = Arc::new(Core::new(paths, sink).inspect_err(|e| {
                tracing::error!("launcher core failed to start: {e}");
            })?);

            tray::create(app.handle())?;
            state::spawn_tracker_loop(core.clone());
            app.manage(AppState {
                core,
                refreshing: Arc::new(AtomicBool::new(false)),
                _log_guard: log_guard,
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            // Com um jogo em andamento, fechar a janela esconde o launcher em vez de sair,
            // para continuar contando o tempo de jogo.
            if let WindowEvent::CloseRequested { api, .. } = event {
                let active = window
                    .app_handle()
                    .try_state::<AppState>()
                    .is_some_and(|s| s.core.has_active_session());
                if active {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_games,
            commands::get_game,
            commands::refresh_library,
            commands::launch_game,
            commands::set_favorite,
            commands::set_hidden,
            commands::set_override,
            commands::add_manual_game,
            commands::scan_folder,
            commands::metadata_candidates,
            commands::choose_candidate,
            commands::set_credential,
            commands::clear_credential,
            commands::has_credential,
            commands::get_setting,
            commands::set_setting,
            commands::tag_game,
            commands::untag_game,
            commands::list_tags,
            commands::list_collections,
            commands::create_collection,
            commands::rename_collection,
            commands::delete_collection,
            commands::add_to_collection,
            commands::remove_from_collection,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
