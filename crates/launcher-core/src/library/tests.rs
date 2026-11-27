use rusqlite::Connection;

use super::*;
use crate::sources::SourceId;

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

/// Os Planos 15 e 18 nasceram ambos como V15: um banco na 15 com só uma das tabelas ganha a outra na V16.
#[test]
fn db_at_15_from_either_plan_gets_both_tables() {
    for missing in ["store_links", "pcgw"] {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("library.db");
        drop(Db::open(&path).unwrap());
        Connection::open(&path)
            .unwrap()
            .execute_batch(&format!("DROP TABLE {missing}; PRAGMA user_version = 15;"))
            .unwrap();
        drop(Db::open(&path).unwrap());
        assert_eq!(version(&path), SCHEMA_VERSION);
        let n: i64 = Connection::open(&path)
            .unwrap()
            .query_row("SELECT count(*) FROM sqlite_master WHERE name = ?1", [missing], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 1, "{missing}");
    }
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
             DROP TABLE IF EXISTS smart_lists; DROP TABLE IF EXISTS companion_runs; DROP TABLE IF EXISTS game_scripts; DROP TABLE IF EXISTS game_companions; DROP TABLE IF EXISTS game_actions; DROP TABLE IF EXISTS game_links; DROP TABLE IF EXISTS game_terms; DROP TABLE IF EXISTS terms; ALTER TABLE games DROP COLUMN modified_at;
             ALTER TABLE games DROP COLUMN graphics_api;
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
             DROP TABLE IF EXISTS smart_lists; DROP TABLE IF EXISTS companion_runs; DROP TABLE IF EXISTS game_scripts; DROP TABLE IF EXISTS game_companions; DROP TABLE IF EXISTS game_actions; DROP TABLE IF EXISTS game_links; DROP TABLE IF EXISTS game_terms; DROP TABLE IF EXISTS terms; ALTER TABLE games DROP COLUMN modified_at;
             ALTER TABLE games DROP COLUMN graphics_api;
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
             DROP TABLE smart_lists; DROP TABLE IF EXISTS companion_runs; DROP TABLE IF EXISTS game_scripts; DROP TABLE IF EXISTS game_companions; DROP TABLE IF EXISTS game_actions; DROP TABLE IF EXISTS game_links; DROP TABLE IF EXISTS game_terms; DROP TABLE IF EXISTS terms; ALTER TABLE games DROP COLUMN modified_at;
             ALTER TABLE games DROP COLUMN graphics_api;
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

#[test]
fn v10_migrates_a_v9_db_with_games_and_backs_up() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    drop(Db::open(&path).unwrap());
    {
        let c = Connection::open(&path).unwrap();
        c.execute_batch(
            "DROP TABLE companion_runs; DROP TABLE game_scripts; DROP TABLE game_companions;
             DROP TABLE game_actions; DROP TABLE game_links; DROP TABLE game_terms; DROP TABLE terms;
             ALTER TABLE games DROP COLUMN modified_at;
             INSERT INTO games (source, source_id, name, install_dir, launch, added_at)
               VALUES ('manual', 'a', 'BoF4', 'C:/BoF4', '{}', 1), ('steam', '1', 'Halo', 'C:/Halo', '{}', 1);
             INSERT INTO game_overrides (game_id, key, value) VALUES (1, 'platform', ' ps1 ');
             ALTER TABLE games DROP COLUMN graphics_api;
             PRAGMA user_version = 9;",
        )
        .unwrap();
    }
    let db = Db::open(&path).unwrap();
    assert_eq!(version(&path), SCHEMA_VERSION);
    assert!(dir.path().join("library.db.bak").exists(), "backup antes de migrar");
    let (platform, completion) = db
        .with(|c| {
            Ok((
                Terms::get(c, 1, TermField::Platform)?,
                Terms::suggest(c, TermField::Completion)?,
            ))
        })
        .unwrap();
    assert_eq!(platform, ["ps1"], "override platform vira termo");
    assert_eq!(completion.len(), 7);
    let ov = crate::library::Games::overrides(&db, 1).unwrap();
    assert_eq!(ov.get("terms.platform").map(String::as_str), Some("1"));
    assert!(!ov.contains_key("platform"));
    let games: i64 = db.with(|c| c.query_row("SELECT COUNT(*) FROM games", [], |r| r.get(0))).unwrap();
    assert_eq!(games, 2);
}

