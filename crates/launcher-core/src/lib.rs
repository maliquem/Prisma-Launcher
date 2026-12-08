//! Núcleo do Prisma Launcher: biblioteca, fontes, metadados, mídia e sessões de jogo.
//! Não depende do Tauri; `Core` é a fachada que `src-tauri` expõe como comandos.

pub mod achievements;
pub mod adblock;
pub mod captures;
pub mod clock;
pub mod edit;
pub mod emulators;
pub mod events;
pub mod game_menu;
pub mod backloggd;
pub mod hltb;
pub mod launch;
pub mod library;
mod logging;
pub mod media;
pub mod metadata;
pub mod overlay;
pub mod paths;
pub mod platform;
pub mod prisma;
pub mod prisma_download;
pub mod report;
pub mod saves;
pub mod sources;
pub mod storage;
pub mod stores;
pub mod sys;

pub use logging::init_logging;
pub use prisma_link::{InviteState, Page, Request as PrismaRequest, share_perms};

use std::collections::{HashMap, HashSet};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;

use achievements::steam::{STEAM_API_BASE_URL, SteamAchievements};
use achievements::{AchievementHighlights, AchievementSource, AchievementStore, AchievementsView};
use captures::scan::{self, FileEntry};
use captures::{Capture, CaptureKind, CaptureOrigin, folders, mp4};
use clock::Clock;
use events::{CoreEvent, EventSink};
use game_menu::{GameFolder, GameMenuInfo, PcgwPathKind};
use launch::Tracker;
use library::{
    Collection, Db, DbError, Entries, Flag, Game, Games, Organize, SessionError, SessionInfo, SessionRow, Sessions,
    Settings, Stage,
    SmartList, SmartLists,
};
use media::{MediaCache, MediaStore, ScreenshotStore};
use metadata::{
    ArtCandidate, ArtKind, Candidate, Field, GOG_BASE_URL, GogStore, Http, IGDB_API_URL, IGDB_TOKEN_URL, Igdb,
    MetadataProvider, MetadataQueue, MetadataStore, OrderKind, ProviderError, QueueError, SourceOrder,
    STEAM_STORE_BASE_URL, STEAMGRIDDB_BASE_URL, SteamGridDb, SteamLocalArt, SteamStore, XboxLocalArt,
};
use paths::Paths;
use prisma::{PrismaBridge, PrismaError, PrismaStatus};
use sources::import::{ImportError, import_all};
use sources::manual::{manual_entry, scan_folder};
use sources::steam::{active_account, steam_root};
use sources::{ImportedGame, Source, SourceError, SourceId};
use sys::credentials::{
    Credentials, KEY_IGDB_CLIENT_ID, KEY_IGDB_CLIENT_SECRET, KEY_STEAM_WEB_API, KEY_STEAMGRIDDB,
};
use sys::processes::ProcessLister;
use sys::registry::{Hive, RegistryReader};
use sys::shell::Shell;
use sys::thumbs::Thumbnailer;

/// `get_game` devolve as sessões dos últimos 31 dias; se forem menos que isto, completa com as mais recentes.
const RECENT_SESSIONS: usize = 10;
const SESSION_WINDOW_SECS: i64 = 31 * 24 * 3600;

/// Miniaturas de capturas do jogador feitas por chamada de `prepare_captures`.
const MAX_CAPTURE_THUMBS: usize = 24;
/// Capturas oficiais baixadas por chamada de `prepare_captures`.
const MAX_OFFICIAL_DOWNLOADS: usize = 12;
/// Largura das miniaturas de captura.
const CAPTURE_THUMB_WIDTH: u32 = 320;
/// Largura máxima da prévia grande de uma captura.
const CAPTURE_PREVIEW_WIDTH: u32 = 1920;
/// Última resposta `CaptureDirs` do Prisma, em JSON (`{"shots": …, "replays": …}`).
/// Quantos jogos e quantos ícones de um jogo a atualização de conquistas pede ao mesmo tempo.
const ACH_GAMES_AT_ONCE: usize = 4;
const ACH_ICONS_AT_ONCE: usize = 8;
/// Hora (unix) do começo da última passada completa de conquistas com resposta; vazia = refazer.
const ACH_FULL_PASS_KEY: &str = "achievements.full_pass_at";
/// De quanto em quanto tempo a passada de fundo busca todos (raridade e mudanças nas lojas).
const ACH_FULL_EVERY: i64 = 24 * 3600;
const PRISMA_CAPTURE_DIRS_KEY: &str = "prisma.capture_dirs";
/// Pasta extra de capturas (Configurações e boas-vindas).
const EXTRA_CAPTURE_DIR_KEY: &str = "captures.extra_dir";

/// Chaves de credencial que o launcher aceita guardar.
const CREDENTIAL_KEYS: [&str; 6] = [
    KEY_STEAMGRIDDB,
    KEY_IGDB_CLIENT_ID,
    KEY_IGDB_CLIENT_SECRET,
    KEY_STEAM_WEB_API,
    sys::credentials::KEY_RA_USER,
    sys::credentials::KEY_RA_KEY,
];

/// Erro da fachada. Cada variante vira um código estável para a interface:
/// `db`, `not_found`, `io`, `launch_failed`, `invalid_argument`, `credentials`,
/// `prisma_unavailable`, `prisma_failed`.
#[derive(Debug, thiserror::Error)]
pub enum CoreError {
    #[error("db: {0}")]
    Db(#[from] DbError),
    #[error("not found: {id}")]
    NotFound { id: i64 },
    #[error("io: {0}")]
    Io(io::Error),
    #[error("launch failed: {0}")]
    Launch(io::Error),
    #[error("invalid argument: {0}")]
    InvalidArgument(String),
    #[error("credentials: {0}")]
    Credentials(String),
    #[error("{0}")]
    Prisma(PrismaError),
    #[error("invalid {field}: {message}")]
    Invalid { field: String, message: String },
    #[error("script failed: {}", .0.output)]
    Script(launch::scripts::ScriptRun),
    /// ROM sem emulador que a abra: nenhum perfil ativo da plataforma, ou o pedido sumiu.
    #[error("no emulator for {platform}")]
    NoEmulator { platform: String },
    #[error("{0}")]
    Session(SessionError),
    #[error("save failed ({code}): {reason}")]
    Save { code: String, reason: String },
    #[error("save conflict on {}", .0.game_name)]
    SaveConflict(saves::SaveConflict),
}

impl CoreError {
    pub fn code(&self) -> &'static str {
        match self {
            CoreError::Db(_) => "db",
            CoreError::NotFound { .. } => "not_found",
            CoreError::Io(_) => "io",
            CoreError::Launch(_) => "launch_failed",
            CoreError::InvalidArgument(_) => "invalid_argument",
            CoreError::Credentials(_) => "credentials",
            CoreError::Prisma(PrismaError::Unavailable) => "prisma_unavailable",
            CoreError::Prisma(PrismaError::Failed(_)) => "prisma_failed",
            CoreError::Prisma(PrismaError::NoGame) => "prisma_no_game",
            CoreError::Prisma(PrismaError::NoExe) => "prisma_no_exe",
            CoreError::Prisma(PrismaError::NeedsAdmin) => "prisma_needs_admin",
            CoreError::Invalid { .. } => "invalid_field",
            CoreError::Script(_) => "script_failed",
            // Ação Emulador num jogo que não é ROM: falta escolher o perfil, não a plataforma.
            CoreError::NoEmulator { platform } if platform.is_empty() => "no_emulator_profile",
            CoreError::NoEmulator { .. } => "no_emulator",
            CoreError::Session(SessionError::EndBeforeStart) => "session_end_before_start",
            CoreError::Session(SessionError::Overlap) => "session_overlap",
            CoreError::Session(SessionError::InFuture) => "session_in_future",
            CoreError::Session(SessionError::Open) => "session_open",
            CoreError::Session(SessionError::NotFound) => "not_found",
            CoreError::Save { .. } => "save_failed",
            CoreError::SaveConflict(_) => "save_conflict",
        }
    }

    /// `QueueError::NotFound` não carrega o id; quem chama informa o jogo consultado.
    /// Erros de provedor: nome de provedor desconhecido (`Parse`) é argumento inválido;
    /// falta de chave é `credentials`; falha de rede, HTTP ou limite de uso é `io`.
    fn from_queue(e: QueueError, id: i64) -> CoreError {
        match e {
            QueueError::NotFound => CoreError::NotFound { id },
            QueueError::Db(e) => CoreError::Db(e),
            QueueError::Provider(ProviderError::Parse(m)) => CoreError::InvalidArgument(m),
            QueueError::Provider(ProviderError::NoCredentials) => {
                CoreError::Credentials("no credentials".into())
            }
            QueueError::Provider(e) => CoreError::Io(io::Error::other(e.to_string())),
        }
    }
}

/// Erros do RetroAchievements: falta de chave é `credentials`; chave recusada pelo site é `invalid_argument`;
/// o resto (rede, HTTP, limite) é `io`.
impl From<ProviderError> for CoreError {
    fn from(e: ProviderError) -> CoreError {
        match e {
            ProviderError::NoCredentials => CoreError::Credentials("no credentials".into()),
            ProviderError::Http(401 | 403) => CoreError::InvalidArgument("rejected".into()),
            e => CoreError::Io(io::Error::other(e.to_string())),
        }
    }
}

/// Falhas de importação: banco → `db`; arquivo → `io`; fonte ausente ou manifesto
/// ilegível → `io` com a mensagem original.
impl From<ImportError> for CoreError {
    fn from(e: ImportError) -> CoreError {
        match e {
            ImportError::Db(e) => CoreError::Db(e),
            ImportError::Source(SourceError::Io(e)) => CoreError::Io(e),
            ImportError::Source(e) => CoreError::Io(io::Error::other(e.to_string())),
        }
    }
}

/// Arquivo de arte de um jogo e a miniatura (só capas têm).
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtFile {
    pub path: PathBuf,
    pub thumb_path: Option<PathBuf>,
}

/// Um item de `list_games`: o jogo mais as miniaturas da lista (caminhos no cache de mídia).
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameSummary {
    #[serde(flatten)]
    pub game: Game,
    /// Miniatura da capa preferida.
    pub cover_thumb: Option<PathBuf>,
    /// Miniatura do ícone preferido; sem miniatura, o próprio arquivo do ícone.
    pub icon_thumb: Option<PathBuf>,
    /// Banner horizontal (SteamGridDB 460×215) para os cartões largos da tela cheia.
    pub banner_thumb: Option<PathBuf>,
    /// Gêneros dos metadados (provedor preferido), para filtrar a lista.
    pub genres: Vec<String>,
    /// Plataformas em nome curto ("PS1", "PC"), na ordem de `platform::resolve`.
    pub platforms: Vec<String>,
    /// Ano do lançamento e desenvolvedora dos metadados, para a busca avançada.
    pub year: Option<i32>,
    pub developer: Option<String>,
    /// Conquistas desbloqueadas e total; `None` sem conquistas conhecidas.
    pub achievements: Option<achievements::AchievementCount>,
}

impl std::ops::Deref for GameSummary {
    type Target = Game;

    fn deref(&self) -> &Game {
        &self.game
    }
}

/// O que aconteceu durante uma sessão (`session_events`).
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SessionEvents {
    pub captures: Vec<Capture>,
    pub achievements: Vec<achievements::AchievementView>,
}

/// Sessão que não existe vira `NotFound` com o id, como nos outros comandos.
fn session_error(e: SessionError, id: i64) -> CoreError {
    match e {
        SessionError::NotFound => CoreError::NotFound { id },
        e => CoreError::Session(e),
    }
}

/// O que `get_game` devolve: o jogo mais texto, arte, últimas sessões e edições.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameDetail {
    #[serde(flatten)]
    pub game: Game,
    pub text: HashMap<Field, String>,
    pub art: HashMap<ArtKind, ArtFile>,
    /// Uma a três cores da arte (fundo, senão capa); `None` se não há arte colorida.
    pub palette: Option<media::Palette>,
    pub sessions: Vec<SessionInfo>,
    /// Total de sessões do jogo (`sessions` traz só as recentes).
    pub session_count: i64,
    pub overrides: HashMap<String, String>,
    /// Nome importado da fonte, sem a edição `name`: o que volta ao remover o override.
    pub imported_name: String,
    /// Só na fonte Recomps: o que a página oferece além do Jogar.
    pub recomp: Option<RecompExtras>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecompExtras {
    /// O `recomp.json` traz o endereço do manual.
    pub manual: bool,
    /// Há um launcher para abrir sem `--play` (a autora e o RecompLauncher; o Quiver não).
    pub launcher: bool,
}

/// Tudo o que toca o sistema; `CoreDeps::windows()` traz as versões reais.
pub struct CoreDeps {
    pub clock: Arc<dyn Clock>,
    pub registry: Arc<dyn RegistryReader>,
    pub credentials: Arc<dyn Credentials>,
    pub shell: Arc<dyn Shell>,
    pub processes: Arc<dyn ProcessLister>,
    /// Scripts do usuário em volta do lançamento.
    pub scripts: Arc<dyn launch::scripts::ScriptRunner>,
    /// Abre e fecha os `.exe` companheiros.
    pub process_control: Arc<dyn launch::companions::ProcessControl>,
    /// Pasta de manifestos da Epic; `None` usa a padrão de `%ProgramData%`.
    pub epic_manifests: Option<PathBuf>,
    /// Pipe do Prisma; `None` deixa a ponte desligada.
    pub prisma_pipe: Option<String>,
    /// Miniaturas das capturas do jogador.
    pub thumbnailer: Arc<dyn Thumbnailer>,
    /// Pasta Vídeos do usuário (o Game Bar grava em `Captures` dentro dela).
    pub videos_dir: Option<PathBuf>,
    /// `%APPDATA%`: dados do RecompLauncher e do Quiver (fonte Recomps).
    pub app_data: PathBuf,
    /// `HKCU` para escrita: Barra de Jogo desligada pelo launcher.
    pub user_registry: Arc<dyn overlay::gamebar::UserRegistry>,
    /// Última entrada do jogador e janela da frente (o ausente das sessões).
    pub input: Arc<dyn sys::input::InputProbe>,
}

impl CoreDeps {
    #[cfg(windows)]
    pub fn windows() -> CoreDeps {
        CoreDeps {
            clock: Arc::new(clock::SystemClock),
            registry: Arc::new(sys::registry::WinRegistry),
            credentials: Arc::new(sys::credentials::WinCredentials),
            shell: Arc::new(sys::shell::WinShell),
            processes: Arc::new(sys::processes::SysinfoProcesses::new()),
            scripts: Arc::new(launch::scripts::PowerShellRunner),
            process_control: Arc::new(launch::companions::WinProcessControl),
            epic_manifests: None,
            prisma_pipe: prisma_link::default_pipe_name().ok(),
            thumbnailer: Arc::new(sys::thumbs::ShellThumbnailer),
            videos_dir: sys::thumbs::videos_folder(),
            app_data: std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_default(),
            user_registry: Arc::new(overlay::gamebar::WinUserRegistry),
            input: Arc::new(sys::input::SysInput),
        }
    }
}

/// Fachada do núcleo: o único ponto de entrada de `src-tauri`.
pub struct Core {
    db: Arc<Db>,
    clock: Arc<dyn Clock>,
    credentials: Arc<dyn Credentials>,
    shell: Arc<dyn Shell>,
    processes: Arc<dyn ProcessLister>,
    scripts: Arc<dyn launch::scripts::ScriptRunner>,
    process_control: Arc<dyn launch::companions::ProcessControl>,
    sink: EventSink,
    /// Serializa quem lê e reescreve o conjunto de jogos manuais (importação e
    /// `add_manual_game`): `reconcile` trata a lista recebida como o conjunto completo.
    /// Nunca fica preso durante um `await`.
    library_lock: Mutex<()>,
    /// A primeira importação já varreu as pastas de ROMs "ao abrir".
    roms_startup_done: std::sync::atomic::AtomicBool,
    sources: Vec<Arc<dyn Source>>,
    /// A fonte Recomps também responde a versão e o launcher na página do jogo.
    recomps: Arc<sources::recomp::RecompSource>,
    queue: MetadataQueue,
    tracker: Mutex<Tracker>,
    registry: Arc<dyn RegistryReader>,
    /// Pasta de manifestos da Epic (detecção na boas-vindas).
    epic_dir: PathBuf,
    /// Onde o `Prisma.exe` baixado na boas-vindas fica (ao lado da pasta de mídia).
    downloads_dir: PathBuf,
    /// Diário do overlay da Steam desligado pelo launcher (Plano 11), ao lado de `downloads`.
    steam_journal: PathBuf,
    /// Os `.m3u` que o launcher gera para jogos de vários discos.
    m3u_dir: PathBuf,
    /// Reiniciando a Steam para desligar o overlay dela: a devolução automática espera.
    steam_restarting: std::sync::atomic::AtomicBool,
    /// Desligar (ao jogar) e devolver (no tique) leem e regravam o mesmo diário: um de cada vez.
    steam_journal_lock: std::sync::Mutex<()>,
    /// Diário do overlay geral da Steam desligado de vez (Configurações › Overlay).
    steam_global_journal: PathBuf,
    /// O overlay geral da Steam ainda não segue a opção: aplica no próximo tique com a Steam fechada.
    steam_global_due: std::sync::atomic::AtomicBool,
    /// A Steam estava aberta no último tique: ao fechar, confere de novo (conta nova, overlay religado nela).
    steam_was_running: std::sync::atomic::AtomicBool,
    user_registry: Arc<dyn overlay::gamebar::UserRegistry>,
    prisma: Option<Arc<PrismaBridge>>,
    /// Desperta o coletor em segundo plano de `collect_store_games` (`cap::GAMES`).
    prisma_games_tx: Option<std::sync::mpsc::Sender<()>>,
    /// Índice `exe (minúsculas) -> game_id[]` compartilhado com os avisos `watch` do Prisma.
    exe_index: Arc<ExeIndex>,
    achievement_sources: Vec<Arc<dyn AchievementSource>>,
    /// A próxima passada de fundo busca todos (botão, login de loja).
    ach_all_wanted: std::sync::atomic::AtomicBool,
    /// Lojas com conta (jogos comprados); `stores_lock` impede duas atualizações ao mesmo tempo.
    stores: Vec<Arc<dyn stores::Store>>,
    stores_lock: tokio::sync::Mutex<()>,
    /// A mesma fonte do RetroAchievements que está em `achievement_sources`, para casar jogo e testar login.
    ra: Arc<achievements::retroachievements::RetroAchievements>,
    /// Mesma raiz da mídia: ícones de conquistas (`ach-…`), capturas oficiais (`shot-…`) e
    /// miniaturas de captura (`cap-…`).
    media: MediaCache,
    thumbnailer: Arc<dyn Thumbnailer>,
    videos_dir: Option<PathBuf>,
    /// Miniaturas e downloads de captura que falharam nesta execução; não são tentados de novo
    /// até o launcher reabrir.
    capture_failures: Mutex<HashSet<String>>,
    /// O `Http` sem intervalo que os provedores de metadados também usam.
    http: Arc<Http>,
    /// PCGamingWiki (Plano 18), com 1 s entre pedidos. O app troca o buscador pelo da janela WebView2.
    pcgw: metadata::PcgwClient,
    /// Jogos com a consulta ao PCGamingWiki em andamento: uma por jogo.
    pcgw_busy: Mutex<HashSet<i64>>,
    /// Jogos baixando ícones de conquista ausentes no momento (`true` = rechecar ao terminar).
    ach_icons_busy: Mutex<HashMap<i64, bool>>,
    saves: Arc<saves::Saves>,
    close_backup_tx: std::sync::mpsc::Sender<(i64, Option<launch::CloseBackup>)>,
}

/// O que a seção "Melhorias e problemas" lê: o guardado do PCGamingWiki, sem rede.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PcgwView {
    /// Jogo de PC com página possível no wiki (emulador e recomp não).
    pub eligible: bool,
    /// O da última tentativa; `None` = nunca consultou.
    pub state: Option<library::PcgwState>,
    /// Página do jogo no wiki, ou a busca pelo nome quando não há página.
    pub url: String,
    pub data: Option<library::PcgwData>,
    pub fetched_at: Option<i64>,
}

/// Chave que o Prisma grava ao abrir; existir quer dizer que ele está instalado.
pub(crate) const PRISMA_PROTOCOL_KEY: &str = r"Software\Classes\prisma\shell\open\command";

/// Executável padrão declarado pela loja (Epic `LaunchExecutable`, Xbox `MicrosoftGame.config`/
/// `AppxManifest.xml`, Steam `appinfo.vdf`), somente se existir no disco e não for ajudante.
fn store_default_exe(game: &Game, epic_dir: &Path, steam_dir: Option<&Path>) -> Option<PathBuf> {
    let exe = match game.source {
        SourceId::Epic => sources::epic::default_exe(epic_dir, &game.source_id, &game.install_dir),
        SourceId::Xbox => sources::xbox::default_exe(&game.install_dir),
        SourceId::Steam => {
            let appid: u32 = game.source_id.trim().parse().ok()?;
            sources::steam::default_exe(steam_dir?, appid, &game.install_dir)
        }
        _ => None,
    }?;
    (exe.is_file() && !launch::is_helper(&exe)).then_some(exe)
}

fn steam_running_in(running: &[(u32, PathBuf)]) -> bool {
    running
        .iter()
        .any(|(_, exe)| exe.file_name().is_some_and(|n| n.eq_ignore_ascii_case("steam.exe")))
}

fn is_store(source: SourceId) -> bool {
    matches!(source, SourceId::Steam | SourceId::Epic | SourceId::Gog | SourceId::Xbox)
}

/// Lista de jogos instalados das lojas para enviar ao Prisma (`cap::GAMES`).
fn collect_store_games(
    db: &Db,
    epic_dir: &Path,
    steam_dir: Option<&Path>,
    exe_index: &ExeIndex,
) -> Vec<prisma_link::StoreGame> {
    let Ok(games) = Games::list(db) else {
        return Vec::new();
    };
    let sizes: std::collections::HashMap<i64, u64> = db
        .with(|c| {
            let mut s = c.prepare("SELECT game_id, value FROM game_overrides WHERE key = 'install_size'")?;
            let rows = s.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
            let mut m = std::collections::HashMap::new();
            for r in rows {
                if let Ok((id, v)) = r
                    && let Ok(bytes) = v.parse::<u64>()
                {
                    m.insert(id, bytes);
                }
            }
            Ok(m)
        })
        .unwrap_or_default();
    let exes: std::collections::HashMap<i64, String> = db
        .with(|c| {
            let mut s = c.prepare("SELECT key, value FROM settings WHERE key LIKE 'game.%.exe'")?;
            let rows = s.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
            let mut m = std::collections::HashMap::new();
            for r in rows {
                if let Ok((k, v)) = r
                    && let Some(id_str) = k.strip_prefix("game.").and_then(|r| r.strip_suffix(".exe"))
                    && let Ok(id) = id_str.parse::<i64>()
                    && !launch::is_helper(Path::new(&v))
                {
                    m.insert(id, v);
                }
            }
            Ok(m)
        })
        .unwrap_or_default();

    let hidden_groups: HashSet<i64> = games
        .iter()
        .filter(|g| g.hidden)
        .map(|g| g.group_id.unwrap_or(g.id))
        .collect();
    let mut out = Vec::new();
    for g in games {
        if !is_store(g.source)
            || !g.installed
            || g.hidden
            || g.store_off
            || hidden_groups.contains(&g.group_id.unwrap_or(g.id))
        {
            continue;
        }
        let exe = if let Some(e) = exes.get(&g.id) {
            e.clone()
        } else if let sources::LaunchSpec::Exe { path, .. } = &g.launch {
            path.to_string_lossy().into_owned()
        } else if let Some(e) = exe_index.store_default_exe(&g, epic_dir, steam_dir) {
            e.to_string_lossy().into_owned()
        } else if !g.install_dir.as_os_str().is_empty() && g.install_dir.is_dir() {
            let mut found = scan_folder(&g.install_dir);
            found.sort_by_key(|p| std::cmp::Reverse(std::fs::metadata(p).map_or(0, |m| m.len())));
            found
                .into_iter()
                .find(|p| !launch::is_helper(p))
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or_default()
        } else {
            String::new()
        };
        if exe.is_empty() {
            continue;
        }
        out.push(prisma_link::StoreGame {
            name: g.name,
            exe,
            folder: g.install_dir.to_string_lossy().into_owned(),
            store: g.source.display_name().to_string(),
            size: sizes.get(&g.id).copied().unwrap_or(0),
        });
    }
    out
}

