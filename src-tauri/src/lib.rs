mod backloggd;
mod commands;
mod error;
mod hltb;
mod install;
mod overlay;
mod pcgw;
mod site_login;
mod social;
mod state;
mod store_login;
mod tray;
mod window;

use std::sync::atomic::AtomicBool;
use std::sync::{Arc, OnceLock};

use launcher_core::Core;
use launcher_core::events::{CoreEvent, EventSink};
use tauri::{Emitter, Manager, RunEvent, WindowEvent};

use state::AppState;

/// Um controle acabou de ligar: avisa a tela, que decide se vai para a tela cheia. Não avisa com
/// jogo rodando, com outro programa em tela cheia na frente (jogo aberto por fora, vídeo) nem com
/// o launcher fora da janela (bandeja ou minimizado).
#[cfg(windows)]
fn pad_connected(app: &tauri::AppHandle) {
    let in_window = app
        .get_webview_window(tray::MAIN_WINDOW)
        .is_some_and(|w| w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false));
    let free = app.try_state::<AppState>().is_some_and(|s| !s.core.has_active_session());
    // Com o próprio launcher na frente a pergunta não vale: maximizado, ele pode contar como tela cheia.
    use launcher_core::sys::game_window::{foreground_pid, fullscreen_app};
    let covered = foreground_pid() != Some(std::process::id()) && fullscreen_app();
    if in_window && free && !covered {
        let _ = app.emit("pad-connected", ());
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if install::before_start(&std::env::args().collect::<Vec<_>>()) {
        return;
    }
    tauri::Builder::default()
        // Precisa ser o primeiro plugin: uma segunda instância só traz a janela da primeira
        // para a frente e sai, sem abrir o banco.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            // O atalho de um jogo abre o jogo, não a janela (o link chega pelo deep link abaixo).
            if !args.iter().any(|a| launcher_core::game_menu::parse_play_link(a).is_some()) {
                tray::show_main(app);
            }
            for a in &args {
                social::open_link(app, a);
            }
            if state::wants_fullscreen(&args) {
                let _ = app.emit("enter-fullscreen", ());
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(overlay::shortcut_plugin())
        .manage(overlay::OverlayState::default())
        .setup(|app| {
            let paths = state::resolve_paths(app.handle())?;
            let log_guard = launcher_core::init_logging(&paths.logs);
            let logs = paths.logs.clone();
            for e in &state::storage(app.handle())?.resolved.errors {
                tracing::error!("pastas de dados: {e}");
            }
            // O escopo do `tauri.conf.json` é montado antes daqui, quando a pasta de mídia
            // pode ainda não existir — e aí ele fica sem o padrão canônico e bloqueia toda
            // imagem. Aqui a pasta já está no disco, então registrar de novo sempre vale.
            if let Err(e) = app
                .asset_protocol_scope()
                .allow_directory(&paths.media, true)
            {
                tracing::error!("pasta de mídia não liberada no protocolo asset: {e}");
            }

            // Controles da Sony pelo HID (pelo Bluetooth o WebView2 não os mostra na Gamepad API)
            // e o botão Guia de todos, que a Gamepad API também não mostra.
            #[cfg(windows)]
            {
                use launcher_core::sys::{guide, pad_mouse, sony_pads};
                let pads = app.handle().clone();
                let guide_events = app.handle().clone();
                let held = Arc::new(guide::GuideHeld::new(move |on| {
                    let _ = guide_events.emit("pad-guide", on);
                    overlay::on_guide(&guide_events, on);
                }));
                let xinput_pads = app.handle().clone();
                let xinput = app.handle().clone();
                guide::watch_xinput(
                    held.clone(),
                    move |id, s| {
                        let _ = xinput_pads.emit("xinput-pad", (id, s));
                    },
                    move || pad_connected(&xinput),
                );
                let sony = app.handle().clone();
                sony_pads::watch(
                    move |id, s| {
                        held.set_sony(id, s.is_some_and(|s| s.buttons[16]));
                        pad_mouse::publish(pad_mouse::SONY_KEY + id, s.map(|s| pad_mouse::Snap::from_standard(&s.buttons, s.axes)));
                        let _ = pads.emit("sony-pad", (id, s));
                    },
                    move || pad_connected(&sony),
                );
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
                match &event {
                    CoreEvent::SessionStarted { game_id } => {
                        if let Some(core) = sink_core.get() {
                            backloggd::on_session_start(&handle, core.clone(), *game_id);
                        }
                        social::on_session(&handle, Some(*game_id));
                        overlay::on_session_start(&handle, *game_id);
                    }
                    CoreEvent::SessionEnded { game_id, .. } => {
                        if let Some(core) = sink_core.get() {
                            hltb::on_session_end(&handle, core.clone(), *game_id);
                            let (core, id) = (core.clone(), *game_id);
                            tauri::async_runtime::spawn_blocking(move || core.organize_captures(id));
                        }
                        social::on_session(&handle, None);
                        overlay::on_session_end(&handle, *game_id);
                    }
                    CoreEvent::PrismaChanged { status } if status.connected => {
                        social::on_prisma_connected(&handle);
                    }
                    _ => {}
                }
                if let CoreEvent::SessionStarted { game_id }
                | CoreEvent::SessionEnded { game_id, .. }
                | CoreEvent::SessionChanged { game_id } = &event
                {
                    let _ = handle.emit("session-changed", serde_json::json!({ "gameId": game_id }));
                }
                if matches!(
                    event,
                    CoreEvent::SessionStarted { .. } | CoreEvent::SessionEnded { .. } | CoreEvent::LibraryChanged
                ) {
                    tray::refresh(&handle);
                }
                state::emit_core_event(&handle, event);
            });
            let core = match Core::new(paths, sink) {
                Ok(mut core) => {
                    core.set_pcgw_fetch(Arc::new(pcgw::WebviewFetch::new(app.handle().clone())));
                    Arc::new(core)
                }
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
            if let Ok(Some(palette)) = core.get_setting(tray::PALETTE_KEY) {
                tray::apply_palette_icon(app.handle(), &palette);
            }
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
            state::spawn_hourly_db_copy(core.clone());
            hltb::spawn_hourly_flush(app.handle(), core.clone());
            backloggd::spawn_hourly_flush(app.handle(), core.clone());
            app.manage(AppState {
                core: core.clone(),
                refreshing: Arc::default(),
                achievements_refreshing: Arc::default(),
                return_mark,
                social: Arc::default(),
                start_fullscreen: AtomicBool::new(state::wants_fullscreen(
                    &std::env::args().collect::<Vec<_>>(),
                )),
                logs,
                _log_guard: log_guard,
            });
            tray::refresh(app.handle());
            // Spec §4: a importação roda quando o app abre.
            state::spawn_rom_schedule(core.clone());
            // A varredura da abertura é pedida pela interface quando a animação termina (App.tsx).
            social::start_if_enabled(app.handle());
            social::spawn_idle_watch(app.handle());
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                // O instalador registra o esquema; aqui só cobre o modo de desenvolvimento.
                #[cfg(debug_assertions)]
                if let Err(e) = app.deep_link().register_all() {
                    tracing::warn!("esquema prisma-launcher não registrado: {e}");
                }
                let h = app.handle().clone();
                app.deep_link().on_open_url(move |ev| {
                    for u in ev.urls() {
                        social::open_link(&h, u.as_str());
                        commands::play_link(&h, u.as_str(), true);
                    }
                });
                if let Ok(Some(urls)) = app.deep_link().get_current() {
                    for u in urls {
                        social::open_link(app.handle(), u.as_str());
                        commands::play_link(app.handle(), u.as_str(), false);
                    }
                }
            }
            Ok(())
        })
        .on_window_event(|win, event| {
            // Amigos: o X só esconde; o social segue por trás.
            if win.label() == social::FRIENDS_WINDOW {
                match event {
                    WindowEvent::CloseRequested { api, .. } => {
                        api.prevent_close();
                        social::save_friends_geometry(win);
                        let _ = win.hide();
                        let _ = win.app_handle().emit("social-open-conv", Option::<String>::None);
                    }
                    WindowEvent::Destroyed => {
                        let _ = win.app_handle().emit("social-open-conv", Option::<String>::None);
                    }
                    _ => {}
                }
                return;
            }
            // A regra do X vale só para a principal; HUD, navegador e avisos fecham de verdade.
            if win.label() != tray::MAIN_WINDOW {
                return;
            }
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
            commands::get_game_pcgw,
            commands::sessions_list,
            commands::session_add,
            commands::session_edit,
            commands::session_delete,
            commands::session_events,
            commands::save_csv,
            commands::refresh_game_pcgw,
            pcgw::pcgw_verify,
            commands::refresh_library,
            commands::metadata_queue,
            commands::clear_metadata,
            commands::requeue_missing_metadata,
            commands::library_activity,
            commands::launch_game,
            overlay::overlay_close,
            overlay::overlay_current,
            overlay::overlay_browser,
            overlay::overlay_browser_go,
            overlay::overlay_browser_close,
            overlay::game_graphics_api,
            overlay::steam_restart_overlay_off,
            overlay::steam_restart_overlay_global,
            overlay::overlay_everywhere,
            overlay::set_overlay_everywhere,
            overlay::overlay_shortcut,
            overlay::set_overlay_shortcut,
            overlay::store_overlays,
            overlay::gamebar_off,
            overlay::set_gamebar_off,
            commands::list_play_actions,
            commands::launch_uses_discs,
            commands::test_script,
            commands::measure_install_size,
            commands::cancel_measure_install_size,
            commands::quit_launcher,
            commands::hide_to_tray,
            commands::tray_refresh,
            commands::set_favorite,
            commands::set_hidden,
            commands::join_games,
            commands::separate_game,
            commands::set_store_off,
            commands::set_default_store,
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
            commands::game_menu_info,
            commands::requeue_games_metadata,
            commands::open_game_folder,
            commands::open_pcgw_path,
            commands::uninstall_game,
            commands::remove_game,
            commands::ignore_game,
            commands::ignored_games,
            commands::unignore_game,
            commands::create_desktop_shortcut,
            commands::open_manual,
            commands::open_recomp_launcher,
            commands::add_manual_game,
            commands::scan_folder,
            commands::metadata_candidates,
            commands::metadata_confirm,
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
            commands::list_emulators,
            commands::save_emulator,
            commands::delete_emulator,
            commands::find_emulators,
            commands::emulator_from_exe,
            commands::emulator_icon,
            commands::emulator_defaults,
            commands::set_emulator_default,
            commands::list_rom_folders,
            commands::save_rom_folder,
            commands::delete_rom_folder,
            commands::scan_roms,
            commands::emulator_platforms,
            commands::preview_roms,
            commands::prisma_status,
            commands::prisma_reconnect,
            commands::prisma_open_page,
            commands::prisma_share_invite,
            commands::prisma_save_replay,
            commands::take_launch_conflict,
            commands::take_launch_notices,
            commands::take_launch_error,
            commands::saves_overview,
            commands::saves_slots,
            commands::saves_backup,
            commands::saves_restore,
            commands::saves_set_slot,
            commands::saves_sync,
            commands::saves_download,
            commands::saves_set_config,
            commands::saves_enable,
            commands::saves_set_game,
            commands::saves_set_emulator,
            commands::saves_backup_emulator,
            commands::saves_sync_emulator,
            commands::saves_open_prisma,
            commands::saves_open_folder,
            commands::prisma_options,
            commands::prisma_controllers,
            commands::prisma_exe_candidates,
            commands::prisma_set_exe,
            commands::prisma_pad_base,
            commands::prisma_set,
            commands::prisma_learn_more,
            commands::prisma_files_status,
            commands::prisma_files_set_active,
            commands::prisma_files_add,
            commands::prisma_files_remove,
            commands::prisma_files_download,
            commands::prisma_files_cancel,
            commands::bug_report,
            commands::get_achievements,
            commands::ra_mode,
            commands::achievement_highlights,
            commands::refresh_achievements,
            commands::store_status,
            commands::store_logout,
            commands::refresh_stores,
            commands::install_game,
            store_login::store_login,
            commands::ra_status,
            commands::ra_match,
            commands::ra_search,
            commands::ra_set_game,
            commands::detect_stores,
            commands::download_prisma,
            commands::get_autostart,
            commands::set_autostart,
            install::install_mode,
            install::set_install_mode,
            install::set_media_dir,
            install::media_space,
            install::metadata_scope_counts,
            install::fetch_game_metadata,
            commands::get_captures,
            commands::prepare_captures,
            commands::open_capture,
            commands::capture_preview,
            commands::start_fullscreen,
            hltb::hltb_status,
            hltb::hltb_set_enabled,
            hltb::hltb_game,
            hltb::hltb_login,
            hltb::hltb_logout,
            hltb::hltb_clear,
            hltb::hltb_flush,
            backloggd::backloggd_status,
            backloggd::backloggd_set_enabled,
            backloggd::backloggd_game,
            backloggd::backloggd_login,
            backloggd::backloggd_logout,
            backloggd::backloggd_clear,
            backloggd::backloggd_flush,
            backloggd::backloggd_mark,
            social::social_status,
            social::social_enable,
            social::social_disable,
            social::social_my_code,
            social::social_reconnect,
            social::social_peer_addrs,
            social::social_set_peer_addrs,
            social::social_add,
            social::social_answer,
            social::social_remove,
            social::social_block,
            social::social_friends,
            social::social_presence,
            social::social_conversations,
            social::social_messages,
            social::social_send,
            social::social_typing,
            social::social_create_group,
            social::social_invite_group,
            social::social_answer_group,
            social::social_remove_from_group,
            social::social_leave_group,
            social::social_invite_prisma,
            social::social_open_invite,
            social::social_share_files,
            social::social_download_file,
            social::social_request_stream,
            social::social_reply_stream_request,
            social::social_take_link,
            social::social_notices,
            social::social_notice,
            social::social_notice_open,
            social::social_notice_action,
            social::social_open_friends,
            social::social_show_main,
            social::social_input_activity,
            social::social_settings_get,
            social::social_settings_set,
            social::social_voice_join,
            social::social_voice_leave,
            social::social_voice_mute,
            social::social_voice_deafen,
            social::social_voice_set_volume,
            social::social_voice_set_peer_muted,
            social::social_voice_set_master_volume,
            social::social_voice_set_mic_gain,
            social::social_ptt_typing,
            social::social_audio_devices,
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
                // Saindo com a tela cheia aberta: o controle volta ao perfil de antes.
                let _ = state.core.prisma_pad_base(false);
                state.core.close_sessions();
                state.core.flush_db();
            }
        });
}
