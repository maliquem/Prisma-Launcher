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
        // Medido antes de qualquer consulta: `-wal` com conteúdo é fechamento sujo (ao sair, o
        // `checkpoint` o zera).
        let dirty = wal_path(path).metadata().is_ok_and(|m| m.len() > 0);
        let mut conn = Connection::open(path)?;
        // Espera a trava de outro programa antes de julgar o arquivo: travado não é corrompido.
        conn.busy_timeout(BUSY_TIMEOUT)?;
        let mut kept = None;
        let check = dirty || check_due(&conn);
        if check && !quick_check_ok(&conn)? {
            drop(conn);
            let to = set_aside(path)?;
            tracing::error!(
                banco = %path.display(),
                guardado = %to.display(),
                "banco corrompido; guardado de lado e recriado do zero"
            );
            kept = Some(to);
            conn = Connection::open(path)?;
        }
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
        if let Some(kept) = kept {
            // A interface lê esta chave, avisa onde ficou o banco antigo e a apaga.
            conn.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)",
                [RECOVERED_KEY, &kept.display().to_string()],
            )?;
        }
        if check {
            conn.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)",
                [CHECKED_KEY, &unix_now().to_string()],
            )?;
        }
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

    /// Passa o `-wal` inteiro para o `.db` e zera o `-wal`. Chame ao sair: com o launcher
    /// fechado, o `.db` sozinho fica completo, e uma cópia da pasta (ou do `.db` só) não
    /// carrega páginas pela metade.
    pub fn checkpoint(&self) -> Result<(), DbError> {
        self.with(|c| c.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(())))
    }
}

/// Configuração com o caminho do banco corrompido guardado de lado na última abertura.
pub const RECOVERED_KEY: &str = "library.recovered_from";

/// Hora (unix) do último `quick_check`: ele cresce com a biblioteca, então roda depois de fechamento
/// sujo ou uma vez por semana, não a cada abertura.
const CHECKED_KEY: &str = "library.checked_at";
const CHECK_EVERY_SECS: u64 = 7 * 24 * 3600;

fn unix_now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn wal_path(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push("-wal");
    PathBuf::from(name)
}