/// Índice `exe (nome do arquivo em minúsculas) -> game_id[]` + cache de `store_default_exe`,
/// invalidados quando biblioteca/overrides/exe mudam.
#[derive(Default)]
struct ExeIndex {
    dirty: std::sync::atomic::AtomicBool,
    map: Mutex<HashMap<String, Vec<i64>>>,
    store_exes: Mutex<HashMap<i64, Option<PathBuf>>>,
}

impl ExeIndex {
    fn new() -> Self {
        Self {
            dirty: std::sync::atomic::AtomicBool::new(true),
            map: Mutex::new(HashMap::new()),
            store_exes: Mutex::new(HashMap::new()),
        }
    }

    fn invalidate(&self) {
        self.dirty.store(true, std::sync::atomic::Ordering::Release);
        self.store_exes.lock().unwrap_or_else(|e| e.into_inner()).clear();
    }

    fn store_default_exe(&self, game: &Game, epic_dir: &Path, steam_dir: Option<&Path>) -> Option<PathBuf> {
        if let Some(cached) = self.store_exes.lock().unwrap_or_else(|e| e.into_inner()).get(&game.id) {
            return cached.clone();
        }
        let resolved = store_default_exe(game, epic_dir, steam_dir);
        self.store_exes
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(game.id, resolved.clone());
        resolved
    }

    fn games_for(&self, db: &Db, epic_dir: &Path, steam_dir: Option<&Path>, exe: &str) -> Vec<i64> {
        let key = exe.to_ascii_lowercase();
        if key.is_empty() {
            return Vec::new();
        }
        let mut map = self.map.lock().unwrap_or_else(|e| e.into_inner());
        if self.dirty.load(std::sync::atomic::Ordering::Acquire) {
            // Limpa a marca antes da leitura: gravações simultâneas remarcarão sem perder invalidação.
            self.dirty.store(false, std::sync::atomic::Ordering::Release);
            *map = build_exe_index(db, epic_dir, steam_dir, self);
        }
        map.get(&key).cloned().unwrap_or_default()
    }
}

fn build_exe_index(
    db: &Db,
    epic_dir: &Path,
    steam_dir: Option<&Path>,
    exe_index: &ExeIndex,
) -> HashMap<String, Vec<i64>> {
    let seen: HashMap<i64, String> = db
        .with(|c| {
            let mut s = c.prepare("SELECT key, value FROM settings WHERE key LIKE 'game.%.exe'")?;
            let mapped = s.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
            let mut out = HashMap::new();
            for (k, v) in mapped.flatten() {
                if let Some(id) = k
                    .strip_prefix("game.")
                    .and_then(|s| s.strip_suffix(".exe"))
                    .and_then(|s| s.parse::<i64>().ok())
                    && !launch::is_helper(Path::new(&v))
                {
                    out.insert(id, v);
                }
            }
            Ok(out)
        })
        .unwrap_or_default();
    let games = Games::list(db).unwrap_or_default();
    let mut index: HashMap<String, Vec<i64>> = HashMap::new();
    for game in games {
        let exe = seen
            .get(&game.id)
            .cloned()
            .or_else(|| match &game.launch {
                sources::LaunchSpec::Exe { path, .. } => Some(path.to_string_lossy().into_owned()),
                _ => exe_index
                    .store_default_exe(&game, epic_dir, steam_dir)
                    .map(|p| p.to_string_lossy().into_owned()),
            });
        let Some(exe) = exe else { continue };
        let Some(name) = Path::new(&exe).file_name() else { continue };
        index
            .entry(name.to_string_lossy().to_ascii_lowercase())
            .or_default()
            .push(game.id);
    }
    for ids in index.values_mut() {
        ids.sort_unstable();
        ids.dedup();
    }
    index
}

/// O exe de um comando do registro (`"C:\Prisma\Prisma.exe" "%1"`).
pub(crate) fn command_exe(cmd: &str) -> Option<PathBuf> {
    let cmd = cmd.trim();
    let exe = match cmd.strip_prefix('"') {
        Some(rest) => rest.split('"').next()?,
        None => cmd.split_whitespace().next()?,
    };
    (!exe.is_empty()).then(|| PathBuf::from(exe))
}

/// Caminho do save na forma do PCGamingWiki com `%VAR%`, `<path-to-game>` e `<username>` trocados; o resto
/// (`<user-id>`, `<Steam-folder>`) fica e a pasta aberta é a de antes dele.
pub(crate) fn expand_save_path(path: &str, install_dir: &str, var: impl Fn(&str) -> Option<String>) -> PathBuf {
    let mut out = path.replace("<path-to-game>", install_dir);
    if let Some(user) = var("USERNAME") {
        out = out.replace("<username>", &user);
    }
    let mut parts = out.split('%');
    let mut s = parts.next().unwrap_or_default().to_owned();
    let mut rest: Vec<&str> = parts.collect();
    rest.reverse();
    while let Some(name) = rest.pop() {
        match (rest.pop(), var(name)) {
            (Some(after), Some(v)) => {
                s.push_str(&v);
                s.push_str(after);
            }
            (after, _) => {
                s.push('%');
                s.push_str(name);
                if let Some(a) = after {
                    s.push('%');
                    s.push_str(a);
                }
            }
        }
    }
    let cut = s.find('<').map_or(s.as_str(), |i| &s[..i]);
    PathBuf::from(cut)
}

/// O Prisma está instalado se está conectado ou se a chave dele existe.
fn prisma_installed(registry: &dyn RegistryReader, connected: bool) -> bool {
    connected
        || registry
            .string(Hive::CurrentUser, PRISMA_PROTOCOL_KEY, "")
            .is_some()
}

/// Proxy do IGDB do Prisma (`proxy/igdb-worker`). shortcut: vazio até a publicação do Worker,
/// preencher com o endereço https dele; enquanto isso, só chaves próprias ou o endereço de Avançado.
const IGDB_PROXY_URL: &str = "";
/// Configuração com o endereço do proxy do IGDB (vazia = `IGDB_PROXY_URL`).
const IGDB_PROXY_SETTING: &str = "igdb.proxy_url";

/// Provedores na ordem de consulta, cada um com o seu `Http`: IGDB e SteamGridDB a 4 requisições/s,
/// as lojas da Steam e da GOG a uma a cada 1,5 s (a da Steam corta perto de 200 em 5 min).
fn build_providers(
    db: &Arc<Db>,
    steam_root: Option<PathBuf>,
    registry: &Arc<dyn RegistryReader>,
    credentials: &Arc<dyn Credentials>,
    clock: &Arc<dyn Clock>,
) -> Vec<Arc<dyn MetadataProvider>> {
    let store_http = || Arc::new(Http::new(Duration::from_millis(1_500)));
    let igdb_http = Arc::new(Http::new(Duration::from_millis(250)));
    vec![
        Arc::new(SteamLocalArt::new(steam_root)),
        Arc::new(XboxLocalArt::new(registry.clone())),
        // Intervalo próprio: com 5000 jogos da Steam, o backfill não dispara tudo de uma vez.
        Arc::new(SteamGridDb::new(
            Arc::new(Http::new(Duration::from_millis(250))),
            credentials.clone(),
            STEAMGRIDDB_BASE_URL,
        )),
        Arc::new(Igdb::new(
            igdb_http,
            credentials.clone(),
            clock.clone(),
            IGDB_TOKEN_URL,
            IGDB_API_URL,
        ).with_proxy({
            let db = db.clone();
            Arc::new(move || {
                let own = Settings::get(&db, IGDB_PROXY_SETTING).ok().flatten().filter(|v| !v.trim().is_empty());
                own.or_else(|| Some(IGDB_PROXY_URL.to_string()))
            })
        })),
        Arc::new(SteamStore::new(store_http(), STEAM_STORE_BASE_URL)),
        Arc::new(GogStore::new(store_http(), GOG_BASE_URL)),
    ]
}

/// Extensões de imagem aceitas para arquivos baixados.
const DOWNLOAD_EXTS: [&str; 5] = ["jpg", "jpeg", "png", "webp", "gif"];

/// Extensão do arquivo pelo último segmento do caminho da URL, em minúsculas, só se for de
/// imagem; `jpg` em todos os outros casos. A URL vem de fora: a extensão nunca pode virar a de
/// um executável que a interface abriria depois.
fn url_ext(url: &str) -> &'static str {
    let Ok(parsed) = reqwest::Url::parse(url) else {
        return "jpg";
    };
    let name = parsed
        .path_segments()
        .and_then(|mut segments| segments.next_back())
        .unwrap_or("");
    let ext = name.rsplit_once('.').map(|(_, e)| e).unwrap_or("");
    DOWNLOAD_EXTS
        .into_iter()
        .find(|e| ext.eq_ignore_ascii_case(e))
        .unwrap_or("jpg")
}

/// Chave da miniatura de uma captura do jogador: muda quando o arquivo é trocado.
fn thumb_key(f: &FileEntry) -> String {
    format!("{}|{}|{}", f.path.display(), f.modified, f.size)
}

/// Chaves das falhas lembradas; o prefixo separa os três tipos.
fn player_failure_key(thumb_key: &str) -> String {
    format!("cap|{thumb_key}")
}

fn download_failure_key(url: &str) -> String {
    format!("url|{url}")
}

/// Chave da prévia de uma captura: muda quando o arquivo é trocado.
fn preview_key(path: &Path) -> String {
    let (modified, size) = std::fs::metadata(path)
        .ok()
        .map(|m| {
            let secs = m
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_secs());
            (secs, m.len())
        })
        .unwrap_or_default();
    format!("preview|{}|{modified}|{size}", path_key(path))
}

fn shot_thumb_key(path: &Path) -> String {
    format!("shot|{}", path.display())
}

/// Caminho comparável: no Windows, sem diferença de maiúsculas nem de tipo de barra.
fn path_key(p: &Path) -> String {
    let s = p.to_string_lossy();
    if cfg!(windows) {
        s.replace('/', "\\").to_lowercase()
    } else {
        s.into_owned()
    }
}

/// Chaves conhecidas das regras de uma lista inteligente (formato `v: 1`).
const RULE_KEYS: &[&str] = &[
    "v",
    "text",
    "groups",
    "hidden",
    "playtime",
    "year",
    "playedWithinDays",
];
const RULE_GROUPS: &[&str] = &["platform", "genre", "tag", "source", "collection", "state"];
/// Ordens que o front oferece (`<chave>_<direção>`).
const LIST_SORTS: &[&str] = &[
    "last_played_desc",
    "last_played_asc",
    "name_asc",
    "name_desc",
    "playtime_desc",
    "playtime_asc",
    "added_desc",
    "added_asc",
];

/// Confere o formato das regras: JSON, versão 1 e só chaves conhecidas. O conteúdo de cada
/// grupo é do front, que é quem filtra.
fn check_rules(rules: &str) -> Result<(), CoreError> {
    let bad = |m: String| CoreError::InvalidArgument(format!("smart list rules: {m}"));
    let v: serde_json::Value = serde_json::from_str(rules).map_err(|e| bad(e.to_string()))?;
    let obj = v.as_object().ok_or_else(|| bad("not an object".into()))?;
    if obj.get("v").and_then(serde_json::Value::as_i64) != Some(1) {
        return Err(bad("unknown version".into()));
    }
    if let Some(k) = obj.keys().find(|k| !RULE_KEYS.contains(&k.as_str())) {
        return Err(bad(format!("unknown key {k}")));
    }
    if let Some(groups) = obj.get("groups") {
        let groups = groups
            .as_object()
            .ok_or_else(|| bad("groups is not an object".into()))?;
        if let Some(k) = groups.keys().find(|k| !RULE_GROUPS.contains(&k.as_str())) {
            return Err(bad(format!("unknown group {k}")));
        }
    }
    Ok(())
}

fn non_blank<'a>(value: &'a str, what: &str) -> Result<&'a str, CoreError> {
    let v = value.trim();
    if v.is_empty() {
        return Err(CoreError::InvalidArgument(format!("{what} is empty")));
    }
    Ok(v)
}

fn credential_key(key: &str) -> Result<&str, CoreError> {
    if CREDENTIAL_KEYS.contains(&key) {
        Ok(key)
    } else {
        Err(CoreError::InvalidArgument(format!(
            "unknown credential key {key}"
        )))
    }
}

/// Provedores que `pref.text` e `pref.art` podem escolher.
const TEXT_PROVIDERS: [&str; 3] = ["igdb", "steam", "gog"];
const ART_PROVIDERS: [&str; 5] = ["user", "steam_local", "xbox_local", "steamgriddb", "igdb"];

/// Só as chaves conhecidas, e para cada uma só valores que a biblioteca sabe usar.
/// Os overrides de um patch: `(campo do patch, chave, valor)`. `Some(None)` apaga a chave.
type OverrideEdit = (&'static str, &'static str, Option<Option<String>>);

fn edit_overrides(p: &edit::GameEditPatch, now: i64) -> Result<Vec<OverrideEdit>, CoreError> {
    let text = |v: &Option<Option<String>>| {
        v.as_ref()
            .map(|o| o.as_ref().map(|s| s.trim().to_string()).filter(|s| !s.is_empty()))
    };
    let num = |v: Option<Option<i64>>| v.map(|o| o.map(|n| n.to_string()));
    let bit = |b: bool| if b { "1".to_string() } else { "0".to_string() };
    let stat = |v: Option<Option<i64>>, key: &str| {
        v.map(|o| o.map(|n| serde_json::json!({ key: n, "since": now }).to_string()))
    };
    let launch = match &p.launch {
        Some(Some(spec)) => Some(Some(
            serde_json::to_string(spec).map_err(|e| edit::invalid("launch", e.to_string()))?,
        )),
        Some(None) => Some(None),
        None => None,
    };
    let mut ov: Vec<OverrideEdit> = vec![
        ("name", "name", text(&p.name)),
        ("sortName", "sort_name", text(&p.sort_name)),
        ("releaseDate", "release_date", text(&p.release_date)),
        ("description", "description", text(&p.description)),
        ("version", "version", text(&p.version)),
        ("notes", "notes", p.notes.clone().map(|o| o.filter(|s| !s.trim().is_empty()))),
        ("manual", "manual", text(&p.manual)),
        ("installDir", "install_dir", text(&p.install_dir)),
        ("userScore", "user_score", num(p.user_score)),
        ("criticScore", "critic_score", num(p.critic_score)),
        ("communityScore", "community_score", num(p.community_score)),
        ("addedAt", "added_at", num(p.added_at)),
        ("installSize", "install_size", p.install_size.map(|o| o.map(|n| n.to_string()))),
        ("installed", "installed", p.installed.map(|o| o.map(bit))),
        ("launch", "launch", launch),
        ("prefText", "pref.text", p.pref_text.clone()),
        ("prefArt", "pref.art", p.pref_art.clone()),
        ("playtimeSecs", "stats.playtime", stat(p.playtime_secs, "secs")),
        ("sessionCount", "stats.sessions", stat(p.session_count, "count")),
        ("lastPlayed", "stats.last_played", stat(p.last_played, "at")),
    ];
    // Desligado é o padrão do HDR; ligado é o padrão das ações da loja.
    if let Some(b) = p.hdr {
        ov.push(("hdr", "hdr", Some(b.then(|| bit(true)))));
    }
    if let Some(b) = p.include_integration {
        ov.push(("includeIntegration", "actions.include_integration", Some((!b).then(|| bit(false)))));
    }
    Ok(ov)
}

fn check_override(key: &str, value: Option<&str>) -> Result<(), CoreError> {
    let invalid = |msg: String| Err(CoreError::InvalidArgument(msg));
    let Some(v) = value else {
        return if override_key_known(key) {
            Ok(())
        } else {
            invalid(format!("unknown override key {key}"))
        };
    };
    let ok = match key {
        "name" | "sort_name" | "description" | "version" | "notes" | "manual" | "install_dir" => true,
        "launch" => {
            if let Err(e) = serde_json::from_str::<sources::LaunchSpec>(v) {
                return invalid(format!("launch override is not a valid launch spec: {e}"));
            }
            true
        }
        "pref.text" => TEXT_PROVIDERS.contains(&v),
        "pref.art" => ART_PROVIDERS.contains(&v),
        "steam.sync" => v == "off",
        "user_score" | "critic_score" | "community_score" => {
            v.parse::<i64>().is_ok_and(|n| (0..=100).contains(&n))
        }
        "release_date" => edit::parse_iso_date(v).is_some(),
        "installed" | "hdr" | "actions.include_integration" => v == "0" || v == "1",
        "install_size" => v.parse::<u64>().is_ok(),
        "added_at" => v.parse::<i64>().is_ok(),
        "stats.last_played" => serde_json::from_str::<edit::EditedLastPlayed>(v).is_ok(),
        "stats.playtime" => serde_json::from_str::<edit::EditedPlaytime>(v).is_ok(),
        "stats.sessions" => serde_json::from_str::<edit::EditedSessions>(v).is_ok(),
        "actions.last" => v == "integration" || v.parse::<i64>().is_ok(),
        achievements::retroachievements::OVERRIDE_KEY => v.parse::<u64>().is_ok(),
        _ if override_key_known(key) => v == "1",
        _ => return invalid(format!("unknown override key {key}")),
    };
    if ok {
        Ok(())
    } else {
        invalid(format!("{v} is not a valid value for {key}"))
    }
}

/// Chaves aceitas em `game_overrides` (spec do Plano 7, §5).
fn override_key_known(key: &str) -> bool {
    const KEYS: &[&str] = &[
        "name", "launch", "pref.text", "pref.art", "steam.sync", "sort_name", "release_date",
        "description", "user_score", "critic_score", "community_score", "version", "notes",
        "manual", "install_dir", "installed", "install_size", "hdr", "actions.include_integration",
        "stats.playtime", "stats.sessions", "stats.last_played", "added_at", "actions.last",
        achievements::retroachievements::OVERRIDE_KEY,
    ];
    KEYS.contains(&key)
        || key
            .strip_prefix("terms.")
            .is_some_and(|f| library::TermField::parse(f).is_some())
        || key
            .strip_prefix("art.hidden.")
            .is_some_and(|k| ArtKind::parse(k).is_some())
}

fn name_is_free(all: &[Collection], name: &str, except: Option<i64>) -> Result<(), CoreError> {
    if all.iter().any(|c| c.name == name && Some(c.id) != except) {
        return Err(CoreError::InvalidArgument(format!(
            "collection {name} already exists"
        )));
    }
    Ok(())
}

impl Core {
    /// Abre o banco (fechando sessões deixadas abertas), monta fontes e provedores.
    #[cfg(windows)]
    pub fn new(paths: Paths, sink: EventSink) -> Result<Core, CoreError> {
        Core::with_deps(paths, sink, CoreDeps::windows())
    }

    pub fn with_deps(paths: Paths, sink: EventSink, deps: CoreDeps) -> Result<Core, CoreError> {
        let db = Arc::new(Db::open(&paths.db)?);
        let recovered = Sessions::recover(&db)?;
        if recovered > 0 {
            tracing::info!(
                recovered,
                "sessões abertas de uma execução anterior foram fechadas"
            );
        }
        std::fs::create_dir_all(&paths.media).map_err(CoreError::Io)?;
        let downloads_dir = paths.data.join("downloads");
        let steam_journal = paths.data.join("steam-overlay.json");
        let steam_global_journal = paths.data.join("steam-overlay-global.json");
        let m3u_dir = paths.data.join("m3u");

        let CoreDeps {
            clock,
            registry,
            credentials,
            shell,
            processes,
            scripts,
            process_control,
            epic_manifests,
            prisma_pipe,
            thumbnailer,
            videos_dir,
            app_data,
            user_registry,
            input,
        } = deps;
        let http = Arc::new(Http::new(Duration::ZERO));
        let steam_dir = steam_root(registry.as_ref());
        let providers = build_providers(&db, steam_dir.clone(), &registry, &credentials, &clock);
        let paced = || Arc::new(Http::new(Duration::from_millis(250)));
        let epic_store = Arc::new(stores::epic::EpicLibrary::new(
            paced(),
            credentials.clone(),
            clock.clone(),
            stores::epic::EpicUrls::default(),
        ));
        let gog_store = Arc::new(stores::gog::GogLibrary::new(
            paced(),
            credentials.clone(),
            clock.clone(),
            stores::gog::GogUrls::default(),
        ));
        let store_list: Vec<Arc<dyn stores::Store>> = vec![
            Arc::new(stores::steam::SteamOwned::new(
                steam_dir.clone(),
                paced(),
                credentials.clone(),
                STEAM_API_BASE_URL,
            )),
            epic_store.clone(),
            gog_store.clone(),
        ];
        let ra = Arc::new(achievements::retroachievements::RetroAchievements::new(
            Arc::new(Http::new(Duration::from_millis(250))),
            credentials.clone(),
            achievements::retroachievements::RA_API_BASE_URL,
            db.clone(),
            clock.clone(),
            Some(paths.data.join("ra_cache")),
        ));
        let achievement_sources: Vec<Arc<dyn AchievementSource>> = vec![
            Arc::new(
                SteamAchievements::new(steam_dir, paced(), credentials.clone(), STEAM_API_BASE_URL)
                    .with_rarity_cache(db.clone(), clock.clone()),
            ),
            ra.clone(),
            Arc::new(stores::epic::EpicAchievements::new(epic_store, db.clone())),
            Arc::new(stores::gog::GogAchievements::new(gog_store)),
        ];
        let media = MediaCache::new(paths.media.clone());
        let shared_http = http.clone();
        let queue = MetadataQueue::new(
            db.clone(),
            providers,
            Arc::new(MediaCache::new(paths.media)),
            http,
            clock.clone(),
            sink.clone(),
        );
        let epic = match epic_manifests {
            Some(dir) => sources::epic::EpicSource::with_dir(dir),
            None => sources::epic::EpicSource::new(),
        };
        let epic_dir = epic.dir().to_path_buf();
        let recomps = Arc::new(sources::recomp::RecompSource::new(registry.clone(), app_data));
        let import_rl = Settings::get(&db, "sources.import_recomp_launcher")
            .ok()
            .flatten()
            .is_none_or(|v| v != "false");
        recomps.set_import_recomp_launcher(import_rl);
        let sources: Vec<Arc<dyn Source>> = vec![
            Arc::new(sources::steam::SteamSource::new(registry.clone())),
            Arc::new(epic),
            Arc::new(sources::gog::GogSource::new(registry.clone())),
            Arc::new(sources::xbox::XboxSource::new(registry.clone())),
            recomps.clone(),
        ];
        let cached_games: Arc<Mutex<Vec<prisma_link::StoreGame>>> = Arc::new(Mutex::new(Vec::new()));
        let exe_index = Arc::new(ExeIndex::new());
        let prisma = prisma_pipe.map(|pipe| {
            // A ponte não sabe do registro: `installed` é preenchido aqui, como em `prisma_status`.
            let (reg, inner, games, cache, exes, bridge_epic) = (
                registry.clone(),
                sink.clone(),
                db.clone(),
                cached_games.clone(),
                exe_index.clone(),
                epic_dir.clone(),
            );
            let bridge_sink: EventSink = Arc::new(move |ev| match ev {
                CoreEvent::PrismaChanged { mut status } => {
                    status.installed = prisma_installed(reg.as_ref(), status.connected);
                    inner(CoreEvent::PrismaChanged { status })
                }
                CoreEvent::PrismaExeOptionsChanged { exe } => {
                    // exe vazio vale para mudanças globais (ex.: gravação ao vivo começou/parou).
                    if exe.is_empty() {
                        inner(CoreEvent::PrismaOptionsChanged { game_id: 0 });
                    } else {
                        let sdir = steam_root(reg.as_ref());
                        for game_id in exes.games_for(&games, &bridge_epic, sdir.as_deref(), &exe) {
                            inner(CoreEvent::PrismaOptionsChanged { game_id });
                        }
                    }
                }
                other => inner(other),
            });
            PrismaBridge::start_with_games(
                pipe,
                env!("CARGO_PKG_VERSION").to_string(),
                prisma::RETRY,
                bridge_sink,
                Arc::new(move || cache.lock().unwrap_or_else(|e| e.into_inner()).clone()),
            )
        });
        // Coalesce `sync_prisma_games()` e evita varrer pastas na thread do pipe.
        let prisma_games_tx = prisma.as_ref().and_then(|bridge| {
            let (tx, rx) = std::sync::mpsc::channel::<()>();
            let (worker_db, worker_cache, worker_bridge, worker_reg, worker_epic, worker_exes) = (
                db.clone(),
                cached_games.clone(),
                bridge.clone(),
                registry.clone(),
                epic_dir.clone(),
                exe_index.clone(),
            );
            std::thread::Builder::new()
                .name("prisma-games-sync".into())
                .spawn(move || {
                    let mut last: Vec<prisma_link::StoreGame> = Vec::new();
                    while rx.recv().is_ok() {
                        while rx.try_recv().is_ok() {}
                        let sdir = steam_root(worker_reg.as_ref());
                        let next = collect_store_games(&worker_db, &worker_epic, sdir.as_deref(), &worker_exes);
                        if next != last {
                            *worker_cache.lock().unwrap_or_else(|e| e.into_inner()) = next.clone();
                            last = next;
                            worker_bridge.sync_games();
                        }
                    }
                })
                .ok()
                .map(|_| {
                    let _ = tx.send(());
                    tx
                })
        });
        // O Tracker chama isto com o próprio Mutex preso: `signal` só enfileira.
        let signals: launch::GameSignalSink = match &prisma {
            Some(bridge) => {
                let bridge = bridge.clone();
                Arc::new(move |s| bridge.signal(s))
            }
            None => Arc::new(|_| {}),
        };
        let tracker = Tracker::new(db.clone(), processes.clone(), clock.clone(), sink.clone(), signals, input);
        let saves = saves::Saves::new(
            db.clone(),
            clock.clone(),
            registry.clone(),
            processes.clone(),
            prisma.clone(),
            sink.clone(),
        );
        let (close_backup_tx, close_backup_rx) =
            std::sync::mpsc::channel::<(i64, Option<launch::CloseBackup>)>();
        let worker_saves = saves.clone();
        let _ = std::thread::Builder::new()
            .name("saves-close-backup".into())
            .spawn(move || {
                while let Ok((game_id, target)) = close_backup_rx.recv() {
                    worker_saves.run_close_backup(game_id, target);
                }
            });
        let core = Core {
            db,
            clock,
            credentials,
            shell,
            processes,
            scripts,
            process_control,
            sink,
            library_lock: Mutex::new(()),
            roms_startup_done: Default::default(),
            sources,
            recomps,
            queue,
            tracker: Mutex::new(tracker),
            registry,
            epic_dir,
            downloads_dir,
            steam_journal,
            m3u_dir,
            steam_restarting: Default::default(),
            steam_journal_lock: Default::default(),
            // Na abertura confere uma vez: a Steam pode ter trocado de conta ou sido reinstalada.
            steam_global_due: std::sync::atomic::AtomicBool::new(true),
            steam_was_running: Default::default(),
            steam_global_journal,
            user_registry,
            prisma,
            prisma_games_tx,
            exe_index,
            achievement_sources,
            ach_all_wanted: Default::default(),
            stores: store_list,
            stores_lock: tokio::sync::Mutex::new(()),
            ra,
            media,
            thumbnailer,
            videos_dir,
            capture_failures: Mutex::new(HashSet::new()),
            http: shared_http,
            pcgw: metadata::PcgwClient::new(Arc::new(Http::new(Duration::from_secs(1))), metadata::PCGW_BASE_URL),
            pcgw_busy: Mutex::new(HashSet::new()),
            ach_icons_busy: Mutex::new(HashMap::new()),
            saves,
            close_backup_tx,
        };
        // Companheiros de uma execução anterior: as sessões dela já foram fechadas acima.
        core.close_companions(None);
        Ok(core)
    }

