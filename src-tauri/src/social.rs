//! Ligação da parte social (crate `social`) com o Tauri: comandos, eventos para todas as
//! janelas, link do QR, janela de avisos e os convites do Prisma.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use launcher_core::Core;
use launcher_core::prisma::PrismaSet;
use serde::{Deserialize, Serialize};
use serde_json::json;
use social::code::{CodeDirectory, FriendCode, NoDirectory, PkarrDirectory};
use social::link::{FriendLink, qr_svg};
use social::node::{RelayChoice, parse_relays};
use social::proto::{FileOfferBody, ShareAccess};
use social::service::{PresenceView, PrismaInvites};
use social::voice::device::CpalAudio;
use social::store::{Conversation, Friend, MessageRow, Store};
use social::{Identity, MAX_GROUP, Social, SocialConfig, SocialError, SocialEvent};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::error::CommandError;
use crate::state::AppState;

type CmdResult<T> = Result<T, CommandError>;

/// Rótulo da janela dos avisos do launcher (nunca os do Windows).
pub const NOTICE_WINDOW: &str = "avisos";
pub const HUD_WINDOW: &str = "hud-voz";
pub const FRIENDS_WINDOW: &str = "amigos";
/// Até quando esperar o link do convite de jogo armado no Prisma.
const INVITE_WAIT: Duration = Duration::from_secs(social::service::INVITE_WAIT as u64);

/// O serviço social, quando ligado, e o jogo aberto agora (para presença e convite).
#[derive(Default)]
pub struct SocialHub {
    social: Mutex<Option<Arc<Social>>>,
    /// Um ligar/desligar por vez: dois `start` juntos subiriam dois nós com a mesma identidade.
    switching: tokio::sync::Mutex<()>,
    game: Mutex<Option<i64>>,
    /// Link de amigo que chegou antes de a interface ouvir (abertura pelo QR); ela pega uma vez.
    pending_link: Mutex<Option<String>>,
    /// Polling de convite armado no Prisma; abortada ao cancelar, trocar ou fechar o jogo.
    invite_task: Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
    /// Geração do convite armado, para não spawnar polling depois de cancelado durante um `.await`.
    invite_gen: AtomicU64,
    /// Polling global da tecla PTT (`GetAsyncKeyState`) enquanto em chamada de voz.
    ptt_task: Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
    /// Janelas com foco num campo de texto do launcher: PTT não abre o mic ao digitar lá dentro.
    ptt_typing: Arc<Mutex<HashSet<String>>>,
}

impl SocialHub {
    fn get(&self) -> CmdResult<Arc<Social>> {
        self.social.lock().unwrap_or_else(|e| e.into_inner()).clone().ok_or_else(|| err("social_disabled", ""))
    }

    pub fn cancel_invite(&self) {
        self.invite_gen.fetch_add(1, Ordering::SeqCst);
        if let Some(h) = self.invite_task.lock().unwrap_or_else(|e| e.into_inner()).take() {
            h.abort();
        }
        if let Ok(s) = self.get() {
            s.cancel_pending_invites(None);
        }
    }

    pub fn clear_ptt_typing(&self, label: &str) {
        self.ptt_typing.lock().unwrap_or_else(|e| e.into_inner()).remove(label);
    }
}

fn err(code: &str, message: &str) -> CommandError {
    CommandError { code: code.into(), params: json!({ "message": message }) }
}

impl From<SocialError> for CommandError {
    fn from(e: SocialError) -> CommandError {
        let code = match &e {
            SocialError::Credentials(_) => "credentials",
            SocialError::Db(_) => "db",
            SocialError::Net(_) => "social_net",
            SocialError::NotFriend => "social_not_friend",
            SocialError::BadCode => "social_bad_code",
            SocialError::Expired => "social_expired",
            SocialError::TooLong => "social_too_long",
            SocialError::GroupFull => "social_group_full",
            SocialError::InvalidAvatar => "social_bad_avatar",
            SocialError::NotFound => "not_found",
            SocialError::NotOwner => "social_not_owner",
            SocialError::Voice(_) => "social_voice",
        };
        err(code, &e.to_string())
    }
}

// ---------- Entrada de amigo ----------

pub enum Add {
    Code(FriendCode),
    Link(FriendLink),
}

/// O que a pessoa colou: código curto (`XXXX-XXXX`), link do QR ou `<nodeId>@<ip:porta>`.
pub fn parse_add_input(s: &str) -> Result<Add, CommandError> {
    let s = s.trim();
    if let Some(link) = FriendLink::parse(s) {
        return Ok(Add::Link(link));
    }
    if let Some((id_part, ip_part)) = s.split_once('@')
        && ip_part.trim().parse::<std::net::SocketAddr>().is_ok()
        && let Some(link) = FriendLink::parse(&format!("prisma-launcher://amigo/{}?ip={}", id_part.trim(), ip_part.trim()))
    {
        return Ok(Add::Link(link));
    }
    FriendCode::parse(s).map(Add::Code).map_err(|_| err("social_bad_code", s))
}

// ---------- Ligar e desligar ----------

fn setting(core: &Core, key: &str) -> Option<String> {
    core.get_setting(key).ok().flatten()
}

fn relay_choice(core: &Core) -> RelayChoice {
    if setting(core, "social.local_only").as_deref() == Some("1") {
        return RelayChoice::Disabled;
    }
    match setting(core, "social.relay").as_deref().map(str::trim) {
        None | Some("") => RelayChoice::N0,
        Some(raw) => match parse_relays(raw) {
            Ok(urls) if !urls.is_empty() => RelayChoice::Custom(urls),
            _ => RelayChoice::N0,
        },
    }
}

/// Sobe o serviço com o que está nas configurações e liga os eventos em todas as janelas.
pub async fn start(app: &AppHandle) -> CmdResult<Arc<Social>> {
    let state = app.state::<AppState>();
    let (core, hub) = (state.core.clone(), state.social.clone());
    let _one = hub.switching.lock().await;
    if let Some(s) = hub.social.lock().unwrap_or_else(|e| e.into_inner()).clone() {
        return Ok(s);
    }
    let (db, clock, creds) = core.social_parts();
    let identity = Identity::load_or_create(&*creds)?;
    let prisma_id = {
        let c = core.clone();
        tauri::async_runtime::spawn_blocking(move || c.prisma_files_identity().ok().map(|(m, _, _)| m))
            .await
            .ok()
            .flatten()
    };
    let cfg = SocialConfig {
        relay: relay_choice(&core),
        nets_off: social::route::parse_deny(&setting(&core, "social.nets_off").unwrap_or_default()),
        me_name: setting(&core, "social.name").unwrap_or_default(),
        show_game: setting(&core, "social.show_game").as_deref() != Some("0"),
        status: parse_status(setting(&core, "social.status").as_deref()),
        note: setting(&core, "social.note"),
        avatar: setting(&core, "social.avatar").filter(|a| !a.is_empty()),
        local_discovery: true,
        vpn_auto_add: setting(&core, "social.vpn_auto_add").as_deref() == Some("1"),
        prisma_id,
    };
    let dir: Arc<dyn CodeDirectory> = if cfg.relay == RelayChoice::Disabled {
        Arc::new(NoDirectory)
    } else {
        Arc::new(PkarrDirectory)
    };
    let emit_app = app.clone();
    let emit_core = core.clone();
    let social = Social::start(
        cfg,
        identity,
        Store::new(db),
        dir,
        clock,
        Arc::new(move |e: SocialEvent| {
            if let SocialEvent::PeerPrismaId { ref node_id, ref prisma_id } = e {
                let _ = emit_core.set_setting(&format!("social.peer_prisma.{node_id}"), prisma_id);
            }
            let _ = emit_app.emit("social-event", e);
        }),
    )
    .await?;
    social.set_prisma(Arc::new(TauriPrisma { core: core.clone(), hub: hub.clone() }));
    apply_voice_settings(&core, &social);
    let game = *hub.game.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(id) = game {
        social.set_activity(game_name(&core, id)).await;
    }
    *hub.social.lock().unwrap_or_else(|e| e.into_inner()) = Some(social.clone());
    // A janela dos avisos sobe escondida já agora: um evento emitido logo depois de criá-la se perderia.
    let _ = ensure_notice_window(app);
    let _ = app.emit("social-status-changed", ());
    Ok(social)
}

