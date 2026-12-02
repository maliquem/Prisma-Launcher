//! Overlay dentro do jogo (Plano 11): a janela `overlay` por cima do jogo, aberta segurando o
//! Guia por 1 s (o toque é do menu radial do Prisma) ou pelo atalho de teclado (`Shift+Tab` por padrão, o mesmo da Steam), e a `navegador` dentro dela. A tela cheia (TV) abre
//! os links na mesma `navegador`, presa à janela principal, com o controle no mesmo papel de mouse.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use launcher_core::adblock;
use launcher_core::overlay::tap::{Guide, GuideHold, HOLD};
use launcher_core::sys::game_window;
use serde::Serialize;
use serde_json::json;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::error::CommandError;
use crate::state::AppState;

pub const OVERLAY: &str = "overlay";
pub const BROWSER: &str = "navegador";
/// Interruptor "Bloquear anúncios no navegador" (ausente = ligado).
pub const ADBLOCK_KEY: &str = "browser.adblock";
/// Teto para baixar o bloqueador: passou disso, o navegador abre sem ele.
const ADBLOCK_TIMEOUT: Duration = Duration::from_secs(45);
const MAIN: &str = "main";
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
    guide: GuideHold,
    open: Option<Open>,
    /// Jogos em que o overlay não abriu por estarem em tela cheia exclusiva (aviso ao fechar).
    blocked: HashSet<i64>,
    /// Conta as aberturas: o mouse do controle de uma abertura antiga para sozinho.
    session: u64,
    /// O navegador está aberto pela tela cheia (link de Dados), não pelo overlay.
    tv: bool,
    /// Conta os fechamentos: quem esperou o download do bloqueador não abre a janela que já foi dispensada.
    closes: u64,
}

#[derive(Default)]
pub struct OverlayState {
    inner: Mutex<Inner>,
    shortcut: Mutex<Option<tauri_plugin_global_shortcut::Shortcut>>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OpenPayload {
    game_id: i64,
    /// Foto do jogo para o fundo borrado; sem ela o fundo é só escurecido.
    shot: Option<String>,
}

/// Duas aberturas ao mesmo tempo não baixam (nem desempacotam) o bloqueador duas vezes.
static ADBLOCK_INSTALL: tokio::sync::Mutex<Option<Instant>> = tokio::sync::Mutex::const_new(None);
/// Depois de uma falha, as aberturas seguintes não esperam a rede de novo por este tempo (rede fora, firewall).
const ADBLOCK_RETRY: Duration = Duration::from_secs(300);

/// Pasta de dados do navegador e, com o bloqueador ligado e instalado, a pasta de extensões dele. O
/// WebView2 pede as mesmas opções de ambiente a quem divide uma pasta de dados, e a extensão fica
/// guardada no perfil: com o bloqueador ligado ou desligado o navegador usa pastas diferentes.
/// Falha ao baixar ou conferir: abre sem bloqueador (a próxima abertura tenta de novo).
async fn browser_profile(app: &AppHandle, local: &Path) -> (PathBuf, Option<PathBuf>) {
    let on = app
        .try_state::<AppState>()
        .and_then(|s| s.core.get_setting(ADBLOCK_KEY).ok().flatten())
        .is_none_or(|v| v != "false");
    if !on {
        return (local.join("navegador-limpo"), None);
    }
    let data = local.join("navegador");
    let dir = local.join("adblock");
    let mut failed = ADBLOCK_INSTALL.lock().await;
    if let Some(ext) = adblock::installed(&dir, adblock::SHA256) {
        return (data, Some(ext));
    }
    if failed.is_some_and(|t| t.elapsed() < ADBLOCK_RETRY) {
        return (local.join("navegador-limpo"), None);
    }
    let got = async {
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let url = adblock::url(adblock::GITHUB);
        tokio::time::timeout(ADBLOCK_TIMEOUT, adblock::install(&url, adblock::SHA256, &dir))
            .await
            .map_err(|_| "tempo esgotado".to_string())?
    }
    .await;
    match got {
        Ok(ext) => {
            *failed = None;
            tracing::info!(version = adblock::VERSION, "bloqueador de anúncios instalado");
            (data, Some(ext))
        }
        Err(e) => {
            *failed = Some(Instant::now());
            tracing::warn!("bloqueador de anúncios não instalou, o navegador abre sem ele: {e}");
            (local.join("navegador-limpo"), None)
        }
    }
}

fn inner(app: &AppHandle) -> std::sync::MutexGuard<'_, Inner> {
    app.state::<OverlayState>().inner().inner.lock().unwrap_or_else(|e| e.into_inner())
}