    /// Quem faz as consultas ao PCGamingWiki (no app, a janela WebView2: o Cloudflare barra o reqwest).
    pub fn set_pcgw_fetch(&mut self, fetch: Arc<dyn metadata::PcgwFetch>) {
        self.pcgw = metadata::PcgwClient::new(fetch, metadata::PCGW_BASE_URL);
    }

    #[cfg(test)]
    pub(crate) fn set_pcgw_base(&mut self, url: &str) {
        self.pcgw = metadata::PcgwClient::new(Arc::new(Http::new(Duration::ZERO)), url);
    }

    #[cfg(test)]
    pub(crate) fn set_achievement_sources(&mut self, s: Vec<Arc<dyn AchievementSource>>) {
        self.achievement_sources = s;
    }

    // --- Conquistas ---

    /// Testa o login do RetroAchievements (usuário e chave guardados).
    pub async fn ra_status(&self) -> Result<achievements::retroachievements::RaStatus, CoreError> {
        Ok(self.ra.status().await?)
    }

    /// Qual jogo do RetroAchievements é este (e como foi achado).
    pub async fn ra_match(&self, id: i64) -> Result<achievements::retroachievements::RaMatch, CoreError> {
        Ok(self.ra.find(&self.game(id)?).await?)
    }

    /// Jogos do mesmo sistema que parecem com `text` (vazio: o título do jogo).
    pub async fn ra_search(
        &self,
        id: i64,
        text: &str,
    ) -> Result<Vec<achievements::retroachievements::RaGameView>, CoreError> {
        Ok(self.ra.search(&self.game(id)?, text).await?)
    }

    /// Fixa o jogo do RA (`Some(0)` = sem conquistas) ou volta ao automático (`None`) e busca as conquistas dele.
    pub async fn ra_set_game(&self, id: i64, ra_id: Option<u64>) -> Result<(), CoreError> {
        let game = self.game(id)?;
        let value = ra_id.map(|n| n.to_string());
        Games::set_override(&self.db, id, achievements::retroachievements::OVERRIDE_KEY, value.as_deref())?;
        // Troca só com a resposta na mão: sem rede, o erro volta e as conquistas antigas ficam até a próxima busca.
        // Sem jogo, sem conquistas no site ou "sem conquistas" esvaziam o conjunto.
        let set = self.ra.fetch(&game, "en").await?.unwrap_or_default();
        let changed = AchievementStore::save(&self.db, id, "retroachievements", &set)?;
        if self.download_achievement_icons(id).await || changed {
            (self.sink)(CoreEvent::AchievementsUpdated { game_id: id });
        }
        Ok(())
    }

    pub fn achievements(&self, id: i64) -> Result<AchievementsView, CoreError> {
        Ok(self.achievements_with_missing(id)?.0)
    }

    /// Igual a `achievements`, mas informa se há ícones sem arquivo válido que podem ser baixados.
    pub fn achievements_with_missing(&self, id: i64) -> Result<(AchievementsView, bool), CoreError> {
        self.game(id)?;
        Ok(AchievementStore::view_checked(&self.db, id, self.media.root())?)
    }

    /// Destaques da aba Conquistas: as `limit` últimas e as `limit` mais raras desbloqueadas.
    pub fn achievement_highlights(&self, limit: usize) -> Result<AchievementHighlights, CoreError> {
        Ok(self.achievement_highlights_with_missing(limit)?.0)
    }

    /// Igual a `achievement_highlights`, mas retorna também os `game_id`s com ícones baixáveis.
    pub fn achievement_highlights_with_missing(
        &self,
        limit: usize,
    ) -> Result<(AchievementHighlights, Vec<i64>), CoreError> {
        Ok(AchievementStore::highlights_checked(&self.db, limit, self.media.root())?)
    }

    /// Busca as conquistas de todos os jogos (ou só de `only`). Devolve quantos jogos mudaram.
    pub async fn refresh_achievements(&self, only: Option<i64>) -> usize {
        if let Some(id) = only {
            let game = Games::get(&self.db, id).ok().flatten();
            return self.achievements_pass(game.into_iter().collect()).await.0;
        }
        let started = self.clock.now();
        let (updated, answered) = self.achievements_pass(Games::list(&self.db).unwrap_or_default()).await;
        // Sem resposta de jogo nenhum (sem rede), a próxima passada de fundo continua completa.
        if answered > 0
            && let Err(e) = Settings::set(&self.db, ACH_FULL_PASS_KEY, &started.to_string())
        {
            tracing::warn!("gravar {ACH_FULL_PASS_KEY}: {e}");
        }
        updated
    }

    /// Pede que a próxima passada de fundo busque todos, mesmo que já haja uma em andamento.
    pub fn want_all_achievements(&self) {
        self.ach_all_wanted.store(true, std::sync::atomic::Ordering::SeqCst);
    }

    /// A completa guardada deixou de valer. Gravado, para valer depois de fechar; e pedido, porque
    /// uma passada em curso regravaria a hora.
    fn expire_full_achievement_pass(&self) -> Result<(), CoreError> {
        self.want_all_achievements();
        Ok(Settings::set(&self.db, ACH_FULL_PASS_KEY, "")?)
    }

    pub fn wants_all_achievements(&self) -> bool {
        self.ach_all_wanted.load(std::sync::atomic::Ordering::SeqCst)
    }

    /// Passada de fundo (abertura, lojas, botão): todos se pedido ou se a última completa tem 24 h;
    /// senão só os jogos nunca buscados ou jogados depois da última busca deles.
    pub async fn refresh_due_achievements(&self) -> usize {
        let wanted = self.ach_all_wanted.swap(false, std::sync::atomic::Ordering::SeqCst);
        let last = Settings::get(&self.db, ACH_FULL_PASS_KEY).ok().flatten().and_then(|v| v.parse::<i64>().ok());
        let recent = last.is_some_and(|t| (0..ACH_FULL_EVERY).contains(&(self.clock.now() - t)));
        if wanted || !recent {
            return self.refresh_achievements(None).await;
        }
        let fresh = AchievementStore::up_to_date(&self.db).unwrap_or_else(|e| {
            tracing::warn!(error = %e, "falha ao ler a hora das buscas de conquistas");
            Default::default()
        });
        let mut games = Games::list(&self.db).unwrap_or_default();
        games.retain(|g| !fresh.contains(&g.id));
        self.achievements_pass(games).await.0
    }

    /// Busca, entre `games`, os que alguma fonte atende, até `ACH_GAMES_AT_ONCE` ao mesmo tempo, e
    /// baixa os ícones que faltam. Erro de fonte é registrado e a fonte é pulada. Emite
    /// `AchievementsUpdated` por jogo que mudou, `AchievementsProgress` a cada jogo terminado e
    /// `AchievementsFinished` no fim; sem jogo nenhum, não emite nada. Devolve (mudaram, sem falha).
    async fn achievements_pass(&self, mut games: Vec<Game>) -> (usize, usize) {
        use futures::stream::{FuturesUnordered, StreamExt};
        games.retain(|g| self.achievement_sources.iter().any(|s| s.handles(g)));
        if games.is_empty() {
            return (0, 0);
        }
        let lang = Settings::get(&self.db, "lang")
            .ok()
            .flatten()
            .filter(|l| !l.trim().is_empty())
            .unwrap_or_else(|| "en".to_string());
        let total = games.len() as u32;
        (self.sink)(CoreEvent::AchievementsProgress { done: 0, total });
        let (mut done, mut updated, mut failed) = (0u32, 0u32, 0u32);
        // FuturesUnordered sem closures: `buffer_unordered` com closure que empresta `self`
        // deixa o future sem `Send` "geral o bastante" para o `spawn` do Tauri.
        let mut queue = games.iter();
        let mut running = FuturesUnordered::new();
        for game in queue.by_ref().take(ACH_GAMES_AT_ONCE) {
            running.push(self.refresh_game_achievements(game, &lang));
        }
        while let Some((game_id, changed, ok)) = running.next().await {
            if let Some(game) = queue.next() {
                running.push(self.refresh_game_achievements(game, &lang));
            }
            done += 1;
            if changed {
                updated += 1;
                (self.sink)(CoreEvent::AchievementsUpdated { game_id });
            }
            if !ok {
                failed += 1;
            }
            (self.sink)(CoreEvent::AchievementsProgress { done, total });
        }
        (self.sink)(CoreEvent::AchievementsFinished { updated, failed });
        (updated as usize, (total - failed) as usize)
    }

    /// Um jogo: busca em cada fonte, grava e baixa os ícones. Devolve (id, mudou, sem falha).
    async fn refresh_game_achievements(&self, game: &Game, lang: &str) -> (i64, bool, bool) {
        // A hora é a do começo: o que for jogado durante a busca conta como depois dela.
        let started = self.clock.now();
        let mut changed = false;
        let mut ok = true;
        for source in self.achievement_sources.iter().filter(|s| s.handles(game)) {
            let set = match source.fetch(game, lang).await {
                Ok(Some(set)) => set,
                Ok(None) => continue,
                Err(e) => {
                    ok = false;
                    tracing::warn!(game = game.id, source = source.name(), error = %e,
                        "falha ao buscar conquistas");
                    continue;
                }
            };
            match AchievementStore::save(&self.db, game.id, source.name(), &set) {
                Ok(c) => changed |= c,
                Err(e) => {
                    ok = false;
                    tracing::warn!(game = game.id, error = %e, "falha ao gravar conquistas");
                }
            }
        }
        if ok && let Err(e) = AchievementStore::mark_checked(&self.db, game.id, started) {
            tracing::warn!(game = game.id, error = %e, "falha ao gravar a hora da busca");
        }
        changed |= self.download_achievement_icons(game.id).await;
        (game.id, changed, ok)
    }

    /// Baixa os ícones em falta sob demanda e avisa a interface em lotes conforme gravam.
    pub async fn download_missing_achievement_icons(&self, game_id: i64) -> bool {
        self.download_achievement_icons_inner(game_id, true, false).await
    }

    /// Baixa os ícones sem arquivo após `save`; se já houver download em voo para o jogo, pede nova checagem ao fim.
    async fn download_achievement_icons(&self, game_id: i64) -> bool {
        self.download_achievement_icons_inner(game_id, false, true).await
    }

    async fn download_achievement_icons_inner(
        &self,
        game_id: i64,
        emit_updates: bool,
        mark_recheck_if_busy: bool,
    ) -> bool {
        {
            let mut busy = self.ach_icons_busy.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(recheck) = busy.get_mut(&game_id) {
                if mark_recheck_if_busy {
                    *recheck = true;
                }
                return false;
            }
            busy.insert(game_id, false);
        }
        let _guard = BusyGuard(&self.ach_icons_busy, game_id);
        let mut any_stored = false;
        let mut pass = 0usize;
        loop {
            let db = self.db.clone();
            let root = self.media.root().to_path_buf();
            let missing = match tokio::task::spawn_blocking(move || {
                AchievementStore::missing_icons(&db, game_id, Some(&root))
            })
            .await
            {
                Ok(Ok(m)) => m,
                Ok(Err(e)) => {
                    tracing::warn!(game = game_id, error = %e, "falha ao listar ícones");
                    break;
                }
                Err(e) => {
                    tracing::warn!(game = game_id, error = %e, "falha ao listar ícones");
                    break;
                }
            };
            if !missing.is_empty() {
                use futures::stream::{FuturesUnordered, StreamExt};
                let mut queue = missing.iter();
                let mut running = FuturesUnordered::new();
                for (source, api_name, url, locked) in queue.by_ref().take(ACH_ICONS_AT_ONCE) {
                    running.push(self.download_achievement_icon(game_id, source, api_name, url, *locked));
                }
                let notify = emit_updates || pass > 0;
                let mut since_emit = 0usize;
                while let Some(one) = running.next().await {
                    if one {
                        any_stored = true;
                        since_emit += 1;
                        if notify && since_emit >= 16 {
                            since_emit = 0;
                            (self.sink)(CoreEvent::AchievementsUpdated { game_id });
                        }
                    }
                    if let Some((source, api_name, url, locked)) = queue.next() {
                        running.push(self.download_achievement_icon(game_id, source, api_name, url, *locked));
                    }
                }
                if notify && since_emit > 0 {
                    (self.sink)(CoreEvent::AchievementsUpdated { game_id });
                }
            }
            let again = self
                .ach_icons_busy
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .get_mut(&game_id)
                .is_some_and(|r| std::mem::replace(r, false));
            if !again {
                break;
            }
            pass += 1;
        }
        any_stored
    }

    /// Um ícone: baixa, confere formato de imagem, grava em mídia e registra no banco fora da thread async.
    async fn download_achievement_icon(
        &self,
        game_id: i64,
        source: &str,
        api_name: &str,
        url: &str,
        locked: bool,
    ) -> bool {
        let bytes = match self.http.get_bytes(url).await {
            Ok(b) => b,
            // Só "não existe" vira falha guardada; rede, 429 e 5xx tentam de novo depois.
            Err(ProviderError::Http(404 | 410)) => {
                let db = self.db.clone();
                let url = url.to_string();
                let now = self.clock.now();
                let res = tokio::task::spawn_blocking(move || {
                    AchievementStore::mark_icon_failed(&db, &url, now)
                })
                .await;
                if let Ok(Err(e)) = res {
                    tracing::warn!(game = game_id, error = %e, "falha ao registrar ícone ausente");
                }
                return false;
            }
            Err(e) => {
                tracing::warn!(game = game_id, api_name, error = %e,
                    "falha ao baixar ícone de conquista");
                return false;
            }
        };
        if image::guess_format(&bytes).is_err() {
            tracing::warn!(game = game_id, api_name, url, "ícone de conquista não é uma imagem válida");
            return false;
        }
        let media = self.media.clone();
        let db = self.db.clone();
        let source = source.to_string();
        let api_name_owned = api_name.to_string();
        let url_owned = url.to_string();
        let ext = url_ext(url).to_string();
        match tokio::task::spawn_blocking(move || {
            let path = media
                .store_file(game_id, "ach", &bytes, &ext)
                .map_err(|e| format!("arquivo: {e}"))?;
            AchievementStore::set_icon(&db, game_id, &source, &api_name_owned, locked, &url_owned, &path)
                .map_err(|e| format!("banco: {e}"))
        })
        .await
        {
            Ok(Ok(())) => true,
            Ok(Err(e)) => {
                tracing::warn!(game = game_id, api_name, error = %e, "falha ao salvar ícone de conquista");
                false
            }
            Err(e) => {
                tracing::warn!(game = game_id, api_name, error = %e, "falha ao salvar ícone de conquista");
                false
            }
        }
    }

    // --- Capturas ---

    /// Capturas do jogo: as do jogador (pasta da Steam do jogo; Game Bar e Prisma ligados pelas
    /// sessões), da mais recente para a mais antiga, e depois as oficiais. `thumb_path` só vem
    /// quando a miniatura já existe (`prepare_captures` as cria); vídeos trazem a duração.
    pub fn captures(&self, id: i64) -> Result<Vec<Capture>, CoreError> {
        let game = self.game(id)?;
        let player = self.player_captures(&game)?;
        let thumbs: HashMap<PathBuf, PathBuf> = player
            .iter()
            .filter_map(|(_, f)| Some((f.path.clone(), self.media.thumb_for(id, &thumb_key(f))?)))
            .collect();
        let mut list = captures::merge(player, ScreenshotStore::list(&self.db, id)?);
        for c in list
            .iter_mut()
            .filter(|c| c.origin != CaptureOrigin::Official)
        {
            let Some(path) = c.path.as_ref() else {
                continue;
            };
            c.thumb_path = thumbs.get(path).cloned();
            if c.kind == CaptureKind::Video {
                c.duration_secs = mp4::duration_secs(path);
            }
        }
        Ok(list)
    }

    /// Baixa até 12 capturas oficiais ainda sem arquivo (com miniatura de 320 px) e cria até 24
    /// miniaturas de capturas do jogador que faltam, das mais recentes para as mais antigas.
    /// Emite `CapturesUpdated` se fez alguma coisa e devolve quantos itens fez.
    ///
    /// Bloqueia até 5 s perguntando ao Prisma pelas pastas de captura (Ruling R19): chame de uma
    /// thread de bloqueio (`block_on` dentro de `spawn_blocking`), nunca da thread da interface
    /// nem direto num executor assíncrono.
    pub async fn prepare_captures(&self, id: i64) -> usize {
        let game = match self.game(id) {
            Ok(g) => g,
            Err(e) => {
                tracing::warn!(game = id, error = %e, "capturas: jogo indisponível");
                return 0;
            }
        };
        let done = self.download_official_shots(id).await + self.make_capture_thumbs(&game).await;
        if done > 0 {
            (self.sink)(CoreEvent::CapturesUpdated { game_id: id });
        }
        done
    }

    /// Abre uma captura no programa padrão. Só aceita um caminho que `captures(id)` lista, para
    /// que a interface não abra um arquivo qualquer.
    pub fn open_capture(&self, id: i64, path: &Path) -> Result<(), CoreError> {
        let listed = self.listed_capture(id, path)?;
        self.shell
            .open_uri(&listed.to_string_lossy())
            .map_err(CoreError::Io)
    }

    /// Imagem de até 1920 px de largura para ver a captura em tamanho grande, em
    /// `media/{id}/previews/`. Feita pelo `Thumbnailer` na primeira vez (vídeo dá o quadro do
    /// Windows) e reaproveitada depois, enquanto o arquivo não mudar. Mesma validação de
    /// `open_capture`. Síncrono: chame de uma thread de bloqueio.
    pub fn capture_preview(&self, id: i64, path: &Path) -> Result<PathBuf, CoreError> {
        let listed = self.listed_capture(id, path)?;
        let key = preview_key(&listed);
        if let Some(done) = self.media.preview_for(id, &key) {
            return Ok(done);
        }
        let jpeg = self
            .thumbnailer
            .thumbnail(&listed, CAPTURE_PREVIEW_WIDTH)
            .ok_or_else(|| {
                CoreError::Io(io::Error::other(format!(
                    "no preview for {}",
                    listed.display()
                )))
            })?;
        self.media
            .store_preview(id, &key, &jpeg)
            .map_err(CoreError::Io)
    }

    /// O caminho como `captures(id)` o lista, se for mesmo uma captura do jogo com extensão
    /// aceita; senão `InvalidArgument`.
    fn listed_capture(&self, id: i64, path: &Path) -> Result<PathBuf, CoreError> {
        let wanted = path_key(path);
        let listed = self
            .captures(id)?
            .into_iter()
            .filter_map(|c| c.path)
            .find(|p| path_key(p) == wanted)
            .ok_or_else(|| {
                CoreError::InvalidArgument(format!(
                    "not a capture of game {id}: {}",
                    path.display()
                ))
            })?;
        // Segunda barreira: só aceita arquivo com extensão de captura, venha de onde vier.
        if !scan::is_accepted(&listed) {
            return Err(CoreError::InvalidArgument(format!(
                "not a capture file: {}",
                listed.display()
            )));
        }
        Ok(listed)
    }

