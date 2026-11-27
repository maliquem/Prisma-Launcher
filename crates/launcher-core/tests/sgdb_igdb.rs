use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use launcher_core::clock::FakeClock;
use launcher_core::library::{Db, Game, Games};
use launcher_core::metadata::{
    ArtKind, Candidate, Decision, Field, Http, Igdb, MetadataProvider, ProviderError, ProxyUrl, SteamGridDb,
    decide,
};
use launcher_core::sources::{ImportedGame, LaunchSpec, SourceId};
use launcher_core::sys::credentials::{Credentials, MemoryCredentials};
use wiremock::matchers::{body_string_contains, header, method, path, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

fn fixture(name: &str) -> String {
    fs::read_to_string(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/http")
            .join(name),
    )
    .unwrap()
}

fn json(body: String) -> ResponseTemplate {
    ResponseTemplate::new(200).set_body_raw(body, "application/json")
}

fn game(source: SourceId, source_id: &str, name: &str) -> Game {
    let db = Db::open_in_memory().unwrap();
    let g = ImportedGame {
        source,
        source_id: source_id.into(),
        name: name.into(),
        install_dir: "C:/Jogo".into(),
        launch: LaunchSpec::Uri {
            uri: "x://run".into(),
        },
    };
    Games::reconcile(&db, &FakeClock::new(1), source, &[g]).unwrap();
    Games::list(&db).unwrap().remove(0)
}

fn creds(pairs: &[(&str, &str)]) -> Arc<MemoryCredentials> {
    let c = MemoryCredentials::default();
    for (k, v) in pairs {
        c.set(k, v).unwrap();
    }
    Arc::new(c)
}

fn http() -> Arc<Http> {
    Arc::new(Http::new(Duration::ZERO))
}

fn sgdb(server: &MockServer, c: Arc<MemoryCredentials>) -> SteamGridDb {
    SteamGridDb::new(http(), c, server.uri())
}

fn cand(provider: &'static str, id: &str) -> Candidate {
    Candidate {
        provider,
        provider_id: id.into(),
        name: "Portal 2".into(),
        year: None,
        cover_url: None,
        confidence: 1.0,
    }
}

#[tokio::test]
async fn sgdb_without_key_is_no_credentials() {
    let server = MockServer::start().await;
    let p = sgdb(&server, creds(&[]));
    let err = p
        .find(&game(SourceId::Steam, "620", "Portal 2"))
        .await
        .unwrap_err();
    assert!(matches!(err, ProviderError::NoCredentials));
    assert!(server.received_requests().await.unwrap().is_empty());
}

/// Chave revogada: vira `NoCredentials` e a próxima consulta nem sai pela rede, até a chave mudar.
#[tokio::test]
async fn sgdb_rejected_key_is_no_credentials_until_it_changes() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(header("Authorization", "Bearer velha"))
        .respond_with(ResponseTemplate::new(401))
        .mount(&server)
        .await;
    let c = creds(&[("steamgriddb.key", "velha")]);
    let p = sgdb(&server, c.clone());
    let g = game(SourceId::Steam, "620", "Portal 2");
    for _ in 0..2 {
        let err = p.find(&g).await.unwrap_err();
        assert!(matches!(err, ProviderError::NoCredentials));
    }
    assert_eq!(server.received_requests().await.unwrap().len(), 1);
    c.set("steamgriddb.key", "nova").unwrap();
    let _ = p.find(&g).await;
    assert!(server.received_requests().await.unwrap().len() > 1, "chave nova sai pela rede");
}

#[tokio::test]
async fn sgdb_finds_by_steam_id_with_full_confidence() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/games/steam/620"))
        .and(header("Authorization", "Bearer k123"))
        .respond_with(json(
            r#"{"success":true,"data":{"id":5258,"name":"Portal 2"}}"#.into(),
        ))
        .mount(&server)
        .await;
    let p = sgdb(&server, creds(&[("steamgriddb.key", "k123")]));
    let c = p
        .find(&game(SourceId::Steam, "620", "Portal 2"))
        .await
        .unwrap();
    assert_eq!(c.len(), 1);
    assert_eq!(c[0].provider, "steamgriddb");
    assert_eq!(c[0].provider_id, "5258");
    assert_eq!(c[0].confidence, 1.0);
}