async fn stop(hub: &SocialHub) {
    let _one = hub.switching.lock().await;
    hub.cancel_invite();
    stop_ptt(hub);
    let s = hub.social.lock().unwrap_or_else(|e| e.into_inner()).take();
    if let Some(s) = s {
        s.shutdown().await;
    }
}

/// Ao abrir o launcher: liga se estava ligado.
pub fn start_if_enabled(app: &AppHandle) {
    let enabled = setting(&app.state::<AppState>().core, "social.enabled").as_deref() == Some("1");
    if enabled {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            if let Err(e) = start(&app).await {
                tracing::error!("social não subiu: {}", e.code);
            }
        });
    }
}

fn game_name(core: &Core, id: i64) -> Option<String> {
    core.game_detail(id).ok().map(|d| d.game.name)
}

/// Quando o Prisma conecta depois do Social já ter subido, anuncia nosso `prisma_id` aos amigos.
pub fn on_prisma_connected(app: &AppHandle) {
    let Some(state) = app.try_state::<AppState>() else { return };
    let Ok(s) = state.social.get() else { return };
    let core = state.core.clone();
    tauri::async_runtime::spawn(async move {
        let pid = tauri::async_runtime::spawn_blocking(move || {
            core.prisma_files_identity().ok().map(|(m, _, _)| m)
        })
        .await
        .ok()
        .flatten();
        if pid.is_some() {
            s.set_prisma_id(pid).await;
        }
    });
}

/// Jogo abriu ou fechou: a presença acompanha e um convite pendente do jogo antigo cai.
pub fn on_session(app: &AppHandle, game: Option<i64>) {
    let Some(state) = app.try_state::<AppState>() else { return };
    let (core, hub) = (state.core.clone(), state.social.clone());
    let changed = {
        let mut g = hub.game.lock().unwrap_or_else(|e| e.into_inner());
        std::mem::replace(&mut *g, game) != game
    };
    if changed {
        hub.cancel_invite();
        if game.is_none() {
            let c = core.clone();
            tauri::async_runtime::spawn_blocking(move || {
                let _ = c.prisma_share_revoke_temp();
            });
        }
        let _ = app.emit("social-status-changed", ());
    }
    let Ok(s) = hub.get() else { return };
    tauri::async_runtime::spawn(async move {
        let name = game.and_then(|id| game_name(&core, id));
        s.set_activity(name).await;
    });
}

// ---------- Prisma ----------

struct TauriPrisma {
    core: Arc<Core>,
    hub: Arc<SocialHub>,
}

fn perms_for_mode(mode: ShareAccess) -> u8 {
    match mode {
        ShareAccess::Watch => launcher_core::share_perms::WATCH,
        ShareAccess::Play => launcher_core::share_perms::PLAY,
    }
}

#[async_trait::async_trait]
impl PrismaInvites for TauriPrisma {
    async fn invite_now(&self, mode: ShareAccess) -> Result<String, String> {
        let core = self.core.clone();
        let perms = perms_for_mode(mode);
        tauri::async_runtime::spawn_blocking(move || core.prisma_share_invite_ex(Some(perms), true))
            .await
            .map_err(|e| e.to_string())?
            .map(|(_code, link)| link)
            .map_err(|e| e.to_string())
    }

    /// `game_key` é o id do jogo na biblioteca. Arma o convite e espera o link nas opções.
    async fn arm_for_game(&self, game_key: &str, mode: ShareAccess) -> Result<(), String> {
        let id: i64 = game_key.parse().map_err(|_| "jogo inválido".to_string())?;
        let epoch = self.hub.invite_gen.fetch_add(1, Ordering::SeqCst) + 1;
        if let Some(old) = self.hub.invite_task.lock().unwrap_or_else(|e| e.into_inner()).take() {
            old.abort();
        }
        if let Ok(s) = self.hub.get() {
            s.cancel_pending_invites(Some(game_key));
        }
        let core = self.core.clone();
        let perms = perms_for_mode(mode);
        tauri::async_runtime::spawn_blocking(move || {
            core.prisma_set(id, PrismaSet::InviteForGameEx { perms: Some(perms), temporary: true })
        })
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
        if self.hub.invite_gen.load(Ordering::SeqCst) != epoch {
            return Err("convite cancelado".into());
        }
        let (core, hub, game) = (self.core.clone(), self.hub.clone(), game_key.to_string());
        let handle = tauri::async_runtime::spawn(async move {
            let t = tokio::time::Instant::now();
            while t.elapsed() < INVITE_WAIT {
                tokio::time::sleep(Duration::from_secs(3)).await;
                if hub.invite_gen.load(Ordering::SeqCst) != epoch || *hub.game.lock().unwrap_or_else(|e| e.into_inner()) != Some(id) {
                    if let Ok(s) = hub.get() {
                        s.cancel_pending_invites(None);
                    }
                    return;
                }
                let c = core.clone();
                let Ok(Ok(opts)) = tauri::async_runtime::spawn_blocking(move || c.prisma_options(id)).await else {
                    continue;
                };
                match opts.game.and_then(|g| g.invite) {
                    Some(i) if i.state != launcher_core::InviteState::Failed && !i.link.is_empty() => {
                        if hub.invite_gen.load(Ordering::SeqCst) == epoch
                            && let Ok(s) = hub.get()
                        {
                            s.invite_link_arrived(&game, i.link).await;
                        }
                        return;
                    }
                    Some(i) if i.state == launcher_core::InviteState::Failed => {
                        if let Ok(s) = hub.get() {
                            s.cancel_pending_invites(None);
                        }
                        return;
                    }
                    None => {
                        if let Ok(s) = hub.get() {
                            s.cancel_pending_invites(None);
                        }
                        return;
                    }
                    _ => {}
                }
            }
        });
        let stale = {
            let mut slot = self.hub.invite_task.lock().unwrap_or_else(|e| e.into_inner());
            if self.hub.invite_gen.load(Ordering::SeqCst) != epoch {
                Some(handle)
            } else {
                slot.replace(handle)
            }
        };
        if let Some(old) = stale {
            old.abort();
        }
        if self.hub.invite_gen.load(Ordering::SeqCst) != epoch {
            return Err("convite cancelado".into());
        }
        Ok(())
    }
}

// ---------- Janela de avisos ----------

/// A janela dos avisos: transparente, sem borda, no topo, sem roubar o foco, no canto
/// inferior direito do monitor principal.
pub fn ensure_notice_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    if let Some(w) = app.get_webview_window(NOTICE_WINDOW) {
        return Ok(w);
    }
    let (w, h) = (380.0, 420.0);
    let mut b = WebviewWindowBuilder::new(app, NOTICE_WINDOW, WebviewUrl::App("index.html".into()))
        .title("Prisma Launcher")
        .inner_size(w, h)
        .transparent(true)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .focusable(false)
        .shadow(false)
        .resizable(false)
        .visible(false);
    if let Some(m) = app.primary_monitor()? {
        let area = m.work_area();
        let scale = m.scale_factor();
        let x = (area.position.x as f64 + area.size.width as f64) / scale - w - 16.0;
        let y = (area.position.y as f64 + area.size.height as f64) / scale - h - 16.0;
        b = b.position(x, y);
    }
    b.build()
}

// ---------- Indicador de voz ----------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Corner {
    TopLeft,
    TopRight,
    BottomLeft,
    BottomRight,
}

