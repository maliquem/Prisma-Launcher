use std::fs;
use std::io::{self, Cursor};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use launcher_core::sys::autostart::{self, Autostart, AutostartState};
use launcher_core::sys::install::{APP_NAME, InstallDirs, InstallSystem, UNINSTALL_KEY, UninstallEntry};
use serde::{Deserialize, Serialize};
use zip::ZipArchive;

pub const PAYLOAD_BYTES: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/payload.zip"));
pub const TARGET_VERSION: &str = env!("PRISMA_SETUP_RESOLVED_VERSION");
pub const EXE_NAME: &str = "Prisma Launcher.exe";
const FALLBACK_REQUIRED_BYTES: u64 = 142 * 1024 * 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SetupMode {
    Install,
    Update,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupState {
    pub mode: SetupMode,
    pub current_version: Option<String>,
    pub target_version: String,
    pub default_dir: String,
    pub free_bytes: Option<u64>,
    pub required_bytes: u64,
    pub payload_bytes: u64,
    pub is_dark: bool,
    pub lang: &'static str,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallOptions {
    pub target_dir: String,
    pub desktop: bool,
    pub start_menu: bool,
    pub autostart: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressEvent {
    pub step_index: usize,
    pub percent: u8,
    pub log_line: String,
    pub log_tone: &'static str,
    pub can_cancel: bool,
    pub done: bool,
    pub cancelled: bool,
    pub error: Option<String>,
    pub installed_dir: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DetectedInstall {
    pub mode: SetupMode,
    pub current_version: Option<String>,
    pub dir: PathBuf,
}

/// Pure detection logic (separated from registry/env lookups for unit tests).
pub fn detect_from_candidates(
    reg_install: Option<(PathBuf, Option<String>)>,
    legacy_reg_version: Option<String>,
    default_programs_dir: &Path,
    legacy_nsis_dir: &Path,
) -> DetectedInstall {
    if let Some((dir, version)) = reg_install
        && dir.join(EXE_NAME).is_file()
    {
        return DetectedInstall {
            mode: SetupMode::Update,
            current_version: version,
            dir,
        };
    }

    if default_programs_dir.join(EXE_NAME).is_file() {
        return DetectedInstall {
            mode: SetupMode::Update,
            current_version: None,
            dir: default_programs_dir.to_path_buf(),
        };
    }

    if legacy_nsis_dir.join(EXE_NAME).is_file() {
        return DetectedInstall {
            mode: SetupMode::Update,
            current_version: legacy_reg_version,
            dir: legacy_nsis_dir.to_path_buf(),
        };
    }

    DetectedInstall {
        mode: SetupMode::Install,
        current_version: None,
        dir: default_programs_dir.to_path_buf(),
    }
}

pub fn default_install_dirs(target_dir: &Path) -> io::Result<InstallDirs> {
    let missing = || io::Error::other("Windows user folder not found");
    Ok(InstallDirs {
        programs: target_dir.to_path_buf(),
        start_menu: dirs::data_dir()
            .ok_or_else(missing)?
            .join(r"Microsoft\Windows\Start Menu\Programs"),
        desktop: dirs::desktop_dir().ok_or_else(missing)?,
    })
}

pub fn detect_environment() -> SetupState {
    let local_app_data = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from(r"C:\Users\Public\AppData\Local"));
    let default_programs_dir = local_app_data.join("Programs").join(APP_NAME);
    let legacy_nsis_dir = local_app_data.join(APP_NAME);

    let reg_install = read_uninstall_registry(UNINSTALL_KEY);
    let legacy_version = read_uninstall_registry(r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Prisma Launcher")
        .and_then(|(_, v)| v);

    let detected = detect_from_candidates(reg_install, legacy_version, &default_programs_dir, &legacy_nsis_dir);
    let required_bytes = payload_required_bytes(PAYLOAD_BYTES);
    let free_bytes = free_space(&detected.dir);

    SetupState {
        mode: detected.mode,
        current_version: detected.current_version,
        target_version: TARGET_VERSION.to_string(),
        default_dir: detected.dir.to_string_lossy().into_owned(),
        free_bytes,
        required_bytes,
        payload_bytes: PAYLOAD_BYTES.len() as u64,
        is_dark: is_dark_theme(),
        lang: detect_lang(),
    }
}

pub fn detect_lang() -> &'static str {
    if launcher_core::sys::locale::is_portuguese() {
        "pt-BR"
    } else {
        "en"
    }
}

pub fn free_space(dir: &Path) -> Option<u64> {
    launcher_core::sys::size::free_space(dir)
}

pub fn payload_required_bytes(payload: &[u8]) -> u64 {
    if payload.is_empty() {
        return FALLBACK_REQUIRED_BYTES;
    }
    let Ok(mut archive) = ZipArchive::new(Cursor::new(payload)) else {
        return FALLBACK_REQUIRED_BYTES;
    };
    let mut total = 0u64;
    for i in 0..archive.len() {
        if let Ok(file) = archive.by_index(i) {
            total = total.saturating_add(file.size());
        }
    }
    if total == 0 { FALLBACK_REQUIRED_BYTES } else { total }
}

/// Validates that `dir` is non-empty, absolute, and writable (by probing the nearest existing ancestor).
pub fn validate_target_dir(dir: &Path) -> Result<(), String> {
    let raw = dir.to_string_lossy();
    if raw.trim().is_empty() {
        return Err("Pasta de destino vazia.".to_string());
    }
    if !dir.is_absolute() {
        return Err("Informe um caminho absoluto.".to_string());
    }

    let probe_parent = dir
        .ancestors()
        .find(|p| p.is_dir())
        .ok_or_else(|| "Unidade ou pasta raiz não encontrada.".to_string())?;

    static PROBE_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let seq = PROBE_SEQ.fetch_add(1, Ordering::Relaxed);
    let probe = probe_parent.join(format!(".prisma-setup-probe-{}-{seq}", std::process::id()));
    fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .open(&probe)
        .map_err(|e| format!("Sem permissão de escrita em {}: {e}", probe_parent.display()))?;
    let _ = fs::remove_file(&probe);
    Ok(())
}

/// Atomically extracts a ZIP payload into `target_dir`, rejecting any Zip Slip paths before writing.
/// Never removes pre-existing user files in `target_dir`.
pub fn extract_payload_atomic<F>(
    payload: &[u8],
    target_dir: &Path,
    cancel: &AtomicBool,
    mut on_entry: F,
) -> Result<usize, String>
where
    F: FnMut(usize, usize, &str),
{
    if payload.is_empty() {
        return Err("Pacote de instalação vazio (build sem PRISMA_SETUP_PAYLOAD).".to_string());
    }

    let mut archive = ZipArchive::new(Cursor::new(payload))
        .map_err(|e| format!("Pacote ZIP inválido: {e}"))?;

    let total = archive.len();
    if total == 0 {
        return Err("Pacote ZIP sem arquivos.".to_string());
    }

    // Pass 1: validate every entry path against Zip Slip before touching the filesystem.
    for i in 0..total {
        let entry = archive
            .by_index(i)
            .map_err(|e| format!("Falha ao ler entrada #{i} do pacote: {e}"))?;
        if entry.enclosed_name().is_none() {
            let name = entry.name().map(|n| n.into_owned()).unwrap_or_else(|_| format!("#{i}"));
            return Err(format!("Caminho inseguro no pacote (Zip Slip): {name}"));
        }
    }

    fs::create_dir_all(target_dir)
        .map_err(|e| format!("Não foi possível criar {}: {e}", target_dir.display()))?;

    // Pass 2: extract each entry atomically via `.prisma-tmp` + rename.
    let mut extracted = 0usize;
    for i in 0..total {
        if cancel.load(Ordering::Relaxed) {
            return Err("__CANCELLED__".to_string());
        }

        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("Falha ao abrir entrada #{i}: {e}"))?;
        let rel = entry.enclosed_name().ok_or_else(|| {
            let name = entry.name().map(|n| n.into_owned()).unwrap_or_else(|_| format!("#{i}"));
            format!("Caminho inseguro no pacote: {name}")
        })?;
        let dest = target_dir.join(&rel);
        let rel_display = rel.to_string_lossy().into_owned();

        if entry.is_dir() {
            fs::create_dir_all(&dest)
                .map_err(|e| format!("Falha ao criar subpasta {}: {e}", dest.display()))?;
            on_entry(i + 1, total, &rel_display);
            continue;
        }

        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Falha ao criar pasta {}: {e}", parent.display()))?;
        }

        let tmp = tmp_path_for(&dest);
        let copy_res = (|| -> io::Result<()> {
            let mut out = fs::File::create(&tmp)?;
            io::copy(&mut entry, &mut out)?;
            out.sync_data()?;
            Ok(())
        })();

        if let Err(e) = copy_res {
            let _ = fs::remove_file(&tmp);
            return Err(format!("Falha ao gravar {}: {e}", dest.display()));
        }

        if cancel.load(Ordering::Relaxed) {
            let _ = fs::remove_file(&tmp);
            return Err("__CANCELLED__".to_string());
        }

        if let Err(e) = fs::rename(&tmp, &dest) {
            let _ = fs::remove_file(&tmp);
            return Err(format!("Falha ao substituir {}: {e}", dest.display()));
        }

        extracted += 1;
        on_entry(i + 1, total, &rel_display);
    }

    Ok(extracted)
}

