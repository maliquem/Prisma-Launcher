//! Overlay dentro do jogo (Plano 11): a janela `overlay` por cima do jogo, aberta pelo toque no
//! Guia ou por `Shift+Tab` (o mesmo da Steam), e a `navegador` dentro dela.

use std::collections::HashSet;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use launcher_core::overlay::tap::TapDetector;
use launcher_core::sys::game_window;
use serde::Serialize;
use serde_json::json;
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

use crate::error::CommandError;
use crate::state::AppState;

pub const OVERLAY: &str = "overlay";
pub const BROWSER: &str = "navegador";
/// Largura da foto do jogo que vira o fundo borrado (borrada, não precisa de mais).
const SHOT_WIDTH: u32 = 960;

type CmdResult<T> = Result<T, CommandError>;

fn err(message: impl ToString) -> CommandError {
    CommandError { code: "io".into(), params: json!({ "message": message.to_string() }) }
}

struct Open {
    game_id: i64,
    hwnd: Option<isize>,
    shot: Option<String>,
}

#[derive(Default)]
struct Inner {
    tap: TapDetector,
    open: Option<Open>,
    /// Jogos em que o overlay não abriu por estarem em tela cheia exclusiva (aviso ao fechar).
    blocked: HashSet<i64>,
    shortcut: bool,
    /// Conta as aberturas: o mouse do controle de uma abertura antiga para sozinho.
    session: u64,
}

#[derive(Default)]
pub struct OverlayState(Mutex<Inner>);

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OpenPayload {
    game_id: i64,
    /// Foto do jogo para o fundo borrado; sem ela o fundo é só escurecido.
    shot: Option<String>,
}

fn inner(app: &AppHandle) -> std::sync::MutexGuard<'_, Inner> {
    app.state::<OverlayState>().inner().0.lock().unwrap_or_else(|e| e.into_inner())
}

/// Cada mudança do Guia (de `GuideHeld`): o toque abre ou fecha.
pub fn on_guide(app: &AppHandle, held: bool) {
    let tap = inner(app).tap.feed(held, Instant::now());
    if tap {
        toggle(app);
    }
}

/// Abre o overlay por cima do jogo em primeiro plano, ou pede à janela para fechar.
pub fn toggle(app: &AppHandle) {
    if inner(app).open.is_some() {
        // A janela anima e chama `overlay_close`.
        let _ = app.emit_to(OVERLAY, "overlay-close", ());
        return;
    }
    let app = app.clone();
    // Foto e janela fora da thread do controle e da principal.
    std::thread::spawn(move || open(&app));
}

fn open(app: &AppHandle) {
    let Some(state) = app.try_state::<AppState>() else { return };
    let core = state.core.clone();
    let Some((game_id, pid)) = core.running_games().into_iter().find(|(id, _)| core.overlay_on(*id)) else {
        return;
    };
    // Só por cima do jogo: com o launcher em foco o Guia é da tela cheia.
    if game_window::foreground_pid() != Some(pid) {
        return;
    }
    if game_window::exclusive_fullscreen() {
        inner(app).blocked.insert(game_id);
        tracing::info!(game = game_id, "overlay não abriu: tela cheia exclusiva");
        return;
    }
    let hwnd = game_window::main_window(&[pid]);
    let rect = hwnd.and_then(game_window::monitor_of);
    let shot = rect.and_then(|r| {
        let dir = crate::state::resolve_paths(app).ok()?.media;
        let file = dir.join("overlay-shot.jpg");
        game_window::shot(r, SHOT_WIDTH, &file).then(|| file.to_string_lossy().into_owned())
    });
    let win = match ensure_window(app) {
        Ok(w) => w,
        Err(e) => {
            tracing::warn!("overlay: janela não abriu: {e}");
            return;
        }
    };
    if let Some((x, y, w, h)) = rect {
        let _ = win.set_position(PhysicalPosition::new(x, y));
        let _ = win.set_size(PhysicalSize::new(w, h));
    }
    let session = {
        let mut i = inner(app);
        i.session += 1;
        i.open = Some(Open { game_id, hwnd, shot: shot.clone() });
        i.session
    };
    let _ = win.show();
    let _ = win.set_focus();
    let _ = app.emit_to(OVERLAY, "overlay-open", OpenPayload { game_id, shot });
    pad_mouse(app.clone(), session);
}