fn shortcut_lock(app: &AppHandle) -> std::sync::MutexGuard<'_, Option<tauri_plugin_global_shortcut::Shortcut>> {
    app.state::<OverlayState>().inner().shortcut.lock().unwrap_or_else(|e| e.into_inner())
}

/// Cada mudança do Guia (de `GuideHeld`): segurar 1 s abre; com o overlay aberto, apertar fecha.
pub fn on_guide(app: &AppHandle, held: bool) {
    let step = {
        let mut i = inner(app);
        let open = i.open.is_some();
        i.guide.feed(held, open)
    };
    match step {
        Guide::Close => toggle(app),
        Guide::Arm(press) => {
            let app = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(HOLD);
                let go = {
                    let i = inner(&app);
                    i.guide.due(press) && i.open.is_none()
                };
                if go {
                    toggle(&app);
                }
            });
        }
        Guide::None => {}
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
        // Dentro da trava: um `hide_all` ao mesmo tempo não manda o `false` antes deste `true`.
        core.prisma_overlay_open(true);
        i.session
    };
    let _ = win.show();
    let _ = win.set_focus();
    let _ = app.emit_to(OVERLAY, "overlay-open", OpenPayload { game_id, shot });
    pad_mouse(app.clone(), session);
}

/// Enquanto o overlay desta abertura (ou o navegador da tela cheia) está aberto: analógicos viram
/// mouse e roda (`pad_mouse`).
fn pad_mouse(app: AppHandle, session: u64) {
    use launcher_core::sys::pad_mouse::{self, Out, PadMouse};
    std::thread::spawn(move || {
        let mut m = PadMouse::default();
        let mut last = Instant::now();
        let (mut addr, mut tick) = (String::new(), 0u32);
        loop {
            let tv = {
                let i = inner(&app);
                if i.session != session || (i.open.is_none() && !i.tv) {
                    break;
                }
                i.open.is_none()
            };
            std::thread::sleep(Duration::from_millis(16));
            let dt = last.elapsed().as_secs_f32();
            last = Instant::now();
            let snap = pad_mouse::current();
            // Controle parado: `step` não sai nada, então não pergunta o foco (ida e volta ao laço da
            // janela principal, 60 vezes por segundo).
            let browser = !m.idle(snap)
                && app.get_webview_window(BROWSER).is_some_and(|w| w.is_focused().unwrap_or(false));
            // A barra da tela cheia mostra o endereço, também o que muda sem recarregar (`pushState`).
            tick = tick.wrapping_add(1);
            if tv && tick % 16 == 0 {
                if let Some(u) = app.get_webview_window(BROWSER).and_then(|w| w.url().ok()) {
                    if u.as_str() != addr {
                        addr = u.to_string();
                        let _ = app.emit_to(MAIN, "tv-browser-url", &addr);
                    }
                }
            }
            // Na tela cheia o controle é mouse só com a página em foco: na barra da TV o direcional e o A
            // são dela (senão o A valeria duas vezes), e noutro programa (Alt-Tab) não mexe no mouse dele.
            let ours = !tv || browser;
            for o in m.step(snap, dt, browser) {
                // Só o soltar passa: o botão do mouse não fica preso.
                if !ours && o != Out::Click(false) {
                    continue;
                }
                match route(o, tv) {
                    Some(Route::Stick(on)) => {
                        let _ = app.emit_to(OVERLAY, "overlay-stick", on);
                    }
                    Some(Route::Tab(dir)) => {
                        if let Some(w) = app.get_webview_window(OVERLAY) {
                            let _ = w.set_focus();
                        }
                        let _ = app.emit_to(OVERLAY, "overlay-pad", dir);
                    }
                    Some(Route::Page(js)) => {
                        if let Some(w) = app.get_webview_window(BROWSER) {
                            let _ = w.eval(js);
                        }
                    }
                    // A tela fica sabendo pelo `Destroyed` da janela.
                    Some(Route::CloseTv) => {
                        if let Some(Err(e)) = app.get_webview_window(BROWSER).map(|w| w.close()) {
                            tracing::warn!("navegador da tela cheia não fechou: {e}");
                        }
                    }
                    Some(Route::Mouse(o)) => pad_mouse::send(o),
                    None => {}
                }
            }
        }
    });
}