/// O canto do indicador, ou nada se a opção "mostrar quem fala por cima dos jogos" está desligada.
pub fn hud_corner(on: Option<&str>, corner: Option<&str>) -> Option<Corner> {
    if on != Some("1") {
        return None;
    }
    Some(match corner {
        Some("tr") => Corner::TopRight,
        Some("bl") => Corner::BottomLeft,
        Some("br") => Corner::BottomRight,
        _ => Corner::TopLeft,
    })
}

fn hud_corner_of(core: &Core) -> Option<Corner> {
    hud_corner(setting(core, "social.voice.hud").as_deref(), setting(core, "social.voice.hud_corner").as_deref())
}

/// A janela do indicador: transparente, sem borda, no topo, sem foco e sem clique (passa para o jogo).
pub fn ensure_voice_hud(app: &AppHandle, corner: Corner) -> tauri::Result<WebviewWindow> {
    let (w, h) = (8.0 * 52.0 + 24.0, 84.0);
    let win = match app.get_webview_window(HUD_WINDOW) {
        Some(win) => win,
        None => WebviewWindowBuilder::new(app, HUD_WINDOW, WebviewUrl::App("index.html".into()))
            .title("Prisma Launcher")
            .inner_size(w, h)
            .transparent(true)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .focused(false)
            .focusable(false)
            .shadow(false)
            .resizable(false)
            .visible(false)
            .build()?,
    };
    if let Some(m) = app.primary_monitor()? {
        let (pos, size, scale) = (m.position(), m.size(), m.scale_factor());
        let (left, top) = (pos.x as f64 / scale + 12.0, pos.y as f64 / scale + 12.0);
        let right = (pos.x as f64 + size.width as f64) / scale - w - 12.0;
        let bottom = (pos.y as f64 + size.height as f64) / scale - h - 12.0;
        let (x, y) = match corner {
            Corner::TopLeft => (left, top),
            Corner::TopRight => (right, top),
            Corner::BottomLeft => (left, bottom),
            Corner::BottomRight => (right, bottom),
        };
        win.set_position(tauri::LogicalPosition::new(x, y))?;
    }
    win.set_ignore_cursor_events(true)?;
    win.show()?;
    Ok(win)
}

fn close_voice_hud(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(HUD_WINDOW) {
        let _ = w.close();
    }
}

/// Abre o indicador se a opção está ligada e há uma chamada; fecha caso contrário.
fn sync_voice_hud(app: &AppHandle, core: &Core, in_call: bool) {
    match hud_corner_of(core).filter(|_| in_call) {
        Some(c) => {
            if let Err(e) = ensure_voice_hud(app, c) {
                tracing::warn!("indicador de voz: {e}");
            }
        }
        None => close_voice_hud(app),
    }
}

/// Onde o aviso aparece: dentro do launcher se ele está na frente, senão na janela própria.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Target {
    InApp,
    Window,
}

pub fn notice_target(main_focused: bool, main_visible: bool) -> Target {
    if main_focused && main_visible {
        Target::InApp
    } else {
        Target::Window
    }
}

// ---------- Comandos ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SocialStatus {
    enabled: bool,
    online: bool,
    node_id: Option<String>,
    name: String,
    max_group: usize,
    my_game: Option<String>,
    local_only: bool,
    local_addrs: Vec<String>,
}

#[tauri::command]
pub async fn social_status(state: State<'_, AppState>) -> CmdResult<SocialStatus> {
    let s = state.social.social.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let game = *state.social.game.lock().unwrap_or_else(|e| e.into_inner());
    let my_game = game.and_then(|id| game_name(&state.core, id));
    Ok(SocialStatus {
        enabled: s.is_some(),
        online: s.as_ref().is_some_and(|s| s.is_online()),
        node_id: s.as_ref().map(|s| s.node_id()),
        name: setting(&state.core, "social.name").unwrap_or_default(),
        max_group: MAX_GROUP,
        my_game,
        local_only: s.as_ref().map_or_else(
            || setting(&state.core, "social.local_only").as_deref() == Some("1"),
            |s| s.is_local_only(),
        ),
        local_addrs: s
            .as_ref()
            .map(|s| s.local_addrs().into_iter().map(|a| a.to_string()).collect())
            .unwrap_or_default(),
    })
}

#[tauri::command]
pub async fn social_enable(app: AppHandle, state: State<'_, AppState>, name: String) -> CmdResult<()> {
    let name: String = name.trim().chars().take(32).collect();
    if name.is_empty() {
        return Err(err("invalid_argument", "name"));
    }
    state.core.set_setting("social.name", &name)?;
    state.core.set_setting("social.enabled", "1")?;
    crate::tray::refresh(&app);
    let s = start(&app).await?;
    s.set_name(&name).await;
    Ok(())
}