/// Enquanto o overlay desta abertura está aberto: analógicos viram mouse e roda (`pad_mouse`).
fn pad_mouse(app: AppHandle, session: u64) {
    use launcher_core::sys::pad_mouse::{self, Out, PadMouse};
    std::thread::spawn(move || {
        let mut m = PadMouse::default();
        let mut last = Instant::now();
        while inner(&app).session == session && inner(&app).open.is_some() {
            std::thread::sleep(Duration::from_millis(16));
            let dt = last.elapsed().as_secs_f32();
            last = Instant::now();
            let browser = app.get_webview_window(BROWSER).is_some_and(|w| w.is_focused().unwrap_or(false));
            for o in m.step(pad_mouse::current(), dt, browser) {
                match o {
                    Out::Stick(on) => {
                        let _ = app.emit_to(OVERLAY, "overlay-stick", on);
                    }
                    Out::Prev | Out::Next => {
                        if let Some(w) = app.get_webview_window(OVERLAY) {
                            let _ = w.set_focus();
                        }
                        let _ = app.emit_to(OVERLAY, "overlay-pad", if o == Out::Prev { "prev" } else { "next" });
                    }
                    Out::Back => {
                        if let Some(w) = app.get_webview_window(BROWSER) {
                            let _ = w.eval("history.back()");
                        }
                    }
                    o => pad_mouse::send(o),
                }
            }
        }
    });
}

/// Alt-Tab (ou qualquer janela de outro programa na frente): o overlay sai sem animar e sem
/// devolver o foco ao jogo, que tomaria o lugar da janela escolhida.
fn close_on_focus_loss(app: &AppHandle, win: &WebviewWindow) {
    let app = app.clone();
    win.on_window_event(move |e| {
        if !matches!(e, tauri::WindowEvent::Focused(false)) {
            return;
        }
        let app = app.clone();
        std::thread::spawn(move || {
            // O foco passa entre a janela do overlay e a do navegador: espera assentar.
            std::thread::sleep(Duration::from_millis(150));
            if inner(&app).open.is_none() || game_window::foreground_pid() == Some(std::process::id()) {
                return;
            }
            hide_all(&app);
            let _ = app.emit_to(OVERLAY, "overlay-close", ());
        });
    });
}

fn ensure_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    if let Some(w) = app.get_webview_window(OVERLAY) {
        return Ok(w);
    }
    let w = WebviewWindowBuilder::new(app, OVERLAY, WebviewUrl::App("index.html".into()))
        .title("Prisma Launcher")
        .transparent(true)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .shadow(false)
        .resizable(false)
        .visible(false)
        .build()?;
    close_on_focus_loss(app, &w);
    Ok(w)
}

fn hide_all(app: &AppHandle) -> Option<Open> {
    for label in [OVERLAY, BROWSER] {
        if let Some(w) = app.get_webview_window(label) {
            let _ = w.hide();
        }
    }
    inner(app).open.take()
}

/// O overlay aberto agora: a janela recém-criada pode perder o primeiro `overlay-open`.
#[tauri::command]
pub async fn overlay_current(app: AppHandle) -> CmdResult<Option<OpenPayload>> {
    Ok(inner(&app).open.as_ref().map(|o| OpenPayload { game_id: o.game_id, shot: o.shot.clone() }))
}

/// A janela terminou a animação de fechar: esconde e devolve o foco ao jogo.
#[tauri::command]
pub async fn overlay_close(app: AppHandle) -> CmdResult<()> {
    if let Some(Open { hwnd: Some(h), .. }) = hide_all(&app) {
        game_window::focus(h);
    }
    Ok(())
}

