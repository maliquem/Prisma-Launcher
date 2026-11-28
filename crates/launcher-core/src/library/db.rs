use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use rusqlite::Connection;
use rusqlite::backup::Backup;
use rusqlite::config::DbConfig;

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
    /// Caminho do arquivo, para a cópia de segurança; `None` em memória.
    path: Option<PathBuf>,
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
        // Até a conferência passar, fechar não faz checkpoint: o fechamento gravaria um `-wal`
        // órfão dentro do `.db` bom, e aí os dois estariam perdidos.
        conn.set_db_config(DbConfig::SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE, true)?;
        let mut recovered = None;
        let check = dirty || check_due(&conn);
        if check && !quick_check_ok(&conn)? {
            drop(conn);
            let (kind, kept) = recover(path)?;
            tracing::error!(
                banco = %path.display(),
                guardado = %kept.display(),
                como = kind,
                "banco corrompido; parte estragada guardada de lado"
            );
            recovered = Some((kind, kept));
            conn = Connection::open(path)?;
        }
        conn.set_db_config(DbConfig::SQLITE_DBCONFIG_NO_CKPT_ON_CLOSE, false)?;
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
        if let Some((kind, kept)) = recovered {
            // A interface lê estas chaves, avisa o que foi feito e onde ficou o arquivo estragado.
            conn.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2), (?3, ?4)",
                [RECOVERED_KEY, &kept.display().to_string(), RECOVERED_KIND_KEY, kind],
            )?;
        }
        if check {
            conn.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)",
                [CHECKED_KEY, &unix_now().to_string()],
            )?;
        }
        let db = Db {
            conn: Mutex::new(conn),
            path: Some(path.to_owned()),
        };
        // Na abertura também: um launcher morto (dev reiniciando, desligamento) nunca chega à saída.
        if let Err(e) = db.save_copy() {
            tracing::warn!(erro = %e, "cópia de segurança do banco na abertura falhou");
        }
        Ok(db)
    }

    pub fn open_in_memory() -> Result<Db, DbError> {
        let mut conn = Connection::open_in_memory()?;
        configure(&conn)?;
        migrations::migrate(&mut conn)?;
        Ok(Db {
            conn: Mutex::new(conn),
            path: None,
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

    /// Grava `library.db.copia` pela API de backup, de onde `Db::open` restaura um banco estragado.
    /// Escreve ao lado e confere com `quick_check` antes de trocar a anterior: a cópia de um banco
    /// estragado nunca apaga a última boa.
    pub fn save_copy(&self) -> Result<(), DbError> {
        let Some(path) = &self.path else { return Ok(()) };
        let dest = with_suffix(path, COPY_SUFFIX);
        let tmp = with_suffix(&dest, ".tmp");
        // Um `-wal` que sobrou de uma gravação interrompida seria aplicado sobre a cópia nova.
        for side in ["", "-wal", "-shm"] {
            let _ = std::fs::remove_file(with_suffix(&tmp, side));
        }
        {
            let conn = self.conn.lock().unwrap_or_else(|e| e.into_inner());
            backup(&conn, &tmp)?;
        }
        if !quick_check_ok(&Connection::open(&tmp)?)? {
            let _ = std::fs::remove_file(&tmp);
            return Err(DbError::Sqlite(rusqlite::Error::SqliteFailure(
                rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_CORRUPT),
                Some("a cópia nova não passou no quick_check; a anterior ficou".into()),
            )));
        }
        std::fs::rename(&tmp, &dest)?;
        Ok(())
    }
}

/// Configuração com o caminho do arquivo estragado guardado de lado na última abertura.
pub const RECOVERED_KEY: &str = "library.recovered_from";
/// O que a abertura fez com o banco estragado: `wal` (só o `-wal` saiu, o banco ficou), `copy`
/// (voltou a `library.db.copia`) ou `new` (biblioteca nova).
pub const RECOVERED_KIND_KEY: &str = "library.recovered_kind";
/// Cópia de segurança verificada, gravada a cada abertura e saída (`Db::save_copy`).
const COPY_SUFFIX: &str = ".copia";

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

fn with_suffix(path: &Path, extra: &str) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(extra);
    PathBuf::from(name)
}