/// O que cada saída do controle faz com o navegador em foco.
#[derive(Debug, PartialEq)]
enum Route {
    Mouse(launcher_core::sys::pad_mouse::Out),
    /// Quem aponta no overlay (cursor ou foco).
    Stick(bool),
    /// Troca de aba do overlay (`prev`/`next`).
    Tab(&'static str),
    /// Script na página: voltar ou avançar no histórico.
    Page(&'static str),
    CloseTv,
}

/// No overlay LB/RB trocam de aba e B volta a página. Na tela cheia (`tv`) não há abas: LB/RB voltam e
/// avançam a página e B fecha o navegador, como em toda tela da TV.
fn route(o: launcher_core::sys::pad_mouse::Out, tv: bool) -> Option<Route> {
    use launcher_core::sys::pad_mouse::Out;
    Some(match (o, tv) {
        (Out::Stick(_), true) => return None,
        (Out::Stick(on), false) => Route::Stick(on),
        (Out::Prev, false) => Route::Tab("prev"),
        (Out::Next, false) => Route::Tab("next"),
        (Out::Prev, true) | (Out::Back, false) => Route::Page("history.back()"),
        (Out::Next, true) => Route::Page("history.forward()"),
        (Out::Back, true) => Route::CloseTv,
        (o, _) => Route::Mouse(o),
    })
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
    let state = app.try_state::<AppState>();
    let mut i = inner(app);
    i.closes += 1;
    let was = i.open.take();
    // Dentro da trava, como no `open`: o Prisma recebe as mudanças na ordem em que aconteceram.
    if was.is_some()
        && let Some(s) = &state
    {
        s.core.prisma_overlay_open(false);
    }
    was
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

/// Abre (ou leva) o navegador para `url`, no retângulo do painel (pixels da tela). `tv`: aberto pela
/// tela cheia, que não tem overlay em volta.
#[tauri::command]
pub async fn overlay_browser(
    app: AppHandle,
    url: String,
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    tv: Option<bool>,
) -> CmdResult<()> {
    let tv = tv.unwrap_or(false);
    let url = browser_url(&url).ok_or_else(|| err("endereço inválido"))?;
    let mut found = app.get_webview_window(BROWSER);
    let mut built = false;
    if found.is_none() {
        let closes = inner(&app).closes;
        let local = crate::state::local_dir(&app).map_err(err)?;
        let (data, extensions) = browser_profile(&app, &local).await;
        // Fechada durante o download: a janela dispensada não abre. Aberta por outra chamada: só navega.
        if inner(&app).closes != closes {
            return Ok(());
        }
        found = app.get_webview_window(BROWSER);
        if found.is_none() {
            // Sem capacidades (o rótulo não está em `capabilities/default.json`): a página não chama o launcher.
            // Página como no computador: o controle entra pelo `pad_mouse` (cursor, rolagem, LB/RB, B).
            let mut b = WebviewWindowBuilder::new(&app, BROWSER, WebviewUrl::External(url.clone()))
                .data_directory(data)
                .title("Navegador")
                .decorations(false)
                .skip_taskbar(true)
                .resizable(false)
                .visible(false);
            if let Some(ext) = extensions {
                b = b.browser_extensions_enabled(true).extensions_path(ext);
            }
            let b = match app.get_webview_window(MAIN).filter(|_| tv) {
                // Presa à tela cheia: fica sobre ela e vai junto para trás no Alt-Tab.
                Some(main) => b.parent(&main).map_err(err)?,
                None => b.always_on_top(true),
            };
            let w = b.build().map_err(err)?;
            close_on_focus_loss(&app, &w);
            tv_closed_on_destroy(&app, &w);
            found = Some(w);
            built = true;
        }
    }
    let win = found.ok_or_else(|| err("navegador indisponível"))?;
    if !built {
        win.navigate(url).map_err(err)?;
    }
    win.set_position(PhysicalPosition::new(x, y)).map_err(err)?;
    win.set_size(PhysicalSize::new(w.clamp(1, 16_384), h.clamp(1, 16_384))).map_err(err)?;
    win.show().map_err(err)?;
    win.set_focus().map_err(err)?;
    if tv {
        let start = {
            let mut i = inner(&app);
            (!i.tv).then(|| {
                i.tv = true;
                i.session += 1;
                i.session
            })
        };
        if let Some(session) = start {
            pad_mouse(app.clone(), session);
        }
    }
    Ok(())
}

/// Voltar, avançar e recarregar da página aberta; `focus` só devolve o foco a ela (tela cheia).
#[tauri::command]
pub async fn overlay_browser_go(app: AppHandle, action: String) -> CmdResult<()> {
    let Some(win) = app.get_webview_window(BROWSER) else { return Ok(()) };
    let js = match action.as_str() {
        "back" => Some("history.back()"),
        "forward" => Some("history.forward()"),
        "reload" => Some("location.reload()"),
        "focus" => None,
        _ => return Err(err("ação desconhecida")),
    };
    if let Some(js) = js {
        win.eval(js).map_err(err)?;
    }
    // Na tela cheia, depois da barra (cursor ou direcional), o foco volta à página e o controle a ela.
    if inner(&app).tv {
        win.set_focus().map_err(err)?;
    }
    Ok(())
}

#[tauri::command]
pub async fn overlay_browser_close(app: AppHandle) -> CmdResult<()> {
    close_browser(&app).map_err(err)
}

/// Fecha a página a pedido da tela, que já sabe: sem aviso, só o foco de volta à tela cheia.
fn close_browser(app: &AppHandle) -> tauri::Result<()> {
    let tv = {
        let mut i = inner(app);
        i.closes += 1;
        std::mem::take(&mut i.tv)
    };
    if let Some(w) = app.get_webview_window(BROWSER) {
        w.close()?;
    }
    if tv {
        focus_main(app);
    }
    Ok(())
}

/// A página da tela cheia sumiu sem a tela pedir (B do controle, Alt+F4, WebView2 caiu): o controle
/// para, o foco volta e a tela fecha a camada.
fn tv_closed_on_destroy(app: &AppHandle, win: &WebviewWindow) {
    let app = app.clone();
    win.on_window_event(move |e| {
        if matches!(e, tauri::WindowEvent::Destroyed) && std::mem::take(&mut inner(&app).tv) {
            focus_main(&app);
            let _ = app.emit_to(MAIN, "tv-browser-closed", ());
        }
    });
}

fn focus_main(app: &AppHandle) {
    if let Some(main) = app.get_webview_window(MAIN) {
        let _ = main.set_focus();
    }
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

/// Configurações › Overlay: o mesmo reinício da Steam, para o overlay geral dela.
#[tauri::command]
pub async fn steam_restart_overlay_global(state: tauri::State<'_, AppState>) -> CmdResult<()> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.steam_restart_overlay_global())
        .await
        .map_err(|e| launcher_core::CoreError::Io(std::io::Error::other(e.to_string())))??;
    Ok(())
}

/// Overlay do Prisma em todos os jogos e o das lojas desligado (Configurações › Overlay).
#[tauri::command]
pub async fn overlay_everywhere(state: tauri::State<'_, AppState>) -> CmdResult<bool> {
    Ok(state.core.overlay_everywhere())
}

#[tauri::command]
pub async fn set_overlay_everywhere(app: AppHandle, state: tauri::State<'_, AppState>, on: bool) -> CmdResult<()> {
    state.core.set_overlay_everywhere(on)?;
    update_shortcut(&app);
    Ok(())
}

#[tauri::command]
pub async fn store_overlays(state: tauri::State<'_, AppState>) -> CmdResult<launcher_core::overlay::StoreOverlays> {
    Ok(state.core.store_overlays())
}

/// Barra de Jogo do Windows desligada (Configurações e boas-vindas).
#[tauri::command]
pub async fn gamebar_off(state: tauri::State<'_, AppState>) -> CmdResult<bool> {
    Ok(state.core.gamebar_off())
}

#[tauri::command]
pub async fn set_gamebar_off(state: tauri::State<'_, AppState>, off: bool) -> CmdResult<()> {
    Ok(state.core.set_gamebar_off(off)?)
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
        if let Some(s) = app.try_state::<AppState>() {
            s.core.prisma_guide_refresh();
        }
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
        if let Some(s) = app.try_state::<AppState>() {
            s.core.prisma_guide_refresh();
        }
        update_shortcut(&app);
    });
}

/// Atalho de teclado do overlay (texto do `Shortcut`, ex. `shift+Tab`); ausente ou inválido = `Shift+Tab`.
pub const SHORTCUT_KEY: &str = "overlay.shortcut";

fn shortcut(core: &launcher_core::Core) -> tauri_plugin_global_shortcut::Shortcut {
    use tauri_plugin_global_shortcut::{Code, Modifiers, Shortcut};
    core.get_setting(SHORTCUT_KEY)
        .ok()
        .flatten()
        .and_then(|s| parse_shortcut(&s))
        .unwrap_or(Shortcut::new(Some(Modifiers::SHIFT), Code::Tab))
}

trait ShortcutBackend {
    fn register(&mut self, sc: tauri_plugin_global_shortcut::Shortcut) -> Result<(), String>;
    fn unregister(&mut self, sc: tauri_plugin_global_shortcut::Shortcut) -> Result<(), String>;
}

struct TauriShortcuts<'a>(&'a AppHandle);

impl ShortcutBackend for TauriShortcuts<'_> {
    fn register(&mut self, sc: tauri_plugin_global_shortcut::Shortcut) -> Result<(), String> {
        use tauri_plugin_global_shortcut::GlobalShortcutExt;
        self.0.global_shortcut().register(sc).map_err(|e| e.to_string())
    }