/// Abre (ou leva) o navegador para `url`, no retângulo do painel (pixels da tela).
#[tauri::command]
pub async fn overlay_browser(app: AppHandle, url: String, x: i32, y: i32, w: u32, h: u32) -> CmdResult<()> {
    let url = browser_url(&url).ok_or_else(|| err("endereço inválido"))?;
    let win = match app.get_webview_window(BROWSER) {
        Some(win) => {
            win.navigate(url).map_err(err)?;
            win
        }
        // Sem capacidades (o rótulo não está em `capabilities/default.json`): a página não chama o launcher.
        // Página como no computador: o controle entra pelo `pad_mouse` (cursor, rolagem, LB/RB, B).
        None => {
            let w = WebviewWindowBuilder::new(&app, BROWSER, WebviewUrl::External(url))
                .title("Navegador")
                .decorations(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .resizable(false)
                .visible(false)
                .build()
                .map_err(err)?;
            close_on_focus_loss(&app, &w);
            w
        }
    };
    win.set_position(PhysicalPosition::new(x, y)).map_err(err)?;
    win.set_size(PhysicalSize::new(w.clamp(1, 16_384), h.clamp(1, 16_384))).map_err(err)?;
    win.show().map_err(err)?;
    win.set_focus().map_err(err)?;
    Ok(())
}

/// Voltar, avançar e recarregar da página aberta.
#[tauri::command]
pub async fn overlay_browser_go(app: AppHandle, action: String) -> CmdResult<()> {
    let Some(win) = app.get_webview_window(BROWSER) else { return Ok(()) };
    let js = match action.as_str() {
        "back" => "history.back()",
        "forward" => "history.forward()",
        "reload" => "location.reload()",
        _ => return Err(err("ação desconhecida")),
    };
    win.eval(js).map_err(err)
}

#[tauri::command]
pub async fn overlay_browser_close(app: AppHandle) -> CmdResult<()> {
    if let Some(w) = app.get_webview_window(BROWSER) {
        w.close().map_err(err)?;
    }
    Ok(())
}

/// Fecha a Steam, desliga o overlay dela no jogo e abre a Steam de novo. Espera a Steam fechar.
#[tauri::command]
pub async fn steam_restart_overlay_off(state: tauri::State<'_, AppState>, id: i64) -> CmdResult<()> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.steam_restart_overlay_off(id))
        .await
        .map_err(|e| launcher_core::CoreError::Io(std::io::Error::other(e.to_string())))??;
    Ok(())
}

/// API gráfica vista no jogo (`dx9` ou nada), para o aviso da página do jogo.
#[tauri::command]
pub async fn game_graphics_api(state: tauri::State<'_, AppState>, id: i64) -> CmdResult<Option<String>> {
    Ok(state.core.graphics_api(id)?)
}

/// Só http e https; sem esquema vira https.
pub fn browser_url(text: &str) -> Option<tauri::Url> {
    let t = text.trim();
    if t.is_empty() {
        return None;
    }
    let full = if t.contains("://") { t.to_string() } else { format!("https://{t}") };
    tauri::Url::parse(&full).ok().filter(|u| matches!(u.scheme(), "http" | "https"))
}

/// Sessão começou: API gráfica 10 s depois e o atalho de teclado ligado.
/// Fora do callback do núcleo (ele roda com o tracker preso).
pub fn on_session_start(app: &AppHandle, game_id: i64) {
    let app = app.clone();
    std::thread::spawn(move || {
        update_shortcut(&app);
        std::thread::sleep(Duration::from_secs(10));
        if let Some(s) = app.try_state::<AppState>() {
            s.core.detect_graphics_api(game_id);
        }
    });
}

/// Sessão acabou: fecha o overlay se era dele, avisa se ele não conseguiu abrir.
pub fn on_session_end(app: &AppHandle, game_id: i64) {
    let app = app.clone();
    std::thread::spawn(move || {
        let (was_open, blocked) = {
            let mut i = inner(&app);
            (i.open.as_ref().is_some_and(|o| o.game_id == game_id), i.blocked.remove(&game_id))
        };
        if was_open {
            hide_all(&app);
        }
        if blocked {
            let _ = app.emit_to("main", "overlay-blocked", game_id);
        }
        update_shortcut(&app);
    });
}

fn shortcut() -> tauri_plugin_global_shortcut::Shortcut {
    use tauri_plugin_global_shortcut::{Code, Modifiers, Shortcut};
    Shortcut::new(Some(Modifiers::SHIFT), Code::Tab)
}

/// `Shift+Tab` registrado só enquanto roda um jogo com o overlay ligado: o atalho do Windows prende
/// a tecla em todo programa, então fora disso ela volta a ser de quem estiver em foco.
/// shortcut: ligar o overlay no meio da sessão só vale para o atalho na próxima; o Guia vale já.
fn update_shortcut(app: &AppHandle) {
    use tauri_plugin_global_shortcut::GlobalShortcutExt;
    let Some(s) = app.try_state::<AppState>() else { return };
    let want = s.core.running_games().iter().any(|(id, _)| s.core.overlay_on(*id));
    let mut i = inner(app);
    if want == i.shortcut {
        return;
    }
    let r = if want {
        app.global_shortcut().register(shortcut())
    } else {
        app.global_shortcut().unregister(shortcut())
    };
    match r {
        Ok(()) => i.shortcut = want,
        Err(e) => tracing::warn!("overlay: atalho Shift+Tab: {e}"),
    }
}

pub fn shortcut_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    use tauri_plugin_global_shortcut::ShortcutState;
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, _sc, ev| {
            if ev.state() == ShortcutState::Pressed {
                toggle(app);
            }
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::browser_url;

    #[test]
    fn browser_only_http_and_https() {
        assert_eq!(browser_url("example.com").unwrap().as_str(), "https://example.com/");
        assert_eq!(browser_url("http://a.b/c").unwrap().as_str(), "http://a.b/c");
        assert!(browser_url("file:///c:/x").is_none());
        assert!(browser_url("javascript://alert(1)").is_none());
        assert!(browser_url("  ").is_none());
    }
}
