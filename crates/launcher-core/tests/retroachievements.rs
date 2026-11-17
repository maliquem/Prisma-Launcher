use std::sync::Arc;
use std::time::Duration;

use launcher_core::achievements::retroachievements::{rom_hash, RetroAchievements};
use launcher_core::achievements::AchievementSource;
use launcher_core::clock::FakeClock;
use launcher_core::library::{Db, Game, Games};
use launcher_core::metadata::Http;
use launcher_core::sources::{ImportedGame, LaunchSpec, SourceId};
use launcher_core::sys::credentials::{Credentials, MemoryCredentials, KEY_RA_KEY, KEY_RA_USER};
use wiremock::matchers::{method, path, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

fn rom_game(rom: &std::path::Path, platform: &str) -> Game {
    let db = Db::open_in_memory().unwrap();
    let g = ImportedGame {
        source: SourceId::Emulator,
        source_id: "r".into(),
        name: "Jogo".into(),
        install_dir: rom.parent().unwrap().into(),
        launch: LaunchSpec::Emulator { rom: rom.into(), profile: None, platform: platform.into() },
    };
    Games::reconcile(&db, &FakeClock::new(1), SourceId::Emulator, &[g]).unwrap();
    Games::list(&db).unwrap().remove(0)
}

fn source(server: &MockServer, with_key: bool) -> RetroAchievements {
    let c = MemoryCredentials::default();
    if with_key {
        c.set(KEY_RA_USER, "ana").unwrap();
        c.set(KEY_RA_KEY, "k").unwrap();
    }
    RetroAchievements::new(Arc::new(Http::new(Duration::ZERO)), Arc::new(c), server.uri())
}

#[tokio::test]
async fn finds_game_by_hash_and_reads_progress() {
    let tmp = tempfile::tempdir().unwrap();
    let rom = tmp.path().join("zelda.gb");
    std::fs::write(&rom, b"cartucho").unwrap();
    let hash = rom_hash("Game Boy", b"cartucho");
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/API_GetGameList.php"))
        .and(query_param("i", "4"))
        .respond_with(ResponseTemplate::new(200).set_body_string(format!(
            r#"[{{"ID": 9, "Title": "Outro", "Hashes": ["ffff"]}}, {{"ID": 42, "Title": "Zelda", "Hashes": ["{}"]}}]"#,
            hash.to_uppercase()
        )))
        .expect(1)
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/API_GetGameInfoAndUserProgress.php"))
        .and(query_param("g", "42"))
        .and(query_param("u", "ana"))
        .respond_with(ResponseTemplate::new(200).set_body_string(
            r#"{"NumDistinctPlayers": 200, "Achievements": {
                "2": {"ID": 2, "Title": "B", "Description": "d", "BadgeName": "222", "NumAwarded": 50, "DisplayOrder": 2},
                "1": {"ID": 1, "Title": "A", "Description": "d", "BadgeName": "111", "NumAwarded": 100, "DisplayOrder": 1,
                      "DateEarned": "1970-01-02 00:00:00"}}}"#,
        ))
        .mount(&server)
        .await;
    let ra = source(&server, true);
    let g = rom_game(&rom, "Game Boy");
    assert!(ra.handles(&g));
    let set = ra.fetch(&g, "pt-BR").await.unwrap().unwrap();
    assert_eq!(set.defs.iter().map(|d| d.name.as_str()).collect::<Vec<_>>(), ["A", "B"]);
    assert_eq!(set.defs[0].rarity, Some(50.0));
    assert_eq!(set.defs[1].icon_locked_url.as_deref(), Some("https://media.retroachievements.org/Badge/222_lock.png"));
    assert_eq!(set.unlocked, [("1".to_string(), 86_400)]);
    // A lista do console vem uma vez só por execução (o `expect(1)` confere ao derrubar o servidor).
    ra.fetch(&g, "pt-BR").await.unwrap();
}

#[tokio::test]
async fn unknown_hash_is_none_and_missing_key_is_error() {
    let tmp = tempfile::tempdir().unwrap();
    let rom = tmp.path().join("hack.nes");
    std::fs::write(&rom, b"x").unwrap();
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/API_GetGameList.php"))
        .respond_with(ResponseTemplate::new(200).set_body_string("[]"))
        .mount(&server)
        .await;
    let g = rom_game(&rom, "NES");
    assert!(source(&server, true).fetch(&g, "en").await.unwrap().is_none());
    assert!(source(&server, false).fetch(&g, "en").await.is_err());
    assert!(!source(&server, true).handles(&rom_game(&rom, "PS1")));
}