    /// Pastas de captura do Prisma, sem repetição. Com a ponte conectada e a capacidade
    /// `capture_dirs`, pergunta ao Prisma e guarda a resposta em `prisma.capture_dirs`; sem ela,
    /// ou se falhar, usa a última resposta guardada; sem nada guardado,
    /// `%USERPROFILE%\Videos\Prisma`. Bloqueia até 5 s: chame fora da thread da interface.
    fn prisma_capture_dirs(&self) -> Vec<PathBuf> {
        #[derive(serde::Serialize, serde::Deserialize)]
        struct Dirs {
            shots: Option<PathBuf>,
            replays: Option<PathBuf>,
        }
        let asked = self
            .prisma
            .as_ref()
            .and_then(|bridge| bridge.capture_dirs().ok())
            .map(|(shots, replays)| Dirs {
                shots: Some(shots),
                replays: Some(replays),
            });
        if let Some(dirs) = &asked
            && let Ok(json) = serde_json::to_string(dirs)
        {
            // Só cache: se não gravar, a resposta de agora ainda vale.
            let _ = Settings::set(&self.db, PRISMA_CAPTURE_DIRS_KEY, &json);
        }
        let dirs = asked.or_else(|| {
            Settings::get(&self.db, PRISMA_CAPTURE_DIRS_KEY)
                .ok()
                .flatten()
                .and_then(|json| serde_json::from_str::<Dirs>(&json).ok())
        });
        let mut seen = HashSet::new();
        let found: Vec<PathBuf> = dirs
            .into_iter()
            .flat_map(|d| [d.shots, d.replays])
            .flatten()
            .filter(|p| !p.as_os_str().is_empty() && seen.insert(path_key(p)))
            .collect();
        if !found.is_empty() {
            return found;
        }
        std::env::var_os("USERPROFILE")
            .map(|home| PathBuf::from(home).join("Videos").join("Prisma"))
            .into_iter()
            .collect()
    }

    /// Move as fotos e os vídeos que o Prisma gravou soltos na pasta dele durante a última sessão
    /// do jogo para `{pasta}/{jogo}/Fotos` e `…/Vídeos` (nomes no idioma do launcher) e devolve
    /// quantos moveu. Arquivo que também cai na sessão de outro jogo fica solto. Bloqueia até 5 s
    /// (pergunta as pastas ao Prisma): chame de uma thread de bloqueio.
    // shortcut: só no fim da sessão; foto salva depois (editor do Prisma ainda aberto) fica solta,
    // e continua listada. Se incomodar, o Prisma precisa receber a pasta do jogo.
    pub fn organize_captures(&self, id: i64) -> usize {
        // Esse Prisma já grava na pasta do jogo: não há o que mover.
        if self.prisma.as_ref().is_some_and(|b| b.status().has(prisma_link::cap::CAPTURE_GAME_DIRS)) {
            return 0;
        }
        // O nome é o da entrada principal: o mesmo jogo em duas lojas usa uma pasta só.
        let Some(main) = self.entry_rows(id).ok().and_then(|rows| rows.into_iter().next()) else {
            return 0;
        };
        let windows = Sessions::windows(&self.db, id, self.clock.now()).unwrap_or_default();
        let Some(&last) = windows.last() else {
            return 0;
        };
        let folder = folders::safe_name(&main.name);
        let portuguese = self.is_portuguese();
        let mut moved = 0;
        for dir in self.prisma_capture_dirs() {
            for file in scan::within_sessions(scan::list_dir(&dir), &[last]) {
                // Na dúvida (erro ou outro jogo aberto naquela hora), não mexe.
                let at = file.modified;
                let alone = Sessions::other_games_between(&self.db, id, at, at)
                    .is_ok_and(|others| others.is_empty());
                if alone && folders::file_away(&file.path, &folder, portuguese) {
                    moved += 1;
                }
            }
        }
        if moved > 0 {
            (self.sink)(CoreEvent::CapturesUpdated { game_id: id });
        }
        moved
    }

    /// Arquivos do jogador ligados à entrada do jogo (todas as lojas do grupo): a pasta da Steam
    /// do jogo inteira (só lojas Steam) e, filtrados pelas sessões de qualquer loja, os do Game
    /// Bar, do Prisma (soltos ou nas pastas por jogo) e da pasta extra. Pasta ou arquivo repetido
    /// entra uma vez só.
    fn player_captures(&self, game: &Game) -> Result<Vec<(CaptureOrigin, FileEntry)>, CoreError> {
        let rows = self.entry_rows(game.id)?;
        let mut out = Vec::new();
        let mut seen = HashSet::new();
        if let Some(root) = steam_root(self.registry.as_ref())
            && let Some(account) = active_account(&root)
        {
            for g in rows.iter().filter(|g| g.source == SourceId::Steam) {
                let dir = scan::steam_dir(&root, account, &g.source_id);
                if seen.insert(path_key(&dir)) {
                    out.extend(scan::list_dir(&dir).into_iter().map(|f| (CaptureOrigin::Steam, f)));
                }
            }
        }
        let mut windows = Vec::new();
        for g in &rows {
            windows.extend(Sessions::windows(&self.db, g.id, self.clock.now())?);
        }
        if windows.is_empty() {
            return Ok(out);
        }
        let game_bar = scan::game_bar_dir(self.registry.as_ref(), self.videos_dir.as_deref());
        let dirs = game_bar
            .into_iter()
            .map(|d| (CaptureOrigin::GameBar, d))
            .chain(
                self.prisma_capture_dirs()
                    .into_iter()
                    .map(|d| (CaptureOrigin::Prisma, d)),
            )
            .chain(self.extra_capture_dir().map(|d| (CaptureOrigin::Folder, d)));
        for (origin, dir) in dirs {
            if !seen.insert(path_key(&dir)) {
                continue;
            }
            // Só o Prisma tem pastas por jogo: nas outras origens, subpasta não é lida.
            let files = match origin {
                CaptureOrigin::Prisma => folders::list(&dir),
                _ => scan::list_dir(&dir),
            };
            let files = scan::within_sessions(files, &windows);
            // Uma pasta pode estar dentro da outra (a extra apontando para a de um jogo).
            let new = files.into_iter().filter(|f| {
                !self.filed_under_another(&rows[0], &dir, f) && seen.insert(path_key(&f.path))
            });
            out.extend(new.map(|f| (origin, f)));
        }
        Ok(out)
    }

    /// A captura está na pasta de outro jogo que estava aberto naquela hora (com a folga das
    /// sessões)? Pasta que não é de nenhum deles (jogo renomeado) continua valendo pela hora.
    fn filed_under_another(&self, game: &Game, dir: &Path, file: &FileEntry) -> bool {
        // `{dir}/{jogo}/{subpasta}/arquivo`; arquivo solto em `dir` não é de pasta nenhuma.
        if file.path.parent() == Some(dir) {
            return false;
        }
        let Some(folder) = file.path.parent().and_then(Path::parent).and_then(Path::file_name)
        else {
            return false;
        };
        if folder == folders::safe_name(&game.name).as_str() {
            return false;
        }
        let (from, to) = (file.modified - scan::SLACK_SECS, file.modified + scan::SLACK_SECS);
        Sessions::other_games_between(&self.db, game.id, from, to)
            .unwrap_or_default()
            .into_iter()
            .filter_map(|id| self.entry_rows(id).ok()?.into_iter().next())
            .any(|main| folder == folders::safe_name(&main.name).as_str())
    }

    /// Pasta extra de capturas escolhida nas Configurações; vazio é "nenhuma".
    fn extra_capture_dir(&self) -> Option<PathBuf> {
        let raw = Settings::get(&self.db, EXTRA_CAPTURE_DIR_KEY).ok().flatten()?;
        let raw = raw.trim();
        (!raw.is_empty()).then(|| PathBuf::from(raw))
    }

    /// Esta chave já falhou nesta execução?
    fn capture_failed(&self, key: &str) -> bool {
        self.capture_failures
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .contains(key)
    }

    fn remember_capture_failure(&self, key: String) {
        self.capture_failures
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(key);
    }

    /// Capturas oficiais: baixa as que não têm arquivo (como `shot-…`) e faz a miniatura de
    /// 320 px das que ainda não têm; no máximo 12 tentativas por chamada. URL que não baixa e
    /// arquivo sem miniatura possível ficam lembrados até o launcher reabrir.
    async fn download_official_shots(&self, game_id: i64) -> usize {
        let shots = match ScreenshotStore::list(&self.db, game_id) {
            Ok(s) => s,
            Err(e) => {
                tracing::warn!(game = game_id, error = %e, "falha ao listar capturas oficiais");
                return 0;
            }
        };
        let pending = shots.into_iter().filter(|s| match &s.path {
            None => !self.capture_failed(&download_failure_key(&s.url)),
            Some(p) => s.thumb_path.is_none() && !self.capture_failed(&shot_thumb_key(p)),
        });
        let mut done = 0;
        for shot in pending.take(MAX_OFFICIAL_DOWNLOADS) {
            let downloaded = shot.path.is_none();
            let (path, bytes) = match shot.path {
                Some(p) => match std::fs::read(&p) {
                    Ok(b) => (p, b),
                    Err(e) => {
                        tracing::warn!(game = game_id, error = %e,
                            "captura oficial baixada ilegível");
                        self.remember_capture_failure(shot_thumb_key(&p));
                        continue;
                    }
                },
                None => {
                    let bytes = match self.http.get_bytes(&shot.url).await {
                        Ok(b) => b,
                        Err(e) => {
                            tracing::warn!(game = game_id, url = shot.url, error = %e,
                                "falha ao baixar captura oficial");
                            self.remember_capture_failure(download_failure_key(&shot.url));
                            continue;
                        }
                    };
                    match self
                        .media
                        .store_file(game_id, "shot", &bytes, url_ext(&shot.url))
                    {
                        Ok(p) => (p, bytes),
                        Err(e) => {
                            tracing::warn!(game = game_id, error = %e,
                                "falha ao gravar captura oficial");
                            continue;
                        }
                    }
                }
            };
            let jpeg =
                tokio::task::spawn_blocking(move || media::make_thumb(&bytes, CAPTURE_THUMB_WIDTH))
                    .await
                    .ok()
                    .flatten();
            if jpeg.is_none() {
                self.remember_capture_failure(shot_thumb_key(&path));
            }
            // A chave é o arquivo baixado, que já tem nome pelo conteúdo.
            let thumb = jpeg.and_then(|jpeg| {
                self.media
                    .store_thumb(game_id, &path.to_string_lossy(), &jpeg)
                    .inspect_err(|e| {
                        tracing::warn!(game = game_id, error = %e,
                            "falha ao gravar miniatura de captura oficial");
                    })
                    .ok()
            });
            if !downloaded && thumb.is_none() {
                continue;
            }
            match ScreenshotStore::set_files(
                &self.db,
                game_id,
                &shot.provider,
                shot.ord,
                &path,
                thumb.as_deref(),
            ) {
                Ok(()) => done += 1,
                Err(e) => tracing::warn!(game = game_id, error = %e,
                    "falha ao registrar captura oficial"),
            }
        }
        done
    }

    /// Faz as miniaturas que faltam, das capturas mais recentes para as mais antigas, com no
    /// máximo 24 tentativas por chamada. Arquivo que o `Thumbnailer` não lê fica lembrado e não é
    /// tentado de novo até o launcher reabrir.
    async fn make_capture_thumbs(&self, game: &Game) -> usize {
        let mut files: Vec<FileEntry> = match self.player_captures(game) {
            Ok(p) => p.into_iter().map(|(_, f)| f).collect(),
            Err(e) => {
                tracing::warn!(game = game.id, error = %e, "falha ao listar capturas");
                return 0;
            }
        };
        files.sort_by(|a, b| {
            b.modified
                .cmp(&a.modified)
                .then_with(|| a.path.cmp(&b.path))
        });
        let pending = files.into_iter().filter_map(|f| {
            let key = thumb_key(&f);
            let skip = self.media.thumb_for(game.id, &key).is_some()
                || self.capture_failed(&player_failure_key(&key));
            (!skip).then_some((f, key))
        });
        let mut made = 0;
        for (f, key) in pending.take(MAX_CAPTURE_THUMBS) {
            let thumbnailer = self.thumbnailer.clone();
            let path = f.path.clone();
            let jpeg = tokio::task::spawn_blocking(move || {
                thumbnailer.thumbnail(&path, CAPTURE_THUMB_WIDTH)
            })
            .await;
            let Ok(Some(jpeg)) = jpeg else {
                tracing::debug!(game = game.id, path = %f.path.display(), "captura sem miniatura");
                self.remember_capture_failure(player_failure_key(&key));
                continue;
            };
            match self.media.store_thumb(game.id, &key, &jpeg) {
                Ok(_) => made += 1,
                Err(e) => tracing::warn!(game = game.id, error = %e,
                    "falha ao gravar miniatura de captura"),
            }
        }
        made
    }

    fn game(&self, id: i64) -> Result<Game, CoreError> {
        Games::get(&self.db, id)?.ok_or(CoreError::NotFound { id })
    }

    // --- Biblioteca ---

    /// Todos os jogos, cada um com as miniaturas de capa e ícone (preferência de arte
    /// aplicada), sem uma consulta por jogo.
    pub fn list_games(&self) -> Result<Vec<GameSummary>, CoreError> {
        let games = Games::list(&self.db)?;
        let mut thumbs = MediaStore::list_thumbs(&self.db)?;
        let mut genres = MetadataStore::genres_by_game(&self.db)?;
        let mut platforms = platform::platforms_by_game(&self.db, &games)?;
        let mut dates = MetadataStore::values_by_game(&self.db, Field::ReleaseDate)?;
        let mut developers = MetadataStore::values_by_game(&self.db, Field::Developer)?;
        let mut achievements = AchievementStore::counts(&self.db)?;
        let (list, members): (Vec<GameSummary>, Vec<GameSummary>) = games
            .into_iter()
            .map(|game| {
                let (cover_thumb, icon_thumb, banner_thumb) =
                    thumbs.remove(&game.id).unwrap_or_default();
                GameSummary {
                    genres: genres.remove(&game.id).unwrap_or_default(),
                    platforms: platforms.remove(&game.id).unwrap_or_default(),
                    year: dates
                        .remove(&game.id)
                        .and_then(|d| d.get(..4)?.parse().ok()),
                    developer: developers.remove(&game.id),
                    achievements: achievements.remove(&game.id),
                    game,
                    cover_thumb,
                    icon_thumb,
                    banner_thumb,
                }
            })
            .partition(|s| s.group_id.is_none());
        // O mesmo jogo em várias lojas é uma entrada só: as outras linhas somam na principal.
        let mut by_main: HashMap<i64, Vec<Game>> = HashMap::new();
        for m in members {
            by_main.entry(m.group_id.unwrap_or_default()).or_default().push(m.game);
        }
        // Loja em "só instalados" esconde as linhas comprados e não instaladas; a entrada some só se nenhuma
        // linha dela aparece (uma loja instalada, ou outra loja em "todos", mantém a entrada).
        let shown = stores::shown_rule(&self.db);
        let mut out = Vec::with_capacity(list.len());
        for mut s in list {
            let ms = by_main.remove(&s.id).unwrap_or_default();
            if !shown(&s.game) && !ms.iter().any(&shown) {
                continue;
            }
            Entries::fold(&mut s.game, &ms);
            out.push(s);
        }
        Ok(out)
    }

    pub fn game_detail(&self, id: i64) -> Result<GameDetail, CoreError> {
        let mut game = self.game(id)?;
        let members = Games::members_of(&self.db, id)?;
        Entries::fold(&mut game, &members);
        let (game_source, install_dir) = (game.source, game.install_dir.clone());
        let (launch, source_id) = (game.launch.clone(), game.source_id.clone());
        let mut art = HashMap::new();
        for kind in [
            ArtKind::Cover,
            ArtKind::Background,
            ArtKind::Logo,
            ArtKind::Icon,
        ] {
            if let Some(m) = MediaStore::best(&self.db, id, kind)? {
                art.insert(
                    kind,
                    ArtFile {
                        path: m.path,
                        thumb_path: m.thumb_path,
                    },
                );
            }
        }
        Ok(GameDetail {
            game,
            text: MetadataStore::text(&self.db, id)?,
            art,
            palette: MediaStore::palette_of(&self.db, id)?,
            sessions: self.entry_sessions(id, &members)?,
            session_count: std::iter::once(id)
                .chain(members.iter().map(|m| m.id))
                .map(|i| self.session_count(i).map(|c| c.0))
                .sum::<Result<i64, _>>()?,
            overrides: Games::overrides(&self.db, id)?,
            imported_name: Games::imported_name(&self.db, id)?.unwrap_or_default(),
            recomp: (game_source == SourceId::Recomp).then(|| RecompExtras {
                manual: platform::recomp_mark(&install_dir).and_then(|m| m.manual_for("en")).is_some(),
                launcher: recomp_launcher(&launch, &source_id).is_some(),
            }),
        })
    }

    /// As sessões recentes de todas as lojas da entrada, como `Sessions::window` faz para uma: as do último mês
    /// ou, se forem menos, as `RECENT_SESSIONS` mais recentes.
    fn entry_sessions(&self, id: i64, members: &[Game]) -> Result<Vec<SessionInfo>, CoreError> {
        let since = self.clock.now() - SESSION_WINDOW_SECS;
        let mut all = Vec::new();
        for i in std::iter::once(id).chain(members.iter().map(|m| m.id)) {
            all.extend(Sessions::window(&self.db, i, since, RECENT_SESSIONS)?);
        }
        all.sort_by_key(|s| std::cmp::Reverse((s.started_at, s.id)));
        let mut n = 0;
        all.retain(|s| {
            n += 1;
            s.started_at >= since || n <= RECENT_SESSIONS
        });
        Ok(all)
    }

    /// Partidas do jogo: `(efetiva, medida)`. A editada soma as sessões depois do Salvar.
    fn session_count(&self, id: i64) -> Result<(i64, i64), CoreError> {
        let measured = Sessions::count(&self.db, id)?;
        let edited = Games::overrides(&self.db, id)?
            .get("stats.sessions")
            .and_then(|v| serde_json::from_str::<edit::EditedSessions>(v).ok());
        Ok(match edited {
            Some(e) => (e.count + Sessions::count_since(&self.db, id, e.since)?, measured),
            None => (measured, measured),
        })
    }

    /// Sessões que começam em `from..=to`, de um jogo (todas as lojas da entrada) ou de todos.
    pub fn sessions_list(&self, from: i64, to: i64, game_id: Option<i64>) -> Result<Vec<SessionRow>, CoreError> {
        Ok(Sessions::list(&self.db, from, to, game_id)?)
    }

    /// Sessão posta à mão (não pode sobrepor outra do mesmo jogo nem acabar no futuro). Devolve o id.
    pub fn session_add(&self, game_id: i64, start: i64, end: i64, note: Option<&str>) -> Result<i64, CoreError> {
        self.game(game_id)?;
        let id = Sessions::add_manual(&self.db, game_id, start, end, note, self.clock.now())?
            .map_err(CoreError::Session)?;
        (self.sink)(CoreEvent::SessionChanged { game_id });
        Ok(id)
    }

    /// Muda início, fim e nota de uma sessão fechada.
    pub fn session_edit(&self, id: i64, start: i64, end: i64, note: Option<&str>) -> Result<(), CoreError> {
        let game_id = Sessions::edit(&self.db, id, start, end, note, self.clock.now())?.map_err(|e| session_error(e, id))?;
        (self.sink)(CoreEvent::SessionChanged { game_id });
        Ok(())
    }

    /// Apaga uma sessão fechada.
    pub fn session_delete(&self, id: i64) -> Result<(), CoreError> {
        let game_id = Sessions::delete(&self.db, id)?.map_err(|e| session_error(e, id))?;
        (self.sink)(CoreEvent::SessionChanged { game_id });
        Ok(())
    }

    /// Capturas do jogador e conquistas desbloqueadas em `from..=to`, para a linha do tempo da sessão.
    pub fn session_events(&self, game_id: i64, from: i64, to: i64) -> Result<SessionEvents, CoreError> {
        let within = |t: Option<i64>| t.is_some_and(|t| (from..=to).contains(&t));
        let mut captures = self.captures(game_id)?;
        captures.retain(|c| within(c.taken_at));
        let mut achievements = self.achievements(game_id)?.items;
        achievements.retain(|a| within(a.unlocked_at));
        Ok(SessionEvents { captures, achievements })
    }

    /// Grava a edição numa transação só. Um campo inválido devolve `CoreError::Invalid` e
    /// nada é gravado. Patch vazio não toca nem em `modified_at`.
    pub fn save_game_edit(&self, id: i64, patch: edit::GameEditPatch) -> Result<(), CoreError> {
        use library::{Actions, Companions, Links, Scripts, Terms};
        self.game(id)?;
        if patch == edit::GameEditPatch::default() {
            return Ok(());
        }
        patch.validate()?;
        let now = self.clock.now();
        let ov = edit_overrides(&patch, now)?;
        for (field, key, v) in &ov {
            if let Some(v) = v {
                check_override(key, v.as_deref()).map_err(|e| edit::invalid(field, e.to_string()))?;
            }
        }
        self.db.with(|c| {
            let tx = c.unchecked_transaction()?;
            for (_, key, v) in &ov {
                if let Some(v) = v {
                    Games::set_override_in(&tx, id, key, v.as_deref())?;
                }
            }
            for (field, names) in patch.terms.iter().flatten() {
                Terms::set(&tx, id, *field, names.as_deref().unwrap_or_default())?;
                let marker = format!("terms.{}", field.as_str());
                Games::set_override_in(&tx, id, &marker, names.as_ref().map(|_| "1"))?;
            }
            if let Some(tags) = &patch.tags {
                tx.execute("DELETE FROM game_tags WHERE game_id = ?1", [id])?;
                for t in tags.iter().map(|t| t.trim()).filter(|t| !t.is_empty()) {
                    tx.execute("INSERT OR IGNORE INTO tags (name) VALUES (?1)", [t])?;
                    tx.execute(
                        "INSERT OR IGNORE INTO game_tags (game_id, tag_id) SELECT ?1, id FROM tags WHERE name = ?2",
                        rusqlite::params![id, t],
                    )?;
                }
                tx.execute(
                    "DELETE FROM tags WHERE NOT EXISTS (SELECT 1 FROM game_tags WHERE tag_id = tags.id)",
                    [],
                )?;
            }
            if let Some(cols) = &patch.collections {
                tx.execute("DELETE FROM collection_games WHERE game_id = ?1", [id])?;
                for col in cols {
                    tx.execute(
                        "INSERT OR IGNORE INTO collection_games (collection_id, game_id)
                         SELECT id, ?2 FROM collections WHERE id = ?1",
                        rusqlite::params![col, id],
                    )?;
                }
            }
            if let Some(h) = patch.hidden {
                tx.execute("UPDATE games SET hidden = ?2 WHERE id = ?1", rusqlite::params![id, h])?;
            }
            if let Some(f) = patch.favorite {
                tx.execute("UPDATE games SET favorite = ?2 WHERE id = ?1", rusqlite::params![id, f])?;
            }
            if let Some(l) = &patch.links {
                Links::replace(&tx, id, l)?;
            }
            if let Some(a) = &patch.actions {
                Actions::replace(&tx, id, a)?;
            }
            if let Some(cmp) = &patch.companions {
                Companions::replace(&tx, id, cmp)?;
            }
            for (stage, script) in patch.scripts.iter().flatten() {
                Scripts::set(&tx, id, *stage, &script.body, script.run_global)?;
            }
            tx.execute("UPDATE games SET modified_at = ?2 WHERE id = ?1", rusqlite::params![id, now])?;
            tx.commit()
        })?;
        self.sync_prisma_games();
        Ok(())
    }

    pub fn list_terms(&self, field: library::TermField) -> Result<Vec<String>, CoreError> {
        Ok(self.db.with(|c| library::Terms::suggest(c, field))?)
    }

    /// Grava a arte do usuário (provedor `user`, que sempre vence), com miniatura e paleta.
    fn store_user_art(&self, id: i64, kind: ArtKind, bytes: &[u8], ext: &str) -> Result<(), CoreError> {
        self.game(id)?;
        if image::guess_format(bytes).is_err() {
            return Err(CoreError::InvalidArgument("not an image".into()));
        }
        let stored = self.media.store(id, kind, bytes, ext).map_err(CoreError::Io)?;
        MediaStore::save(&self.db, id, kind, media::USER_PROVIDER, &stored)?;
        (self.sink)(CoreEvent::MetadataUpdated { game_id: id });
        Ok(())
    }