#[tokio::test]
async fn sgdb_name_search_scores_candidates() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/search/autocomplete/Hades"))
        .respond_with(json(fixture("sgdb_search_hades.json")))
        .mount(&server)
        .await;
    let p = sgdb(&server, creds(&[("steamgriddb.key", "k")]));
    let c = p
        .find(&game(SourceId::Manual, "m1", "Hades"))
        .await
        .unwrap();
    assert_eq!(c.len(), 2);
    assert_eq!(c[0].provider_id, "5254");
    assert_eq!(c[0].confidence, 1.0);
    assert_eq!(c[0].year, Some(2020));
    assert!(
        c[1].confidence > 0.90 && c[1].confidence < 1.0,
        "{}",
        c[1].confidence
    );
    // Os dois ficam acima de 0.90, mas só um tem o nome igual (1,0): esse é aplicado direto.
    assert!(matches!(decide(c), Decision::Apply(c) if c.provider_id == "5254"));
}

#[tokio::test]
async fn sgdb_name_search_percent_encodes_the_name() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/search/autocomplete/Half%20Life%2FAlyx"))
        .respond_with(json(r#"{"success":true,"data":[]}"#.into()))
        .expect(1)
        .mount(&server)
        .await;
    let p = sgdb(&server, creds(&[("steamgriddb.key", "k")]));
    let c = p
        .find(&game(SourceId::Epic, "e1", "Half Life/Alyx"))
        .await
        .unwrap();
    assert!(c.is_empty());
}

#[tokio::test]
async fn sgdb_fetch_takes_first_url_and_skips_empty_endpoints() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/grids/game/5258"))
        .and(query_param("dimensions", "600x900"))
        .respond_with(json(fixture("sgdb_grids_steam_620.json")))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/heroes/game/5258"))
        .respond_with(json(
            r#"{"success":true,"data":[{"id":1,"url":"https://cdn2.steamgriddb.com/hero/h.png"}]}"#
                .into(),
        ))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/logos/game/5258"))
        .respond_with(json(r#"{"success":true,"data":[]}"#.into()))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/icons/game/5258"))
        .respond_with(json(
            r#"{"success":true,"data":[{"id":2,"url":"https://cdn2.steamgriddb.com/icon/i.png"}]}"#
                .into(),
        ))
        .mount(&server)
        .await;
    let p = sgdb(&server, creds(&[("steamgriddb.key", "k")]));
    let f = p.fetch(&cand("steamgriddb", "5258")).await.unwrap();
    assert!(f.text.is_empty());
    assert_eq!(
        f.art,
        vec![
            (
                ArtKind::Cover,
                "https://cdn2.steamgriddb.com/grid/portal2-600x900.png".to_string()
            ),
            (
                ArtKind::Background,
                "https://cdn2.steamgriddb.com/hero/h.png".to_string()
            ),
            (
                ArtKind::Icon,
                "https://cdn2.steamgriddb.com/icon/i.png".to_string()
            ),
        ]
    );
}

async fn banner_of(grids: &str) -> Vec<(ArtKind, String)> {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/grids/game/7"))
        .and(query_param("dimensions", "460x215,920x430"))
        .respond_with(json(grids.into()))
        .expect(1)
        .mount(&server)
        .await;
    let p = sgdb(&server, creds(&[("steamgriddb.key", "k")]));
    p.fetch(&cand("steamgriddb", "7")).await.unwrap().art
}

#[tokio::test]
async fn sgdb_banner_prefers_460x215_over_920x430() {
    let art = banner_of(
        r#"{"success":true,"data":[
            {"id":1,"url":"https://cdn2.steamgriddb.com/grid/big.png","width":920,"height":430},
            {"id":2,"url":"https://cdn2.steamgriddb.com/grid/small.png","width":460,"height":215}]}"#,
    )
    .await;
    assert_eq!(art, vec![(ArtKind::Banner, "https://cdn2.steamgriddb.com/grid/small.png".to_string())]);
}