fn tmp_path_for(dest: &Path) -> PathBuf {
    let mut name = dest.file_name().unwrap_or_default().to_os_string();
    name.push(".prisma-tmp");
    dest.with_file_name(name)
}

/// Runs the complete install or update workflow, emitting live `ProgressEvent`s.
#[allow(clippy::too_many_arguments)]
pub fn run_setup<F>(
    opts: &InstallOptions,
    mode: SetupMode,
    payload: &[u8],
    target_version: &str,
    dirs: &InstallDirs,
    install_sys: &dyn InstallSystem,
    autostart_sys: &dyn Autostart,
    cancel: &AtomicBool,
    mut emit: F,
) where
    F: FnMut(ProgressEvent),
{
    let target_dir = PathBuf::from(&opts.target_dir);

    let send_cancel = |emit: &mut F, step: usize, pct: u8| {
        emit(ProgressEvent {
            step_index: step,
            percent: pct,
            log_line: "[cancel] operação cancelada com segurança.".to_string(),
            log_tone: "cur",
            can_cancel: false,
            done: false,
            cancelled: true,
            error: None,
            installed_dir: None,
        });
    };

    let send_err = |emit: &mut F, step: usize, pct: u8, msg: String| {
        emit(ProgressEvent {
            step_index: step,
            percent: pct,
            log_line: format!("[erro] {msg}"),
            log_tone: "err",
            can_cancel: false,
            done: false,
            cancelled: false,
            error: Some(msg),
            installed_dir: None,
        });
    };

    // Step 0: Validate directory (and close running launcher on update).
    emit(ProgressEvent {
        step_index: 0,
        percent: 8,
        log_line: format!("[init] verificando pasta {}", target_dir.display()),
        log_tone: "cur",
        can_cancel: true,
        done: false,
        cancelled: false,
        error: None,
        installed_dir: None,
    });

    if let Err(e) = validate_target_dir(&target_dir) {
        send_err(&mut emit, 0, 8, e);
        return;
    }

    if cancel.load(Ordering::Relaxed) {
        send_cancel(&mut emit, 0, 10);
        return;
    }

    if mode == SetupMode::Update {
        emit(ProgressEvent {
            step_index: 0,
            percent: 15,
            log_line: format!("[ipc] encerrando instância em execução de {EXE_NAME}..."),
            log_tone: "cur",
            can_cancel: true,
            done: false,
            cancelled: false,
            error: None,
            installed_dir: None,
        });
        let (closed, still_running) = close_running_launcher(EXE_NAME, Duration::from_secs(6));
        if still_running > 0 {
            send_err(
                &mut emit,
                0,
                20,
                format!(
                    "{APP_NAME} ainda está em execução ({still_running} instância(s)). Feche-o pela bandeja do sistema e tente novamente."
                ),
            );
            return;
        }
        emit(ProgressEvent {
            step_index: 0,
            percent: 24,
            log_line: if closed > 0 {
                format!("[ipc] {closed} instância(s) encerrada(s) com segurança.")
            } else {
                "[ipc] nenhuma instância em execução encontrada.".to_string()
            },
            log_tone: "ok",
            can_cancel: true,
            done: false,
            cancelled: false,
            error: None,
            installed_dir: None,
        });
    } else {
        emit(ProgressEvent {
            step_index: 0,
            percent: 22,
            log_line: format!("[verify] pacote pronto ({} bytes)", payload.len()),
            log_tone: "ok",
            can_cancel: true,
            done: false,
            cancelled: false,
            error: None,
            installed_dir: None,
        });
    }

    if cancel.load(Ordering::Relaxed) {
        send_cancel(&mut emit, 0, 24);
        return;
    }

    // Step 1: Extract payload atomically.
    emit(ProgressEvent {
        step_index: 1,
        percent: 28,
        log_line: format!("[extract] extraindo arquivos para {}", target_dir.display()),
        log_tone: "cur",
        can_cancel: true,
        done: false,
        cancelled: false,
        error: None,
        installed_dir: None,
    });

    let extract_res = extract_payload_atomic(payload, &target_dir, cancel, |idx, total, name| {
        let frac = (idx as f32 / total.max(1) as f32).clamp(0.0, 1.0);
        let pct = 28 + (frac * 46.0) as u8;
        emit(ProgressEvent {
            step_index: 1,
            percent: pct,
            log_line: format!("[extract] {name}"),
            log_tone: "ok",
            can_cancel: pct < 68,
            done: false,
            cancelled: false,
            error: None,
            installed_dir: None,
        });
    });

    match extract_res {
        Ok(count) => {
            emit(ProgressEvent {
                step_index: 1,
                percent: 76,
                log_line: format!("[extract] {count} arquivo(s) gravado(s) com sucesso."),
                log_tone: "ok",
                can_cancel: false,
                done: false,
                cancelled: false,
                error: None,
                installed_dir: None,
            });
        }
        Err(ref msg) if msg == "__CANCELLED__" => {
            send_cancel(&mut emit, 1, 50);
            return;
        }
        Err(msg) => {
            send_err(&mut emit, 1, 50, msg);
            return;
        }
    }

    // Step 2: Shortcuts, Uninstall registry entry, Autostart.
    let exe_path = target_dir.join(EXE_NAME);
    emit(ProgressEvent {
        step_index: 2,
        percent: 82,
        log_line: "[win32] registrando aplicativo e atalhos...".to_string(),
        log_tone: "cur",
        can_cancel: false,
        done: false,
        cancelled: false,
        error: None,
        installed_dir: None,
    });

    if let Err(e) = install_sys.register_uninstall(&UninstallEntry {
        exe: exe_path.clone(),
        dir: target_dir.clone(),
        version: target_version.to_string(),
    }) {
        send_err(&mut emit, 2, 82, format!("Falha ao registrar desinstalação: {e}"));
        return;
    }

    if mode == SetupMode::Update {
        cleanup_legacy_nsis_uninstall();
    }

    let lnk_name = format!("{APP_NAME}.lnk");
    if mode == SetupMode::Install {
        if opts.start_menu
            && let Err(e) = install_sys.create_shortcut(&dirs.start_menu.join(&lnk_name), &exe_path)
        {
            send_err(&mut emit, 2, 86, format!("Falha ao criar atalho no Menu Iniciar: {e}"));
            return;
        }
        if opts.desktop
            && let Err(e) = install_sys.create_shortcut(&dirs.desktop.join(&lnk_name), &exe_path)
        {
            send_err(&mut emit, 2, 89, format!("Falha ao criar atalho na Área de Trabalho: {e}"));
            return;
        }
        if opts.autostart
            && let Err(e) = autostart::apply(
                autostart_sys,
                &exe_path,
                AutostartState {
                    enabled: true,
                    minimized: true,
                },
            )
        {
            send_err(&mut emit, 2, 92, format!("Falha ao configurar inicialização automática: {e}"));
            return;
        }
    } else {
        // Keep autostart pointed at the updated executable if it was already enabled.
        let _ = autostart::refresh(autostart_sys, &exe_path);
    }

    emit(ProgressEvent {
        step_index: 2,
        percent: 94,
        log_line: "[reg] registro e atalhos atualizados.".to_string(),
        log_tone: "ok",
        can_cancel: false,
        done: false,
        cancelled: false,
        error: None,
        installed_dir: None,
    });

    // Step 3: Done.
    emit(ProgressEvent {
        step_index: 3,
        percent: 100,
        log_line: "[done] concluído com sucesso.".to_string(),
        log_tone: "ok",
        can_cancel: false,
        done: true,
        cancelled: false,
        error: None,
        installed_dir: Some(target_dir.to_string_lossy().into_owned()),
    });
}