    /// Arte do usuário a partir de um arquivo do disco.
    pub fn set_art_file(&self, id: i64, kind: ArtKind, path: &Path) -> Result<(), CoreError> {
        let bytes = std::fs::read(path).map_err(CoreError::Io)?;
        let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("jpg").to_ascii_lowercase();
        self.store_user_art(id, kind, &bytes, &ext)
    }

    /// Arte do usuário baixada de um link (colado ou escolhido na busca).
    pub async fn set_art_url(&self, id: i64, kind: ArtKind, url: &str) -> Result<(), CoreError> {
        let url = url.trim();
        if !(url.starts_with("http://") || url.starts_with("https://")) {
            return Err(CoreError::InvalidArgument("url must be http(s)".into()));
        }
        let bytes = self
            .http
            .get_bytes(url)
            .await
            .map_err(|e| CoreError::from_queue(QueueError::Provider(e), id))?;
        self.store_user_art(id, kind, &bytes, url_ext(url))
    }

    /// Tira a arte do usuário daquele tipo; sem ela, esconde a da loja (`art.hidden.<kind>`).
    pub fn remove_art(&self, id: i64, kind: ArtKind) -> Result<(), CoreError> {
        self.game(id)?;
        if !MediaStore::remove(&self.db, id, kind, media::USER_PROVIDER)? {
            Games::set_override(&self.db, id, &media::hidden_key(kind), Some("1"))?;
        }
        (self.sink)(CoreEvent::MetadataUpdated { game_id: id });
        Ok(())
    }

    /// Artes de um tipo no SteamGridDB para o jogo, com a chave salva.
    pub async fn search_art(&self, id: i64, kind: ArtKind) -> Result<Vec<ArtCandidate>, CoreError> {
        let game = self.game(id)?;
        SteamGridDb::new(self.http.clone(), self.credentials.clone(), STEAMGRIDDB_BASE_URL)
            .search_art(&game, kind)
            .await
            .map_err(|e| CoreError::from_queue(QueueError::Provider(e), id))
    }

    /// Largura e altura de uma imagem do disco, para a tela mostrar antes de salvar.
    pub fn art_info(&self, path: &Path) -> Result<(u32, u32), CoreError> {
        image::image_dimensions(path).map_err(|e| CoreError::Io(io::Error::other(e.to_string())))
    }

    /// Abre a pasta de mídia do jogo no Explorer.
    pub fn open_media_folder(&self, id: i64) -> Result<(), CoreError> {
        self.game(id)?;
        let dir = self.media.dir(id);
        std::fs::create_dir_all(&dir).map_err(CoreError::Io)?;
        self.shell.open_uri(&dir.to_string_lossy()).map_err(CoreError::Io)
    }

    /// Abre o manual do jogo (link ou arquivo) no programa padrão do Windows.
    /// O manual editado; sem edição, o do `recomp.json` no idioma do launcher.
    pub fn open_manual(&self, id: i64) -> Result<(), CoreError> {
        let game = self.game(id)?;
        let manual = match Games::overrides(&self.db, id)?.remove("manual") {
            Some(m) => Some(m),
            None if platform::may_have_mark(game.source) => {
                let lang = Settings::get(&self.db, "lang")?.unwrap_or_default();
                platform::recomp_mark(&game.install_dir).and_then(|m| m.manual_for(&lang))
            }
            None => None,
        };
        let manual = manual.ok_or(CoreError::NotFound { id })?;
        self.shell.open_uri(&manual).map_err(CoreError::Io)
    }

    /// Abre o launcher do recomp sem `--play`: lá estão o Update, as opções e o manual com imagens.
    pub fn open_recomp_launcher(&self, id: i64) -> Result<(), CoreError> {
        let game = self.game(id)?;
        let exe = (game.source == SourceId::Recomp)
            .then(|| recomp_launcher(&game.launch, &game.source_id))
            .flatten()
            .ok_or(CoreError::NotFound { id })?;
        self.shell
            .spawn(exe, &[], exe.parent())
            .map_err(CoreError::Io)
    }

    /// O que as fontes escolhidas trariam, campo a campo, sem gravar nada. `picks` leva o
    /// candidato escolhido (`provider_id`) das fontes que voltaram em `needs_candidate`.
    /// Falha em uma fonte não descarta o resultado das demais; só falha se nenhuma responder.
    pub async fn fetch_metadata_preview(
        &self,
        id: i64,
        sources: &[edit::MetadataSource],
        picks: &HashMap<edit::MetadataSource, String>,
    ) -> Result<edit::MetadataPreview, CoreError> {
        let e = self.game_edit(id)?;
        let mut out = edit::MetadataPreview::default();
        let mut succeeded = false;
        let mut first_err = None;
        for &source in sources {
            let pick = picks.get(&source).map(String::as_str);
            match self.queue.preview(id, source.provider(), pick).await {
                Ok(Some(fetched)) => {
                    out.rows.extend(edit::preview_rows(&e, source, fetched));
                    succeeded = true;
                }
                Ok(None) => {
                    out.needs_candidate.push(source);
                    succeeded = true;
                }
                Err(err) => {
                    if !matches!(err, QueueError::Provider(ProviderError::NoCredentials)) {
                        tracing::warn!("metadata preview: {} failed for game {id}: {err}", source.provider());
                    }
                    first_err.get_or_insert(err);
                }
            }
        }
        if !succeeded {
            if let Some(err) = first_err {
                return Err(CoreError::from_queue(err, id));
            }
        }
        Ok(out)
    }

    /// Tudo o que a tela "Editar jogo" mostra: o valor da fonte e o editado de cada campo.
    pub fn game_edit(&self, id: i64) -> Result<edit::GameEdit, CoreError> {
        use edit::FieldValue as F;
        use library::{Actions, Companions, Links, Scripts, TermField, Terms};
        let game = self.game(id)?;
        let base = Games::get_base(&self.db, id)?.ok_or(CoreError::NotFound { id })?;
        let ov = Games::overrides(&self.db, id)?;
        let text = MetadataStore::source_text(&self.db, id)?;
        let s = |k: &str| ov.get(k).cloned();
        let n = |k: &str| ov.get(k).and_then(|v| v.parse::<i64>().ok());
        let src = |f: Field| text.get(&f).cloned();
        let list = |f: Field| {
            text.get(&f).map(|v| {
                v.split([',', ';']).map(str::trim).filter(|x| !x.is_empty()).map(String::from).collect::<Vec<_>>()
            })
        };

        let mut terms = HashMap::new();
        for field in TermField::ALL {
            let edited = ov
                .contains_key(&format!("terms.{}", field.as_str()))
                .then(|| self.db.with(|c| Terms::get(c, id, field)))
                .transpose()?;
            let source = match field {
                TermField::Genres => list(Field::Genres),
                TermField::Developers => list(Field::Developer),
                TermField::Publishers => list(Field::Publisher),
                TermField::Platform => {
                    let mark = platform::may_have_mark(game.source)
                        .then(|| platform::recomp_mark(&game.install_dir))
                        .flatten();
                    let p = platform::resolve(&game, None, mark.as_ref(), src(Field::Platforms).as_deref());
                    (!p.is_empty()).then(|| vec![p.join(", ")])
                }
                TermField::Origin => Some(vec![game.source.display_name().to_string()]),
                TermField::Series => src(Field::Series).map(|v| vec![v]),
                TermField::AgeRating => src(Field::AgeRating).map(|v| vec![v]),
                TermField::Features => list(Field::Features),
                _ => None,
            };
            terms.insert(field, F::new(source, edited));
        }

        let mut art = HashMap::new();
        for kind in ArtKind::ALL {
            if let Some(m) = MediaStore::best(&self.db, id, kind)? {
                art.insert(kind, ArtFile { path: m.path, thumb_path: m.thumb_path });
            }
        }
        let user = MediaStore::user_kinds(&self.db, id)?;
        let hidden = ArtKind::ALL
            .into_iter()
            .filter(|k| ov.contains_key(&format!("art.hidden.{}", k.as_str())))
            .collect();
        let (sessions, measured_sessions) = self.session_count(id)?;
        let (links, actions, companions, scripts) = self.db.with(|c| {
            Ok((
                Links::list(c, id)?,
                Actions::list(c, id)?,
                Companions::list(c, id)?,
                [Scripts::get(c, id, Stage::Pre)?, Scripts::get(c, id, Stage::PostStart)?, Scripts::get(c, id, Stage::PostExit)?],
            ))
        })?;
        let [pre, post_start, post_exit] = scripts;
        let edited_launch = ov
            .get("launch")
            .and_then(|v| serde_json::from_str::<sources::LaunchSpec>(v).ok());

        Ok(edit::GameEdit {
            general: edit::General {
                // O "original" é o título da fonte de metadados; sem ele, o nome importado.
                name: F::new(src(Field::Name).or_else(|| Some(base.name.clone())), s("name")),
                sort_name: F::new(None, s("sort_name")),
                release_date: F::new(src(Field::ReleaseDate), s("release_date")),
                description: F::new(src(Field::Description), s("description")),
                terms,
                user_score: F::new(None, n("user_score")),
                critic_score: F::new(src(Field::CriticScore).and_then(|v| v.parse().ok()), n("critic_score")),
                critic_source: src(Field::CriticSource),
                community_score: F::new(
                    src(Field::CommunityScore).and_then(|v| v.parse().ok()),
                    n("community_score"),
                ),
                tags: game.tags.clone(),
                collections: game.collections.clone(),
            },
            advanced: edit::Advanced {
                last_played: F::new(base.last_played, ov.contains_key("stats.last_played").then_some(game.last_played).flatten()),
                playtime_secs: F::new(Some(base.playtime_secs), ov.contains_key("stats.playtime").then_some(game.playtime_secs)),
                session_count: F::new(Some(measured_sessions), ov.contains_key("stats.sessions").then_some(sessions)),
                version: F::new(
                    (game.source == SourceId::Recomp).then(|| self.recomps.version(&game.source_id)).flatten(),
                    s("version"),
                ),
                manual: F::new(None, s("manual")),
                notes: F::new(None, s("notes")),
                added_at: F::new(Some(base.added_at), n("added_at")),
                modified_at: Games::modified_at(&self.db, id)?,
                hidden: game.hidden,
                favorite: game.favorite,
                hdr: ov.get("hdr").is_some_and(|v| v == "1"),
                id,
                source: game.source,
                source_id: game.source_id.clone(),
                pref_text: s("pref.text"),
                pref_art: s("pref.art"),
            },
            media: edit::Media { art, user, hidden },
            links,
            install: edit::Install {
                install_dir: F::new(Some(base.install_dir.to_string_lossy().into_owned()), s("install_dir")),
                installed: F::new(Some(base.installed), ov.get("installed").map(|v| v == "1")),
                install_size: ov.get("install_size").and_then(|v| v.parse().ok()),
            },
            actions: edit::Actions {
                include_integration: ov.get("actions.include_integration").is_none_or(|v| v == "1"),
                integration: F::new(Some(base.launch.clone()), edited_launch),
                list: actions,
                companions,
            },
            scripts: edit::Scripts { pre, post_start, post_exit },
        })
    }

    /// Calcula a paleta da mídia antiga (capa e fundo sem paleta), em lotes de 50, e devolve
    /// quantas linhas tratou. Arquivo ausente ou sem cor vira `'[]'`. Síncrono: chamar em
    /// `spawn_blocking`.
    pub fn backfill_palettes(&self) -> usize {
        const BATCH: usize = 50;
        let mut done = 0;
        loop {
            let pending = match MediaStore::pending_palettes(&self.db, BATCH) {
                Ok(p) => p,
                Err(e) => {
                    tracing::warn!("palette backfill: listing failed: {e}");
                    return done;
                }
            };
            if pending.is_empty() {
                return done;
            }
            let updates: Vec<(i64, ArtKind, String, Option<media::Palette>)> = pending
                .into_iter()
                .filter_map(|(game_id, kind, provider, path)| {
                    let kind = ArtKind::parse(&kind)?;
                    let palette = std::fs::read(&path)
                        .ok()
                        .and_then(|bytes| media::extract(&bytes));
                    Some((game_id, kind, provider, palette))
                })
                .collect();
            let refs: Vec<(i64, ArtKind, &str, Option<&media::Palette>)> = updates
                .iter()
                .map(|(id, kind, prov, pal)| (*id, *kind, prov.as_str(), pal.as_ref()))
                .collect();
            let stored = match MediaStore::set_palettes(&self.db, &refs) {
                Ok(n) => n,
                Err(e) => {
                    tracing::warn!("palette backfill: batch failed: {e}");
                    return done;
                }
            };
            if stored == 0 {
                return done;
            }
            done += stored;
        }
    }

    /// Importa todas as fontes (síncrono; bloqueia em disco e registro). A falha de uma
    /// fonte vira evento `importFailed` e não impede as outras.
    pub fn import_library(&self) {
        let _lock = self.library_lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut sources = self.sources.clone();
        match Games::by_source(&self.db, SourceId::Manual) {
            Ok(existing) => sources.push(Arc::new(sources::manual::ManualSource::new(existing))),
            Err(e) => tracing::warn!("listing manual games failed: {e}"),
        }
        let startup = !self.roms_startup_done.swap(true, std::sync::atomic::Ordering::SeqCst);
        let mut marks = vec![];
        match self.rom_source(None, startup) {
            Ok(s) => {
                marks = s.scan.iter().filter_map(|f| f.id).collect();
                sources.push(Arc::new(s));
            }
            Err(e) => tracing::warn!("rom folders failed: {e}"),
        }
        let results = import_all(&self.db, self.clock.as_ref(), &sources, &self.sink);
        // A pasta só conta como varrida se a fonte de ROMs importou.
        if results.iter().any(|(id, r)| *id == SourceId::Emulator && r.is_ok()) {
            if let Err(e) = self.mark_roms_scanned(&marks) {
                tracing::warn!("marking rom folders failed: {e}");
            }
        }
        self.sync_steam_stats();
        self.sync_prisma_games();
    }

    /// Varre agora as pastas de ROMs pedidas, ou (sem `ids`) só as que estão na hora.
    pub fn scan_roms(&self, ids: Option<Vec<i64>>) -> Result<(), CoreError> {
        let _lock = self.library_lock.lock().unwrap_or_else(|e| e.into_inner());
        let source = self.rom_source(ids, false)?;
        let marks = source.scan.iter().filter_map(|f| f.id).collect::<Vec<_>>();
        let source: Arc<dyn sources::Source> = Arc::new(source);
        let ok = import_all(&self.db, self.clock.as_ref(), &[source], &self.sink).iter().all(|(_, r)| r.is_ok());
        if ok {
            self.mark_roms_scanned(&marks)?;
        }
        self.exe_index.invalidate();
        Ok(())
    }

    /// A fonte de ROMs: varre as pastas pedidas (ou as que estão na hora) e repete os jogos já
    /// conhecidos das outras pastas. Marca a hora da varredura.
    fn rom_source(&self, ids: Option<Vec<i64>>, startup: bool) -> Result<emulators::roms::EmulatorSource, CoreError> {
        use emulators::{roms, RomFolders};
        let now = self.clock.now();
        let all = RomFolders::list(&self.db)?;
        let scan: Vec<_> = match ids {
            Some(ids) => all.iter().filter(|f| f.id.is_some_and(|i| ids.contains(&i))).cloned().collect(),
            None => RomFolders::due(&self.db, now, startup)?,
        };
        let emus = emulators::Emulators::list(&self.db)?;
        let mut platforms: Vec<String> = scan.iter().flat_map(|f| roms::platforms_of(f).into_iter().map(|(_, p)| p)).collect();
        platforms.sort();
        platforms.dedup();
        let accepted = roms::accepted(&emus, &platforms);
        // Jogos de pastas fora desta varredura (e de pastas ainda cadastradas) continuam como estão.
        let scanning: Vec<&str> = scan.iter().map(|f| f.path.as_str()).collect();
        let kept = Games::by_source(&self.db, SourceId::Emulator)?
            .into_iter()
            .filter(|g| g.installed)
            .filter_map(|g| {
                let sources::LaunchSpec::Emulator { rom, .. } = &g.launch else { return None };
                let inside = |p: &&str| roms::in_folder(rom, p);
                (!scanning.iter().any(inside) && all.iter().any(|f| roms::in_folder(rom, &f.path))).then(|| sources::ImportedGame {
                    source: SourceId::Emulator,
                    source_id: g.source_id.clone(),
                    name: g.name.clone(),
                    install_dir: g.install_dir.clone(),
                    launch: g.launch.clone(),
                })
            })
            .collect();
        Ok(roms::EmulatorSource { scan, accepted, kept })
    }

    fn mark_roms_scanned(&self, ids: &[i64]) -> Result<(), CoreError> {
        let now = self.clock.now();
        for &id in ids {
            emulators::RomFolders::mark_scanned(&self.db, id, now)?;
        }
        Ok(())
    }

    /// Consulta os provedores para os jogos pendentes. Devolve quantos receberam metadados.
    pub async fn process_metadata(&self) -> usize {
        self.queue.process_pending().await
    }

    /// A página do jogo abriu: busca já os metadados dele se a fila automática o deixou de fora.
    pub async fn fetch_game_metadata(&self, id: i64) -> Result<bool, CoreError> {
        Ok(self.queue.process_one(id).await?)
    }

    /// Quantos jogos "todos" e "só instalados" cobrem (Configurações › Metadados).
    pub fn metadata_scope_counts(&self) -> Result<metadata::ScopeCounts, CoreError> {
        Ok(metadata::scope_counts(&self.db)?)
    }

    /// O que a fila de metadados fez, está fazendo e vai fazer.
    pub fn metadata_queue(&self) -> Result<metadata::QueueSnapshot, CoreError> {
        Ok(self.queue.snapshot()?)
    }

    /// Apaga os textos e as artes baixadas dos provedores e volta todos os jogos para a fila.
    /// Fica o que é do usuário: jogos, tempo, sessões, notas, edições (`game_overrides`,
    /// termos), arte trocada à mão, a escolha de candidato feita à mão (a fila a reaplica) e as
    /// preferências de fonte. Devolve quantos jogos voltaram; quem chama roda a fila depois.
    pub fn clear_metadata(&self) -> Result<usize, CoreError> {
        // Antes de apagar: o jogo que a fila busca agora não se marca `Done` sem o texto apagado.
        self.queue.invalidate();
        MediaStore::clear_downloaded(&self.db, self.queue.media_root())?;
        MetadataStore::clear_text(&self.db)?;
        let n = Games::reset_metadata_state(&self.db)?;
        (self.sink)(CoreEvent::LibraryChanged);
        Ok(n)
    }

    /// Põe na fila os jogos que a biblioteca mostra e estão sem metadados (inclusive os que já
    /// esperavam na fila). Devolve quantos são; a fila busca esses primeiro.
    pub fn requeue_missing_metadata(&self) -> Result<usize, CoreError> {
        let shown = stores::shown_rows(&self.db, &Games::list(&self.db)?);
        let n = Games::requeue_missing(&self.db, &shown)?;
        if n > 0 {
            (self.sink)(CoreEvent::LibraryChanged);
        }
        Ok(n)
    }

    /// Volta os jogos `ids` para a fila de metadados (menu de vários jogos); id que não existe é pulado.
    pub fn requeue_games_metadata(&self, ids: &[i64]) -> Result<usize, CoreError> {
        let n = Games::requeue_metadata(&self.db, ids)?;
        if n > 0 {
            (self.sink)(CoreEvent::LibraryChanged);
        }
        Ok(n)
    }

    /// Completa a arte que falta, perguntando a cada provedor uma vez por jogo e por tipo.
    /// A fila comum não volta em jogo já `Done`, então é por aqui que capa, fundo, logo e
    /// ícone que faltaram aparecem depois — inclusive quando uma chave nova é configurada.
    pub async fn backfill_art(&self) -> usize {
        self.queue.backfill_art().await
    }

    pub fn set_favorite(&self, id: i64, on: bool) -> Result<(), CoreError> {
        self.game(id)?;
        Ok(Games::set_flag(&self.db, id, Flag::Favorite, on)?)
    }

    pub fn set_hidden(&self, id: i64, on: bool) -> Result<(), CoreError> {
        self.game(id)?;
        Games::set_flag(&self.db, id, Flag::Hidden, on)?;
        self.sync_prisma_games();
        Ok(())
    }

    // --- Menu de botão direito ---

    /// As linhas da entrada de `id` (ela e as outras lojas), com as edições, a principal primeiro.
    fn entry_rows(&self, id: i64) -> Result<Vec<Game>, CoreError> {
        saves::entry_rows(&self.db, id)
    }

    /// Onde fica a pasta `kind` do jogo, se ela existe. Instalação e saves (`saves` dentro dela, como nos
    /// recomps) vêm da primeira loja instalada; capturas, da pasta da Steam do jogo ou da captura mais recente.
    fn folder_path(&self, rows: &[Game], kind: GameFolder) -> Option<PathBuf> {
        let install = rows
            .iter()
            .find(|g| g.installed && !g.install_dir.as_os_str().is_empty() && g.install_dir.is_dir())
            .map(|g| g.install_dir.clone());
        match kind {
            GameFolder::Install => install,
            GameFolder::Saves => install.map(|d| d.join("saves")).filter(|d| d.is_dir()),
            GameFolder::Captures => {
                let mut files = self.player_captures(rows.first()?).ok()?;
                files.sort_by_key(|(_, f)| std::cmp::Reverse(f.modified));
                match files.first() {
                    Some((_, f)) => f.path.parent().map(Path::to_path_buf),
                    None => rows.iter().filter(|g| g.source == SourceId::Steam).find_map(|g| {
                        let root = steam_root(self.registry.as_ref())?;
                        let dir = scan::steam_dir(&root, active_account(&root)?, &g.source_id);
                        dir.is_dir().then_some(dir)
                    }),
                }
            }
        }
    }

    /// O que o menu do jogo pergunta ao abrir: as pastas que existem e as lojas que desinstalam.
    pub fn game_menu_info(&self, id: i64) -> Result<GameMenuInfo, CoreError> {
        let rows = self.entry_rows(id)?;
        let folders = [GameFolder::Install, GameFolder::Captures, GameFolder::Saves]
            .into_iter()
            .filter(|k| self.folder_path(&rows, *k).is_some())
            .collect();
        let uninstall = rows
            .iter()
            .filter(|g| game_menu::uninstall_of(g).is_some())
            .map(|g| g.id)
            .collect();
        Ok(GameMenuInfo { folders, uninstall })
    }

    /// Abre a pasta `kind` do jogo no Explorer.
    pub fn open_game_folder(&self, id: i64, kind: GameFolder) -> Result<(), CoreError> {
        let rows = self.entry_rows(id)?;
        let dir = self.folder_path(&rows, kind).ok_or(CoreError::NotFound { id })?;
        self.shell.open_uri(&dir.to_string_lossy()).map_err(CoreError::Io)
    }

    /// Abre no Explorer a pasta do caminho `index` da lista `kind` do PCGamingWiki (a guardada em `game_pcgw`).
    /// O caminho nunca vem da interface; só abre pasta que existe.
    pub fn open_pcgw_path(&self, id: i64, kind: PcgwPathKind, index: usize) -> Result<(), CoreError> {
        let data = library::Pcgw::get(&self.db, id)?.and_then(|r| r.data).ok_or(CoreError::NotFound { id })?;
        let list = match kind {
            PcgwPathKind::Config => data.config,
            PcgwPathKind::Saves => data.saves,
        };
        let entry = list.get(index).ok_or(CoreError::NotFound { id })?;
        let game = self.folder_path(&self.entry_rows(id)?, GameFolder::Install);
        let steam = steam_root(self.registry.as_ref());
        let active = steam.as_deref().and_then(active_account);
        let mut accounts: Vec<u32> = steam.as_deref().map(|r| sources::steam::steam_accounts(r).iter().map(|a| a.id).collect()).unwrap_or_default();
        // A conta ativa primeiro: com duas contas no PC, `<user-id>` abre a pasta de quem está jogando.
        accounts.sort_by_key(|a| Some(*a) != active);
        let env = |name: &str| std::env::var(name).ok();
        let vars = game_menu::PathVars { env: &env, game: game.as_deref(), steam: steam.as_deref(), accounts: &accounts };
        let dir = game_menu::pcgw_folder(&entry.path, &vars).ok_or(CoreError::NotFound { id })?;
        self.shell.open_uri(&dir.to_string_lossy()).map_err(CoreError::Io)
    }