#[tokio::test]
async fn sgdb_banner_falls_back_to_920x430() {
    let art = banner_of(
        r#"{"success":true,"data":[
            {"id":1,"url":"https://cdn2.steamgriddb.com/grid/big.png","width":920,"height":430}]}"#,
    )
    .await;
    assert_eq!(art, vec![(ArtKind::Banner, "https://cdn2.steamgriddb.com/grid/big.png".to_string())]);
}

fn igdb(server: &MockServer, c: Arc<MemoryCredentials>, clock: Arc<FakeClock>) -> Igdb {
    Igdb::new(
        http(),
        c,
        clock,
        format!("{}/token", server.uri()),
        server.uri(),
    )
}

fn igdb_creds() -> Arc<MemoryCredentials> {
    creds(&[("igdb.client_id", "cid"), ("igdb.client_secret", "sec")])
}

async fn mount_token(server: &MockServer) {
    Mock::given(method("POST"))
        .and(path("/token"))
        .and(query_param("client_id", "cid"))
        .and(query_param("client_secret", "sec"))
        .and(query_param("grant_type", "client_credentials"))
        .respond_with(json(fixture("twitch_token.json")))
        .mount(server)
        .await;
}

async fn token_calls(server: &MockServer) -> usize {
    server
        .received_requests()
        .await
        .unwrap()
        .iter()
        .filter(|r| r.url.path() == "/token")
        .count()
}

#[tokio::test]
async fn igdb_without_credentials_is_no_credentials() {
    let server = MockServer::start().await;
    let p = igdb(
        &server,
        creds(&[("igdb.client_id", "cid")]),
        Arc::new(FakeClock::new(1000)),
    );
    let err = p
        .find(&game(SourceId::Steam, "620", "Portal 2"))
        .await
        .unwrap_err();
    assert!(matches!(err, ProviderError::NoCredentials));
}

fn proxy_of(url: &str) -> ProxyUrl {
    let url = url.to_string();
    Arc::new(move || Some(url.clone()))
}

fn igdb_with_proxy(server: &MockServer, c: Arc<MemoryCredentials>, proxy: &str) -> Igdb {
    igdb(server, c, Arc::new(FakeClock::new(1000))).with_proxy(proxy_of(proxy))
}

#[tokio::test]
async fn igdb_without_keys_uses_the_proxy_with_no_auth() {
    let server = MockServer::start().await;
    let proxy = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/external_games"))
        .respond_with(json(fixture("igdb_external_620.json")))
        .mount(&proxy)
        .await;
    // barra no fim do endereço não duplica
    let p = igdb_with_proxy(&server, creds(&[]), &format!("{}/", proxy.uri()));
    let c = p
        .find(&game(SourceId::Steam, "620", "Portal 2"))
        .await
        .unwrap();
    assert_eq!(c[0].provider_id, "72");
    let reqs = proxy.received_requests().await.unwrap();
    assert_eq!(reqs.len(), 1);
    assert!(reqs[0].headers.get("Authorization").is_none());
    assert!(reqs[0].headers.get("Client-ID").is_none());
    assert!(server.received_requests().await.unwrap().is_empty(), "nem a Twitch nem a API");
}

#[tokio::test]
async fn igdb_own_keys_win_over_the_proxy() {
    let server = MockServer::start().await;
    mount_token(&server).await;
    Mock::given(method("POST"))
        .and(path("/external_games"))
        .and(header("Client-ID", "cid"))
        .respond_with(json(fixture("igdb_external_620.json")))
        .mount(&server)
        .await;
    let proxy = MockServer::start().await;
    let p = igdb_with_proxy(&server, igdb_creds(), &proxy.uri());
    p.find(&game(SourceId::Steam, "620", "Portal 2"))
        .await
        .unwrap();
    assert!(proxy.received_requests().await.unwrap().is_empty());
}

#[tokio::test]
async fn igdb_proxy_must_be_http_or_empty() {
    let server = MockServer::start().await;
    for bad in ["", "  ", "ftp://x.test", "não é endereço"] {
        let p = igdb_with_proxy(&server, creds(&[]), bad);
        let err = p
            .find(&game(SourceId::Steam, "620", "Portal 2"))
            .await
            .unwrap_err();
        assert!(matches!(err, ProviderError::NoCredentials), "{bad:?}");
    }
}