pub fn launch_app(target_dir: &Path) -> io::Result<()> {
    let exe = target_dir.join(EXE_NAME);
    std::process::Command::new(&exe).current_dir(target_dir).spawn()?;
    Ok(())
}

#[cfg(windows)]
fn read_uninstall_registry(subkey: &str) -> Option<(PathBuf, Option<String>)> {
    use winreg::RegKey;
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ};

    let key = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey_with_flags(subkey, KEY_READ)
        .ok()?;
    let loc: String = key.get_value("InstallLocation").ok()?;
    let trimmed = loc.trim();
    if trimmed.is_empty() {
        return None;
    }
    let version = key
        .get_value::<String, _>("DisplayVersion")
        .ok()
        .filter(|v| !v.trim().is_empty());
    Some((PathBuf::from(trimmed), version))
}

#[cfg(not(windows))]
fn read_uninstall_registry(_subkey: &str) -> Option<(PathBuf, Option<String>)> {
    None
}

#[cfg(windows)]
pub fn is_dark_theme() -> bool {
    use winreg::RegKey;
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ};

    const KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";
    RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey_with_flags(KEY, KEY_READ)
        .ok()
        .and_then(|k| k.get_value::<u32, _>("AppsUseLightTheme").ok())
        .map(|v| v == 0)
        .unwrap_or(true)
}