fn db_with_game() -> Db {
    let db = Db::open_in_memory().unwrap();
    db.with(|c| {
        c.execute_batch(
            "INSERT INTO games (source, source_id, name, install_dir, launch, added_at)
               VALUES ('steam', '1', 'Halo', 'C:/Halo', '{}', 1), ('steam', '2', 'Doom', 'C:/Doom', '{}', 1);",
        )
    })
    .unwrap();
    db
}

fn names(v: &[&str]) -> Vec<String> {
    v.iter().map(|s| s.to_string()).collect()
}

#[test]
fn terms_single_refuses_two_values() {
    let db = db_with_game();
    db.with(|c| {
        assert!(Terms::set(c, 1, TermField::Series, &names(&["Halo", "Outra"])).is_err());
        Terms::set(c, 1, TermField::Genres, &names(&["FPS", "Ação"]))?;
        assert_eq!(Terms::get(c, 1, TermField::Genres)?, ["FPS", "Ação"], "na ordem dada");
        Ok(())
    })
    .unwrap();
}

#[test]
fn terms_remove_orphans() {
    let db = db_with_game();
    db.with(|c| {
        Terms::set(c, 1, TermField::Genres, &names(&["FPS", "RPG"]))?;
        Terms::set(c, 2, TermField::Genres, &names(&["FPS"]))?;
        Terms::set(c, 1, TermField::Genres, &names(&["FPS"]))?;
        assert_eq!(Terms::suggest(c, TermField::Genres)?, ["FPS"]);
        Terms::set(c, 1, TermField::Genres, &[])?;
        Terms::set(c, 2, TermField::Genres, &[])?;
        assert!(Terms::suggest(c, TermField::Genres)?.is_empty());
        Ok(())
    })
    .unwrap();
}

#[test]
fn completion_starts_with_seven_terms() {
    let db = db_with_game();
    db.with(|c| {
        let all = Terms::suggest(c, TermField::Completion)?;
        assert_eq!(all.len(), 7);
        assert!(all.contains(&"Não jogado".to_string()));
        Terms::set(c, 1, TermField::Completion, &names(&["Jogando"]))?;
        Terms::set(c, 1, TermField::Completion, &[])?;
        assert_eq!(Terms::suggest(c, TermField::Completion)?.len(), 7, "não são órfãos");
        Ok(())
    })
    .unwrap();
}

#[test]
fn edit_lists_roundtrip() {
    let db = db_with_game();
    db.with(|c| {
        let link = Link { name: "Wiki".into(), url: "https://wiki".into() };
        Links::replace(c, 1, &[link.clone()])?;
        assert_eq!(Links::list(c, 1)?, [link]);

        let a = Action {
            id: None,
            name: "Mods".into(),
            is_play: true,
            kind: ActionKind::File,
            tracking: Tracking::Process,
            path: "C:/Halo/mod.exe".into(),
            args: String::new(),
            workdir: String::new(),
            profile_id: None,
        };
        Actions::replace(c, 1, &[a.clone()])?;
        let saved = Actions::list(c, 1)?;
        let id = saved[0].id.unwrap();
        let renamed = Action { id: Some(id), name: "Mods 2".into(), ..a.clone() };
        Actions::replace(c, 1, &[a.clone(), renamed])?;
        let saved = Actions::list(c, 1)?;
        assert_eq!(saved[1].id, Some(id), "id mantido");
        assert_eq!(saved[1].name, "Mods 2");
        assert_eq!(saved[1].tracking, Tracking::Process);

        let comp = Companion { path: "C:/x.exe".into(), args: String::new(), close_on_exit: true };
        Companions::replace(c, 1, &[comp.clone()])?;
        assert_eq!(Companions::list(c, 1)?, [comp]);

        assert_eq!(Scripts::get(c, 1, Stage::Pre)?, Script::default());
        Scripts::set(c, 1, Stage::Pre, "exit 1", false)?;
        assert_eq!(Scripts::get(c, 1, Stage::Pre)?, Script { body: "exit 1".into(), run_global: false });

        CompanionRuns::add(c, 1, 42, "x.exe", 10)?;
        assert_eq!(CompanionRuns::all(c)?.len(), 1);
        CompanionRuns::remove(c, 1, 42)?;
        assert!(CompanionRuns::list(c, 1)?.is_empty());
        Ok(())
    })
    .unwrap();
}