#[tokio::test]
async fn igdb_finds_by_store_id() {
    let server = MockServer::start().await;
    mount_token(&server).await;
    Mock::given(method("POST"))
        .and(path("/external_games"))
        .and(header("Client-ID", "cid"))
        .and(header("Authorization", "Bearer tok-abc123"))
        .and(body_string_contains("external_game_source = 1"))
        .and(body_string_contains("uid = \"620\""))
        .respond_with(json(fixture("igdb_external_620.json")))
        .mount(&server)
        .await;
    let p = igdb(&server, igdb_creds(), Arc::new(FakeClock::new(1000)));
    let c = p
        .find(&game(SourceId::Steam, "620", "Portal 2"))
        .await
        .unwrap();
    assert_eq!(c.len(), 1);
    assert_eq!(c[0].provider, "igdb");
    assert_eq!(c[0].provider_id, "72");
    assert_eq!(c[0].confidence, 1.0);
    assert_eq!(c[0].year, Some(2011));
    assert_eq!(
        c[0].cover_url.as_deref(),
        Some("https://images.igdb.com/igdb/image/upload/t_cover_big/co1rs4.jpg")
    );
}

#[tokio::test]
async fn igdb_falls_back_to_name_search_with_scores() {
    let server = MockServer::start().await;
    mount_token(&server).await;
    Mock::given(method("POST"))
        .and(path("/external_games"))
        .respond_with(json("[]".into()))
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/games"))
        .and(body_string_contains("search \"Portal 2\""))
        .respond_with(json(
            r#"[{"id":72,"name":"Portal 2","first_release_date":1303171200},
                {"id":73,"name":"Portal 2: Sixense Perceptual Pack","first_release_date":1331424000}]"#
                .into(),
        ))
        .mount(&server)
        .await;
    let p = igdb(&server, igdb_creds(), Arc::new(FakeClock::new(1000)));
    let c = p
        .find(&game(SourceId::Steam, "620", "Portal 2"))
        .await
        .unwrap();
    assert_eq!(c.len(), 2);
    assert_eq!(c[0].confidence, 1.0);
    assert!(c[1].confidence < c[0].confidence);
    assert_eq!(c[0].year, Some(2011));
}