#[tauri::command]
pub async fn social_disable(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    state.core.set_setting("social.enabled", "0")?;
    crate::tray::refresh(&app);
    stop(&state.social).await;
    let _ = app.emit("social-status-changed", ());
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MyCode {
    code: String,
    expires_at: i64,
    link: String,
    qr_svg: String,
    local_only: bool,
}

#[tauri::command]
pub async fn social_my_code(state: State<'_, AppState>) -> CmdResult<MyCode> {
    let s = state.social.get()?;
    let link = s.my_link().to_string();
    if s.is_local_only() {
        return Ok(MyCode {
            code: String::new(),
            expires_at: 0,
            qr_svg: qr_svg(&link),
            link,
            local_only: true,
        });
    }
    let (code, expires_at) = s.my_code().await?;
    Ok(MyCode { code: code.to_string(), expires_at, qr_svg: qr_svg(&link), link, local_only: false })
}

#[tauri::command]
pub async fn social_reconnect(state: State<'_, AppState>) -> CmdResult<bool> {
    Ok(state.social.get()?.reconnect_now().await)
}

#[tauri::command]
pub async fn social_peer_addrs(state: State<'_, AppState>, node_id: String) -> CmdResult<Vec<String>> {
    let addrs = state.social.get()?.peer_addrs(&node_id)?;
    Ok(addrs.into_iter().map(|a| a.to_string()).collect())
}

#[tauri::command]
pub async fn social_set_peer_addrs(
    state: State<'_, AppState>,
    node_id: String,
    addrs: Vec<String>,
) -> CmdResult<Vec<String>> {
    let parsed = addrs
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(|s| s.parse::<std::net::SocketAddr>().map_err(|_| err("invalid_argument", "addr")))
        .collect::<CmdResult<Vec<_>>>()?;
    state.social.get()?.set_peer_addrs(&node_id, parsed.clone()).await?;
    Ok(parsed.into_iter().map(|a| a.to_string()).collect())
}

#[tauri::command]
pub async fn social_add(state: State<'_, AppState>, input: String) -> CmdResult<()> {
    let s = state.social.get()?;
    match parse_add_input(&input)? {
        Add::Code(c) => s.add_by_code(&c.to_string()).await?,
        Add::Link(l) => s.add_by_link(&l).await?,
    }
    Ok(())
}

#[tauri::command]
pub async fn social_answer(state: State<'_, AppState>, node_id: String, accept: bool) -> CmdResult<()> {
    Ok(state.social.get()?.answer_request(&node_id, accept).await?)
}

#[tauri::command]
pub async fn social_remove(state: State<'_, AppState>, node_id: String) -> CmdResult<()> {
    Ok(state.social.get()?.remove_friend(&node_id).await?)
}

#[tauri::command]
pub async fn social_block(state: State<'_, AppState>, node_id: String) -> CmdResult<()> {
    Ok(state.social.get()?.block(&node_id).await?)
}

#[tauri::command]
pub async fn social_friends(state: State<'_, AppState>) -> CmdResult<Vec<Friend>> {
    Ok(state.social.get()?.friends()?)
}

#[tauri::command]
pub async fn social_presence(state: State<'_, AppState>) -> CmdResult<HashMap<String, PresenceView>> {
    Ok(state.social.get()?.presence().into_iter().collect())
}

#[tauri::command]
pub async fn social_conversations(state: State<'_, AppState>) -> CmdResult<Vec<Conversation>> {
    Ok(state.social.get()?.store().conversations().map_err(SocialError::from)?)
}

#[tauri::command]
pub async fn social_messages(
    state: State<'_, AppState>,
    conv: String,
    before: Option<i64>,
    limit: Option<usize>,
) -> CmdResult<Vec<MessageRow>> {
    Ok(state.social.get()?.messages(&conv, before, limit.unwrap_or(50).min(200))?)
}

#[tauri::command]
pub async fn social_send(state: State<'_, AppState>, conv: String, text: String) -> CmdResult<social::store::Message> {
    Ok(state.social.get()?.send_text(&conv, &text).await?)
}

#[tauri::command]
pub async fn social_typing(state: State<'_, AppState>, conv: String) -> CmdResult<()> {
    state.social.get()?.typing(&conv).await;
    Ok(())
}

#[tauri::command]
pub async fn social_create_group(
    state: State<'_, AppState>,
    name: String,
    members: Vec<String>,
) -> CmdResult<Conversation> {
    Ok(state.social.get()?.create_group(&name, &members).await?)
}

#[tauri::command]
pub async fn social_invite_group(state: State<'_, AppState>, conv: String, node_id: String) -> CmdResult<()> {
    Ok(state.social.get()?.invite_to_group(&conv, &node_id).await?)
}

#[tauri::command]
pub async fn social_answer_group(state: State<'_, AppState>, conv: String, accept: bool) -> CmdResult<()> {
    Ok(state.social.get()?.answer_group(&conv, accept).await?)
}

#[tauri::command]
pub async fn social_remove_from_group(state: State<'_, AppState>, conv: String, node_id: String) -> CmdResult<()> {
    Ok(state.social.get()?.remove_from_group(&conv, &node_id).await?)
}

#[tauri::command]
pub async fn social_leave_group(state: State<'_, AppState>, conv: String) -> CmdResult<()> {
    Ok(state.social.get()?.leave_group(&conv).await?)
}

/// Convida para o Prisma: com um jogo aberto, o convite é do jogo; sem, o da tela.
/// `mode`: `"watch"` (só assistir) ou `"play"` (jogar junto com controle).
#[tauri::command]
pub async fn social_invite_prisma(
    state: State<'_, AppState>,
    conv: String,
    mode: Option<ShareAccess>,
) -> CmdResult<()> {
    let s = state.social.get()?;
    let game = *state.social.game.lock().unwrap_or_else(|e| e.into_inner());
    let game = game.and_then(|id| game_name(&state.core, id).map(|n| (n, id.to_string())));
    Ok(s.invite_prisma(&conv, game, mode.unwrap_or(ShareAccess::Watch)).await?)
}

/// Abre o link de um cartão de convite. Tenta entrar direto pelo Prisma (temporário); se indisponível, abre via OS.
#[tauri::command]
pub async fn social_open_invite(app: AppHandle, state: State<'_, AppState>, link: String) -> CmdResult<()> {
    use tauri_plugin_opener::OpenerExt;
    if !social::service::is_invite_link(&link) {
        return Err(err("invalid_argument", "link"));
    }
    let core = state.core.clone();
    let link_c = link.clone();
    if tauri::async_runtime::spawn_blocking(move || core.prisma_share_join(link_c))
        .await
        .is_ok_and(|r| r.is_ok())
    {
        return Ok(());
    }
    app.opener().open_url(link, None::<&str>).map_err(|e| err("io", &e.to_string()))
}

/// Compartilha arquivos ou pastas via Prisma P2P para todos os membros da conversa ou exclusivo a um amigo.
#[tauri::command]
pub async fn social_share_files(
    state: State<'_, AppState>,
    conv: String,
    paths: Vec<String>,
    exclusive_peer: Option<String>,
) -> CmdResult<Vec<social::store::Message>> {
    let s = state.social.get()?;
    let core = state.core.clone();
    let target_conv = if let Some(ref peer) = exclusive_peer {
        social::store::direct_conv_id(&s.node_id(), peer)
    } else {
        conv
    };
    let recipient_nodes: Vec<String> = if let Some(ref peer) = exclusive_peer {
        vec![peer.clone()]
    } else {
        s.store()
            .conversation(&target_conv)
            .map_err(SocialError::from)?
            .map(|c| c.members.into_iter().filter(|m| m != &s.node_id()).collect())
            .unwrap_or_default()
    };
    let mut allow_peers = Vec::new();
    for node in &recipient_nodes {
        if let Some(pid) = s
            .peer_prisma_id(node)
            .or_else(|| setting(&core, &format!("social.peer_prisma.{node}")).filter(|v| !v.is_empty()))
        {
            if !allow_peers.contains(&pid) {
                allow_peers.push(pid);
            }
        }
    }
    let exclusive = exclusive_peer.is_some();
    if exclusive && allow_peers.is_empty() {
        return Err(err("prisma_unavailable", "o amigo ainda não anunciou o Prisma neste dispositivo"));
    }
    // Em grupos, só restringe por allow_peers se todos os destinatários já anunciaram seu prisma_id;
    // caso contrário envia com allow_peers vazio para não excluir membros da conversa.
    if !exclusive && allow_peers.len() < recipient_nodes.len() {
        allow_peers.clear();
    }
    let core_c = core.clone();
    let (main_id, files_id, addrs, items) = tauri::async_runtime::spawn_blocking(move || {
        core_c.prisma_files_add_targeted(paths, allow_peers, exclusive)
    })
    .await
    .map_err(|e| err("io", &e.to_string()))??;
    s.set_prisma_id(Some(main_id.clone())).await;

    let mut sent = Vec::with_capacity(items.len());
    for item in items {
        let offer = FileOfferBody {
            host_id: main_id.clone(),
            files_id: files_id.clone(),
            addrs: addrs.clone(),
            share_id: item.id,
            name: item.name,
            is_dir: item.is_dir,
            bytes: item.bytes,
            file_count: item.file_count,
            exclusive,
        };
        sent.push(s.send_file_share(&target_conv, offer).await?);
    }
    Ok(sent)
}

/// Baixa um arquivo ou pasta compartilhado em uma conversa/notificação via Prisma P2P.
#[tauri::command]
pub async fn social_download_file(
    state: State<'_, AppState>,
    host_id: String,
    files_id: Option<String>,
    addrs: Vec<String>,
    share_id: u64,
    dest: Option<String>,
) -> CmdResult<u64> {
    let core = state.core.clone();
    let tx_id = tauri::async_runtime::spawn_blocking(move || {
        core.prisma_files_download_from(host_id, files_id, addrs, share_id, dest)
    })
    .await
    .map_err(|e| err("io", &e.to_string()))??;
    Ok(tx_id)
}

/// Envia um pedido ao amigo para assistir ou jogar junto (abre notificação interativa no overlay dele).
#[tauri::command]
pub async fn social_request_stream(
    state: State<'_, AppState>,
    node_id: String,
    mode: ShareAccess,
    game: Option<String>,
) -> CmdResult<String> {
    let s = state.social.get()?;
    Ok(s.request_stream(&node_id, mode, game).await?)
}

/// Responde a um pedido de assistir/jogar junto; se aceito, cria convite temporário no Prisma.
#[tauri::command]
pub async fn social_reply_stream_request(
    state: State<'_, AppState>,
    node_id: String,
    req_id: String,
    accepted: bool,
    mode: Option<ShareAccess>,
) -> CmdResult<()> {
    let s = state.social.get()?;
    let chosen_mode = mode.unwrap_or(ShareAccess::Watch);
    let game = (*state.social.game.lock().unwrap_or_else(|e| e.into_inner()))
        .and_then(|id| game_name(&state.core, id));
    let link = if accepted {
        let core = state.core.clone();
        let perms = perms_for_mode(chosen_mode);
        let (_, l) = tauri::async_runtime::spawn_blocking(move || {
            core.prisma_share_invite_ex(Some(perms), true)
        })
        .await
        .map_err(|e| err("io", &e.to_string()))??;
        Some(l)
    } else {
        None
    };
    Ok(s.reply_stream_request(&node_id, &req_id, accepted, Some(chosen_mode), link, game).await?)
}

/// Ação inline disparada a partir de um aviso na janela flutuante (`avisos`) ou overlay.
#[tauri::command]
pub async fn social_notice_action(app: AppHandle, action: serde_json::Value) -> CmdResult<()> {
    app.emit_to("main", "notice-action", action).map_err(|e| err("io", &e.to_string()))
}

/// Mostra ou esconde a janela de avisos.
#[tauri::command]
pub async fn social_notices(app: AppHandle, show: bool) -> CmdResult<()> {
    let w = ensure_notice_window(&app).map_err(|e| err("io", &e.to_string()))?;
    let r = if show { w.show() } else { w.hide() };
    r.map_err(|e| err("io", &e.to_string()))
}

/// A `main` montou o aviso; aqui se decide onde ele aparece. Na janela própria, ela é mostrada sem
/// foco e recebe o aviso; dentro do launcher, a `main` mesma desenha.
#[tauri::command]
pub async fn social_notice(app: AppHandle, notice: serde_json::Value) -> CmdResult<Target> {
    let (focused, visible) = app
        .get_webview_window("main")
        .map(|w| (w.is_focused().unwrap_or(false), w.is_visible().unwrap_or(false)))
        .unwrap_or((false, false));
    let target = notice_target(focused, visible);
    if target == Target::Window {
        let w = ensure_notice_window(&app).map_err(|e| err("io", &e.to_string()))?;
        w.show().map_err(|e| err("io", &e.to_string()))?;
        app.emit_to(NOTICE_WINDOW, "notice", notice).map_err(|e| err("io", &e.to_string()))?;
    }
    Ok(target)
}

/// Clique num aviso da janela própria: a `main` decide (no desktop abre a janela de Amigos; na tela cheia
/// ela mesma volta para a frente).
#[tauri::command]
pub async fn social_notice_open(app: AppHandle, target: serde_json::Value) -> CmdResult<()> {
    app.emit_to("main", "notice-open", target).map_err(|e| err("io", &e.to_string()))
}

#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SocialSettings {
    /// Vazio: relays públicos do n0. Lista separada por vírgula/quebra de linha: fallback de relays próprios.
    relay: Option<String>,
    /// Modo somente ZeroTier/LAN (sem servidores nem descoberta n0).
    local_only: Option<bool>,
    /// Redes bloqueadas (`direto`, `rele` ou o nome da VPN).
    nets_off: Option<Vec<String>>,
    /// Só na leitura: as redes deste PC (direto, as VPNs instaladas e o relé).
    networks: Option<Vec<String>>,
    show_game: Option<bool>,
    name: Option<String>,
    /// `online`, `away`, `busy` ou `invisible`.
    status: Option<String>,
    /// Recado (até 60 letras; vazio = nenhum).
    note: Option<String>,
    /// Minha foto, PNG em base64 (vazio = nenhuma).
    avatar: Option<String>,
    /// Tipos de aviso (`message`, `friendRequest`, `invite`, `group`...) ligados ou não.
    notify: Option<HashMap<String, bool>>,
    dnd: Option<bool>,
    /// Microfone e saída pelo nome (vazio: o padrão do Windows).
    mic: Option<String>,
    speaker: Option<String>,
    /// Tecla do aperte-para-falar (`KeyboardEvent.code`); vazio: voz contínua.
    ptt_key: Option<String>,
    /// Supressão de ruído (NS) no microfone.
    noise_suppress: Option<bool>,
    /// Cancelamento de eco (AEC) no microfone.
    echo_cancel: Option<bool>,
    /// Volume de cada amigo na voz (0 a 3 = 0–300%), por NodeId.
    volumes: Option<HashMap<String, f32>>,
    /// Mudo local de cada amigo na voz, por NodeId.
    peer_mutes: Option<HashMap<String, bool>>,
    /// Boost geral de saída na voz (0 a 3 = 0–300%).
    master_volume: Option<f32>,
    /// Ganho do microfone (0 a 2 = 0–200%).
    mic_gain: Option<f32>,
    /// Adicionar automaticamente amigos detectados na mesma VPN (mútuo).
    vpn_auto_add: Option<bool>,
    /// Mostrar quem fala por cima dos jogos (desligado) e em que canto (`tl`, `tr`, `bl`, `br`).
    hud: Option<bool>,
    hud_corner: Option<String>,
}

