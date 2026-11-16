use rusqlite::Connection;

use super::*;

fn version(path: &std::path::Path) -> i64 {
    let c = Connection::open(path).unwrap();
    c.pragma_query_value(None, "user_version", |r| r.get(0))
        .unwrap()
}

#[test]
fn fresh_db_gets_current_version() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    drop(Db::open(&path).unwrap());
    assert_eq!(version(&path), SCHEMA_VERSION);
    assert!(!dir.path().join("library.db.bak").exists());
}

/// Banco estragado não pode travar o launcher nem ser usado meio quebrado: ele sai da
/// frente, com `-wal` e `-shm` junto, e a biblioteca nasce de novo.
#[test]
fn corrupt_db_is_set_aside_and_recreated() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    {
        let c = Connection::open(&path).unwrap();
        c.execute_batch("CREATE TABLE games (id INTEGER); INSERT INTO games VALUES (1);")
            .unwrap();
    }
    // Zera o miolo do arquivo, deixando o cabeçalho: o pragma acusa página inválida.
    let mut bytes = std::fs::read(&path).unwrap();
    for b in bytes.iter_mut().skip(100) {
        *b = 0;
    }
    std::fs::write(&path, &bytes).unwrap();
    std::fs::write(dir.path().join("library.db-wal"), b"lixo").unwrap();

    drop(Db::open(&path).unwrap());

    assert_eq!(version(&path), SCHEMA_VERSION, "banco novo e migrado");
    let guardados: Vec<_> = std::fs::read_dir(dir.path())
        .unwrap()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.contains(".corrompido-"))
        .collect();
    assert!(
        guardados.iter().any(|n| n == "library.db.corrompido-"
            || n.starts_with("library.db.corrompido-") && !n.ends_with("-wal")),
        "o banco estragado tem de sair da frente: {guardados:?}"
    );
    assert!(
        !dir.path().join("library.db-wal").exists(),
        "nenhum -wal órfão pode sobrar ao lado do banco novo"
    );
}

#[test]
fn existing_db_is_backed_up_before_migrating() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    {
        let c = Connection::open(&path).unwrap();
        c.execute_batch("CREATE TABLE legacy (x INTEGER); INSERT INTO legacy VALUES (7);")
            .unwrap();
    }
    drop(Db::open(&path).unwrap());
    let bak = Connection::open(dir.path().join("library.db.bak")).unwrap();
    let x: i64 = bak
        .query_row("SELECT x FROM legacy", [], |r| r.get(0))
        .unwrap();
    assert_eq!(x, 7);
    let v: i64 = bak
        .pragma_query_value(None, "user_version", |r| r.get(0))
        .unwrap();
    assert_eq!(v, 0, "backup keeps the pre-migration version");
    assert_eq!(version(&path), SCHEMA_VERSION);
}

#[test]
fn reopening_is_idempotent() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    drop(Db::open(&path).unwrap());
    drop(Db::open(&path).unwrap());
    assert_eq!(version(&path), SCHEMA_VERSION);
    assert!(!dir.path().join("library.db.bak").exists());
}

#[test]
fn newer_db_is_refused() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    {
        let c = Connection::open(&path).unwrap();
        c.execute_batch("CREATE TABLE t (x INTEGER); PRAGMA user_version = 99;")
            .unwrap();
    }
    match Db::open(&path) {
        Err(DbError::TooNew {
            found: 99,
            supported: SCHEMA_VERSION,
        }) => {}
        other => panic!("unexpected: {:?}", other.map(|_| ())),
    }
    assert_eq!(version(&path), 99);
    assert!(!dir.path().join("library.db.bak").exists());
}

#[test]
fn settings_roundtrip() {
    let db = Db::open_in_memory().unwrap();
    assert_eq!(Settings::get(&db, "tray.on_launch").unwrap(), None);
    Settings::set(&db, "tray.on_launch", "true").unwrap();
    assert_eq!(
        Settings::get(&db, "tray.on_launch").unwrap().as_deref(),
        Some("true")
    );
    Settings::set(&db, "tray.on_launch", "false").unwrap();
    assert_eq!(
        Settings::get(&db, "tray.on_launch").unwrap().as_deref(),
        Some("false")
    );
}