#[cfg(not(windows))]
pub fn is_dark_theme() -> bool {
    true
}

/// Removes the legacy NSIS uninstall key when upgrading an older NSIS installation so Windows does
/// not show duplicate entries in Installed Apps.
#[cfg(windows)]
fn cleanup_legacy_nsis_uninstall() {
    use winreg::RegKey;
    use winreg::enums::HKEY_CURRENT_USER;
    const LEGACY_NSIS_UNINSTALL_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\Prisma Launcher";
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let _ = hkcu.delete_subkey_all(LEGACY_NSIS_UNINSTALL_KEY);
}

#[cfg(not(windows))]
fn cleanup_legacy_nsis_uninstall() {}

/// Opens the native Windows folder picker (`IFileOpenDialog` with `FOS_PICKFOLDERS`).
#[cfg(windows)]
pub fn pick_folder(initial_dir: Option<&Path>, owner_hwnd: Option<isize>) -> Option<PathBuf> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{
        CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree,
        CoUninitialize,
    };
    use windows::Win32::UI::Shell::{
        FOS_FORCEFILESYSTEM, FOS_PATHMUSTEXIST, FOS_PICKFOLDERS, FileOpenDialog, IFileOpenDialog, IShellItem,
        SHCreateItemFromParsingName, SIGDN_FILESYSPATH,
    };
    use windows::core::HSTRING;

    struct ComGuard(bool);
    impl Drop for ComGuard {
        fn drop(&mut self) {
            if self.0 {
                // SAFETY: matches a successful `CoInitializeEx` on this thread.
                unsafe { CoUninitialize() };
            }
        }
    }

    // SAFETY: COM interfaces are initialized on this thread and released before `ComGuard` drops.
    unsafe {
        let _com = ComGuard(CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok());
        let dialog: IFileOpenDialog =
            CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER).ok()?;
        let opts = dialog.GetOptions().ok()?;
        dialog
            .SetOptions(opts | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST)
            .ok()?;

        if let Some(dir) = initial_dir
            && let Some(existing) = dir.ancestors().find(|p| p.is_dir())
            && let Ok(item) = SHCreateItemFromParsingName::<_, _, IShellItem>(
                &HSTRING::from(existing.as_os_str()),
                None,
            )
        {
            let _ = dialog.SetFolder(&item);
        }

        let owner = owner_hwnd.map(|h| HWND(h as *mut _));
        dialog.Show(owner).ok()?;
        let item = dialog.GetResult().ok()?;
        let raw = item.GetDisplayName(SIGDN_FILESYSPATH).ok()?;
        let path_str = raw.to_string().ok();
        CoTaskMemFree(Some(raw.0 as *const _));
        path_str.map(PathBuf::from)
    }
}

