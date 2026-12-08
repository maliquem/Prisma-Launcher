//! Ponte com o Prisma: uma thread dona da conexão pelo pipe nomeado, que tenta
//! conectar a cada `retry`, acompanha as capacidades anunciadas, emite
//! `CoreEvent::PrismaChanged` a cada mudança e repassa início e fim de jogo.

use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use prisma_link::{
    AudioDevice, Controller, FileItem, FilePeer, FileTransfer, FileTransferState, FpsLimit,
    GameInvite, HdrMode, MeterView, OptionValue, Page, ReplayOptions, Reply, Request, SaveState,
    ShareMode, StoreGame, cap,
};
use serde::{Deserialize, Serialize};

use crate::events::{CoreEvent, EventSink};
use crate::launch::GameSignal;

/// Intervalo entre tentativas de conexão (e entre verificações de que o Prisma segue vivo).
pub const RETRY: Duration = Duration::from_secs(10);
/// Página de downloads do Prisma, para quem ainda não o tem.
pub const RELEASES_URL: &str = "https://github.com/maliquem/Prisma/releases";
/// Quanto quem pede um convite espera pela resposta do Prisma.
const INVITE_TIMEOUT: Duration = Duration::from_secs(30);
/// Quanto quem pergunta as pastas de captura espera pela resposta do Prisma.
const CAPTURE_DIRS_TIMEOUT: Duration = Duration::from_secs(5);
/// Pedidos de opção (HDR, energia, volume...): o HDR do Windows pode levar uns segundos.
const ASK_TIMEOUT: Duration = Duration::from_secs(10);
/// Pedidos síncronos legados de saves (`SaveSlots`/`SaveGames` sem `saves.async`): falam com o Drive na thread do pipe.
const SAVE_LEGACY_TIMEOUT: Duration = Duration::from_secs(30);
/// De quanto em quanto a ponte lê os avisos do Prisma (`watch`): com o pipe cheio ele para de mandar.
const EVENTS_POLL: Duration = Duration::from_millis(250);
/// De quanto em quanto um trabalho de saves é conferido (`SaveStatus`; o contrato pede ~0,5 s).
const SAVE_POLL: Duration = Duration::from_millis(500);
/// Até quando esperar um trabalho de saves (um save grande no Drive leva minutos, não horas).
const SAVE_JOB_LIMIT: Duration = Duration::from_secs(30 * 60);

/// Prazos de resposta dos pedidos que esperam o Prisma (os testes usam prazos curtos).
#[derive(Clone, Copy)]
struct Timeouts {
    invite: Duration,
    capture_dirs: Duration,
    ask: Duration,
    slow_ask: Duration,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrismaStatus {
    pub installed: bool,
    pub connected: bool,
    pub app_version: Option<String>,
    pub caps: Vec<String>,
    /// O Prisma fala outro `protocol`: as versões não conversam, a ponte não manda nada (e `caps` fica vazio).
    pub protocol_mismatch: bool,
}

impl PrismaStatus {
    pub fn has(&self, c: &str) -> bool {
        self.connected && self.caps.iter().any(|x| x == c)
    }
}

#[derive(Clone, Debug, PartialEq, Eq, thiserror::Error)]
pub enum PrismaError {
    /// Sem conexão, ou o Prisma não anunciou a capacidade.
    #[error("prisma unavailable")]
    Unavailable,
    #[error("prisma failed: {0}")]
    Failed(String),
    /// A opção age sobre a janela do jogo, e ele não está aberto.
    #[error("no game running")]
    NoGame,
    /// O launcher ainda não sabe o exe do jogo (aberto por URI e nunca visto rodando).
    #[error("game exe unknown")]
    NoExe,
    /// O driver NVIDIA recusou o RTX HDR: ele só aceita do Prisma aberto como administrador.
    #[error("prisma needs admin")]
    NeedsAdmin,
}

/// O que a barra do Prisma mostra para um jogo; o que ela pode mudar sai das capacidades.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrismaOptions {
    pub power: Option<PowerOptions>,
    pub pad: Option<PadOptions>,
    /// Este jogo está aberto (gravar só o jogo e o volume na hora precisam dele).
    pub game_running: bool,
    /// O launcher sabe o exe do jogo; sem ele não há opções por jogo.
    pub exe_known: bool,
    /// Estado global de gravação ao vivo (mesmo sem exe do jogo).
    pub recording: bool,
    /// Alvo da gravação ao vivo (`screen` ou `game`).
    pub recording_target: Option<ShareMode>,
    /// Estado das opções do jogo, quando o Prisma tem `options`.
    pub game: Option<GameOptions>,
}

