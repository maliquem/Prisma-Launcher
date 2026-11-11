//! Lista de processos em execução atrás de uma trait, com implementação falsa para testes.

use std::path::PathBuf;
use std::sync::Mutex;

pub trait ProcessLister: Send + Sync {
    /// Processos com executável conhecido: `(pid, caminho do exe)`.
    fn running(&self) -> Vec<(u32, PathBuf)>;
}

/// Lista real via `sysinfo`; só atualiza o executável de cada processo.
pub struct SysinfoProcesses {
    system: Mutex<Option<sysinfo::System>>,
}

impl SysinfoProcesses {
    pub fn new() -> Self {
        Self {
            system: Mutex::new(sysinfo::System::new().ok()),
        }
    }
}

impl Default for SysinfoProcesses {
    fn default() -> Self {
        Self::new()
    }
}

impl ProcessLister for SysinfoProcesses {
    fn running(&self) -> Vec<(u32, PathBuf)> {
        use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, UpdateKind};
        let mut guard = self.system.lock().unwrap_or_else(|e| e.into_inner());
        let Some(sys) = guard.as_mut() else {
            return Vec::new();
        };
        sys.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing().with_exe(UpdateKind::OnlyIfNotSet),
        );
        sys.processes()
            .iter()
            .filter_map(|(pid, p)| p.exe().map(|e| (pid.as_u32(), e.to_path_buf())))
            .collect()
    }
}

/// Lista trocável para testes.
#[derive(Default)]
pub struct FakeProcesses(Mutex<Vec<(u32, PathBuf)>>);

impl FakeProcesses {
    pub fn new() -> Self {
        Self::default()
    }
    pub fn set(&self, list: Vec<(u32, PathBuf)>) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = list;
    }
}

impl ProcessLister for FakeProcesses {
    fn running(&self) -> Vec<(u32, PathBuf)> {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
}
