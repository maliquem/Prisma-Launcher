//! Abertura de URIs e programas atrás de uma trait, com gravador para testes.

use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub trait Shell: Send + Sync {
    fn open_uri(&self, uri: &str) -> io::Result<()>;
    fn spawn(&self, exe: &Path, args: &[String], workdir: Option<&Path>) -> io::Result<()>;
}

#[cfg(windows)]
#[derive(Clone, Copy, Debug, Default)]
pub struct WinShell;

#[cfg(windows)]
impl Shell for WinShell {
    fn open_uri(&self, uri: &str) -> io::Result<()> {
        use windows::Win32::UI::Shell::ShellExecuteW;
        use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
        use windows::core::{HSTRING, w};
        let uri = HSTRING::from(uri);
        // Pode rodar numa thread do pool de bloqueio, sem COM: a documentação do
        // `ShellExecuteW` pede COM iniciado (apartamento único) antes da chamada.
        let _com = crate::sys::thumbs::Com::init();
        // SAFETY: os argumentos são strings terminadas em nulo, válidas durante a chamada.
        let result = unsafe { ShellExecuteW(None, w!("open"), &uri, None, None, SW_SHOWNORMAL) };
        // Valores até 32 indicam erro, e o código vem no próprio retorno (não em GetLastError).
        let code = result.0 as isize;
        if code <= 32 {
            return Err(shell_execute_error(code));
        }
        Ok(())
    }

    fn spawn(&self, exe: &Path, args: &[String], workdir: Option<&Path>) -> io::Result<()> {
        let mut cmd = std::process::Command::new(exe);
        cmd.args(args);
        if let Some(dir) = workdir {
            cmd.current_dir(dir);
        }
        cmd.spawn().map(|_| ())
    }
}

/// Converte o retorno de erro de `ShellExecuteW` (0 a 32) em `io::Error`. Os códigos
/// 2, 3, 5, 8 e 11 já são erros do Win32; os `SE_ERR_*` viram o erro Win32 equivalente.
#[cfg(windows)]
fn shell_execute_error(code: isize) -> io::Error {
    const ERROR_SHARING_VIOLATION: i32 = 32;
    const ERROR_NO_ASSOCIATION: i32 = 1155;
    const ERROR_DDE_FAIL: i32 = 1156;
    const ERROR_DLL_NOT_FOUND: i32 = 1157;
    let os = match code {
        0 => return io::Error::new(io::ErrorKind::OutOfMemory, "ShellExecuteW: out of memory"),
        26 => ERROR_SHARING_VIOLATION,
        27 | 31 => ERROR_NO_ASSOCIATION,
        28..=30 => ERROR_DDE_FAIL,
        32 => ERROR_DLL_NOT_FOUND,
        c => c as i32,
    };
    io::Error::from_raw_os_error(os)
}

#[derive(Clone, Debug, PartialEq)]
pub enum ShellCall {
    Uri(String),
    Spawn {
        exe: PathBuf,
        args: Vec<String>,
        workdir: Option<PathBuf>,
    },
}

/// Grava as chamadas em vez de executá-las.
#[derive(Default)]
pub struct RecordingShell(Mutex<Vec<ShellCall>>);

impl RecordingShell {
    pub fn new() -> Self {
        Self::default()
    }
    pub fn calls(&self) -> Vec<ShellCall> {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
    fn push(&self, c: ShellCall) {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).push(c);
    }
}

impl Shell for RecordingShell {
    fn open_uri(&self, uri: &str) -> io::Result<()> {
        self.push(ShellCall::Uri(uri.to_string()));
        Ok(())
    }
    fn spawn(&self, exe: &Path, args: &[String], workdir: Option<&Path>) -> io::Result<()> {
        self.push(ShellCall::Spawn {
            exe: exe.to_path_buf(),
            args: args.to_vec(),
            workdir: workdir.map(Path::to_path_buf),
        });
        Ok(())
    }
}

#[cfg(all(test, windows))]
mod tests {
    use std::io::ErrorKind;

    use super::shell_execute_error;

    #[test]
    fn shell_execute_codes_become_os_errors() {
        assert_eq!(shell_execute_error(2).kind(), ErrorKind::NotFound);
        assert_eq!(shell_execute_error(5).kind(), ErrorKind::PermissionDenied);
        assert_eq!(shell_execute_error(0).kind(), ErrorKind::OutOfMemory);
        // SE_ERR_NOASSOC e SE_ERR_ASSOCINCOMPLETE → ERROR_NO_ASSOCIATION
        assert_eq!(shell_execute_error(31).raw_os_error(), Some(1155));
        assert_eq!(shell_execute_error(27).raw_os_error(), Some(1155));
        // SE_ERR_SHARE → ERROR_SHARING_VIOLATION; DDE → ERROR_DDE_FAIL; DLL → ERROR_DLL_NOT_FOUND
        assert_eq!(shell_execute_error(26).raw_os_error(), Some(32));
        assert_eq!(shell_execute_error(29).raw_os_error(), Some(1156));
        assert_eq!(shell_execute_error(32).raw_os_error(), Some(1157));
    }
}
