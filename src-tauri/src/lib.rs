mod commands;
mod error;
mod state;
mod tray;

use std::sync::atomic::AtomicBool;
use std::sync::{Arc, OnceLock};

use launcher_core::Core;
use launcher_core::events::{CoreEvent, EventSink};
use tauri::{Manager, RunEvent, WindowEvent};

use state::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Precisa ser o primeiro plugin: uma segunda instância só traz a janela da primeira
        // para a frente e sai, sem abrir o banco.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            tray::show_main(app)
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let paths = state::resolve_paths(app.handle())?;
            let log_guard = launcher_core::init_logging(&paths.logs);

            let handle = app.handle().clone();
            // O núcleo recebe o sink ao nascer, mas o sink precisa do núcleo: preenchido depois.
            let core_cell: Arc<OnceLock<Arc<Core>>> = Arc::new(OnceLock::new());
            let sink_core = core_cell.clone();
            let sink: EventSink = Arc::new(move |event: CoreEvent| {
                // A janela some ao abrir o jogo; se ele não abrir, ela volta.
                if matches!(event, CoreEvent::LaunchTimedOut { .. }) {
                    tray::show_main(&handle);
                }
                if let (Some(work), Some(core)) = (state::follow_up(&event), sink_core.get()) {
                    state::spawn_follow_up(core.clone(), work);
                }
                state::emit_core_event(&handle, event);
            });
            let core = match Core::new(paths, sink) {
                Ok(core) => Arc::new(core),
                Err(e) => {
                    // Sem o núcleo não há o que mostrar: avisa numa caixa nativa e sai.
                    tracing::error!("launcher core failed to start: {e}");
                    error::show_startup_error(&error::startup_error_text(&e));
                    drop(log_guard);
                    std::process::exit(1);
                }
            };

            let _ = core_cell.set(core.clone());
            tray::create(app.handle())?;
            state::spawn_tracker_loop(core.clone());
            let refreshing = Arc::new(AtomicBool::new(false));
            let achievements_refreshing = Arc::new(AtomicBool::new(false));
            app.manage(AppState {
                core: core.clone(),
                refreshing: refreshing.clone(),
                achievements_refreshing: achievements_refreshing.clone(),
                _log_guard: log_guard,
            });
            // Spec §4: a importação roda quando o app abre.
            state::spawn_refresh(app.handle(), core, &refreshing, &achievements_refreshing);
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
            commands::library_activity,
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
            commands::prisma_status,
            commands::prisma_open_page,
            commands::prisma_share_invite,
            commands::prisma_save_replay,
            commands::prisma_learn_more,
            commands::get_achievements,
            commands::refresh_achievements,
            commands::get_captures,
            commands::prepare_captures,
            commands::open_capture,
            commands::capture_preview,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            // "Sair" na bandeja ou o fim do app: fecha as sessões abertas no último instante
            // em que o jogo foi visto.
            if let RunEvent::Exit = event
                && let Some(state) = app.try_state::<AppState>()
            {
                state.core.close_sessions();
            }
        });
}