fn vol_key(node: &str) -> String {
    format!("social.voice.vol.{node}")
}

fn mute_key(node: &str) -> String {
    format!("social.voice.mute.{node}")
}

fn audio_of(core: &Core) -> CpalAudio {
    let pick = |k: &str| setting(core, k).filter(|v| !v.is_empty());
    CpalAudio { input: pick("social.voice.mic"), output: pick("social.voice.speaker") }
}

/// Dispositivos, DSP (NS + AEC), boost geral, ganho do microfone e volumes/mudos gravados.
fn apply_voice_settings(core: &Core, s: &Social) {
    s.set_audio(Arc::new(audio_of(core)));
    s.set_voice_dsp(dsp_config(core));
    if let Some(v) = setting(core, "social.voice.master_vol").and_then(|v| v.parse::<f32>().ok()) {
        s.voice_set_master_volume(v);
    }
    if let Some(v) = setting(core, "social.voice.mic_gain").and_then(|v| v.parse::<f32>().ok()) {
        s.voice_set_mic_gain(v);
    }
    for f in s.friends().unwrap_or_default() {
        if let Some(v) = setting(core, &vol_key(&f.node_id)).and_then(|v| v.parse().ok()) {
            s.voice_set_volume(&f.node_id, v);
        }
        if setting(core, &mute_key(&f.node_id)).as_deref() == Some("1") {
            s.voice_set_peer_muted(&f.node_id, true);
        }
    }
}

fn dsp_config(core: &Core) -> social::voice::dsp::DspConfig {
    let flag = |k: &str| setting(core, k).map_or(true, |v| v == "1");
    social::voice::dsp::DspConfig { ns: flag("social.voice.ns"), aec: flag("social.voice.aec") }
}

fn stop_ptt(hub: &SocialHub) {
    if let Some(h) = hub.ptt_task.lock().unwrap_or_else(|e| e.into_inner()).take() {
        h.abort();
    }
}

fn ptt_is_typing(typing: &Mutex<HashSet<String>>) -> bool {
    !typing.lock().unwrap_or_else(|e| e.into_inner()).is_empty()
}

fn validate_ptt_key(raw: &str) -> CmdResult<String> {
    let next = raw.trim().to_string();
    if !next.is_empty() && launcher_core::sys::ptt::code_to_vk(&next).is_none() {
        return Err(err("invalid_argument", &next));
    }
    Ok(next)
}

fn sync_ptt(hub: &Arc<SocialHub>, core: &Core) {
    stop_ptt(hub);
    let Ok(s) = hub.get() else { return };
    if !s.in_call() {
        return;
    }
    let key = setting(core, "social.voice.ptt").unwrap_or_default();
    let Some(vk) = launcher_core::sys::ptt::code_to_vk(key.trim()) else {
        return;
    };
    let hub_ref = hub.clone();
    let typing = hub.ptt_typing.clone();
    let handle = tauri::async_runtime::spawn(async move {
        let open0 = !ptt_is_typing(&typing) && launcher_core::sys::ptt::is_vk_down(vk);
        s.voice_mute(!open0).await;
        let mut tracker = launcher_core::sys::ptt::PttTracker::new(open0);
        loop {
            tokio::time::sleep(Duration::from_millis(16)).await;
            let Ok(s) = hub_ref.get() else { return };
            if !s.in_call() {
                return;
            }
            let down = launcher_core::sys::ptt::is_vk_down(vk);
            let is_typing = ptt_is_typing(&typing);
            if let Some(muted) = tracker.step(down, is_typing) {
                s.voice_mute(muted).await;
            }
        }
    });
    if let Some(old) = hub.ptt_task.lock().unwrap_or_else(|e| e.into_inner()).replace(handle) {
        old.abort();
    }
}