/// Causa provável da corrupção do Plano 4: o `.db` copiado ou restaurado sem o `-wal` dele.
/// Depois do checkpoint de saída, o `.db` sozinho tem tudo e passa no `integrity_check`.
#[test]
fn checkpoint_leaves_db_complete_without_wal() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    let db = Db::open(&path).unwrap();
    db.with(|c| {
        for i in 0..300 {
            c.execute(
                "INSERT INTO settings (key, value) VALUES (?1, ?2)",
                (format!("k{i}"), "x".repeat(200)),
            )?;
        }
        Ok(())
    })
    .unwrap();
    db.checkpoint().unwrap();
    let wal = dir.path().join("library.db-wal");
    assert_eq!(std::fs::metadata(&wal).map(|m| m.len()).unwrap_or(0), 0, "-wal zerado");

    // Cópia só do `.db` com o banco ainda aberto, como no roteiro antigo.
    let copy_dir = tempfile::tempdir().unwrap();
    let copy = copy_dir.path().join("library.db");
    std::fs::copy(&path, &copy).unwrap();
    let c = Connection::open(&copy).unwrap();
    let ok: String = c.query_row("PRAGMA integrity_check", [], |r| r.get(0)).unwrap();
    assert_eq!(ok, "ok");
    let n: i64 = c
        .query_row("SELECT COUNT(*) FROM settings WHERE key LIKE 'k%'", [], |r| r.get(0))
        .unwrap();
    assert_eq!(n, 300);
    assert_eq!(version(&copy), SCHEMA_VERSION);
}

#[test]
fn v15_creates_store_links_on_a_v14_db_keeping_games() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    drop(Db::open(&path).unwrap());
    {
        let c = Connection::open(&path).unwrap();
        c.execute_batch(
            "INSERT INTO games (source, source_id, name, install_dir, launch, added_at)
               VALUES ('steam', '1', 'Halo', 'C:/Halo', '{}', 1);
             DROP TABLE store_links;
             PRAGMA user_version = 14;",
        )
        .unwrap();
    }
    let db = Db::open(&path).unwrap();
    assert_eq!(version(&path), SCHEMA_VERSION);
    StoreLinks::set_many(&db, SourceId::Epic, &[("Sugar".into(), "ns1".into())]).unwrap();
    let games: i64 = db.with(|c| c.query_row("SELECT COUNT(*) FROM games", [], |r| r.get(0))).unwrap();
    assert_eq!(games, 1);
}

mod owned {
    use super::*;
    use crate::clock::FakeClock;
    use crate::sources::{ImportedGame, LaunchSpec};
    use crate::stores::OwnedGame;

    fn owned(id: &str, name: &str) -> OwnedGame {
        OwnedGame { source_id: id.into(), name: name.into() }
    }

    fn imported(id: &str, name: &str) -> ImportedGame {
        ImportedGame {
            source: SourceId::Epic,
            source_id: id.into(),
            name: name.into(),
            install_dir: "C:/Epic/Sugar".into(),
            launch: LaunchSpec::Uri { uri: "com.epicgames.launcher://apps/Sugar?action=launch".into() },
        }
    }

    #[test]
    fn add_owned_inserts_not_installed_rows_with_the_install_uri() {
        let db = Db::open_in_memory().unwrap();
        let ids = Games::add_owned(&db, &FakeClock::new(5), SourceId::Epic, &[owned("Sugar", "Sugar Game")]).unwrap();
        assert_eq!(ids.len(), 1);
        let g = Games::get(&db, ids[0]).unwrap().unwrap();
        assert!(!g.installed);
        assert_eq!((g.name.as_str(), g.source_id.as_str()), ("Sugar Game", "Sugar"));
        assert_eq!(
            g.launch,
            LaunchSpec::Uri { uri: "com.epicgames.launcher://apps/Sugar?action=install".into() }
        );
    }

    #[test]
    fn add_owned_never_touches_an_existing_row() {
        let db = Db::open_in_memory().unwrap();
        let clock = FakeClock::new(5);
        Games::reconcile(&db, &clock, SourceId::Epic, &[imported("Sugar", "Nome Local")]).unwrap();
        let ids = Games::add_owned(&db, &clock, SourceId::Epic, &[owned("Sugar", "Outro Nome")]).unwrap();
        assert!(ids.is_empty());
        let g = Games::list(&db).unwrap().remove(0);
        assert!(g.installed);
        assert_eq!(g.name, "Nome Local");
    }

