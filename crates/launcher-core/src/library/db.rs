use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use rusqlite::Connection;
use rusqlite::backup::Backup;

use super::migrations::{self, SCHEMA_VERSION};

#[derive(Debug, thiserror::Error)]
pub enum DbError {
    #[error("sqlite: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("io: {0}")]
    Io(#[from] io::Error),
    #[error("database schema {found} is newer than supported {supported}")]
    TooNew { found: i64, supported: i64 },
    #[error("database schema version {found} is invalid")]
    InvalidVersion { found: i64 },
}

pub struct Db {
    conn: Mutex<Connection>,
}

impl Db {
    /// Abre (ou cria) o banco em `path`, fazendo backup e migrando se preciso.
    pub fn open(path: &Path) -> Result<Db, DbError> {
        if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
            std::fs::create_dir_all(parent)?;
        }
        let mut conn = Connection::open(path)?;
        let version = migrations::current_version(&conn)?;
        if version < 0 {
            return Err(DbError::InvalidVersion { found: version });
        }
        if version > SCHEMA_VERSION {
            return Err(DbError::TooNew {
                found: version,
                supported: SCHEMA_VERSION,
            });
        }
        if version < SCHEMA_VERSION && migrations::has_user_tables(&conn)? {
            backup(&conn, &backup_path(path))?;
        }
        configure(&conn)?;
        migrations::migrate(&mut conn)?;
        Ok(Db {
            conn: Mutex::new(conn),
        })
    }

    pub fn open_in_memory() -> Result<Db, DbError> {
        let mut conn = Connection::open_in_memory()?;
        configure(&conn)?;
        migrations::migrate(&mut conn)?;
        Ok(Db {
            conn: Mutex::new(conn),
        })
    }

    pub fn with<T>(
        &self,
        f: impl FnOnce(&Connection) -> rusqlite::Result<T>,
    ) -> Result<T, DbError> {
        // Um pânico em outra thread não corrompe a conexão; segue usando-a.
        let conn = self.conn.lock().unwrap_or_else(|e| e.into_inner());
        Ok(f(&conn)?)
    }
}

/// Quanto uma escrita espera se outra conexão (outra instância) estiver com o banco travado.
const BUSY_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(5);

fn configure(conn: &Connection) -> rusqlite::Result<()> {
    conn.busy_timeout(BUSY_TIMEOUT)?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    // O pragma devolve uma linha com o modo resultante (em memória fica "memory").
    conn.pragma_update_and_check(None, "journal_mode", "WAL", |_| Ok(()))?;
    Ok(())
}

fn backup_path(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(".bak");
    PathBuf::from(name)
}

fn backup(src: &Connection, dest: &Path) -> Result<(), DbError> {
    let mut dst = Connection::open(dest)?;
    let b = Backup::new(src, &mut dst)?;
    b.run_to_completion(64, std::time::Duration::ZERO, None)?;
    Ok(())
}