    /// Desinstala a linha `id` pela loja (Steam, GOG Galaxy) ou pelo desinstalador do recomp.
    pub fn uninstall_game(&self, id: i64) -> Result<(), CoreError> {
        let game = Games::get_base(&self.db, id)?.ok_or(CoreError::NotFound { id })?;
        match game_menu::uninstall_of(&game) {
            Some(game_menu::Uninstall::Uri(uri)) => self.shell.open_uri(&uri).map_err(CoreError::Io),
            Some(game_menu::Uninstall::Spawn(exe)) => {
                self.shell.spawn(&exe, &["--uninstall".into()], exe.parent()).map_err(CoreError::Io)
            }
            None => Err(CoreError::InvalidArgument("game cannot be uninstalled here".into())),
        }
    }

    /// Grava em `desktop` um atalho que abre o jogo pelo launcher (`prisma-launcher://play/<id>`), com o
    /// ícone de `icon`. Devolve o caminho do atalho.
    pub fn create_desktop_shortcut(&self, id: i64, desktop: &Path, icon: &Path) -> Result<PathBuf, CoreError> {
        let game = self.game(id)?;
        let name = game_menu::file_name(&game.name);
        let text = game_menu::shortcut_text(game.group_id.unwrap_or(id), icon);
        // Nunca por cima de outro arquivo (a Steam cria `Nome.url`); o nosso do mesmo jogo é refeito.
        let path = (1..)
            .map(|n| desktop.join(if n == 1 { format!("{name}.url") } else { format!("{name} ({n}).url") }))
            .find(|p| std::fs::read_to_string(p).map_or(!p.exists(), |old| old == text))
            .expect("nomes infinitos");
        std::fs::write(&path, text).map_err(CoreError::Io)?;
        Ok(path)
    }

    /// Tira o jogo (a entrada inteira) da biblioteca; a importação não o traz de volta. Jogo rodando não sai.
    pub fn remove_game(&self, id: i64) -> Result<(), CoreError> {
        self.drop_entry(id, false)
    }

    /// "Não é jogo · Ignorar": tira como `remove_game` e põe na lista de ignorados, que vale em toda importação.
    pub fn ignore_game(&self, id: i64) -> Result<(), CoreError> {
        self.drop_entry(id, true)
    }

    pub fn ignored_games(&self) -> Result<Vec<library::Ignored>, CoreError> {
        Ok(Entries::ignored(&self.db)?)
    }

    /// "Voltar a mostrar": a próxima importação traz o jogo de volta.
    pub fn unignore_game(&self, source: &str, source_id: &str) -> Result<(), CoreError> {
        Ok(Entries::unignore(&self.db, source, source_id)?)
    }

    fn drop_entry(&self, id: i64, ignore: bool) -> Result<(), CoreError> {
        let rows = self.entry_rows(id)?;
        let running = self.running_games();
        if rows.iter().any(|g| running.iter().any(|r| r.0 == g.id)) {
            return Err(CoreError::InvalidArgument("game is running".into()));
        }
        let gone = if ignore { Entries::ignore(&self.db, id)? } else { Entries::remove(&self.db, id)? };
        for gone in gone {
            // Só limpeza: arte que sobrar não aparece em lugar nenhum.
            let _ = std::fs::remove_dir_all(self.media.dir(gone));
        }
        self.sync_prisma_games();
        Ok(())
    }

    /// Junta a entrada de `other` à de `into` (o mesmo jogo em outra loja). Nada se perde.
    pub fn join_games(&self, into: i64, other: i64) -> Result<(), CoreError> {
        self.game(into)?;
        self.game(other)?;
        Entries::join(&self.db, into, other)?;
        self.sync_prisma_games();
        Ok(())
    }

    /// Tira a loja `id` da entrada; ela volta a ser um jogo sozinho, com tudo o que era dela.
    pub fn separate_game(&self, id: i64) -> Result<(), CoreError> {
        self.game(id)?;
        Entries::separate(&self.db, id)?;
        self.sync_prisma_games();
        Ok(())
    }

    pub fn set_store_off(&self, id: i64, off: bool) -> Result<(), CoreError> {
        self.game(id)?;
        Entries::set_off(&self.db, id, off)?;
        self.sync_prisma_games();
        Ok(())
    }

    /// A loja que o Jogar da entrada abre sem perguntar; `None` volta a perguntar.
    pub fn set_default_store(&self, entry: i64, store: Option<i64>) -> Result<(), CoreError> {
        self.game(entry)?;
        if Entries::set_default(&self.db, entry, store)? {
            Ok(())
        } else {
            Err(CoreError::InvalidArgument(format!("{store:?} is not a store of {entry}")))
        }
    }

    /// Edições aceitas: `name`, `launch` (um `LaunchSpec` em JSON), `pref.text`
    /// (`igdb`, `steam`, `gog`), `pref.art` (`steam_local`, `steamgriddb`, `igdb`) e
    /// `steam.sync` (`off`: tempo e última vez deixam de vir da Steam).
    /// `value = None` remove a edição.
    pub fn set_override(&self, id: i64, key: &str, value: Option<&str>) -> Result<(), CoreError> {
        let key = non_blank(key, "override key")?;
        check_override(key, value)?;
        self.game(id)?;
        Games::set_override(&self.db, id, key, value)?;
        if key == "steam.sync" {
            match value {
                Some(_) => Games::clear_steam_stats(&self.db, id)?,
                None => self.sync_steam_stats(),
            }
        }
        if matches!(
            key,
            "name" | "install_dir" | "installed" | "install_size" | "launch"
        ) {
            self.sync_prisma_games();
        }
        Ok(())
    }

    /// Tempo e última vez da Steam (`localconfig.vdf` da conta ativa) nos jogos da Steam.
    fn sync_steam_stats(&self) {
        if let Some(root) = steam_root(self.registry.as_ref())
            && let Some(account) = active_account(&root)
            && let Err(e) =
                Games::set_steam_stats(&self.db, &sources::steam::play_stats(&root, account))
        {
            tracing::warn!("tempo de jogo da Steam não gravado: {e}");
        }
    }