#[test]
fn foreign_keys_are_enforced() {
    let db = Db::open_in_memory().unwrap();
    let r = db.with(|c| c.execute("INSERT INTO game_overrides VALUES (1, 'k', 'v')", []));
    assert!(r.is_err());
}

#[test]
fn negative_user_version_is_refused_without_touching_the_file() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    {
        let c = Connection::open(&path).unwrap();
        c.execute_batch("CREATE TABLE t (x INTEGER); PRAGMA user_version = -3;")
            .unwrap();
    }
    match Db::open(&path) {
        Err(DbError::InvalidVersion { found: -3 }) => {}
        other => panic!("unexpected: {:?}", other.map(|_| ())),
    }
    assert_eq!(version(&path), -3);
    assert!(!dir.path().join("library.db.bak").exists());
}

#[test]
fn busy_timeout_is_five_seconds() {
    let dir = tempfile::tempdir().unwrap();
    let db = Db::open(&dir.path().join("library.db")).unwrap();
    let ms: i64 = db
        .with(|c| c.pragma_query_value(None, "busy_timeout", |r| r.get(0)))
        .unwrap();
    assert_eq!(ms, 5_000);
}

#[test]
fn play_sessions_are_indexed_by_game() {
    let db = Db::open_in_memory().unwrap();
    let n: i64 = db
        .with(|c| {
            c.query_row(
                "SELECT COUNT(*) FROM sqlite_master
                 WHERE type = 'index' AND name = 'play_sessions_game' AND tbl_name = 'play_sessions'",
                [],
                |r| r.get(0),
            )
        })
        .unwrap();
    assert_eq!(n, 1);
}

#[test]
fn v1_database_migrates_to_v2_keeping_rows() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    {
        let c = Connection::open(&path).unwrap();
        c.execute_batch(super::migrations::V1).unwrap();
        c.execute_batch(
            "INSERT INTO games (id, source, source_id, name, install_dir, launch, added_at)
               VALUES (1, 'steam', '10', 'Jogo', 'C:/j', 'x', 5);
             INSERT INTO media (game_id, kind, provider, path, hash)
               VALUES (1, 'cover', 'steam_local', 'a.jpg', 'h');
             PRAGMA user_version = 1;",
        )
        .unwrap();
    }
    let db = Db::open(&path).unwrap();
    let (name, palette): (String, Option<String>) = db
        .with(|c| {
            c.query_row(
                "SELECT g.name, m.palette FROM games g JOIN media m ON m.game_id = g.id",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
        })
        .unwrap();
    assert_eq!(name, "Jogo");
    assert_eq!(palette, None);
    drop(db);
    assert_eq!(version(&path), SCHEMA_VERSION);
    assert!(dir.path().join("library.db.bak").exists());
}

