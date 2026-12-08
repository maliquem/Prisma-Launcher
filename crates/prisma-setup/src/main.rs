#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod engine;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use engine::{InstallOptions, SetupMode};
use serde::Deserialize;
use serde_json::json;
use tao::dpi::{LogicalSize, PhysicalPosition};
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder};
use tao::window::WindowBuilder;
use wry::WebViewBuilder;

enum UserEvent {
    Ipc(String),
    SendJs(String),
}

#[derive(Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
enum IpcCmd {
    Init,
    Drag,
    Minimize,
    Close,
    PickFolder {
        #[serde(rename = "currentDir")]
        current_dir: Option<String>,
    },
    CheckSpace {
        path: String,
    },
    Start {
        #[serde(rename = "targetDir")]
        target_dir: String,
        desktop: bool,
        #[serde(rename = "startMenu")]
        start_menu: bool,
        autostart: bool,
    },
    Cancel,
    Finish {
        launch: bool,
    },
}

fn main() {
    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    let window = WindowBuilder::new()
        .with_title("Prisma Launcher Setup")
        .with_inner_size(LogicalSize::new(700.0, 512.0))
        .with_decorations(false)
        .with_resizable(false)
        .with_visible(false)
        .build(&event_loop)
        .expect("failed to create setup window");

    center_on_primary_monitor(&window);

    let ipc_proxy = proxy.clone();
    let webview = WebViewBuilder::new()
        .with_html(include_str!("ui.html"))
        .with_ipc_handler(move |req| {
            let _ = ipc_proxy.send_event(UserEvent::Ipc(req.into_body()));
        })
        .build(&window)
        .expect("failed to create setup webview");

    window.set_visible(true);

    let env_state = engine::detect_environment();
    let mode: SetupMode = env_state.mode;
    let cancel_flag = Arc::new(AtomicBool::new(false));
    let running = Arc::new(AtomicBool::new(false));
    let picking = Arc::new(AtomicBool::new(false));
    let installed_dir = Arc::new(Mutex::new(PathBuf::from(&env_state.default_dir)));
    #[cfg(windows)]
    let owner_hwnd: Option<isize> = {
        use tao::platform::windows::WindowExtWindows;
        Some(window.hwnd())
    };
    #[cfg(not(windows))]
    let owner_hwnd: Option<isize> = None;

    let emit = move |payload: serde_json::Value| {
        let _ = proxy.send_event(UserEvent::SendJs(payload.to_string()));
    };

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;

        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                if running.load(Ordering::Relaxed) {
                    cancel_flag.store(true, Ordering::Relaxed);
                } else {
                    *control_flow = ControlFlow::Exit;
                }
            }
            Event::UserEvent(UserEvent::SendJs(json_str)) => {
                let script = format!("window.__setupEvent && window.__setupEvent({json_str});");
                let _ = webview.evaluate_script(&script);
            }
            Event::UserEvent(UserEvent::Ipc(raw)) => {
                let Ok(cmd) = serde_json::from_str::<IpcCmd>(&raw) else {
                    return;
                };
                match cmd {
                    IpcCmd::Init => {
                        emit(json!({ "event": "init", "data": env_state }));
                    }
                    IpcCmd::Drag => {
                        let _ = window.drag_window();
                    }
                    IpcCmd::Minimize => {
                        window.set_minimized(true);
                    }
                    IpcCmd::Close => {
                        if running.load(Ordering::Relaxed) {
                            cancel_flag.store(true, Ordering::Relaxed);
                        } else {
                            *control_flow = ControlFlow::Exit;
                        }
                    }
                    IpcCmd::PickFolder { current_dir } => {
                        if picking.swap(true, Ordering::SeqCst) {
                            return;
                        }
                        let emit_bg = emit.clone();
                        let picking_bg = Arc::clone(&picking);
                        std::thread::spawn(move || {
                            let init = current_dir.as_deref().map(PathBuf::from);
                            if let Some(picked) = engine::pick_folder(init.as_deref(), owner_hwnd) {
                                let valid = engine::validate_target_dir(&picked);
                                let free = engine::free_space(&picked);
                                emit_bg(json!({
                                    "event": "folder_picked",
                                    "path": picked.to_string_lossy(),
                                    "freeBytes": free,
                                    "valid": valid.is_ok(),
                                    "error": valid.err(),
                                }));
                            }
                            picking_bg.store(false, Ordering::SeqCst);
                        });
                    }
                    IpcCmd::CheckSpace { path } => {
                        let emit_bg = emit.clone();
                        std::thread::spawn(move || {
                            let p = PathBuf::from(&path);
                            let valid = engine::validate_target_dir(&p);
                            let free = engine::free_space(&p);
                            emit_bg(json!({
                                "event": "space_checked",
                                "path": path,
                                "freeBytes": free,
                                "valid": valid.is_ok(),
                                "error": valid.err(),
                            }));
                        });
                    }
                    IpcCmd::Start {
                        target_dir,
                        desktop,
                        start_menu,
                        autostart,
                    } => {
                        if running.swap(true, Ordering::SeqCst) {
                            return;
                        }
                        cancel_flag.store(false, Ordering::Relaxed);
                        let opts = InstallOptions {
                            target_dir: target_dir.clone(),
                            desktop,
                            start_menu,
                            autostart,
                        };
                        let cancel_bg = Arc::clone(&cancel_flag);
                        let running_bg = Arc::clone(&running);
                        let installed_bg = Arc::clone(&installed_dir);
                        let emit_bg = emit.clone();

                        std::thread::spawn(move || {
                            let target_path = PathBuf::from(&opts.target_dir);
                            match engine::default_install_dirs(&target_path) {
                                Ok(dirs) => {
                                    #[cfg(windows)]
                                    let install_sys = launcher_core::sys::install::WinInstall;
                                    #[cfg(not(windows))]
                                    let install_sys = launcher_core::sys::install::FakeInstall::default();

                                    #[cfg(windows)]
                                    let autostart_sys = launcher_core::sys::autostart::WinAutostart;
                                    #[cfg(not(windows))]
                                    let autostart_sys = launcher_core::sys::autostart::MemoryAutostart::default();

                                    engine::run_setup(
                                        &opts,
                                        mode,
                                        engine::PAYLOAD_BYTES,
                                        engine::TARGET_VERSION,
                                        &dirs,
                                        &install_sys,
                                        &autostart_sys,
                                        &cancel_bg,
                                        |ev| {
                                            if let Some(ref dir) = ev.installed_dir
                                                && let Ok(mut guard) = installed_bg.lock()
                                            {
                                                *guard = PathBuf::from(dir);
                                            }
                                            emit_bg(json!({ "event": "progress", "data": ev }));
                                        },
                                    );
                                }
                                Err(e) => {
                                    emit_bg(json!({
                                        "event": "progress",
                                        "data": {
                                            "stepIndex": 0,
                                            "percent": 0,
                                            "logLine": format!("[erro] {e}"),
                                            "logTone": "err",
                                            "canCancel": false,
                                            "done": false,
                                            "cancelled": false,
                                            "error": e.to_string(),
                                            "installedDir": null,
                                        }
                                    }));
                                }
                            }
                            running_bg.store(false, Ordering::SeqCst);
                        });
                    }
                    IpcCmd::Cancel => {
                        cancel_flag.store(true, Ordering::Relaxed);
                    }
                    IpcCmd::Finish { launch } => {
                        if launch && let Ok(dir) = installed_dir.lock() {
                            let _ = engine::launch_app(&dir);
                        }
                        *control_flow = ControlFlow::Exit;
                    }
                }
            }
            _ => {}
        }
    });
}

fn center_on_primary_monitor(window: &tao::window::Window) {
    let Some(monitor) = window.primary_monitor() else {
        return;
    };
    let mon_size = monitor.size();
    let mon_pos = monitor.position();
    let win_size = window.outer_size();
    let x = mon_pos.x + ((mon_size.width as i32 - win_size.width as i32) / 2).max(0);
    let y = mon_pos.y + ((mon_size.height as i32 - win_size.height as i32) / 2).max(0);
    window.set_outer_position(PhysicalPosition::new(x, y));
}