    fn unregister(&mut self, sc: tauri_plugin_global_shortcut::Shortcut) -> Result<(), String> {
        use tauri_plugin_global_shortcut::GlobalShortcutExt;
        self.0.global_shortcut().unregister(sc).map_err(|e| e.to_string())
    }
}

fn desired_shortcut(core: &launcher_core::Core) -> Option<tauri_plugin_global_shortcut::Shortcut> {
    core.running_games()
        .iter()
        .any(|(id, _)| core.overlay_on(*id))
        .then(|| shortcut(core))
}

/// Sincroniza `current` para `want`: registra o novo antes de soltar o antigo para não perder o
/// atalho ativo se o novo falhar.
fn sync_shortcut_with(
    current: &mut Option<tauri_plugin_global_shortcut::Shortcut>,
    want: Option<tauri_plugin_global_shortcut::Shortcut>,
    backend: &mut impl ShortcutBackend,
) {
    if *current == want {
        return;
    }
    match (*current, want) {
        (Some(old), Some(new)) => {
            if let Err(e) = backend.register(new) {
                tracing::warn!("overlay: atalho {}: {e}", new.into_string());
                return;
            }
            if let Err(e) = backend.unregister(old) {
                tracing::warn!("overlay: soltar o atalho {}: {e}", old.into_string());
            }
            *current = Some(new);
        }
        (None, Some(new)) => match backend.register(new) {
            Ok(()) => *current = Some(new),
            Err(e) => tracing::warn!("overlay: atalho {}: {e}", new.into_string()),
        },
        (Some(old), None) => {
            *current = None;
            if let Err(e) = backend.unregister(old) {
                tracing::warn!("overlay: soltar o atalho {}: {e}", old.into_string());
            }
        }
        (None, None) => {}
    }
}

