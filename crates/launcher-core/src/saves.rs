//! Backup e sincronização de saves na nuvem via Prisma (`saves.launcher`), orquestrados no
//! núcleo junto do `launch_game` e do `Tracker` para fechar corridas entre WebViews, lojas
//! secundárias da Steam, entradas agrupadas e atalho a frio.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, mpsc};
use std::time::Duration;

use prisma_link::{
    Reply, Request, SaveEmulator as WireEmulator, SaveGame as WireGame, SaveSlot as WireSlot,
    SaveState, SaveTarget, SteamMode as WireSteamMode, cap, fail,
};
use serde::{Deserialize, Serialize};

use crate::clock::Clock;
use crate::emulators;
use crate::emulators::saves::{EmuSaveDirs, EmuSaveFile};
use crate::events::{CoreEvent, EventSink};
use crate::launch::CloseBackup;
use crate::library::{Db, Entries, Game, Games, Pcgw, Settings};
use crate::prisma::{PrismaBridge, PrismaError, PrismaStatus};
use crate::sources::{LaunchSpec, SourceId};
use crate::stores;
use crate::sys::processes::ProcessLister;
use crate::sys::registry::{Hive, RegistryReader};
use crate::{CoreError, PRISMA_PROTOCOL_KEY, command_exe};

const KEY: &str = "saves.launcher";
const SLOTS_DEFAULT: u32 = 10;

/// Mapeamento dos presets de emulador do Launcher para o nome da pasta no Drive do Prisma.
const EMU_NAMES: &[(&str, &str)] = &[
    ("duckstation", "DuckStation"),
    ("pcsx2", "PCSX2"),
    ("ppsspp", "PPSSPP"),
    ("dolphin", "Dolphin"),
    ("cemu", "Cemu"),
    ("ryujinx", "Ryujinx"),
    ("eden", "Eden"),
    ("azahar", "Azahar"),
    ("snes9x", "Snes9x"),
    ("mesen", "Mesen"),
    ("flycast", "Flycast"),
    ("xenia", "Xenia"),
    ("retroarch", "RetroArch"),
    ("melonds", "melonDS"),
    ("mgba", "mGBA"),
    ("bsnes", "bsnes"),
    ("simple64", "simple64"),
];

pub fn emu_drive_name(preset: &str) -> &str {
    EMU_NAMES
        .iter()
        .find(|(k, _)| *k == preset)
        .map_or(preset, |(_, v)| *v)
}

fn source_label(source: SourceId) -> &'static str {
    match source {
        SourceId::Steam => "Steam",
        SourceId::Gog => "GOG",
        SourceId::Epic => "Epic",
        SourceId::Xbox => "Xbox",
        SourceId::Recomp => "Recomp",
        SourceId::Manual | SourceId::Emulator => "PC",
    }
}

pub fn has_funcs_off(version: Option<&str>) -> bool {
    let Some(v) = version else { return false };
    let v = v.strip_prefix('v').unwrap_or(v);
    let mut parts = v.split('.');
    let (Some(maj), Some(min)) = (
        parts.next().and_then(|s| s.parse::<u32>().ok()),
        parts.next()
            .and_then(|s| {
                let digits: String = s.chars().take_while(|c| c.is_ascii_digit()).collect();
                digits.parse::<u32>().ok()
            }),
    ) else {
        return false;
    };
    maj > 2 || (maj == 2 && min >= 4)
}

/// Normaliza título para casar nomes no Drive com a biblioteca (minúsculas sem acentos comuns).
fn normalize_name(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        if matches!(ch, '\u{0300}'..='\u{036f}') {
            continue;
        }
        let folded = match ch {
            'á' | 'à' | 'â' | 'ã' | 'ä' | 'å' | 'Á' | 'À' | 'Â' | 'Ã' | 'Ä' | 'Å' => 'a',
            'é' | 'è' | 'ê' | 'ë' | 'É' | 'È' | 'Ê' | 'Ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' | 'Í' | 'Ì' | 'Î' | 'Ï' => 'i',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' | 'ø' | 'Ó' | 'Ò' | 'Ô' | 'Õ' | 'Ö' | 'Ø' => 'o',
            'ú' | 'ù' | 'û' | 'ü' | 'Ú' | 'Ù' | 'Û' | 'Ü' => 'u',
            'ç' | 'Ç' => 'c',
            'ñ' | 'Ñ' => 'n',
            'ý' | 'ÿ' | 'Ý' | 'Ÿ' => 'y',
            other => {
                for lc in other.to_lowercase() {
                    out.push(lc);
                }
                continue;
            }
        };
        out.push(folded);
    }
    out
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SteamMode {
    #[default]
    Together,
    LauncherOnly,
}

impl SteamMode {
    fn from_wire(m: WireSteamMode) -> Self {
        match m {
            WireSteamMode::LauncherOnly => Self::LauncherOnly,
            WireSteamMode::Together | WireSteamMode::General => Self::Together,
        }
    }

