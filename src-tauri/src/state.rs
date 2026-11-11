use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use launcher_core::Core;
use launcher_core::events::CoreEvent;
use launcher_core::launch::POLL_SECS;
use launcher_core::paths::Paths;
use tauri::{AppHandle, Emitter, Manager};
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
    Ok(Paths {
        db: roaming.join("library.db"),
        media: local.join("media"),
        logs,
    })
}

/// Verifica os jogos abertos a cada `POLL_SECS` numa thread própria.
pub fn spawn_tracker_loop(core: Arc<Core>) {
    let spawned = std::thread::Builder::new()
        .name("tracker".into())
        .spawn(move || {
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

/// Repassa um evento do núcleo para a interface (`core-event`).
pub fn emit_core_event(app: &AppHandle, event: CoreEvent) {
    if let Err(e) = app.emit("core-event", event) {
        tracing::warn!("emitting core-event failed: {e}");
    }
}

/// Trabalho que um evento do núcleo pede além de ser repassado à interface.
#[derive(Debug, PartialEq, Eq)]
pub enum FollowUp {
    /// Buscar de novo as conquistas deste jogo.
    Achievements(i64),
}

/// Decide, sem efeito colateral, o que um evento pede em segundo plano.
pub fn follow_up(ev: &CoreEvent) -> Option<FollowUp> {
    match ev {
        CoreEvent::SessionEnded { game_id, .. } => Some(FollowUp::Achievements(*game_id)),
        _ => None,
    }
}

/// Executa o trabalho pedido por `follow_up` fora do callback de eventos, que não pode bloquear.
pub fn spawn_follow_up(core: Arc<Core>, work: FollowUp) {
    tauri::async_runtime::spawn(async move {
        match work {
            FollowUp::Achievements(id) => {
                core.refresh_achievements(Some(id)).await;
            }
        }
    });
}

/// Marca de "atualizando"; solta a marca ao sair de escopo, mesmo se a tarefa falhar.
pub struct RefreshGuard(Arc<AtomicBool>);

impl RefreshGuard {
    /// `None` se já houver uma atualização em andamento.
    pub fn try_start(flag: &Arc<AtomicBool>) -> Option<RefreshGuard> {
        if flag.swap(true, Ordering::SeqCst) {
            None
        } else {
            Some(RefreshGuard(flag.clone()))
        }
    }
}

impl Drop for RefreshGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// Importa as fontes e depois busca metadados numa tarefa em segundo plano, entre os
/// eventos `refreshStarted` e `refreshFinished`. Se já houver uma atualização em curso,
/// não faz nada nem emite eventos e devolve `false`.
pub fn spawn_refresh(app: &AppHandle, core: Arc<Core>, refreshing: &Arc<AtomicBool>) -> bool {
    let Some(guard) = RefreshGuard::try_start(refreshing) else {
        return false;
    };
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        emit_core_event(&app, CoreEvent::RefreshStarted);
        let importer = core.clone();
        match tauri::async_runtime::spawn_blocking(move || importer.import_library()).await {
            Ok(()) => {
                core.process_metadata().await;
                let palettes = core.clone();
                if let Err(e) =
                    tauri::async_runtime::spawn_blocking(move || palettes.backfill_palettes()).await
                {
                    tracing::error!("palette task failed: {e}");
                }
                core.refresh_achievements(None).await;
            }
            Err(e) => tracing::error!("import task failed: {e}"),
        }
        // Solta a marca antes do aviso, para que a interface possa pedir outra logo em seguida.
        drop(guard);
        emit_core_event(&app, CoreEvent::RefreshFinished);
    });
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn session_end_requests_achievement_refresh() {
        let ended = CoreEvent::SessionEnded {
            game_id: 7,
            seconds: 60,
        };
        assert!(matches!(follow_up(&ended), Some(FollowUp::Achievements(7))));
        assert!(follow_up(&CoreEvent::RefreshFinished).is_none());
    }

    #[test]
    fn only_one_refresh_at_a_time() {
        let flag = Arc::new(AtomicBool::new(false));
        let first = RefreshGuard::try_start(&flag).expect("first refresh starts");
        assert!(
            RefreshGuard::try_start(&flag).is_none(),
            "second is ignored while running"
        );
        drop(first);
        assert!(
            RefreshGuard::try_start(&flag).is_some(),
            "free again after the first ends"
        );
    }
}
