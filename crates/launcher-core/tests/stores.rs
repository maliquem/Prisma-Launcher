use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use launcher_core::clock::FakeClock;
use launcher_core::library::{Db, Game, Games};
use launcher_core::media::{MediaCache, MediaStore, StoredMedia};
use launcher_core::metadata::{
    ArtKind, Field, GogStore, Http, MetadataProvider, ProviderError, SteamLocalArt, SteamStore,
};
use launcher_core::sources::{ImportedGame, LaunchSpec, SourceId};
use serde::Deserialize;
use wiremock::matchers::{method, path, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

fn fixture(name: &str) -> String {
    fs::read_to_string(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("tests/fixtures/http")
            .join(name),
    )
    .unwrap()
}

fn game(source: SourceId, source_id: &str, name: &str) -> (Db, Game) {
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
    let game = Games::list(&db).unwrap().remove(0);
    (db, game)
}

fn png(w: u32, h: u32) -> Vec<u8> {
    let img = image::RgbImage::from_pixel(w, h, image::Rgb([200, 30, 30]));
    let mut out = std::io::Cursor::new(Vec::new());
    img.write_to(&mut out, image::ImageFormat::Png).unwrap();
    out.into_inner()
}

#[test]
fn same_bytes_same_file() {
    let tmp = tempfile::tempdir().unwrap();
    let cache = MediaCache::new(tmp.path().to_path_buf());
    let bytes = png(600, 900);
    let a = cache.store(7, ArtKind::Cover, &bytes, "png").unwrap();
    let b = cache.store(7, ArtKind::Cover, &bytes, "png").unwrap();
    assert_eq!(a, b);
    let covers = fs::read_dir(tmp.path().join("7"))
        .unwrap()
        .filter(|e| {
            e.as_ref()
                .unwrap()
                .file_name()
                .to_string_lossy()
                .starts_with("cover-")
        })
        .count();
    assert_eq!(covers, 1);
    let thumb = a.thumb_path.expect("miniatura");
    assert!(thumb.exists());
    assert_eq!(image::image_dimensions(&thumb).unwrap(), (300, 450));
    // Só capas ganham miniatura.
    let bg = cache
        .store(7, ArtKind::Background, &png(40, 20), "png")
        .unwrap();
    assert!(bg.thumb_path.is_none());
}

#[test]
fn undecodable_cover_is_stored_without_thumb() {
    let tmp = tempfile::tempdir().unwrap();
    let cache = MediaCache::new(tmp.path().to_path_buf());
    let m = cache
        .store(1, ArtKind::Cover, b"nao e imagem", "jpg")
        .unwrap();
    assert!(m.path.exists());
    assert!(m.thumb_path.is_none());
}

#[tokio::test]
async fn steam_store_parses_appdetails() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/api/appdetails"))
        .and(query_param("appids", "620"))
        .and(query_param("l", "english"))
        .respond_with(
            ResponseTemplate::new(200).set_body_string(fixture("steam_appdetails_620.json")),
        )
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/appreviews/620"))
        .respond_with(
            ResponseTemplate::new(200).set_body_string(fixture("steam_appreviews_620.json")),
        )
        .mount(&server)
        .await;
    let store = SteamStore::new(Arc::new(Http::new(Duration::ZERO)), server.uri());
    let (_db, g) = game(SourceId::Steam, "620", "Portal 2");
    let cands = store.find(&g).await.unwrap();
    assert_eq!(cands.len(), 1);
    assert_eq!(cands[0].provider, "steam");
    assert_eq!(cands[0].provider_id, "620");
    assert_eq!(cands[0].confidence, 1.0);
    let f = store.fetch(&cands[0]).await.unwrap();
    let get = |field| {
        f.text
            .iter()
            .find(|(k, _)| *k == field)
            .map(|(_, v)| v.as_str())
    };
    assert_eq!(get(Field::Genres), Some("Action, Adventure"));
    assert_eq!(get(Field::Developer), Some("Valve"));
    assert_eq!(get(Field::Publisher), Some("Valve"));
    assert_eq!(get(Field::ReleaseDate), Some("18 Apr, 2011"));
    assert_eq!(get(Field::CriticScore), Some("95"));
    assert_eq!(get(Field::CriticSource), Some("metacritic"));
    assert_eq!(get(Field::CommunityScore), Some("82"));
    assert_eq!(get(Field::Features), Some("Single-player, Co-op"));
    assert_eq!(get(Field::AgeRating), None);
    assert!(
        get(Field::Description)
            .unwrap()
            .starts_with("The \"Perpetual Testing")
    );
    assert!(f.art.is_empty());
}