    fn to_wire(self) -> WireSteamMode {
        match self {
            Self::Together => WireSteamMode::Together,
            Self::LauncherOnly => WireSteamMode::LauncherOnly,
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveStamp {
    pub at: u64,
    pub pc: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSlot {
    pub name: String,
    pub at: u64,
    pub pc: String,
    pub size: u64,
    pub before_restore: bool,
    pub same_as_local: bool,
    pub label: Option<String>,
    pub pinned: bool,
}

impl From<WireSlot> for SaveSlot {
    fn from(s: WireSlot) -> Self {
        Self {
            name: s.name,
            at: s.taken_at,
            pc: s.pc,
            size: s.size,
            before_restore: s.before_restore,
            same_as_local: s.same_as_local,
            label: s.label.filter(|l| !l.is_empty()),
            pinned: s.pinned,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SavesBridgeState {
    NoPrisma,
    NoLogin,
    Disabled,
    Ready,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SaveStateView {
    Ok,
    Newer,
    Conflict,
    Up,
    Nopath,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OldPrisma {
    pub version: String,
    pub mismatch: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveConfigView {
    pub pc: String,
    pub keep_default: u32,
    pub sync_before_launch: bool,
    pub steam_mode: SteamMode,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveGameView {
    pub name: String,
    pub game_id: Option<i64>,
    pub source: String,
    pub keep: Option<u32>,
    pub save_path: Option<String>,
    pub from_pcgw: bool,
    pub steam_mode: Option<SteamMode>,
    pub steam_cloud_off_at: Option<i64>,
    pub state: SaveStateView,
    pub last: Option<SaveStamp>,
    pub slot_count: usize,
    pub drive_bytes: u64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveStateFrom {
    pub pc: String,
    pub version: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveEmulatorView {
    pub id: String,
    pub name: String,
    pub version: String,
    pub saves: Option<bool>,
    pub states: bool,
    pub has_states: bool,
    pub dir: String,
    pub last: Option<SaveStamp>,
    pub state_from: Option<SaveStateFrom>,
    pub files: Vec<EmuSaveFile>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavesOverview {
    pub bridge: SavesBridgeState,
    pub prisma_open: bool,
    pub drive_error_at: Option<i64>,
    pub steam_running: bool,
    pub can_download: bool,
    pub prisma_version: String,
    pub old_prisma: Option<OldPrisma>,
    pub config: SaveConfigView,
    pub games: Vec<SaveGameView>,
    pub emulators: Vec<SaveEmulatorView>,
    pub drive_games: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum SaveSyncAnswer {
    UpToDate,
    Downloaded { slot: SaveSlot },
    Ask { local_changed_at: u64, slot: SaveSlot },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveRestoreOut {
    pub before: SaveSlot,
    pub steam_back: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveConflict {
    pub game_id: i64,
    pub game_name: String,
    pub display_name: String,
    pub local_changed_at: u64,
    pub slot: SaveSlot,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveWarning {
    pub code: String,
    pub reason: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchSaveNotices {
    pub downloaded_from: Option<String>,
    pub emu_state: Option<SaveEmulatorView>,
    pub warnings: Vec<SaveWarning>,
    pub sync_ran: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum LaunchOutcome {
    Launched(LaunchSaveNotices),
    Conflict(SaveConflict),
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SaveKeep {
    Local { game: String },
    Remote { game: String, slot: String },
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnableSaveInput {
    pub name: String,
    pub game_id: Option<i64>,
    pub source: String,
    pub save_path: Option<String>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetConfigPatch {
    pub sync_before_launch: Option<bool>,
    pub pc: Option<String>,
    pub keep_default: Option<u32>,
    pub steam_mode: Option<SteamMode>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetGamePatch {
    pub on: Option<bool>,
    /// `None` = não mexe; `Some(None)` = volta ao geral; `Some(Some(n))` = fixa em n.
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub keep: Option<Option<u32>>,
    pub save_path: Option<String>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub steam_mode: Option<Option<SteamMode>>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetSlotPatch {
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub label: Option<Option<String>>,
    pub pinned: Option<bool>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetEmulatorPatch {
    pub saves: Option<bool>,
    pub states: Option<bool>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    pub dir: Option<Option<String>>,
}

fn deserialize_double_option<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: serde::Deserializer<'de>,
{
    Ok(Some(Option::deserialize(deserializer)?))
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LocalGame {
    game_id: Option<i64>,
    source: String,
    save_path: Option<String>,
    from_pcgw: bool,
    last: Option<SaveStamp>,
    slot_count: usize,
    drive_bytes: u64,
    off_at: Option<i64>,
    #[serde(default, skip_serializing_if = "is_false")]
    needs_enable: bool,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LocalEmu {
    saves: Option<bool>,
    states: bool,
    dir: Option<String>,
    last: Option<SaveStamp>,
    state_from: Option<SaveStateFrom>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Local {
    #[serde(default = "default_true")]
    sync_before_launch: bool,
    #[serde(default)]
    pc: String,
    #[serde(default = "default_keep")]
    keep_default: u32,
    #[serde(default)]
    steam_mode: SteamMode,
    #[serde(default)]
    drive_error_at: Option<i64>,
    #[serde(default)]
    no_login: bool,
    #[serde(default)]
    games: HashMap<String, LocalGame>,
    #[serde(default)]
    dismissed_games: Vec<String>,
    #[serde(default)]
    emus: HashMap<String, LocalEmu>,
}

impl Default for Local {
    fn default() -> Self {
        Self {
            sync_before_launch: true,
            pc: String::new(),
            keep_default: SLOTS_DEFAULT,
            steam_mode: SteamMode::Together,
            drive_error_at: None,
            no_login: false,
            games: HashMap::new(),
            dismissed_games: Vec::new(),
            emus: HashMap::new(),
        }
    }
}

fn default_true() -> bool {
    true
}
fn default_keep() -> u32 {
    SLOTS_DEFAULT
}
fn is_false(b: &bool) -> bool {
    !*b
}

pub(crate) fn entry_rows(db: &Db, id: i64) -> Result<Vec<Game>, CoreError> {
    let game = Games::get(db, id)?.ok_or(CoreError::NotFound { id })?;
    let main_id = game.group_id.unwrap_or(game.id);
    let mut rows = vec![Games::get(db, main_id)?.ok_or(CoreError::NotFound { id })?];
    rows.extend(Games::members_of(db, main_id)?);
    Ok(rows)
}

pub(crate) fn emulator_save_dirs_of(
    db: &Db,
    preset: &str,
    saves_dir: Option<&str>,
) -> Result<EmuSaveDirs, CoreError> {
    let emus = emulators::Emulators::list(db)?;
    let Some(emu) = emus
        .iter()
        .find(|e| e.preset.as_deref() == Some(preset) && !e.exe.trim().is_empty())
    else {
        return Ok(Default::default());
    };
    let dirs = emulators::cheevos::Dirs::from_env();
    let (saves, states) = emulators::saves::save_dirs(emu, &dirs);
    let saves = saves_dir
        .filter(|d| !d.trim().is_empty())
        .map(PathBuf::from)
        .or(saves);
    Ok(EmuSaveDirs {
        files: emulators::saves::list_files_for(Some(preset), saves.as_deref(), states.as_deref()),
        saves: saves.map(|p| p.to_string_lossy().into_owned()),
        states: states.map(|p| p.to_string_lossy().into_owned()),
        version: emulators::saves::exe_version(Path::new(emu.exe.trim())).unwrap_or_default(),
    })
}

pub(crate) fn prisma_exe_of(registry: &dyn RegistryReader) -> Option<PathBuf> {
    registry
        .string(Hive::CurrentUser, PRISMA_PROTOCOL_KEY, "")
        .and_then(|c| command_exe(&c))
}

/// Abre o Prisma em `--background` (1 tentativa por minuto) e aguarda até 20 s pela ponte.
pub(crate) fn start_prisma_bg(registry: &dyn RegistryReader, bridge: &PrismaBridge) {
    static LAST: Mutex<Option<std::time::Instant>> = Mutex::new(None);
    let started = {
        let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
        match *last {
            Some(t) if t.elapsed() < Duration::from_secs(60) => Some(t),
            _ => {
                *last = Some(std::time::Instant::now());
                None
            }
        }
    };
    let deadline = match started {
        Some(t) => t + Duration::from_secs(20),
        None => {
            let Some(exe) = prisma_exe_of(registry) else {
                return;
            };
            if let Err(e) = std::process::Command::new(&exe).arg("--background").spawn() {
                tracing::warn!("abrir o Prisma ({}): {e}", exe.display());
                return;
            }
            bridge.wake();
            std::time::Instant::now() + Duration::from_secs(20)
        }
    };
    while !bridge.status().connected && std::time::Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(250));
    }
}

/// Serviço de backup de saves compartilhado entre comandos Tauri, `launch_game` e o worker do `Tracker`.
pub struct Saves {
    db: Arc<Db>,
    clock: Arc<dyn Clock>,
    registry: Arc<dyn RegistryReader>,
    processes: Arc<dyn ProcessLister>,
    prisma: Option<Arc<PrismaBridge>>,
    sink: EventSink,
    /// Serializa leitura-modificação-gravação em `settings["saves.launcher"]` entre múltiplas WebViews e threads.
    lock: Mutex<()>,
    backup_disabled: AtomicBool,
}

impl Saves {
    pub fn new(
        db: Arc<Db>,
        clock: Arc<dyn Clock>,
        registry: Arc<dyn RegistryReader>,
        processes: Arc<dyn ProcessLister>,
        prisma: Option<Arc<PrismaBridge>>,
        sink: EventSink,
    ) -> Arc<Self> {
        Arc::new(Self {
            db,
            clock,
            registry,
            processes,
            prisma,
            sink,
            lock: Mutex::new(()),
            backup_disabled: AtomicBool::new(false),
        })
    }

    fn prisma_status(&self) -> PrismaStatus {
        let mut status = self.prisma.as_ref().map(|b| b.status()).unwrap_or_default();
        status.installed = prisma_exe_of(self.registry.as_ref()).is_some() || status.connected;
        status
    }

    fn load_local(&self) -> Local {
        let _g = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        Settings::get(&self.db, KEY)
            .ok()
            .flatten()
            .and_then(|raw| serde_json::from_str::<Local>(&raw).ok())
            .unwrap_or_default()
    }

    fn update_local<R>(&self, f: impl FnOnce(&mut Local) -> R) -> Result<R, CoreError> {
        let _g = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut l = Settings::get(&self.db, KEY)?
            .and_then(|raw| serde_json::from_str::<Local>(&raw).ok())
            .unwrap_or_default();
        let out = f(&mut l);
        let json = serde_json::to_string(&l)
            .map_err(|e| CoreError::InvalidArgument(e.to_string()))?;
        Settings::set(&self.db, KEY, &json)?;
        Ok(out)
    }

    fn ask_save(&self, req: Request, start: bool) -> Result<Reply, CoreError> {
        let bridge = self
            .prisma
            .as_deref()
            .ok_or(CoreError::Prisma(PrismaError::Unavailable))?;
        if start && !bridge.status().connected {
            start_prisma_bg(self.registry.as_ref(), bridge);
        }
        let need_login = matches!(
            req,
            Request::SaveBackup { .. }
                | Request::SaveSync { .. }
                | Request::SaveSlots { .. }
                | Request::SaveSlotsJob { .. }
                | Request::SaveRestore { .. }
                | Request::SaveSlotEdit { .. }
                | Request::SaveDownload { .. }
        );
        let reply = bridge.save(req).map_err(CoreError::Prisma)?;
        let failure = match &reply {
            Reply::Failed { code, reason } => Some((code.clone(), reason.clone())),
            Reply::SaveJob {
                state: SaveState::Failed { code, reason },
                ..
            } => Some((code.clone(), reason.clone())),
            Reply::SaveJob {
                state: SaveState::Unknown,
                ..
            } => Some(("failed".into(), "trabalho perdido".into())),
            _ => None,
        };
        if let Some((code, reason)) = failure {
            if code == fail::DRIVE {
                let ts = self.clock.now();
                let _ = self.update_local(|l| {
                    l.drive_error_at.get_or_insert(ts);
                });
            } else if code == fail::NO_LOGIN {
                let _ = self.update_local(|l| l.no_login = true);
            }
            return Err(CoreError::Save { code, reason });
        }
        if need_login && self.load_local().no_login {
            let _ = self.update_local(|l| l.no_login = false);
        }
        Ok(reply)
    }

    fn finish(&self, reply: &Reply, ignore_steam_open: bool) -> Result<(), CoreError> {
        let Reply::SaveConfig { job, .. } = reply else {
            return Ok(());
        };
        if *job == 0 {
            return Ok(());
        }
        match self.ask_save(Request::SaveStatus { job: *job }, true) {
            Ok(_) => Ok(()),
            Err(CoreError::Save { code, .. }) if ignore_steam_open && code == fail::STEAM_OPEN => {
                Ok(())
            }
            Err(e) => Err(e),
        }
    }

    fn turn_on(&self, target: SaveTarget, ignore_steam_open: bool) -> Result<(), CoreError> {
        let r = self.ask_save(
            Request::SaveConfig {
                target: Some(target),
                on: Some(true),
                keep: None,
                steam_mode: None,
                pc: None,
            },
            true,
        )?;
        if matches!(r, Reply::SaveConfig { job: 0, .. }) {
            let _ = self.update_local(|l| l.no_login = true);
            return Err(CoreError::Save {
                code: fail::NO_LOGIN.into(),
                reason: fail::NO_LOGIN.into(),
            });
        }
        self.finish(&r, ignore_steam_open)
    }

    fn ensure_enabled(&self, game: &str, target: SaveTarget) -> Result<(), CoreError> {
        let needs = self
            .load_local()
            .games
            .get(game)
            .is_some_and(|g| g.needs_enable);
        if !needs {
            return Ok(());
        }
        self.turn_on(target, true)?;
        let _ = self.update_local(|l| {
            if let Some(g) = l.games.get_mut(game) {
                g.needs_enable = false;
            }
        });
        Ok(())
    }

    /// Resolve `install_dir` e `steam_appid` em TODAS as lojas da entrada (`entry_rows`), incluindo
    /// quando Steam é loja secundária de um jogo agrupado.
    fn save_game_for(
        &self,
        name: &str,
        game_id: Option<i64>,
        save_path: Option<&str>,
        preferred_row: Option<i64>,
    ) -> WireGame {
        let (install_dir, steam_appid) = if let Some(id) = game_id.or(preferred_row) {
            entry_rows(&self.db, id).map_or_else(
                |_| (String::new(), 0),
                |rows| {
                    let mut rest = rows.clone();
                    let mut folded = rest.remove(0);
                    Entries::fold(&mut folded, &rest);
                    let install_dir = preferred_row
                        .and_then(|rid| rows.iter().find(|r| r.id == rid))
                        .filter(|r| !r.install_dir.as_os_str().is_empty())
                        .map(|r| r.install_dir.clone())
                        .or_else(|| {
                            (!folded.install_dir.as_os_str().is_empty()).then_some(folded.install_dir.clone())
                        })
                        .or_else(|| {
                            rows.iter()
                                .find(|r| !r.install_dir.as_os_str().is_empty())
                                .map(|r| r.install_dir.clone())
                        })
                        .unwrap_or(folded.install_dir)
                        .to_string_lossy()
                        .into_owned();
                    let steam_row = preferred_row
                        .and_then(|rid| rows.iter().find(|r| r.id == rid && r.source == SourceId::Steam))
                        .or_else(|| {
                            rows.iter()
                                .find(|r| r.source == SourceId::Steam && !r.store_off && r.installed)
                        })
                        .or_else(|| rows.iter().find(|r| r.source == SourceId::Steam && !r.store_off))
                        .or_else(|| rows.iter().find(|r| r.source == SourceId::Steam));
                    let appid = steam_row
                        .and_then(|r| r.source_id.trim().parse::<u32>().ok())
                        .unwrap_or(0);
                    (install_dir, appid)
                },
            )
        } else {
            (String::new(), 0)
        };
        WireGame {
            name: name.to_owned(),
            paths: save_path
                .filter(|s| !s.is_empty())
                .map(|s| vec![s.to_owned()])
                .unwrap_or_default(),
            install_dir,
            steam_appid,
        }
    }

    fn game_target(&self, l: &Local, name: &str, preferred_row: Option<i64>) -> Result<SaveTarget, CoreError> {
        let g = l.games.get(name).ok_or_else(|| CoreError::Save {
            code: fail::INVALID.into(),
            reason: format!("jogo sem backup: {name}"),
        })?;
        Ok(SaveTarget::Game(self.save_game_for(
            name,
            g.game_id,
            g.save_path.as_deref(),
            preferred_row,
        )))
    }

    fn emu_target(&self, l: &Local, preset: &str) -> Result<SaveTarget, CoreError> {
        let e = l.emus.get(preset);
        let dirs = emulator_save_dirs_of(&self.db, preset, e.and_then(|x| x.dir.as_deref()))?;
        let saves_on = e.and_then(|x| x.saves).unwrap_or(false);
        let states_on = saves_on && e.is_some_and(|x| x.states);
        Ok(SaveTarget::Emulator(WireEmulator {
            name: emu_drive_name(preset).to_owned(),
            saves: if saves_on {
                dirs.saves.unwrap_or_default()
            } else {
                String::new()
            },
            states: if states_on {
                dirs.states.unwrap_or_default()
            } else {
                String::new()
            },
            version: dirs.version,
        }))
    }

    fn known_emus(&self) -> Vec<emulators::Emulator> {
        let all = emulators::Emulators::list(&self.db).unwrap_or_default();
        let mut seen = HashSet::new();
        all.into_iter()
            .filter(|e| {
                let Some(p) = e.preset.as_deref() else {
                    return false;
                };
                EMU_NAMES.iter().any(|(k, _)| *k == p)
                    && !e.exe.trim().is_empty()
                    && seen.insert(p.to_owned())
            })
            .collect()
    }

    fn offline_or_old(&self, base: &SavesOverview, st: &PrismaStatus) -> Option<SavesOverview> {
        if !st.installed {
            self.backup_disabled.store(false, Ordering::Relaxed);
            let mut o = base.clone();
            o.bridge = SavesBridgeState::NoPrisma;
            o.old_prisma = None;
            return Some(o);
        }
        if !st.connected || st.has(cap::SAVES) {
            return None;
        }
        if !st.protocol_mismatch && has_funcs_off(st.app_version.as_deref()) {
            self.backup_disabled.store(true, Ordering::Relaxed);
            let mut o = base.clone();
            o.bridge = SavesBridgeState::Disabled;
            o.prisma_open = true;
            o.prisma_version = st.app_version.clone().unwrap_or_default();
            o.old_prisma = None;
            return Some(o);
        }
        self.backup_disabled.store(false, Ordering::Relaxed);
        let mut o = base.clone();
        o.bridge = SavesBridgeState::NoPrisma;
        o.prisma_open = true;
        o.prisma_version = st.app_version.clone().unwrap_or_default();
        o.old_prisma = Some(OldPrisma {
            version: st.app_version.clone().unwrap_or_default(),
            mismatch: st.protocol_mismatch,
        });
        Some(o)
    }

    fn pick_pcgw_path(&self, game_id: i64) -> Option<String> {
        let row = Pcgw::get(&self.db, game_id).ok().flatten()?;
        let saves = row.data?.saves;
        saves
            .iter()
            .find(|s| s.system == "Windows")
            .or_else(|| saves.first())
            .map(|s| s.path.clone())
    }

    /// Jogos instalados não ocultos na biblioteca (mesma dobra de entradas do `list_games`).
    fn shown_installed_entries(&self) -> Vec<Game> {
        let Ok(games) = Games::list(&self.db) else {
            return Vec::new();
        };
        let shown = stores::shown_rule(&self.db);
        let (list, members): (Vec<Game>, Vec<Game>) =
            games.into_iter().partition(|g| g.group_id.is_none());
        let mut by_main: HashMap<i64, Vec<Game>> = HashMap::new();
        for m in members {
            by_main
                .entry(m.group_id.unwrap_or_default())
                .or_default()
                .push(m);
        }
        let mut out = Vec::new();
        for mut g in list {
            let ms = by_main.remove(&g.id).unwrap_or_default();
            if !shown(&g) && !ms.iter().any(&shown) {
                continue;
            }
            Entries::fold(&mut g, &ms);
            if g.installed && !g.hidden {
                out.push(g);
            }
        }
        out
    }

    pub fn overview(&self) -> Result<SavesOverview, CoreError> {
        let status0 = self.prisma_status();
        let mut st = if status0.connected
            && !status0.has(cap::SAVES)
            && !status0.protocol_mismatch
            && has_funcs_off(status0.app_version.as_deref())
            && let Some(bridge) = &self.prisma
        {
            bridge.reconnect();
            self.prisma_status()
        } else {
            status0
        };
        let mut l = self.load_local();
        let emus = self.known_emus();
        let steam_running = self.processes.running().iter().any(|(_, exe)| {
            exe.file_name()
                .is_some_and(|n| n.eq_ignore_ascii_case("steam.exe"))
        });
        let used = !l.games.is_empty() || l.emus.values().any(|e| e.saves == Some(true));
        let base = SavesOverview {
            bridge: SavesBridgeState::Ready,
            prisma_open: st.connected,
            drive_error_at: l.drive_error_at,
            steam_running,
            can_download: st.has(cap::SAVES_DOWNLOAD),
            prisma_version: st.app_version.clone().unwrap_or_default(),
            old_prisma: None,
            config: SaveConfigView {
                pc: l.pc.clone(),
                keep_default: l.keep_default,
                sync_before_launch: l.sync_before_launch,
                steam_mode: l.steam_mode,
            },
            games: Vec::new(),
            emulators: Vec::new(),
            drive_games: Vec::new(),
        };
        if let Some(blocked) = self.offline_or_old(&base, &st) {
            return Ok(blocked);
        }

        let mut general: Option<(String, u32, SteamMode)> = None;
        if st.connected || used {
            match self.ask_save(
                Request::SaveConfig {
                    target: None,
                    on: None,
                    keep: None,
                    steam_mode: None,
                    pc: None,
                },
                true,
            ) {
                Ok(Reply::SaveConfig {
                    pc,
                    keep_default,
                    steam_mode_default,
                    ..
                }) => {
                    general = Some((
                        pc,
                        if keep_default == 0 { SLOTS_DEFAULT } else { keep_default },
                        SteamMode::from_wire(steam_mode_default),
                    ));
                    st = self.prisma_status();
                }
                Err(CoreError::Save { code, .. }) if code == fail::NO_LOGIN => {
                    self.backup_disabled.store(false, Ordering::Relaxed);
                    let mut o = base;
                    o.bridge = SavesBridgeState::NoLogin;
                    return Ok(o);
                }
                Err(CoreError::Save { code, .. }) if code == fail::DISABLED => {
                    self.backup_disabled.store(true, Ordering::Relaxed);
                    let mut o = base;
                    o.bridge = SavesBridgeState::Disabled;
                    o.prisma_open = true;
                    return Ok(o);
                }
                Err(e @ CoreError::Save { .. }) => return Err(e),
                Ok(_) | Err(_) => {
                    let after = self.prisma_status();
                    if let Some(blocked) = self.offline_or_old(&base, &after) {
                        return Ok(blocked);
                    }
                }
            }
        }
        self.backup_disabled.store(false, Ordering::Relaxed);

        if general.is_some() && l.no_login {
            let first = l.games.keys().next().cloned().unwrap_or_default();
            match self.ask_save(Request::SaveSlots { game: first }, false) {
                Err(CoreError::Save { code, .. }) if code == fail::NO_LOGIN => {
                    let mut o = base;
                    o.bridge = SavesBridgeState::NoLogin;
                    return Ok(o);
                }
                Err(CoreError::Save { code, .. }) if code == fail::DISABLED => {
                    self.backup_disabled.store(true, Ordering::Relaxed);
                    let mut o = base;
                    o.bridge = SavesBridgeState::Disabled;
                    o.prisma_open = true;
                    return Ok(o);
                }
                _ => {
                    let _ = self.update_local(|x| x.no_login = false);
                    l.no_login = false;
                }
            }
        }

        let config = match &general {
            Some((pc, keep_default, steam_mode)) => SaveConfigView {
                pc: pc.clone(),
                keep_default: *keep_default,
                sync_before_launch: l.sync_before_launch,
                steam_mode: *steam_mode,
            },
            None => base.config.clone(),
        };

        let initial_game_keys: HashSet<String> = l.games.keys().cloned().collect();
        let initial_emu_saves: HashMap<String, Option<bool>> = l
            .emus
            .iter()
            .map(|(k, v)| (k.clone(), v.saves))
            .collect();
        let mut drive_games = Vec::new();

        if general.is_some() && st.has(cap::SAVES_GAMES) {
            let remote = match self.ask_save(Request::SaveGames, false) {
                Ok(Reply::SaveGames { games, emulators }) => Some((games, emulators)),
                Err(CoreError::Save { code, .. }) if code == fail::NO_LOGIN => {
                    self.backup_disabled.store(false, Ordering::Relaxed);
                    let mut o = base;
                    o.bridge = SavesBridgeState::NoLogin;
                    return Ok(o);
                }
                Err(CoreError::Save { code, .. }) if code == fail::DISABLED => {
                    self.backup_disabled.store(true, Ordering::Relaxed);
                    let mut o = base;
                    o.bridge = SavesBridgeState::Disabled;
                    o.prisma_open = true;
                    return Ok(o);
                }
                Ok(_) | Err(_) => None,
            };

            if let Some((remote_games, remote_emus)) = remote {
                let remote_emu_set: HashSet<String> = remote_emus
                    .into_iter()
                    .map(|x| x.trim().to_lowercase())
                    .filter(|x| !x.is_empty())
                    .collect();
                for emu in &emus {
                    let Some(id) = emu.preset.as_deref() else {
                        continue;
                    };
                    if l.emus.get(id).and_then(|x| x.saves).is_some()
                        || !remote_emu_set.contains(&emu_drive_name(id).to_lowercase())
                    {
                        continue;
                    }
                    let dir = l.emus.get(id).and_then(|x| x.dir.as_deref());
                    let Ok(dirs) = emulator_save_dirs_of(&self.db, id, dir) else {
                        continue;
                    };
                    let Some(saves_dir) = dirs.saves else {
                        continue;
                    };
                    let target = SaveTarget::Emulator(WireEmulator {
                        name: emu_drive_name(id).to_owned(),
                        saves: saves_dir,
                        states: String::new(),
                        version: dirs.version,
                    });
                    if self
                        .ask_save(
                            Request::SaveConfig {
                                target: Some(target),
                                on: Some(true),
                                keep: None,
                                steam_mode: None,
                                pc: None,
                            },
                            false,
                        )
                        .is_ok()
                    {
                        let prev = l.emus.get(id).cloned().unwrap_or_default();
                        l.emus.insert(
                            id.to_owned(),
                            LocalEmu {
                                saves: Some(true),
                                states: false,
                                dir: prev.dir,
                                last: prev.last,
                                state_from: prev.state_from,
                            },
                        );
                    }
                }

                let mut known: HashSet<String> =
                    l.games.keys().map(|k| normalize_name(k)).collect();
                let dismissed: HashSet<String> = l
                    .dismissed_games
                    .iter()
                    .map(|k| normalize_name(k))
                    .collect();
                let unseen: Vec<String> = remote_games
                    .into_iter()
                    .filter(|name| {
                        let k = normalize_name(name);
                        !known.contains(&k) && !dismissed.contains(&k)
                    })
                    .collect();
                if !unseen.is_empty() {
                    let lib = self.shown_installed_entries();
                    let mut by_name: HashMap<String, Game> = HashMap::new();
                    for item in lib {
                        by_name
                            .entry(normalize_name(&item.name))
                            .or_insert(item);
                    }
                    for name in unseen {
                        let key = normalize_name(&name);
                        if !known.insert(key.clone()) {
                            continue;
                        }
                        let Some(m) = by_name.get(&key) else {
                            drive_games.push(name);
                            continue;
                        };
                        let save_path = self.pick_pcgw_path(m.id);
                        let summary = match self.ask_save(
                            Request::SaveSlots { game: name.clone() },
                            false,
                        ) {
                            Ok(Reply::SaveSlots { slots }) => summarize_slots(
                                &slots.into_iter().map(SaveSlot::from).collect::<Vec<_>>(),
                            ),
                            Err(e @ CoreError::Save { .. })
                                if matches!(&e, CoreError::Save { code, .. } if code == fail::NO_LOGIN || code == fail::DISABLED) =>
                            {
                                let code = match e {
                                    CoreError::Save { code, .. } => code,
                                    _ => String::new(),
                                };
                                if code == fail::NO_LOGIN {
                                    self.backup_disabled.store(false, Ordering::Relaxed);
                                    let mut o = base;
                                    o.bridge = SavesBridgeState::NoLogin;
                                    return Ok(o);
                                }
                                self.backup_disabled.store(true, Ordering::Relaxed);
                                let mut o = base;
                                o.bridge = SavesBridgeState::Disabled;
                                o.prisma_open = true;
                                return Ok(o);
                            }
                            _ => (None, 0, 0),
                        };
                        l.games.insert(
                            name,
                            LocalGame {
                                game_id: Some(m.id),
                                source: source_label(m.source).to_owned(),
                                from_pcgw: save_path.is_some(),
                                needs_enable: save_path.is_some(),
                                save_path,
                                last: summary.0,
                                slot_count: summary.1,
                                drive_bytes: summary.2,
                                off_at: None,
                            },
                        );
                    }
                }
            }
        }

        let mut names: Vec<String> = l.games.keys().cloned().collect();
        names.sort();
        let now_ts = self.clock.now();
        let mut off_at_map: HashMap<String, Option<i64>> = HashMap::new();
        let mut games_out = Vec::with_capacity(names.len());
        for name in &names {
            let g = &l.games[name];
            let cfg = if general.is_some() {
                self.game_target(&l, name, None)
                    .ok()
                    .and_then(|target| {
                        self.ask_save(
                            Request::SaveConfig {
                                target: Some(target),
                                on: None,
                                keep: None,
                                steam_mode: None,
                                pc: None,
                            },
                            false,
                        )
                        .ok()
                    })
            } else {
                None
            };
            let (keep, steam_mode, cloud_off) = match cfg {
                Some(Reply::SaveConfig {
                    keep,
                    steam_mode,
                    steam_cloud_off,
                    ..
                }) => (
                    keep.filter(|k| *k > 0),
                    steam_mode.map(SteamMode::from_wire),
                    steam_cloud_off,
                ),
                _ => (None, None, g.off_at.is_some()),
            };
            let off_at = if cloud_off {
                Some(g.off_at.unwrap_or(now_ts))
            } else {
                None
            };
            off_at_map.insert(name.clone(), off_at);
            games_out.push(SaveGameView {
                name: name.clone(),
                game_id: g.game_id,
                source: g.source.clone(),
                keep,
                save_path: g.save_path.clone(),
                from_pcgw: g.from_pcgw,
                steam_mode,
                steam_cloud_off_at: off_at,
                state: if g.save_path.is_some() {
                    SaveStateView::Ok
                } else {
                    SaveStateView::Nopath
                },
                last: g.last.clone(),
                slot_count: g.slot_count,
                drive_bytes: g.drive_bytes,
            });
        }

        let mut emulators_out = Vec::new();
        for emu in &emus {
            let Some(id) = emu.preset.as_deref() else {
                continue;
            };
            let e = l.emus.get(id);
            let dirs =
                emulator_save_dirs_of(&self.db, id, e.and_then(|x| x.dir.as_deref())).unwrap_or_default();
            let has_states = dirs.states.is_some();
            emulators_out.push(SaveEmulatorView {
                id: id.to_owned(),
                name: emu_drive_name(id).to_owned(),
                version: dirs.version,
                saves: e.and_then(|x| x.saves),
                states: e.is_some_and(|x| x.states) && has_states,
                has_states,
                dir: e
                    .and_then(|x| x.dir.clone())
                    .or(dirs.saves)
                    .unwrap_or_default(),
                last: e.and_then(|x| x.last.clone()),
                state_from: e.and_then(|x| x.state_from.clone()),
                files: dirs.files,
            });
        }

        let cfg_changed = general.is_some()
            && (config.pc != l.pc
                || config.keep_default != l.keep_default
                || config.steam_mode != l.steam_mode);
        let off_changed = names
            .iter()
            .any(|n| initial_game_keys.contains(n) && off_at_map[n] != l.games[n].off_at);
        let newly_added_games: Vec<String> = names
            .iter()
            .filter(|n| !initial_game_keys.contains(*n))
            .cloned()
            .collect();
        let newly_added_emus: Vec<String> = l
            .emus
            .iter()
            .filter(|(id, e)| {
                e.saves == Some(true)
                    && initial_emu_saves
                        .get(*id)
                        .and_then(|x| *x)
                        .is_none()
            })
            .map(|(id, _)| id.clone())
            .collect();

        if cfg_changed || off_changed || !newly_added_games.is_empty() || !newly_added_emus.is_empty()
        {
            let _ = self.update_local(|x| {
                if general.is_some() {
                    x.pc = config.pc.clone();
                    x.keep_default = config.keep_default;
                    x.steam_mode = config.steam_mode;
                }
                for n in &names {
                    if let (Some(g), Some(v)) = (x.games.get_mut(n), off_at_map.get(n)) {
                        g.off_at = *v;
                    }
                }
                for n in &newly_added_games {
                    if !x.games.contains_key(n)
                        && let Some(g) = l.games.get(n)
                    {
                        x.games.insert(n.clone(), g.clone());
                    }
                }
                for id in &newly_added_emus {
                    if x.emus.get(id).and_then(|e| e.saves).is_none()
                        && let Some(e) = l.emus.get(id)
                    {
                        x.emus.insert(id.clone(), e.clone());
                    }
                }
            });
        }

        Ok(SavesOverview {
            bridge: SavesBridgeState::Ready,
            prisma_open: st.connected || general.is_some(),
            drive_error_at: l.drive_error_at,
            steam_running,
            can_download: st.has(cap::SAVES_DOWNLOAD),
            prisma_version: st.app_version.unwrap_or_default(),
            old_prisma: None,
            config,
            games: games_out,
            emulators: emulators_out,
            drive_games,
        })
    }

    pub fn slots(&self, game: &str) -> Result<Vec<SaveSlot>, CoreError> {
        let r = self.ask_save(
            Request::SaveSlots {
                game: game.to_owned(),
            },
            true,
        )?;
        let slots: Vec<SaveSlot> = match r {
            Reply::SaveSlots { slots } => slots.into_iter().map(SaveSlot::from).collect(),
            _ => Vec::new(),
        };
        let summary = summarize_slots(&slots);
        let _ = self.update_local(|l| {
            l.drive_error_at = None;
            if let Some(g) = l.games.get_mut(game) {
                g.last = summary.0;
                g.slot_count = summary.1;
                g.drive_bytes = summary.2;
            }
        });
        Ok(slots)
    }

    pub fn backup(&self, game: &str) -> Result<Option<SaveSlot>, CoreError> {
        self.backup_for_row(game, None)
    }

    fn backup_for_row(
        &self,
        game: &str,
        preferred_row: Option<i64>,
    ) -> Result<Option<SaveSlot>, CoreError> {
        let l = self.load_local();
        let target = self.game_target(&l, game, preferred_row)?;
        let r = self.ask_save(
            Request::SaveBackup {
                target: target.clone(),
            },
            true,
        )?;
        let slot = match r {
            Reply::SaveJob {
                state: SaveState::Done { slot, .. },
                ..
            } => slot.map(SaveSlot::from),
            _ => None,
        };
        let _ = self.update_local(|x| {
            x.drive_error_at = None;
            if let (Some(s), Some(g)) = (&slot, x.games.get_mut(game)) {
                counted(g, s);
            }
        });
        self.ensure_enabled(game, target)?;
        Ok(slot)
    }

    pub fn restore(&self, game: &str, slot: &str) -> Result<SaveRestoreOut, CoreError> {
        self.restore_for_row(game, slot, None)
    }

    fn restore_for_row(
        &self,
        game: &str,
        slot: &str,
        preferred_row: Option<i64>,
    ) -> Result<SaveRestoreOut, CoreError> {
        let l = self.load_local();
        let same = self
            .ask_save(
                Request::SaveSlots {
                    game: game.to_owned(),
                },
                true,
            )
            .ok()
            .and_then(|r| match r {
                Reply::SaveSlots { slots } => {
                    slots.into_iter().find(|s| s.same_as_local).map(SaveSlot::from)
                }
                _ => None,
            });
        let g = l.games.get(game).ok_or_else(|| CoreError::Save {
            code: fail::INVALID.into(),
            reason: format!("jogo sem backup: {game}"),
        })?;
        let sg = self.save_game_for(game, g.game_id, g.save_path.as_deref(), preferred_row);
        let r = self.ask_save(
            Request::SaveRestore {
                game: sg.clone(),
                slot: slot.to_owned(),
            },
            true,
        )?;
        let (returned, steam_back) = match r {
            Reply::SaveJob {
                state: SaveState::Done { slot, steam_back, .. },
                ..
            } => (slot.map(SaveSlot::from), steam_back),
            _ => (None, Vec::new()),
        };
        let has_returned = returned.is_some();
        let before = returned
            .or(same)
            .unwrap_or_else(|| SaveSlot {
                name: slot.to_owned(),
                at: self.clock.now().max(0) as u64,
                pc: l.pc.clone(),
                size: 0,
                before_restore: true,
                same_as_local: false,
                label: None,
                pinned: false,
            });
        if has_returned {
            let _ = self.update_local(|x| {
                if let Some(g) = x.games.get_mut(game) {
                    counted(g, &before);
                }
            });
        }
        self.ensure_enabled(game, SaveTarget::Game(sg))?;
        Ok(SaveRestoreOut { before, steam_back })
    }

    pub fn set_slot(&self, game: &str, slot: &str, patch: SetSlotPatch) -> Result<(), CoreError> {
        let label = match patch.label {
            None => None,
            Some(None) => Some(String::new()),
            Some(Some(s)) => Some(s),
        };
        self.ask_save(
            Request::SaveSlotEdit {
                game: game.to_owned(),
                slot: slot.to_owned(),
                label,
                pinned: patch.pinned,
            },
            true,
        )?;
        Ok(())
    }

    pub fn sync(&self, game: &str) -> Result<SaveSyncAnswer, CoreError> {
        self.sync_for_row(game, None)
    }

    fn sync_for_row(
        &self,
        game: &str,
        preferred_row: Option<i64>,
    ) -> Result<SaveSyncAnswer, CoreError> {
        let l = self.load_local();
        let target = self.game_target(&l, game, preferred_row)?;
        let r = self.ask_save(
            Request::SaveSync {
                target: target.clone(),
            },
            true,
        )?;
        match r {
            Reply::SaveJob {
                state: SaveState::Ask { local_changed, slot },
                ..
            } => Ok(SaveSyncAnswer::Ask {
                local_changed_at: local_changed,
                slot: SaveSlot::from(slot),
            }),
            Reply::SaveJob {
                state: SaveState::Done { slot, .. },
                ..
            } => {
                self.ensure_enabled(game, target)?;
                let Some(raw) = slot else {
                    return Ok(SaveSyncAnswer::UpToDate);
                };
                let slot = SaveSlot::from(raw);
                let _ = self.update_local(|x| {
                    if let Some(g) = x.games.get_mut(game) {
                        g.last = Some(SaveStamp {
                            at: slot.at,
                            pc: slot.pc.clone(),
                        });
                    }
                });
                Ok(SaveSyncAnswer::Downloaded { slot })
            }
            _ => {
                self.ensure_enabled(game, target)?;
                Ok(SaveSyncAnswer::UpToDate)
            }
        }
    }

    pub fn download(&self, game: &str, slot: &str, dest: &str) -> Result<String, CoreError> {
        let r = self.ask_save(
            Request::SaveDownload {
                game: game.to_owned(),
                slot: slot.to_owned(),
                dest: dest.to_owned(),
            },
            true,
        )?;
        Ok(match r {
            Reply::SaveJob {
                state: SaveState::Done { path: Some(p), .. },
                ..
            } => p,
            _ => String::new(),
        })
    }

    pub fn set_config(&self, patch: SetConfigPatch) -> Result<Vec<String>, CoreError> {
        if let Some(sync) = patch.sync_before_launch {
            self.update_local(|l| l.sync_before_launch = sync)?;
        }
        if let Some(pc) = patch.pc {
            let r = self.ask_save(
                Request::SaveConfig {
                    target: None,
                    on: None,
                    keep: None,
                    steam_mode: None,
                    pc: Some(pc.clone()),
                },
                true,
            )?;
            let next_pc = match &r {
                Reply::SaveConfig { pc: p, .. } if !p.is_empty() => p.clone(),
                _ => pc,
            };
            self.update_local(|l| l.pc = next_pc)?;
        }
        if let Some(keep) = patch.keep_default {
            let r = self.ask_save(
                Request::SaveConfig {
                    target: None,
                    on: None,
                    keep: Some(keep),
                    steam_mode: None,
                    pc: None,
                },
                true,
            )?;
            self.finish(&r, false)?;
        }
        let Some(steam_mode) = patch.steam_mode else {
            return Ok(Vec::new());
        };
        let r = self.ask_save(
            Request::SaveConfig {
                target: None,
                on: None,
                keep: None,
                steam_mode: Some(steam_mode.to_wire()),
                pc: None,
            },
            true,
        )?;
        self.finish(&r, true)?;
        Ok(match r {
            Reply::SaveConfig { steam_back, .. } => steam_back,
            _ => Vec::new(),
        })
    }

    pub fn enable(&self, n: EnableSaveInput) -> Result<(), CoreError> {
        let sg = self.save_game_for(&n.name, n.game_id, n.save_path.as_deref(), None);
        if n.save_path.is_some() {
            self.turn_on(SaveTarget::Game(sg), false)?;
        }
        self.update_local(|l| {
            mark_dismissed(l, &n.name, false);
            let prev = l.games.get(&n.name).cloned();
            l.games.insert(
                n.name.clone(),
                LocalGame {
                    game_id: n.game_id,
                    source: n.source,
                    from_pcgw: n.save_path.is_some(),
                    save_path: n.save_path,
                    last: prev.as_ref().and_then(|p| p.last.clone()),
                    slot_count: prev.as_ref().map_or(0, |p| p.slot_count),
                    drive_bytes: prev.as_ref().map_or(0, |p| p.drive_bytes),
                    off_at: None,
                    needs_enable: false,
                },
            );
        })
    }

    pub fn set_game(&self, game: &str, patch: SetGamePatch) -> Result<Vec<String>, CoreError> {
        let l = self.load_local();
        let mut g = l
            .games
            .get(game)
            .cloned()
            .ok_or_else(|| CoreError::Save {
                code: fail::INVALID.into(),
                reason: format!("jogo sem backup: {game}"),
            })?;
        if let Some(path) = &patch.save_path {
            g.save_path = Some(path.clone());
            g.from_pcgw = false;
        }
        let target = SaveTarget::Game(self.save_game_for(
            game,
            g.game_id,
            g.save_path.as_deref(),
            None,
        ));
        if patch.on == Some(false) {
            let r = self.ask_save(
                Request::SaveConfig {
                    target: Some(target),
                    on: Some(false),
                    keep: None,
                    steam_mode: None,
                    pc: None,
                },
                true,
            )?;
            let back = match &r {
                Reply::SaveConfig { steam_back, .. } => steam_back.clone(),
                _ => Vec::new(),
            };
            self.finish(&r, true)?;
            self.update_local(|x| {
                mark_dismissed(x, game, true);
                x.games.remove(game);
            })?;
            return Ok(back);
        }
        if patch.on == Some(true) {
            self.update_local(|x| mark_dismissed(x, game, false))?;
        }
        if patch.save_path.is_some() || patch.on == Some(true) {
            self.turn_on(target.clone(), false)?;
            let _ = self.update_local(|x| {
                if let Some(lg) = x.games.get_mut(game) {
                    lg.needs_enable = false;
                }
            });
        } else if g.save_path.is_some() {
            self.ensure_enabled(game, target.clone())?;
        }
        if let Some(path) = patch.save_path {
            self.update_local(|x| {
                if let Some(lg) = x.games.get_mut(game) {
                    lg.save_path = Some(path);
                    lg.from_pcgw = false;
                }
            })?;
        }
        if let Some(keep) = patch.keep {
            let r = self.ask_save(
                Request::SaveConfig {
                    target: Some(target.clone()),
                    on: None,
                    keep: Some(keep.unwrap_or(0)),
                    steam_mode: None,
                    pc: None,
                },
                true,
            )?;
            self.finish(&r, false)?;
        }
        let mut back = Vec::new();
        if let Some(steam_mode) = patch.steam_mode {
            let wire = match steam_mode {
                None => WireSteamMode::General,
                Some(m) => m.to_wire(),
            };
            let r = self.ask_save(
                Request::SaveConfig {
                    target: Some(target),
                    on: None,
                    keep: None,
                    steam_mode: Some(wire),
                    pc: None,
                },
                true,
            )?;
            if let Reply::SaveConfig { steam_back, .. } = &r {
                back = steam_back.clone();
            }
            self.finish(&r, true)?;
        }
        Ok(back)
    }

    pub fn set_emulator(&self, id: &str, mut patch: SetEmulatorPatch) -> Result<(), CoreError> {
        if patch.saves == Some(true) || patch.states == Some(true) {
            let cur_dir = patch.dir.as_ref().and_then(|d| d.clone()).or_else(|| {
                self.load_local()
                    .emus
                    .get(id)
                    .and_then(|e| e.dir.clone())
            });
            let dirs = emulator_save_dirs_of(&self.db, id, cur_dir.as_deref())?;
            if dirs.saves.is_none() {
                patch.saves = patch.saves.map(|_| false);
                patch.states = Some(false);
            } else if dirs.states.is_none() {
                patch.states = Some(false);
            }
        }
        let (has_any, was_on, now_on) = self.update_local(|l| {
            let has_any = patch.saves.is_some() || patch.states.is_some() || patch.dir.is_some();
            let was_on = l.emus.get(id).and_then(|e| e.saves).unwrap_or(false);
            let e = l.emus.entry(id.to_owned()).or_default();
            if let Some(s) = patch.saves {
                e.saves = Some(s);
            }
            if let Some(s) = patch.states {
                e.states = s;
            }
            if let Some(d) = patch.dir {
                e.dir = d;
            }
            let now_on = e.saves.unwrap_or(false);
            (has_any, was_on, now_on)
        })?;
        if !has_any || (!was_on && !now_on) {
            return Ok(());
        }
        let l = self.load_local();
        let emu_target = self.emu_target(&l, id)?;
        let r = self.ask_save(
            Request::SaveConfig {
                target: Some(emu_target),
                on: Some(now_on),
                keep: None,
                steam_mode: None,
                pc: None,
            },
            true,
        )?;
        self.finish(&r, false)
    }

    pub fn backup_emulator(&self, id: &str) -> Result<(), CoreError> {
        let l = self.load_local();
        let r = self.with_emu_target(&l, id, false, |target| {
            self.ask_save(Request::SaveBackup { target }, true)
        })?;
        let state_from = match r {
            Reply::SaveJob {
                state: SaveState::Done { state_from, .. },
                ..
            } => state_from,
            _ => None,
        };
        let ts = self.clock.now().max(0) as u64;
        self.update_local(|x| {
            if let Some(e) = x.emus.get_mut(id) {
                e.last = Some(SaveStamp {
                    at: ts,
                    pc: x.pc.clone(),
                });
                if let Some(sf) = state_from {
                    e.state_from = Some(SaveStateFrom {
                        pc: sf.pc,
                        version: sf.version,
                    });
                }
            }
        })
    }

    pub fn sync_emulator(&self, id: &str) -> Result<(), CoreError> {
        let l = self.load_local();
        let r = self.with_emu_target(&l, id, true, |target| {
            self.ask_save(Request::SaveSync { target }, true)
        })?;
        let state_from = match r {
            Reply::SaveJob {
                state: SaveState::Done { state_from, .. },
                ..
            } => state_from,
            _ => None,
        };
        if let Some(sf) = state_from {
            self.update_local(|x| {
                if let Some(e) = x.emus.get_mut(id) {
                    e.state_from = Some(SaveStateFrom {
                        pc: sf.pc,
                        version: sf.version,
                    });
                }
            })?;
        }
        Ok(())
    }

    /// Para o Dolphin apontando para a pasta `User`, prepara uma cópia temporária só com `GC` e
    /// `Wii\title` filtrados para o Prisma não varrer `Cache`/`Load`/`StateSaves`/`00000001`/`content`.
    fn with_emu_target<R>(
        &self,
        l: &Local,
        preset: &str,
        sync_back: bool,
        run: impl FnOnce(SaveTarget) -> Result<R, CoreError>,
    ) -> Result<R, CoreError> {
        let target = self.emu_target(l, preset)?;
        let SaveTarget::Emulator(mut emu) = target else {
            return run(target);
        };
        if preset != "dolphin" || emu.saves.is_empty() {
            return run(SaveTarget::Emulator(emu));
        }
        let custom = l
            .emus
            .get(preset)
            .and_then(|x| x.dir.as_deref())
            .is_some_and(|d| !d.trim().is_empty());
        let user_dir = PathBuf::from(&emu.saves);
        if custom && !emulators::saves::is_dolphin_user_dir(&user_dir) {
            return run(SaveTarget::Emulator(emu));
        }
        let stage = StageDir::new()?;
        let baseline = stage_dolphin_saves(&user_dir, stage.path())?;
        emu.saves = stage.path().to_string_lossy().into_owned();
        let res = run(SaveTarget::Emulator(emu))?;
        if sync_back {
            sync_dolphin_back(stage.path(), &user_dir, &baseline)?;
        }
        Ok(res)
    }

    pub fn open_prisma(&self) -> Result<(), CoreError> {
        let st = self.prisma_status();
        if !self.backup_disabled.load(Ordering::Relaxed)
            && st.connected
            && st.has(cap::PAGE_BACKUP)
            && let Some(bridge) = &self.prisma
        {
            return bridge
                .open_page(prisma_link::Page::Backup)
                .map_err(CoreError::Prisma);
        }
        let exe = prisma_exe_of(self.registry.as_ref())
            .ok_or(CoreError::Prisma(PrismaError::Unavailable))?;
        std::process::Command::new(exe)
            .arg("--page=backup")
            .spawn()
            .map_err(CoreError::Io)?;
        Ok(())
    }

    pub fn open_folder(&self, game: &str) -> Result<(), CoreError> {
        let l = self.load_local();
        let g = l.games.get(game).ok_or_else(|| CoreError::Save {
            code: fail::INVALID.into(),
            reason: format!("jogo sem backup: {game}"),
        })?;
        let Some(save_path) = &g.save_path else {
            return Err(CoreError::Save {
                code: fail::NOT_FOUND.into(),
                reason: fail::NOT_FOUND.into(),
            });
        };
        let (install_dir, _) = self.save_game_for(game, g.game_id, Some(save_path), None).install_dir_and_appid();
        let full = crate::expand_save_path(save_path, &install_dir, |k| std::env::var(k).ok());
        let dir = full
            .ancestors()
            .filter(|p| p.parent().is_some())
            .find(|p| p.is_dir())
            .ok_or_else(|| {
                CoreError::Io(std::io::Error::new(
                    std::io::ErrorKind::NotFound,
                    save_path.clone(),
                ))
            })?;
        std::process::Command::new("explorer")
            .arg(dir)
            .spawn()
            .map_err(CoreError::Io)?;
        Ok(())
    }

    /// Acha o jogo no backup pertencente a qualquer loja da entrada (`entry_rows`), ou pelo nome.
    fn match_game_for_rows(&self, l: &Local, rows: &[Game]) -> Option<(String, LocalGame)> {
        for r in rows {
            if let Some((name, lg)) = l.games.iter().find(|(_, g)| g.game_id == Some(r.id)) {
                return Some((name.clone(), lg.clone()));
            }
        }
        for r in rows {
            let want = normalize_name(&r.name);
            if let Some((name, lg)) = l.games.iter().find(|(k, _)| normalize_name(k) == want) {
                return Some((name.clone(), lg.clone()));
            }
        }
        None
    }

    /// Emulador ativo com backup de saves para este `LaunchSpec`, se for jogo de emulador.
    fn match_emu_for_spec(&self, l: &Local, spec: &LaunchSpec) -> Option<String> {
        let LaunchSpec::Emulator {
            profile, platform, ..
        } = spec
        else {
            return None;
        };
        let emus = emulators::Emulators::list(&self.db).ok()?;
        let defaults = emulators::defaults(&self.db).ok()?;
        let wanted = (*profile).or_else(|| defaults.get(platform).copied())?;
        let emu = emus
            .iter()
            .find(|e| e.profiles.iter().any(|p| p.id == Some(wanted)))?;
        let preset = emu.preset.as_deref()?;
        if l.emus.get(preset).and_then(|x| x.saves) == Some(true) {
            return Some(preset.to_owned());
        }
        None
    }

    fn emu_view(&self, l: &Local, preset: &str) -> SaveEmulatorView {
        let e = l.emus.get(preset);
        let dirs =
            emulator_save_dirs_of(&self.db, preset, e.and_then(|x| x.dir.as_deref())).unwrap_or_default();
        let has_states = dirs.states.is_some();
        SaveEmulatorView {
            id: preset.to_owned(),
            name: emu_drive_name(preset).to_owned(),
            version: dirs.version,
            saves: e.and_then(|x| x.saves),
            states: e.is_some_and(|x| x.states) && has_states,
            has_states,
            dir: e
                .and_then(|x| x.dir.clone())
                .or(dirs.saves)
                .unwrap_or_default(),
            last: e.and_then(|x| x.last.clone()),
            state_from: e.and_then(|x| x.state_from.clone()),
            files: dirs.files,
        }
    }

    /// Modo efetivo da Steam no lançamento: no modo `Together` numa loja Steam, a Steam sincroniza
    /// antes de abrir (`SaveSync` não roda). Em lojas fora da Steam, ou em `LauncherOnly`, sincroniza.
    fn should_sync_pc_before_launch(
        &self,
        l: &Local,
        launched: &Game,
        rows: &[Game],
        save_name: &str,
        save_game: &LocalGame,
    ) -> bool {
        if !l.sync_before_launch || save_game.save_path.is_none() {
            return false;
        }
        let is_steam_launch = launched.source == SourceId::Steam
            || (rows.len() == 1 && save_game.source == "Steam");
        if !is_steam_launch {
            return true;
        }
        let target = SaveTarget::Game(self.save_game_for(
            save_name,
            save_game.game_id,
            save_game.save_path.as_deref(),
            Some(launched.id),
        ));
        let per_game = self
            .ask_save(
                Request::SaveConfig {
                    target: Some(target),
                    on: None,
                    keep: None,
                    steam_mode: None,
                    pc: None,
                },
                true,
            )
            .ok()
            .and_then(|r| match r {
                Reply::SaveConfig { steam_mode, .. } => steam_mode.map(SteamMode::from_wire),
                _ => None,
            });
        per_game.unwrap_or(l.steam_mode) != SteamMode::Together
    }

    /// Sincronia pré-lançamento para UI, bandeja e atalho a frio (`Core::launch_game`).
    pub fn prepare_launch(
        &self,
        launched: &Game,
        spec: &LaunchSpec,
        keep: Option<&SaveKeep>,
    ) -> Result<(Result<LaunchSaveNotices, SaveConflict>, CloseBackup), CoreError> {
        let l = self.load_local();
        let rows = entry_rows(&self.db, launched.id)?;
        let display_name = rows
            .first()
            .map_or_else(|| launched.name.clone(), |r| r.name.clone());
        let matched_game = self.match_game_for_rows(&l, &rows);
        let matched_emu = self.match_emu_for_spec(&l, spec);
        let close_backup = CloseBackup {
            game: matched_game
                .as_ref()
                .filter(|(_, g)| g.save_path.is_some())
                .map(|(n, _)| n.clone()),
            emu: matched_emu.clone(),
        };

        let mut notices = LaunchSaveNotices::default();

        if let Some(choice) = keep {
            match choice {
                SaveKeep::Local { game } => {
                    notices.sync_ran = true;
                    if let Err(e) = self.backup_for_row(game, Some(launched.id)) {
                        notices.warnings.push(warning_of(&e));
                    }
                }
                SaveKeep::Remote { game, slot } => {
                    // Falha no restore do outro PC aborta: não abre o jogo com o save errado.
                    notices.sync_ran = true;
                    self.restore_for_row(game, slot, Some(launched.id))?;
                }
            }
        } else if let Some((save_name, sg)) = &matched_game
            && self.should_sync_pc_before_launch(&l, launched, &rows, save_name, sg)
        {
            notices.sync_ran = true;
            match self.sync_for_row(save_name, Some(launched.id)) {
                Ok(SaveSyncAnswer::UpToDate) => {}
                Ok(SaveSyncAnswer::Downloaded { slot }) => {
                    notices.downloaded_from = Some(slot.pc);
                }
                Ok(SaveSyncAnswer::Ask {
                    local_changed_at,
                    slot,
                }) => {
                    return Ok((
                        Err(SaveConflict {
                            game_id: launched.id,
                            game_name: save_name.clone(),
                            display_name,
                            local_changed_at,
                            slot,
                        }),
                        close_backup,
                    ));
                }
                Err(e) => {
                    notices.warnings.push(warning_of(&e));
                }
            }
        }

        if let Some(emu_id) = &matched_emu {
            if l.sync_before_launch {
                notices.sync_ran = true;
                if let Err(e) = self.sync_emulator(emu_id) {
                    notices.warnings.push(warning_of(&e));
                }
            }
            let updated = self.load_local();
            notices.emu_state = Some(self.emu_view(&updated, emu_id));
        }

        Ok((Ok(notices), close_backup))
    }

    /// Resolve o alvo do backup ao fechar quando a sessão terminou fora da memória (`openedOutside`),
    /// considerando TODAS as lojas de entradas agrupadas (`entry_rows`).
    pub fn opened_outside_target(&self, game_id: i64) -> Option<CloseBackup> {
        let l = self.load_local();
        let has_pc = !l.games.is_empty();
        let has_emu = l.emus.values().any(|e| e.saves == Some(true));
        if !has_pc && !has_emu {
            return None;
        }
        let rows = entry_rows(&self.db, game_id).ok()?;
        let game = self
            .match_game_for_rows(&l, &rows)
            .filter(|(_, g)| g.save_path.is_some())
            .map(|(n, _)| n);
        let emu = rows
            .iter()
            .find_map(|r| self.match_emu_for_spec(&l, &r.launch));
        let out = CloseBackup { game, emu };
        (!out.is_empty()).then_some(out)
    }

    pub fn enqueue_close_backup(
        &self,
        game_id: i64,
        precomputed: Option<CloseBackup>,
        tx: &mpsc::Sender<(i64, Option<CloseBackup>)>,
    ) {
        let _ = tx.send((game_id, precomputed));
    }

    /// Executa o backup pós-sessão (lançado pelo Launcher ou `openedOutside`), emitindo eventos de atualização/erro.
    pub fn run_close_backup(&self, game_id: i64, precomputed: Option<CloseBackup>) {
        let Some(target) = precomputed.or_else(|| self.opened_outside_target(game_id)) else {
            return;
        };
        if target.is_empty() {
            return;
        }
        if let Some(name) = &target.game
            && let Err(e) = self.backup_for_row(name, Some(game_id))
        {
            let w = warning_of(&e);
            (self.sink)(CoreEvent::SavesBackupFailed {
                code: w.code,
                reason: w.reason,
            });
        }
        if let Some(emu) = &target.emu
            && let Err(e) = self.backup_emulator(emu)
        {
            let w = warning_of(&e);
            (self.sink)(CoreEvent::SavesBackupFailed {
                code: w.code,
                reason: w.reason,
            });
        }
        (self.sink)(CoreEvent::SavesChanged);
    }
}

trait WireGameExt {
    fn install_dir_and_appid(&self) -> (String, u32);
}

impl WireGameExt for WireGame {
    fn install_dir_and_appid(&self) -> (String, u32) {
        (self.install_dir.clone(), self.steam_appid)
    }
}

fn warning_of(e: &CoreError) -> SaveWarning {
    match e {
        CoreError::Save { code, reason } => SaveWarning {
            code: code.clone(),
            reason: reason.clone(),
        },
        other => SaveWarning {
            code: other.code().to_owned(),
            reason: other.to_string(),
        },
    }
}

fn counted(g: &mut LocalGame, s: &SaveSlot) {
    g.last = Some(SaveStamp {
        at: s.at,
        pc: s.pc.clone(),
    });
    if !s.before_restore && !s.pinned {
        g.slot_count += 1;
    }
    g.drive_bytes += s.size;
}

fn summarize_slots(slots: &[SaveSlot]) -> (Option<SaveStamp>, usize, u64) {
    let newest = slots.iter().find(|s| !s.before_restore).or_else(|| slots.first());
    let last = newest.map(|s| SaveStamp {
        at: s.at,
        pc: s.pc.clone(),
    });
    let count = slots
        .iter()
        .filter(|s| !s.before_restore && !s.pinned)
        .count();
    let bytes = slots.iter().map(|s| s.size).sum();
    (last, count, bytes)
}

fn mark_dismissed(l: &mut Local, name: &str, on: bool) {
    let key = normalize_name(name);
    l.dismissed_games
        .retain(|x| normalize_name(x) != key);
    if on {
        l.dismissed_games.push(name.to_owned());
    }
}

type FileStamp = (u64, std::time::SystemTime);

struct StageDir(PathBuf);

impl StageDir {
    fn new() -> Result<Self, CoreError> {
        static SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let id = SEQ.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("prisma-dolphin-stage-{}-{id}", std::process::id()));
        if dir.exists() {
            let _ = std::fs::remove_dir_all(&dir);
        }
        std::fs::create_dir_all(&dir).map_err(CoreError::Io)?;
        Ok(Self(dir))
    }

    fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for StageDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn stage_dolphin_saves(user_dir: &Path, stage_dir: &Path) -> Result<HashMap<PathBuf, FileStamp>, CoreError> {
    let mut baseline = HashMap::new();
    for rel in emulators::saves::collect_dolphin_saves(user_dir) {
        let src = user_dir.join(&rel);
        let Ok(meta) = std::fs::symlink_metadata(&src) else { continue };
        if !meta.is_file() {
            continue;
        }
        let Ok(mtime) = meta.modified() else { continue };
        let dst = stage_dir.join(&rel);
        if let Some(p) = dst.parent() {
            std::fs::create_dir_all(p).map_err(CoreError::Io)?;
        }
        std::fs::copy(&src, &dst).map_err(CoreError::Io)?;
        if let Ok(f) = std::fs::File::options().write(true).open(&dst) {
            let _ = f.set_modified(mtime);
        }
        baseline.insert(rel, (meta.len(), mtime));
    }
    Ok(baseline)
}

fn has_reparse_ancestor(root: &Path, rel: &Path) -> bool {
    if emulators::saves::is_existing_reparse_or_symlink(root) {
        return true;
    }
    let mut cur = root.to_path_buf();
    for c in rel.components() {
        cur.push(c);
        if emulators::saves::is_existing_reparse_or_symlink(&cur) {
            return true;
        }
    }
    false
}

fn sync_dolphin_back(
    stage_dir: &Path,
    user_dir: &Path,
    baseline: &HashMap<PathBuf, FileStamp>,
) -> Result<(), CoreError> {
    for rel in emulators::saves::collect_dolphin_saves(stage_dir) {
        let src = stage_dir.join(&rel);
        let Ok(meta) = std::fs::symlink_metadata(&src) else { continue };
        let Ok(mtime) = meta.modified() else { continue };
        if baseline.get(&rel) == Some(&(meta.len(), mtime)) {
            continue;
        }
        if has_reparse_ancestor(user_dir, &rel) {
            continue;
        }
        let dst = user_dir.join(&rel);
        if let Some(p) = dst.parent() {
            std::fs::create_dir_all(p).map_err(CoreError::Io)?;
        }
        let tmp = dst.with_extension("prisma-sync.tmp");
        std::fs::copy(&src, &tmp).map_err(CoreError::Io)?;
        if let Ok(f) = std::fs::File::options().write(true).open(&tmp) {
            let _ = f.set_modified(mtime);
        }
        std::fs::rename(&tmp, &dst).map_err(|e| {
            let _ = std::fs::remove_file(&tmp);
            CoreError::Io(e)
        })?;
    }
    Ok(())
}