/// Status gravado; o desconhecido vale Disponível.
fn parse_status(v: Option<&str>) -> social::proto::Status {
    use social::proto::Status;
    match v {
        Some("away") => Status::Away,
        Some("busy") => Status::Busy,
        Some("invisible") => Status::Invisible,
        _ => Status::Online,
    }
}

trait StatusStr {
    fn as_str(&self) -> &'static str;
}

impl StatusStr for social::proto::Status {
    fn as_str(&self) -> &'static str {
        use social::proto::Status;
        match self {
            Status::Online => "online",
            Status::Away => "away",
            Status::Busy => "busy",
            Status::Invisible => "invisible",
        }
    }
}

// ---------- Ausente sozinho ----------

/// Sem mouse nem teclado por esse tempo, Disponível vira Ausente.
const IDLE_AFTER_SECS: u64 = 10 * 60;

/// Ocioso conta só fora de jogo: o controle não mexe no contador do Windows.
pub fn is_idle(idle_secs: u64, in_game: bool) -> bool {
    !in_game && idle_secs >= IDLE_AFTER_SECS
}

/// A tela cheia avisa que o controle mexeu (o front manda no máximo a cada 30 s).
#[tauri::command]
pub fn social_input_activity() {
    launcher_core::sys::input::note_input();
}

/// Confere a cada 30 s e avisa o serviço quando muda (ele só manda presença na mudança).
pub fn spawn_idle_watch(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(30)).await;
            let hub = app.state::<AppState>().social.clone();
            let in_game = hub.game.lock().unwrap_or_else(|e| e.into_inner()).is_some();
            if let Ok(s) = hub.get() {
                s.set_idle(is_idle(launcher_core::sys::input::idle_secs(), in_game)).await;
            }
        }
    });
}

// ---------- Janela de Amigos ----------

/// Tamanho e posição gravados (`x,y,largura,altura`, lógicos).
fn friends_geometry(core: &Core) -> Option<(f64, f64, f64, f64)> {
    let v: Vec<f64> = setting(core, "social.window")?.split(',').filter_map(|p| p.parse().ok()).collect();
    (v.len() == 4 && v[2] >= 560.0 && v[3] >= 420.0).then(|| (v[0], v[1], v[2], v[3]))
}

/// O canto de cima (um pouco para dentro) cai em algum monitor ligado agora?
fn on_some_monitor(app: &AppHandle, x: f64, y: f64) -> bool {
    app.available_monitors().unwrap_or_default().iter().any(|m| {
        let s = m.scale_factor();
        let (p, z) = (m.position().to_logical::<f64>(s), m.size().to_logical::<f64>(s));
        let (cx, cy) = (x + 40.0, y + 10.0);
        cx >= p.x && cx < p.x + z.width && cy >= p.y && cy < p.y + z.height
    })
}

/// Grava a geometria da janela de Amigos se ela existe (antes de sair do app).
pub fn save_friends_if_open(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(FRIENDS_WINDOW).map(|w| w.as_ref().window()) {
        save_friends_geometry(&w);
    }
}

/// Grava onde a janela está, para abrir no mesmo lugar.
pub fn save_friends_geometry(win: &tauri::Window) {
    let (Ok(pos), Ok(size), Ok(scale)) = (win.outer_position(), win.inner_size(), win.scale_factor()) else { return };
    let (p, s) = (pos.to_logical::<f64>(scale), size.to_logical::<f64>(scale));
    let v = format!("{},{},{},{}", p.x, p.y, s.width, s.height);
    let _ = win.app_handle().state::<AppState>().core.set_setting("social.window", &v);
}

/// Abre (ou traz para a frente) a janela de Amigos; com `conv`, nessa conversa.
#[tauri::command]
pub async fn social_open_friends(
    app: AppHandle,
    state: State<'_, AppState>,
    conv: Option<String>,
    link: Option<String>,
    title: Option<String>,
) -> CmdResult<()> {
    let e = |x: tauri::Error| err("io", &x.to_string());
    // Link de amigo: fica à espera da janela, que o pega ao abrir ou pelo aviso abaixo.
    let link = link.filter(|l| FriendLink::parse(l).is_some());
    let has_link = link.is_some();
    if let Some(l) = link {
        *state.social.pending_link.lock().unwrap_or_else(|e| e.into_inner()) = Some(l);
    }
    // Id de conversa é hex; qualquer outra coisa não entra na URL.
    let conv = conv.filter(|c| !c.is_empty() && c.len() <= 128 && c.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '-'));
    let front = |w: tauri::WebviewWindow, conv: Option<String>| -> CmdResult<()> {
        w.unminimize().map_err(e)?;
        w.show().map_err(e)?;
        w.set_focus().map_err(e)?;
        if let Some(c) = conv {
            app.emit_to(FRIENDS_WINDOW, "friends-open", c).map_err(e)?;
        }
        if has_link {
            app.emit_to(FRIENDS_WINDOW, "social-open-link", ()).map_err(e)?;
        }
        Ok(())
    };
    if let Some(w) = app.get_webview_window(FRIENDS_WINDOW) {
        return front(w, conv);
    }
    let url = match &conv {
        Some(c) => format!("index.html#conv={c}"),
        None => "index.html".into(),
    };
    let title: String = title.filter(|t| !t.trim().is_empty()).unwrap_or_else(|| "Prisma Launcher".into());
    let mut b = WebviewWindowBuilder::new(&app, FRIENDS_WINDOW, WebviewUrl::App(url.into()))
        .title(title.chars().take(80).collect::<String>())
        .min_inner_size(560.0, 420.0)
        .inner_size(900.0, 640.0)
        // Barra de título do Prisma (faixa fina na página); a borda segue redimensionando.
        .decorations(false);
    match friends_geometry(&state.core) {
        Some((x, y, w, h)) if on_some_monitor(&app, x, y) => b = b.position(x, y).inner_size(w, h),
        Some((_, _, w, h)) => b = b.center().inner_size(w, h),
        None => b = b.center(),
    }
    match b.build() {
        Ok(w) => {
            let app_h = app.clone();
            w.on_window_event(move |ev| {
                if matches!(ev, tauri::WindowEvent::Destroyed) {
                    app_h.state::<AppState>().social.clear_ptt_typing(FRIENDS_WINDOW);
                }
            });
        }
        Err(x) => {
            // Dois cliques seguidos: a outra chamada já criou a janela; só traz para a frente.
            return match app.get_webview_window(FRIENDS_WINDOW) {
                Some(w) => front(w, conv),
                None => Err(e(x)),
            };
        }
    }
    crate::tray::apply_saved_palette_icon(&app);
    Ok(())
}

/// Aviso clicado na tela cheia: a principal volta para a frente.
#[tauri::command]
pub async fn social_show_main(app: AppHandle) -> CmdResult<()> {
    crate::tray::show_main(&app);
    Ok(())
}

const NOTIFY_TYPES: [&str; 5] = ["message", "friendRequest", "invite", "group", "online"];