/// Avaliações em 429: o texto todo volta como erro (a fila tenta de novo); 404 só deixa a nota vazia.
#[tokio::test]
async fn steam_store_reviews_rate_limit_is_an_error_and_404_is_no_score() {
    for (status, keeps_text) in [(429, false), (404, true)] {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/api/appdetails"))
            .respond_with(ResponseTemplate::new(200).set_body_string(fixture("steam_appdetails_620.json")))
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/appreviews/620"))
            .respond_with(ResponseTemplate::new(status))
            .mount(&server)
            .await;
        let store = SteamStore::new(Arc::new(Http::new(Duration::ZERO)), server.uri());
        let (_db, g) = game(SourceId::Steam, "620", "Portal 2");
        let c = store.find(&g).await.unwrap().remove(0);
        match store.fetch(&c).await {
            Ok(f) => {
                assert!(keeps_text, "{status}");
                assert!(f.text.iter().all(|(k, _)| *k != Field::CommunityScore));
                assert!(f.text.iter().any(|(k, _)| *k == Field::Developer));
            }
            Err(e) => {
                assert!(!keeps_text, "{status}");
                assert!(matches!(e, ProviderError::RateLimited { .. }), "{e}");
            }
        }
    }
}

#[tokio::test]
async fn steam_store_unsuccessful_is_empty_and_other_sources_skipped() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/api/appdetails"))
        .respond_with(ResponseTemplate::new(200).set_body_string(r#"{"999":{"success":false}}"#))
        .mount(&server)
        .await;
    let store = SteamStore::new(Arc::new(Http::new(Duration::ZERO)), server.uri());
    let (_db, g) = game(SourceId::Steam, "999", "Nada");
    let c = store.find(&g).await.unwrap().remove(0);
    assert_eq!(store.fetch(&c).await.unwrap(), Default::default());
    let (_db2, gog) = game(SourceId::Gog, "5", "X");
    assert!(store.find(&gog).await.unwrap().is_empty());
}

#[tokio::test]
async fn gog_store_parses_product() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/products/1207658924"))
        .and(query_param("expand", "description"))
        .respond_with(
            ResponseTemplate::new(200).set_body_string(fixture("gog_product_1207658924.json")),
        )
        .mount(&server)
        .await;
    let store = GogStore::new(Arc::new(Http::new(Duration::ZERO)), server.uri());
    let (_db, g) = game(SourceId::Gog, "1207658924", "The Witcher: Enhanced Edition");
    let c = store.find(&g).await.unwrap().remove(0);
    assert_eq!(c.provider, "gog");
    let f = store.fetch(&c).await.unwrap();
    assert!(
        f.text.iter().any(
            |(k, v)| *k == Field::Description && v.starts_with("Become The Witcher, a monster")
        )
    );
    assert!(
        f.text
            .iter()
            .any(|(k, v)| *k == Field::ReleaseDate && v == "2008-09-16T00:00:00+0300")
    );
    let (_db2, steam) = game(SourceId::Steam, "1", "X");
    assert!(store.find(&steam).await.unwrap().is_empty());
}

#[derive(Deserialize, Debug)]
struct Pong {
    ok: bool,
}

#[tokio::test]
async fn http_maps_429_with_retry_after() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/x"))
        .respond_with(ResponseTemplate::new(429).insert_header("Retry-After", "7"))
        .mount(&server)
        .await;
    let http = Http::new(Duration::ZERO);
    let err = http
        .get_json::<Pong>(&format!("{}/x", server.uri()), &[])
        .await
        .unwrap_err();
    assert!(
        matches!(
            err,
            ProviderError::RateLimited {
                retry_after: Some(7)
            }
        ),
        "{err:?}"
    );
}