/// Falta checar? Sem a data (banco novo), data ilegível ou erro ao ler (talvez corrupção): sim.
fn check_due(conn: &Connection) -> bool {
    let at = conn
        .query_row("SELECT value FROM settings WHERE key = ?1", [CHECKED_KEY], |r| r.get::<_, String>(0))
        .ok()
        .and_then(|v| v.parse::<u64>().ok());
    let now = unix_now();
    // Data no futuro (relógio voltou): conferir já, senão a conferência some até o relógio alcançá-la.
    at.is_none_or(|at| now < at || now - at >= CHECK_EVERY_SECS)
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

/// `PRAGMA quick_check`: barato e suficiente para pegar página solta ou árvore quebrada.
/// Banco novo ou vazio passa; só um arquivo estragado reprova. Outro erro (arquivo travado
/// por antivírus ou backup, disco sem acesso) sobe como erro e o banco fica onde está.
fn quick_check_ok(conn: &Connection) -> Result<bool, DbError> {
    match conn.query_row("PRAGMA quick_check(1)", [], |r| r.get::<_, String>(0)) {
        Ok(s) => Ok(s == "ok"),
        Err(e) if is_corruption(&e) => Ok(false),
        Err(e) => Err(e.into()),
    }
}

fn is_corruption(e: &rusqlite::Error) -> bool {
    use rusqlite::ErrorCode::{DatabaseCorrupt, NotADatabase};
    matches!(e.sqlite_error_code(), Some(DatabaseCorrupt | NotADatabase))
}

/// Guarda o banco corrompido com um sufixo único e devolve para onde ele foi. Leva junto
/// o `-wal` e o `-shm`: deixá-los para trás faz o SQLite aplicar páginas velhas no banco
/// novo, que foi justamente o que corrompeu o anterior.
fn set_aside(path: &Path) -> Result<PathBuf, DbError> {
    let suffix = format!(".corrompido-{}", unix_now());
    let with = |p: &Path, extra: &str| -> PathBuf {
        let mut name = p.as_os_str().to_owned();
        name.push(extra);
        PathBuf::from(name)
    };
    let kept = with(path, &suffix);
    std::fs::rename(path, &kept)?;
    for side in ["-wal", "-shm"] {
        let from = with(path, side);
        if from.exists() {
            // Um `-wal` órfão que não sai daqui volta a estragar o banco novo: se o
            // rename falhar, apagar é melhor do que deixar.
            if std::fs::rename(&from, with(&kept, side)).is_err() {
                let _ = std::fs::remove_file(&from);
            }
        }
    }
    Ok(kept)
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

#[cfg(test)]
mod set_aside_tests {
    use super::*;

    /// O `-wal` e o `-shm` saem junto com o banco: um `-wal` órfão ao lado de um banco
    /// novo faz o SQLite aplicar páginas velhas nele, que foi o que corrompeu o anterior.
    #[test]
    fn set_aside_takes_wal_and_shm_along() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("library.db");
        std::fs::write(&path, b"banco").unwrap();
        std::fs::write(dir.path().join("library.db-wal"), b"wal").unwrap();
        std::fs::write(dir.path().join("library.db-shm"), b"shm").unwrap();

        let kept = set_aside(&path).unwrap();

        assert!(kept.is_file(), "o banco foi guardado");
        assert!(!path.exists(), "o caminho do banco ficou livre");
        for side in ["-wal", "-shm"] {
            let orfao = dir.path().join(format!("library.db{side}"));
            assert!(!orfao.exists(), "sobrou {side} órfão");
            let mut nome = kept.as_os_str().to_owned();
            nome.push(side);
            assert!(PathBuf::from(nome).is_file(), "{side} não foi guardado");
        }
    }

    #[test]
    fn only_corruption_sets_the_database_aside() {
        let err = |code| rusqlite::Error::SqliteFailure(rusqlite::ffi::Error::new(code), None);
        assert!(is_corruption(&err(rusqlite::ffi::SQLITE_CORRUPT)));
        assert!(is_corruption(&err(rusqlite::ffi::SQLITE_NOTADB)));
        assert!(!is_corruption(&err(rusqlite::ffi::SQLITE_BUSY)));
        assert!(!is_corruption(&err(rusqlite::ffi::SQLITE_CANTOPEN)));
        assert!(!is_corruption(&err(rusqlite::ffi::SQLITE_IOERR)));
    }

    #[test]
    fn garbage_file_is_set_aside_and_noted() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("library.db");
        std::fs::write(&path, vec![7u8; 8192]).unwrap();
        let db = Db::open(&path).unwrap();
        let noted = db
            .with(|c| c.query_row("SELECT value FROM settings WHERE key = ?1", [RECOVERED_KEY], |r| r.get::<_, String>(0)))
            .unwrap();
        assert!(noted.contains(".corrompido-"), "{noted}");
        assert!(std::path::Path::new(&noted).is_file());
    }

    #[test]
    fn quick_check_is_due_weekly() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("library.db");
        drop(Db::open(&path).unwrap());
        let conn = Connection::open(&path).unwrap();
        assert!(!check_due(&conn), "acabou de checar");
        conn.execute("UPDATE settings SET value = '0' WHERE key = ?1", [CHECKED_KEY]).unwrap();
        assert!(check_due(&conn), "passou de 7 dias");
        conn.execute("UPDATE settings SET value = ?2 WHERE key = ?1", rusqlite::params![CHECKED_KEY, (unix_now() + 3600).to_string()]).unwrap();
        assert!(check_due(&conn), "data no futuro: o relógio voltou");
    }

    #[test]
    fn set_aside_without_wal_works() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("library.db");
        std::fs::write(&path, b"banco").unwrap();
        assert!(set_aside(&path).unwrap().is_file());
    }
}