fn wal_path(path: &Path) -> PathBuf {
    with_suffix(path, "-wal")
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

/// Banco que reprovou no `quick_check`: guarda de lado só o que estragou e devolve o que fez
/// (`RECOVERED_KIND_KEY`) e para onde foi o arquivo. Causa achada (cópia de 11/11): um `-wal` de
/// outro banco ao lado do `.db` (pasta restaurada por cima sem apagar o `-wal`), que o SQLite aplica
/// por não ter como saber que não é dele. Por isso o `-wal` sai primeiro e o `.db` é conferido
/// sozinho; só se ele também estiver estragado sai, e a cópia de segurança entra no lugar.
fn recover(path: &Path) -> Result<(&'static str, PathBuf), DbError> {
    let kept = with_suffix(path, &format!(".corrompido-{}", unix_now()));
    if set_aside_wal(path, &kept) && quick_check_ok(&Connection::open(path)?)? {
        return Ok(("wal", wal_path(&kept)));
    }
    std::fs::rename(path, &kept)?;
    if restore_copy(path)? {
        return Ok(("copy", kept));
    }
    Ok(("new", kept))
}

/// Leva `-wal` e `-shm` para junto de `kept`; diz se havia um `-wal` com conteúdo. Deixá-los para
/// trás faz o SQLite aplicar páginas de outro momento no banco, que é o que o estraga.
fn set_aside_wal(path: &Path, kept: &Path) -> bool {
    let had_wal = wal_path(path).metadata().is_ok_and(|m| m.len() > 0);
    for side in ["-wal", "-shm"] {
        let from = with_suffix(path, side);
        // Um `-wal` órfão que não sai daqui volta a estragar o banco: se o rename falhar, apagar
        // é melhor do que deixar.
        if from.exists() && std::fs::rename(&from, with_suffix(kept, side)).is_err() {
            let _ = std::fs::remove_file(&from);
        }
    }
    had_wal
}

/// Põe `library.db.copia` em `path` (que está livre) se ela existir e passar no `quick_check`.
fn restore_copy(path: &Path) -> Result<bool, DbError> {
    let copy = with_suffix(path, COPY_SUFFIX);
    if !copy.is_file() {
        return Ok(false);
    }
    let src = Connection::open(&copy)?;
    if !quick_check_ok(&src)? {
        tracing::error!(copia = %copy.display(), "a cópia de segurança também está estragada");
        return Ok(false);
    }
    backup(&src, path)?;
    Ok(true)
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

        let (kind, kept) = recover(&path).unwrap();

        assert_eq!(kind, "new", "sem cópia de segurança, biblioteca nova");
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
        assert!(recover(&path).unwrap().1.is_file());
    }

    fn setting(path: &Path, key: &str) -> Option<String> {
        let c = Connection::open(path).unwrap();
        c.query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| r.get(0)).ok()
    }

    fn fill(db: &Db, prefix: &str, n: usize, size: usize) {
        db.with(|c| {
            for i in 0..n {
                c.execute(
                    "INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)",
                    (format!("{prefix}{i:04}"), "x".repeat(size)),
                )?;
            }
            Ok(())
        })
        .unwrap();
    }

    /// A causa da corrupção de 11/11, reproduzida: o `-wal` de outro banco ao lado de um `.db` bom
    /// (pasta restaurada por cima, que não apaga o `-wal` que sobrou). O SQLite aplica o `-wal` e
    /// as páginas dos dois bancos se misturam ("2nd reference to page" na cópia dela). A abertura
    /// tira só o `-wal` do caminho e o banco fica inteiro.
    #[test]
    fn orphan_wal_of_another_db_is_set_aside_and_the_db_kept() {
        let other = tempfile::tempdir().unwrap();
        let other_db = Db::open(&other.path().join("library.db")).unwrap();
        fill(&other_db, "b", 400, 300);
        other_db.checkpoint().unwrap();
        other_db.with(|c| c.execute_batch("PRAGMA wal_autocheckpoint = 0")).unwrap();
        fill(&other_db, "c", 300, 500);
        let orphan = std::fs::read(other.path().join("library.db-wal")).unwrap();
        assert!(!orphan.is_empty());
        drop(other_db);

        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("library.db");
        let db = Db::open(&path).unwrap();
        fill(&db, "a", 200, 100);
        db.checkpoint().unwrap();
        drop(db);
        // A pasta "restaurada": `.db` bom, sem a cópia de segurança, e o `-wal` do outro banco.
        std::fs::remove_file(with_suffix(&path, COPY_SUFFIX)).unwrap();
        std::fs::write(wal_path(&path), &orphan).unwrap();

        // Sem a correção: um SQLite qualquer aplica o `-wal` órfão e o banco estraga.
        let mirror = tempfile::tempdir().unwrap();
        let mirrored = mirror.path().join("library.db");
        std::fs::copy(&path, &mirrored).unwrap();
        std::fs::copy(wal_path(&path), wal_path(&mirrored)).unwrap();
        assert!(!quick_check_ok(&Connection::open(&mirrored).unwrap()).unwrap(), "o -wal órfão estraga o banco");

        let db = Db::open(&path).unwrap();
        let (n, kind): (i64, String) = db
            .with(|c| {
                let n = c.query_row("SELECT COUNT(*) FROM settings WHERE key LIKE 'a%'", [], |r| r.get(0))?;
                let kind = c.query_row("SELECT value FROM settings WHERE key = ?1", [RECOVERED_KIND_KEY], |r| r.get(0))?;
                Ok((n, kind))
            })
            .unwrap();
        assert_eq!((n, kind.as_str()), (200, "wal"), "o banco bom ficou inteiro");
        let kept = db.with(|c| c.query_row("SELECT value FROM settings WHERE key = ?1", [RECOVERED_KEY], |r| r.get::<_, String>(0))).unwrap();
        assert!(kept.ends_with("-wal") && Path::new(&kept).is_file(), "o -wal órfão foi guardado: {kept}");
    }

    /// O `.db` estragado de verdade sai e a cópia de segurança da última abertura entra no lugar:
    /// jogos avulsos, listas e coleções não se perdem.
    #[test]
    fn broken_db_is_restored_from_the_copy() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("library.db");
        let db = Db::open(&path).unwrap();
        fill(&db, "a", 50, 100);
        db.checkpoint().unwrap();
        db.save_copy().unwrap();
        drop(db);
        let mut bytes = std::fs::read(&path).unwrap();
        for b in bytes.iter_mut().skip(100) {
            *b = 0;
        }
        std::fs::write(&path, &bytes).unwrap();
        // `-wal` com conteúdo: fechamento sujo, a abertura confere o banco.
        std::fs::write(wal_path(&path), b"lixo").unwrap();

        let db = Db::open(&path).unwrap();
        let n: i64 = db.with(|c| c.query_row("SELECT COUNT(*) FROM settings WHERE key LIKE 'a%'", [], |r| r.get(0))).unwrap();
        assert_eq!(n, 50, "os dados voltaram da cópia");
        drop(db);
        assert_eq!(setting(&path, RECOVERED_KIND_KEY).as_deref(), Some("copy"));
        let kept = setting(&path, RECOVERED_KEY).unwrap();
        assert!(kept.contains(".corrompido-") && Path::new(&kept).is_file(), "{kept}");
    }

    /// A cópia nova só troca a anterior se passar no `quick_check`; sem banco por trás (em memória)
    /// não há cópia.
    #[test]
    fn save_copy_writes_a_checked_copy() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("library.db");
        let db = Db::open(&path).unwrap();
        fill(&db, "a", 10, 10);
        db.save_copy().unwrap();
        let copy = with_suffix(&path, COPY_SUFFIX);
        assert_eq!(setting(&copy, "a0009").as_deref(), Some("xxxxxxxxxx"));
        assert!(!with_suffix(&copy, ".tmp").exists(), "o temporário não sobra");
        Db::open_in_memory().unwrap().save_copy().unwrap();
    }
}