fn set_shortcut_with(
    current: &mut Option<tauri_plugin_global_shortcut::Shortcut>,
    want_active: bool,
    sc: tauri_plugin_global_shortcut::Shortcut,
    backend: &mut impl ShortcutBackend,
    save: impl FnOnce() -> CmdResult<()>,
) -> CmdResult<String> {
    let taken = || CommandError { code: "overlay_shortcut_taken".into(), params: json!({}) };
    if want_active {
        if *current == Some(sc) {
            save()?;
            return Ok(sc.into_string());
        }
        backend.register(sc).map_err(|_| taken())?;
        if let Err(e) = save() {
            if let Err(ue) = backend.unregister(sc) {
                tracing::warn!("overlay: desfazer atalho {}: {ue}", sc.into_string());
            }
            return Err(e);
        }
        if let Some(old) = *current
            && let Err(e) = backend.unregister(old)
        {
            tracing::warn!("overlay: soltar o atalho {}: {e}", old.into_string());
        }
        *current = Some(sc);
    } else {
        sync_shortcut_with(current, None, backend);
        backend.register(sc).map_err(|_| taken())?;
        if let Err(e) = backend.unregister(sc) {
            tracing::warn!("overlay: soltar o teste do atalho: {e}");
        }
        save()?;
    }
    Ok(sc.into_string())
}