#[cfg(not(windows))]
pub fn pick_folder(_initial_dir: Option<&Path>, _owner_hwnd: Option<isize>) -> Option<PathBuf> {
    None
}

/// Sends `WM_CLOSE` to top-level windows of running `exe_name` processes and waits cleanly up to `timeout`.
/// Returns `(closed_count, still_running_count)`.
#[cfg(windows)]
fn close_running_launcher(exe_name: &str, timeout: Duration) -> (usize, usize) {
    use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, WPARAM};
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
    };
    use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowThreadProcessId, PostMessageW, WM_CLOSE};
    use windows::core::BOOL;

    fn find_pids(target: &str) -> Vec<u32> {
        let mut pids = Vec::new();
        let self_pid = std::process::id();
        // SAFETY: Toolhelp snapshot handle is closed before returning.
        unsafe {
            let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
                return pids;
            };
            let mut entry = PROCESSENTRY32W {
                dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
                ..Default::default()
            };
            if Process32FirstW(snap, &mut entry).is_ok() {
                loop {
                    let len = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
                    let name = String::from_utf16_lossy(&entry.szExeFile[..len]);
                    if entry.th32ProcessID != self_pid && name.eq_ignore_ascii_case(target) {
                        pids.push(entry.th32ProcessID);
                    }
                    if Process32NextW(snap, &mut entry).is_err() {
                        break;
                    }
                }
            }
            let _ = CloseHandle(snap);
        }
        pids
    }

    let pids = find_pids(exe_name);
    if pids.is_empty() {
        return (0, 0);
    }

    unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        // SAFETY: lparam points to a live `&[u32]` slice for the duration of `EnumWindows`.
        let pids = unsafe { &*(lparam.0 as *const Vec<u32>) };
        let mut win_pid = 0u32;
        unsafe {
            GetWindowThreadProcessId(hwnd, Some(&mut win_pid));
        }
        if pids.contains(&win_pid) {
            let _ = unsafe { PostMessageW(Some(hwnd), WM_CLOSE, WPARAM(0), LPARAM(0)) };
        }
        BOOL(1)
    }

    // SAFETY: `pids` lives for the entire `EnumWindows` call.
    unsafe {
        let _ = EnumWindows(Some(enum_proc), LPARAM(&pids as *const Vec<u32> as isize));
    }

    let deadline = Instant::now() + timeout;
    for &pid in &pids {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            break;
        }
        launcher_core::sys::install::wait_exit(pid, remaining.as_secs().max(1) as u32);
    }

    let remaining = find_pids(exe_name);
    let still_running = pids.iter().filter(|p| remaining.contains(p)).count();
    let closed = pids.len().saturating_sub(still_running);
    (closed, still_running)
}