    /// Adiciona (ou reencontra) um jogo manual e devolve o id. Os outros jogos manuais
    /// continuam como estão: só a importação decide se o exe sumiu, então os que já
    /// estão marcados como não instalados não são reemitidos.
    pub fn add_manual_game(&self, exe: &Path, name: Option<String>) -> Result<i64, CoreError> {
        let is_exe = exe
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("exe"));
        if !is_exe || !exe.is_file() {
            return Err(CoreError::InvalidArgument(format!(
                "not an executable file: {}",
                exe.display()
            )));
        }
        let name = match name.map(|n| n.trim().to_string()) {
            Some(n) if n.is_empty() => {
                return Err(CoreError::InvalidArgument("name is empty".into()));
            }
            other => other,
        };
        let _lock = self.library_lock.lock().unwrap_or_else(|e| e.into_inner());
        let entry = manual_entry(exe, name);
        let source_id = entry.source_id.clone();
        let mut found: Vec<ImportedGame> = Games::by_source(&self.db, SourceId::Manual)?
            .into_iter()
            .filter(|g| g.installed && g.source_id != source_id)
            .map(|g| ImportedGame {
                source: g.source,
                source_id: g.source_id,
                name: g.name,
                install_dir: g.install_dir,
                launch: g.launch,
            })
            .collect();
        found.push(entry);
        Games::reconcile(&self.db, self.clock.as_ref(), SourceId::Manual, &found)?;
        self.sync_prisma_games();
        Games::by_source(&self.db, SourceId::Manual)?
            .into_iter()
            .find(|g| g.source_id == source_id)
            .map(|g| g.id)
            .ok_or_else(|| CoreError::Io(io::Error::other("manual game vanished after import")))
    }

    /// Executáveis candidatos dentro de uma pasta (até 3 níveis).
    pub fn scan_folder(&self, path: &Path) -> Result<Vec<PathBuf>, CoreError> {
        if !path.is_dir() {
            return Err(CoreError::InvalidArgument(format!(
                "not a folder: {}",
                path.display()
            )));
        }
        // O que a pessoa ignorou não é oferecido de novo.
        let ignored: HashSet<String> = Entries::ignored(&self.db)?.into_iter().filter_map(|i| i.path).collect();
        Ok(scan_folder(path).into_iter().filter(|p| !ignored.contains(&path_key(p))).collect())
    }

    // --- Abrir e acompanhar ---

    /// Abre o jogo e passa a acompanhar o processo.
    /// As ações do menu Jogar: a da loja (se incluída) e as do usuário marcadas como de jogar.
    /// A padrão é a de `actions.last`, se ainda existir; senão, a primeira.
    pub fn play_actions(&self, id: i64) -> Result<Vec<edit::PlayAction>, CoreError> {
        use edit::{ActionRef, PlayAction};
        self.game(id)?;
        let ov = Games::overrides(&self.db, id)?;
        let mut out = Vec::new();
        if ov.get("actions.include_integration").is_none_or(|v| v == "1") {
            out.push(PlayAction { action: ActionRef::Integration, name: String::new(), is_default: false });
        }
        for a in self.db.with(|c| library::Actions::list(c, id))? {
            if let (true, Some(aid)) = (a.is_play, a.id) {
                out.push(PlayAction { action: ActionRef::Id(aid), name: a.name, is_default: false });
            }
        }
        let last = ov.get("actions.last").and_then(|v| ActionRef::try_from(v.clone()).ok());
        let i = out.iter().position(|p| Some(p.action) == last).unwrap_or(0);
        if let Some(p) = out.get_mut(i) {
            p.is_default = true;
        }
        Ok(out)
    }

    /// Se abrir o jogo por esta ação (sem ela, a padrão) passa pelos discos dele: só então vale perguntar
    /// em qual começar. Uma ação de arquivo, link ou com outra ROM não usa os discos do jogo.
    pub fn launch_uses_discs(&self, id: i64, action: Option<edit::ActionRef>) -> Result<bool, CoreError> {
        let game = self.game(id)?;
        let spec = match self.chosen_action(id, action)?.1 {
            None => game.launch,
            Some(a) => action_launch(&game, &a).0,
        };
        Ok(matches!(spec, sources::LaunchSpec::Emulator { discs, .. } if discs.len() > 1))
    }

    /// A ação pedida, ou a padrão de `play_actions`, e a ação gravada dela (`None` na da integração).
    fn chosen_action(&self, id: i64, action: Option<edit::ActionRef>) -> Result<(edit::ActionRef, Option<library::Action>), CoreError> {
        use edit::ActionRef;
        let action = match action {
            Some(a) => a,
            None => self
                .play_actions(id)?
                .into_iter()
                .find(|p| p.is_default)
                .map(|p| p.action)
                .ok_or_else(|| CoreError::InvalidArgument("no play action".into()))?,
        };
        let chosen = match action {
            ActionRef::Integration => None,
            ActionRef::Id(aid) => Some(
                self.db
                    .with(|c| library::Actions::list(c, id))?
                    .into_iter()
                    .find(|a| a.id == Some(aid))
                    .ok_or_else(|| CoreError::InvalidArgument(format!("unknown action {aid}")))?,
            ),
        };
        Ok((action, chosen))
    }

    /// Fachada para backup de saves na nuvem via Prisma.
    pub fn saves(&self) -> &saves::Saves {
        &self.saves
    }

    /// Abre o jogo pela ação pedida (sem ela, a padrão de `play_actions`), sincroniza saves antes
    /// quando aplicável e passa a acompanhar o processo e agendar o backup ao fechar.
    pub fn launch_game_with_saves(
        &self,
        id: i64,
        action: Option<edit::ActionRef>,
        disc: Option<usize>,
        keep: Option<saves::SaveKeep>,
    ) -> Result<saves::LaunchOutcome, CoreError> {
        let game = self.game(id)?;
        let (action, chosen) = self.chosen_action(id, action)?;
        let (base_spec, track) = match &chosen {
            None => (game.launch.clone(), launch::Track::Folder(game.install_dir.clone())),
            Some(a) => action_launch(&game, a),
        };
        let (spec, track) = match &base_spec {
            sources::LaunchSpec::Emulator { rom, profile, platform, discs } => {
                let extra = chosen.as_ref().map(|a| a.args.clone()).unwrap_or_default();
                let (spec, emu_track) = self.emulator_command(rom, discs, disc.unwrap_or(0), *profile, platform, &extra)?;
                (spec.clone(), emulator_track(chosen.as_ref(), &spec, emu_track))
            }
            other => (other.clone(), track),
        };
        let (prep, close_backup) = self.saves.prepare_launch(&game, &base_spec, keep.as_ref())?;
        let notices = match prep {
            Ok(n) => n,
            Err(conflict) => return Ok(saves::LaunchOutcome::Conflict(conflict)),
        };
        if notices.sync_ran {
            (self.sink)(CoreEvent::SavesChanged);
        }
        let exe = match &spec {
            sources::LaunchSpec::Exe { path, .. } => Some(path.as_path()),
            _ => None,
        };
        let track = track.or_exe_name(exe);
        // Spec §9: antes de iniciar (o global, depois o do jogo), companheiros, ação, depois de iniciar.
        let env = script_env(&game, Stage::Pre);
        for body in self.stage_bodies(id, Stage::Pre)? {
            let run = self.scripts.run(&body, &env, launch::scripts::PRE_TIMEOUT);
            if !run.ok() {
                tracing::warn!(game = id, code = ?run.code, timed_out = run.timed_out, "script antes de iniciar falhou");
                return Err(CoreError::Script(run));
            }
        }
        self.start_companions(&game, track.usable())?;
        self.steam_overlay_off(&game);
        // HDR do Prisma: o Prisma abre o jogo para entrar antes dele criar a imagem.
        let by_prisma = match &spec {
            sources::LaunchSpec::Exe { path, args, workdir } => {
                self.prisma.as_deref().is_some_and(|b| b.launch_hdr(path, args, workdir.as_deref()))
            }
            _ => false,
        };
        // Só para a página do jogo saber se o HDR do Prisma está em uso; falhar aqui não impede o jogo.
        let _ = Games::set_override(&self.db, id, "hdr.prisma", by_prisma.then_some("1"));
        if by_prisma {
            tracing::info!(game = id, "jogo aberto pelo Prisma com o HDR do Prisma");
        } else if let Err(e) = launch::start(self.shell.as_ref(), &spec) {
            tracing::warn!(game = id, error = %e, "falha ao abrir o jogo");
            self.close_companions(Some(id));
            return Err(CoreError::Launch(e));
        }
        self.run_in_background(&game, Stage::PostStart);
        Games::set_override(&self.db, id, "actions.last", Some(&String::from(action)))?;
        // Rastreio Nenhum ou pasta ampla demais: o jogo abre sem contar o tempo (o Tracker avisa no log).
        let backup = (!close_backup.is_empty()).then_some(close_backup);
        self.tracker
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .watch_with_backup(&game, track, backup);
        Ok(saves::LaunchOutcome::Launched(notices))
    }

    /// Abre o jogo pela ação pedida (sem ela, a padrão de `play_actions`) e passa a
    /// acompanhar o processo do jeito que a ação manda. Grava a ação em `actions.last`.
    /// `disc`: num jogo de vários discos, o índice do disco em que começar (sem ele, o disco 1).
    pub fn launch_game(&self, id: i64, action: Option<edit::ActionRef>, disc: Option<usize>) -> Result<(), CoreError> {
        match self.launch_game_with_saves(id, action, disc, None)? {
            saves::LaunchOutcome::Launched(_) => Ok(()),
            saves::LaunchOutcome::Conflict(c) => Err(CoreError::SaveConflict(c)),
        }
    }

    /// Overlay do launcher (Plano 11): com a Steam fechada, desliga o da Steam neste jogo e anota.
    fn steam_overlay_off(&self, game: &Game) {
        // Com a opção "em todos os jogos" o overlay geral da Steam já está desligado.
        if game.source != SourceId::Steam
            || !overlay::is_on(&self.db, game.id)
            || overlay::everywhere(&self.db)
            || self.steam_running()
        {
            return;
        }
        if let Err(e) = self.steam_overlay_write(game) {
            tracing::warn!(game = game.id, erro = %e, "overlay da Steam: não desligou");
        }
    }

    fn steam_overlay_write(&self, game: &Game) -> Result<(), CoreError> {
        let missing = || CoreError::InvalidArgument("steam_not_found".into());
        let root = steam_root(self.registry.as_ref()).ok_or_else(missing)?;
        let account = active_account(&root).ok_or_else(missing)?;
        let file = root.join("userdata").join(account.to_string()).join("config").join("localconfig.vdf");
        let _one_at_a_time = self.steam_journal_lock.lock().unwrap_or_else(|e| e.into_inner());
        overlay::steam_overlay::disable(&file, &game.source_id, &self.steam_journal).map_err(CoreError::Io)?;
        Ok(())
    }

    /// Botão da página do jogo (Plano 11): fecha a Steam, desliga o overlay dela neste jogo e abre
    /// a Steam de novo. Derruba downloads em curso (a pessoa é avisada antes). Recusa com o jogo
    /// aberto: fechar a Steam fecharia o jogo junto. Demora até a Steam fechar: fora da janela.
    pub fn steam_restart_overlay_off(&self, game_id: i64) -> Result<(), CoreError> {
        let game = self.game(game_id)?;
        if game.source != SourceId::Steam {
            return Err(CoreError::InvalidArgument("not_steam".into()));
        }
        if self.running_games().iter().any(|g| g.0 == game_id) {
            return Err(CoreError::InvalidArgument("game_running".into()));
        }
        self.steam_restart_then(|| self.steam_overlay_write(&game))
    }

    /// Configurações › Overlay: o mesmo reinício, para desligar o overlay geral da Steam já, sem
    /// esperar a pessoa fechar a Steam. Recusa com qualquer jogo da Steam aberto.
    pub fn steam_restart_overlay_global(&self) -> Result<(), CoreError> {
        let steam_game_open = self
            .running_games()
            .iter()
            .any(|g| self.game(g.0).is_ok_and(|g| g.source == SourceId::Steam));
        if steam_game_open {
            return Err(CoreError::InvalidArgument("game_running".into()));
        }
        self.steam_global_due.store(true, std::sync::atomic::Ordering::SeqCst);
        self.steam_restart_then(|| self.sync_steam_global())
    }

    /// Fecha a Steam, roda `write` com ela fechada e abre a Steam de novo.
    fn steam_restart_then(&self, write: impl FnOnce() -> Result<(), CoreError>) -> Result<(), CoreError> {
        use std::sync::atomic::Ordering::SeqCst;
        let root = steam_root(self.registry.as_ref())
            .ok_or_else(|| CoreError::InvalidArgument("steam_not_found".into()))?;
        let exe = root.join("steam.exe");
        self.steam_restarting.store(true, SeqCst);
        let r = (|| {
            if self.steam_running() {
                self.shell.spawn(&exe, &["-shutdown".into()], None).map_err(CoreError::Io)?;
                // A Steam grava o localconfig ao sair: só depois dá para mexer nele.
                let t = std::time::Instant::now();
                while self.steam_running() {
                    if t.elapsed() > std::time::Duration::from_secs(60) {
                        return Err(CoreError::InvalidArgument("steam_still_open".into()));
                    }
                    std::thread::sleep(std::time::Duration::from_millis(500));
                }
                // Os processos auxiliares terminam de gravar logo depois do steam.exe.
                std::thread::sleep(std::time::Duration::from_secs(2));
            }
            write()?;
            self.shell.spawn(&exe, &[], None).map_err(CoreError::Io)
        })();
        // Deu certo: a devolução espera a Steam reaberta aparecer (`restore_steam_overlay` solta).
        if r.is_err() {
            self.steam_restarting.store(false, SeqCst);
        }
        r
    }

    /// Os `localconfig.vdf` de todas as contas da Steam neste PC.
    fn steam_configs(&self) -> Vec<PathBuf> {
        let Some(root) = steam_root(self.registry.as_ref()) else { return Vec::new() };
        let Ok(dirs) = std::fs::read_dir(root.join("userdata")) else { return Vec::new() };
        dirs.flatten()
            .map(|d| d.path().join("config").join("localconfig.vdf"))
            .filter(|f| f.is_file())
            .collect()
    }

    /// Faz o overlay geral da Steam seguir a opção "em todos os jogos": desligado em todas as
    /// contas com ela ligada, de volta ao que era com ela desligada. Só com a Steam fechada; com
    /// ela aberta fica para um próximo tique.
    fn sync_steam_global(&self) -> Result<(), CoreError> {
        if !self.need_steam_global() {
            return Ok(());
        }
        self.sync_steam_global_with(self.steam_running())
    }

    fn need_steam_global(&self) -> bool {
        overlay::everywhere(&self.db) || overlay::steam_overlay::pending(&self.steam_global_journal)
    }

    fn sync_steam_global_with(&self, steam_running: bool) -> Result<(), CoreError> {
        use std::sync::atomic::Ordering::SeqCst;
        if steam_running {
            self.steam_was_running.store(true, SeqCst);
            return Ok(());
        }
        if self.steam_was_running.swap(false, SeqCst) && overlay::everywhere(&self.db) {
            self.steam_global_due.store(true, SeqCst);
        }
        if !self.steam_global_due.load(SeqCst) {
            return Ok(());
        }
        let _one_at_a_time = self.steam_journal_lock.lock().unwrap_or_else(|e| e.into_inner());
        let journal = &self.steam_global_journal;
        if overlay::everywhere(&self.db) {
            for file in self.steam_configs() {
                overlay::steam_overlay::disable(&file, "", journal).map_err(CoreError::Io)?;
            }
        } else if overlay::steam_overlay::pending(journal) {
            overlay::steam_overlay::restore(journal).map_err(CoreError::Io)?;
            // Arquivo que não deu para regravar fica no diário: tenta de novo no próximo tique.
            if overlay::steam_overlay::pending(journal) {
                return Ok(());
            }
        }
        self.steam_global_due.store(false, SeqCst);
        Ok(())
    }

    /// Configurações › Overlay: o do Prisma em todos os jogos e o das lojas desligado de vez
    /// (Steam pelo arquivo; o resto a pessoa desliga, ver `store_overlays`). Desligar devolve.
    pub fn set_overlay_everywhere(&self, on: bool) -> Result<(), CoreError> {
        library::Settings::set(&self.db, overlay::EVERYWHERE_KEY, if on { "true" } else { "false" })?;
        self.steam_global_due.store(true, std::sync::atomic::Ordering::SeqCst);
        self.prisma_guide_refresh();
        self.sync_steam_global()
    }

    pub fn overlay_everywhere(&self) -> bool {
        overlay::everywhere(&self.db)
    }

    /// O que cada loja instalada tem de overlay, para a lista em Configurações › Overlay.
    pub fn store_overlays(&self) -> overlay::StoreOverlays {
        let configs = self.steam_configs();
        let local = std::env::var_os("LOCALAPPDATA").map(PathBuf::from);
        let program_files = std::env::var_os("ProgramFiles").map(PathBuf::from);
        overlay::StoreOverlays {
            steam: (!configs.is_empty()).then(|| configs.iter().all(|f| overlay::steam_overlay::global_off(f))),
            epic: self.epic_dir.is_dir(),
            gog: sources::gog::galaxy_installed(self.registry.as_ref()),
            discord: local.is_some_and(|d| d.join("Discord").is_dir()),
            nvidia: program_files.is_some_and(|d| d.join("NVIDIA Corporation").join("NVIDIA App").is_dir()),
        }
    }

    /// Barra de Jogo do Windows desligada (gravação, botão do controle e Win+G).
    pub fn gamebar_off(&self) -> bool {
        overlay::gamebar::is_off(self.user_registry.as_ref())
    }

    /// Desliga a Barra de Jogo guardando o que havia, ou põe de volta o guardado.
    pub fn set_gamebar_off(&self, off: bool) -> Result<(), CoreError> {
        use overlay::gamebar::{disable, restore, Saved};
        let reg = self.user_registry.as_ref();
        let saved: Option<Saved> = library::Settings::get(&self.db, overlay::GAMEBAR_SAVED_KEY)?
            .and_then(|v| serde_json::from_str(&v).ok());
        if off {
            let now = disable(reg).map_err(CoreError::Io)?;
            // Já desligada por nós antes: o guardado de lá é o original, não o de agora.
            if saved.is_none() {
                let json = serde_json::to_string(&now).map_err(|e| CoreError::Io(std::io::Error::other(e)))?;
                library::Settings::set(&self.db, overlay::GAMEBAR_SAVED_KEY, &json)?;
            }
        } else if let Some(s) = saved {
            restore(reg, &s).map_err(CoreError::Io)?;
            library::Settings::set(&self.db, overlay::GAMEBAR_SAVED_KEY, "")?;
        }
        Ok(())
    }

    pub fn steam_running(&self) -> bool {
        steam_running_in(&self.processes.running())
    }

    fn need_steam_restore(&self) -> bool {
        self.steam_restarting.load(std::sync::atomic::Ordering::SeqCst)
            || overlay::steam_overlay::pending(&self.steam_journal)
    }

    /// Devolve o overlay da Steam desligado pelo launcher, se há algo anotado e a Steam está fechada.
    pub fn restore_steam_overlay(&self) {
        if !self.need_steam_restore() {
            return;
        }
        self.restore_steam_overlay_with(self.steam_running());
    }

    fn restore_steam_overlay_with(&self, running: bool) {
        use std::sync::atomic::Ordering::SeqCst;
        if self.steam_restarting.load(SeqCst) {
            // Reiniciando: só a Steam de volta encerra a espera; com ela aberta, nada a devolver.
            if running {
                self.steam_restarting.store(false, SeqCst);
            }
            return;
        }
        let _one_at_a_time = self.steam_journal_lock.lock().unwrap_or_else(|e| e.into_inner());
        if !overlay::steam_overlay::pending(&self.steam_journal) || running {
            return;
        }
        match overlay::steam_overlay::restore(&self.steam_journal) {
            Ok(n) => tracing::info!(n, "overlay da Steam devolvido"),
            Err(e) => tracing::warn!(erro = %e, "overlay da Steam: não devolveu"),
        }
    }

    /// Jogos em sessão agora, com o pid de cada um.
    pub fn running_games(&self) -> Vec<(i64, u32)> {
        self.tracker.lock().unwrap_or_else(|e| e.into_inner()).running()
    }

    pub fn overlay_on(&self, game_id: i64) -> bool {
        overlay::is_on(&self.db, game_id)
    }

    pub fn graphics_api(&self, game_id: i64) -> Result<Option<String>, CoreError> {
        Ok(overlay::graphics_api(&self.db, game_id)?)
    }

    /// O que o PCGamingWiki informou do jogo (só o guardado; a consulta é `refresh_pcgw`).
    pub fn game_pcgw(&self, id: i64) -> Result<PcgwView, CoreError> {
        let game = self.game(id)?;
        let row = library::Pcgw::get(&self.db, id)?;
        let url = match row.as_ref().filter(|r| r.data.is_some()) {
            Some(r) => self.pcgw.page_url(&r.page),
            None => self.pcgw.search_url(&game.name),
        };
        Ok(PcgwView {
            eligible: metadata::pcgw_eligible(&game),
            state: row.as_ref().map(|r| r.state),
            url,
            fetched_at: row.as_ref().filter(|r| r.data.is_some()).map(|r| r.fetched_at),
            data: row.and_then(|r| r.data),
        })
    }

    /// Consulta o PCGamingWiki se o prazo da última resposta passou (`force` ignora o prazo, mas não
    /// repete antes de 1 minuto), guarda e emite `PcgwChanged`. `true` se perguntou ao wiki.
    pub async fn refresh_pcgw(&self, id: i64, force: bool) -> bool {
        let Ok(game) = self.game(id) else { return false };
        if !metadata::pcgw_eligible(&game) {
            return false;
        }
        let now = self.clock.now();
        if let Ok(Some(row)) = library::Pcgw::get(&self.db, id) {
            let last_try = row.retry_at - row.state.ttl_secs();
            // Depois de `Verify` a pessoa acabou de passar pela verificação: pergunta na hora. `Ok` sem dado é o
            // gravado por uma versão sem os campos novos: busca de novo.
            let ask_now = row.state == library::PcgwState::Verify || (row.state == library::PcgwState::Ok && row.data.is_none());
            if !ask_now && if force { now - last_try < 60 } else { row.retry_at > now } {
                return false;
            }
        }
        if !self.pcgw_busy.lock().unwrap_or_else(|e| e.into_inner()).insert(id) {
            return false;
        }
        let result = self.pcgw.lookup(&game).await;
        let saved = match result {
            Ok(Some(found)) => {
                // shortcut: `graphics_api` vazio não separa "nunca detectado" de "detectado e não é DX9".
                if found.data.is_dx9_only() && overlay::graphics_api(&self.db, id).ok().flatten().is_none() {
                    let _ = overlay::set_graphics_api(&self.db, id, Some("dx9"));
                }
                library::Pcgw::put_ok(&self.db, id, &found.page, &found.data, now)
            }
            Ok(None) => library::Pcgw::put_failure(&self.db, id, library::PcgwState::NotFound, now),
            Err(metadata::PcgwError::Verify) => {
                tracing::info!(game = id, "PCGamingWiki pediu a verificação do Cloudflare");
                library::Pcgw::put_failure(&self.db, id, library::PcgwState::Verify, now)
            }
            Err(metadata::PcgwError::Blocked) => {
                tracing::info!(game = id, "PCGamingWiki barrou o pedido (Cloudflare)");
                library::Pcgw::put_failure(&self.db, id, library::PcgwState::Blocked, now)
            }
            Err(e) => {
                tracing::warn!(game = id, error = %e, "PCGamingWiki: falha");
                library::Pcgw::put_failure(&self.db, id, library::PcgwState::Error, now)
            }
        };
        if let Err(e) = saved {
            tracing::warn!(game = id, error = %e, "PCGamingWiki: não gravou");
        }
        // Solta o id só depois de gravar: quem chega no meio não lê a linha velha e repete a consulta.
        self.pcgw_busy.lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
        (self.sink)(CoreEvent::PcgwChanged { game_id: id });
        true
    }

    /// Olha os módulos do processo do jogo e guarda a API gráfica (só `dx9` por enquanto).
    pub fn detect_graphics_api(&self, game_id: i64) {
        let Some(pid) = self.running_games().into_iter().find(|g| g.0 == game_id).map(|g| g.1) else {
            return;
        };
        let modules = overlay::gfx::modules_of(pid);
        if modules.is_empty() {
            return;
        }
        let api = overlay::gfx::classify(&modules);
        if let Err(e) = overlay::set_graphics_api(&self.db, game_id, api) {
            tracing::warn!(game = game_id, erro = %e, "graphics_api não gravada");
        }
    }

    /// O ícone do exe do emulador (pelo `Thumbnailer` do shell), guardado em `media/emulators/`. `None` quando
    /// o exe não existe ou o shell não dá imagem; a interface mostra as iniciais. Síncrono.
    // shortcut: JPEG não tem transparência, o ícone vem sobre fundo do shell; trocar por PNG se destoar.
    pub fn emulator_icon(&self, exe: &str) -> Result<Option<PathBuf>, CoreError> {
        let exe = PathBuf::from(exe.trim());
        if !exe.is_file() {
            return Ok(None);
        }
        // A data do exe entra na chave: atualizou o emulador, o ícone é tirado de novo.
        let modified = std::fs::metadata(&exe)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_secs());
        let key = blake3::hash(format!("{}|{modified}", exe.to_string_lossy().to_lowercase()).as_bytes()).to_hex();
        let out = self.media.root().join("emulators").join(format!("{}.jpg", &key[..16]));
        if out.is_file() {
            return Ok(Some(out));
        }
        let Some(jpeg) = self.thumbnailer.thumbnail(&exe, 64) else { return Ok(None) };
        std::fs::create_dir_all(out.parent().unwrap_or(Path::new("."))).map_err(CoreError::Io)?;
        std::fs::write(&out, jpeg).map_err(CoreError::Io)?;
        Ok(Some(out))
    }

    /// Se o emulador que abre o jogo conta as conquistas do RA como hardcore (lido da config dele).
    /// `None`: jogo que não abre por emulador, emulador sem leitor ou config não achada.
    pub fn ra_mode(&self, id: i64) -> Result<Option<emulators::cheevos::RaMode>, CoreError> {
        let game = self.game(id)?;
        // O mesmo caminho do `launch_game`: a ação de Jogar padrão pode abrir a ROM por outro perfil.
        let default_action = self.play_actions(id)?.into_iter().find(|p| p.is_default).map(|p| p.action);
        let spec = match default_action {
            Some(edit::ActionRef::Id(aid)) => self
                .db
                .with(|c| library::Actions::list(c, id))?
                .into_iter()
                .find(|a| a.id == Some(aid))
                .map_or(game.launch.clone(), |a| action_launch(&game, &a).0),
            _ => game.launch.clone(),
        };
        let sources::LaunchSpec::Emulator { profile, platform, .. } = spec else { return Ok(None) };
        let emus: Vec<_> =
            emulators::Emulators::list(&self.db)?.into_iter().filter(|e| !e.exe.trim().is_empty()).collect();
        let default = emulators::default_profile(&self.db, &platform)?;
        let Some((emu, _)) = emulators::pick(&emus, profile, default, &platform) else { return Ok(None) };
        let dirs = emulators::cheevos::Dirs::from_env();
        Ok(emulators::cheevos::ra_mode(emu, &dirs))
    }

    /// O exe do emulador para a ROM, com o rastreio pela pasta dele.
    fn emulator_command(
        &self,
        rom: &Path,
        discs: &[PathBuf],
        disc: usize,
        profile: Option<i64>,
        platform: &str,
        extra: &str,
    ) -> Result<(sources::LaunchSpec, launch::Track), CoreError> {
        let emus = emulators::Emulators::list(&self.db)?;
        let default = emulators::default_profile(&self.db, platform)?;
        let emus: Vec<_> = emus.into_iter().filter(|e| !e.exe.trim().is_empty()).collect();
        let (emu, p) = emulators::pick(&emus, profile, default, platform)
            .ok_or_else(|| CoreError::NoEmulator { platform: platform.to_string() })?;
        let rom = emulators::playlist(p, rom, discs, &self.m3u_dir, disc);
        let spec = emulators::command(emu, p, &rom, extra);
        let track = match &spec {
            sources::LaunchSpec::Exe { path, .. } => {
                path.parent().map_or(launch::Track::None, |d| launch::Track::Folder(d.to_path_buf()))
            }
            _ => launch::Track::None,
        };
        Ok((spec, track))
    }

    /// Uma verificação do `Tracker`; chame a cada `launch::POLL_SECS`.
    pub fn tick(&self) {
        let need_restore = self.need_steam_restore();
        let need_global = self.need_steam_global();
        let need_tracker = self.tracker.lock().unwrap_or_else(|e| e.into_inner()).is_watching();
        if !(need_restore || need_global || need_tracker) {
            return;
        }
        // Uma única leitura da lista de processos por tique para os três consumidores.
        let running = self.processes.running();
        let steam = steam_running_in(&running);
        if need_restore {
            self.restore_steam_overlay_with(steam);
        }
        if need_global && let Err(e) = self.sync_steam_global_with(steam) {
            tracing::warn!(erro = %e, "overlay geral da Steam: não seguiu a opção");
        }
        let (ended, exe_updated) = if need_tracker {
            let mut t = self.tracker.lock().unwrap_or_else(|e| e.into_inner());
            t.tick_with(&running);
            (t.take_ended(), t.take_exe_updated())
        } else {
            (Vec::new(), false)
        };
        if exe_updated {
            self.sync_prisma_games();
        }
        self.after_sessions(ended);
    }

    /// Chame ao sair do launcher: fecha as sessões em andamento no último `last_seen`.
    pub fn close_sessions(&self) {
        let ended = {
            let mut t = self.tracker.lock().unwrap_or_else(|e| e.into_inner());
            t.close_all();
            t.take_ended()
        };
        self.after_sessions(ended);
    }

    /// Lojas instaladas neste PC (boas-vindas).
    pub fn detect_stores(&self) -> sources::StoreScan {
        sources::detect_stores(self.registry.as_ref(), &self.epic_dir)
    }

    /// Clientes de lojas instalados neste PC, para abrir pelo menu da bandeja.
    pub fn store_clients(&self) -> Vec<sources::StoreClient> {
        sources::detect_clients(self.registry.as_ref(), &self.epic_dir)
    }

    /// Abre o cliente da loja `id` (steam, gog, epic, xbox, ea, ubisoft, battlenet).
    pub fn open_store_client(&self, id: &str) -> Result<(), CoreError> {
        let client = self
            .store_clients()
            .into_iter()
            .find(|c| c.id == id)
            .ok_or_else(|| CoreError::InvalidArgument(format!("loja indisponível: {id}")))?;
        match client.launch {
            sources::ClientLaunch::Exe(exe) => self
                .shell
                .spawn(&exe, &[], exe.parent())
                .map_err(CoreError::Launch),
            sources::ClientLaunch::Uri(uri) => self.shell.open_uri(&uri).map_err(CoreError::Launch),
        }
    }

    /// Baixa o Prisma do release oficial, confere a assinatura e abre o instalador dele.
    /// Emite `PrismaDownloadProgress` a cada pedaço.
    pub async fn download_prisma(&self) -> prisma_download::DownloadOutcome {
        let sink = self.sink.clone();
        prisma_download::download_and_open(
            prisma_download::GITHUB_API,
            &self.downloads_dir,
            prisma_download::PRISMA_KEY,
            self.shell.as_ref(),
            &move |got, total| sink(CoreEvent::PrismaDownloadProgress { got, total }),
        )
        .await
    }

    /// Chame por último ao sair: deixa o `library.db` completo sem o `-wal` (ver `Db::checkpoint`) e
    /// renova a cópia de segurança.
    pub fn flush_db(&self) {
        if let Err(e) = self.db.checkpoint() {
            tracing::warn!(erro = %e, "checkpoint do banco ao sair falhou");
        }
        self.save_db_copy();
    }

    /// Renova `library.db.copia` (`Db::save_copy`); a falha só vai para o log.
    pub fn save_db_copy(&self) {
        if let Err(e) = self.db.save_copy() {
            tracing::warn!(erro = %e, "cópia de segurança do banco falhou");
        }
    }

    /// Fim do acompanhamento: "depois de sair" (só se houve sessão), backup de saves e companheiros.
    fn after_sessions(&self, ended: Vec<launch::EndedSession>) {
        for s in ended {
            if s.ran {
                if let Ok(game) = self.game(s.game_id) {
                    self.run_in_background(&game, Stage::PostExit);
                }
                self.saves
                    .enqueue_close_backup(s.game_id, s.backup, &self.close_backup_tx);
            }
            self.close_companions(Some(s.game_id));
        }
    }

    /// Corpos de uma etapa, na ordem: o global (se o script do jogo deixa) e o do jogo.
    fn stage_bodies(&self, id: i64, stage: Stage) -> Result<Vec<String>, CoreError> {
        let script = self.db.with(|c| library::Scripts::get(c, id, stage))?;
        let mut out = Vec::new();
        if script.run_global
            && let Some(g) = Settings::get(&self.db, &format!("scripts.global.{}", stage.as_str()))?
            && !g.trim().is_empty()
        {
            out.push(g);
        }
        if !script.body.trim().is_empty() {
            out.push(script.body);
        }
        Ok(out)
    }

    /// Roda os scripts da etapa numa thread, sem esperar; falha só vai para o log.
    fn run_in_background(&self, game: &Game, stage: Stage) {
        let bodies = match self.stage_bodies(game.id, stage) {
            Ok(b) if !b.is_empty() => b,
            Ok(_) => return,
            Err(e) => return tracing::warn!(game = game.id, "lendo scripts: {e}"),
        };
        let (runner, env, id) = (self.scripts.clone(), script_env(game, stage), game.id);
        std::thread::spawn(move || {
            for body in bodies {
                let run = runner.run(&body, &env, launch::scripts::BACKGROUND_TIMEOUT);
                if !run.ok() {
                    tracing::warn!(game = id, stage = stage.as_str(), code = ?run.code, timed_out = run.timed_out,
                        output = %run.output, "script falhou");
                }
            }
        });
    }

    /// Abre os companheiros em ordem, sem esperar. Guarda o pid dos marcados para fechar no
    /// fim da sessão, mas só se o jogo for acompanhado (sem sessão não haveria fim).
    fn start_companions(&self, game: &Game, tracked: bool) -> Result<(), CoreError> {
        let list = self.db.with(|c| library::Companions::list(c, game.id))?;
        for c in list {
            let path = PathBuf::from(c.path.trim());
            let workdir = path.parent().filter(|p| !p.as_os_str().is_empty());
            match self.process_control.spawn(&path, &sources::gog::split_args(&c.args), workdir) {
                Ok(pid) if c.close_on_exit && tracked => {
                    let exe = path.to_string_lossy();
                    let now = self.clock.now();
                    if let Err(e) = self.db.with(|conn| library::CompanionRuns::add(conn, game.id, pid, &exe, now)) {
                        tracing::warn!(game = game.id, "guardando companheiro: {e}");
                    }
                }
                Ok(_) => {}
                Err(e) => tracing::warn!(game = game.id, path = %path.display(), "companheiro não abriu: {e}"),
            }
        }
        Ok(())
    }

    /// Fecha os companheiros guardados (de um jogo ou todos). Só mata o pid se o processo
    /// ainda tiver o mesmo exe: outro programa pode ter herdado o número.
    fn close_companions(&self, only: Option<i64>) {
        let runs = self.db.with(|c| match only {
            Some(id) => library::CompanionRuns::list(c, id),
            None => library::CompanionRuns::all(c),
        });
        let runs = match runs {
            Ok(r) if !r.is_empty() => r,
            Ok(_) => return,
            Err(e) => return tracing::warn!("lendo companheiros: {e}"),
        };
        let norm = |p: &str| p.replace('/', "\\").to_lowercase();
        let running = self.processes.running();
        for r in runs {
            let same = running
                .iter()
                .any(|(pid, exe)| *pid == r.pid && norm(&exe.to_string_lossy()) == norm(&r.exe));
            if same {
                self.process_control.kill_tree(r.pid);
            }
            if let Err(e) = self.db.with(|c| library::CompanionRuns::remove(c, r.game_id, r.pid)) {
                tracing::warn!("apagando companheiro: {e}");
            }
        }
    }

    /// Roda um script da tela de edição agora, com as variáveis do jogo.
    pub fn test_script(&self, id: i64, stage: Stage, body: &str) -> Result<launch::scripts::ScriptRun, CoreError> {
        let game = self.game(id)?;
        Ok(self.scripts.run(body, &script_env(&game, stage), launch::scripts::PRE_TIMEOUT))
    }

    /// Há um jogo sendo acompanhado (esperando abrir ou em sessão)? Fechar a janela nesse
    /// estado esconde o launcher em vez de sair, para não perder a sessão.
    pub fn has_active_session(&self) -> bool {
        self.tracker
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .is_watching()
    }

    // --- Prisma ---

    /// Estado da ponte; `installed` vale se está conectado ou se a chave do Prisma existe.
    pub fn prisma_status(&self) -> PrismaStatus {
        let mut status = self.prisma.as_ref().map(|b| b.status()).unwrap_or_default();
        status.installed = prisma_installed(self.registry.as_ref(), status.connected);
        status
    }

    /// Fecha e reabre a ponte para reler as capacidades do `Hello` (ex.: função ligada no Prisma).
    pub fn prisma_reconnect(&self) -> PrismaStatus {
        if let Some(b) = &self.prisma {
            b.reconnect();
        }
        self.prisma_status()
    }

    fn bridge(&self) -> Result<&PrismaBridge, CoreError> {
        self.prisma
            .as_deref()
            .ok_or(CoreError::Prisma(PrismaError::Unavailable))
    }

    /// Tela cheia aberta ou fechada: segura o perfil Base do controle no Prisma enquanto ela
    /// está aberta (veja `PrismaBridge::hold_pad_base`). Sem o Prisma, nada a fazer.
    pub fn prisma_pad_base(&self, on: bool) -> Result<(), CoreError> {
        match &self.prisma {
            Some(b) => b.hold_pad_base(on).map_err(CoreError::Prisma),
            None => Ok(()),
        }
    }

    pub fn prisma_open_page(&self, page: prisma_link::Page) -> Result<(), CoreError> {
        self.bridge()?.open_page(page).map_err(CoreError::Prisma)
    }

    /// Código e link do convite; espera até 30 s pelo Prisma.
    pub fn prisma_share_invite(&self) -> Result<(String, String), CoreError> {
        self.bridge()?.share_invite().map_err(CoreError::Prisma)
    }

    pub fn prisma_share_invite_ex(
        &self,
        perms: Option<u8>,
        temporary: bool,
    ) -> Result<(String, String), CoreError> {
        self.bridge()?
            .share_invite_ex(perms, temporary)
            .map_err(CoreError::Prisma)
    }

    pub fn prisma_share_revoke_temp(&self) -> Result<(), CoreError> {
        self.bridge()?
            .share_revoke_temp()
            .map_err(CoreError::Prisma)
    }

    pub fn prisma_share_join(&self, link: String) -> Result<(), CoreError> {
        self.bridge()?.share_join(link).map_err(CoreError::Prisma)
    }

    /// Diz ao Prisma se segurar o Guia é do launcher: só com um jogo em sessão que tenha o overlay
    /// ligado. Chamar quando uma sessão começa ou acaba e quando o overlay muda.
    pub fn prisma_guide_refresh(&self) {
        if let Some(b) = &self.prisma {
            b.set_guide_hold(self.running_games().iter().any(|(id, _)| self.overlay_on(*id)));
        }
    }

    /// O overlay do launcher abriu ou fechou: o Prisma deixa o Guia com ele enquanto está aberto.
    pub fn prisma_overlay_open(&self, open: bool) {
        if let Some(b) = &self.prisma {
            b.set_overlay_open(open);
        }
    }

    pub fn prisma_save_replay(&self) -> Result<(), CoreError> {
        self.bridge()?.save_replay().map_err(CoreError::Prisma)
    }

    /// Exe do jogo para as opções do Prisma: o último visto rodando, senão o do atalho, senão o padrão da loja (cacheado).
    fn game_exe(&self, id: i64) -> Result<Option<String>, CoreError> {
        let game = self.game(id)?;
        if let Some(e) = Settings::get(&self.db, &launch::exe_key(game.id))?
            && !launch::is_helper(Path::new(&e))
        {
            return Ok(Some(e));
        }
        if let sources::LaunchSpec::Exe { path, .. } = &game.launch {
            return Ok(Some(path.to_string_lossy().into_owned()));
        }
        let steam_dir = sources::steam::steam_root(self.registry.as_ref());
        Ok(self
            .exe_index
            .store_default_exe(&game, &self.epic_dir, steam_dir.as_deref())
            .map(|p| p.to_string_lossy().into_owned()))
    }

    /// Exes que podem ser o do jogo, para habilitar as opções do Prisma sem abri-lo: o do atalho,
    /// senão o executável padrão da loja (quando existe no disco), senão os da pasta de instalação,
    /// do maior para o menor (o do jogo costuma ser o maior).
    pub fn prisma_exe_candidates(&self, game_id: i64) -> Result<Vec<String>, CoreError> {
        let game = self.game(game_id)?;
        if let sources::LaunchSpec::Exe { path, .. } = &game.launch {
            return Ok(vec![path.to_string_lossy().into_owned()]);
        }
        let steam_dir = sources::steam::steam_root(self.registry.as_ref());
        if let Some(exe) = self
            .exe_index
            .store_default_exe(&game, &self.epic_dir, steam_dir.as_deref())
        {
            return Ok(vec![exe.to_string_lossy().into_owned()]);
        }
        if game.install_dir.as_os_str().is_empty() {
            return Ok(Vec::new());
        }
        let mut found = scan_folder(&game.install_dir);
        found.sort_by_key(|p| std::cmp::Reverse(std::fs::metadata(p).map_or(0, |m| m.len())));
        found.truncate(20);
        Ok(found
            .into_iter()
            .map(|p| p.to_string_lossy().into_owned())
            .collect())
    }

    /// Guarda o exe do jogo escolhido (entre os candidatos ou um `.exe` real escolhido pelo usuário);
    /// as opções do Prisma passam a valer.
    pub fn prisma_set_exe(&self, game_id: i64, exe: &str) -> Result<(), CoreError> {
        self.game(game_id)?;
        let exe_path = Path::new(exe);
        let in_candidates = self.prisma_exe_candidates(game_id)?.iter().any(|c| c == exe);
        let valid_manual = exe_path.is_file()
            && exe_path
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("exe"))
            && !launch::is_helper(exe_path);
        if !in_candidates && !valid_manual {
            return Err(CoreError::InvalidArgument(format!("not a game exe: {exe}")));
        }
        Settings::set(&self.db, &launch::exe_key(game_id), exe)?;
        (self.sink)(CoreEvent::PrismaOptionsChanged { game_id });
        self.sync_prisma_games();
        Ok(())
    }

    fn sync_prisma_games(&self) {
        self.exe_index.invalidate();
        if let Some(tx) = &self.prisma_games_tx {
            let _ = tx.send(());
        }
    }

    /// Controles conectados e estado do mapeamento no Prisma.
    pub fn prisma_controllers(&self) -> Result<prisma::ControllersState, CoreError> {
        Ok(self.bridge()?.controllers())
    }

    /// Opções da barra do Prisma para o jogo; pergunta energia, perfis e opções do jogo (até 10 s
    /// cada: chame fora da interface).
    pub fn prisma_options(&self, game_id: i64) -> Result<prisma::PrismaOptions, CoreError> {
        let bridge = self.bridge()?;
        Ok(bridge.options(self.game_exe(game_id)?.as_deref()))
    }

    pub fn prisma_set(
        &self,
        game_id: i64,
        s: prisma::PrismaSet,
    ) -> Result<prisma::PrismaSetReply, CoreError> {
        let bridge = self.bridge()?;
        let global = !s.needs_exe();
        let exe = if !global || game_id > 0 {
            self.game_exe(game_id)?
        } else {
            None
        };
        let reply = bridge.set(exe.as_deref(), s).map_err(CoreError::Prisma)?;
        // Mudanças globais (energia, perfis de controle, teclado, gravação) invalidam todas as telas (`game_id: 0`);
        // opções por jogo invalidam só o próprio jogo.
        if global {
            (self.sink)(CoreEvent::PrismaOptionsChanged { game_id: 0 });
        } else if game_id > 0 {
            (self.sink)(CoreEvent::PrismaOptionsChanged { game_id });
        }
        Ok(reply)
    }

    /// Abre a página de downloads do Prisma.
    pub fn prisma_learn_more(&self) -> Result<(), CoreError> {
        self.shell
            .open_uri(prisma::RELEASES_URL)
            .map_err(CoreError::Io)
    }

    pub fn prisma_files_status(&self) -> Result<prisma::PrismaFilesStatus, CoreError> {
        self.bridge()?.files_status().map_err(CoreError::Prisma)
    }

    pub fn prisma_files_set_active(&self, on: bool) -> Result<(), CoreError> {
        self.bridge()?
            .files_set_active(on)
            .map_err(CoreError::Prisma)
    }

    pub fn prisma_files_add(&self, paths: Vec<String>) -> Result<(), CoreError> {
        let clean = prisma::clean_paths(&paths)
            .ok_or_else(|| CoreError::InvalidArgument("paths".into()))?;
        self.bridge()?.files_add(clean).map_err(CoreError::Prisma)
    }

    pub fn prisma_files_remove(&self, id: u64) -> Result<(), CoreError> {
        self.bridge()?.files_remove(id).map_err(CoreError::Prisma)
    }

    pub fn prisma_files_download(
        &self,
        peer_id: String,
        share_id: u64,
        dest: Option<String>,
    ) -> Result<u64, CoreError> {
        let peer_id = prisma::clean_nonempty(&peer_id)
            .ok_or_else(|| CoreError::InvalidArgument("peer_id".into()))?;
        let dest = prisma::clean_optional(dest)
            .ok_or_else(|| CoreError::InvalidArgument("dest".into()))?;
        self.bridge()?
            .files_download(peer_id, share_id, dest)
            .map_err(CoreError::Prisma)
    }

    pub fn prisma_files_cancel(&self, transfer_id: u64) -> Result<(), CoreError> {
        self.bridge()?
            .files_cancel(transfer_id)
            .map_err(CoreError::Prisma)
    }

    pub fn prisma_files_identity(&self) -> Result<(String, String, Vec<String>), CoreError> {
        self.bridge()?.files_identity().map_err(CoreError::Prisma)
    }

    pub fn prisma_files_add_targeted(
        &self,
        paths: Vec<String>,
        allow_peers: Vec<String>,
        exclusive: bool,
    ) -> Result<(String, String, Vec<String>, Vec<prisma::FileItemView>), CoreError> {
        let clean = prisma::clean_paths(&paths)
            .ok_or_else(|| CoreError::InvalidArgument("paths".into()))?;
        self.bridge()?
            .files_add_targeted(clean, allow_peers, exclusive)
            .map_err(CoreError::Prisma)
    }

    pub fn prisma_files_download_from(
        &self,
        peer_id: String,
        files_id: Option<String>,
        addrs: Vec<String>,
        share_id: u64,
        dest: Option<String>,
    ) -> Result<u64, CoreError> {
        let peer_id = prisma::clean_nonempty(&peer_id)
            .ok_or_else(|| CoreError::InvalidArgument("peer_id".into()))?;
        let dest = prisma::clean_optional(dest)
            .ok_or_else(|| CoreError::InvalidArgument("dest".into()))?;
        self.bridge()?
            .files_download_from(peer_id, files_id, addrs, share_id, dest)
            .map_err(CoreError::Prisma)
    }

    // --- Metadados ---

    /// Os candidatos de todos os provedores; com `query`, buscando por esse nome em vez do nome do jogo.
    pub async fn metadata_candidates(&self, id: i64, query: Option<&str>) -> Result<Vec<Candidate>, CoreError> {
        let query = query.map(str::trim).filter(|q| !q.is_empty());
        self.queue
            .candidates(id, query)
            .await
            .map_err(|e| CoreError::from_queue(e, id))
    }

    /// O "Sim" (ou a escolha) da Análise manual: guarda o candidato e devolve o jogo à fila. Quem chama roda
    /// a fila.
    pub fn confirm_candidate(
        &self,
        id: i64,
        provider: &str,
        provider_id: &str,
        name: &str,
        year: Option<i32>,
    ) -> Result<(), CoreError> {
        let provider = non_blank(provider, "provider")?;
        let provider_id = non_blank(provider_id, "provider id")?;
        self.queue
            .confirm(id, provider, provider_id, name, year)
            .map_err(|e| CoreError::from_queue(e, id))
    }

    pub async fn choose_candidate(
        &self,
        id: i64,
        provider: &str,
        provider_id: &str,
    ) -> Result<(), CoreError> {
        let provider = non_blank(provider, "provider")?;
        let provider_id = non_blank(provider_id, "provider id")?;
        self.queue
            .choose(id, provider, provider_id)
            .await
            .map_err(|e| CoreError::from_queue(e, id))
    }

    // --- Credenciais e configurações ---

    /// Guarda a chave e devolve à fila os jogos sem metadados, para que a próxima
    /// atualização tente de novo com ela.
    pub fn set_credential(&self, key: &str, value: &str) -> Result<(), CoreError> {
        let key = credential_key(key)?;
        let value = non_blank(value, "credential value")?;
        self.credentials
            .set(key, value)
            .map_err(CoreError::Credentials)?;
        Games::requeue_without_metadata(&self.db)?;
        // Conta ou chave nova de conquistas: a próxima passada de fundo busca todos.
        if [KEY_STEAM_WEB_API, sys::credentials::KEY_RA_USER, sys::credentials::KEY_RA_KEY].contains(&key) {
            self.expire_full_achievement_pass()?;
        }
        Ok(())
    }

    pub fn clear_credential(&self, key: &str) -> Result<(), CoreError> {
        self.credentials
            .delete(credential_key(key)?)
            .map_err(CoreError::Credentials)?;
        Games::requeue_without_metadata(&self.db)?;
        Ok(())
    }

    /// Só diz se existe; o valor nunca sai do cofre.
    pub fn has_credential(&self, key: &str) -> Result<bool, CoreError> {
        Ok(self.credentials.get(credential_key(key)?).is_some())
    }

    /// O que a parte social usa do núcleo: o banco, o relógio e o cofre de credenciais.
    pub fn social_parts(&self) -> (Arc<Db>, Arc<dyn Clock>, Arc<dyn Credentials>) {
        (self.db.clone(), self.clock.clone(), self.credentials.clone())
    }

    /// Se o launcher fala português: a escolha em `lang`; sem escolha, como a interface, o
    /// idioma do Windows.
    pub fn is_portuguese(&self) -> bool {
        match Settings::get(&self.db, "lang").ok().flatten().as_deref() {
            Some("pt-BR") => true,
            Some("en") => false,
            _ => sys::locale::is_portuguese(),
        }
    }

    pub fn get_setting(&self, key: &str) -> Result<Option<String>, CoreError> {
        Ok(Settings::get(&self.db, non_blank(key, "setting key")?)?)
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<(), CoreError> {
        let key = non_blank(key, "setting key")?;
        let order = OrderKind::of_key(key);
        let before = order.map(|kind| SourceOrder::load(&self.db, kind)).transpose()?;
        // Os nomes das conquistas vêm no idioma: trocou, a próxima passada de fundo busca todos.
        if key == "lang" && Settings::get(&self.db, key)?.as_deref() != Some(value) {
            self.expire_full_achievement_pass()?;
        }
        Settings::set(&self.db, key, value)?;
        if key.starts_with("game.") && key.ends_with(".exe") {
            self.exe_index.invalidate();
        }
        if key == "sources.import_recomp_launcher" {
            self.recomps.set_import_recomp_launcher(value != "false");
            (self.sink)(CoreEvent::LibraryChanged);
        }
        // A escolha "só instalados" ou "todos" de uma loja muda o que a biblioteca mostra.
        // O modo do ausente muda o tempo jogado de todos os jogos.
        if key.starts_with(stores::SCOPE_PREFIX) || key == "sessions.afk_mode" {
            (self.sink)(CoreEvent::LibraryChanged);
        }
        if key.starts_with(stores::SCOPE_PREFIX) {
            self.sync_prisma_games();
        }
        // Ligar uma fonte ou trocar o proxy pode destravar os jogos que ficaram sem metadados;
        // só mudar a posição não (a ordem vale para o que já está gravado).
        let turned_on = match (order, &before) {
            (Some(kind), Some(before)) => SourceOrder::parse(kind, Some(value)).turns_on_any(before),
            _ => false,
        };
        if turned_on || key == IGDB_PROXY_SETTING {
            Games::requeue_without_metadata(&self.db)?;
        }
        Ok(())
    }

    // --- Tags e coleções ---

    pub fn tag_game(&self, id: i64, name: &str) -> Result<(), CoreError> {
        let name = non_blank(name, "tag name")?;
        self.game(id)?;
        Ok(Organize::tag(&self.db, id, name)?)
    }

    pub fn untag_game(&self, id: i64, name: &str) -> Result<(), CoreError> {
        let name = non_blank(name, "tag name")?;
        self.game(id)?;
        Ok(Organize::untag(&self.db, id, name)?)
    }

    pub fn list_tags(&self) -> Result<Vec<String>, CoreError> {
        Ok(Organize::tags(&self.db)?)
    }

    pub fn list_collections(&self) -> Result<Vec<Collection>, CoreError> {
        // Com alguma loja em "só instalados" a contagem é a do que a biblioteca mostra.
        let only: Vec<&str> = stores::SCOPED
            .into_iter()
            .filter(|s| stores::installed_only(&self.db, *s))
            .map(SourceId::as_str)
            .collect();
        Ok(Organize::collections_shown(&self.db, &only)?)
    }

    /// Todas as coleções, se `id` existir entre elas.
    fn collections_with(&self, id: i64) -> Result<Vec<Collection>, CoreError> {
        let all = Organize::collections(&self.db)?;
        if all.iter().any(|c| c.id == id) {
            Ok(all)
        } else {
            Err(CoreError::NotFound { id })
        }
    }

    pub fn create_collection(&self, name: &str) -> Result<i64, CoreError> {
        let name = non_blank(name, "collection name")?;
        name_is_free(&Organize::collections(&self.db)?, name, None)?;
        Ok(Organize::create_collection(&self.db, name)?)
    }

    pub fn rename_collection(&self, id: i64, name: &str) -> Result<(), CoreError> {
        let name = non_blank(name, "collection name")?;
        name_is_free(&self.collections_with(id)?, name, Some(id))?;
        Ok(Organize::rename_collection(&self.db, id, name)?)
    }

    pub fn delete_collection(&self, id: i64) -> Result<(), CoreError> {
        self.collections_with(id)?;
        Ok(Organize::delete_collection(&self.db, id)?)
    }

    pub fn add_to_collection(&self, id: i64, game_id: i64) -> Result<(), CoreError> {
        self.collections_with(id)?;
        self.game(game_id)?;
        Ok(Organize::add_to_collection(&self.db, id, game_id)?)
    }

    pub fn remove_from_collection(&self, id: i64, game_id: i64) -> Result<(), CoreError> {
        self.collections_with(id)?;
        self.game(game_id)?;
        Ok(Organize::remove_from_collection(&self.db, id, game_id)?)
    }

    pub fn list_smart_lists(&self) -> Result<Vec<SmartList>, CoreError> {
        Ok(SmartLists::list(&self.db)?)
    }

    /// Cria (`id` nulo) ou regrava uma lista inteligente; devolve o id.
    pub fn save_smart_list(
        &self,
        id: Option<i64>,
        name: &str,
        rules: &str,
        sort: &str,
    ) -> Result<i64, CoreError> {
        let name = non_blank(name, "smart list name")?;
        check_rules(rules)?;
        if !LIST_SORTS.contains(&sort) {
            return Err(CoreError::InvalidArgument(format!("unknown sort {sort}")));
        }
        let all = SmartLists::list(&self.db)?;
        if let Some(id) = id {
            if !all.iter().any(|l| l.id == id) {
                return Err(CoreError::NotFound { id });
            }
        }
        if all.iter().any(|l| l.name == name && Some(l.id) != id) {
            return Err(CoreError::InvalidArgument(format!(
                "smart list {name} already exists"
            )));
        }
        match id {
            Some(id) => SmartLists::update(&self.db, id, name, rules, sort).map(|_| id),
            None => SmartLists::create(&self.db, name, rules, sort, self.clock.now()),
        }
        .map_err(Into::into)
    }

    pub fn delete_smart_list(&self, id: i64) -> Result<(), CoreError> {
        if !SmartLists::list(&self.db)?.iter().any(|l| l.id == id) {
            return Err(CoreError::NotFound { id });
        }
        Ok(SmartLists::delete(&self.db, id)?)
    }

    pub fn list_emulators(&self) -> Result<Vec<emulators::Emulator>, CoreError> {
        Ok(emulators::Emulators::list(&self.db)?)
    }

    /// Grava o emulador com os perfis; devolve o id.
    pub fn save_emulator(&self, e: &emulators::Emulator) -> Result<i64, CoreError> {
        non_blank(&e.name, "emulator name")?;
        Ok(emulators::Emulators::save(&self.db, e)?)
    }

    pub fn delete_emulator(&self, id: i64) -> Result<(), CoreError> {
        Ok(emulators::Emulators::delete(&self.db, id)?)
    }

    /// Emuladores com preset já instalados nas pastas comuns e nas de ROMs, fora os cadastrados.
    pub fn find_emulators(&self) -> Result<Vec<emulators::Emulator>, CoreError> {
        let known: Vec<String> = emulators::Emulators::list(&self.db)?.into_iter().map(|e| e.exe).collect();
        let folders: Vec<String> = emulators::RomFolders::list(&self.db)?.into_iter().map(|f| f.path).collect();
        Ok(emulators::find::installed(&emulators::find::common_roots(&folders), &known))
    }

    /// O emulador para um exe escolhido: o preset dele, ou um personalizado com um perfil em branco.
    pub fn emulator_from_exe(&self, exe: &str) -> emulators::Emulator {
        let path = PathBuf::from(exe.trim());
        let file = path.file_name().map(|f| f.to_string_lossy().into_owned()).unwrap_or_default();
        if let Some(e) = emulators::presets::by_exe(&file).and_then(|k| emulators::presets::build(k, &path)) {
            return e;
        }
        let name = path.file_stem().map(|f| f.to_string_lossy().into_owned()).unwrap_or_default();
        emulators::Emulator {
            id: None,
            name: name.clone(),
            preset: None,
            exe: path.to_string_lossy().into_owned(),
            profiles: vec![emulators::Profile {
                id: None,
                name,
                platforms: vec![],
                args: "\"{rom}\"".into(),
                extensions: vec![],
                workdir: String::new(),
                enabled: true,
                preset_key: None,
            }],
        }
    }

    /// As plataformas para escolher: as das entradas prontas mais as dos perfis cadastrados.
    pub fn emulator_platforms(&self) -> Result<Vec<String>, CoreError> {
        let mut out: Vec<String> = emulators::presets::platforms().into_iter().map(String::from).collect();
        for e in emulators::Emulators::list(&self.db)? {
            out.extend(e.profiles.into_iter().flat_map(|p| p.platforms));
        }
        out.sort_by_key(|p| p.to_lowercase());
        out.dedup_by(|a, b| a.eq_ignore_ascii_case(b));
        Ok(out)
    }

    /// As ROMs que a pasta daria, sem cadastrar nada. Lê o disco.
    pub fn preview_roms(&self, folder: &emulators::RomFolder) -> Result<Vec<emulators::roms::RomPreview>, CoreError> {
        let mut platforms: Vec<String> = emulators::roms::platforms_of(folder).into_iter().map(|(_, p)| p).collect();
        platforms.dedup();
        let accepted = emulators::roms::accepted(&emulators::Emulators::list(&self.db)?, &platforms);
        Ok(emulators::roms::preview(folder, &accepted))
    }

    pub fn emulator_defaults(&self) -> Result<std::collections::BTreeMap<String, i64>, CoreError> {
        Ok(emulators::defaults(&self.db)?)
    }

    pub fn set_emulator_default(&self, platform: &str, profile: Option<i64>) -> Result<(), CoreError> {
        Ok(emulators::set_default_profile(&self.db, &platform::alias(platform), profile)?)
    }

    pub fn list_rom_folders(&self) -> Result<Vec<emulators::RomFolder>, CoreError> {
        Ok(emulators::RomFolders::list(&self.db)?)
    }

    pub fn save_rom_folder(&self, f: &emulators::RomFolder) -> Result<i64, CoreError> {
        non_blank(&f.path, "rom folder")?;
        Ok(emulators::RomFolders::save(&self.db, f)?)
    }

    pub fn delete_rom_folder(&self, id: i64) -> Result<(), CoreError> {
        Ok(emulators::RomFolders::delete(&self.db, id)?)
    }

    /// Alguma pasta de ROMs diária está na hora (checagem de hora em hora).
    pub fn roms_due(&self) -> bool {
        emulators::RomFolders::due(&self.db, self.clock.now(), false).is_ok_and(|d| !d.is_empty())
    }
}

