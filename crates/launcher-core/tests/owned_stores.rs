//! Jogos comprados (Steam, Epic, GOG) e conquistas da Epic e da GOG, contra servidores falsos (sem rede real).

use std::collections::HashSet;
use std::fs;
use std::sync::Arc;

use launcher_core::achievements::AchievementSource;
use launcher_core::clock::FakeClock;
use launcher_core::library::{Db, Entries, Game, Games, StoreLinks};
use launcher_core::metadata::Http;
use launcher_core::sources::{ImportedGame, LaunchSpec, SourceId};
use launcher_core::stores::epic::{EpicAchievements, EpicLibrary, EpicUrls};
use launcher_core::stores::gog::{GogAchievements, GogLibrary, GogUrls};
use launcher_core::stores::steam::SteamOwned;
use launcher_core::stores::{OwnedGame, Store, StoreError};
use launcher_core::sys::credentials::{
    Credentials, KEY_EPIC_SESSION, KEY_GOG_SESSION, KEY_STEAM_WEB_API, MemoryCredentials,
};
use serde_json::json;
use wiremock::matchers::{body_string_contains, header, method, path, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

fn http() -> Arc<Http> {
    Arc::new(Http::new(std::time::Duration::ZERO))
}

fn ok(body: serde_json::Value) -> ResponseTemplate {
    ResponseTemplate::new(200).set_body_json(body)
}

fn ids(list: &[&str]) -> HashSet<String> {
    list.iter().map(|s| s.to_string()).collect()
}

fn names(games: &[OwnedGame]) -> Vec<&str> {
    let mut v: Vec<&str> = games.iter().map(|g| g.source_id.as_str()).collect();
    v.sort();
    v
}

fn game_row(db: &Db, source: SourceId, source_id: &str) -> Game {
    let g = ImportedGame {
        source,
        source_id: source_id.into(),
        name: "Jogo".into(),
        install_dir: "C:/Jogo".into(),
        launch: LaunchSpec::Uri { uri: "x://run".into() },
    };
    Games::reconcile(db, &FakeClock::new(1), source, &[g]).unwrap();
    Games::list(db).unwrap().into_iter().find(|g| g.source_id == source_id).unwrap()
}

// --- Epic ---

fn epic(server: &MockServer) -> (Arc<EpicLibrary>, Arc<MemoryCredentials>, Arc<FakeClock>) {
    let creds = Arc::new(MemoryCredentials::default());
    let clock = Arc::new(FakeClock::new(1_000));
    let base = server.uri();
    let urls = EpicUrls {
        account: base.clone(),
        library: base.clone(),
        catalog: base.clone(),
        graphql: format!("{base}/graphql"),
    };
    (Arc::new(EpicLibrary::new(http(), creds.clone(), clock.clone(), urls)), creds, clock)
}

fn epic_token(access: &str, refresh: &str) -> ResponseTemplate {
    ok(json!({"access_token": access, "refresh_token": refresh, "account_id": "acc1",
              "expires_in": 3600, "displayName": "Maria"}))
}

async fn epic_login(server: &MockServer, lib: &EpicLibrary) {
    Mock::given(method("POST"))
        .and(path("/account/api/oauth/token"))
        .and(body_string_contains("grant_type=authorization_code"))
        .and(body_string_contains("code=CODE1"))
        .respond_with(epic_token("tok1", "ref1"))
        .mount(server)
        .await;
    assert_eq!(lib.login("  CODE1 ").await.unwrap(), "Maria");
}

#[tokio::test]
async fn epic_login_keeps_only_the_refresh_session() {
    let server = MockServer::start().await;
    let (lib, creds, _) = epic(&server);
    assert!(!lib.status().connected);
    epic_login(&server, &lib).await;
    let st = lib.status();
    assert!(st.connected && st.account.as_deref() == Some("Maria") && st.login);
    let saved = creds.get(KEY_EPIC_SESSION).unwrap();
    assert!(saved.contains("ref1") && !saved.contains("tok1"), "o access token não vai para o cofre");
    lib.logout();
    assert!(!lib.status().connected);
    assert_eq!(creds.get(KEY_EPIC_SESSION), None);
}

#[tokio::test]
async fn epic_login_refused_is_login_failed() {
    let server = MockServer::start().await;
    let (lib, creds, _) = epic(&server);
    Mock::given(method("POST")).respond_with(ResponseTemplate::new(400)).mount(&server).await;
    assert_eq!(lib.login("x").await.unwrap_err(), StoreError::LoginFailed);
    assert_eq!(creds.get(KEY_EPIC_SESSION), None);
}

#[tokio::test]
async fn epic_refreshes_the_token_when_it_is_about_to_expire_and_rotates_the_refresh_token() {
    let server = MockServer::start().await;
    let (lib, creds, clock) = epic(&server);
    epic_login(&server, &lib).await;
    Mock::given(method("POST"))
        .and(body_string_contains("grant_type=refresh_token"))
        .and(body_string_contains("refresh_token=ref1"))
        .respond_with(epic_token("tok2", "ref2"))
        .expect(1)
        .mount(&server)
        .await;
    assert_eq!(lib.access().await.unwrap().0, "tok1", "ainda válido: sem renovar");
    clock.advance(3000); // faltam menos de 10 min
    assert_eq!(lib.access().await.unwrap().0, "tok2");
    assert!(creds.get(KEY_EPIC_SESSION).unwrap().contains("ref2"));
}

#[tokio::test]
async fn epic_invalid_grant_drops_the_session() {
    let server = MockServer::start().await;
    let (lib, creds, clock) = epic(&server);
    epic_login(&server, &lib).await;
    Mock::given(method("POST"))
        .and(body_string_contains("grant_type=refresh_token"))
        .respond_with(ResponseTemplate::new(400).set_body_json(json!({"errorCode": "invalid_grant"})))
        .mount(&server)
        .await;
    clock.advance(4000);
    assert_eq!(lib.owned(&HashSet::new()).await.unwrap_err(), StoreError::SessionExpired);
    assert_eq!(creds.get(KEY_EPIC_SESSION), None);
    assert!(!lib.status().connected);
}

#[tokio::test]
async fn epic_without_session_is_not_connected() {
    let server = MockServer::start().await;
    let (lib, ..) = epic(&server);
    assert_eq!(lib.owned(&HashSet::new()).await.unwrap_err(), StoreError::NotConnected);
}

fn record(app: &str, cat: &str, ns: &str, sandbox: &str) -> serde_json::Value {
    json!({"appName": app, "catalogItemId": cat, "namespace": ns, "sandboxType": sandbox})
}

fn catalog_item(title: &str, cats: &[&str], main: Option<&str>) -> serde_json::Value {
    json!({
        "title": title,
        "categories": cats.iter().map(|c| json!({"path": c})).collect::<Vec<_>>(),
        "mainGameItem": main.map(|m| json!({"id": m})),
    })
}

#[tokio::test]
async fn epic_owned_follows_cursor_filters_non_games_and_skips_known() {
    let server = MockServer::start().await;
    let (lib, ..) = epic(&server);
    epic_login(&server, &lib).await;

    // Página 2 primeiro: o mock mais específico precisa vir antes.
    Mock::given(method("GET"))
        .and(path("/library/api/public/items"))
        .and(query_param("cursor", "c2"))
        .and(header("authorization", "bearer tok1"))
        .respond_with(ok(json!({
            "records": [record("Dlc", "cDlc", "ns1", "PUBLIC"), record("Asset", "cAsset", "ue", "PUBLIC")],
            "responseMetadata": {}
        })))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/library/api/public/items"))
        .respond_with(ok(json!({
            "records": [
                record("Sugar", "cSugar", "ns1", "PUBLIC"),
                record("Mod", "cMod", "ns1", "PUBLIC"),
                record("Known", "cKnown", "nsK", "PUBLIC"),
                record("Beta", "cBeta", "nsB", "PRIVATE"),
            ],
            "responseMetadata": {"nextCursor": "c2"}
        })))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/catalog/api/shared/namespace/ns1/bulk/items"))
        .respond_with(ok(json!({
            "cSugar": catalog_item("Sugar Game", &["games", "applications"], None),
            "cMod": catalog_item("Some Mod", &["games", "mods"], None),
            "cDlc": catalog_item("Sugar DLC", &["games"], Some("cSugar")),
        })))
        .expect(1)
        .mount(&server)
        .await;

    let out = lib.owned(&ids(&["Known"])).await.unwrap();
    assert_eq!(out.games, vec![OwnedGame { source_id: "Sugar".into(), name: "Sugar Game".into() }]);
    let mut links = out.links.clone();
    links.sort();
    assert_eq!(
        links,
        vec![
            ("Dlc".to_string(), "ns1".to_string()),
            ("Known".to_string(), "nsK".to_string()),
            ("Mod".to_string(), "ns1".to_string()),
            ("Sugar".to_string(), "ns1".to_string()),
        ],
        "tudo o que foi classificado entra em store_links; `ue` e sandbox não público ficam de fora"
    );
}

#[tokio::test]
async fn epic_catalog_failure_in_one_namespace_keeps_the_rest() {
    let server = MockServer::start().await;
    let (lib, ..) = epic(&server);
    epic_login(&server, &lib).await;
    Mock::given(method("GET"))
        .and(path("/library/api/public/items"))
        .respond_with(ok(json!({"records": [
            record("A", "cA", "nsA", "PUBLIC"), record("B", "cB", "nsB", "PUBLIC")
        ]})))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/catalog/api/shared/namespace/nsA/bulk/items"))
        .respond_with(ResponseTemplate::new(500))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/catalog/api/shared/namespace/nsB/bulk/items"))
        .respond_with(ok(json!({"cB": catalog_item("Bravo", &["games"], None)})))
        .mount(&server)
        .await;
    let out = lib.owned(&HashSet::new()).await.unwrap();
    assert_eq!(names(&out.games), vec!["B"]);
}

/// Namespace que dá 404 (retirado da loja) fica ligado e não é pedido de novo.
#[tokio::test]
async fn epic_withdrawn_namespace_is_linked_so_it_is_not_asked_again() {
    let server = MockServer::start().await;
    let (lib, ..) = epic(&server);
    epic_login(&server, &lib).await;
    Mock::given(method("GET"))
        .and(path("/library/api/public/items"))
        .respond_with(ok(json!({"records": [
            record("A", "cA", "nsA", "PUBLIC"), record("B", "cB", "nsB", "PUBLIC")
        ]})))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/catalog/api/shared/namespace/nsA/bulk/items"))
        .respond_with(ResponseTemplate::new(404))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/catalog/api/shared/namespace/nsB/bulk/items"))
        .respond_with(ok(json!({"cB": catalog_item("Bravo", &["games"], None)})))
        .mount(&server)
        .await;
    let out = lib.owned(&HashSet::new()).await.unwrap();
    assert_eq!(names(&out.games), vec!["B"]);
    let mut links = out.links;
    links.sort();
    assert_eq!(links, vec![("A".to_string(), "nsA".to_string()), ("B".to_string(), "nsB".to_string())]);
    assert_eq!(out.incomplete, None);
}

fn epic_ach_setup() -> (Arc<Db>, Game) {
    let db = Arc::new(Db::open_in_memory().unwrap());
    let game = game_row(&db, SourceId::Epic, "Sugar");
    StoreLinks::set_many(&db, SourceId::Epic, &[("Sugar".into(), "ns1".into())]).unwrap();
    (db, game)
}

#[tokio::test]
async fn epic_achievements_merge_definitions_and_unlocks() {
    let server = MockServer::start().await;
    let (lib, ..) = epic(&server);
    epic_login(&server, &lib).await;
    Mock::given(method("POST"))
        .and(path("/graphql"))
        .and(body_string_contains("productAchievementsRecordBySandbox"))
        .and(body_string_contains("pt-BR"))
        .and(body_string_contains("ns1"))
        .respond_with(ok(json!({"data": {"Achievement": {"productAchievementsRecordBySandbox": {"achievements": [
            {"achievement": {"name": "A1", "hidden": false, "unlockedDisplayName": "Primeira",
                "unlockedDescription": "Faça", "unlockedIconLink": "http://i/1.png",
                "lockedIconLink": "http://i/1l.png", "rarity": {"percent": 12.5}}},
            {"achievement": {"name": "A2", "hidden": true, "lockedDisplayName": "???"}}
        ]}}}})))
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/graphql"))
        .and(body_string_contains("playerAchievementGameRecordsBySandbox"))
        .and(body_string_contains("acc1"))
        .respond_with(ok(json!({"data": {"PlayerAchievement": {"playerAchievementGameRecordsBySandbox": {"records": [
            {"playerAchievements": [
                {"playerAchievement": {"achievementName": "A1", "unlocked": true, "unlockDate": "1970-01-02T00:00:00.000Z"}},
                {"playerAchievement": {"achievementName": "A2", "unlocked": false, "unlockDate": "1970-01-03T00:00:00.000Z"}}
            ]}
        ]}}}})))
        .mount(&server)
        .await;

    let (db, game) = epic_ach_setup();
    let src = EpicAchievements::new(lib, db);
    assert!(src.handles(&game));
    let set = src.fetch(&game, "pt-BR").await.unwrap().unwrap();
    assert_eq!(set.defs.len(), 2);
    assert_eq!(set.defs[0].name, "Primeira");
    assert_eq!(set.defs[0].rarity, Some(12.5));
    assert!(set.defs[1].hidden);
    assert_eq!(set.defs[1].name, "???");
    assert_eq!(set.unlocked, vec![("A1".to_string(), 86_400)]);
}

#[tokio::test]
async fn epic_achievements_without_namespace_or_without_definitions_are_none() {
    let server = MockServer::start().await;
    let (lib, ..) = epic(&server);
    epic_login(&server, &lib).await;
    let db = Arc::new(Db::open_in_memory().unwrap());
    let game = game_row(&db, SourceId::Epic, "Sugar");
    let src = EpicAchievements::new(lib, db.clone());
    assert!(src.fetch(&game, "en").await.unwrap().is_none(), "sem namespace");
    StoreLinks::set_many(&db, SourceId::Epic, &[("Sugar".into(), "ns1".into())]).unwrap();
    Mock::given(method("POST"))
        .and(path("/graphql"))
        .respond_with(ok(json!({"data": {"Achievement": {"productAchievementsRecordBySandbox": {"achievements": []}}}})))
        .mount(&server)
        .await;
    assert!(src.fetch(&game, "en").await.unwrap().is_none(), "jogo sem conquistas");
}

#[tokio::test]
async fn epic_achievements_not_handled_when_not_connected_or_other_store() {
    let server = MockServer::start().await;
    let (lib, ..) = epic(&server);
    let (db, epic_game) = epic_ach_setup();
    let src = EpicAchievements::new(lib, db.clone());
    assert!(!src.handles(&epic_game), "sem login");
    assert!(!src.handles(&game_row(&db, SourceId::Gog, "1")));
}

// --- GOG ---

fn gog(server: &MockServer) -> (Arc<GogLibrary>, Arc<MemoryCredentials>, Arc<FakeClock>) {
    let creds = Arc::new(MemoryCredentials::default());
    let clock = Arc::new(FakeClock::new(1_000));
    let base = server.uri();
    let urls = GogUrls { auth: base.clone(), embed: base.clone(), api: base.clone(), gameplay: base };
    (Arc::new(GogLibrary::new(http(), creds.clone(), clock.clone(), urls)), creds, clock)
}

fn gog_token(access: &str, refresh: &str) -> ResponseTemplate {
    ok(json!({"access_token": access, "refresh_token": refresh, "expires_in": 3600, "user_id": "55"}))
}

async fn gog_login(server: &MockServer, lib: &GogLibrary) {
    Mock::given(method("GET"))
        .and(path("/token"))
        .and(query_param("grant_type", "authorization_code"))
        .and(query_param("code", "CODE1"))
        .respond_with(gog_token("g1", "gr1"))
        .mount(server)
        .await;
    Mock::given(method("GET"))
        .and(path("/userData.json"))
        .and(header("authorization", "Bearer g1"))
        .respond_with(ok(json!({"username": "maria_gog"})))
        .mount(server)
        .await;
    assert_eq!(lib.login("CODE1").await.unwrap(), "maria_gog");
}

#[tokio::test]
async fn gog_login_and_refresh_rotate_the_session() {
    let server = MockServer::start().await;
    let (lib, creds, clock) = gog(&server);
    gog_login(&server, &lib).await;
    assert!(lib.status().connected);
    assert!(!creds.get(KEY_GOG_SESSION).unwrap().contains("g1"));
    Mock::given(method("GET"))
        .and(path("/token"))
        .and(query_param("grant_type", "refresh_token"))
        .and(query_param("refresh_token", "gr1"))
        .respond_with(gog_token("g2", "gr2"))
        .expect(1)
        .mount(&server)
        .await;
    clock.advance(3500);
    assert_eq!(lib.access().await.unwrap(), ("g2".to_string(), "55".to_string()));
    assert!(creds.get(KEY_GOG_SESSION).unwrap().contains("gr2"));
}

#[tokio::test]
async fn gog_expired_session_is_dropped() {
    let server = MockServer::start().await;
    let (lib, creds, clock) = gog(&server);
    gog_login(&server, &lib).await;
    Mock::given(method("GET"))
        .and(path("/token"))
        .and(query_param("grant_type", "refresh_token"))
        .respond_with(ResponseTemplate::new(400))
        .mount(&server)
        .await;
    clock.advance(4000);
    assert_eq!(lib.owned(&HashSet::new()).await.unwrap_err(), StoreError::SessionExpired);
    assert_eq!(creds.get(KEY_GOG_SESSION), None);
}

#[tokio::test]
async fn gog_owned_asks_products_only_for_new_ids_and_marks_non_games() {
    let server = MockServer::start().await;
    let (lib, ..) = gog(&server);
    gog_login(&server, &lib).await;
    Mock::given(method("GET"))
        .and(path("/user/data/games"))
        .and(header("authorization", "Bearer g1"))
        .respond_with(ok(json!({"owned": [1, 2, 3, 4]})))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/products/1"))
        .respond_with(ok(json!({"title": "Gwent", "game_type": "game"})))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/products/2"))
        .respond_with(ok(json!({"title": "Gwent DLC", "game_type": "dlc"})))
        .mount(&server)
        .await;
    Mock::given(method("GET")).and(path("/products/3")).respond_with(ResponseTemplate::new(500)).mount(&server).await;
    // O 4 já é conhecido: nenhuma pergunta a /products/4 (sem mock = 404 faria falhar o teste de links).
    let out = lib.owned(&ids(&["4"])).await.unwrap();
    assert_eq!(out.games, vec![OwnedGame { source_id: "1".into(), name: "Gwent".into() }]);
    let mut links = out.links;
    links.sort();
    assert_eq!(links, vec![("1".to_string(), "game".to_string()), ("2".to_string(), "skip".to_string())]);
}

/// Produto retirado (404) fica marcado "skip"; sem rede, para no primeiro e avisa.
#[tokio::test]
async fn gog_withdrawn_product_is_skipped_and_no_network_stops_the_loop() {
    let server = MockServer::start().await;
    let (lib, creds, clock) = gog(&server);
    gog_login(&server, &lib).await;
    Mock::given(method("GET"))
        .and(path("/user/data/games"))
        .respond_with(ok(json!({"owned": [1, 2]})))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/products/1"))
        .respond_with(ok(json!({"title": "Gwent", "game_type": "game"})))
        .mount(&server)
        .await;
    // /products/2 sem mock: 404.
    let out = lib.owned(&ids(&[])).await.unwrap();
    let mut links = out.links;
    links.sort();
    assert_eq!(links, vec![("1".to_string(), "game".to_string()), ("2".to_string(), "skip".to_string())]);
    assert_eq!(out.incomplete, None);

    // Produtos numa porta local fechada: conexão recusada = sem rede.
    let base = server.uri();
    let urls = GogUrls { auth: base.clone(), embed: base.clone(), api: "http://127.0.0.1:9".into(), gameplay: base };
    let offline = Arc::new(GogLibrary::new(http(), creds, clock, urls));
    gog_login(&server, &offline).await;
    let out = offline.owned(&ids(&[])).await.unwrap();
    assert!(matches!(out.incomplete, Some(StoreError::Network(_))), "{:?}", out.incomplete);
    assert!(out.links.is_empty());
}

#[tokio::test]
async fn gog_rate_limit_midway_returns_what_was_classified_so_far() {
    let server = MockServer::start().await;
    let (lib, ..) = gog(&server);
    gog_login(&server, &lib).await;
    Mock::given(method("GET"))
        .and(path("/user/data/games"))
        .respond_with(ok(json!({"owned": [1, 2, 3]})))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/products/1"))
        .respond_with(ok(json!({"title": "Gwent", "game_type": "game"})))
        .mount(&server)
        .await;
    Mock::given(method("GET")).and(path("/products/2")).respond_with(ResponseTemplate::new(429)).mount(&server).await;
    let out = lib.owned(&ids(&[])).await.unwrap();
    assert_eq!(out.games, vec![OwnedGame { source_id: "1".into(), name: "Gwent".into() }]);
    assert_eq!(out.links, vec![("1".to_string(), "game".to_string())]);
    assert_eq!(out.incomplete, Some(launcher_core::stores::StoreError::RateLimited));
}

fn gog_ach_game() -> Game {
    game_row(&Db::open_in_memory().unwrap(), SourceId::Gog, "1207")
}

#[tokio::test]
async fn gog_achievements_follow_pages() {
    let server = MockServer::start().await;
    let (lib, ..) = gog(&server);
    gog_login(&server, &lib).await;
    Mock::given(method("GET"))
        .and(path("/clients/1207/users/55/achievements"))
        .and(query_param("page_token", "p2"))
        .respond_with(ok(json!({"items": [
            {"achievement_key": "B", "name": "Segunda", "visible": false}
        ]})))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/clients/1207/users/55/achievements"))
        .and(header("authorization", "Bearer g1"))
        .respond_with(ok(json!({"items": [
            {"achievement_key": "A", "name": "Primeira", "description": "d", "visible": true,
             "image_url_unlocked": "http://i/a.png", "image_url_locked": "http://i/al.png",
             "rarity": 4.5, "date_unlocked": "1970-01-02T00:00:00+0000"}
        ], "page_token": "p2"})))
        .mount(&server)
        .await;
    let src = GogAchievements::new(lib);
    let game = gog_ach_game();
    assert!(src.handles(&game));
    let set = src.fetch(&game, "en").await.unwrap().unwrap();
    assert_eq!(set.defs.len(), 2);
    assert_eq!(set.defs[0].api_name, "A");
    assert_eq!(set.defs[0].rarity, Some(4.5));
    assert!(set.defs[1].hidden);
    assert_eq!(set.unlocked, vec![("A".to_string(), 86_400)]);
}

#[tokio::test]
async fn gog_achievements_404_means_the_game_has_none() {
    let server = MockServer::start().await;
    let (lib, ..) = gog(&server);
    gog_login(&server, &lib).await;
    Mock::given(method("GET")).respond_with(ResponseTemplate::new(404)).mount(&server).await;
    let src = GogAchievements::new(lib);
    assert!(src.fetch(&gog_ach_game(), "en").await.unwrap().is_none());
}

#[tokio::test]
async fn gog_achievements_refuse_ids_that_are_not_numbers() {
    let server = MockServer::start().await;
    let (lib, ..) = gog(&server);
    gog_login(&server, &lib).await;
    let game = game_row(&Db::open_in_memory().unwrap(), SourceId::Gog, "../x");
    assert!(GogAchievements::new(lib).fetch(&game, "en").await.unwrap().is_none());
}

// --- "Voltar a mostrar" ---

/// O mesmo caminho de `Core::refresh_stores`, para uma loja: devolve os ids que entraram.
async fn refresh(db: &Db, store: &dyn Store) -> Vec<i64> {
    let source = store.source();
    let owned = store.owned(&Games::known_ids(db, source).unwrap()).await.unwrap();
    StoreLinks::set_many(db, source, &owned.links).unwrap();
    Games::add_owned(db, &FakeClock::new(1), source, &owned.games).unwrap()
}

/// Comprado e não instalado: removido (ou ignorado) fica fora; liberado, volta na atualização seguinte.
async fn removed_then_shown_again(store: &dyn Store, source_id: &str, link: &str) {
    let source = store.source();
    for take_out in [Entries::remove, Entries::ignore] {
        let db = Db::open_in_memory().unwrap();
        let added = refresh(&db, store).await;
        assert_eq!(added.len(), 1);
        take_out(&db, added[0]).unwrap();
        assert!(refresh(&db, store).await.is_empty(), "fora da biblioteca até liberar");
        Entries::unignore(&db, source.as_str(), source_id).unwrap();
        let kept = StoreLinks::get(&db, source, source_id).unwrap();
        assert_eq!(kept.as_deref(), Some(link), "o namespace vale antes de atualizar (loja em \"só instalados\")");
        assert_eq!(refresh(&db, store).await.len(), 1, "volta na atualização seguinte");
        assert_eq!(StoreLinks::get(&db, source, source_id).unwrap().as_deref(), Some(link));
    }
}

#[tokio::test]
async fn gog_game_comes_back_after_show_again() {
    let server = MockServer::start().await;
    let (lib, ..) = gog(&server);
    gog_login(&server, &lib).await;
    Mock::given(method("GET"))
        .and(path("/user/data/games"))
        .respond_with(ok(json!({"owned": [1]})))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/products/1"))
        .respond_with(ok(json!({"title": "Gwent", "game_type": "game"})))
        .mount(&server)
        .await;
    removed_then_shown_again(lib.as_ref(), "1", "game").await;
}

#[tokio::test]
async fn epic_game_comes_back_after_show_again() {
    let server = MockServer::start().await;
    let (lib, ..) = epic(&server);
    epic_login(&server, &lib).await;
    Mock::given(method("GET"))
        .and(path("/library/api/public/items"))
        .respond_with(ok(json!({"records": [record("Sugar", "cSugar", "ns1", "PUBLIC")]})))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/catalog/api/shared/namespace/ns1/bulk/items"))
        .respond_with(ok(json!({"cSugar": catalog_item("Sugar Game", &["games"], None)})))
        .mount(&server)
        .await;
    removed_then_shown_again(lib.as_ref(), "Sugar", "ns1").await;
}

// --- Steam ---

const ACCOUNT: u32 = 1234;
const STEAMID_BASE: u64 = 76_561_197_960_265_728;

fn steam_root() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    fs::create_dir_all(dir.path().join("config")).unwrap();
    let id = STEAMID_BASE + u64::from(ACCOUNT);
    fs::write(
        dir.path().join("config/loginusers.vdf"),
        format!("\"users\"\n{{\n\t\"{id}\"\n\t{{\n\t\t\"AccountName\"\t\t\"eu\"\n\t\t\"PersonaName\"\t\t\"Eu\"\n\t\t\"MostRecent\"\t\t\"1\"\n\t}}\n}}\n"),
    )
    .unwrap();
    dir
}

