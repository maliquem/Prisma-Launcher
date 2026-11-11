use std::path::Path;

use tracing_appender::non_blocking::WorkerGuard;
use tracing_appender::rolling::{RollingFileAppender, Rotation};

/// Inicia o log em `launcher.AAAA-MM-DD.log` dentro de `logs` (rotação diária, 7 arquivos),
/// no nível INFO. A pasta já precisa existir. Mantenha o guard vivo.
///
/// Se o arquivo de log não puder ser criado, devolve `None` e o programa segue sem log em
/// arquivo (nunca derruba o launcher por causa do log).
pub fn init_logging(logs: &Path) -> Option<WorkerGuard> {
    let appender = match RollingFileAppender::builder()
        .rotation(Rotation::DAILY)
        .filename_prefix("launcher")
        .filename_suffix("log")
        .max_log_files(7)
        .build(logs)
    {
        Ok(a) => a,
        Err(e) => {
            eprintln!("log em arquivo desativado: {e}");
            return None;
        }
    };
    let (writer, guard) = tracing_appender::non_blocking(appender);
    let _ = tracing_subscriber::fmt()
        .with_writer(writer)
        .with_ansi(false)
        .with_max_level(tracing::Level::INFO)
        .try_init();
    Some(guard)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unusable_log_dir_degrades_to_no_file_log() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("not-a-dir");
        std::fs::write(&file, b"x").unwrap();
        assert!(init_logging(&file).is_none());
    }
}
