//! Cliente do PCGamingWiki contra um servidor falso. As respostas seguem o formato documentado do MediaWiki
//! (cargoquery, opensearch, parse), montadas na mão: não vieram do site de verdade.

use std::sync::Arc;
use std::time::Duration;

use launcher_core::clock::FakeClock;
use launcher_core::library::{Db, Game, Games, Tri};
use launcher_core::metadata::{Http, PcgwClient, PcgwError};
use launcher_core::sources::{ImportedGame, LaunchSpec, SourceId};
use serde_json::json;
use wiremock::matchers::{method, path, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

fn game(source: SourceId, source_id: &str, name: &str) -> Game {
    let db = Db::open_in_memory().unwrap();
    let g = ImportedGame {
        source,
        source_id: source_id.into(),
        name: name.into(),
        install_dir: "C:/Jogo".into(),
        launch: LaunchSpec::Uri { uri: "x://run".into() },
    };
    Games::reconcile(&db, &FakeClock::new(1), source, &[g]).unwrap();
    Games::list(&db).unwrap().remove(0)
}

fn client(server: &MockServer) -> PcgwClient {
    PcgwClient::new(Arc::new(Http::new(Duration::ZERO)), server.uri())
}

fn cargo(table: &str, rows: serde_json::Value) -> Mock {
    Mock::given(method("GET"))
        .and(path("/w/api.php"))
        .and(query_param("action", "cargoquery"))
        .and(query_param("tables", table))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "cargoquery": rows })))
}

async fn mount_page_data(server: &MockServer) {
    cargo("API", json!([{"title": {"Direct3D versions": "9, 11", "OpenGL versions": "", "Vulkan versions": "false"}}]))
        .mount(server)
        .await;
    cargo(
        "Video",
        json!([{"title": {"Windowed": "true", "Borderless fullscreen windowed": "hackable",
                          "Ultra widescreen": "false", "HDR": "false", "High frame rate": "limited"}}]),
    )
    .mount(server)
    .await;
    cargo("Input", json!([{"title": {"Controller support": "true", "Full controller support": "true"}}]))
        .mount(server)
        .await;
    Mock::given(method("GET"))
        .and(path("/w/api.php"))
        .and(query_param("action", "parse"))
        .and(query_param("page", "Portal 2"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"parse": {"sections": [
            {"toclevel": 1, "line": "Essential improvements", "anchor": "Essential_improvements"},
            {"toclevel": 2, "line": "Skip intro videos", "anchor": "Skip_intro_videos"},
            {"toclevel": 1, "line": "Issues unresolved", "anchor": "Issues_unresolved"},
            {"toclevel": 2, "line": "Crash on alt-tab", "anchor": "Crash_on_alt-tab"},
        ]}})))
        .mount(server)
        .await;
}

#[tokio::test]
async fn steam_game_found_by_app_id_with_fields_and_sections() {
    let server = MockServer::start().await;
    cargo("Infobox_game", json!([{"title": {"Page": "Portal 2"}}])).mount(&server).await;
    mount_page_data(&server).await;
    let found = client(&server).lookup(&game(SourceId::Steam, "620", "Portal 2")).await.unwrap().unwrap();
    assert_eq!(found.page, "Portal 2");
    let d = found.data;
    assert_eq!(d.api, ["dx9", "dx11"]);
    assert!(!d.is_dx9_only());
    assert_eq!(
        (d.windowed, d.borderless, d.ultrawide, d.hdr, d.fps, d.controller),
        (Tri::True, Tri::Hackable, Tri::False, Tri::False, Tri::Limited, Tri::True)
    );
    assert_eq!(d.groups.improvements[0].anchor, "Skip_intro_videos");
    assert_eq!(d.groups.issues[0].title, "Crash on alt-tab");
}

#[tokio::test]
async fn app_id_is_sent_as_a_holds_condition() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(query_param("tables", "Infobox_game"))
        .and(query_param("where", "Steam_AppID HOLDS \"620\""))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"cargoquery": []})))
        .expect(1)
        .mount(&server)
        .await;
    // Sem a página por ID, cai na busca pelo nome, que também não acha.
    Mock::given(method("GET"))
        .and(query_param("action", "opensearch"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!(["Portal 2", [], [], []])))
        .mount(&server)
        .await;
    assert!(client(&server).lookup(&game(SourceId::Steam, "620", "Portal 2")).await.unwrap().is_none());
}