fn steam(root: Option<&tempfile::TempDir>, server: &MockServer, key: bool) -> SteamOwned {
    let creds = Arc::new(MemoryCredentials::default());
    if key {
        creds.set(KEY_STEAM_WEB_API, "KEY").unwrap();
    }
    SteamOwned::new(root.map(|r| r.path().to_path_buf()), http(), creds, server.uri())
}

#[tokio::test]
async fn steam_owned_lists_new_games_for_the_active_account() {
    let server = MockServer::start().await;
    let root = steam_root();
    Mock::given(method("GET"))
        .and(path("/IPlayerService/GetOwnedGames/v1/"))
        .and(query_param("key", "KEY"))
        .and(query_param("steamid", (STEAMID_BASE + u64::from(ACCOUNT)).to_string()))
        .respond_with(ok(json!({"response": {"game_count": 3, "games": [
            {"appid": 10, "name": "Novo"}, {"appid": 20, "name": "Instalado"}, {"appid": 30, "name": " "}
        ]}})))
        .mount(&server)
        .await;
    let s = steam(Some(&root), &server, true);
    let st = s.status();
    assert!(st.connected && !st.login && st.account.as_deref() == Some("Eu"));
    let out = s.owned(&ids(&["20"])).await.unwrap();
    assert_eq!(out.games, vec![OwnedGame { source_id: "10".into(), name: "Novo".into() }]);
}