/// O atalho registrado só enquanto roda um jogo com o overlay ligado: o atalho do Windows prende
/// a tecla em todo programa, então fora disso ela volta a ser de quem estiver em foco. Atualiza
/// ao vivo quando sessão, opção do overlay ou atalho mudam.
pub(crate) fn update_shortcut(app: &AppHandle) {
    let Some(s) = app.try_state::<AppState>() else { return };
    let want = desired_shortcut(&s.core);
    let mut cur = shortcut_lock(app);
    let mut backend = TauriShortcuts(app);
    sync_shortcut_with(&mut cur, want, &mut backend);
}

/// Atalho de teclado do overlay, para a tela (Configurações › Overlay e boas-vindas).
#[tauri::command]
pub async fn overlay_shortcut(state: tauri::State<'_, AppState>) -> CmdResult<String> {
    Ok(shortcut(&state.core).into_string())
}

/// Troca o atalho do overlay. Recusa o que não é atalho (`overlay_shortcut_bad`) e o que outro
/// programa já prendeu (`overlay_shortcut_taken`): registra/troca ao vivo sem reiniciar.
#[tauri::command]
pub async fn set_overlay_shortcut(app: AppHandle, state: tauri::State<'_, AppState>, keys: String) -> CmdResult<String> {
    let bad = || CommandError { code: "overlay_shortcut_bad".into(), params: json!({}) };
    let sc = parse_shortcut(&keys).ok_or_else(bad)?;
    let want_active = state
        .core
        .running_games()
        .iter()
        .any(|(id, _)| state.core.overlay_on(*id));
    let mut cur = shortcut_lock(&app);
    let mut backend = TauriShortcuts(&app);
    set_shortcut_with(&mut cur, want_active, sc, &mut backend, || {
        Ok(state.core.set_setting(SHORTCUT_KEY, &sc.into_string())?)
    })
}

