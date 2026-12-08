//! "Instalar" sem o instalador: copia o exe para `%LOCALAPPDATA%\Programs\Prisma Launcher`, cria os
//! atalhos pedidos e registra a desinstalação em `HKCU\...\Uninstall`. O registro e os atalhos ficam atrás
//! de uma trait, com uma falsa para os testes.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Deserialize;

pub const APP_NAME: &str = "Prisma Launcher";
/// Chave própria (pelo identificador do app), separada da `Prisma Launcher` que o instalador NSIS grava.
pub const UNINSTALL_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\dev.maliquem.prisma-launcher";
/// O Windows chama o exe com isto em "Desinstalar".
pub const UNINSTALL_ARG: &str = "--uninstall";
/// O exe novo espera o antigo (este pid) fechar o banco antes de abrir.
pub const WAIT_ARG: &str = "--wait-pid";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Shortcuts {
    pub start_menu: bool,
    pub desktop: bool,
}

/// Pastas do Windows, resolvidas por quem chama.
#[derive(Clone, Debug)]
pub struct InstallDirs {
    /// `%LOCALAPPDATA%\Programs\Prisma Launcher`.
    pub programs: PathBuf,
    /// `%APPDATA%\Microsoft\Windows\Start Menu\Programs`.
    pub start_menu: PathBuf,
    pub desktop: PathBuf,
}

impl InstallDirs {
    fn shortcuts(&self) -> [PathBuf; 2] {
        let name = format!("{APP_NAME}.lnk");
        [self.start_menu.join(&name), self.desktop.join(&name)]
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct UninstallEntry {
    pub exe: PathBuf,
    pub dir: PathBuf,
    pub version: String,
}

pub trait InstallSystem {
    fn create_shortcut(&self, lnk: &Path, target: &Path) -> io::Result<()>;
    fn register_uninstall(&self, entry: &UninstallEntry) -> io::Result<()>;
    fn unregister_uninstall(&self) -> io::Result<()>;
}

fn same_dir(a: &Path, b: &Path) -> bool {
    let norm = |p: &Path| p.to_string_lossy().trim_end_matches(['\\', '/']).to_lowercase();
    norm(a) == norm(b)
}

/// O exe está numa pasta instalada: a nossa em `Programs` ou a do instalador NSIS (tem `uninstall.exe`).
pub fn is_installed(exe_dir: &Path, dirs: &InstallDirs) -> bool {
    same_dir(exe_dir, &dirs.programs) || exe_dir.join("uninstall.exe").is_file()
}

/// Copia o exe para `Programs` (se ainda não está numa instalação) e registra a desinstalação; cria os
/// atalhos pedidos. Devolve o exe que deve abrir daqui em diante.
pub fn install(
    exe: &Path,
    dirs: &InstallDirs,
    shortcuts: Shortcuts,
    version: &str,
    sys: &dyn InstallSystem,
) -> io::Result<PathBuf> {
    let exe_dir = exe.parent().ok_or_else(|| io::Error::other("exe sem pasta"))?;
    let target = if is_installed(exe_dir, dirs) {
        exe.to_path_buf()
    } else {
        fs::create_dir_all(&dirs.programs)?;
        let name = exe.file_name().ok_or_else(|| io::Error::other("exe sem nome"))?;
        let dst = dirs.programs.join(name);
        let written = fs::copy(exe, &dst)?;
        if written != fs::metadata(exe)?.len() {
            let _ = fs::remove_file(&dst);
            return Err(io::Error::other("cópia do exe incompleta"));
        }
        sys.register_uninstall(&UninstallEntry {
            exe: dst.clone(),
            dir: dirs.programs.clone(),
            version: version.to_string(),
        })?;
        dst
    };
    let [start, desk] = dirs.shortcuts();
    for (want, lnk) in [(shortcuts.start_menu, start), (shortcuts.desktop, desk)] {
        if want {
            sys.create_shortcut(&lnk, &target)?;
        }
    }
    Ok(target)
}

/// Desfaz a instalação: atalhos e registro. Devolve se a pasta do exe deve ser apagada (só a nossa em
/// `Programs`; os dados ficam onde estão).
pub fn uninstall(exe: &Path, dirs: &InstallDirs, sys: &dyn InstallSystem) -> io::Result<bool> {
    for lnk in dirs.shortcuts() {
        match fs::remove_file(&lnk) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
            _ => {}
        }
    }
    sys.unregister_uninstall()?;
    Ok(exe.parent().is_some_and(|d| same_dir(d, &dirs.programs)))
}

/// Lê `InstallLocation` registrada em `UNINSTALL_KEY` (usada pela desinstalação em pasta customizada).
#[cfg(windows)]
pub fn registered_install_dir() -> Option<PathBuf> {
    use winreg::RegKey;
    use winreg::enums::HKEY_CURRENT_USER;
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let key = hkcu.open_subkey(UNINSTALL_KEY).ok()?;
    let loc: String = key.get_value("InstallLocation").ok()?;
    (!loc.trim().is_empty()).then(|| PathBuf::from(loc))
}

/// Espera o processo `pid` sair (até `secs` segundos).
#[cfg(windows)]
pub fn wait_exit(pid: u32, secs: u32) {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_SYNCHRONIZE, WaitForSingleObject};
    // SAFETY: o handle aberto aqui só é usado e fechado neste bloco.
    unsafe {
        if let Ok(h) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) {
            WaitForSingleObject(h, secs * 1000);
            let _ = CloseHandle(h);
        }
    }
}

#[cfg(windows)]
pub struct WinInstall;