#[test]
fn v2_tables_exist() {
    let db = Db::open_in_memory().unwrap();
    db.with(|c| {
        c.execute_batch(
            "INSERT INTO games (id, source, source_id, name, install_dir, launch, added_at)
               VALUES (1, 'steam', '10', 'Jogo', 'C:/j', 'x', 5);
             INSERT INTO achievements (game_id, source, api_name, ord, name, description, hidden, rarity)
               VALUES (1, 'steam', 'A1', 0, 'Nome', 'Desc', 0, 12.5);
             INSERT INTO achievement_unlocks VALUES (1, 'steam', 'A1', 99);
             INSERT INTO screenshots (game_id, provider, ord, url) VALUES (1, 'steam', 0, 'http://x/y.jpg');",
        )
    })
    .unwrap();
    let (rarity, at, url): (f64, i64, String) = db
        .with(|c| {
            c.query_row(
                "SELECT a.rarity, u.unlocked_at, s.url FROM achievements a
                 JOIN achievement_unlocks u ON u.api_name = a.api_name
                 JOIN screenshots s ON s.game_id = a.game_id",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
        })
        .unwrap();
    assert_eq!((rarity, at, url.as_str()), (12.5, 99, "http://x/y.jpg"));
}

#[test]
fn v3_resets_empty_palettes_to_null() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    drop(Db::open(&path).unwrap());
    {
        let c = Connection::open(&path).unwrap();
        c.execute_batch(
            "INSERT INTO games (id, source, source_id, name, install_dir, launch, added_at)
               VALUES (1, 's', '1', 'G', 'C:/G', 'x', 0);
             INSERT INTO media VALUES (1, 'cover', 'a', 'p', NULL, 'h', '[]');
             INSERT INTO media VALUES (1, 'background', 'a', 'p', NULL, 'h', '[\"#a\",\"#b\"]');
             INSERT INTO media VALUES (1, 'logo', 'a', 'p', NULL, 'h', NULL);
             DROP TABLE IF EXISTS art_attempts;
             DROP TABLE IF EXISTS ach_icon_failures;
             ALTER TABLE games DROP COLUMN steam_playtime_secs;
             DROP TABLE IF EXISTS smart_lists;
             PRAGMA user_version = 2;",
        )
        .unwrap();
    }
    drop(Db::open(&path).unwrap());
    assert_eq!(version(&path), SCHEMA_VERSION);
    let c = Connection::open(&path).unwrap();
    let get = |kind: &str| -> Option<String> {
        c.query_row("SELECT palette FROM media WHERE kind = ?1", [kind], |r| {
            r.get(0)
        })
        .unwrap()
    };
    assert_eq!(get("cover"), None);
    assert_eq!(get("background").as_deref(), Some(r##"["#a","#b"]"##));
    assert_eq!(get("logo"), None);
}

/// Banco na V3 com uma capa marcada "sem cor", uma de duas cores e um logo.
fn v3_db_with_palettes(path: &std::path::Path) {
    drop(Db::open(path).unwrap());
    let c = Connection::open(path).unwrap();
    c.execute_batch(
        "INSERT INTO games (id, source, source_id, name, install_dir, launch, added_at)
           VALUES (1, 's', '1', 'G', 'C:/G', 'x', 0);
         INSERT INTO media VALUES (1, 'cover', 'a', 'p', NULL, 'h', '[]');
         INSERT INTO media VALUES (1, 'background', 'a', 'p', NULL, 'h', '[\"#a\",\"#b\"]');
         INSERT INTO media VALUES (1, 'logo', 'a', 'p', NULL, 'h', NULL);
         DROP TABLE IF EXISTS art_attempts;
         DROP TABLE IF EXISTS ach_icon_failures;
         ALTER TABLE games DROP COLUMN steam_playtime_secs;
             DROP TABLE IF EXISTS smart_lists;
             PRAGMA user_version = 3;",
    )
    .unwrap();
}

fn palette_of_kind(path: &std::path::Path, kind: &str) -> Option<String> {
    let c = Connection::open(path).unwrap();
    c.query_row("SELECT palette FROM media WHERE kind = ?1", [kind], |r| {
        r.get(0)
    })
    .unwrap()
}

#[test]
fn v4_resets_empty_palettes_to_null() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    v3_db_with_palettes(&path);
    drop(Db::open(&path).unwrap());
    assert_eq!(version(&path), SCHEMA_VERSION);
    assert_eq!(palette_of_kind(&path, "cover"), None);
    assert_eq!(
        palette_of_kind(&path, "background").as_deref(),
        Some(r##"["#a","#b"]"##)
    );
    assert_eq!(palette_of_kind(&path, "logo"), None);
}

#[test]
fn v4_backs_up_before_migrating() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    v3_db_with_palettes(&path);
    drop(Db::open(&path).unwrap());
    let bak = dir.path().join("library.db.bak");
    assert!(bak.exists());
    assert_eq!(version(&bak), 3, "o backup guarda a versão de antes");
    assert_eq!(
        palette_of_kind(&bak, "cover").as_deref(),
        Some("[]"),
        "o backup guarda a marca antiga"
    );
}

#[test]
fn v4_is_idempotent() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    v3_db_with_palettes(&path);
    drop(Db::open(&path).unwrap());
    // O backfill recalcula; uma arte que continua sem cor volta a '[]' e não é zerada de novo.
    Connection::open(&path)
        .unwrap()
        .execute("UPDATE media SET palette = '[]' WHERE kind = 'cover'", [])
        .unwrap();
    std::fs::remove_file(dir.path().join("library.db.bak")).unwrap();
    drop(Db::open(&path).unwrap());
    assert_eq!(version(&path), SCHEMA_VERSION);
    assert_eq!(palette_of_kind(&path, "cover").as_deref(), Some("[]"));
    assert!(!dir.path().join("library.db.bak").exists());
    // Aplicar o SQL da V4 duas vezes dá o mesmo resultado.
    let c = Connection::open(&path).unwrap();
    for _ in 0..2 {
        c.execute_batch(super::migrations::V4).unwrap();
    }
    drop(c);
    assert_eq!(palette_of_kind(&path, "cover"), None);
    assert_eq!(
        palette_of_kind(&path, "background").as_deref(),
        Some(r##"["#a","#b"]"##)
    );
}

#[test]
fn v7_resets_empty_marks_and_keeps_palettes() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    v3_db_with_palettes(&path);
    // Volta a marca "sem cor" e põe o banco na V6, como estava antes da segunda passada.
    let c = Connection::open(&path).unwrap();
    c.execute_batch(
        "UPDATE media SET palette = '[]' WHERE kind = 'cover';
         CREATE TABLE art_attempts (game_id INTEGER, kind TEXT, provider TEXT, tried_at INTEGER);
         CREATE TABLE ach_icon_failures (url TEXT PRIMARY KEY, failed_at INTEGER NOT NULL);
         PRAGMA user_version = 6;",
    )
    .unwrap();
    drop(c);
    drop(Db::open(&path).unwrap());
    assert!(version(&path) >= 7);
    assert_eq!(palette_of_kind(&path, "cover"), None);
    assert_eq!(
        palette_of_kind(&path, "background").as_deref(),
        Some(r##"["#a","#b"]"##)
    );
}

#[test]
fn v8_adds_steam_playtime_with_zero_default() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    drop(Db::open(&path).unwrap());
    let c = Connection::open(&path).unwrap();
    c.execute(
        "INSERT INTO games (source, source_id, name, install_dir, launch, added_at)
         VALUES ('steam', '1', 'Halo', 'C:/Halo', '{}', 1)",
        [],
    )
    .unwrap();
    let secs: i64 = c
        .query_row("SELECT steam_playtime_secs FROM games", [], |r| r.get(0))
        .unwrap();
    assert_eq!(version(&path), SCHEMA_VERSION);
    assert_eq!(secs, 0);
}

#[test]
fn v9_creates_smart_lists_on_a_v8_db_keeping_games() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    drop(Db::open(&path).unwrap());
    {
        let c = Connection::open(&path).unwrap();
        c.execute_batch(
            "INSERT INTO games (source, source_id, name, install_dir, launch, added_at)
               VALUES ('steam', '1', 'Halo', 'C:/Halo', '{}', 1);
             DROP TABLE smart_lists;
             PRAGMA user_version = 8;",
        )
        .unwrap();
    }
    let db = Db::open(&path).unwrap();
    assert_eq!(version(&path), SCHEMA_VERSION);
    let id = crate::library::SmartLists::create(&db, "JRPGs", r#"{"v":1}"#, "name_asc", 5).unwrap();
    let all = crate::library::SmartLists::list(&db).unwrap();
    assert_eq!((all[0].id, all[0].name.as_str(), all[0].created_at), (id, "JRPGs", 5));
    let games: i64 = db.with(|c| c.query_row("SELECT COUNT(*) FROM games", [], |r| r.get(0))).unwrap();
    assert_eq!(games, 1);
}