#[tokio::test]
async fn igdb_manual_game_skips_store_lookup_and_escapes_quotes() {
    let server = MockServer::start().await;
    mount_token(&server).await;
    Mock::given(method("POST"))
        .and(path("/games"))
        .respond_with(json("[]".into()))
        .mount(&server)
        .await;
    let p = igdb(&server, igdb_creds(), Arc::new(FakeClock::new(1000)));
    p.find(&game(SourceId::Manual, "m", "Say \"Hi\""))
        .await
        .unwrap();
    let reqs = server.received_requests().await.unwrap();
    assert!(reqs.iter().all(|r| r.url.path() != "/external_games"));
    let req = reqs.iter().find(|r| r.url.path() == "/games").unwrap();
    let body = String::from_utf8(req.body.clone()).unwrap();
    assert!(body.contains(r#"search "Say \"Hi\"""#), "{body}");
}

/// Par recusado pelo Twitch (secret errado): vira `NoCredentials` e não pede token de novo até mudar.
#[tokio::test]
async fn igdb_rejected_secret_is_no_credentials_until_it_changes() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/token"))
        .and(query_param("client_secret", "errado"))
        .respond_with(ResponseTemplate::new(403))
        .mount(&server)
        .await;
    mount_token(&server).await;
    Mock::given(method("POST"))
        .and(path("/external_games"))
        .respond_with(json(fixture("igdb_external_620.json")))
        .mount(&server)
        .await;
    let c = creds(&[("igdb.client_id", "cid"), ("igdb.client_secret", "errado")]);
    let p = igdb(&server, c.clone(), Arc::new(FakeClock::new(1000)));
    let g = game(SourceId::Steam, "620", "Portal 2");
    for _ in 0..2 {
        assert!(matches!(p.find(&g).await.unwrap_err(), ProviderError::NoCredentials));
    }
    assert_eq!(token_calls(&server).await, 1, "o par recusado não sai mais pela rede");
    c.set("igdb.client_secret", "sec").unwrap();
    assert_eq!(p.find(&g).await.unwrap()[0].provider_id, "72");
}

#[tokio::test]
async fn igdb_401_clears_token_and_retries_once() {
    let server = MockServer::start().await;
    mount_token(&server).await;
    Mock::given(method("POST"))
        .and(path("/external_games"))
        .respond_with(ResponseTemplate::new(401))
        .up_to_n_times(1)
        .with_priority(1)
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/external_games"))
        .respond_with(json(fixture("igdb_external_620.json")))
        .mount(&server)
        .await;
    let p = igdb(&server, igdb_creds(), Arc::new(FakeClock::new(1000)));
    let c = p
        .find(&game(SourceId::Steam, "620", "Portal 2"))
        .await
        .unwrap();
    assert_eq!(c[0].provider_id, "72");
    assert_eq!(
        token_calls(&server).await,
        2,
        "o token recusado foi descartado"
    );
}

#[tokio::test]
async fn igdb_persistent_401_is_an_error_after_one_retry() {
    let server = MockServer::start().await;
    mount_token(&server).await;
    Mock::given(method("POST"))
        .and(path("/external_games"))
        .respond_with(ResponseTemplate::new(401))
        .mount(&server)
        .await;
    let p = igdb(&server, igdb_creds(), Arc::new(FakeClock::new(1000)));
    let err = p
        .find(&game(SourceId::Steam, "620", "Portal 2"))
        .await
        .unwrap_err();
    assert!(matches!(err, ProviderError::Http(401)));
    assert_eq!(token_calls(&server).await, 2);
}

#[tokio::test]
async fn igdb_new_client_id_gets_a_new_token() {
    let server = MockServer::start().await;
    mount_token(&server).await;
    Mock::given(method("POST"))
        .and(path("/token"))
        .and(query_param("client_id", "cid2"))
        .respond_with(json(fixture("twitch_token.json")))
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/external_games"))
        .respond_with(json(fixture("igdb_external_620.json")))
        .mount(&server)
        .await;
    let c = igdb_creds();
    let p = igdb(&server, c.clone(), Arc::new(FakeClock::new(1000)));
    let g = game(SourceId::Steam, "620", "Portal 2");
    p.find(&g).await.unwrap();
    c.set("igdb.client_id", "cid2").unwrap();
    p.find(&g).await.unwrap();
    assert_eq!(token_calls(&server).await, 2);
    let last_api = server
        .received_requests()
        .await
        .unwrap()
        .into_iter()
        .rfind(|r| r.url.path() == "/external_games")
        .unwrap();
    assert_eq!(last_api.headers.get("Client-ID").unwrap(), "cid2");
}

#[tokio::test]
async fn igdb_reuses_token_until_expiry() {
    let server = MockServer::start().await;
    mount_token(&server).await;
    Mock::given(method("POST"))
        .and(path("/external_games"))
        .respond_with(json(fixture("igdb_external_620.json")))
        .mount(&server)
        .await;
    let clock = Arc::new(FakeClock::new(1000));
    let p = igdb(&server, igdb_creds(), clock.clone());
    let g = game(SourceId::Steam, "620", "Portal 2");
    p.find(&g).await.unwrap();
    p.find(&g).await.unwrap();
    assert_eq!(token_calls(&server).await, 1);

    // expires_in = 3600 com margem de 60 s: ainda vale em 1000 + 3539.
    clock.set(1000 + 3539);
    p.find(&g).await.unwrap();
    assert_eq!(token_calls(&server).await, 1);

    clock.set(1000 + 3540);
    p.find(&g).await.unwrap();
    assert_eq!(token_calls(&server).await, 2);
}

#[tokio::test]
async fn igdb_builds_image_urls() {
    let server = MockServer::start().await;
    mount_token(&server).await;
    Mock::given(method("POST"))
        .and(path("/games"))
        .and(body_string_contains("where id = 72"))
        .respond_with(json(fixture("igdb_game.json")))
        .mount(&server)
        .await;
    let p = igdb(&server, igdb_creds(), Arc::new(FakeClock::new(1000)));
    let f = p.fetch(&cand("igdb", "72")).await.unwrap();
    let text = |field: Field| {
        f.text
            .iter()
            .find(|(k, _)| *k == field)
            .map(|(_, v)| v.as_str())
    };
    assert_eq!(
        text(Field::Description),
        Some("Sequel to the acclaimed Portal, with new puzzle mechanics.")
    );
    assert_eq!(text(Field::Genres), Some("Puzzle, Adventure"));
    assert_eq!(text(Field::ReleaseDate), Some("2011-04-19"));
    assert_eq!(text(Field::Developer), Some("Valve"));
    assert_eq!(text(Field::Publisher), Some("Valve Distribution"));
    // O lançamento mais antigo vem na frente; as sem data seguem a ordem do IGDB.
    assert_eq!(text(Field::Platforms), Some("PS3, PC, X360"));
    assert_eq!(text(Field::CriticScore), Some("92"));
    assert_eq!(text(Field::CriticSource), Some("igdb"));
    assert_eq!(text(Field::Series), Some("Portal"));
    assert_eq!(text(Field::AgeRating), Some("PEGI 12"));
    assert_eq!(
        text(Field::Links),
        Some(r#"[{"name":"thinkwithportals.com","url":"https://www.thinkwithportals.com/"}]"#)
    );
    assert_eq!(
        f.art,
        vec![
            (
                ArtKind::Cover,
                "https://images.igdb.com/igdb/image/upload/t_cover_big/co1rs4.jpg".to_string()
            ),
            (
                ArtKind::Background,
                "https://images.igdb.com/igdb/image/upload/t_1080p/ar2abc.jpg".to_string()
            ),
        ]
    );
}

#[test]
fn provider_capabilities() {
    let uri = "http://x".to_string();
    let s = SteamGridDb::new(http(), creds(&[]), uri.clone());
    assert_eq!(s.name(), "steamgriddb");
    assert!(s.fields().is_empty());
    assert_eq!(
        s.art(),
        &[
            ArtKind::Cover,
            ArtKind::Background,
            ArtKind::Logo,
            ArtKind::Icon,
            ArtKind::Banner
        ]
    );
    let i = Igdb::new(
        http(),
        creds(&[]),
        Arc::new(FakeClock::new(0)),
        uri.clone(),
        uri,
    );
    assert_eq!(i.name(), "igdb");
    assert_eq!(
        i.fields(),
        &[
            Field::Name,
            Field::Description,
            Field::Genres,
            Field::ReleaseDate,
            Field::Developer,
            Field::Publisher,
            Field::Platforms,
            Field::CriticScore,
            Field::CriticSource,
            Field::Series,
            Field::AgeRating,
            Field::Links,
        ]
    );
    assert_eq!(i.art(), &[ArtKind::Cover, ArtKind::Background]);
}

#[test]
fn memory_credentials_roundtrip() {
    let c = MemoryCredentials::default();
    assert_eq!(c.get("igdb.client_id"), None);
    c.set("igdb.client_id", "abc").unwrap();
    assert_eq!(c.get("igdb.client_id").as_deref(), Some("abc"));
    c.set("igdb.client_id", "def").unwrap();
    assert_eq!(c.get("igdb.client_id").as_deref(), Some("def"));
    c.delete("igdb.client_id").unwrap();
    assert_eq!(c.get("igdb.client_id"), None);
    // Apagar o que não existe não é erro.
    c.delete("igdb.client_id").unwrap();
}

#[tokio::test]
async fn igdb_fetch_maps_screenshots_capped_at_twelve() {
    let server = MockServer::start().await;
    mount_token(&server).await;
    let shots: Vec<_> = (0..14)
        .map(|i| serde_json::json!({"id": i, "image_id": format!("sc{i:02}")}))
        .collect();
    let body = serde_json::json!([{"id": 72, "screenshots": shots}]).to_string();
    Mock::given(method("POST"))
        .and(path("/games"))
        .and(body_string_contains("screenshots.image_id"))
        .respond_with(json(body))
        .mount(&server)
        .await;
    let p = igdb(&server, igdb_creds(), Arc::new(FakeClock::new(1000)));
    let f = p.fetch(&cand("igdb", "72")).await.unwrap();
    assert_eq!(f.screenshots.len(), 12);
    assert_eq!(
        f.screenshots[0],
        "https://images.igdb.com/igdb/image/upload/t_1080p/sc00.jpg"
    );
    assert_eq!(
        f.screenshots[11],
        "https://images.igdb.com/igdb/image/upload/t_1080p/sc11.jpg"
    );
}

#[tokio::test]
async fn search_art_reads_the_steamgriddb_fixture() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/games/steam/620"))
        .respond_with(json(r#"{"success":true,"data":{"id":5258,"name":"Portal 2"}}"#.into()))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/grids/game/5258"))
        .and(query_param("dimensions", "600x900"))
        .respond_with(json(fixture("sgdb_grids_steam_620.json")))
        .mount(&server)
        .await;
    let p = sgdb(&server, creds(&[("steamgriddb.key", "k")]));
    let found = p
        .search_art(&game(SourceId::Steam, "620", "Portal 2"), ArtKind::Cover)
        .await
        .unwrap();
    assert_eq!(found.len(), 2);
    assert_eq!(found[0].url, "https://cdn2.steamgriddb.com/grid/portal2-600x900.png");
    assert_eq!(found[0].thumb_url, "https://cdn2.steamgriddb.com/thumb/portal2-600x900.jpg");
    assert_eq!((found[0].width, found[0].height), (600, 900));
}

#[tokio::test]
async fn igdb_rom_prefers_the_release_on_its_platform() {
    let server = MockServer::start().await;
    mount_token(&server).await;
    Mock::given(method("POST"))
        .and(path("/games"))
        .and(body_string_contains("platforms.abbreviation"))
        .respond_with(json(
            r#"[{"id":1,"name":"Final Fantasy VII","platforms":[{"abbreviation":"PC"}]},
                {"id":2,"name":"Final Fantasy VII","platforms":[{"abbreviation":"PS1"}]}]"#
                .into(),
        ))
        .mount(&server)
        .await;
    let mut g = game(SourceId::Emulator, "abc", "Final Fantasy VII");
    g.launch = LaunchSpec::Emulator { rom: "D:/psx/ff7.m3u".into(), profile: None, platform: "PS1".into(), discs: vec![] };
    let p = igdb(&server, igdb_creds(), Arc::new(FakeClock::new(1000)));
    let c = p.find(&g).await.unwrap();
    let best = c.iter().max_by(|a, b| a.confidence.total_cmp(&b.confidence)).unwrap();
    assert_eq!(best.provider_id, "2");
    let reqs = server.received_requests().await.unwrap();
    assert!(reqs.iter().all(|r| r.url.path() != "/external_games"));
}

#[tokio::test]
async fn igdb_rom_bonus_never_ties_with_the_exact_name() {
    let server = MockServer::start().await;
    mount_token(&server).await;
    Mock::given(method("POST"))
        .and(path("/games"))
        .and(body_string_contains("platforms.abbreviation"))
        .respond_with(json(
            r#"[{"id":1,"name":"Tekken","platforms":[{"abbreviation":"PS1"}]},
                {"id":2,"name":"Tekken 2","platforms":[{"abbreviation":"PS1"}]}]"#
                .into(),
        ))
        .mount(&server)
        .await;
    let mut g = game(SourceId::Emulator, "abc", "Tekken");
    g.launch = LaunchSpec::Emulator { rom: "D:/psx/tekken.bin".into(), profile: None, platform: "PS1".into(), discs: vec![] };
    let p = igdb(&server, igdb_creds(), Arc::new(FakeClock::new(1000)));
    let c = p.find(&g).await.unwrap();
    let exact: Vec<_> = c.iter().filter(|c| c.confidence >= 1.0).map(|c| c.provider_id.as_str()).collect();
    assert_eq!(exact, ["1"]);
}