#[cfg(windows)]
impl InstallSystem for WinInstall {
    fn create_shortcut(&self, lnk: &Path, target: &Path) -> io::Result<()> {
        use windows::Win32::System::Com::{
            CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx, IPersistFile,
        };
        use windows::Win32::UI::Shell::{IShellLinkW, ShellLink};
        use windows::core::{HSTRING, Interface};
        if let Some(d) = lnk.parent() {
            fs::create_dir_all(d)?;
        }
        // SAFETY: chamadas COM com interfaces vivas só dentro deste bloco.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).map_err(io::Error::other)?;
            link.SetPath(&HSTRING::from(target.as_os_str())).map_err(io::Error::other)?;
            if let Some(dir) = target.parent() {
                link.SetWorkingDirectory(&HSTRING::from(dir.as_os_str())).map_err(io::Error::other)?;
            }
            let file: IPersistFile = link.cast().map_err(io::Error::other)?;
            file.Save(&HSTRING::from(lnk.as_os_str()), true).map_err(io::Error::other)?;
        }
        Ok(())
    }

    fn register_uninstall(&self, e: &UninstallEntry) -> io::Result<()> {
        use winreg::RegKey;
        use winreg::enums::HKEY_CURRENT_USER;
        let (key, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(UNINSTALL_KEY)?;
        let exe = e.exe.to_string_lossy();
        key.set_value("DisplayName", &APP_NAME)?;
        key.set_value("DisplayIcon", &exe.as_ref())?;
        key.set_value("DisplayVersion", &e.version)?;
        key.set_value("Publisher", &"maliquem")?;
        key.set_value("InstallLocation", &e.dir.to_string_lossy().as_ref())?;
        key.set_value("UninstallString", &format!("\"{exe}\" {UNINSTALL_ARG}"))?;
        key.set_value("NoModify", &1u32)?;
        key.set_value("NoRepair", &1u32)?;
        Ok(())
    }

    fn unregister_uninstall(&self) -> io::Result<()> {
        use winreg::RegKey;
        use winreg::enums::HKEY_CURRENT_USER;
        match RegKey::predef(HKEY_CURRENT_USER).delete_subkey_all(UNINSTALL_KEY) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        }
    }
}

/// Para testes: grava o atalho como um arquivo de texto com o alvo e guarda o registro na memória.
#[derive(Default)]
pub struct FakeInstall(pub Mutex<Option<UninstallEntry>>);

impl InstallSystem for FakeInstall {
    fn create_shortcut(&self, lnk: &Path, target: &Path) -> io::Result<()> {
        fs::create_dir_all(lnk.parent().unwrap_or(Path::new(".")))?;
        fs::write(lnk, target.to_string_lossy().as_bytes())
    }
    fn register_uninstall(&self, e: &UninstallEntry) -> io::Result<()> {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(e.clone());
        Ok(())
    }
    fn unregister_uninstall(&self) -> io::Result<()> {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = None;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dirs(base: &Path) -> InstallDirs {
        InstallDirs {
            programs: base.join("Programs").join(APP_NAME),
            start_menu: base.join("Start"),
            desktop: base.join("Desk"),
        }
    }

    #[test]
    fn install_copies_registers_and_makes_the_shortcuts_asked() {
        let dir = tempfile::tempdir().unwrap();
        let d = dirs(dir.path());
        let exe = dir.path().join("pendrive").join("Prisma Launcher.exe");
        fs::create_dir_all(exe.parent().unwrap()).unwrap();
        fs::write(&exe, "exe").unwrap();
        let sys = FakeInstall::default();
        let shortcuts = Shortcuts { start_menu: true, desktop: false };
        let new = install(&exe, &d, shortcuts, "1.2.3", &sys).unwrap();
        assert_eq!(new, d.programs.join("Prisma Launcher.exe"));
        assert_eq!(fs::read_to_string(&new).unwrap(), "exe");
        assert!(exe.is_file(), "o original fica");
        let entry = sys.0.lock().unwrap().clone().unwrap();
        assert_eq!((entry.exe, entry.version), (new.clone(), "1.2.3".to_string()));
        assert_eq!(fs::read_to_string(d.start_menu.join("Prisma Launcher.lnk")).unwrap(), new.to_string_lossy());
        assert!(!d.desktop.join("Prisma Launcher.lnk").exists());
        assert!(is_installed(new.parent().unwrap(), &d));

        assert!(uninstall(&new, &d, &sys).unwrap(), "a pasta em Programs sai");
        assert!(sys.0.lock().unwrap().is_none());
        assert!(!d.start_menu.join("Prisma Launcher.lnk").exists());
    }

    #[test]
    fn nsis_install_is_not_copied_again() {
        let dir = tempfile::tempdir().unwrap();
        let d = dirs(dir.path());
        let nsis = dir.path().join("Local").join(APP_NAME);
        fs::create_dir_all(&nsis).unwrap();
        fs::write(nsis.join("uninstall.exe"), "u").unwrap();
        let exe = nsis.join("Prisma Launcher.exe");
        fs::write(&exe, "exe").unwrap();
        let sys = FakeInstall::default();
        let got = install(&exe, &d, Shortcuts { start_menu: false, desktop: true }, "1", &sys).unwrap();
        assert_eq!(got, exe);
        assert!(!d.programs.exists());
        assert!(sys.0.lock().unwrap().is_none(), "o NSIS já registrou");
        assert!(d.desktop.join("Prisma Launcher.lnk").is_file());
        assert!(!uninstall(&exe, &d, &sys).unwrap(), "pasta do NSIS não é nossa");
    }
}
