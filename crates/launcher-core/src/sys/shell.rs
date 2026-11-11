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
        // SAFETY: os argumentos são strings terminadas em nulo, válidas durante a chamada.
        let result = unsafe { ShellExecuteW(None, w!("open"), &uri, None, None, SW_SHOWNORMAL) };
        // Valores até 32 indicam erro.
        if result.0 as isize <= 32 {
            return Err(io::Error::last_os_error());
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

#[derive(Clone, Debug, PartialEq)]
pub enum ShellCall {
    Uri(String),
    Spawn { exe: PathBuf, args: Vec<String>, workdir: Option<PathBuf> },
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