#[tauri::command]
pub async fn social_settings_get(state: State<'_, AppState>) -> CmdResult<SocialSettings> {
    let core = &state.core;
    let flag = |k: &str, default: bool| setting(core, k).map_or(default, |v| v == "1");
    Ok(SocialSettings {
        relay: Some(setting(core, "social.relay").unwrap_or_default()),
        local_only: Some(flag("social.local_only", false)),
        nets_off: Some(social::route::parse_deny(&setting(core, "social.nets_off").unwrap_or_default())),
        networks: Some(social::route::networks().into_iter().map(String::from).collect()),
        show_game: Some(flag("social.show_game", true)),
        name: Some(setting(core, "social.name").unwrap_or_default()),
        status: Some(parse_status(setting(core, "social.status").as_deref()).as_str().into()),
        note: Some(setting(core, "social.note").unwrap_or_default()),
        avatar: Some(setting(core, "social.avatar").unwrap_or_default()),
        notify: Some(NOTIFY_TYPES.iter().map(|t| (t.to_string(), flag(&format!("social.notify.{t}"), true))).collect()),
        dnd: Some(flag("social.dnd", false)),
        mic: Some(setting(core, "social.voice.mic").unwrap_or_default()),
        speaker: Some(setting(core, "social.voice.speaker").unwrap_or_default()),
        ptt_key: Some(setting(core, "social.voice.ptt").unwrap_or_default()),
        noise_suppress: Some(flag("social.voice.ns", true)),
        echo_cancel: Some(flag("social.voice.aec", true)),
        hud: Some(flag("social.voice.hud", false)),
        hud_corner: Some(setting(core, "social.voice.hud_corner").unwrap_or_else(|| "tl".into())),
        master_volume: Some(
            setting(core, "social.voice.master_vol")
                .and_then(|v| v.parse::<f32>().ok())
                .map_or(1.0, |v| v.clamp(0.0, 3.0)),
        ),
        mic_gain: Some(
            setting(core, "social.voice.mic_gain")
                .and_then(|v| v.parse::<f32>().ok())
                .map_or(1.0, |v| v.clamp(0.0, 2.0)),
        ),
        vpn_auto_add: Some(flag("social.vpn_auto_add", false)),
        volumes: Some(
            state
                .social
                .get()
                .ok()
                .and_then(|s| s.friends().ok())
                .unwrap_or_default()
                .into_iter()
                .filter_map(|f| Some((f.node_id.clone(), setting(core, &vol_key(&f.node_id))?.parse().ok()?)))
                .collect(),
        ),
        peer_mutes: Some(
            state
                .social
                .get()
                .ok()
                .and_then(|s| s.friends().ok())
                .unwrap_or_default()
                .into_iter()
                .filter_map(|f| {
                    let muted = setting(core, &mute_key(&f.node_id))? == "1";
                    Some((f.node_id, muted))
                })
                .collect(),
        ),
    })
}

/// Status escolhido no menu da bandeja: o mesmo caminho das Configurações.
pub fn set_status_from_tray(app: &AppHandle, status: &str) {
    let app = app.clone();
    let settings = SocialSettings { status: Some(status.into()), ..Default::default() };
    tauri::async_runtime::spawn(async move {
        if let Err(e) = social_settings_set(app.clone(), app.state(), settings).await {
            tracing::warn!("status pela bandeja: {}", e.code);
        }
        // As telas abertas releem o status.
        let _ = app.emit("social-settings-changed", ());
    });
}

#[tauri::command]
pub async fn social_settings_set(app: AppHandle, state: State<'_, AppState>, settings: SocialSettings) -> CmdResult<()> {
    let core = &state.core;
    let b = |v: bool| if v { "1" } else { "0" };
    let live = state.social.social.lock().unwrap_or_else(|e| e.into_inner()).clone();
    // Foto ruim recusa o pedido inteiro antes de gravar nome e status.
    if settings.avatar.as_deref().is_some_and(|a| !a.is_empty() && social::service::decode_avatar(a).is_none()) {
        return Err(err("social_bad_avatar", "avatar"));
    }
    if let Some(v) = settings.show_game {
        core.set_setting("social.show_game", b(v))?;
        if let Some(s) = &live {
            s.set_show_game(v).await;
        }
    }
    if let Some(name) = settings.name {
        let name: String = name.trim().chars().take(32).collect();
        core.set_setting("social.name", &name)?;
        if let Some(s) = &live {
            s.set_name(&name).await;
        }
    }
    if settings.status.is_some() || settings.note.is_some() {
        if let Some(v) = &settings.status {
            core.set_setting("social.status", parse_status(Some(v)).as_str())?;
            crate::tray::refresh(&app);
        }
        if let Some(v) = &settings.note {
            let v: String = v.trim().chars().take(social::service::MAX_NOTE).collect();
            core.set_setting("social.note", &v)?;
        }
        if let Some(s) = &live {
            let note = setting(core, "social.note").filter(|n| !n.is_empty());
            s.set_status(parse_status(setting(core, "social.status").as_deref()), note).await;
        }
    }
    if let Some(v) = settings.avatar {
        let v = (!v.is_empty()).then_some(v);
        core.set_setting("social.avatar", v.as_deref().unwrap_or(""))?;
        if let Some(s) = &live {
            s.set_avatar(v).await?;
        }
    }
    for (t, on) in settings.notify.unwrap_or_default() {
        if NOTIFY_TYPES.contains(&t.as_str()) {
            core.set_setting(&format!("social.notify.{t}"), b(on))?;
        }
    }
    if let Some(v) = settings.dnd {
        core.set_setting("social.dnd", b(v))?;
    }
    if settings.mic.is_some() || settings.speaker.is_some() {
        if let Some(v) = settings.mic {
            core.set_setting("social.voice.mic", v.trim())?;
        }
        if let Some(v) = settings.speaker {
            core.set_setting("social.voice.speaker", v.trim())?;
        }
        // Vale na próxima chamada.
        if let Some(s) = &live {
            s.set_audio(Arc::new(audio_of(core)));
        }
    }
    if let Some(v) = settings.ptt_key {
        let was = setting(core, "social.voice.ptt").unwrap_or_default();
        let next = validate_ptt_key(&v)?;
        core.set_setting("social.voice.ptt", &next)?;
        if live.as_ref().is_some_and(|s| s.in_call()) {
            if next.is_empty() && !was.is_empty() {
                stop_ptt(&state.social);
                if let Some(s) = &live {
                    s.voice_mute(false).await;
                }
            } else {
                sync_ptt(&state.social, core);
            }
        }
    }
    if settings.noise_suppress.is_some() || settings.echo_cancel.is_some() {
        if let Some(v) = settings.noise_suppress {
            core.set_setting("social.voice.ns", b(v))?;
        }
        if let Some(v) = settings.echo_cancel {
            core.set_setting("social.voice.aec", b(v))?;
        }
        if let Some(s) = &live {
            s.set_voice_dsp(dsp_config(core));
        }
    }
    if settings.hud.is_some() || settings.hud_corner.is_some() {
        if let Some(v) = settings.hud {
            core.set_setting("social.voice.hud", b(v))?;
        }
        if let Some(v) = settings.hud_corner {
            core.set_setting("social.voice.hud_corner", v.trim())?;
        }
        let in_call = live.as_ref().is_some_and(|s| s.in_call());
        sync_voice_hud(&app, core, in_call);
    }
    for (node, v) in settings.volumes.unwrap_or_default() {
        let v = v.clamp(0.0, 3.0);
        core.set_setting(&vol_key(&node), &v.to_string())?;
        if let Some(s) = &live {
            s.voice_set_volume(&node, v);
        }
    }
    for (node, muted) in settings.peer_mutes.unwrap_or_default() {
        core.set_setting(&mute_key(&node), b(muted))?;
        if let Some(s) = &live {
            s.voice_set_peer_muted(&node, muted);
        }
    }
    if let Some(v) = settings.master_volume {
        let v = v.clamp(0.0, 3.0);
        core.set_setting("social.voice.master_vol", &v.to_string())?;
        if let Some(s) = &live {
            s.voice_set_master_volume(v);
        }
    }
    if let Some(v) = settings.mic_gain {
        let v = v.clamp(0.0, 2.0);
        core.set_setting("social.voice.mic_gain", &v.to_string())?;
        if let Some(s) = &live {
            s.voice_set_mic_gain(v);
        }
    }
    if let Some(v) = settings.vpn_auto_add {
        core.set_setting("social.vpn_auto_add", b(v))?;
        if let Some(s) = &live {
            s.set_vpn_auto_add(v);
        }
    }
    if let Some(v) = settings.nets_off {
        let v = social::route::clean_deny(&v);
        core.set_setting("social.nets_off", &v.join(","))?;
        if let Some(s) = &live {
            s.set_nets_off(&v).await;
        }
    }
    let mut restart = false;
    if let Some(v) = settings.local_only {
        let was = setting(core, "social.local_only").as_deref() == Some("1");
        if was != v {
            core.set_setting("social.local_only", b(v))?;
            restart = true;
        }
    }
    if let Some(relay) = settings.relay {
        let urls = parse_relays(&relay).map_err(|_| err("invalid_argument", "relay"))?;
        let norm: String = urls.iter().map(|u| u.as_str()).collect::<Vec<_>>().join(", ");
        if setting(core, "social.relay").unwrap_or_default() != norm {
            core.set_setting("social.relay", &norm)?;
            if setting(core, "social.local_only").as_deref() != Some("1") {
                restart = true;
            }
        }
    }
    if restart && live.is_some() {
        // Relay e modo local valem na subida do nó: reinicia uma vez se estiver ligado.
        stop(&state.social).await;
        start(&app).await?;
    }
    Ok(())
}