    #[test]
    fn installing_later_flips_the_same_row_to_installed() {
        let db = Db::open_in_memory().unwrap();
        let clock = FakeClock::new(5);
        let id = Games::add_owned(&db, &clock, SourceId::Epic, &[owned("Sugar", "Sugar Game")]).unwrap()[0];
        Games::reconcile(&db, &clock, SourceId::Epic, &[imported("Sugar", "Sugar Game")]).unwrap();
        let all = Games::list(&db).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!((all[0].id, all[0].installed), (id, true));
        // E desinstalar volta a "não instalado" sem apagar: o jogo continua comprado.
        Games::reconcile(&db, &clock, SourceId::Epic, &[]).unwrap();
        assert!(!Games::get(&db, id).unwrap().unwrap().installed);
    }

    #[test]
    fn store_links_round_trip_and_feed_known_ids() {
        let db = Db::open_in_memory().unwrap();
        StoreLinks::set_many(&db, SourceId::Gog, &[("7".into(), "skip".into()), ("8".into(), "game".into())]).unwrap();
        StoreLinks::set_many(&db, SourceId::Gog, &[("7".into(), "game".into())]).unwrap();
        assert_eq!(StoreLinks::get(&db, SourceId::Gog, "7").unwrap().as_deref(), Some("game"));
        assert_eq!(StoreLinks::get(&db, SourceId::Epic, "7").unwrap(), None);
        Games::add_owned(&db, &FakeClock::new(1), SourceId::Gog, &[owned("9", "Nove")]).unwrap();
        let known = Games::known_ids(&db, SourceId::Gog).unwrap();
        assert_eq!(known, ["7", "8", "9"].iter().map(|s| s.to_string()).collect());
        assert!(Games::known_ids(&db, SourceId::Epic).unwrap().is_empty());
    }
}

#[test]
fn v17_joins_store_duplicates_of_a_v16_db_without_losing_anything() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    drop(Db::open(&path).unwrap());
    {
        let c = Connection::open(&path).unwrap();
        c.execute_batch(
            "DROP INDEX games_group;
             ALTER TABLE games DROP COLUMN group_id; ALTER TABLE games DROP COLUMN store_off;
             ALTER TABLE games DROP COLUMN store_default; ALTER TABLE games DROP COLUMN group_lock;
             PRAGMA user_version = 16;
             INSERT INTO games (id, source, source_id, name, install_dir, launch, added_at) VALUES
               (1, 'steam', '1', 'Hades', 'C:/a', '{\"kind\":\"uri\",\"uri\":\"x:\"}', 1),
               (2, 'gog', '2', 'Hades', 'C:/b', '{\"kind\":\"uri\",\"uri\":\"x:\"}', 1),
               (3, 'epic', '3', 'Hades II', 'C:/c', '{\"kind\":\"uri\",\"uri\":\"x:\"}', 1);
             INSERT INTO play_sessions (game_id, started_at, last_seen_at, ended_at)
               VALUES (1, 10, 70, 70), (2, 100, 130, 130);
             INSERT INTO game_overrides (game_id, key, value) VALUES (2, 'sort_name', 'Hades GOG');
             INSERT INTO metadata (game_id, field, provider, value, fetched_at)
               VALUES (2, 'developer', 'gog', 'Supergiant', 1);
             INSERT INTO collections (id, name) VALUES (1, 'Rogue');
             INSERT INTO collection_games (collection_id, game_id) VALUES (1, 2);",
        )
        .unwrap();
    }
    let db = Db::open(&path).unwrap();
    assert_eq!(version(&path), SCHEMA_VERSION);
    let gog = Games::get(&db, 2).unwrap().unwrap();
    assert_eq!(gog.group_id, Some(1));
    assert_eq!((gog.playtime_secs, gog.sort_name.as_str()), (30, "Hades GOG"));
    assert_eq!(gog.collections, [1], "a linha juntada continua na coleção");
    assert_eq!(Games::get(&db, 3).unwrap().unwrap().group_id, None);
    assert_eq!(Games::get(&db, 1).unwrap().unwrap().collections, [1]);
    let counts: (i64, i64, i64) = db
        .with(|c| {
            c.query_row(
                "SELECT (SELECT COUNT(*) FROM games), (SELECT COUNT(*) FROM play_sessions),
                        (SELECT COUNT(*) FROM metadata WHERE game_id = 2)",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
        })
        .unwrap();
    assert_eq!(counts, (3, 2, 1));
}