#[cfg(not(windows))]
fn close_running_launcher(_exe_name: &str, _timeout: Duration) -> (usize, usize) {
    (0, 0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use launcher_core::sys::autostart::MemoryAutostart;
    use launcher_core::sys::install::FakeInstall;
    use std::io::Write;
    use zip::write::SimpleFileOptions;

    fn make_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut buf = Cursor::new(Vec::new());
        {
            let mut w = zip::ZipWriter::new(&mut buf);
            let opts = SimpleFileOptions::default();
            for (name, data) in entries {
                w.start_file(*name, opts).unwrap();
                w.write_all(data).unwrap();
            }
            w.finish().unwrap();
        }
        buf.into_inner()
    }

    #[test]
    fn extract_rejects_zip_slip_without_writing() {
        let tmp = tempfile::tempdir().unwrap();
        let target = tmp.path().join("install");
        let zip_bytes = make_zip(&[
            ("Prisma Launcher.exe", b"good"),
            ("../evil.exe", b"bad"),
        ]);

        let err = extract_payload_atomic(&zip_bytes, &target, &AtomicBool::new(false), |_, _, _| {})
            .unwrap_err();
        assert!(err.contains("Zip Slip"), "unexpected error: {err}");
        assert!(!tmp.path().join("evil.exe").exists());
        assert!(!target.join("Prisma Launcher.exe").exists(), "should fail before writing");
    }

    #[test]
    fn update_preserves_existing_user_data_files() {
        let tmp = tempfile::tempdir().unwrap();
        let target = tmp.path().join("Prisma Launcher");
        fs::create_dir_all(target.join("media")).unwrap();
        fs::write(target.join(EXE_NAME), b"old-binary").unwrap();
        fs::write(target.join("user-data.db"), b"keep-me").unwrap();
        fs::write(target.join("media/cover.png"), b"keep-cover").unwrap();

        let zip_bytes = make_zip(&[
            (EXE_NAME, b"new-binary-v2"),
            ("resources/theme.css", b"body{}"),
        ]);

        let dirs = InstallDirs {
            programs: target.clone(),
            start_menu: tmp.path().join("Start"),
            desktop: tmp.path().join("Desktop"),
        };
        let install_sys = FakeInstall::default();
        let autostart_sys = MemoryAutostart::default();
        let opts = InstallOptions {
            target_dir: target.to_string_lossy().into_owned(),
            desktop: false,
            start_menu: false,
            autostart: false,
        };

        let mut events = Vec::new();
        run_setup(
            &opts,
            SetupMode::Update,
            &zip_bytes,
            "0.3.0",
            &dirs,
            &install_sys,
            &autostart_sys,
            &AtomicBool::new(false),
            |e| events.push(e),
        );

        assert!(events.last().is_some_and(|e| e.done && e.percent == 100));
        assert_eq!(fs::read(target.join(EXE_NAME)).unwrap(), b"new-binary-v2");
        assert_eq!(fs::read(target.join("resources/theme.css")).unwrap(), b"body{}");
        assert_eq!(fs::read(target.join("user-data.db")).unwrap(), b"keep-me");
        assert_eq!(fs::read(target.join("media/cover.png")).unwrap(), b"keep-cover");

        let reg = install_sys.0.lock().unwrap().clone().unwrap();
        assert_eq!(reg.version, "0.3.0");
        assert_eq!(reg.exe, target.join(EXE_NAME));
    }

    #[test]
    fn install_creates_shortcuts_and_autostart() {
        let tmp = tempfile::tempdir().unwrap();
        let target = tmp.path().join("Apps/Prisma Launcher");
        let dirs = InstallDirs {
            programs: target.clone(),
            start_menu: tmp.path().join("Start"),
            desktop: tmp.path().join("Desktop"),
        };
        let zip_bytes = make_zip(&[(EXE_NAME, b"exe-bytes")]);
        let install_sys = FakeInstall::default();
        let autostart_sys = MemoryAutostart::default();
        let opts = InstallOptions {
            target_dir: target.to_string_lossy().into_owned(),
            desktop: true,
            start_menu: true,
            autostart: true,
        };

        let mut done = false;
        run_setup(
            &opts,
            SetupMode::Install,
            &zip_bytes,
            "0.3.0",
            &dirs,
            &install_sys,
            &autostart_sys,
            &AtomicBool::new(false),
            |e| {
                if e.done {
                    done = true;
                }
            },
        );

        assert!(done);
        assert!(dirs.start_menu.join(format!("{APP_NAME}.lnk")).is_file());
        assert!(dirs.desktop.join(format!("{APP_NAME}.lnk")).is_file());
        let auto = autostart_sys.get().unwrap();
        assert!(auto.contains(EXE_NAME) && auto.contains("--minimized"));
    }

    #[test]
    fn detect_mode_and_version_from_candidates() {
        let tmp = tempfile::tempdir().unwrap();
        let default_dir = tmp.path().join("Programs/Prisma Launcher");
        let legacy_dir = tmp.path().join("Prisma Launcher");

        // Fresh machine -> Install
        let d = detect_from_candidates(None, None, &default_dir, &legacy_dir);
        assert_eq!(d.mode, SetupMode::Install);
        assert_eq!(d.dir, default_dir);
        assert_eq!(d.current_version, None);

        // Legacy NSIS install -> Update
        fs::create_dir_all(&legacy_dir).unwrap();
        fs::write(legacy_dir.join(EXE_NAME), b"old").unwrap();
        let d = detect_from_candidates(None, Some("0.1.9".into()), &default_dir, &legacy_dir);
        assert_eq!(d.mode, SetupMode::Update);
        assert_eq!(d.dir, legacy_dir);
        assert_eq!(d.current_version.as_deref(), Some("0.1.9"));

        // Registry entry takes precedence when exe exists
        let custom_dir = tmp.path().join("Custom/Prisma");
        fs::create_dir_all(&custom_dir).unwrap();
        fs::write(custom_dir.join(EXE_NAME), b"custom").unwrap();
        let d = detect_from_candidates(
            Some((custom_dir.clone(), Some("0.2.0".into()))),
            Some("0.1.9".into()),
            &default_dir,
            &legacy_dir,
        );
        assert_eq!(d.mode, SetupMode::Update);
        assert_eq!(d.dir, custom_dir);
        assert_eq!(d.current_version.as_deref(), Some("0.2.0"));
    }

    #[test]
    fn validate_target_dir_checks_absolute_and_writable() {
        assert!(validate_target_dir(Path::new("")).is_err());
        assert!(validate_target_dir(Path::new("relative/path")).is_err());

        let tmp = tempfile::tempdir().unwrap();
        assert!(validate_target_dir(&tmp.path().join("NewSubdir/Prisma")).is_ok());
    }
}