/// O atalho como a tela manda ("shift+control+KeyA"); sem modificador não vale (roubaria a tecla do jogo).
fn parse_shortcut(keys: &str) -> Option<tauri_plugin_global_shortcut::Shortcut> {
    keys.parse::<tauri_plugin_global_shortcut::Shortcut>().ok().filter(|sc| !sc.mods.is_empty())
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
    use super::{
        browser_url, parse_shortcut, route, set_shortcut_with, shortcut, sync_shortcut_with, Route,
        ShortcutBackend, SHORTCUT_KEY,
    };
    use std::collections::HashSet;
    use std::sync::Arc;
    use tauri_plugin_global_shortcut::{Code, Modifiers, Shortcut};

    #[derive(Default)]
    struct FakeShortcuts {
        active: HashSet<Shortcut>,
        fail_reg: HashSet<Shortcut>,
        fail_unreg: HashSet<Shortcut>,
        ops: Vec<(&'static str, Shortcut)>,
    }

    impl ShortcutBackend for FakeShortcuts {
        fn register(&mut self, sc: Shortcut) -> Result<(), String> {
            self.ops.push(("reg", sc));
            if self.fail_reg.contains(&sc) || self.active.contains(&sc) {
                return Err("taken".into());
            }
            self.active.insert(sc);
            Ok(())
        }

        fn unregister(&mut self, sc: Shortcut) -> Result<(), String> {
            self.ops.push(("unreg", sc));
            if self.fail_unreg.contains(&sc) {
                return Err("busy".into());
            }
            if !self.active.remove(&sc) {
                return Err("not registered".into());
            }
            Ok(())
        }
    }

    #[test]
    fn atalho_do_overlay_pede_modificador_e_volta_igual() {
        assert_eq!(parse_shortcut("shift+Tab"), Some(Shortcut::new(Some(Modifiers::SHIFT), Code::Tab)));
        let sc = parse_shortcut("shift+control+alt+super+KeyA").expect("formato da tela");
        assert_eq!(parse_shortcut(&sc.into_string()), Some(sc));
        assert_eq!(parse_shortcut("KeyA"), None);
        assert_eq!(parse_shortcut("shift+nada"), None);
    }

    #[test]
    fn sync_shortcut_registers_swaps_and_keeps_old_on_register_failure() {
        let a = Shortcut::new(Some(Modifiers::SHIFT), Code::Tab);
        let b = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyO);
        let c = Shortcut::new(Some(Modifiers::ALT), Code::F10);
        let mut bk = FakeShortcuts::default();
        let mut cur = None;

        // Liga no meio da sessão: registra imediatamente.
        sync_shortcut_with(&mut cur, Some(a), &mut bk);
        assert_eq!(cur, Some(a));
        assert!(bk.active.contains(&a));

        // Falha ao registrar b: preserva a ativo.
        bk.fail_reg.insert(b);
        sync_shortcut_with(&mut cur, Some(b), &mut bk);
        assert_eq!(cur, Some(a));
        assert!(bk.active.contains(&a) && !bk.active.contains(&b));

        // Troca com sucesso: registra b antes de soltar a.
        bk.fail_reg.remove(&b);
        bk.ops.clear();
        sync_shortcut_with(&mut cur, Some(b), &mut bk);
        assert_eq!(cur, Some(b));
        assert_eq!(bk.ops, vec![("reg", b), ("unreg", a)]);
        assert!(!bk.active.contains(&a) && bk.active.contains(&b));

        // Falha ao remover b durante nova troca para c não impede c de ficar ativo.
        bk.fail_unreg.insert(b);
        sync_shortcut_with(&mut cur, Some(c), &mut bk);
        assert_eq!(cur, Some(c));
        assert!(bk.active.contains(&c));

        // Desliga no fim da sessão/overlay mesmo se unregister falhar: limpa cur para permitir novo registro.
        bk.fail_unreg.insert(c);
        sync_shortcut_with(&mut cur, None, &mut bk);
        assert_eq!(cur, None);
    }

    #[test]
    fn set_shortcut_live_handles_taken_and_save_rollback() {
        let a = Shortcut::new(Some(Modifiers::SHIFT), Code::Tab);
        let b = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyO);
        let taken = Shortcut::new(Some(Modifiers::ALT), Code::KeyP);
        let mut bk = FakeShortcuts::default();
        bk.fail_reg.insert(taken);
        let mut cur = Some(a);
        bk.active.insert(a);

        // Atalho preso por outro programa: recusa sem gravar e sem derrubar a.
        let mut saved = None;
        let err = set_shortcut_with(&mut cur, true, taken, &mut bk, || {
            saved = Some(taken);
            Ok(())
        })
        .unwrap_err();
        assert_eq!(err.code, "overlay_shortcut_taken");
        assert_eq!(saved, None);
        assert_eq!(cur, Some(a));
        assert!(bk.active.contains(&a));

        // Falha ao gravar no banco: desfaz registro de b e mantém a ativo.
        let err = set_shortcut_with(&mut cur, true, b, &mut bk, || {
            Err(crate::error::CommandError { code: "db".into(), params: serde_json::json!({}) })
        })
        .unwrap_err();
        assert_eq!(err.code, "db");
        assert_eq!(cur, Some(a));
        assert!(bk.active.contains(&a) && !bk.active.contains(&b));

        // Troca ao vivo bem-sucedida: grava, ativa b e solta a.
        let out = set_shortcut_with(&mut cur, true, b, &mut bk, || {
            saved = Some(b);
            Ok(())
        })
        .unwrap();
        assert_eq!(out, b.into_string());
        assert_eq!(saved, Some(b));
        assert_eq!(cur, Some(b));
        assert!(bk.active.contains(&b) && !bk.active.contains(&a));

        // Fora de sessão (idle): testa b, solta em seguida e grava sem manter preso.
        sync_shortcut_with(&mut cur, None, &mut bk);
        assert!(bk.active.is_empty());
        let out = set_shortcut_with(&mut cur, false, a, &mut bk, || {
            saved = Some(a);
            Ok(())
        })
        .unwrap();
        assert_eq!(out, a.into_string());
        assert_eq!(cur, None);
        assert!(bk.active.is_empty());
    }

    #[test]
    fn core_overlay_settings_and_shortcut_persist_and_sync_live() {
        let base = std::env::temp_dir().join(format!("prisma-overlay-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let paths = launcher_core::paths::Paths {
            db: base.join("library.db"),
            media: base.join("media"),
            logs: base.join("logs"),
            data: base.clone(),
        };
        let core = launcher_core::Core::new(paths, Arc::new(|_| {})).unwrap();
        let default_sc = Shortcut::new(Some(Modifiers::SHIFT), Code::Tab);
        assert_eq!(shortcut(&core), default_sc);
        assert!(!core.overlay_on(7));

        let custom = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::KeyK);
        let mut bk = FakeShortcuts::default();
        let mut cur = None;

        // Simula jogo 7 rodando e liga overlay_games ao vivo.
        core.set_setting(launcher_core::overlay::GAMES_KEY, "[7]").unwrap();
        assert!(core.overlay_on(7));
        sync_shortcut_with(&mut cur, core.overlay_on(7).then(|| shortcut(&core)), &mut bk);
        assert_eq!(cur, Some(default_sc));

        // Troca atalho ao vivo gravando em Core.
        set_shortcut_with(&mut cur, core.overlay_on(7), custom, &mut bk, || {
            Ok(core.set_setting(SHORTCUT_KEY, &custom.into_string())?)
        })
        .unwrap();
        assert_eq!(shortcut(&core), custom);
        assert_eq!(cur, Some(custom));
        assert!(bk.active.contains(&custom) && !bk.active.contains(&default_sc));

        // Desliga overlay_games e liga overlay_everywhere: desliga depois liga sem reiniciar.
        core.set_setting(launcher_core::overlay::GAMES_KEY, "[]").unwrap();
        sync_shortcut_with(&mut cur, core.overlay_on(7).then(|| shortcut(&core)), &mut bk);
        assert_eq!(cur, None);
        core.set_overlay_everywhere(true).unwrap();
        sync_shortcut_with(&mut cur, core.overlay_on(7).then(|| shortcut(&core)), &mut bk);
        assert_eq!(cur, Some(custom));

        drop(core);
        let _ = std::fs::remove_dir_all(&base);
    }

    use launcher_core::sys::pad_mouse::Out;

    #[test]
    fn tv_shoulders_walk_history_and_b_closes() {
        assert_eq!(route(Out::Prev, true), Some(Route::Page("history.back()")));
        assert_eq!(route(Out::Next, true), Some(Route::Page("history.forward()")));
        assert_eq!(route(Out::Back, true), Some(Route::CloseTv));
        assert_eq!(route(Out::Stick(true), true), None);
        assert_eq!(route(Out::Click(true), true), Some(Route::Mouse(Out::Click(true))));
        // O overlay segue como antes: ombros trocam de aba e B volta a página.
        assert_eq!(route(Out::Prev, false), Some(Route::Tab("prev")));
        assert_eq!(route(Out::Back, false), Some(Route::Page("history.back()")));
        assert_eq!(route(Out::Stick(false), false), Some(Route::Stick(false)));
        assert_eq!(route(Out::Wheel(120), false), Some(Route::Mouse(Out::Wheel(120))));
    }

    #[test]
    fn browser_only_http_and_https() {
        assert_eq!(browser_url("example.com").unwrap().as_str(), "https://example.com/");
        assert_eq!(browser_url("http://a.b/c").unwrap().as_str(), "http://a.b/c");
        assert!(browser_url("file:///c:/x").is_none());
        assert!(browser_url("javascript://alert(1)").is_none());
        assert!(browser_url("  ").is_none());
    }
}