// ---------- Voz ----------

#[tauri::command]
pub async fn social_voice_join(app: AppHandle, state: State<'_, AppState>, conv: String) -> CmdResult<()> {
    state.social.get()?.voice_join(&conv).await?;
    sync_voice_hud(&app, &state.core, true);
    sync_ptt(&state.social, &state.core);
    Ok(())
}

#[tauri::command]
pub async fn social_voice_leave(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    stop_ptt(&state.social);
    state.social.get()?.voice_leave().await;
    close_voice_hud(&app);
    Ok(())
}

#[tauri::command]
pub fn social_ptt_typing(window: tauri::Window, state: State<'_, AppState>, typing: bool) {
    let mut set = state.social.ptt_typing.lock().unwrap_or_else(|e| e.into_inner());
    let label = window.label().to_string();
    if typing {
        set.insert(label);
    } else {
        set.remove(&label);
    }
}

#[tauri::command]
pub async fn social_voice_mute(state: State<'_, AppState>, muted: bool) -> CmdResult<()> {
    state.social.get()?.voice_mute(muted).await;
    Ok(())
}

#[tauri::command]
pub async fn social_voice_deafen(state: State<'_, AppState>, deaf: bool) -> CmdResult<()> {
    state.social.get()?.voice_deafen(deaf).await;
    Ok(())
}

#[tauri::command]
pub async fn social_voice_set_volume(state: State<'_, AppState>, node_id: String, volume: f32) -> CmdResult<()> {
    let v = volume.clamp(0.0, 3.0);
    state.core.set_setting(&vol_key(&node_id), &v.to_string())?;
    if let Ok(s) = state.social.get() {
        s.voice_set_volume(&node_id, v);
    }
    Ok(())
}

#[tauri::command]
pub async fn social_voice_set_peer_muted(state: State<'_, AppState>, node_id: String, muted: bool) -> CmdResult<()> {
    state.core.set_setting(&mute_key(&node_id), if muted { "1" } else { "0" })?;
    if let Ok(s) = state.social.get() {
        s.voice_set_peer_muted(&node_id, muted);
    }
    Ok(())
}

#[tauri::command]
pub async fn social_voice_set_master_volume(state: State<'_, AppState>, volume: f32) -> CmdResult<()> {
    let v = volume.clamp(0.0, 3.0);
    state.core.set_setting("social.voice.master_vol", &v.to_string())?;
    if let Ok(s) = state.social.get() {
        s.voice_set_master_volume(v);
    }
    Ok(())
}

#[tauri::command]
pub async fn social_voice_set_mic_gain(state: State<'_, AppState>, gain: f32) -> CmdResult<()> {
    let v = gain.clamp(0.0, 2.0);
    state.core.set_setting("social.voice.mic_gain", &v.to_string())?;
    if let Ok(s) = state.social.get() {
        s.voice_set_mic_gain(v);
    }
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDevices {
    inputs: Vec<String>,
    outputs: Vec<String>,
    /// Sem cancelamento de eco, a tela pede fone de ouvido.
    echo_cancel: bool,
}

#[tauri::command]
pub async fn social_audio_devices(state: State<'_, AppState>) -> CmdResult<AudioDevices> {
    let (inputs, outputs) = tauri::async_runtime::spawn_blocking(social::voice::device::list_devices)
        .await
        .map_err(|e| err("io", &e.to_string()))?;
    let echo_cancel = social::voice::dsp::has_echo_cancel() && dsp_config(&state.core).aec;
    Ok(AudioDevices { inputs, outputs, echo_cancel })
}

/// Link `prisma-launcher://amigo/...` chegou (QR ou segunda instância): mostra a janela e deixa
/// a interface perguntar antes de mandar o pedido.
pub fn open_link(app: &AppHandle, url: &str) {
    if FriendLink::parse(url).is_none() {
        return;
    }
    if let Some(state) = app.try_state::<AppState>() {
        *state.social.pending_link.lock().unwrap_or_else(|e| e.into_inner()) = Some(url.to_string());
    }
    crate::tray::show_main(app);
    let _ = app.emit("social-open-link", ());
}

/// O link de amigo que espera a interface, devolvido uma vez.
#[tauri::command]
pub fn social_take_link(state: State<'_, AppState>) -> Option<String> {
    state.social.pending_link.lock().unwrap_or_else(|e| e.into_inner()).take()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hud_hidden_when_setting_off() {
        assert_eq!(hud_corner(None, None), None);
        assert_eq!(hud_corner(Some("0"), Some("br")), None);
        assert_eq!(hud_corner(Some("1"), None), Some(Corner::TopLeft));
        assert_eq!(hud_corner(Some("1"), Some("br")), Some(Corner::BottomRight));
        assert_eq!(hud_corner(Some("1"), Some("xx")), Some(Corner::TopLeft));
    }

    #[test]
    fn idle_only_out_of_game_after_ten_minutes() {
        assert!(!is_idle(599, false));
        assert!(is_idle(600, false));
        assert!(!is_idle(3600, true));
    }

    #[test]
    fn status_round_trip() {
        for s in ["online", "away", "busy", "invisible"] {
            assert_eq!(parse_status(Some(s)).as_str(), s);
        }
        assert_eq!(parse_status(Some("??")).as_str(), "online");
        assert_eq!(parse_status(None).as_str(), "online");
    }

    #[test]
    fn notice_target_matrix() {
        assert_eq!(notice_target(true, true), Target::InApp);
        assert_eq!(notice_target(false, true), Target::Window);
        assert_eq!(notice_target(true, false), Target::Window);
        assert_eq!(notice_target(false, false), Target::Window);
    }

    #[test]
    fn parse_add_input() {
        let creds = launcher_core::sys::credentials::MemoryCredentials::default();
        let id = Identity::load_or_create(&creds).unwrap().id();
        assert!(matches!(super::parse_add_input(" 7k3m-q9px "), Ok(Add::Code(_))));
        let link = format!("prisma-launcher://amigo/{id}?nome=Ana");
        assert!(matches!(super::parse_add_input(&link), Ok(Add::Link(_))));
        let direct = format!("{id}@192.168.1.50:41234");
        assert!(matches!(super::parse_add_input(&direct), Ok(Add::Link(_))));
        assert!(super::parse_add_input(&format!("{id}@invalido")).is_err());
        assert!(super::parse_add_input("lixo qualquer").is_err());
        assert!(super::parse_add_input("https://exemplo.com/amigo").is_err());
    }

    #[test]
    fn ptt_key_validation() {
        assert_eq!(validate_ptt_key(" KeyV ").unwrap(), "KeyV");
        assert_eq!(validate_ptt_key("  ").unwrap(), "");
        assert_eq!(validate_ptt_key("Mouse2").unwrap_err().code, "invalid_argument");
        assert_eq!(validate_ptt_key("TeclaDesconhecida").unwrap_err().code, "invalid_argument");
    }
}