#[tokio::test]
async fn name_lookup_takes_only_an_exact_normalized_title() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(query_param("action", "opensearch"))
        .and(query_param("search", "Portal™ 2"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!([
            "Portal™ 2",
            ["Portal 2: Sixense Perceptual Pack", "Portal 2"],
            [],
            []
        ])))
        .mount(&server)
        .await;
    mount_page_data(&server).await;
    let found = client(&server).lookup(&game(SourceId::Manual, "m1", "Portal™ 2")).await.unwrap().unwrap();
    assert_eq!(found.page, "Portal 2");

    // Só títulos parecidos: sem palpite.
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(query_param("action", "opensearch"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!(["Doom", ["Doom (2016)", "Doom II"], [], []])))
        .mount(&server)
        .await;
    assert!(client(&server).lookup(&game(SourceId::Epic, "e1", "Doom")).await.unwrap().is_none());
}

#[tokio::test]
async fn cloudflare_challenge_is_blocked_and_other_failures_are_errors() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(403).set_body_string("<title>Just a moment...</title>"))
        .mount(&server)
        .await;
    let g = game(SourceId::Steam, "620", "Portal 2");
    assert!(matches!(client(&server).lookup(&g).await, Err(PcgwError::Blocked)));

    let server = MockServer::start().await;
    Mock::given(method("GET")).respond_with(ResponseTemplate::new(500)).mount(&server).await;
    assert!(matches!(client(&server).lookup(&g).await, Err(PcgwError::Failed(_))));

    // Servidor fora do ar.
    let dead = MockServer::start().await;
    let c = client(&dead);
    drop(dead);
    assert!(matches!(c.lookup(&g).await, Err(PcgwError::Failed(_))));
}

#[tokio::test]
async fn a_page_with_empty_tables_still_comes_back_with_unknowns() {
    let server = MockServer::start().await;
    cargo("Infobox_game", json!([{"title": {"Page": "Obscure"}}])).mount(&server).await;
    for t in ["API", "Video", "Input"] {
        cargo(t, json!([])).mount(&server).await;
    }
    Mock::given(method("GET"))
        .and(query_param("action", "parse"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"parse": {"sections": []}})))
        .mount(&server)
        .await;
    let d = client(&server).lookup(&game(SourceId::Gog, "99", "Obscure")).await.unwrap().unwrap().data;
    assert!(d.api.is_empty());
    assert_eq!((d.windowed, d.hdr, d.controller), (Tri::Unknown, Tri::Unknown, Tri::Unknown));
    assert!(d.groups.improvements.is_empty());
}

#[tokio::test]
async fn controller_support_keeps_limited_and_hackable_from_the_wiki() {
    let server = MockServer::start().await;
    cargo("Infobox_game", json!([{"title": {"Page": "Obscure"}}])).mount(&server).await;
    for t in ["API", "Video"] {
        cargo(t, json!([])).mount(&server).await;
    }
    cargo("Input", json!([{"title": {"Controller support": "hackable", "Full controller support": "false"}}]))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(query_param("action", "parse"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"parse": {"sections": []}})))
        .mount(&server)
        .await;
    let d = client(&server).lookup(&game(SourceId::Gog, "99", "Obscure")).await.unwrap().unwrap().data;
    assert_eq!(d.controller, Tri::Hackable);
}

/// Manual, na máquina dela: bate no site de verdade (o Cloudflare pode barrar) e confere os nomes dos campos.
/// `PCGW_LIVE=1 cargo test --package launcher-core --test pcgw live -- --ignored --nocapture`
#[tokio::test]
#[ignore]
async fn live_portal_2() {
    if std::env::var("PCGW_LIVE").is_err() {
        return;
    }
    let c = PcgwClient::new(Arc::new(Http::new(Duration::from_secs(1))), launcher_core::metadata::PCGW_BASE_URL);
    let r = c.lookup(&game(SourceId::Steam, "620", "Portal 2")).await;
    println!("{r:#?}");
    assert!(matches!(r, Ok(Some(_)) | Err(PcgwError::Blocked)), "{r:?}");
}