#[cfg(test)]
mod core_tests;

/// O lançamento e o rastreio de uma ação do usuário.
fn action_launch(game: &Game, a: &library::Action) -> (sources::LaunchSpec, launch::Track) {
    use library::{ActionKind, Tracking};
    use launch::Track;
    let path = PathBuf::from(a.path.trim());
    let workdir = Some(a.workdir.trim())
        .filter(|w| !w.is_empty())
        .map(PathBuf::from)
        .or_else(|| path.parent().filter(|p| !p.as_os_str().is_empty()).map(Path::to_path_buf));
    let spec = match a.kind {
        ActionKind::Url => sources::LaunchSpec::Uri { uri: a.path.trim().into() },
        ActionKind::File => sources::LaunchSpec::Exe {
            path: path.clone(),
            args: sources::gog::split_args(&a.args),
            workdir: workdir.clone(),
        },
        // A ROM do jogo, ou a do caminho da ação; o perfil da ação manda.
        ActionKind::Emulator => {
            let (rom, platform, discs) = match &game.launch {
                sources::LaunchSpec::Emulator { rom, platform, discs, .. } => (rom.clone(), platform.clone(), discs.clone()),
                _ => (path.clone(), String::new(), vec![]),
            };
            // Outra ROM no caminho da ação: um arquivo só.
            let (rom, discs) = if a.path.trim().is_empty() { (rom, discs) } else { (path.clone(), vec![]) };
            return (sources::LaunchSpec::Emulator { rom, profile: a.profile_id, platform, discs }, Track::None);
        }
    };
    let track = match a.tracking {
        Tracking::Default => Track::Folder(game.install_dir.clone()),
        Tracking::Folder => workdir.map_or(Track::None, Track::Folder),
        Tracking::Process => path
            .file_name()
            .map_or(Track::None, |f| Track::ExeName(f.to_string_lossy().into_owned())),
        Tracking::None => Track::None,
    };
    (spec, track)
}

/// O rastreio de um jogo aberto pelo emulador: o que a ação pede, ou (padrão) a pasta do emulador.
fn emulator_track(a: Option<&library::Action>, spec: &sources::LaunchSpec, emu: launch::Track) -> launch::Track {
    use launch::Track;
    use library::Tracking;
    let Some(a) = a else { return emu };
    match a.tracking {
        Tracking::Default => emu,
        Tracking::None => Track::None,
        Tracking::Folder => Some(a.workdir.trim()).filter(|w| !w.is_empty()).map_or(emu, |w| Track::Folder(w.into())),
        Tracking::Process => match spec {
            sources::LaunchSpec::Exe { path, .. } => path
                .file_name()
                .map_or(Track::None, |f| Track::ExeName(f.to_string_lossy().into_owned())),
            _ => Track::None,
        },
    }
}

/// As variáveis que todo script recebe.
fn script_env(game: &Game, stage: Stage) -> Vec<(String, String)> {
    vec![
        ("PRISMA_GAME_ID".into(), game.id.to_string()),
        ("PRISMA_GAME_NAME".into(), game.name.clone()),
        ("PRISMA_INSTALL_DIR".into(), game.install_dir.to_string_lossy().into_owned()),
        ("PRISMA_STAGE".into(), stage.as_str().into()),
    ]
}

/// O exe do launcher de um recomp: o do `LaunchSpec` dos que abrem por ele (a autora e o
/// RecompLauncher). Os do Quiver abrem o próprio jogo.
fn recomp_launcher<'a>(launch: &'a sources::LaunchSpec, source_id: &str) -> Option<&'a Path> {
    match launch {
        sources::LaunchSpec::Exe { path, .. } if !source_id.starts_with("quiver:") => Some(path),
        _ => None,
    }
}

struct BusyGuard<'a>(&'a Mutex<HashMap<i64, bool>>, i64);

impl Drop for BusyGuard<'_> {
    fn drop(&mut self) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).remove(&self.1);
    }
}
