//! "Abrir com o Windows": o valor `Prisma Launcher` em `HKCU\...\CurrentVersion\Run`.

use std::io;
use std::path::Path;
use std::sync::Mutex;

use serde::Serialize;

/// Nome do valor em `Run`.
pub const RUN_VALUE: &str = "Prisma Launcher";
/// Argumento que abre o launcher escondido na bandeja.
pub const MINIMIZED_ARG: &str = "--minimized";

/// Lê e grava o comando de `Run`. `set(None)` apaga o valor.
pub trait Autostart: Send + Sync {
    fn get(&self) -> Option<String>;
    fn set(&self, command: Option<&str>) -> io::Result<()>;
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutostartState {
    pub enabled: bool,
    pub minimized: bool,
}

pub fn command(exe: &Path, minimized: bool) -> String {
    let mut cmd = format!("\"{}\"", exe.display());
    if minimized {
        cmd.push(' ');
        cmd.push_str(MINIMIZED_ARG);
    }
    cmd
}

pub fn state(a: &dyn Autostart) -> AutostartState {
    match a.get() {
        Some(cmd) if !cmd.trim().is_empty() => AutostartState {
            enabled: true,
            minimized: cmd.split_whitespace().any(|w| w == MINIMIZED_ARG),
        },
        _ => AutostartState::default(),
    }
}

pub fn apply(a: &dyn Autostart, exe: &Path, want: AutostartState) -> io::Result<()> {
    if want.enabled {
        a.set(Some(&command(exe, want.minimized)))
    } else {
        a.set(None)
    }
}

/// Ligado: regrava com o `.exe` atual (o launcher pode ter mudado de pasta numa atualização).
pub fn refresh(a: &dyn Autostart, exe: &Path) -> io::Result<()> {
    let now = state(a);
    if now.enabled { apply(a, exe, now) } else { Ok(()) }
}

/// Para testes.
#[derive(Default)]
pub struct MemoryAutostart(pub Mutex<Option<String>>);

impl Autostart for MemoryAutostart {
    fn get(&self) -> Option<String> {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
    fn set(&self, command: Option<&str>) -> io::Result<()> {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = command.map(str::to_string);
        Ok(())
    }
}

#[cfg(windows)]
pub struct WinAutostart;

#[cfg(windows)]
const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";

#[cfg(windows)]
impl Autostart for WinAutostart {
    fn get(&self) -> Option<String> {
        use winreg::RegKey;
        use winreg::enums::{HKEY_CURRENT_USER, KEY_READ};
        RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey_with_flags(RUN_KEY, KEY_READ)
            .ok()?
            .get_value::<String, _>(RUN_VALUE)
            .ok()
    }

    fn set(&self, command: Option<&str>) -> io::Result<()> {
        use winreg::RegKey;
        use winreg::enums::HKEY_CURRENT_USER;
        let (key, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(RUN_KEY)?;
        match command {
            Some(c) => key.set_value(RUN_VALUE, &c),
            None => match key.delete_value(RUN_VALUE) {
                Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
                r => r,
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn on_off_and_minimized() {
        let a = MemoryAutostart::default();
        let exe = PathBuf::from(r"C:\Apps\Prisma Launcher\prisma-launcher.exe");
        assert_eq!(state(&a), AutostartState::default());

        apply(&a, &exe, AutostartState { enabled: true, minimized: false }).unwrap();
        assert_eq!(a.get().as_deref(), Some(r#""C:\Apps\Prisma Launcher\prisma-launcher.exe""#));
        assert_eq!(state(&a), AutostartState { enabled: true, minimized: false });

        apply(&a, &exe, AutostartState { enabled: true, minimized: true }).unwrap();
        assert_eq!(
            a.get().as_deref(),
            Some(r#""C:\Apps\Prisma Launcher\prisma-launcher.exe" --minimized"#)
        );
        assert_eq!(state(&a), AutostartState { enabled: true, minimized: true });

        apply(&a, &exe, AutostartState { enabled: false, minimized: true }).unwrap();
        assert_eq!(a.get(), None);
    }

    #[test]
    fn refresh_rewrites_exe_only_when_enabled() {
        let a = MemoryAutostart::default();
        refresh(&a, Path::new(r"C:\novo.exe")).unwrap();
        assert_eq!(a.get(), None);
        a.set(Some(r#""C:\velho.exe" --minimized"#)).unwrap();
        refresh(&a, Path::new(r"C:\novo.exe")).unwrap();
        assert_eq!(a.get().as_deref(), Some(r#""C:\novo.exe" --minimized"#));
    }
}
