use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::time::Duration;

use launcher_core::Core;
use launcher_core::launch::POLL_SECS;
use launcher_core::paths::Paths;
use tauri::{AppHandle, Manager};
use tracing_appender::non_blocking::WorkerGuard;

/// Pasta do launcher dentro de `%APPDATA%` e `%LOCALAPPDATA%`.
const APP_DIR: &str = "Prisma Launcher";

/// Estado compartilhado pelos comandos.
pub struct AppState {
    pub core: Arc<Core>,
    /// Há uma atualização da biblioteca em andamento?
    pub refreshing: Arc<AtomicBool>,
    /// Mantém o log em arquivo vivo até o fim do programa.
    pub _log_guard: Option<WorkerGuard>,
}

/// `%APPDATA%\Prisma Launcher\library.db`; mídia e logs em `%LOCALAPPDATA%\Prisma Launcher`.
/// Cria a pasta de logs (o núcleo exige que ela exista antes de `init_logging`).
pub fn resolve_paths(app: &AppHandle) -> Result<Paths, Box<dyn std::error::Error>> {
    let roaming = app.path().data_dir()?.join(APP_DIR);
    let local = app.path().local_data_dir()?.join(APP_DIR);
    let logs = local.join("logs");
    std::fs::create_dir_all(&roaming)?;
    std::fs::create_dir_all(&logs)?;
    Ok(Paths { db: roaming.join("library.db"), media: local.join("media"), logs })
}

/// Verifica os jogos abertos a cada `POLL_SECS` numa thread própria.
pub fn spawn_tracker_loop(core: Arc<Core>) {
    let spawned = std::thread::Builder::new().name("tracker".into()).spawn(move || {
        loop {
            std::thread::sleep(Duration::from_secs(POLL_SECS));
            // Um pânico numa verificação não pode parar a contagem do tempo de jogo.
            if catch_unwind(AssertUnwindSafe(|| core.tick())).is_err() {
                tracing::error!("tracker tick panicked");
            }
        }
    });
    if let Err(e) = spawned {
        tracing::error!("could not start tracker thread: {e}");
    }
}