#[tokio::test]
async fn steam_private_profile_is_reported_but_an_empty_library_is_not() {
    let server = MockServer::start().await;
    let root = steam_root();
    let s = steam(Some(&root), &server, true);
    Mock::given(method("GET")).respond_with(ok(json!({"response": {}}))).mount(&server).await;
    assert_eq!(s.owned(&HashSet::new()).await.unwrap_err(), StoreError::PrivateProfile);
    server.reset().await;
    Mock::given(method("GET")).respond_with(ok(json!({"response": {"game_count": 0}}))).mount(&server).await;
    assert!(s.owned(&HashSet::new()).await.unwrap().games.is_empty());
}

#[tokio::test]
async fn steam_refused_key_is_login_failed_not_network() {
    let server = MockServer::start().await;
    let root = steam_root();
    let s = steam(Some(&root), &server, true);
    Mock::given(method("GET")).respond_with(ResponseTemplate::new(403)).mount(&server).await;
    assert_eq!(s.owned(&HashSet::new()).await.unwrap_err(), StoreError::LoginFailed);
}

#[tokio::test]
async fn steam_needs_key_and_active_account() {
    let server = MockServer::start().await;
    let root = steam_root();
    let no_key = steam(Some(&root), &server, false);
    assert!(!no_key.status().connected);
    assert_eq!(no_key.owned(&HashSet::new()).await.unwrap_err(), StoreError::NotConnected);
    let no_root = steam(None, &server, true);
    assert!(!no_root.status().connected);
    assert_eq!(no_root.owned(&HashSet::new()).await.unwrap_err(), StoreError::NotConnected);
}
