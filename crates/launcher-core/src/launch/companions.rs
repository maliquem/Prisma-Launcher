//! `.exe` companheiros: abertos junto com o jogo e, se marcados, fechados no fim da sessão.

use std::io;
use std::path::Path;
use std::process::Command;

pub trait ProcessControl: Send + Sync {
    /// Abre sem esperar e devolve o pid.
    fn spawn(&self, path: &Path, args: &[String], workdir: Option<&Path>) -> io::Result<u32>;
    /// Fecha o processo e os filhos dele.
    fn kill_tree(&self, pid: u32);
}

pub struct WinProcessControl;

/// `taskkill /T /F /PID`: a árvore toda, sem janela de console.
pub fn kill_tree(pid: u32) {
    let mut cmd = Command::new("taskkill");
    cmd.args(["/T", "/F", "/PID", &pid.to_string()]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    if let Err(e) = cmd.output() {
        tracing::warn!("taskkill {pid}: {e}");
    }
}

impl ProcessControl for WinProcessControl {
    fn spawn(&self, path: &Path, args: &[String], workdir: Option<&Path>) -> io::Result<u32> {
        let mut cmd = Command::new(path);
        cmd.args(args);
        if let Some(dir) = workdir {
            cmd.current_dir(dir);
        }
        Ok(cmd.spawn()?.id())
    }

    fn kill_tree(&self, pid: u32) {
        kill_tree(pid)
    }
}

#[cfg(test)]
pub mod fake {
    use std::sync::{Arc, Mutex};

    use super::*;

    /// Grava `spawn:<caminho>` e `kill:<pid>` no registro compartilhado; os pids começam em 100.
    pub struct FakeProcessControl {
        pub log: Arc<Mutex<Vec<String>>>,
        next: Mutex<u32>,
    }

    impl FakeProcessControl {
        pub fn new(log: Arc<Mutex<Vec<String>>>) -> Self {
            FakeProcessControl { log, next: Mutex::new(100) }
        }
    }

    impl ProcessControl for FakeProcessControl {
        fn spawn(&self, path: &Path, _: &[String], _: Option<&Path>) -> io::Result<u32> {
            self.log.lock().unwrap().push(format!("spawn:{}", path.display()));
            let mut n = self.next.lock().unwrap();
            *n += 1;
            Ok(*n)
        }

        fn kill_tree(&self, pid: u32) {
            self.log.lock().unwrap().push(format!("kill:{pid}"));
        }
    }
}
