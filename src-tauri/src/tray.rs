use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

use crate::state::AppState;

pub(crate) const MAIN_WINDOW: &str = "main";

/// Mostra a janela e a traz à frente. Ela deixa de estar na bandeja por causa do lançamento.
pub fn show_main(app: &AppHandle) {
    clear_return_mark(app);
    if let Some(w) = app.get_webview_window(MAIN_WINDOW) {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

pub fn hide_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(MAIN_WINDOW) {
        let _ = w.hide();
    }
}

/// Esconde ao abrir um jogo e marca que a janela volta quando a sessão acabar.
pub fn hide_for_launch(app: &AppHandle) {
    hide_main(app);
    if let Some(state) = app.try_state::<AppState>() {
        state.return_mark.set_by_launch();
    }
}

/// Esconde por escolha da usuária (o X ou o diálogo): no fim do jogo a janela não volta sozinha.
pub fn hide_by_user(app: &AppHandle) {
    clear_return_mark(app);
    hide_main(app);
}

fn clear_return_mark(app: &AppHandle) {
    if let Some(state) = app.try_state::<AppState>() {
        state.return_mark.clear();
    }
}

/// Ícone da bandeja com "Abrir" e "Sair"; clique esquerdo também abre.
pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Abrir", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Sair", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip("Prisma Launcher")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main(app),
            "quit" => {
                crate::social::save_friends_if_open(app);
                app.exit(0)
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}