/// Dois jogos (1 e 2) e a loja 3, juntada na entrada do 1.
fn db_for_sessions() -> Db {
    let db = Db::open_in_memory().unwrap();
    db.with(|c| {
        c.execute_batch(
            "INSERT INTO games (id, source, source_id, name, install_dir, launch, added_at, group_id) VALUES
               (1, 'steam', '1', 'Hades', 'C:/a', '{\"kind\":\"uri\",\"uri\":\"x:\"}', 1, NULL),
               (2, 'gog', '2', 'Doom', 'C:/b', '{\"kind\":\"uri\",\"uri\":\"x:\"}', 1, NULL),
               (3, 'epic', '3', 'Hades', 'C:/c', '{\"kind\":\"uri\",\"uri\":\"x:\"}', 1, 1);",
        )
    })
    .unwrap();
    db
}

#[test]
fn v17_db_gets_afk_columns_and_table() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("library.db");
    drop(Db::open(&path).unwrap());
    {
        let c = Connection::open(&path).unwrap();
        c.execute_batch(
            "DROP TABLE play_afk;
             ALTER TABLE play_sessions DROP COLUMN afk_secs; ALTER TABLE play_sessions DROP COLUMN note;
             ALTER TABLE play_sessions DROP COLUMN manual;
             PRAGMA user_version = 17;
             INSERT INTO games (id, source, source_id, name, install_dir, launch, added_at) VALUES
               (1, 'steam', '1', 'Hades', 'C:/a', '{\"kind\":\"uri\",\"uri\":\"x:\"}', 1);
             INSERT INTO play_sessions (game_id, started_at, last_seen_at, ended_at) VALUES (1, 10, 70, 70);",
        )
        .unwrap();
    }
    let db = Db::open(&path).unwrap();
    assert_eq!(version(&path), SCHEMA_VERSION);
    assert!(dir.path().join("library.db.bak").exists());
    let rows = Sessions::list(&db, 0, i64::MAX, None).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!((rows[0].seconds, rows[0].afk_secs, rows[0].manual, rows[0].note.clone()), (60, 0, false, None));
    assert_eq!(Games::get(&db, 1).unwrap().unwrap().playtime_secs, 60, "nada muda de valor");
    let indexed: bool = db
        .with(|c| c.query_row("SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE name = 'play_afk_session')", [], |r| r.get(0)))
        .unwrap();
    assert!(indexed);
}

#[test]
fn afk_is_discounted_unless_apart() {
    let db = db_for_sessions();
    let s = Sessions::open(&db, 1, 0).unwrap();
    Sessions::afk_open(&db, s, 100).unwrap();
    Sessions::afk_close(&db, s, 400).unwrap();
    Sessions::close(&db, s, 1000).unwrap();
    db.with(|c| c.execute("INSERT INTO game_overrides (game_id, key, value) VALUES (2, 'stats.playtime', '{\"secs\":50,\"since\":5}')", []))
        .unwrap();
    let s2 = Sessions::open(&db, 2, 10).unwrap();
    Sessions::afk_open(&db, s2, 20).unwrap();
    Sessions::close(&db, s2, 110).unwrap();
    let time = |id| Games::get(&db, id).unwrap().unwrap().playtime_secs;
    assert_eq!((time(1), time(2)), (700, 50 + 10), "descontar é o padrão; o trecho aberto fecha no fim");
    Settings::set(&db, "sessions.afk_mode", "apart").unwrap();
    assert_eq!((time(1), time(2)), (1000, 50 + 100));
    Settings::set(&db, "sessions.afk_mode", "discount").unwrap();
    assert_eq!(time(1), 700);
}

#[test]
fn recover_closes_open_afk_at_last_seen() {
    let db = db_for_sessions();
    let s = Sessions::open(&db, 1, 0).unwrap();
    Sessions::afk_open(&db, s, 100).unwrap();
    Sessions::touch(&db, s, 500).unwrap();
    assert_eq!(Sessions::recover(&db).unwrap(), 1);
    let row = &Sessions::list(&db, 0, i64::MAX, None).unwrap()[0];
    assert_eq!((row.ended_at, row.afk_secs, row.afk.clone()), (Some(500), 400, vec![(100, Some(500))]));
}

#[test]
fn list_filters_by_start_and_entry() {
    let db = db_for_sessions();
    for (game, start) in [(1, 100), (3, 300), (2, 200), (1, 900)] {
        let s = Sessions::open(&db, game, start).unwrap();
        Sessions::close(&db, s, start + 50).unwrap();
    }
    let ids = |rows: Vec<SessionRow>| rows.iter().map(|r| (r.game_id, r.started_at)).collect::<Vec<_>>();
    assert_eq!(ids(Sessions::list(&db, 0, i64::MAX, Some(3)).unwrap()), [(1, 900), (1, 300), (1, 100)], "a entrada toda, com o id dela");
    assert_eq!(ids(Sessions::list(&db, 200, 300, None).unwrap()), [(1, 300), (2, 200)]);
    assert!(Sessions::list(&db, 0, i64::MAX, Some(99)).unwrap().is_empty());
}

