mod commands;
mod error;
mod state;
mod tray;
mod window;

use std::sync::atomic::AtomicBool;
use std::sync::{Arc, OnceLock};

use launcher_core::Core;
use launcher_core::events::{CoreEvent, EventSink};
use tauri::{Emitter, Manager, RunEvent, WindowEvent};

use state::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Precisa ser o primeiro plugin: uma segunda instância só traz a janela da primeira
        // para a frente e sai, sem abrir o banco.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            tray::show_main(app);
            if state::wants_fullscreen(&args) {
                let _ = app.emit("enter-fullscreen", ());
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let paths = state::resolve_paths(app.handle())?;
            let log_guard = launcher_core::init_logging(&paths.logs);
            // O escopo do `tauri.conf.json` é montado antes daqui, quando a pasta de mídia
            // pode ainda não existir — e aí ele fica sem o padrão canônico e bloqueia toda
            // imagem. Aqui a pasta já está no disco, então registrar de novo sempre vale.
            if let Err(e) = app
                .asset_protocol_scope()
                .allow_directory(&paths.media, true)
            {
                tracing::error!("pasta de mídia não liberada no protocolo asset: {e}");
            }

            let handle = app.handle().clone();
            // O núcleo recebe o sink ao nascer, mas o sink precisa do núcleo: preenchido depois.
            let core_cell: Arc<OnceLock<Arc<Core>>> = Arc::new(OnceLock::new());
            let sink_core = core_cell.clone();
            let return_mark = Arc::new(state::ReturnMark::default());
            let sink_mark = return_mark.clone();
            let sink: EventSink = Arc::new(move |event: CoreEvent| {
                // A janela some ao abrir o jogo; se ele não abrir, ela volta.
                // Fora do callback: ele roda com o tracker travado, e mexer na janela espera a
                // thread principal, que pode estar esperando o mesmo tracker (X ou saída).
                if matches!(event, CoreEvent::LaunchTimedOut { .. }) {
                    let handle = handle.clone();
                    tauri::async_runtime::spawn_blocking(move || tray::show_main(&handle));
                }
                // Fim do jogo: se foi o lançamento que escondeu a janela, ela volta à frente.
                if matches!(event, CoreEvent::SessionEnded { .. })
                    && sink_mark.is_set()
                    && let Some(core) = sink_core.get()
                {
                    state::spawn_return_on_session_end(
                        handle.clone(),
                        core.clone(),
                        sink_mark.clone(),
                    );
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
            // Nasce escondida (tauri.conf.json); aberta pelo Windows com `--minimized` fica na bandeja.
            if !state::wants_minimized(&std::env::args().collect::<Vec<_>>()) {
                tray::show_main(app.handle());
            }
            #[cfg(windows)]
            if let Ok(exe) = std::env::current_exe()
                && let Err(e) = launcher_core::sys::autostart::refresh(
                    &launcher_core::sys::autostart::WinAutostart,
                    &exe,
                )
            {
                tracing::warn!("abrir com o Windows: não regravou o caminho: {e}");
            }
            state::spawn_tracker_loop(core.clone());
            let refreshing = Arc::new(AtomicBool::new(false));
            let achievements_refreshing = Arc::new(AtomicBool::new(false));
            app.manage(AppState {
                core: core.clone(),
                refreshing: refreshing.clone(),
                achievements_refreshing: achievements_refreshing.clone(),
                return_mark,
                start_fullscreen: AtomicBool::new(state::wants_fullscreen(
                    &std::env::args().collect::<Vec<_>>(),
                )),
                _log_guard: log_guard,
            });
            // Spec §4: a importação roda quando o app abre.
            state::spawn_refresh(app.handle(), core, &refreshing, &achievements_refreshing);
            Ok(())
        })
        .on_window_event(|win, event| {
            // O X: com um jogo em andamento vai para a bandeja (a contagem do tempo precisa do
            // launcher vivo); fora disso vale `window.on_close` (perguntar, bandeja ou sair).
            if let WindowEvent::CloseRequested { api, .. } = event
                && let Some(action) = window::decide(win.app_handle())
            {
                api.prevent_close();
                window::apply(win.app_handle(), action);
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_games,
            commands::get_game,
            commands::refresh_library,
            commands::library_activity,
            commands::launch_game,
            commands::list_play_actions,
            commands::test_script,
            commands::measure_install_size,
            commands::cancel_measure_install_size,
            commands::quit_launcher,
            commands::hide_to_tray,
            commands::set_favorite,
            commands::set_hidden,
            commands::set_override,
            commands::get_game_edit,
            commands::save_game_edit,
            commands::list_terms,
            commands::set_art_file,
            commands::set_art_url,
            commands::remove_art,
            commands::search_art,
            commands::art_info,
            commands::fetch_metadata_preview,
            commands::open_media_folder,
            commands::open_manual,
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
            commands::list_smart_lists,
            commands::save_smart_list,
            commands::delete_smart_list,
            commands::prisma_status,
            commands::prisma_open_page,
            commands::prisma_share_invite,
            commands::prisma_save_replay,
            commands::prisma_options,
            commands::prisma_exe_candidates,
            commands::prisma_set_exe,
            commands::prisma_set,
            commands::prisma_learn_more,
            commands::get_achievements,
            commands::achievement_highlights,
            commands::refresh_achievements,
            commands::detect_stores,
            commands::download_prisma,
            commands::get_autostart,
            commands::set_autostart,
            commands::get_captures,
            commands::prepare_captures,
            commands::open_capture,
            commands::capture_preview,
            commands::start_fullscreen,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            // "Sair" na bandeja ou o fim do app: fecha as sessões abertas no último instante
            // em que o jogo foi visto.
            if let RunEvent::Exit = event
                && let Some(state) = app.try_state::<AppState>()
            {
                // Saindo: as sessões fechadas aqui não trazem a janela de volta.
                state.return_mark.clear();
                state.core.close_sessions();
                state.core.flush_db();
            }
        });
}