#[tokio::test]
async fn http_maps_status_and_parse_errors() {
    let server = MockServer::start().await;
    Mock::given(path("/404"))
        .respond_with(ResponseTemplate::new(404))
        .mount(&server)
        .await;
    Mock::given(path("/bad"))
        .respond_with(ResponseTemplate::new(200).set_body_string("nope"))
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/post"))
        .respond_with(ResponseTemplate::new(200).set_body_string(r#"{"ok":true}"#))
        .mount(&server)
        .await;
    let http = Http::new(Duration::ZERO);
    let u = |p: &str| format!("{}{}", server.uri(), p);
    assert!(matches!(
        http.get_json::<Pong>(&u("/404"), &[]).await,
        Err(ProviderError::Http(404))
    ));
    assert!(matches!(
        http.get_json::<Pong>(&u("/bad"), &[]).await,
        Err(ProviderError::Parse(_))
    ));
    let p: Pong = http
        .post_text(&u("/post"), &[("Client-ID", "x")], "fields name;".into())
        .await
        .unwrap();
    assert!(p.ok);
}

#[tokio::test]
async fn http_spaces_requests() {
    let server = MockServer::start().await;
    Mock::given(path("/x"))
        .respond_with(ResponseTemplate::new(200).set_body_string(r#"{"ok":true}"#))
        .mount(&server)
        .await;
    let http = Http::new(Duration::from_millis(250));
    let start = Instant::now();
    for _ in 0..3 {
        http.get_json::<Pong>(&format!("{}/x", server.uri()), &[])
            .await
            .unwrap();
    }
    assert!(
        start.elapsed() >= Duration::from_millis(500),
        "{:?}",
        start.elapsed()
    );
}

#[tokio::test]
async fn steam_local_finds_both_layouts() {
    let tmp = tempfile::tempdir().unwrap();
    let lib = tmp.path().join("appcache").join("librarycache");
    fs::create_dir_all(lib.join("1145360")).unwrap();
    fs::write(lib.join("620_library_600x900.jpg"), b"a").unwrap();
    fs::write(lib.join("620_logo.png"), b"b").unwrap();
    fs::write(lib.join("1145360").join("library_600x900.jpg"), b"c").unwrap();
    fs::write(lib.join("1145360").join("library_hero.jpg"), b"d").unwrap();
    let p = SteamLocalArt::new(Some(tmp.path().to_path_buf()));
    assert_eq!(p.name(), "steam_local");
    assert!(p.fields().is_empty());

    let (_d, old) = game(SourceId::Steam, "620", "Portal 2");
    let c = p.find(&old).await.unwrap().remove(0);
    let f = p.fetch(&c).await.unwrap();
    assert_eq!(f.art.len(), 2);
    assert!(
        f.art.contains(&(
            ArtKind::Cover,
            lib.join("620_library_600x900.jpg")
                .to_string_lossy()
                .into_owned()
        ))
    );
    assert!(f.art.iter().any(|(k, _)| *k == ArtKind::Logo));

    let (_d, new) = game(SourceId::Steam, "1145360", "Hades");
    let c = p.find(&new).await.unwrap().remove(0);
    let f = p.fetch(&c).await.unwrap();
    assert!(
        f.art.contains(&(
            ArtKind::Cover,
            lib.join("1145360")
                .join("library_600x900.jpg")
                .to_string_lossy()
                .into_owned()
        ))
    );
    assert!(f.art.iter().any(|(k, _)| *k == ArtKind::Background));

    let (_d, gog) = game(SourceId::Gog, "620", "X");
    assert!(p.find(&gog).await.unwrap().is_empty());
}

#[test]
fn best_art_prefers_steam_local() {
    let (db, g) = game(SourceId::Steam, "620", "Portal 2");
    let m = |name: &str| StoredMedia {
        path: name.into(),
        thumb_path: None,
        hash: name.into(),
        palette: None,
    };
    MediaStore::save(&db, g.id, ArtKind::Cover, "igdb", &m("igdb")).unwrap();
    MediaStore::save(&db, g.id, ArtKind::Cover, "aaa", &m("aaa")).unwrap();
    assert_eq!(
        MediaStore::best(&db, g.id, ArtKind::Cover)
            .unwrap()
            .unwrap()
            .hash,
        "igdb"
    );
    MediaStore::save(&db, g.id, ArtKind::Cover, "steamgriddb", &m("sgdb")).unwrap();
    assert_eq!(
        MediaStore::best(&db, g.id, ArtKind::Cover)
            .unwrap()
            .unwrap()
            .hash,
        "sgdb"
    );
    MediaStore::save(&db, g.id, ArtKind::Cover, "steam_local", &m("local")).unwrap();
    assert_eq!(
        MediaStore::best(&db, g.id, ArtKind::Cover)
            .unwrap()
            .unwrap()
            .hash,
        "local"
    );
    Games::set_override(&db, g.id, "pref.art", Some("igdb")).unwrap();
    assert_eq!(
        MediaStore::best(&db, g.id, ArtKind::Cover)
            .unwrap()
            .unwrap()
            .hash,
        "igdb"
    );
    assert!(
        MediaStore::best(&db, g.id, ArtKind::Logo)
            .unwrap()
            .is_none()
    );
}

#[tokio::test]
async fn steam_store_reads_screenshot_urls_capped_at_twelve() {
    let server = MockServer::start().await;
    let shots: Vec<_> = (0..14)
        .map(|i| {
            serde_json::json!({
                "id": i,
                "path_thumbnail": format!("https://cdn.test/{i}.600x338.jpg"),
                "path_full": format!("https://cdn.test/{i}.1920x1080.jpg"),
            })
        })
        .collect();
    let body = serde_json::json!({"620": {"success": true, "data": {"screenshots": shots}}});
    Mock::given(method("GET"))
        .and(path("/api/appdetails"))
        .respond_with(ResponseTemplate::new(200).set_body_string(body.to_string()))
        .mount(&server)
        .await;
    let store = SteamStore::new(Arc::new(Http::new(Duration::ZERO)), server.uri());
    let (_db, g) = game(SourceId::Steam, "620", "Portal 2");
    let cands = store.find(&g).await.unwrap();
    let f = store.fetch(&cands[0]).await.unwrap();
    assert_eq!(f.screenshots.len(), 12);
    assert_eq!(f.screenshots[0], "https://cdn.test/0.1920x1080.jpg");
    assert_eq!(f.screenshots[11], "https://cdn.test/11.1920x1080.jpg");
}

#[test]
fn community_score_needs_ten_reviews() {
    assert_eq!(launcher_core::metadata::community_score(1234, 1500), Some(82));
    assert_eq!(launcher_core::metadata::community_score(9, 9), None);
}