#[test]
fn manual_sessions_are_validated() {
    let db = db_for_sessions();
    let s = Sessions::open(&db, 1, 1000).unwrap();
    Sessions::close(&db, s, 2000).unwrap();
    let add = |game, a, b| Sessions::add_manual(&db, game, a, b, Some("x"), 5000).unwrap();
    assert_eq!(add(1, 300, 300), Err(SessionError::EndBeforeStart));
    assert_eq!(add(1, 4000, 6000), Err(SessionError::InFuture));
    assert_eq!(add(3, 1500, 2500), Err(SessionError::Overlap), "outra loja da mesma entrada");
    assert!(add(2, 1500, 2500).is_ok(), "outro jogo pode");
    let id = add(1, 2000, 3000).unwrap();
    let open = Sessions::open(&db, 1, 4000).unwrap();
    assert_eq!(add(1, 3500, 4500), Err(SessionError::Overlap), "a aberta vai até agora");
    let row = Sessions::list(&db, 2000, 2000, Some(1)).unwrap().remove(0);
    assert_eq!((row.id, row.manual, row.note.as_deref(), row.seconds), (id, true, Some("x"), 1000));
    assert_eq!(Games::get(&db, 1).unwrap().unwrap().last_played, Some(3000));
    assert_eq!(Sessions::edit(&db, open, 3000, 3100, None, 5000).unwrap(), Err(SessionError::Open));
    assert_eq!(Sessions::delete(&db, open).unwrap(), Err(SessionError::Open));
    assert_eq!(Sessions::delete(&db, 999).unwrap(), Err(SessionError::NotFound));
}

#[test]
fn last_played_follows_edit_and_delete() {
    let db = db_for_sessions();
    let last = || Games::get(&db, 2).unwrap().unwrap().last_played;
    db.with(|c| c.execute("UPDATE games SET last_played = 500 WHERE id = 2", [])).unwrap();
    let a = Sessions::add_manual(&db, 2, 1000, 2000, None, 9000).unwrap().unwrap();
    let b = Sessions::add_manual(&db, 2, 3000, 4000, None, 9000).unwrap().unwrap();
    assert_eq!(Sessions::edit(&db, b, 3000, 3500, None, 9000).unwrap(), Ok(2));
    assert_eq!(last(), Some(3500), "encurtar a última sessão recua a data");
    assert_eq!(Sessions::edit(&db, a, 5000, 6000, None, 9000).unwrap(), Ok(2));
    assert_eq!(last(), Some(6000), "e passar dela avança");
    assert_eq!(Sessions::delete(&db, a).unwrap(), Ok(2));
    assert_eq!(last(), Some(3500));
    assert_eq!(Sessions::delete(&db, b).unwrap(), Ok(2));
    assert_eq!(last(), None, "a data de loja (500) já tinha sido trocada pela das sessões");
}

#[test]
fn edit_clips_afk_and_delete_removes_it() {
    let db = db_for_sessions();
    let s = Sessions::open(&db, 1, 0).unwrap();
    for (a, b) in [(100, 200), (300, 500), (800, 900)] {
        Sessions::afk_open(&db, s, a).unwrap();
        Sessions::afk_close(&db, s, b).unwrap();
    }
    Sessions::close(&db, s, 1000).unwrap();
    assert_eq!(Sessions::edit(&db, s, 400, 1000, Some("nota"), 5000).unwrap(), Ok(1));
    let row = Sessions::list(&db, 0, i64::MAX, None).unwrap().remove(0);
    assert_eq!((row.afk.clone(), row.afk_secs, row.note.as_deref()), (vec![(400, Some(500)), (800, Some(900))], 200, Some("nota")));
    assert_eq!(Sessions::edit(&db, s, 0, 1000, None, 5000).unwrap(), Ok(1), "a própria sessão não conta como sobreposta");
    assert_eq!(Sessions::delete(&db, s).unwrap(), Ok(1));
    assert_eq!(Games::get(&db, 1).unwrap().unwrap().last_played, None, "a data vinha da sessão apagada");
    let left: i64 = db.with(|c| c.query_row("SELECT COUNT(*) FROM play_afk", [], |r| r.get(0))).unwrap();
    assert_eq!(left, 0);
}
