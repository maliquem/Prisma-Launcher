//! Modo portátil ou instalado e a pasta das mídias (Configurações › Geral e a boas-vindas). As mudanças
//! rodam na próxima abertura, antes do banco (`launcher_core::storage`): o comando grava o pedido e reabre.

use std::path::{Path, PathBuf};

use launcher_core::CoreError;
use launcher_core::storage::{self, Layout, MediaUsage, Mode, MoveIssue};
use launcher_core::sys::install::{self, InstallDirs, Shortcuts};
use serde::Serialize;
use tauri::{AppHandle, State};

use crate::error::CommandError;
use crate::state::{self, AppState};

type CmdResult<T> = Result<T, CommandError>;

fn io(e: impl ToString) -> CommandError {
    CoreError::Io(std::io::Error::other(e.to_string())).into()
}

/// `%LOCALAPPDATA%\Programs\Prisma Launcher`, o Menu Iniciar e a Área de Trabalho do usuário.
fn dirs() -> CmdResult<InstallDirs> {
    let missing = || io("pasta do Windows não encontrada");
    Ok(InstallDirs {
        programs: dirs::data_local_dir().ok_or_else(missing)?.join("Programs").join(install::APP_NAME),
        start_menu: dirs::data_dir().ok_or_else(missing)?.join(r"Microsoft\Windows\Start Menu\Programs"),
        desktop: dirs::desktop_dir().ok_or_else(missing)?,
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallInfo {
    mode: Mode,
    /// O exe está numa pasta instalada (a nossa em `Programs` ou a do instalador).
    installed: bool,
    data_dir: PathBuf,
    media_dir: PathBuf,
    /// As duas pastas de mídia prontas para escolher: no AppData e ao lado do launcher (ausente quando
    /// não serve, como na instalação do NSIS, em que ela cai dentro da pasta dos dados).
    media_appdata: PathBuf,
    media_launcher: Option<PathBuf>,
    /// O que não deu certo ao abrir (uma mudança que falhou e ficou para a próxima).
    errors: Vec<MoveIssue>,
}

#[tauri::command]
pub fn install_mode(app: AppHandle) -> CmdResult<InstallInfo> {
    let s = state::storage(&app).map_err(io)?;
    let exe_dir = s.exe_dir();
    Ok(InstallInfo {
        mode: s.resolved.mode,
        installed: install::is_installed(exe_dir, &dirs()?),
        data_dir: s.resolved.layout.local.clone(),
        media_dir: s.resolved.media.clone(),
        media_appdata: s.installed.default_media(),
        media_launcher: Some(Layout::portable(exe_dir).default_media()).filter(|d| {
            *d == s.resolved.media || storage::check_media_dir(&s.resolved.layout, &s.resolved.media, d).is_ok()
        }),
        errors: s.resolved.errors.clone(),
    })
}

/// "portable": marcador ao lado do exe e os dados vão para `data`. "install": copia o exe para `Programs`,
/// cria os atalhos pedidos, registra a desinstalação e os dados vão para o AppData. Os dois reabrem.
#[tauri::command]
pub fn set_install_mode(app: AppHandle, mode: Mode, shortcuts: Option<Shortcuts>) -> CmdResult<()> {
    let s = state::storage(&app).map_err(io)?;
    let current = &s.resolved.layout;
    match mode {
        Mode::Portable => {
            if s.resolved.mode == Mode::Portable {
                return Ok(());
            }
            let exe_dir = s.exe_dir();
            // O pedido antes do marcador: pasta sem permissão de escrita falha aqui, sem meio-termo.
            storage::request_data_move(current, &Layout::portable(exe_dir)).map_err(io)?;
            std::fs::write(exe_dir.join(storage::PORTABLE_MARKER), "").map_err(io)?;
            relaunch(&app, &s.exe)
        }
        Mode::Install => {
            #[cfg(windows)]
            let exe = install::install(
                &s.exe,
                &dirs()?,
                shortcuts.unwrap_or_default(),
                &app.package_info().version.to_string(),
                &install::WinInstall,
            )
            .map_err(io)?;
            #[cfg(not(windows))]
            let exe = {
                let _ = shortcuts;
                s.exe.clone()
            };
            // O pedido antes de tirar o marcador: se o pedido falha, segue tudo portátil como estava.
            storage::request_data_move(current, &s.installed).map_err(io)?;
            let marker = exe.parent().unwrap_or(Path::new(".")).join(storage::PORTABLE_MARKER);
            if marker.is_file() {
                std::fs::remove_file(&marker).map_err(io)?;
            }
            if exe == s.exe && *current == s.installed {
                return Ok(()); // já instalado e com os dados no lugar: só os atalhos
            }
            relaunch(&app, &exe)
        }
    }
}

/// Troca a pasta das mídias (absoluta): as mídias mudam na próxima abertura, que vem já.
#[tauri::command]
pub fn set_media_dir(app: AppHandle, dir: PathBuf) -> CmdResult<()> {
    let s = state::storage(&app).map_err(io)?;
    if dir == s.resolved.media {
        return Ok(());
    }
    if let Err(r) = storage::check_media_dir(&s.resolved.layout, &s.resolved.media, &dir) {
        return Err(CommandError { code: r.code().to_string(), params: serde_json::json!({}) });
    }
    storage::request_media_move(&s.resolved.layout, &s.resolved.media, &dir).map_err(io)?;
    relaunch(&app, &s.exe)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaSpace {
    /// Livre no disco de `dir`; `None` se não deu para ler.
    free: Option<u64>,
    /// Quanto as mídias ocupam hoje e de quantos jogos.
    used: MediaUsage,
}

#[tauri::command]
pub async fn media_space(app: AppHandle, dir: PathBuf) -> CmdResult<MediaSpace> {
    let media = state::storage(&app).map_err(io)?.resolved.media.clone();
    tauri::async_runtime::spawn_blocking(move || MediaSpace {
        free: launcher_core::sys::size::free_space(&dir),
        used: storage::media_usage(&media),
    })
    .await
    .map_err(io)
}

#[tauri::command]
pub fn metadata_scope_counts(state: State<'_, AppState>) -> CmdResult<launcher_core::metadata::ScopeCounts> {
    Ok(state.core.metadata_scope_counts()?)
}

/// A página do jogo abriu: com o alcance "só instalados", busca já os metadados que faltam.
#[tauri::command]
pub async fn fetch_game_metadata(state: State<'_, AppState>, id: i64) -> CmdResult<bool> {
    Ok(state.core.fetch_game_metadata(id).await?)
}

/// Abre `exe` (que espera este processo sair) e fecha este.
fn relaunch(app: &AppHandle, exe: &Path) -> CmdResult<()> {
    std::process::Command::new(exe)
        .arg(install::WAIT_ARG)
        .arg(std::process::id().to_string())
        .spawn()
        .map_err(io)?;
    app.exit(0);
    Ok(())
}

/// Antes de tudo, até da instância única. `--wait-pid`: espera o launcher antigo fechar o banco.
/// `--uninstall` (pelo Windows): tira atalhos e registro, apaga a pasta em `Programs` e sai (devolve
/// `true`). Os dados ficam.
pub fn before_start(args: &[String]) -> bool {
    #[cfg(windows)]
    {
        let pid = args.iter().position(|a| a == install::WAIT_ARG).and_then(|i| args.get(i + 1)?.parse().ok());
        if let Some(pid) = pid {
            install::wait_exit(pid, 30);
        }
    }
    if !args.iter().any(|a| a == install::UNINSTALL_ARG) {
        return false;
    }
    #[cfg(windows)]
    if let Err(e) = uninstall_here() {
        crate::error::show_startup_error(&format!("Não deu para desinstalar: {e}"));
    }
    true
}

/// Tira atalhos e registro; se o exe está na pasta registrada de instalação (padrão ou customizada),
/// um `cmd` espera ele sair, apaga o exe e o marcador e tira a pasta só se ficou vazia (dados portáteis ou mídias ali ficam).
#[cfg(windows)]
fn uninstall_here() -> std::io::Result<()> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let exe = std::env::current_exe()?;
    let dirs = dirs().map_err(|_| std::io::Error::other("pasta do Windows não encontrada"))?;
    let registered_dir = install::registered_install_dir();
    let default_match = install::uninstall(&exe, &dirs, &install::WinInstall)?;
    let exe_dir = exe.parent();
    let custom_match = match (exe_dir, registered_dir.as_deref()) {
        (Some(a), Some(b)) => a.to_string_lossy().trim_end_matches(['\\', '/']).eq_ignore_ascii_case(
            b.to_string_lossy().trim_end_matches(['\\', '/']),
        ),
        _ => false,
    };
    if let Some(dir) = exe_dir.filter(|_| default_match || custom_match) {
        std::process::Command::new("cmd")
            .raw_arg(format!(
                "/c ping 127.0.0.1 -n 3 > nul & del /f /q \"{}\" & del /f /q \"{}\" 2> nul & rmdir \"{}\"",
                exe.display(),
                dir.join(storage::PORTABLE_MARKER).display(),
                dir.display()
            ))
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()?;
    }
    Ok(())
}