/// `Reply::Options` do Prisma.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameOptions {
    pub meter: MeterView,
    pub fps_limit: FpsLimit,
    pub hdr: Option<bool>,
    pub auto_hdr: Option<bool>,
    pub auto_hdr_windows: bool,
    pub hdr_on_launch: bool,
    /// Modo de HDR do jogo (a aba HDR do Prisma).
    pub hdr_mode: HdrMode,
    /// "HDR próprio" marcado no Prisma; `None` é a detecção automática.
    pub native_hdr: Option<bool>,
    /// O jogo tem perfil de shader ligado.
    pub shaders: bool,
    /// Preset do jogo, um de `shader_presets`; vazio sem passes ou com cadeia montada à mão.
    pub shader_preset: String,
    /// Presets que dá para escolher (`..\nome.slangp` do jogador, `pasta\nome.slangp` da biblioteca).
    pub shader_presets: Vec<String>,
    pub audio_out: Vec<AudioDevice>,
    pub audio_in: Vec<AudioDevice>,
    pub audio_out_id: String,
    pub audio_in_id: String,
    pub volume: Option<u32>,
    pub muted: bool,
    pub eq_profiles: Vec<String>,
    pub eq_profile: String,
    pub share_mode: ShareMode,
    pub recording: bool,
    pub recording_target: Option<ShareMode>,
    pub replay: ReplayOptions,
    pub fullscreenizer: bool,
    pub optimize: bool,
    pub rev: u64,
    pub invite: Option<GameInvite>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct PowerOptions {
    pub plans: Vec<PowerPlanView>,
    pub active: String,
    /// Plano fixo; vazio com a troca automática.
    pub fixed: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct PowerPlanView {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PadOptions {
    pub profiles: Vec<String>,
    /// Perfil em uso; vazio com o mapeamento desligado.
    pub active: String,
    /// O controle como teclado e mouse está ligado.
    pub mapping: bool,
    /// Parado pelo `PadStop` ou pela combinação no controle.
    pub stopped: bool,
    /// Ponte Xbox ligada para os controles configurados.
    pub bridge: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ControllerInfo {
    pub name: String,
    /// `usb` ou `bluetooth`.
    pub link: String,
    pub battery: Option<u32>,
    pub charging: bool,
    pub wired: bool,
    pub rate_hz: Option<u32>,
    pub p99_us: Option<u32>,
}

impl From<Controller> for ControllerInfo {
    fn from(c: Controller) -> Self {
        Self {
            name: c.name,
            link: c.link,
            battery: c.battery,
            charging: c.charging,
            wired: c.wired,
            rate_hz: c.rate_hz,
            p99_us: c.p99_us,
        }
    }
}

/// Estado ao vivo dos controles conectados e do mapeamento.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ControllersState {
    pub pads: Vec<ControllerInfo>,
    pub pad: Option<PadOptions>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileItemView {
    pub id: u64,
    pub name: String,
    pub is_dir: bool,
    pub bytes: u64,
    pub file_count: u32,
}

impl From<FileItem> for FileItemView {
    fn from(i: FileItem) -> Self {
        Self {
            id: i.id,
            name: i.name,
            is_dir: i.is_dir,
            bytes: i.bytes,
            file_count: i.file_count,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FilePeerView {
    pub id: String,
    pub name: String,
    pub online: bool,
    pub in_session: bool,
    pub role: String,
    pub route: String,
    pub allowed: bool,
    pub items: Vec<FileItemView>,
}

impl From<FilePeer> for FilePeerView {
    fn from(p: FilePeer) -> Self {
        Self {
            id: p.id,
            name: p.name,
            online: p.online,
            in_session: p.in_session,
            role: p.role,
            route: p.route,
            allowed: p.allowed,
            items: p.items.into_iter().map(FileItemView::from).collect(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileTransferView {
    pub id: u64,
    pub peer_id: String,
    pub share_id: u64,
    pub name: String,
    pub upload: bool,
    pub state: FileTransferState,
    pub done_bytes: u64,
    pub total_bytes: u64,
    pub rate_bps: u64,
    pub dest: Option<String>,
    pub error: Option<String>,
}

impl From<FileTransfer> for FileTransferView {
    fn from(t: FileTransfer) -> Self {
        Self {
            id: t.id,
            peer_id: t.peer_id,
            share_id: t.share_id,
            name: t.name,
            upload: t.upload,
            state: t.state,
            done_bytes: t.done_bytes,
            total_bytes: t.total_bytes,
            rate_bps: t.rate_bps,
            dest: t.dest,
            error: t.error,
        }
    }
}

/// Estado do compartilhamento de arquivos P2P (`cap::FILES`).
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrismaFilesStatus {
    pub active: bool,
    pub peers: Vec<FilePeerView>,
    pub transfers: Vec<FileTransferView>,
}

/// Uma mudança pedida pela barra do Prisma.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(tag = "key", content = "value", rename_all = "snake_case")]
pub enum PrismaSet {
    /// Vazio volta à troca automática.
    PowerPlan(String),
    PadProfile(String),
    /// Controle como teclado e mouse (`controllers.mapping`). `None` alterna.
    PadMap(Option<bool>),
    /// Pausa do mapeamento (`controllers.mapping`). `None` alterna.
    PadStop(Option<bool>),
    /// Ponte Xbox / ViGEm (`controllers.bridge`). `None` alterna.
    PadBridge(Option<bool>),
    /// Teclado na tela (`controllers.keyboard`). `None` alterna.
    Keyboard(Option<bool>),
    /// Opção guardada pelo Prisma para o exe do jogo (medidor, HDR, volume, Fullscreenizer...).
    Game(OptionValue),
    /// Liga ou para a gravação: a tela inteira ou só a janela do jogo aberto.
    Record(ShareMode),
    /// Convite do Compartilhar tela só do jogo, criado quando ele abrir.
    InviteForGame,
    /// Convite do Compartilhar tela só do jogo com permissões e modo temporário explícitos.
    InviteForGameEx {
        perms: Option<u8>,
        temporary: bool,
    },
    InviteCancel,
}

impl PrismaSet {
    pub(crate) fn needs_exe(&self) -> bool {
        matches!(
            self,
            Self::Game(_) | Self::InviteForGame | Self::InviteForGameEx { .. } | Self::InviteCancel
        )
    }
}

/// O estado que o Prisma devolve depois da mudança, quando devolve.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
pub struct PrismaSetReply {
    pub on: Option<bool>,
    pub level: Option<u32>,
}

type InviteResult = Result<(String, String), PrismaError>;
type CaptureDirsResult = Result<(PathBuf, PathBuf), PrismaError>;
type AskResult = Result<Reply, PrismaError>;

struct PendingReply<T> {
    tx: mpsc::Sender<T>,
    dead: Arc<AtomicBool>,
}

impl<T> PendingReply<T> {
    fn new(tx: mpsc::Sender<T>, dead: Arc<AtomicBool>) -> Self {
        Self { tx, dead }
    }

    fn is_dead(&self) -> bool {
        self.dead.load(Ordering::Acquire)
    }

    fn send(self, value: T) {
        let _ = self.tx.send(value);
    }
}

struct CancelOnDrop {
    dead: Arc<AtomicBool>,
    armed: bool,
}

impl CancelOnDrop {
    fn new() -> (Self, Arc<AtomicBool>) {
        let dead = Arc::new(AtomicBool::new(false));
        (Self { dead: dead.clone(), armed: true }, dead)
    }

    fn disarm(mut self) {
        self.armed = false;
    }
}

impl Drop for CancelOnDrop {
    fn drop(&mut self) {
        if self.armed {
            self.dead.store(true, Ordering::Release);
        }
    }
}

enum Cmd {
    Invite {
        perms: Option<u8>,
        temporary: bool,
        reply: PendingReply<InviteResult>,
    },
    CaptureDirs(PendingReply<CaptureDirsResult>),
    /// Pedido rápido com resposta única (protocolo 1.0 em diante).
    Ask(Request, PendingReply<AskResult>),
    /// Pedido lento (`SaveSlots`/`SaveGames` legado sem `saves.async`): vai na fila lenta com prazo maior.
    SlowAsk(Request, PendingReply<AskResult>),
}

impl Cmd {
    fn is_dead(&self) -> bool {
        match self {
            Self::Invite { reply: r, .. } => r.is_dead(),
            Self::CaptureDirs(r) => r.is_dead(),
            Self::Ask(_, r) | Self::SlowAsk(_, r) => r.is_dead(),
        }
    }
}

#[derive(Default)]
struct OptionsCache {
    epoch: u64,
    power: Option<PowerOptions>,
    pad: Option<PadOptions>,
}

impl OptionsCache {
    fn invalidate_all(&mut self) {
        self.epoch = self.epoch.wrapping_add(1);
        self.power = None;
        self.pad = None;
    }

    fn invalidate_power(&mut self) {
        self.epoch = self.epoch.wrapping_add(1);
        self.power = None;
    }

    fn invalidate_pad(&mut self) {
        self.epoch = self.epoch.wrapping_add(1);
        self.pad = None;
    }
}

#[derive(Default)]
struct MailboxInner {
    closed: bool,
    wake: bool,
    guide_dirty: bool,
    sync_games_dirty: bool,
    reconnect: VecDeque<mpsc::Sender<()>>,
    /// Sinais sem resposta (`Wait::Nothing`: `GameStarted`/`Stopped`, `OpenPage`, `SaveReplay`).
    urgent: VecDeque<Request>,
    normal: VecDeque<Cmd>,
    slow: VecDeque<Cmd>,
}

#[derive(Default)]
struct Mailbox {
    mu: Mutex<MailboxInner>,
    cv: Condvar,
}

impl Mailbox {
    fn close(&self) {
        self.mu.lock().unwrap_or_else(|e| e.into_inner()).closed = true;
        self.cv.notify_all();
    }

    fn wake(&self) {
        self.mu.lock().unwrap_or_else(|e| e.into_inner()).wake = true;
        self.cv.notify_one();
    }

    fn reconnect(&self, ack: mpsc::Sender<()>) {
        self.mu
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .reconnect
            .push_back(ack);
        self.cv.notify_one();
    }

    fn mark_guide(&self) {
        self.mu.lock().unwrap_or_else(|e| e.into_inner()).guide_dirty = true;
        self.cv.notify_one();
    }

    fn mark_sync_games(&self) {
        self.mu
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .sync_games_dirty = true;
        self.cv.notify_one();
    }

    fn push_urgent(&self, req: Request) {
        self.mu
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .urgent
            .push_back(req);
        self.cv.notify_one();
    }

    fn push_normal(&self, cmd: Cmd) {
        self.mu
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .normal
            .push_back(cmd);
        self.cv.notify_one();
    }

    fn push_slow(&self, cmd: Cmd) {
        self.mu
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .slow
            .push_back(cmd);
        self.cv.notify_one();
    }
}

type GamesCollector = Arc<dyn Fn() -> Vec<StoreGame> + Send + Sync>;

#[derive(Default)]
struct PadHold {
    /// A tela cheia está segurando o controle (entre `hold_pad_base(true)` e `hold_pad_base(false)`).
    holding: bool,
    /// Perfil do controle de antes da tela cheia, para devolver ao sair.
    before: Option<String>,
    /// Escolha explícita de `pad_profile` ou `pad_map` durante a tela cheia: não reverte para Base
    /// nem restaura o perfil anterior ao sair.
    user_override: bool,
}

pub struct PrismaBridge {
    mailbox: Arc<Mailbox>,
    status: Arc<Mutex<PrismaStatus>>,
    cache: Arc<Mutex<OptionsCache>>,
    timeouts: Timeouts,
    /// pid, exe e nome do jogo aberto pelo launcher, dos sinais de início e fim; repassado ao
    /// Prisma a cada conexão (`game_events`).
    game: Arc<Mutex<Option<GameNow>>>,
    /// Estado de retenção do perfil Base enquanto a tela cheia tem foco.
    pad_hold: Mutex<PadHold>,
    /// O overlay do launcher está aberto; repassado ao Prisma a cada conexão (`controllers.guide`).
    overlay_open: Arc<AtomicBool>,
    /// Há jogo do launcher com o overlay ligado: só então segurar o Guia é do launcher.
    guide_hold: Arc<AtomicBool>,
}

impl Drop for PrismaBridge {
    fn drop(&mut self) {
        self.mailbox.close();
    }
}

/// pid, exe e nome do jogo aberto pelo launcher.
type GameNow = (u32, String, String);

/// Como o launcher usa o Guia: com `hold`, segurar `HOLD` abre o overlay dele; sem ele (nenhum
/// jogo com o overlay), o segurar fica com o Prisma. Com o overlay aberto o Guia é do launcher.
fn guide(hold: bool, overlay_open: bool) -> Request {
    Request::LauncherGuide {
        hold_ms: if hold { crate::overlay::tap::HOLD.as_millis() as u32 } else { 0 },
        overlay_open,
    }
}

/// Perfil do Prisma sem mapeamento: o controle chega como controle, sem virar teclado e mouse.
const PAD_BASE: &str = "Base";

impl PrismaBridge {
    /// Sobe a thread da ponte. Ela termina quando a última referência à ponte cai.
    pub fn start(
        pipe: String,
        app_version: String,
        retry: Duration,
        sink: EventSink,
    ) -> Arc<PrismaBridge> {
        Self::start_with_games(pipe, app_version, retry, sink, Arc::new(Vec::new))
    }

    pub fn start_with_games(
        pipe: String,
        app_version: String,
        retry: Duration,
        sink: EventSink,
        games: GamesCollector,
    ) -> Arc<PrismaBridge> {
        let timeouts = Timeouts {
            invite: INVITE_TIMEOUT,
            capture_dirs: CAPTURE_DIRS_TIMEOUT,
            ask: ASK_TIMEOUT,
            slow_ask: SAVE_LEGACY_TIMEOUT,
        };
        Self::start_with(pipe, app_version, retry, timeouts, sink, games)
    }

    /// Só para testes de fora deste módulo: `start` com o prazo do `capture_dirs` à escolha.
    #[cfg(test)]
    pub(crate) fn start_with_capture_timeout(
        pipe: String,
        retry: Duration,
        capture_dirs: Duration,
        sink: EventSink,
    ) -> Arc<PrismaBridge> {
        let timeouts = Timeouts {
            invite: INVITE_TIMEOUT,
            capture_dirs,
            ask: ASK_TIMEOUT,
            slow_ask: SAVE_LEGACY_TIMEOUT,
        };
        Self::start_with(pipe, "0.1.0".into(), retry, timeouts, sink, Arc::new(Vec::new))
    }

    /// Como `start`, com os prazos à escolha (os testes usam prazos curtos).
    fn start_with(
        pipe: String,
        app_version: String,
        retry: Duration,
        timeouts: Timeouts,
        sink: EventSink,
        games: GamesCollector,
    ) -> Arc<PrismaBridge> {
        let mailbox = Arc::new(Mailbox::default());
        let mb = mailbox.clone();
        let status = Arc::new(Mutex::new(PrismaStatus::default()));
        let shared = status.clone();
        let cache = Arc::new(Mutex::new(OptionsCache::default()));
        let shared_cache = cache.clone();
        let overlay_open = Arc::new(AtomicBool::new(false));
        let overlay = overlay_open.clone();
        let guide_hold = Arc::new(AtomicBool::new(false));
        let hold = guide_hold.clone();
        let game = Arc::new(Mutex::new(None));
        let playing = game.clone();
        thread::Builder::new()
            .name("prisma-bridge".into())
            .spawn(move || {
                let conn = Conn {
                    overlay_open: &overlay,
                    guide_hold: &hold,
                    game: &playing,
                    games: games.as_ref(),
                };
                run(
                    &pipe,
                    &app_version,
                    retry,
                    timeouts,
                    &mb,
                    &shared,
                    &shared_cache,
                    &sink,
                    conn,
                )
            })
            .expect("não consegui criar a thread da ponte com o Prisma");
        Arc::new(PrismaBridge {
            mailbox,
            status,
            cache,
            timeouts,
            game,
            pad_hold: Mutex::new(PadHold::default()),
            overlay_open,
            guide_hold,
        })
    }

    /// Estado atual; `installed` fica `false` (o `Core` completa pelo registro).
    pub fn status(&self) -> PrismaStatus {
        self.status
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    pub fn has(&self, c: &str) -> bool {
        self.status.lock().unwrap_or_else(|e| e.into_inner()).has(c)
    }

    /// Enfileira o reenvio da lista de jogos das lojas se o Prisma estiver conectado com `cap::GAMES`.
    pub fn sync_games(&self) {
        if self.has(cap::GAMES) {
            self.mailbox.mark_sync_games();
        }
    }

    /// Repassa início e fim de jogo se o Prisma anunciou `game_events`; senão descarta.
    /// Nunca bloqueia: só põe na fila da thread.
    pub fn signal(&self, s: GameSignal) {
        {
            let mut g = self.game.lock().unwrap_or_else(|e| e.into_inner());
            match &s {
                GameSignal::Started { pid, exe, name } => {
                    *g = Some((*pid, exe.to_string_lossy().into_owned(), name.clone()))
                }
                GameSignal::Stopped { pid } if g.as_ref().is_some_and(|(p, ..)| p == pid) => {
                    *g = None
                }
                GameSignal::Stopped { .. } => {}
            }
        }
        if !self.has(cap::GAME_EVENTS) {
            return;
        }
        let req = match s {
            GameSignal::Started { pid, exe, name } => Request::GameStarted {
                pid,
                exe: exe.to_string_lossy().into_owned(),
                name,
            },
            GameSignal::Stopped { pid } => Request::GameStopped { pid },
        };
        self.mailbox.push_urgent(req);
    }

    fn send(&self, needed: &str, req: Request) -> Result<(), PrismaError> {
        if !self.has(needed) {
            return Err(PrismaError::Unavailable);
        }
        self.mailbox.push_urgent(req);
        Ok(())
    }

    pub fn open_page(&self, page: Page) -> Result<(), PrismaError> {
        let needed = match page {
            Page::Meter => cap::PAGE_METER,
            Page::Share => cap::PAGE_SHARE,
            Page::GameProfile => cap::PAGE_GAME_PROFILE,
            Page::Energy => cap::PAGE_ENERGY,
            Page::Fullscreen => cap::PAGE_FULLSCREEN,
            Page::Sound => cap::PAGE_SOUND,
            Page::Hdr => cap::PAGE_HDR,
            Page::Nvidia => cap::PAGE_NVIDIA,
            Page::Capture => cap::PAGE_CAPTURE,
            Page::Controllers => cap::PAGE_CONTROLLERS,
            Page::Backup => cap::PAGE_BACKUP,
            Page::Shaders => cap::PAGE_SHADERS,
            Page::Unknown => return Err(PrismaError::Unavailable),
        };
        if self.has(needed) {
            allow_foreground();
        }
        self.send(needed, Request::OpenPage { page })
    }

    /// Pede um convite e espera até 30 s pelo código e o link. Sem resposta no prazo,
    /// `Failed("timeout")` (e a ponte larga a conexão para tentar de novo).
    pub fn share_invite(&self) -> Result<(String, String), PrismaError> {
        self.share_invite_ex(None, false)
    }

    /// Pede um convite com permissões (`share_perms::WATCH`/`PLAY`) e modo temporário opcionais.
    pub fn share_invite_ex(
        &self,
        perms: Option<u8>,
        temporary: bool,
    ) -> Result<(String, String), PrismaError> {
        if !self.has(cap::SHARE_INVITE) {
            return Err(PrismaError::Unavailable);
        }
        let perms = perms.filter(|_| self.has(cap::SHARE_INVITE_PERMS));
        let temporary = temporary && self.has(cap::SHARE_TEMP);
        let (otx, orx) = mpsc::channel();
        let (guard, dead) = CancelOnDrop::new();
        self.mailbox.push_slow(Cmd::Invite {
            perms,
            temporary,
            reply: PendingReply::new(otx, dead),
        });
        let res = match orx.recv_timeout(self.timeouts.invite) {
            Ok(r) => r,
            Err(RecvTimeoutError::Timeout) => return Err(PrismaError::Failed("timeout".into())),
            Err(RecvTimeoutError::Disconnected) => return Err(PrismaError::Unavailable),
        };
        guard.disarm();
        res
    }

    /// Revoga imediatamente todos os acessos temporários de espectadores/jogadores no Prisma.
    pub fn share_revoke_temp(&self) -> Result<(), PrismaError> {
        self.ask(cap::SHARE_TEMP, Request::ShareRevokeTemp)?;
        Ok(())
    }

    /// Entra diretamente em uma transmissão usando o link/código de convite pelo Prisma local.
    pub fn share_join(&self, link: String) -> Result<(), PrismaError> {
        let link = clean_nonempty(&link).ok_or_else(|| PrismaError::Failed("invalid link".into()))?;
        self.ask(cap::SHARE_JOIN, Request::ShareJoin { link })?;
        Ok(())
    }

    /// Pergunta ao Prisma onde guarda capturas e replays: `(capturas, replays)`. Bloqueia até
    /// 5 s (chame fora da thread da interface); sem resposta no prazo, `Failed("timeout")` e a
    /// ponte larga a conexão para tentar de novo, como no convite.
    pub fn capture_dirs(&self) -> Result<(PathBuf, PathBuf), PrismaError> {
        if !self.has(cap::CAPTURE_DIRS) {
            return Err(PrismaError::Unavailable);
        }
        let (otx, orx) = mpsc::channel();
        let (guard, dead) = CancelOnDrop::new();
        self.mailbox.push_normal(Cmd::CaptureDirs(PendingReply::new(otx, dead)));
        let res = match orx.recv_timeout(self.timeouts.capture_dirs) {
            Ok(r) => r,
            Err(RecvTimeoutError::Timeout) => return Err(PrismaError::Failed("timeout".into())),
            Err(RecvTimeoutError::Disconnected) => return Err(PrismaError::Unavailable),
        };
        guard.disarm();
        res
    }

    /// O overlay do launcher abriu ou fechou: o Prisma deixa o Guia com o launcher enquanto ele está
    /// aberto. Nunca bloqueia; sem conexão, vale na próxima.
    pub fn set_overlay_open(&self, open: bool) {
        self.overlay_open.store(open, Ordering::Relaxed);
        self.send_guide();
    }

    /// Há (ou não) jogo do launcher com o overlay ligado. Sem nenhum, o Prisma volta a cuidar de
    /// segurar o Guia, para o botão não ficar sem função. Só manda se mudou.
    pub fn set_guide_hold(&self, hold: bool) {
        if self.guide_hold.swap(hold, Ordering::Relaxed) != hold {
            self.send_guide();
        }
    }

    fn send_guide(&self) {
        if self.has(cap::CONTROLLERS_GUIDE) {
            self.mailbox.mark_guide();
        }
    }

    pub fn save_replay(&self) -> Result<(), PrismaError> {
        self.send(cap::SAVE_REPLAY, Request::SaveReplay)
    }

    /// Tela cheia aberta (`on`): põe o perfil Base e anota o de antes. Chamar de novo repõe o
    /// Base se o Prisma trocou (ele escolhe o perfil de novo a cada troca de foco ou de tela
    /// cheia), salvo quando a pessoa mudou manualmente `pad_profile` ou `pad_map` durante a tela
    /// cheia. Fechada: devolve o perfil de antes (se não houve troca manual) e limpa o estado.
    pub fn hold_pad_base(&self, on: bool) -> Result<(), PrismaError> {
        let mut hold = self.pad_hold.lock().unwrap_or_else(|e| e.into_inner());
        if !on {
            hold.holding = false;
            if hold.user_override {
                hold.before = None;
                hold.user_override = false;
                return Ok(());
            }
            let Some(name) = hold.before.clone() else {
                return Ok(());
            };
            // Só esquece o perfil de antes depois de voltar a ele: com timeout, tenta de novo.
            self.ask(cap::CONTROLLERS_MAPPING, Request::SetPadProfile { name })?;
            self.cache.lock().unwrap_or_else(|e| e.into_inner()).invalidate_pad();
            hold.before = None;
            return Ok(());
        }
        hold.holding = true;
        if hold.user_override {
            return Ok(());
        }
        let active = match self.ask(cap::CONTROLLERS_MAPPING, Request::PadProfiles)? {
            Reply::PadProfiles { active, .. } => active,
            _ => return Ok(()),
        };
        // Vazio: mapeamento desligado, o controle já chega como controle.
        if active.is_empty() || active == PAD_BASE {
            return Ok(());
        }
        self.ask(
            cap::CONTROLLERS_MAPPING,
            Request::SetPadProfile {
                name: PAD_BASE.into(),
            },
        )?;
        self.cache.lock().unwrap_or_else(|e| e.into_inner()).invalidate_pad();
        hold.before.get_or_insert(active);
        Ok(())
    }

    /// Desconectado: tenta o pipe agora (o Prisma acabou de ser aberto).
    pub fn wake(&self) {
        self.mailbox.wake();
    }

    /// Fecha a conexão atual (se houver) e refaz o `Hello` para ler capacidades atualizadas do Prisma.
    pub fn reconnect(&self) {
        let (tx, rx) = mpsc::channel();
        self.mailbox.reconnect(tx);
        let _ = rx.recv_timeout(self.timeouts.ask + Duration::from_secs(1));
    }

    /// Pedido de saves (`saves`; `SaveDownload` pede `saves.download`; `SaveGames`, `saves.games`).
    /// Trabalhos (`SaveJob` em `busy`) são acompanhados com `SaveStatus`. Quando o Prisma publica
    /// `saves.async`, `SaveSlots`/`SaveGames` viram `SaveSlotsJob`/`SaveGamesJob` na fila normal;
    /// sem `saves.async`, caem na fila lenta legada com prazo maior sem derrubar o pipe.
    pub fn save(&self, req: Request) -> Result<Reply, PrismaError> {
        self.save_polling(req, SAVE_POLL, SAVE_JOB_LIMIT)
    }

    fn save_polling(&self, req: Request, poll: Duration, limit: Duration) -> Result<Reply, PrismaError> {
        let mut translated_slots = false;
        let mut translated_games = false;
        let has_async = self.has(cap::SAVES_ASYNC);
        let (needed, wire_req, slow) = match req {
            Request::SaveDownload { .. } => (cap::SAVES_DOWNLOAD, req, false),
            Request::SaveGames => {
                if !self.has(cap::SAVES_GAMES) {
                    return Err(PrismaError::Unavailable);
                }
                if has_async {
                    translated_games = true;
                    (cap::SAVES_ASYNC, Request::SaveGamesJob, false)
                } else {
                    (cap::SAVES_GAMES, Request::SaveGames, true)
                }
            }
            Request::SaveGamesJob => {
                if !self.has(cap::SAVES_GAMES) {
                    return Err(PrismaError::Unavailable);
                }
                (cap::SAVES_ASYNC, Request::SaveGamesJob, false)
            }
            Request::SaveSlots { game } => {
                if has_async {
                    translated_slots = true;
                    (cap::SAVES_ASYNC, Request::SaveSlotsJob { game }, false)
                } else {
                    (cap::SAVES, Request::SaveSlots { game }, true)
                }
            }
            Request::SaveSlotsJob { .. } => (cap::SAVES_ASYNC, req, false),
            other => (cap::SAVES, other, false),
        };
        let deadline = std::time::Instant::now() + limit;
        let mut reply = if slow {
            self.ask_reply_slow(needed, wire_req)?
        } else {
            self.ask_reply(needed, wire_req)?
        };
        while let Reply::SaveJob { job, state: SaveState::Busy } = reply {
            if std::time::Instant::now() >= deadline {
                return Err(PrismaError::Failed("timeout".into()));
            }
            thread::sleep(poll);
            reply = self.ask_reply(cap::SAVES, Request::SaveStatus { job })?;
        }
        if translated_slots
            && let Reply::SaveJob {
                state: SaveState::Done { slots: Some(slots), .. },
                ..
            } = reply
        {
            return Ok(Reply::SaveSlots { slots });
        }
        if translated_games
            && let Reply::SaveJob {
                state: SaveState::Done { games: Some(games), emulators, .. },
                ..
            } = reply
        {
            return Ok(Reply::SaveGames {
                games,
                emulators: emulators.unwrap_or_default(),
            });
        }
        Ok(reply)
    }

    /// Manda um pedido que sempre tem resposta e espera por ela; `Reply::Failed` vira erro.
    fn ask(&self, needed: &str, req: Request) -> Result<Reply, PrismaError> {
        match self.ask_reply(needed, req)? {
            Reply::Failed { reason, .. } => Err(PrismaError::Failed(reason)),
            r => Ok(r),
        }
    }

    /// Como `ask`, mas devolve o `Reply::Failed` inteiro, com o código.
    fn ask_reply(&self, needed: &str, req: Request) -> Result<Reply, PrismaError> {
        self.ask_queued(needed, req, false, self.timeouts.ask)
    }

    fn ask_reply_slow(&self, needed: &str, req: Request) -> Result<Reply, PrismaError> {
        self.ask_queued(needed, req, true, self.timeouts.slow_ask)
    }

    fn ask_queued(
        &self,
        needed: &str,
        req: Request,
        slow: bool,
        timeout: Duration,
    ) -> Result<Reply, PrismaError> {
        if !self.has(needed) {
            return Err(PrismaError::Unavailable);
        }
        let (otx, orx) = mpsc::channel();
        let (guard, dead) = CancelOnDrop::new();
        let pending = PendingReply::new(otx, dead);
        let cmd = if slow { Cmd::SlowAsk(req, pending) } else { Cmd::Ask(req, pending) };
        if slow {
            self.mailbox.push_slow(cmd);
        } else {
            self.mailbox.push_normal(cmd);
        }
        let res = match orx.recv_timeout(timeout + Duration::from_secs(1)) {
            Ok(r) => r,
            Err(RecvTimeoutError::Timeout) => return Err(PrismaError::Failed("timeout".into())),
            Err(RecvTimeoutError::Disconnected) => return Err(PrismaError::Unavailable),
        };
        guard.disarm();
        res
    }

    /// Pede ao Prisma que abra o jogo, quando a escolha dele na aba HDR do Prisma é o HDR do Prisma:
    /// só assim o HDR entra antes do jogo criar a imagem. `false` quando o Prisma não abriu (sem
    /// ele, versão antiga ou jogo com outra escolha), e então o launcher abre como sempre.
    pub fn launch_hdr(&self, exe: &std::path::Path, args: &[String], working_dir: Option<&std::path::Path>) -> bool {
        let working_dir = if self.has(cap::LAUNCH_HDR_WORKDIR) {
            working_dir
                .filter(|p| p.is_absolute() && p.is_dir())
                .and_then(|p| {
                    let s = p.to_string_lossy();
                    (!s.contains('"') && !s.chars().any(char::is_control)).then(|| s.into_owned())
                })
        } else {
            None
        };
        let req = Request::LaunchGame {
            exe: exe.display().to_string(),
            args: args.to_vec(),
            working_dir,
        };
        self.ask(cap::LAUNCH_HDR, req).is_ok()
    }

    /// pid do jogo `exe` se ele é o que está aberto; 0 senão.
    fn pid_for(&self, exe: &str) -> u32 {
        match &*self.game.lock().unwrap_or_else(|e| e.into_inner()) {
            Some((pid, e, _)) if e.eq_ignore_ascii_case(exe) => *pid,
            _ => 0,
        }
    }

    fn power_options(&self) -> Option<PowerOptions> {
        let watch = self.has(cap::WATCH);
        let epoch = if watch {
            let c = self.cache.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(p) = c.power.clone() {
                return Some(p);
            }
            c.epoch
        } else {
            0
        };
        let power = match self.ask(cap::POWER_PLAN, Request::PowerPlans) {
            Ok(Reply::PowerPlans { plans, active, fixed, .. }) => Some(PowerOptions {
                plans: plans
                    .into_iter()
                    .map(|p| PowerPlanView { id: p.id, name: p.name })
                    .collect(),
                active,
                fixed,
            }),
            _ => None,
        };
        if watch && let Some(ref p) = power {
            let mut c = self.cache.lock().unwrap_or_else(|e| e.into_inner());
            if c.epoch == epoch && self.has(cap::WATCH) {
                c.power = Some(p.clone());
            }
        }
        power
    }

    fn pad_options(&self) -> Option<PadOptions> {
        let watch = self.has(cap::WATCH);
        let epoch = if watch {
            let c = self.cache.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(p) = c.pad.clone() {
                return Some(p);
            }
            c.epoch
        } else {
            0
        };
        let pad = match self.ask(cap::CONTROLLERS_MAPPING, Request::PadProfiles) {
            Ok(Reply::PadProfiles {
                profiles,
                active,
                mapping,
                stopped,
                bridge,
            }) => Some(PadOptions {
                profiles,
                active,
                mapping,
                stopped,
                bridge,
            }),
            _ => None,
        };
        if watch && let Some(ref p) = pad {
            let mut c = self.cache.lock().unwrap_or_else(|e| e.into_inner());
            if c.epoch == epoch && self.has(cap::WATCH) {
                c.pad = Some(p.clone());
            }
        }
        pad
    }

    /// Controles conectados ao vivo e estado do mapeamento.
    pub fn controllers(&self) -> ControllersState {
        let pads = match self.ask(cap::CONTROLLERS, Request::Controllers) {
            Ok(Reply::Controllers { pads }) => pads.into_iter().map(ControllerInfo::from).collect(),
            _ => Vec::new(),
        };
        ControllersState {
            pads,
            pad: self.pad_options(),
        }
    }

    /// O que dá para mudar daqui para o jogo `exe`, com energia, perfis do controle e as opções
    /// do jogo já perguntados ao Prisma. Uma pergunta que falha só tira aquela parte da barra.
    pub fn options(&self, exe: Option<&str>) -> PrismaOptions {
        let power = self.power_options();
        let pad = self.pad_options();
        let pid = exe.map_or(0, |e| self.pid_for(e));
        let game = exe.and_then(|exe| {
            match self.ask(
                cap::OPTIONS,
                Request::Options {
                    exe: exe.into(),
                    pid,
                },
            ) {
                Ok(Reply::Options {
                    meter,
                    fps_limit,
                    hdr,
                    auto_hdr,
                    auto_hdr_windows,
                    hdr_on_launch,
                    hdr_mode,
                    native_hdr,
                    shaders,
                    shader_preset,
                    shader_presets,
                    audio_out,
                    audio_in,
                    audio_out_id,
                    audio_in_id,
                    volume,
                    muted,
                    eq_profiles,
                    eq_profile,
                    share_mode,
                    recording,
                    recording_target,
                    replay,
                    fullscreenizer,
                    optimize,
                    rev,
                    invite,
                }) => Some(GameOptions {
                    meter,
                    fps_limit,
                    hdr,
                    auto_hdr,
                    auto_hdr_windows,
                    hdr_on_launch,
                    hdr_mode,
                    native_hdr,
                    shaders,
                    shader_preset,
                    shader_presets,
                    audio_out,
                    audio_in,
                    audio_out_id,
                    audio_in_id,
                    volume,
                    muted,
                    eq_profiles,
                    eq_profile,
                    share_mode,
                    recording,
                    recording_target,
                    replay,
                    fullscreenizer,
                    optimize,
                    rev,
                    invite,
                }),
                Ok(other) => {
                    tracing::warn!(%exe, reply = ?other, "resposta inesperada do Prisma para Options");
                    None
                }
                Err(err) => {
                    tracing::warn!(%exe, %err, "falha ao ler opções do jogo no Prisma");
                    None
                }
            }
        });
        let (recording, recording_target) = if let Some(g) = &game {
            (g.recording, g.recording_target)
        } else if self.has(cap::RECORD_STATE) {
            match self.ask(
                cap::OPTIONS,
                Request::Options {
                    exe: String::new(),
                    pid: 0,
                },
            ) {
                Ok(Reply::Options {
                    recording,
                    recording_target,
                    ..
                }) => (recording, recording_target),
                _ => (false, None),
            }
        } else {
            (false, None)
        };
        PrismaOptions {
            power,
            pad,
            game_running: pid != 0,
            exe_known: exe.is_some(),
            recording,
            recording_target,
            game,
        }
    }

    /// Aplica a mudança para o jogo `exe` (`None`: exe ainda desconhecido).
    pub fn set(&self, exe: Option<&str>, s: PrismaSet) -> Result<PrismaSetReply, PrismaError> {
        let exe_of = || exe.map(str::to_owned).ok_or(PrismaError::NoExe);
        // O Prisma só diz "não consegui gravar"; com o RTX HDR a causa é o driver, que pede administrador
        // (a aba HDR do Prisma mostra o mesmo motivo).
        let rtx = matches!(s, PrismaSet::Game(OptionValue::HdrMode(HdrMode::Rtx)));
        let pid = exe.map_or(0, |e| self.pid_for(e));
        let (needed, req) = match s {
            PrismaSet::PowerPlan(id) => (cap::POWER_PLAN, Request::SetPowerPlan { id }),
            PrismaSet::PadProfile(name) => {
                (cap::CONTROLLERS_MAPPING, Request::SetPadProfile { name })
            }
            PrismaSet::PadMap(on) => (cap::CONTROLLERS_MAPPING, Request::PadMap { on }),
            PrismaSet::PadStop(on) => (cap::CONTROLLERS_MAPPING, Request::PadStop { on }),
            PrismaSet::PadBridge(on) => (cap::CONTROLLERS_BRIDGE, Request::PadBridge { on }),
            PrismaSet::Keyboard(on) => (cap::CONTROLLERS_KEYBOARD, Request::Keyboard { on }),
            PrismaSet::Game(option) => (
                option_cap(&option),
                Request::SetOption {
                    exe: exe_of()?,
                    pid,
                    option,
                },
            ),
            PrismaSet::Record(ShareMode::Screen) => (cap::RECORD_SCREEN, Request::RecordScreen),
            PrismaSet::Record(ShareMode::Game) if pid == 0 => {
                let live_rec = self.has(cap::RECORD_STATE)
                    && matches!(
                        self.ask(
                            cap::OPTIONS,
                            Request::Options {
                                exe: exe.unwrap_or("").into(),
                                pid: 0,
                            },
                        ),
                        Ok(Reply::Options { recording: true, .. })
                    );
                if !live_rec {
                    return Err(PrismaError::NoGame);
                }
                (cap::RECORD_WINDOW, Request::RecordWindow { pid: 0 })
            }
            PrismaSet::Record(ShareMode::Game) => {
                (cap::RECORD_WINDOW, Request::RecordWindow { pid })
            }
            PrismaSet::InviteForGame => (
                cap::SHARE_INVITE_GAME,
                Request::ShareInviteForGame {
                    exe: exe_of()?,
                    minutes: None,
                    to: None,
                    perms: None,
                    temporary: None,
                },
            ),
            PrismaSet::InviteForGameEx { perms, temporary } => (
                cap::SHARE_INVITE_GAME,
                Request::ShareInviteForGame {
                    exe: exe_of()?,
                    minutes: None,
                    to: None,
                    perms: perms.filter(|_| self.has(cap::SHARE_INVITE_PERMS)),
                    temporary: (temporary && self.has(cap::SHARE_TEMP)).then_some(true),
                },
            ),
            PrismaSet::InviteCancel => (
                cap::SHARE_INVITE_GAME,
                Request::ShareInviteCancel { exe: exe_of()? },
            ),
        };
        let is_power = matches!(&req, Request::SetPowerPlan { .. });
        let is_pad = matches!(
            &req,
            Request::SetPadProfile { .. }
                | Request::PadMap { .. }
                | Request::PadStop { .. }
                | Request::PadBridge { .. }
        );
        let is_pad_override = matches!(&req, Request::SetPadProfile { .. } | Request::PadMap { .. });
        // Serializa trocas manuais de perfil/mapeamento com `hold_pad_base` para evitar corrida.
        let mut pad_hold = is_pad_override.then(|| self.pad_hold.lock().unwrap_or_else(|e| e.into_inner()));
        let reply = match self.ask_reply(needed, req)? {
            // O Prisma só diz "Não consegui gravar a escolha."; com RTX é o driver NVIDIA pedindo admin.
            Reply::Failed { code, .. } if rtx && code == prisma_link::fail::FAILED => {
                return Err(PrismaError::NeedsAdmin);
            }
            Reply::Failed { reason, .. } => return Err(PrismaError::Failed(reason)),
            r => r,
        };
        if let Some(hold) = pad_hold.as_deref_mut()
            && hold.holding
        {
            hold.user_override = true;
            hold.before = None;
        }
        if is_power {
            self.cache.lock().unwrap_or_else(|e| e.into_inner()).invalidate_power();
        } else if is_pad {
            self.cache.lock().unwrap_or_else(|e| e.into_inner()).invalidate_pad();
        }
        Ok(match reply {
            Reply::Toggled { on } => PrismaSetReply {
                on: Some(on),
                level: None,
            },
            Reply::Volume { level, muted } => PrismaSetReply {
                on: Some(!muted),
                level: Some(level),
            },
            _ => PrismaSetReply::default(),
        })
    }
}

pub(crate) fn clean_nonempty(s: &str) -> Option<String> {
    let t = s.trim();
    (!t.is_empty() && !t.chars().any(char::is_control)).then(|| t.to_owned())
}

pub(crate) fn clean_paths(paths: &[String]) -> Option<Vec<String>> {
    if paths.is_empty() {
        return None;
    }
    paths.iter().map(|p| clean_nonempty(p)).collect()
}

pub(crate) fn clean_optional(opt: Option<String>) -> Option<Option<String>> {
    match opt {
        Some(s) => {
            if s.chars().any(char::is_control) {
                return None;
            }
            let t = s.trim();
            Some((!t.is_empty()).then(|| t.to_owned()))
        }
        None => Some(None),
    }
}

impl PrismaBridge {
    pub fn files_status(&self) -> Result<PrismaFilesStatus, PrismaError> {
        match self.ask(cap::FILES, Request::FilesStatus)? {
            Reply::FilesStatus {
                active,
                peers,
                transfers,
            } => Ok(PrismaFilesStatus {
                active,
                peers: peers.into_iter().map(FilePeerView::from).collect(),
                transfers: transfers.into_iter().map(FileTransferView::from).collect(),
            }),
            _ => Err(PrismaError::Failed("unexpected reply".into())),
        }
    }

    pub fn files_set_active(&self, on: bool) -> Result<(), PrismaError> {
        self.ask(cap::FILES, Request::FilesSetActive { on })?;
        Ok(())
    }

    pub fn files_add(&self, paths: Vec<String>) -> Result<(), PrismaError> {
        let clean = clean_paths(&paths).ok_or_else(|| PrismaError::Failed("invalid paths".into()))?;
        self.ask(cap::FILES, Request::FilesAdd { paths: clean })?;
        Ok(())
    }

    pub fn files_remove(&self, id: u64) -> Result<(), PrismaError> {
        self.ask(cap::FILES, Request::FilesRemove { id })?;
        Ok(())
    }

    pub fn files_download(
        &self,
        peer_id: String,
        share_id: u64,
        dest: Option<String>,
    ) -> Result<u64, PrismaError> {
        let peer_id =
            clean_nonempty(&peer_id).ok_or_else(|| PrismaError::Failed("invalid peer_id".into()))?;
        let dest =
            clean_optional(dest).ok_or_else(|| PrismaError::Failed("invalid dest".into()))?;
        match self.ask(
            cap::FILES,
            Request::FilesDownload {
                peer_id,
                share_id,
                dest,
            },
        )? {
            Reply::FileTransferStarted { transfer_id } => Ok(transfer_id),
            _ => Err(PrismaError::Failed("unexpected reply".into())),
        }
    }

    pub fn files_cancel(&self, transfer_id: u64) -> Result<(), PrismaError> {
        self.ask(cap::FILES, Request::FilesCancel { transfer_id })?;
        Ok(())
    }

    pub fn files_identity(&self) -> Result<(String, String, Vec<String>), PrismaError> {
        match self.ask(cap::FILES_SHARE, Request::FilesIdentity)? {
            Reply::FilesIdentity { main_id, files_id, addrs } => Ok((main_id, files_id, addrs)),
            _ => Err(PrismaError::Failed("unexpected reply".into())),
        }
    }

    pub fn files_add_targeted(
        &self,
        paths: Vec<String>,
        allow_peers: Vec<String>,
        exclusive: bool,
    ) -> Result<(String, String, Vec<String>, Vec<FileItemView>), PrismaError> {
        let clean = clean_paths(&paths).ok_or_else(|| PrismaError::Failed("invalid paths".into()))?;
        let peers: Vec<String> = allow_peers.into_iter().filter_map(|p| clean_nonempty(&p)).collect();
        match self.ask(
            cap::FILES_SHARE,
            Request::FilesAddTargeted { paths: clean, allow_peers: peers, exclusive },
        )? {
            Reply::FilesAdded { main_id, files_id, addrs, items } => {
                Ok((main_id, files_id, addrs, items.into_iter().map(FileItemView::from).collect()))
            }
            _ => Err(PrismaError::Failed("unexpected reply".into())),
        }
    }

    pub fn files_download_from(
        &self,
        peer_id: String,
        files_id: Option<String>,
        addrs: Vec<String>,
        share_id: u64,
        dest: Option<String>,
    ) -> Result<u64, PrismaError> {
        let peer_id =
            clean_nonempty(&peer_id).ok_or_else(|| PrismaError::Failed("invalid peer_id".into()))?;
        let files_id =
            clean_optional(files_id).ok_or_else(|| PrismaError::Failed("invalid files_id".into()))?;
        let dest =
            clean_optional(dest).ok_or_else(|| PrismaError::Failed("invalid dest".into()))?;
        let clean_addrs: Vec<String> = addrs.into_iter().filter_map(|a| clean_nonempty(&a)).collect();
        match self.ask(
            cap::FILES_SHARE,
            Request::FilesDownloadFrom {
                peer_id,
                files_id,
                addrs: clean_addrs,
                share_id,
                dest,
            },
        )? {
            Reply::FileTransferStarted { transfer_id } => Ok(transfer_id),
            _ => Err(PrismaError::Failed("unexpected reply".into())),
        }
    }
}

/// Cada opção de jogo pede a própria capacidade no Prisma para opções novas não irem para uma
/// versão que ainda não as entende.
fn option_cap(option: &OptionValue) -> &'static str {
    match option {
        OptionValue::FpsLimit(_) => cap::METER_FPS_LIMIT,
        OptionValue::AutoHdr(_) => cap::HDR_AUTO,
        OptionValue::AudioOut(_) | OptionValue::AudioIn(_) => cap::SOUND_DEVICES,
        OptionValue::ShareMode(_) => cap::SHARE_MODE,
        OptionValue::Replay(_) => cap::REPLAY_OPTIONS,
        OptionValue::Fullscreenizer(_) => cap::FULLSCREENIZER,
        OptionValue::Optimize(_) => cap::OPTIMIZE,
        OptionValue::Meter(_) => cap::METER_ON_LAUNCH,
        OptionValue::HdrOnLaunch(_) => cap::HDR_ON_LAUNCH,
        OptionValue::Volume(_) => cap::SOUND_GAME_VOLUME,
        OptionValue::EqProfile(_) => cap::SOUND_EQ,
        OptionValue::HdrMode(_) => cap::HDR_MODE,
        OptionValue::NativeHdr(_) => cap::HDR_NATIVE,
        OptionValue::Shaders(_) => cap::SHADERS,
        OptionValue::ShaderPreset(_) => cap::SHADERS_PRESET,
        OptionValue::Unknown(_) => cap::OPTIONS,
    }
}

/// Margem para `{"type":"games","games":[],"first":false}` (~42 bytes).
const GAMES_OVERHEAD: usize = 64;

/// Parte `games` em lotes cujo quadro JSON completo fique abaixo de `MAX_FRAME`. Lista vazia gera um
/// lote vazio para limpar os jogos de lojas guardados antes no Prisma.
pub fn store_game_batches(games: &[StoreGame]) -> Vec<Vec<StoreGame>> {
    let limit = prisma_link::MAX_FRAME as usize;
    let mut batches: Vec<Vec<StoreGame>> = Vec::new();
    let mut cur: Vec<StoreGame> = Vec::new();
    let mut used = GAMES_OVERHEAD;
    for g in games {
        let Ok(item_len) = serde_json::to_vec(g).map(|v| v.len()) else {
            continue;
        };
        if GAMES_OVERHEAD + item_len >= limit {
            tracing::warn!(name = %g.name, "store game exceeds MAX_FRAME, skipping");
            continue;
        }
        let sep = usize::from(!cur.is_empty());
        if used + sep + item_len >= limit {
            batches.push(std::mem::take(&mut cur));
            used = GAMES_OVERHEAD;
        }
        used += usize::from(!cur.is_empty()) + item_len;
        cur.push(g.clone());
    }
    if !cur.is_empty() || batches.is_empty() {
        batches.push(cur);
    }
    batches
}

/// Grava o status novo e emite `PrismaChanged` se ele mudou.
fn publish(shared: &Mutex<PrismaStatus>, sink: &EventSink, new: PrismaStatus) {
    {
        let mut cur = shared.lock().unwrap_or_else(|e| e.into_inner());
        if *cur == new {
            return;
        }
        *cur = new.clone();
    }
    sink(CoreEvent::PrismaChanged { status: new });
}

/// O launcher está em primeiro plano quando o usuário clica: cede a vez para o Prisma poder
/// trazer a própria janela para frente (senão o Windows só pisca o ícone na barra).
fn allow_foreground() {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::UI::WindowsAndMessaging::{ASFW_ANY, AllowSetForegroundWindow};
        let _ = AllowSetForegroundWindow(ASFW_ANY);
    }
}

enum Flow {
    Retry,
    Reconnect(mpsc::Sender<()>),
    Exit,
}

enum Work {
    Urgent(Request),
    Guide,
    SyncGames,
    Normal(Cmd),
    Slow(Cmd),
}

enum NextWork {
    Work(Work),
    Reconnect(mpsc::Sender<()>),
    Timeout,
    Exit,
}

impl Mailbox {
    fn clear_disconnected(m: &mut MailboxInner) {
        m.guide_dirty = false;
        m.sync_games_dirty = false;
        m.urgent.clear();
        while let Some(c) = m.normal.pop_front() {
            refuse(c);
        }
        while let Some(c) = m.slow.pop_front() {
            refuse(c);
        }
    }

    fn wait_idle(&self, retry: Duration) -> Flow {
        let deadline = Instant::now() + retry;
        let mut m = self.mu.lock().unwrap_or_else(|e| e.into_inner());
        loop {
            Self::clear_disconnected(&mut m);
            let woke = std::mem::take(&mut m.wake);
            if m.closed {
                return Flow::Exit;
            }
            if let Some(ack) = m.reconnect.pop_front() {
                return Flow::Reconnect(ack);
            }
            if woke {
                return Flow::Retry;
            }
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Flow::Retry;
            }
            m = self
                .cv
                .wait_timeout(m, left)
                .unwrap_or_else(|e| e.into_inner())
                .0;
        }
    }

    fn wait_mute(&self, timeout: Duration) -> Option<Flow> {
        let mut m = self.mu.lock().unwrap_or_else(|e| e.into_inner());
        let check = |m: &mut MailboxInner| {
            m.wake = false;
            Self::clear_disconnected(m);
            if m.closed {
                return Some(Flow::Exit);
            }
            m.reconnect.pop_front().map(Flow::Reconnect)
        };
        if let Some(f) = check(&mut m) {
            return Some(f);
        }
        let (mut m, _) = self
            .cv
            .wait_timeout(m, timeout)
            .unwrap_or_else(|e| e.into_inner());
        check(&mut m)
    }

    fn next_work(&self, timeout: Duration) -> NextWork {
        let pop = |m: &mut MailboxInner| -> Option<NextWork> {
            m.wake = false;
            if m.closed {
                return Some(NextWork::Exit);
            }
            if let Some(ack) = m.reconnect.pop_front() {
                return Some(NextWork::Reconnect(ack));
            }
            if let Some(req) = m.urgent.pop_front() {
                return Some(NextWork::Work(Work::Urgent(req)));
            }
            if std::mem::take(&mut m.guide_dirty) {
                return Some(NextWork::Work(Work::Guide));
            }
            if std::mem::take(&mut m.sync_games_dirty) {
                return Some(NextWork::Work(Work::SyncGames));
            }
            if let Some(cmd) = m.normal.pop_front() {
                return Some(NextWork::Work(Work::Normal(cmd)));
            }
            if let Some(cmd) = m.slow.pop_front() {
                return Some(NextWork::Work(Work::Slow(cmd)));
            }
            None
        };
        let mut m = self.mu.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(n) = pop(&mut m) {
            return n;
        }
        let (mut m, _) = self
            .cv
            .wait_timeout(m, timeout)
            .unwrap_or_else(|e| e.into_inner());
        pop(&mut m).unwrap_or(NextWork::Timeout)
    }

    /// Drena sinais sem resposta (`Wait::Nothing`) ou aborto (`Reconnect`/`Exit`) durante uma espera no pipe.
    fn take_during_wait(&self) -> (Vec<Request>, Option<Flow>) {
        let mut m = self.mu.lock().unwrap_or_else(|e| e.into_inner());
        let urgent = m.urgent.drain(..).collect();
        let abort = if m.closed {
            Some(Flow::Exit)
        } else {
            m.reconnect.pop_front().map(Flow::Reconnect)
        };
        (urgent, abort)
    }
}

/// Responde um comando quando não há conexão.
fn refuse(cmd: Cmd) {
    match cmd {
        Cmd::Invite { reply, .. } => reply.send(Err(PrismaError::Unavailable)),
        Cmd::CaptureDirs(reply) => reply.send(Err(PrismaError::Unavailable)),
        Cmd::Ask(_, reply) | Cmd::SlowAsk(_, reply) => reply.send(Err(PrismaError::Unavailable)),
    }
}

/// Espera `retry` sem conexão, recusando os comandos que chegarem. `Flow::Exit` quando a
/// ponte foi solta e a thread deve terminar.
fn idle(retry: Duration, mailbox: &Mailbox) -> Flow {
    mailbox.wait_idle(retry)
}

#[cfg(not(windows))]
fn run(
    _pipe: &str,
    _app_version: &str,
    retry: Duration,
    _timeouts: Timeouts,
    mailbox: &Mailbox,
    _shared: &Mutex<PrismaStatus>,
    _cache: &Mutex<OptionsCache>,
    _sink: &EventSink,
    _conn: Conn,
) {
    loop {
        match idle(retry, mailbox) {
            Flow::Retry => continue,
            Flow::Reconnect(ack) => {
                let _ = ack.send(());
            }
            Flow::Exit => return,
        }
    }
}

#[cfg(windows)]
fn run(
    pipe: &str,
    app_version: &str,
    retry: Duration,
    timeouts: Timeouts,
    mailbox: &Mailbox,
    shared: &Mutex<PrismaStatus>,
    cache: &Mutex<OptionsCache>,
    sink: &EventSink,
    conn: Conn,
) {
    use prisma_link::Client;

    let mut pending_ack: Option<mpsc::Sender<()>> = None;
    loop {
        let mut client = match Client::connect(pipe, app_version).or_else(|e| {
            // O servidor pode estar entre DisconnectNamedPipe e ConnectNamedPipe logo após droparmos o pipe.
            if pending_ack.is_some() {
                thread::sleep(Duration::from_millis(25));
                Client::connect(pipe, app_version)
            } else {
                Err(e)
            }
        }) {
            Ok(c) => c,
            Err(_) => {
                if let Some(ack) = pending_ack.take() {
                    let _ = ack.send(());
                }
                match idle(retry, mailbox) {
                    Flow::Retry => continue,
                    Flow::Reconnect(ack) => {
                        pending_ack = Some(ack);
                        continue;
                    }
                    Flow::Exit => return,
                }
            }
        };
        let caps = client.capabilities();
        let mismatch = caps.protocol != prisma_link::PROTOCOL;
        tracing::info!(version = %caps.app_version, protocol = caps.protocol, caps = ?caps.caps, "conectado ao Prisma");
        cache.lock().unwrap_or_else(|e| e.into_inner()).invalidate_all();
        publish(
            shared,
            sink,
            PrismaStatus {
                installed: false,
                connected: true,
                app_version: Some(caps.app_version.clone()),
                caps: if mismatch { Vec::new() } else { caps.caps.clone() },
                protocol_mismatch: mismatch,
            },
        );
        if mismatch {
            if let Some(ack) = pending_ack.take() {
                let _ = ack.send(());
            }
        }
        // Depois do `publish`: um `set_overlay_open` ou `signal` de antes dele só mudou o estado
        // lido aqui; um de depois também vai pela fila (repetir é inofensivo no Prisma).
        let next = if mismatch {
            mute(&mut client, retry, mailbox)
        } else if !subscribe(&mut client, timeouts, conn) {
            if let Some(ack) = pending_ack.take() {
                let _ = ack.send(());
            }
            Flow::Retry
        } else {
            if let Some(ack) = pending_ack.take() {
                let _ = ack.send(());
            }
            serve_connection(&mut client, retry, timeouts, mailbox, sink, cache, conn)
        };
        tracing::info!("conexão com o Prisma encerrada");
        cache.lock().unwrap_or_else(|e| e.into_inner()).invalidate_all();
        publish(shared, sink, PrismaStatus::default());
        match next {
            Flow::Retry => {}
            Flow::Reconnect(ack) => pending_ack = Some(ack),
            Flow::Exit => return,
        }
    }
}

/// O estado do launcher que cada conexão nova repassa ao Prisma.
#[derive(Clone, Copy)]
struct Conn<'a> {
    overlay_open: &'a AtomicBool,
    guide_hold: &'a AtomicBool,
    game: &'a Mutex<Option<GameNow>>,
    games: &'a (dyn Fn() -> Vec<StoreGame> + Send + Sync),
}

#[cfg(windows)]
fn send_store_games(client: &mut prisma_link::Client, timeout: Duration, games: &[StoreGame]) -> bool {
    for (i, batch) in store_game_batches(games).into_iter().enumerate() {
        let req = Request::Games {
            games: batch,
            first: i == 0,
        };
        if client.send(&req).is_err() || client.recv_timeout(timeout).is_err() {
            return false;
        }
    }
    true
}

/// O que vale só para esta conexão: os avisos de opções (`watch`), o Guia (`controllers.guide`),
/// os jogos instalados das lojas (`games`) e o jogo já aberto (`game_events`, para as capturas irem
/// à pasta dele). Prisma sem as capacidades não recebe nada. `false` se a conexão caiu.
#[cfg(windows)]
fn subscribe(client: &mut prisma_link::Client, timeouts: Timeouts, conn: Conn) -> bool {
    let caps = client.capabilities().caps.clone();
    let has = |c: &str| caps.iter().any(|x| x == c);
    let mut reqs = Vec::new();
    if has(cap::WATCH) {
        reqs.push(Request::Watch);
    }
    if has(cap::CONTROLLERS_GUIDE) {
        reqs.push(guide(conn.guide_hold.load(Ordering::Relaxed), conn.overlay_open.load(Ordering::Relaxed)));
    }
    let game_events = has(cap::GAME_EVENTS);
    // Todos respondem `Done`.
    let answered = reqs
        .iter()
        .all(|r| client.send(r).is_ok() && client.recv_timeout(timeouts.ask).is_ok());
    if !answered {
        return false;
    }
    if has(cap::GAMES) && !send_store_games(client, timeouts.ask, &(conn.games)()) {
        return false;
    }
    let game = conn.game.lock().unwrap_or_else(|e| e.into_inner()).clone();
    match game {
        // Sem resposta, como o `signal`.
        Some((pid, exe, name)) if game_events => {
            client.send(&Request::GameStarted { pid, exe, name }).is_ok()
        }
        _ => true,
    }
}

/// Prisma de outro protocolo: segura a conexão sem mandar nada (todo pedido é recusado) até ela cair.
/// `Flow::Exit` quando a ponte foi solta.
#[cfg(windows)]
fn mute(client: &mut prisma_link::Client, retry: Duration, mailbox: &Mailbox) -> Flow {
    loop {
        if client.events().is_err() {
            return Flow::Retry;
        }
        if let Some(flow) = mailbox.wait_mute(retry.min(EVENTS_POLL)) {
            return flow;
        }
    }
}

#[cfg(windows)]
fn flush_events(
    client: &mut prisma_link::Client,
    sink: &EventSink,
    cache: &Mutex<OptionsCache>,
) -> Result<(), Flow> {
    let events = client.events().map_err(|_| Flow::Retry)?;
    for ev in events {
        match ev {
            Reply::OptionsChanged { exe } => {
                // exe vazio indica mudança global (Planos de energia / Perfis de controle / Gravação).
                if exe.is_empty() {
                    cache.lock().unwrap_or_else(|e| e.into_inner()).invalidate_all();
                }
                sink(CoreEvent::PrismaExeOptionsChanged { exe });
            }
            Reply::FilesChanged => {
                sink(CoreEvent::PrismaFilesChanged);
            }
            _ => {}
        }
    }
    Ok(())
}

/// Espera resposta em fatias de `EVENTS_POLL` para seguir encaminhando sinais urgentes (`Wait::Nothing`),
/// avisos `watch` e pedidos de `Reconnect`/`Exit` sem travar durante chamadas lentas.
#[cfg(windows)]
fn recv_reply(
    client: &mut prisma_link::Client,
    mailbox: &Mailbox,
    sink: &EventSink,
    cache: &Mutex<OptionsCache>,
    timeout: Duration,
    mut accept: impl FnMut(&Reply) -> bool,
) -> Result<Option<Reply>, Flow> {
    use std::io::ErrorKind;

    let deadline = Instant::now() + timeout;
    loop {
        // Não chamar `client.events()` antes de receber a resposta esperada: `Client::events()`
        // descarta quadros que não sejam eventos (`Some(_) => {}`), o que engole respostas rápidas.
        let (urgent, abort) = mailbox.take_during_wait();
        for req in urgent {
            if client.send(&req).is_err() {
                return Err(Flow::Retry);
            }
        }
        if let Some(flow) = abort {
            return Err(flow);
        }
        let left = deadline.saturating_duration_since(Instant::now());
        match client.recv_timeout(left.min(EVENTS_POLL)) {
            Ok(r) => {
                if accept(&r) {
                    let _ = flush_events(client, sink, cache);
                    return Ok(Some(r));
                }
            }
            Err(e) if e.kind() == ErrorKind::TimedOut => {
                if Instant::now() >= deadline {
                    return Ok(None);
                }
            }
            Err(_) => return Err(Flow::Retry),
        }
    }
}

/// Atende os comandos enquanto a conexão vive e repassa os avisos do Prisma. `Flow::Exit` quando a
/// ponte foi solta.
#[cfg(windows)]
fn serve_connection(
    client: &mut prisma_link::Client,
    retry: Duration,
    timeouts: Timeouts,
    mailbox: &Mailbox,
    sink: &EventSink,
    cache: &Mutex<OptionsCache>,
    conn: Conn,
) -> Flow {
    let has_games = client.capabilities().has(cap::GAMES);
    let has_guide = client.capabilities().has(cap::CONTROLLERS_GUIDE);

    loop {
        // Também confere a conexão: erro aqui é o Prisma que fechou.
        if let Err(flow) = flush_events(client, sink, cache) {
            return flow;
        }
        match mailbox.next_work(retry.min(EVENTS_POLL)) {
            NextWork::Exit => return Flow::Exit,
            NextWork::Reconnect(ack) => return Flow::Reconnect(ack),
            NextWork::Timeout => {}
            NextWork::Work(Work::Urgent(req)) => {
                if client.send(&req).is_err() {
                    return Flow::Retry;
                }
            }
            NextWork::Work(Work::Guide) => {
                if has_guide {
                    let req = guide(
                        conn.guide_hold.load(Ordering::Relaxed),
                        conn.overlay_open.load(Ordering::Relaxed),
                    );
                    if client.send(&req).is_err() {
                        return Flow::Retry;
                    }
                    match recv_reply(client, mailbox, sink, cache, timeouts.ask, |_| true) {
                        Ok(Some(_)) => {}
                        Ok(None) => return Flow::Retry,
                        Err(flow) => return flow,
                    }
                }
            }
            NextWork::Work(Work::SyncGames) => {
                if has_games && !send_store_games(client, timeouts.ask, &(conn.games)()) {
                    return Flow::Retry;
                }
            }
            NextWork::Work(Work::Normal(cmd) | Work::Slow(cmd)) => {
                if cmd.is_dead() {
                    continue;
                }
                match cmd {
                Cmd::Invite { perms, temporary, reply } => {
                    if client
                        .send(&Request::ShareInvite {
                            minutes: None,
                            perms,
                            temporary: temporary.then_some(true),
                        })
                        .is_err()
                    {
                        reply.send(Err(PrismaError::Unavailable));
                        return Flow::Retry;
                    }
                    let got = recv_reply(client, mailbox, sink, cache, timeouts.invite, |r| {
                        matches!(r, Reply::ShareInviteCode { .. } | Reply::ShareInviteFailed { .. })
                    });
                    match got {
                        Ok(Some(Reply::ShareInviteCode { code, link })) => {
                            reply.send(Ok((code, link)));
                        }
                        Ok(Some(Reply::ShareInviteFailed { reason })) => {
                            reply.send(Err(PrismaError::Failed(reason)));
                        }
                        Ok(Some(_)) => {}
                        Ok(None) => {
                            reply.send(Err(PrismaError::Failed("timeout".into())));
                            return Flow::Retry;
                        }
                        Err(flow) => {
                            reply.send(Err(PrismaError::Unavailable));
                            return flow;
                        }
                    }
                }
                Cmd::CaptureDirs(reply) => {
                    if client.send(&Request::CaptureDirs).is_err() {
                        reply.send(Err(PrismaError::Unavailable));
                        return Flow::Retry;
                    }
                    match recv_reply(client, mailbox, sink, cache, timeouts.capture_dirs, |_| true) {
                        Ok(Some(Reply::CaptureDirs { shots, replays })) => {
                            reply.send(Ok((PathBuf::from(shots), PathBuf::from(replays))));
                        }
                        Ok(Some(_)) => {
                            reply.send(Err(PrismaError::Failed("unexpected reply".into())));
                        }
                        Ok(None) => {
                            reply.send(Err(PrismaError::Failed("timeout".into())));
                            return Flow::Retry;
                        }
                        Err(flow) => {
                            reply.send(Err(PrismaError::Unavailable));
                            return flow;
                        }
                    }
                }
                Cmd::Ask(req, reply) => {
                    if client.send(&req).is_err() {
                        reply.send(Err(PrismaError::Unavailable));
                        return Flow::Retry;
                    }
                    match recv_reply(client, mailbox, sink, cache, timeouts.ask, |_| true) {
                        Ok(Some(r)) => {
                            reply.send(Ok(r));
                        }
                        Ok(None) => {
                            reply.send(Err(PrismaError::Failed("timeout".into())));
                            return Flow::Retry;
                        }
                        Err(flow) => {
                            reply.send(Err(PrismaError::Unavailable));
                            return flow;
                        }
                    }
                }
                Cmd::SlowAsk(req, reply) => {
                    if client.send(&req).is_err() {
                        reply.send(Err(PrismaError::Unavailable));
                        return Flow::Retry;
                    }
                    match recv_reply(client, mailbox, sink, cache, timeouts.slow_ask, |_| true) {
                        Ok(Some(r)) => {
                            reply.send(Ok(r));
                        }
                        Ok(None) => {
                            reply.send(Err(PrismaError::Failed("timeout".into())));
                            return Flow::Retry;
                        }
                        Err(flow) => {
                            reply.send(Err(PrismaError::Unavailable));
                            return flow;
                        }
                    }
                }
            }
            }
        }
    }
}

#[cfg(all(test, windows))]
mod tests {
    use std::fs::File;
    use std::os::windows::io::FromRawHandle;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::time::Instant;

    use prisma_link::{Reply, ServerInfo, read_frame, serve, write_frame};

    use super::*;

    const WAIT: Duration = Duration::from_secs(3);
    const FAST: Duration = Duration::from_millis(50);

    fn unique_name() -> String {
        static N: AtomicU32 = AtomicU32::new(0);
        format!(
            r"\\.\pipe\prisma-link-test-core-{}-{}",
            std::process::id(),
            N.fetch_add(1, Ordering::Relaxed)
        )
    }

    fn strings(caps: &[&str]) -> Vec<String> {
        caps.iter().map(|c| c.to_string()).collect()
    }

    /// Sobe `serve` numa thread solta no nome dado; cada Request vai para o canal.
    fn spawn_server_at(
        name: &str,
        caps: &[&str],
        reply: impl Fn(&Request) -> Option<Reply> + Send + 'static,
    ) -> mpsc::Receiver<Request> {
        let (tx, rx) = mpsc::channel();
        let n = name.to_owned();
        let info = ServerInfo {
            app_version: "0.15.0".into(),
            caps: strings(caps),
        };
        thread::spawn(move || {
            let _ = serve(&n, info, move |req| {
                let r = reply(&req);
                let _ = tx.send(req);
                r
            });
        });
        rx
    }

    fn spawn_server(
        caps: &[&str],
        reply: impl Fn(&Request) -> Option<Reply> + Send + 'static,
    ) -> (String, mpsc::Receiver<Request>) {
        let name = unique_name();
        let rx = spawn_server_at(&name, caps, reply);
        (name, rx)
    }

    type Events = Arc<Mutex<Vec<CoreEvent>>>;

    fn bridge(name: &str) -> (Arc<PrismaBridge>, Events) {
        bridge_with(name, INVITE_TIMEOUT, CAPTURE_DIRS_TIMEOUT)
    }

    fn bridge_with(
        name: &str,
        invite_timeout: Duration,
        capture_timeout: Duration,
    ) -> (Arc<PrismaBridge>, Events) {
        let events: Events = Arc::new(Mutex::new(Vec::new()));
        let e = events.clone();
        let sink: EventSink = Arc::new(move |ev| e.lock().unwrap().push(ev));
        let b = PrismaBridge::start_with(
            name.to_owned(),
            "0.1.0".into(),
            FAST,
            Timeouts {
                invite: invite_timeout,
                capture_dirs: capture_timeout,
                ask: capture_timeout,
                slow_ask: SAVE_LEGACY_TIMEOUT,
            },
            sink,
            Arc::new(Vec::new),
        );
        (b, events)
    }

    fn statuses(events: &Events) -> Vec<PrismaStatus> {
        events
            .lock()
            .unwrap()
            .iter()
            .map(|e| match e {
                CoreEvent::PrismaChanged { status } => status.clone(),
                other => panic!("evento inesperado {other:?}"),
            })
            .collect()
    }

    fn wait_until(what: &str, mut f: impl FnMut() -> bool) {
        let start = Instant::now();
        while !f() {
            assert!(start.elapsed() < WAIT, "esperei demais: {what}");
            thread::sleep(Duration::from_millis(10));
        }
    }

    fn connected(b: &PrismaBridge) {
        wait_until("conectar", || b.status().connected);
    }

    #[test]
    fn connects_and_reports_caps() {
        let (name, _rx) = spawn_server(&["page.meter", "save_replay"], |_| None);
        let (b, events) = bridge(&name);
        wait_until("PrismaChanged", || !statuses(&events).is_empty());
        let s = &statuses(&events)[0];
        assert!(s.connected);
        assert!(!s.installed);
        assert_eq!(s.app_version.as_deref(), Some("0.15.0"));
        assert_eq!(s.caps, strings(&["page.meter", "save_replay"]));
        assert_eq!(b.status(), *s);
    }

    #[test]
    fn retries_until_server_appears() {
        let name = unique_name();
        let (b, events) = bridge(&name);
        thread::sleep(Duration::from_millis(200));
        assert!(statuses(&events).is_empty());
        assert!(!b.status().connected);
        let _rx = spawn_server_at(&name, &["page.meter"], |_| None);
        wait_until("PrismaChanged", || !statuses(&events).is_empty());
        thread::sleep(Duration::from_millis(100));
        let all = statuses(&events);
        assert_eq!(all.len(), 1, "{all:?}");
        assert!(all[0].connected);
    }

    /// Servidor cru: cria o pipe, aceita um cliente, responde o Hello e fecha.
    fn hello_and_close(name: &str) {
        raw_server(name, &[], false);
    }

    /// Servidor cru: aceita um cliente, responde o Hello com `caps`, lê mais um pedido
    /// se `read_one` e fecha.
    fn raw_server(name: &str, caps: &[&str], read_one: bool) {
        raw_server_protocol(name, 1, caps, read_one);
    }

    fn raw_server_protocol(name: &str, protocol: u32, caps: &[&str], read_one: bool) {
        use windows::Win32::Foundation::HANDLE;
        use windows::Win32::Storage::FileSystem::{
            FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_ACCESS_DUPLEX,
        };
        use windows::Win32::System::Pipes::{
            ConnectNamedPipe, CreateNamedPipeW, PIPE_READMODE_BYTE, PIPE_TYPE_BYTE, PIPE_WAIT,
        };
        use windows::core::HSTRING;

        let h = unsafe {
            CreateNamedPipeW(
                &HSTRING::from(name),
                PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE,
                PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT,
                1,
                65_536,
                65_536,
                0,
                None,
            )
        };
        assert!(!h.is_invalid());
        let raw = h.0 as usize;
        let caps = strings(caps);
        thread::spawn(move || {
            let _ = unsafe { ConnectNamedPipe(HANDLE(raw as *mut _), None) };
            let mut f = unsafe { File::from_raw_handle(raw as *mut _) };
            let hello: Option<Request> = read_frame(&mut f).unwrap();
            assert!(matches!(hello, Some(Request::Hello { .. })));
            write_frame(
                &mut f,
                &Reply::Capabilities {
                    protocol,
                    app_version: "0.14.0".into(),
                    caps,
                },
            )
            .unwrap();
            if read_one {
                let _: Option<Request> = read_frame(&mut f).unwrap();
            }
            drop(f);
        });
    }

    /// Outro protocolo: avisa (sem caps) e não manda nada, nem os pedidos de saves.
    #[test]
    fn other_protocol_sends_nothing() {
        let name = unique_name();
        raw_server_protocol(&name, PROTOCOL_NEXT, &["saves", "game_events"], true);
        let (b, _events) = bridge(&name);
        connected(&b);
        let s = b.status();
        assert!(s.protocol_mismatch);
        assert!(s.caps.is_empty());
        assert_eq!(s.app_version.as_deref(), Some("0.14.0"));
        let target = prisma_link::SaveTarget::Game(prisma_link::SaveGame { name: "Jogo".into(), ..Default::default() });
        assert!(matches!(b.save(Request::SaveBackup { target }), Err(PrismaError::Unavailable)));
        b.signal(GameSignal::Started { pid: 1, exe: "jogo.exe".into(), name: "Jogo".into() });
        // O servidor cru lê um pedido e fecha: se a ponte tivesse mandado algo, a conexão cairia.
        thread::sleep(Duration::from_millis(300));
        assert!(b.status().connected);
    }

    const PROTOCOL_NEXT: u32 = prisma_link::PROTOCOL + 1;

    #[test]
    fn notices_server_going_away() {
        let name = unique_name();
        hello_and_close(&name);
        let (b, events) = bridge(&name);
        wait_until("cair", || statuses(&events).iter().any(|s| !s.connected));
        let all = statuses(&events);
        assert!(all[0].connected, "{all:?}");
        assert_eq!(all[0].app_version.as_deref(), Some("0.14.0"));
        assert_eq!(all[1], PrismaStatus::default());
        assert!(!b.status().connected);

        let _rx = spawn_server_at(&name, &["page.meter"], |_| None);
        wait_until("reconectar", || statuses(&events).len() >= 3);
        thread::sleep(Duration::from_millis(100));
        let all = statuses(&events);
        assert_eq!(all.len(), 3, "{all:?}");
        assert!(all[2].connected);
        assert_eq!(all[2].app_version.as_deref(), Some("0.15.0"));
    }

    #[test]
    fn missing_cap_is_unavailable() {
        let (name, rx) = spawn_server(&[], |_| None);
        let (b, _events) = bridge(&name);
        connected(&b);
        assert_eq!(b.save_replay(), Err(PrismaError::Unavailable));
        assert_eq!(b.open_page(Page::Meter), Err(PrismaError::Unavailable));
        assert_eq!(b.share_invite(), Err(PrismaError::Unavailable));
        assert!(rx.recv_timeout(Duration::from_millis(200)).is_err());
    }

    #[test]
    fn open_page_sends_request() {
        let (name, rx) = spawn_server(&["page.share"], |_| None);
        let (b, _events) = bridge(&name);
        connected(&b);
        assert_eq!(b.open_page(Page::Unknown), Err(PrismaError::Unavailable));
        assert_eq!(b.open_page(Page::Share), Ok(()));
        assert_eq!(
            rx.recv_timeout(WAIT).unwrap(),
            Request::OpenPage { page: Page::Share }
        );
    }

    #[test]
    fn invite_round_trip() {
        let (name, _rx) = spawn_server(&["share_invite"], |req| match req {
            Request::ShareInvite { .. } => Some(Reply::ShareInviteCode {
                code: "K7Q-2PX".into(),
                link: "https://l/#K7Q-2PX".into(),
            }),
            _ => None,
        });
        let (b, _events) = bridge(&name);
        connected(&b);
        assert_eq!(
            b.share_invite(),
            Ok(("K7Q-2PX".to_string(), "https://l/#K7Q-2PX".to_string()))
        );
    }

    #[test]
    fn invite_failure_is_reported() {
        let (name, _rx) = spawn_server(&["share_invite"], |req| match req {
            Request::ShareInvite { .. } => Some(Reply::ShareInviteFailed {
                reason: "sem rede".into(),
            }),
            _ => None,
        });
        let (b, _events) = bridge(&name);
        connected(&b);
        assert_eq!(
            b.share_invite(),
            Err(PrismaError::Failed("sem rede".into()))
        );
    }

    #[test]
    fn unanswered_invite_times_out_and_drops_connection() {
        let (name, rx) = spawn_server(&["share_invite", "save_replay"], |_| None);
        let (b, events) = bridge_with(&name, Duration::from_millis(300), CAPTURE_DIRS_TIMEOUT);
        wait_until("conectar", || !statuses(&events).is_empty());
        let start = Instant::now();
        assert_eq!(b.share_invite(), Err(PrismaError::Failed("timeout".into())));
        assert!(start.elapsed() < WAIT);
        assert_eq!(
            rx.recv_timeout(WAIT).unwrap(),
            Request::ShareInvite { minutes: None, perms: None, temporary: None }
        );
        // A ponte larga a conexão e volta a tentar: cai e reconecta ao mesmo servidor.
        wait_until("cair e reconectar", || statuses(&events).len() >= 3);
        let all = statuses(&events);
        assert!(all[0].connected, "{all:?}");
        assert_eq!(all[1], PrismaStatus::default());
        assert!(all[2].connected, "{all:?}");
        // A thread não ficou presa: comandos voltam a chegar.
        assert_eq!(b.save_replay(), Ok(()));
        assert_eq!(rx.recv_timeout(WAIT).unwrap(), Request::SaveReplay);
    }

    fn dirs_reply() -> Option<Reply> {
        Some(Reply::CaptureDirs {
            shots: r"C:\Videos\Prisma".into(),
            replays: r"D:\Replays".into(),
        })
    }

    #[test]
    fn launch_hdr_only_when_prisma_opens_it() {
        let workdir = tempfile::tempdir().unwrap();
        let (name, rx) = spawn_server(&["launch.hdr", "launch.hdr.working_dir"], |req| match req {
            Request::LaunchGame { exe, .. } if exe.ends_with("hdr.exe") => Some(Reply::Done),
            Request::LaunchGame { .. } => Some(Reply::Failed {
                code: "not_supported".into(),
                reason: "outro HDR".into(),
            }),
            _ => None,
        });
        let (b, _events) = bridge(&name);
        connected(&b);
        let args = vec!["-w".to_string()];
        assert!(b.launch_hdr(std::path::Path::new(r"C:\J\hdr.exe"), &args, Some(workdir.path())));
        assert_eq!(
            rx.recv_timeout(WAIT).unwrap(),
            Request::LaunchGame {
                exe: r"C:\J\hdr.exe".into(),
                args: args.clone(),
                working_dir: Some(workdir.path().display().to_string()),
            }
        );
        // Caminho relativo ou inexistente não vai em `working_dir`.
        assert!(b.launch_hdr(
            std::path::Path::new(r"C:\J\hdr.exe"),
            &[],
            Some(std::path::Path::new("relativa")),
        ));
        assert_eq!(
            rx.recv_timeout(WAIT).unwrap(),
            Request::LaunchGame {
                exe: r"C:\J\hdr.exe".into(),
                args: vec![],
                working_dir: None,
            }
        );
        assert!(!b.launch_hdr(std::path::Path::new(r"C:\J\sdr.exe"), &[], None));

        // Sem `launch.hdr.working_dir`: não manda `working_dir`.
        let (name, rx) = spawn_server(&["launch.hdr"], |_| Some(Reply::Done));
        let (b, _events) = bridge(&name);
        connected(&b);
        assert!(b.launch_hdr(std::path::Path::new(r"C:\J\hdr.exe"), &[], Some(workdir.path())));
        assert_eq!(
            rx.recv_timeout(WAIT).unwrap(),
            Request::LaunchGame {
                exe: r"C:\J\hdr.exe".into(),
                args: vec![],
                working_dir: None,
            }
        );

        // Prisma sem a capacidade: nem pergunta.
        let (name, rx) = spawn_server(&[], |_| None);
        let (b, _events) = bridge(&name);
        connected(&b);
        assert!(!b.launch_hdr(std::path::Path::new(r"C:\J\hdr.exe"), &[], Some(workdir.path())));
        assert!(rx.recv_timeout(Duration::from_millis(200)).is_err());
    }

    /// Ponta a ponta com o Prisma de verdade: a versão de desenvolvimento dele roda ao lado da que
    /// está em uso servindo `PRISMA_LINK_PIPE`, e `PRISMA_TEST_GAME` é um jogo com o HDR do Prisma
    /// no config dela. `cargo test -p launcher-core launch_hdr_real_prisma -- --ignored`
    #[test]
    #[ignore]
    fn launch_hdr_real_prisma() {
        let name = std::env::var("PRISMA_LINK_PIPE").expect("PRISMA_LINK_PIPE");
        let game = std::env::var("PRISMA_TEST_GAME").expect("PRISMA_TEST_GAME");
        let (b, _events) = bridge(&name);
        connected(&b);
        assert!(b.status().has(cap::LAUNCH_HDR), "{:?}", b.status());
        assert!(b.launch_hdr(std::path::Path::new(&game), &[], None));
        // Fora do HDR do Prisma: o Prisma recusa e o launcher abre do jeito de sempre.
        assert!(!b.launch_hdr(std::path::Path::new(r"C:\Windows\notepad.exe"), &[], None));
    }

    #[test]
    fn capture_dirs_answered() {
        let (name, rx) = spawn_server(&["capture_dirs"], |req| match req {
            Request::CaptureDirs => dirs_reply(),
            _ => None,
        });
        let (b, _events) = bridge(&name);
        connected(&b);
        assert_eq!(
            b.capture_dirs(),
            Ok((
                PathBuf::from(r"C:\Videos\Prisma"),
                PathBuf::from(r"D:\Replays")
            ))
        );
        assert_eq!(rx.recv_timeout(WAIT).unwrap(), Request::CaptureDirs);
    }

    #[test]
    fn options_and_set_round_trip() {
        let caps = [
            "power.plan",
            "controllers.mapping",
            "options",
            "meter.on_launch",
            "sound.eq",
            "capture.record_window",
            "game_events",
        ];
        let exe = r"C:\Jogos\Jogo\jogo.exe";
        let (name, rx) = spawn_server(&caps, |req| match req {
            Request::PowerPlans => Some(Reply::PowerPlans {
                plans: vec![prisma_link::PowerPlan {
                    id: "a".into(),
                    name: "Equilibrado".into(),
                }],
                active: "a".into(),
                fixed: String::new(),
                auto: true,
            }),
            Request::PadProfiles => Some(Reply::Failed {
                code: "busy".into(),
                reason: "ocupado".into(),
            }),
            Request::Options { pid, .. } => Some(Reply::Options {
                meter: MeterView::Compact,
                fps_limit: FpsLimit::Manual((*pid).max(60)),
                hdr: None,
                auto_hdr: None,
                auto_hdr_windows: false,
                hdr_on_launch: true,
                audio_out: vec![],
                audio_in: vec![],
                audio_out_id: String::new(),
                audio_in_id: String::new(),
                volume: Some(40),
                eq_profiles: vec!["FPS".into(), "Música".into()],
                eq_profile: "FPS".into(),
                hdr_mode: HdrMode::Prisma,
                native_hdr: Some(true),
                shaders: true,
                shader_preset: r"crt\a.slangp".into(),
                shader_presets: vec![r"..\meu.slangp".into(), r"crt\a.slangp".into()],
                muted: false,
                share_mode: ShareMode::Screen,
                recording: true,
                recording_target: Some(ShareMode::Game),
                replay: ReplayOptions {
                    on: true,
                    secs: 30,
                    target: ShareMode::Screen,
                    resolution: prisma_link::ReplayResolution::Native,
                    hdr: false,
                },
                fullscreenizer: false,
                optimize: true,
                rev: 1,
                invite: None,
            }),
            Request::SetOption { .. } => Some(Reply::Done),
            Request::RecordWindow { .. } => Some(Reply::Toggled { on: true }),
            _ => None,
        });
        let (b, _events) = bridge(&name);
        connected(&b);
        let o = b.options(Some(exe));
        assert_eq!(o.power.unwrap().plans[0].name, "Equilibrado");
        // Pergunta que falha só some da barra.
        assert_eq!(o.pad, None);
        let g = o.game.unwrap();
        assert!(g.hdr_on_launch && g.optimize && !o.game_running);
        assert_eq!(
            (g.hdr_mode, g.native_hdr, g.shaders, g.shader_preset.as_str(), g.shader_presets.len()),
            (HdrMode::Prisma, Some(true), true, r"crt\a.slangp", 2)
        );
        assert_eq!(g.eq_profiles, vec!["FPS".to_string(), "Música".to_string()]);
        assert_eq!(g.eq_profile, "FPS");
        assert!(g.recording);
        assert_eq!(g.recording_target, Some(ShareMode::Game));
        assert_eq!(g.fps_limit, FpsLimit::Manual(60));
        // Sem exe não há opções do jogo nem mudança nelas.
        assert_eq!(b.options(None).game, None);
        let meter = PrismaSet::Game(OptionValue::Meter(MeterView::Full));
        assert_eq!(b.set(None, meter.clone()), Err(PrismaError::NoExe));
        assert_eq!(b.set(Some(exe), meter), Ok(PrismaSetReply::default()));
        // Gravar só o jogo precisa dele aberto.
        let rec = PrismaSet::Record(ShareMode::Game);
        assert_eq!(b.set(Some(exe), rec.clone()), Err(PrismaError::NoGame));
        b.signal(GameSignal::Started {
            pid: 77,
            exe: PathBuf::from(r"c:\jogos\jogo\JOGO.exe"),
            name: "Jogo".into(),
        });
        assert!(b.options(Some(exe)).game_running);
        assert_eq!(b.set(Some(exe), rec).unwrap().on, Some(true));
        let sent: Vec<Request> = rx.try_iter().collect();
        assert!(sent.contains(&Request::RecordWindow { pid: 77 }));
        assert!(sent.contains(&Request::SetOption {
            exe: exe.into(),
            pid: 0,
            option: OptionValue::Meter(MeterView::Full),
        }));
        b.signal(GameSignal::Stopped { pid: 77 });
        assert!(!b.options(Some(exe)).game_running);
    }

    #[test]
    fn rtx_hdr_refused_means_prisma_needs_admin() {
        let (name, _rx) = spawn_server(&["hdr.mode"], |req| match req {
            Request::SetOption { option: OptionValue::HdrMode(HdrMode::Rtx), exe, .. } => Some(Reply::Failed {
                // Sem placa NVIDIA o Prisma diz outra coisa: aí não é falta de admin.
                code: if exe.contains("sem_nvidia") { "not_supported" } else { "failed" }.into(),
                reason: "Não consegui gravar a escolha.".into(),
            }),
            Request::SetOption { .. } => Some(Reply::Failed {
                code: "failed".into(),
                reason: "Não consegui gravar a escolha.".into(),
            }),
            _ => None,
        });
        let (b, _events) = bridge(&name);
        connected(&b);
        let exe = Some(r"C:\Jogos\Jogo\jogo.exe");
        let rtx = PrismaSet::Game(OptionValue::HdrMode(HdrMode::Rtx));
        assert_eq!(b.set(exe, rtx.clone()), Err(PrismaError::NeedsAdmin));
        assert!(matches!(b.set(Some(r"C:\sem_nvidia.exe"), rtx), Err(PrismaError::Failed(_))));
        // Outra opção recusada segue com o motivo do Prisma.
        let auto = PrismaSet::Game(OptionValue::HdrMode(HdrMode::Auto));
        assert!(matches!(b.set(exe, auto), Err(PrismaError::Failed(_))));
    }

    #[test]
    fn save_job_is_polled_until_it_ends_and_download_needs_its_cap() {
        let polls = Arc::new(AtomicU32::new(0));
        let p = polls.clone();
        let (name, rx) = spawn_server(&["saves"], move |req| match req {
            Request::SaveBackup { .. } => Some(Reply::SaveJob { job: 4, state: SaveState::Busy }),
            Request::SaveStatus { job: 4 } if p.fetch_add(1, Ordering::SeqCst) < 2 => {
                Some(Reply::SaveJob { job: 4, state: SaveState::Busy })
            }
            Request::SaveStatus { job } => Some(Reply::SaveJob {
                job: *job,
                state: SaveState::Failed { code: "drive".into(), reason: "sem rede".into() },
            }),
            _ => None,
        });
        let (b, _events) = bridge(&name);
        connected(&b);
        let target = prisma_link::SaveTarget::Game(prisma_link::SaveGame { name: "Jogo".into(), ..Default::default() });
        let r = b.save_polling(Request::SaveBackup { target }, FAST, WAIT).unwrap();
        assert!(matches!(r, Reply::SaveJob { job: 4, state: SaveState::Failed { ref code, .. } } if code == "drive"));
        assert_eq!(polls.load(Ordering::SeqCst), 3);
        // Sem `saves.download` nem `saves.games` os pedidos nem saem.
        let dl = Request::SaveDownload { game: "Jogo".into(), slot: "s.zip".into(), dest: "D:\\".into() };
        assert_eq!(b.save(dl), Err(PrismaError::Unavailable));
        assert_eq!(b.save(Request::SaveGames), Err(PrismaError::Unavailable));
        assert!(rx.try_iter().all(|r| !matches!(r, Request::SaveDownload { .. } | Request::SaveGames)));

        // Com `saves.games`: lista jogos e emuladores salvos no Drive.
        let (name, _rx) = spawn_server(&["saves", "saves.games"], |req| match req {
            Request::SaveGames => Some(Reply::SaveGames {
                games: vec!["Hades II".into()],
                emulators: vec!["PCSX2".into()],
            }),
            _ => None,
        });
        let (b, _events) = bridge(&name);
        connected(&b);
        assert_eq!(
            b.save(Request::SaveGames),
            Ok(Reply::SaveGames {
                games: vec!["Hades II".into()],
                emulators: vec!["PCSX2".into()],
            })
        );
    }

    #[test]
    fn full_screen_holds_the_base_pad_profile() {
        let active = Arc::new(Mutex::new(String::from("Desktop")));
        let a = active.clone();
        let fail = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let f = fail.clone();
        let (name, rx) = spawn_server(&["controllers.mapping"], move |req| match req {
            Request::SetPadProfile { .. } if f.load(std::sync::atomic::Ordering::SeqCst) => {
                Some(Reply::Failed { code: "busy".into(), reason: "ocupado".into() })
            }
            Request::PadProfiles => Some(Reply::PadProfiles {
                profiles: vec!["Desktop".into(), "Base".into()],
                active: a.lock().unwrap().clone(),
                mapping: true,
                stopped: false,
                bridge: false,
            }),
            Request::SetPadProfile { name } => {
                *a.lock().unwrap() = name.clone();
                Some(Reply::Done)
            }
            _ => None,
        });
        let (b, _events) = bridge(&name);
        connected(&b);
        let set = |rx: &mpsc::Receiver<Request>| -> Vec<String> {
            rx.try_iter()
                .filter_map(|r| match r {
                    Request::SetPadProfile { name } => Some(name),
                    _ => None,
                })
                .collect()
        };
        b.hold_pad_base(true).unwrap();
        assert_eq!(set(&rx), ["Base"]);
        // Já no Base: nada a mandar.
        b.hold_pad_base(true).unwrap();
        assert!(set(&rx).is_empty());
        // O Prisma voltou ao Desktop ao ver a tela cheia: o Base volta, e o de antes continua o Desktop.
        *active.lock().unwrap() = "Desktop".into();
        b.hold_pad_base(true).unwrap();
        b.hold_pad_base(false).unwrap();
        assert_eq!(set(&rx), ["Base", "Desktop"]);
        // Fechar de novo não manda nada.
        b.hold_pad_base(false).unwrap();
        assert!(set(&rx).is_empty());
        // A volta falhou: o perfil de antes não se perde e a próxima tentativa o manda.
        *active.lock().unwrap() = "Desktop".into();
        b.hold_pad_base(true).unwrap();
        fail.store(true, std::sync::atomic::Ordering::SeqCst);
        assert!(b.hold_pad_base(false).is_err());
        fail.store(false, std::sync::atomic::Ordering::SeqCst);
        b.hold_pad_base(false).unwrap();
        assert_eq!(set(&rx), ["Base", "Desktop", "Desktop"]);
        // Mapeamento desligado: nada muda.
        *active.lock().unwrap() = String::new();
        b.hold_pad_base(true).unwrap();
        b.hold_pad_base(false).unwrap();
        assert!(set(&rx).is_empty());
    }

    #[test]
    fn hold_pad_base_respects_manual_pad_profile_and_pad_map_override() {
        let active = Arc::new(Mutex::new("Desktop".to_string()));
        let mapping = Arc::new(AtomicBool::new(true));
        let (active_s, mapping_s) = (active.clone(), mapping.clone());
        let (name, rx) = spawn_server(&[cap::CONTROLLERS_MAPPING], move |req| match req {
            Request::PadProfiles => Some(Reply::PadProfiles {
                profiles: vec!["Base".into(), "Desktop".into(), "FPS".into()],
                active: active_s.lock().unwrap().clone(),
                mapping: mapping_s.load(Ordering::SeqCst),
                stopped: false,
                bridge: false,
            }),
            Request::SetPadProfile { name } => {
                *active_s.lock().unwrap() = name.clone();
                Some(Reply::Done)
            }
            Request::PadMap { on } => {
                let next = on.unwrap_or(!mapping_s.load(Ordering::SeqCst));
                mapping_s.store(next, Ordering::SeqCst);
                *active_s.lock().unwrap() = if next { "Desktop".into() } else { String::new() };
                Some(Reply::Toggled { on: next })
            }
            _ => None,
        });
        let (b, _events) = bridge(&name);
        connected(&b);
        let pad_sets = |rx: &mpsc::Receiver<Request>| -> Vec<String> {
            rx.try_iter()
                .filter_map(|r| match r {
                    Request::SetPadProfile { name } => Some(name),
                    _ => None,
                })
                .collect()
        };

        // 1. Entrada na Tela Cheia protege contra "Desktop".
        b.hold_pad_base(true).unwrap();
        assert_eq!(pad_sets(&rx), ["Base"]);
        assert_eq!(active.lock().unwrap().as_str(), "Base");

        // 2. Troca manual de pad_profile durante a Tela Cheia não é revertida pelos tiques de hold_pad_base(true),
        //    nem sobrescrita pelo perfil antigo ("Desktop") ao sair (hold_pad_base(false)).
        b.set(None, PrismaSet::PadProfile("FPS".into())).unwrap();
        assert_eq!(pad_sets(&rx), ["FPS"]);
        b.hold_pad_base(true).unwrap();
        b.hold_pad_base(true).unwrap();
        b.hold_pad_base(false).unwrap();
        assert!(pad_sets(&rx).is_empty());
        assert_eq!(active.lock().unwrap().as_str(), "FPS");

        // 3. Ao entrar de novo na Tela Cheia, a flag foi limpa: volta a proteger contra "Desktop".
        *active.lock().unwrap() = "Desktop".into();
        b.hold_pad_base(true).unwrap();
        assert_eq!(pad_sets(&rx), ["Base"]);

        // 4. Troca manual de pad_map durante a Tela Cheia também registra override:
        //    religar mapeamento (ativando "Desktop") não é revertido para "Base" nem ao sair.
        b.set(None, PrismaSet::PadMap(Some(false))).unwrap();
        b.set(None, PrismaSet::PadMap(Some(true))).unwrap();
        assert_eq!(active.lock().unwrap().as_str(), "Desktop");
        let _ = pad_sets(&rx);
        b.hold_pad_base(true).unwrap();
        b.hold_pad_base(false).unwrap();
        assert!(pad_sets(&rx).is_empty());
        assert_eq!(active.lock().unwrap().as_str(), "Desktop");
    }

    #[test]
    fn set_parses_from_the_interface() {
        let s: PrismaSet =
            serde_json::from_str(r#"{"key":"game","value":{"fps_limit":{"manual":90}}}"#).unwrap();
        assert_eq!(
            s,
            PrismaSet::Game(OptionValue::FpsLimit(FpsLimit::Manual(90)))
        );
        let s: PrismaSet =
            serde_json::from_str(r#"{"key":"game","value":{"volume":null}}"#).unwrap();
        assert_eq!(s, PrismaSet::Game(OptionValue::Volume(None)));
        // HDR e shaders: o valor do modo é `snake_case`; `native_hdr` aceita `null` (detecção).
        for (json, want) in [
            (r#"{"hdr_mode":"auto10"}"#, OptionValue::HdrMode(HdrMode::Auto10)),
            (r#"{"native_hdr":null}"#, OptionValue::NativeHdr(None)),
            (r#"{"shaders":true}"#, OptionValue::Shaders(true)),
            (
                r#"{"shader_preset":"crt\\a.slangp"}"#,
                OptionValue::ShaderPreset(r"crt\a.slangp".into()),
            ),
            (
                r#"{"eq_profile":"FPS"}"#,
                OptionValue::EqProfile("FPS".into()),
            ),
        ] {
            let s: PrismaSet =
                serde_json::from_str(&format!(r#"{{"key":"game","value":{json}}}"#)).unwrap();
            assert_eq!(s, PrismaSet::Game(want));
        }
        let s: PrismaSet = serde_json::from_str(r#"{"key":"record","value":"game"}"#).unwrap();
        assert_eq!(s, PrismaSet::Record(ShareMode::Game));
        let s: PrismaSet = serde_json::from_str(r#"{"key":"invite_cancel"}"#).unwrap();
        assert_eq!(s, PrismaSet::InviteCancel);
        assert_eq!(
            serde_json::from_str::<PrismaSet>(r#"{"key":"pad_map","value":true}"#).unwrap(),
            PrismaSet::PadMap(Some(true))
        );
        assert_eq!(
            serde_json::from_str::<PrismaSet>(r#"{"key":"pad_stop","value":null}"#).unwrap(),
            PrismaSet::PadStop(None)
        );
        assert_eq!(
            serde_json::from_str::<PrismaSet>(r#"{"key":"pad_bridge","value":false}"#).unwrap(),
            PrismaSet::PadBridge(Some(false))
        );
        assert_eq!(
            serde_json::from_str::<PrismaSet>(r#"{"key":"keyboard","value":null}"#).unwrap(),
            PrismaSet::Keyboard(None)
        );
    }

    #[test]
    fn capture_dirs_without_cap_is_unavailable() {
        let (name, rx) = spawn_server(&["share_invite"], |_| dirs_reply());
        let (b, _events) = bridge(&name);
        connected(&b);
        assert_eq!(b.capture_dirs(), Err(PrismaError::Unavailable));
        assert!(rx.recv_timeout(Duration::from_millis(200)).is_err());
    }

    #[test]
    fn capture_dirs_unexpected_reply_fails() {
        let (name, _rx) = spawn_server(&["capture_dirs"], |req| match req {
            Request::CaptureDirs => Some(Reply::ShareInviteFailed { reason: "x".into() }),
            _ => None,
        });
        let (b, _events) = bridge(&name);
        connected(&b);
        assert_eq!(
            b.capture_dirs(),
            Err(PrismaError::Failed("unexpected reply".into()))
        );
    }

    #[test]
    fn capture_dirs_timeout_reconnects() {
        let (name, rx) = spawn_server(&["capture_dirs", "save_replay"], |_| None);
        let (b, events) = bridge_with(&name, INVITE_TIMEOUT, Duration::from_millis(300));
        wait_until("conectar", || !statuses(&events).is_empty());
        let start = Instant::now();
        assert_eq!(b.capture_dirs(), Err(PrismaError::Failed("timeout".into())));
        assert!(start.elapsed() < WAIT);
        assert_eq!(rx.recv_timeout(WAIT).unwrap(), Request::CaptureDirs);
        wait_until("cair e reconectar", || statuses(&events).len() >= 3);
        let all = statuses(&events);
        assert!(all[0].connected, "{all:?}");
        assert_eq!(all[1], PrismaStatus::default());
        assert!(all[2].connected, "{all:?}");
        assert_eq!(b.save_replay(), Ok(()));
        assert_eq!(rx.recv_timeout(WAIT).unwrap(), Request::SaveReplay);
    }

    #[test]
    fn invite_on_dropped_pipe_is_unavailable() {
        let name = unique_name();
        raw_server(&name, &["share_invite"], true);
        let (b, events) = bridge(&name);
        wait_until("conectar", || !statuses(&events).is_empty());
        assert_eq!(b.share_invite(), Err(PrismaError::Unavailable));
        wait_until("cair", || statuses(&events).len() >= 2);
    }

    #[test]
    fn signals_need_game_events_cap() {
        let exe = PathBuf::from(r"C:\Jogos\Hades\Hades.exe");
        let started = GameSignal::Started {
            pid: 4242,
            exe: exe.clone(),
            name: "Hades".into(),
        };

        let (name, rx) = spawn_server(&["page.meter"], |_| None);
        let (b, _events) = bridge(&name);
        connected(&b);
        b.signal(started.clone());
        assert!(rx.recv_timeout(Duration::from_millis(200)).is_err());

        let (name, rx) = spawn_server(&["game_events"], |_| None);
        let (b, _events) = bridge(&name);
        connected(&b);
        b.signal(started);
        assert_eq!(
            rx.recv_timeout(WAIT).unwrap(),
            Request::GameStarted {
                pid: 4242,
                exe: r"C:\Jogos\Hades\Hades.exe".into(),
                name: "Hades".into(),
            }
        );
        b.signal(GameSignal::Stopped { pid: 4242 });
        assert_eq!(
            rx.recv_timeout(WAIT).unwrap(),
            Request::GameStopped { pid: 4242 }
        );
    }

    #[test]
    fn disconnected_commands_fail_fast() {
        let (b, events) = bridge(&unique_name());
        let start = Instant::now();
        assert_eq!(b.open_page(Page::Meter), Err(PrismaError::Unavailable));
        assert_eq!(b.share_invite(), Err(PrismaError::Unavailable));
        assert!(start.elapsed() < Duration::from_secs(1));
        b.signal(GameSignal::Stopped { pid: 1 });
        assert!(statuses(&events).is_empty());
    }

    fn guide_req(open: bool) -> Request {
        Request::LauncherGuide { hold_ms: 1000, overlay_open: open }
    }

    #[test]
    fn guide_state_is_sent_on_connect_and_on_change() {
        let name = unique_name();
        let (b, _events) = bridge(&name);
        // Antes de conectar só guarda: vai junto na conexão.
        b.set_guide_hold(true);
        b.set_overlay_open(true);
        let rx = spawn_server_at(&name, &[cap::CONTROLLERS_GUIDE], |req| {
            matches!(req, Request::LauncherGuide { .. }).then_some(Reply::Done)
        });
        assert_eq!(rx.recv_timeout(WAIT).unwrap(), guide_req(true));
        connected(&b);
        b.set_overlay_open(false);
        assert_eq!(rx.recv_timeout(WAIT).unwrap(), guide_req(false));
        // Sem jogo com o overlay, o segurar volta ao Prisma; repetir o mesmo valor não manda nada.
        b.set_guide_hold(false);
        b.set_guide_hold(false);
        let free = Request::LauncherGuide { hold_ms: 0, overlay_open: false };
        assert_eq!(rx.recv_timeout(WAIT).unwrap(), free);
        assert!(rx.recv_timeout(Duration::from_millis(200)).is_err());
    }

    #[test]
    fn game_already_running_is_sent_on_connect() {
        let name = unique_name();
        let (b, _events) = bridge(&name);
        // O jogo abriu antes do Prisma: a conexão nova recebe o jogo, sem esperar resposta.
        b.signal(GameSignal::Started { pid: 7, exe: r"C:\g\jogo.exe".into(), name: "Jogo".into() });
        let rx = spawn_server_at(&name, &[cap::GAME_EVENTS], |_| None);
        let started = Request::GameStarted { pid: 7, exe: r"C:\g\jogo.exe".into(), name: "Jogo".into() };
        assert_eq!(rx.recv_timeout(WAIT).unwrap(), started);
        connected(&b);
        b.signal(GameSignal::Stopped { pid: 7 });
        assert_eq!(rx.recv_timeout(WAIT).unwrap(), Request::GameStopped { pid: 7 });
    }

    #[test]
    fn old_prisma_gets_no_guide() {
        let (name, rx) = spawn_server(&[cap::PAGE_METER], |_| None);
        let (b, _events) = bridge(&name);
        connected(&b);
        b.set_overlay_open(true);
        b.open_page(Page::Meter).unwrap();
        assert_eq!(rx.recv_timeout(WAIT).unwrap(), Request::OpenPage { page: Page::Meter });
    }

    #[test]
    fn options_changed_reaches_the_sink() {
        let name = unique_name();
        let (etx, erx) = mpsc::channel();
        let n = name.clone();
        thread::spawn(move || {
            let info = ServerInfo { app_version: "0.16.0".into(), caps: strings(&[cap::WATCH, cap::CAPTURE_DIRS]) };
            let _ = prisma_link::serve_events(&n, info, &erx, |_| dirs_reply(), || {});
        });
        let (b, events) = bridge(&name);
        connected(&b);
        // O Prisma descarta os avisos de antes do `Watch`: manda até um passar.
        wait_until("aviso", || {
            let _ = etx.send(Reply::OptionsChanged { exe: "g.exe".into() });
            events.lock().unwrap().iter().any(
                |e| matches!(e, CoreEvent::PrismaExeOptionsChanged { exe } if exe == "g.exe"),
            )
        });
        // Avisos no meio não viram a resposta de um pedido.
        for _ in 0..20 {
            etx.send(Reply::OptionsChanged { exe: "h.exe".into() }).unwrap();
        }
        assert!(b.capture_dirs().is_ok());
    }

    #[test]
    fn reconnect_reads_updated_caps_on_next_hello() {
        use std::sync::atomic::{AtomicBool, Ordering};
        let name = unique_name();
        let (_, erx) = mpsc::channel();
        let on = Arc::new(AtomicBool::new(false));
        let flag = on.clone();
        let n = name.clone();
        thread::spawn(move || {
            let _ = prisma_link::serve_events_with(
                &n,
                "2.4.0",
                move || {
                    if flag.load(Ordering::Relaxed) {
                        strings(&[cap::SAVES, cap::PAGE_BACKUP])
                    } else {
                        Vec::new()
                    }
                },
                &erx,
                |_| Some(Reply::Done),
                || {},
            );
        });
        let (b, _events) = bridge(&name);
        connected(&b);
        assert!(b.status().caps.is_empty());
        on.store(true, Ordering::Relaxed);
        b.reconnect();
        assert_eq!(b.status().caps, strings(&[cap::SAVES, cap::PAGE_BACKUP]));
    }

    #[test]
    fn option_value_requires_its_own_capability() {
        let (name, rx) = spawn_server(&["options", "sound.eq"], |req| match req {
            Request::SetOption { .. } => Some(Reply::Done),
            _ => None,
        });
        let (b, _events) = bridge(&name);
        connected(&b);
        let exe = Some(r"C:\Jogos\Jogo\jogo.exe");
        assert_eq!(
            b.set(exe, PrismaSet::Game(OptionValue::Shaders(true))),
            Err(PrismaError::Unavailable)
        );
        assert_eq!(
            b.set(exe, PrismaSet::Game(OptionValue::HdrMode(HdrMode::Auto))),
            Err(PrismaError::Unavailable)
        );
        assert!(rx.recv_timeout(Duration::from_millis(150)).is_err());
        assert_eq!(
            b.set(exe, PrismaSet::Game(OptionValue::EqProfile("FPS".into()))),
            Ok(PrismaSetReply::default())
        );
        assert!(matches!(
            rx.recv_timeout(WAIT).unwrap(),
            Request::SetOption {
                option: OptionValue::EqProfile(p),
                ..
            } if p == "FPS"
        ));
    }

    #[test]
    fn controllers_state_and_quick_toggles() {
        let (name, rx) = spawn_server(
            &[
                cap::CONTROLLERS,
                cap::CONTROLLERS_MAPPING,
                cap::CONTROLLERS_BRIDGE,
                cap::CONTROLLERS_KEYBOARD,
            ],
            |req| match req {
                Request::Controllers => Some(Reply::Controllers {
                    pads: vec![Controller {
                        name: "DualSense".into(),
                        link: "bluetooth".into(),
                        battery: Some(67),
                        charging: true,
                        wired: false,
                        rate_hz: Some(250),
                        p99_us: Some(4100),
                    }],
                }),
                Request::PadProfiles => Some(Reply::PadProfiles {
                    profiles: vec!["Base".into()],
                    active: "Base".into(),
                    mapping: true,
                    stopped: true,
                    bridge: true,
                }),
                Request::PadMap { on } => Some(Reply::Toggled { on: on.unwrap_or(true) }),
                Request::PadStop { on } => Some(Reply::Toggled { on: on.unwrap_or(false) }),
                Request::PadBridge { on } => Some(Reply::Toggled { on: on.unwrap_or(true) }),
                Request::Keyboard { on } => Some(Reply::Toggled { on: on.unwrap_or(true) }),
                _ => None,
            },
        );
        let (b, _events) = bridge(&name);
        connected(&b);
        let st = b.controllers();
        assert_eq!(
            st.pads,
            vec![ControllerInfo {
                name: "DualSense".into(),
                link: "bluetooth".into(),
                battery: Some(67),
                charging: true,
                wired: false,
                rate_hz: Some(250),
                p99_us: Some(4100),
            }]
        );
        assert_eq!(
            st.pad,
            Some(PadOptions {
                profiles: vec!["Base".into()],
                active: "Base".into(),
                mapping: true,
                stopped: true,
                bridge: true,
            })
        );
        assert_eq!(b.set(None, PrismaSet::PadMap(Some(false))).unwrap().on, Some(false));
        assert_eq!(b.set(None, PrismaSet::PadStop(Some(true))).unwrap().on, Some(true));
        assert_eq!(b.set(None, PrismaSet::PadBridge(None)).unwrap().on, Some(true));
        assert_eq!(b.set(None, PrismaSet::Keyboard(None)).unwrap().on, Some(true));
        let sent: Vec<Request> = std::iter::from_fn(|| rx.try_recv().ok()).collect();
        assert!(sent.contains(&Request::PadMap { on: Some(false) }));
        assert!(sent.contains(&Request::PadStop { on: Some(true) }));
        assert!(sent.contains(&Request::PadBridge { on: None }));
        assert!(sent.contains(&Request::Keyboard { on: None }));
    }

    #[test]
    fn store_game_batches_respects_max_frame_and_sends_on_connect_and_sync() {
        assert_eq!(store_game_batches(&[]), vec![Vec::<StoreGame>::new()]);
        let sample: Vec<StoreGame> = (0..450)
            .map(|i| StoreGame {
                name: format!("Jogo Muito Longo {i:04}"),
                exe: format!(r"C:\Jogos\PastaBemGrandeDoJogo_{i:04}\Binaries\Win64\GameMain_{i:04}.exe"),
                folder: format!(r"C:\Jogos\PastaBemGrandeDoJogo_{i:04}"),
                store: "Steam".into(),
                size: 1_000_000 + i as u64,
            })
            .collect();
        let batches = store_game_batches(&sample);
        assert!(batches.len() >= 2, "precisa dividir em mais de um lote");
        assert_eq!(batches.iter().map(Vec::len).sum::<usize>(), sample.len());
        for (i, batch) in batches.iter().enumerate() {
            let req = Request::Games {
                games: batch.clone(),
                first: i == 0,
            };
            let bytes = serde_json::to_vec(&req).unwrap();
            assert!(bytes.len() < prisma_link::MAX_FRAME as usize);
        }

        let name = unique_name();
        let (rx_req_tx, rx) = mpsc::channel();
        let n = name.clone();
        thread::spawn(move || {
            let _ = serve(
                &n,
                ServerInfo {
                    app_version: "2.0.0".into(),
                    caps: strings(&[cap::GAMES]),
                },
                move |req| {
                    let _ = rx_req_tx.send(req);
                    Some(Reply::Done)
                },
            );
        });
        let events: Events = Arc::new(Mutex::new(Vec::new()));
        let e = events.clone();
        let count = Arc::new(AtomicU32::new(1));
        let c = count.clone();
        let b = PrismaBridge::start_with(
            name,
            "0.1.0".into(),
            FAST,
            Timeouts {
                invite: WAIT,
                capture_dirs: WAIT,
                ask: WAIT,
                slow_ask: SAVE_LEGACY_TIMEOUT,
            },
            Arc::new(move |ev| e.lock().unwrap().push(ev)),
            Arc::new(move || {
                let n = c.load(Ordering::Relaxed);
                if n == 1 {
                    sample[..350].to_vec()
                } else {
                    sample.clone()
                }
            }),
        );
        connected(&b);
        let mut connect_batches = Vec::new();
        while let Request::Games { games, first } = rx.recv_timeout(WAIT).unwrap() {
            connect_batches.push((games.len(), first));
            if connect_batches.iter().map(|(n, _)| *n).sum::<usize>() == 350 {
                break;
            }
        }
        assert!(connect_batches[0].1);
        assert!(connect_batches.len() >= 2 && connect_batches[1..].iter().all(|(_, f)| !f));
        count.store(2, Ordering::Relaxed);
        b.sync_games();
        let mut total = 0;
        let mut sync_firsts = Vec::new();
        while total < 450 {
            let Request::Games { games, first } = rx.recv_timeout(WAIT).unwrap() else {
                panic!("esperado Request::Games");
            };
            total += games.len();
            sync_firsts.push(first);
        }
        assert!(sync_firsts[0]);
        assert!(sync_firsts[1..].iter().all(|f| !f));
    }

    #[test]
    fn record_state_without_exe_and_sync_games_ignored_without_cap() {
        use std::sync::atomic::AtomicBool;
        let caps = ["options", "capture.record_window", "capture.record_state"];
        let rec_on = Arc::new(AtomicBool::new(false));
        let rec_srv = rec_on.clone();
        let (name, rx) = spawn_server(&caps, move |req| match req {
            Request::Options { .. } => {
                let on = rec_srv.load(Ordering::Relaxed);
                Some(Reply::Options {
                    meter: MeterView::Compact,
                    fps_limit: FpsLimit::Off,
                    hdr: None,
                    auto_hdr: None,
                    auto_hdr_windows: false,
                    hdr_on_launch: false,
                    hdr_mode: HdrMode::Prisma,
                    native_hdr: None,
                    shaders: false,
                    shader_preset: String::new(),
                    shader_presets: vec![],
                    audio_out: vec![],
                    audio_in: vec![],
                    audio_out_id: String::new(),
                    audio_in_id: String::new(),
                    volume: None,
                    muted: false,
                    eq_profiles: vec![],
                    eq_profile: String::new(),
                    share_mode: ShareMode::Game,
                    recording: on,
                    recording_target: on.then_some(ShareMode::Game),
                    replay: ReplayOptions {
                        on: false,
                        secs: 30,
                        target: ShareMode::Screen,
                        resolution: prisma_link::ReplayResolution::Native,
                        hdr: false,
                    },
                    fullscreenizer: false,
                    optimize: false,
                    rev: 0,
                    invite: None,
                })
            }
            Request::RecordWindow { pid: 0 } => Some(Reply::Toggled { on: false }),
            _ => None,
        });
        let (b, _events) = bridge(&name);
        connected(&b);

        // Sem `cap::GAMES`, `sync_games` não deve enviar nem travar a conexão.
        b.sync_games();
        let off = b.options(None);
        assert!(!off.recording && off.recording_target.is_none());
        assert_eq!(b.set(None, PrismaSet::Record(ShareMode::Game)), Err(PrismaError::NoGame));

        rec_on.store(true, Ordering::Relaxed);
        let on = b.options(None);
        assert!(on.recording && on.recording_target == Some(ShareMode::Game));
        assert_eq!(b.set(None, PrismaSet::Record(ShareMode::Game)).unwrap().on, Some(false));

        let sent: Vec<Request> = rx.try_iter().collect();
        assert!(!sent.iter().any(|r| matches!(r, Request::Games { .. })));
        assert!(sent.contains(&Request::RecordWindow { pid: 0 }));
    }

    #[test]
    fn power_and_pad_cached_under_watch_until_global_change_set_or_reconnect() {
        let name = unique_name();
        let (etx, erx) = mpsc::channel();
        let power_calls = Arc::new(AtomicU32::new(0));
        let pad_calls = Arc::new(AtomicU32::new(0));
        let opt_calls = Arc::new(AtomicU32::new(0));
        let (pw, pd, op) = (power_calls.clone(), pad_calls.clone(), opt_calls.clone());

        let n = name.clone();
        thread::spawn(move || {
            let info = ServerInfo {
                app_version: "0.16.0".into(),
                caps: strings(&[cap::WATCH, cap::POWER_PLAN, cap::CONTROLLERS_MAPPING, cap::OPTIONS]),
            };
            let _ = prisma_link::serve_events(&n, info, &erx, move |req| match req {
                Request::PowerPlans => {
                    let n = pw.fetch_add(1, Ordering::Relaxed) + 1;
                    Some(Reply::PowerPlans {
                        plans: vec![prisma_link::PowerPlan { id: format!("p{n}"), name: "Alto".into() }],
                        active: format!("p{n}"),
                        fixed: String::new(),
                        auto: false,
                    })
                }
                Request::PadProfiles => {
                    let n = pd.fetch_add(1, Ordering::Relaxed) + 1;
                    Some(Reply::PadProfiles {
                        profiles: vec![format!("Perfil {n}")],
                        active: format!("Perfil {n}"),
                        mapping: true,
                        stopped: false,
                        bridge: false,
                    })
                }
                Request::Options { .. } => {
                    let r = op.fetch_add(1, Ordering::Relaxed) as u64 + 1;
                    Some(Reply::Options {
                        meter: MeterView::Off,
                        fps_limit: FpsLimit::Off,
                        hdr: None,
                        auto_hdr: None,
                        auto_hdr_windows: false,
                        hdr_on_launch: false,
                        hdr_mode: HdrMode::Prisma,
                        native_hdr: None,
                        shaders: false,
                        shader_preset: String::new(),
                        shader_presets: vec![],
                        audio_out: vec![],
                        audio_in: vec![],
                        audio_out_id: String::new(),
                        audio_in_id: String::new(),
                        volume: None,
                        muted: false,
                        eq_profiles: vec![],
                        eq_profile: String::new(),
                        share_mode: ShareMode::Screen,
                        recording: false,
                        recording_target: None,
                        replay: ReplayOptions {
                            on: false,
                            secs: 30,
                            target: ShareMode::Screen,
                            resolution: prisma_link::ReplayResolution::Native,
                            hdr: false,
                        },
                        fullscreenizer: false,
                        optimize: true,
                        rev: r,
                        invite: None,
                    })
                }
                Request::SetPowerPlan { .. } | Request::SetPadProfile { .. } => Some(Reply::Done),
                _ => None,
            }, || {});
        });
        let (b, events) = bridge(&name);
        connected(&b);

        let exe = Some(r"C:\J\a.exe");
        let o1 = b.options(exe);
        assert_eq!(o1.game.as_ref().unwrap().rev, 1);
        let o2 = b.options(exe);
        assert_eq!(o2.game.as_ref().unwrap().rev, 2);
        assert_eq!((power_calls.load(Ordering::Relaxed), pad_calls.load(Ordering::Relaxed), opt_calls.load(Ordering::Relaxed)), (1, 1, 2));

        // Mudança por jogo não limpa o cache global de energia/controle.
        wait_until("aviso do jogo", || {
            let _ = etx.send(Reply::OptionsChanged { exe: "a.exe".into() });
            events.lock().unwrap().iter().any(|e| matches!(e, CoreEvent::PrismaExeOptionsChanged { exe } if exe == "a.exe"))
        });
        let _ = b.options(exe);
        assert_eq!((power_calls.load(Ordering::Relaxed), pad_calls.load(Ordering::Relaxed)), (1, 1));

        // exe == "" limpa ambos.
        wait_until("aviso global", || {
            let _ = etx.send(Reply::OptionsChanged { exe: String::new() });
            events.lock().unwrap().iter().any(|e| matches!(e, CoreEvent::PrismaExeOptionsChanged { exe } if exe.is_empty()))
        });
        let _ = b.options(exe);
        assert_eq!((power_calls.load(Ordering::Relaxed), pad_calls.load(Ordering::Relaxed)), (2, 2));

        // Mudança via set invalida só o respectivo cache.
        b.set(exe, PrismaSet::PowerPlan("p9".into())).unwrap();
        let _ = b.options(exe);
        assert_eq!((power_calls.load(Ordering::Relaxed), pad_calls.load(Ordering::Relaxed)), (3, 2));
        b.set(exe, PrismaSet::PadProfile("P".into())).unwrap();
        let _ = b.options(exe);
        assert_eq!((power_calls.load(Ordering::Relaxed), pad_calls.load(Ordering::Relaxed)), (3, 3));

        // Reconexão invalida ambos.
        b.reconnect();
        connected(&b);
        let _ = b.options(exe);
        assert_eq!((power_calls.load(Ordering::Relaxed), pad_calls.load(Ordering::Relaxed)), (4, 4));
    }

    #[test]
    fn urgent_guide_and_signals_are_not_starved_and_slow_saves_do_not_drop_pipe() {
        let ask = Duration::from_millis(120);
        let slow_ask = Duration::from_millis(800);
        let events: Events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let sink: EventSink = Arc::new(move |e| ev.lock().unwrap().push(e));
        let (started_tx, started_rx) = mpsc::channel();
        let (release_tx, release_rx) = mpsc::channel();
        let started_tx = Mutex::new(Some(started_tx));
        let release_rx = Mutex::new(release_rx);
        let (name_rx, req_rx) = spawn_server(&[cap::SAVES, cap::CONTROLLERS_GUIDE, cap::GAME_EVENTS], move |req| match req {
            Request::SaveSlots { .. } => {
                if let Some(tx) = started_tx.lock().unwrap().take() {
                    let _ = tx.send(());
                }
                let _ = release_rx.lock().unwrap().recv_timeout(Duration::from_millis(450));
                Some(Reply::SaveSlots { slots: vec![] })
            }
            Request::LauncherGuide { .. } => Some(Reply::Done),
            _ => None,
        });
        let b = PrismaBridge::start_with(
            name_rx,
            "0.1.0".into(),
            FAST,
            Timeouts { invite: slow_ask, capture_dirs: ask, ask, slow_ask },
            sink,
            Arc::new(Vec::new),
        );
        connected(&b);

        // Dispara SaveSlots legado lento e, enquanto ele ainda está em voo, envia sinal urgente + Guia.
        std::thread::scope(|s| {
            let slow_call = s.spawn(|| b.save(Request::SaveSlots { game: "Elden".into() }));
            started_rx.recv_timeout(WAIT).unwrap();
            b.signal(GameSignal::Started { pid: 9, exe: r"C:\g\j.exe".into(), name: "J".into() });
            b.set_overlay_open(true);
            thread::sleep(Duration::from_millis(30));
            let _ = release_tx.send(());
            assert!(matches!(slow_call.join().unwrap(), Ok(Reply::SaveSlots { .. })));
        });
        assert!(b.status().connected, "chamada lenta de SaveSlots não pode derrubar a conexão");

        let reqs: Vec<Request> = std::iter::from_fn(|| req_rx.recv_timeout(Duration::from_millis(200)).ok()).collect();
        assert!(reqs.iter().any(|r| matches!(r, Request::GameStarted { pid: 9, .. })));
        assert!(reqs.iter().any(|r| matches!(r, Request::LauncherGuide { overlay_open: true, .. })));
    }

    #[test]
    fn saves_async_jobs_use_normal_queue_and_do_not_starve_guide() {
        use prisma_link::{SaveSlot, SaveState};

        let ask = Duration::from_millis(200);
        let events: Events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let sink: EventSink = Arc::new(move |e| ev.lock().unwrap().push(e));
        let slot_polls = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let sp = slot_polls.clone();
        let (name, req_rx) = spawn_server(
            &[cap::SAVES, cap::SAVES_GAMES, cap::SAVES_ASYNC, cap::CONTROLLERS_GUIDE],
            move |req| match req {
                Request::SaveSlotsJob { .. } => Some(Reply::SaveJob {
                    job: 10,
                    state: SaveState::Busy,
                }),
                Request::SaveGamesJob => Some(Reply::SaveJob {
                    job: 11,
                    state: SaveState::Done {
                        slot: None,
                        files: 0,
                        states: 0,
                        path: None,
                        state_from: None,
                        steam_back: vec![],
                        slots: None,
                        games: Some(vec![]),
                        emulators: Some(vec!["PCSX2".into()]),
                    },
                }),
                Request::SaveStatus { job: 10 } => {
                    let n = sp.fetch_add(1, Ordering::Relaxed);
                    let state = if n == 0 {
                        SaveState::Busy
                    } else {
                        SaveState::Done {
                            slot: None,
                            files: 0,
                            states: 0,
                            path: None,
                            state_from: None,
                            steam_back: vec![],
                            slots: Some(vec![SaveSlot {
                                name: "s1.zip".into(),
                                taken_at: 100,
                                pc: "PC".into(),
                                size: 42,
                                ..Default::default()
                            }]),
                            games: None,
                            emulators: None,
                        }
                    };
                    Some(Reply::SaveJob { job: 10, state })
                }
                Request::LauncherGuide { .. } => Some(Reply::Done),
                _ => None,
            },
        );
        let b = PrismaBridge::start_with(
            name,
            "0.1.0".into(),
            FAST,
            Timeouts { invite: WAIT, capture_dirs: ask, ask, slow_ask: ask },
            sink,
            Arc::new(Vec::new),
        );
        connected(&b);

        let reply = std::thread::scope(|s| {
            let h = s.spawn(|| b.save_polling(Request::SaveSlots { game: "Elden".into() }, Duration::from_millis(30), WAIT));
            thread::sleep(Duration::from_millis(5));
            b.set_overlay_open(true);
            h.join().unwrap().unwrap()
        });
        assert!(matches!(reply, Reply::SaveSlots { ref slots } if slots.len() == 1 && slots[0].name == "s1.zip"));
        assert_eq!(
            b.save(Request::SaveGames).unwrap(),
            Reply::SaveGames {
                games: vec![],
                emulators: vec!["PCSX2".into()],
            }
        );
        let reqs: Vec<Request> = std::iter::from_fn(|| req_rx.try_recv().ok()).collect();
        assert!(reqs.iter().any(|r| matches!(r, Request::SaveSlotsJob { .. })));
        assert!(reqs.iter().any(|r| matches!(r, Request::SaveGamesJob)));
        assert!(!reqs.iter().any(|r| matches!(r, Request::SaveSlots { .. } | Request::SaveGames)));
        assert!(reqs.iter().any(|r| matches!(r, Request::LauncherGuide { overlay_open: true, .. })));
    }

    #[test]
    fn files_commands_and_watch_event() {
        let name = unique_name();
        let (etx, erx) = mpsc::channel();
        let active = Arc::new(AtomicBool::new(false));
        let a = active.clone();
        let n = name.clone();
        thread::spawn(move || {
            let info = ServerInfo {
                app_version: "2.5.3".into(),
                caps: strings(&[cap::WATCH, cap::FILES]),
            };
            let _ = prisma_link::serve_events(
                &n,
                info,
                &erx,
                move |req| match req {
                    Request::FilesStatus => Some(Reply::FilesStatus {
                        active: a.load(Ordering::Relaxed),
                        peers: vec![FilePeer {
                            id: "local".into(),
                            name: "Meu-PC".into(),
                            online: true,
                            in_session: false,
                            role: "Este PC".into(),
                            route: String::new(),
                            allowed: true,
                            items: vec![FileItem {
                                id: 1,
                                name: "save.zip".into(),
                                is_dir: false,
                                bytes: 2048,
                                file_count: 1,
                            }],
                        }],
                        transfers: vec![FileTransfer {
                            id: 9,
                            peer_id: "peer1".into(),
                            share_id: 2,
                            name: "mod.pak".into(),
                            upload: false,
                            state: FileTransferState::Running,
                            done_bytes: 512,
                            total_bytes: 1024,
                            rate_bps: 256,
                            dest: None,
                            error: None,
                        }],
                    }),
                    Request::FilesSetActive { on } => {
                        a.store(on, Ordering::Relaxed);
                        Some(Reply::Done)
                    }
                    Request::FilesAdd { .. } | Request::FilesRemove { .. } | Request::FilesCancel { .. } => {
                        Some(Reply::Done)
                    }
                    Request::FilesDownload { .. } => Some(Reply::FileTransferStarted { transfer_id: 77 }),
                    _ => None,
                },
                || {},
            );
        });
        let (b, events) = bridge(&name);
        connected(&b);

        b.files_set_active(true).unwrap();
        let st = b.files_status().unwrap();
        assert!(st.active);
        assert_eq!(st.peers.len(), 1);
        assert_eq!(st.peers[0].items[0].name, "save.zip");
        assert_eq!(st.transfers[0].state, FileTransferState::Running);
        b.files_add(vec![r"  C:\Temp\a.zip ".into()]).unwrap();
        b.files_remove(1).unwrap();
        assert_eq!(b.files_download("peer1".into(), 2, Some(" ".into())).unwrap(), 77);
        b.files_cancel(77).unwrap();

        assert!(b.files_add(vec!["  ".into()]).is_err());
        assert!(b.files_download(" ".into(), 2, None).is_err());
        assert!(b.files_download("peer1".into(), 2, Some("bad\npath".into())).is_err());

        wait_until("FilesChanged", || {
            let _ = etx.send(Reply::FilesChanged);
            events.lock().unwrap().iter().any(|e| matches!(e, CoreEvent::PrismaFilesChanged))
        });

        let (no_cap_name, _rx) = spawn_server(&[], |_| None);
        let (no_cap, _) = bridge(&no_cap_name);
        connected(&no_cap);
        assert_eq!(no_cap.files_status(), Err(PrismaError::Unavailable));
    }

    #[test]
    fn fast_options_replies_are_never_eaten_by_flush_events() {
        let ask = Duration::from_millis(250);
        let (name, _req_rx) = spawn_server(
            &[cap::OPTIONS, cap::POWER_PLAN, cap::CONTROLLERS_MAPPING],
            |req| match req {
                Request::PowerPlans => Some(Reply::PowerPlans {
                    plans: vec![],
                    active: String::new(),
                    fixed: String::new(),
                    auto: true,
                }),
                Request::PadProfiles => Some(Reply::PadProfiles {
                    profiles: vec!["Base".into()],
                    active: "Base".into(),
                    mapping: true,
                    stopped: false,
                    bridge: false,
                }),
                Request::Options { .. } => Some(Reply::Options {
                    meter: MeterView::Off,
                    fps_limit: FpsLimit::Off,
                    hdr: None,
                    auto_hdr: None,
                    auto_hdr_windows: false,
                    hdr_on_launch: false,
                    hdr_mode: HdrMode::Default,
                    native_hdr: None,
                    shaders: false,
                    shader_preset: String::new(),
                    shader_presets: vec![],
                    audio_out: vec![],
                    audio_in: vec![],
                    audio_out_id: String::new(),
                    audio_in_id: String::new(),
                    volume: None,
                    muted: false,
                    eq_profiles: vec![],
                    eq_profile: String::new(),
                    share_mode: ShareMode::Screen,
                    recording: false,
                    recording_target: None,
                    replay: ReplayOptions {
                        on: false,
                        secs: 30,
                        target: ShareMode::Screen,
                        resolution: prisma_link::ReplayResolution::Native,
                        hdr: false,
                    },
                    fullscreenizer: true,
                    optimize: true,
                    rev: 1,
                    invite: None,
                }),
                _ => None,
            },
        );
        let b = PrismaBridge::start_with(
            name,
            "0.2.2".into(),
            FAST,
            Timeouts { invite: ask, capture_dirs: ask, ask, slow_ask: ask },
            Arc::new(|_| {}),
            Arc::new(Vec::new),
        );
        connected(&b);

        for i in 0..25 {
            let opts = b.options(Some(r"K:\Games\FFXII_TZA.exe"));
            assert!(opts.exe_known, "iter {i}: exe_known should be true");
            let g = opts.game.unwrap_or_else(|| panic!("iter {i}: fast Reply::Options was lost"));
            assert!(g.fullscreenizer && g.optimize);
            assert!(b.status().connected, "iter {i}: pipe must stay connected");
        }
    }

    #[test]
    #[ignore]
    fn live_prisma_link_readonly_smoke() {
        let pipe = prisma_link::default_pipe_name().expect("default_pipe_name");
        let (b, _events) = bridge(&pipe);
        let deadline = std::time::Instant::now() + Duration::from_secs(3);
        while !b.status().connected && std::time::Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(50));
        }
        let st = b.status();
        println!("live prisma status: connected={}, version={:?}, caps={:?}", st.connected, st.app_version, st.caps);
        assert!(st.connected, "Prisma app is not connected on {pipe}");
        let opts = b.options(None);
        println!("live options(None): ok (pad={:?}, recording={:?})", opts.pad.is_some(), opts.recording);
        let opts_exe = b.options(Some(r"C:\Windows\notepad.exe"));
        assert!(opts_exe.game.is_some(), "live options(Some) must return game options");
        println!("live options(Some): exe_known={}, game_some={}", opts_exe.exe_known, opts_exe.game.is_some());
        let ctl = b.controllers();
        println!("live controllers: pads={}, pad={:?}", ctl.pads.len(), ctl.pad.is_some());
        if st.has(cap::FILES) {
            let fs = b.files_status().expect("files_status");
            println!("live files_status: active={}, peers={}, transfers={}", fs.active, fs.peers.len(), fs.transfers.len());
        }
        if st.has(cap::CAPTURE_DIRS) {
            let (videos, screenshots) = b.capture_dirs().expect("capture_dirs");
            println!("live capture_dirs: videos={:?}, screenshots={:?}", videos, screenshots);
        }
    }
}
