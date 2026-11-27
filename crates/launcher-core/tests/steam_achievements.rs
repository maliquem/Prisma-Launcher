use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use launcher_core::achievements::steam::{STEAM_API_BASE_URL, SteamAchievements};
use launcher_core::achievements::{AchievementSet, AchievementSource, AchievementStore};
use launcher_core::clock::FakeClock;
use launcher_core::library::{Db, Game, Games};
use launcher_core::metadata::Http;
use launcher_core::sources::steam::active_account;
use launcher_core::sources::{ImportedGame, LaunchSpec, SourceId};
use launcher_core::sys::credentials::{Credentials, KEY_STEAM_WEB_API, MemoryCredentials};
use wiremock::matchers::{method, path, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

const APPID: &str = "4242";
const ACCOUNT: u32 = 1234;
const STEAMID_BASE: u64 = 76_561_197_960_265_728;
const ICON_CDN: &str = "https://cdn.akamai.steamstatic.com/steamcommunity/public/images/apps";
const RARITY_PATH: &str = "/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/";

// --- Escritor de KeyValues binário (cópia reduzida do de `kv_bin`) ---

enum V<'a> {
    Map(Vec<(&'a str, V<'a>)>),
    Str(&'a str),
    Int(i32),
}

fn write(entries: &[(&str, V)], out: &mut Vec<u8>) {
    for (key, v) in entries {
        out.push(match v {
            V::Map(_) => 0x00,
            V::Str(_) => 0x01,
            V::Int(_) => 0x02,
        });
        out.extend_from_slice(key.as_bytes());
        out.push(0);
        match v {
            V::Map(inner) => write(inner, out),
            V::Str(s) => {
                out.extend_from_slice(s.as_bytes());
                out.push(0);
            }
            V::Int(n) => out.extend_from_slice(&n.to_le_bytes()),
        }
    }
    out.push(0x08);
}

fn kv(entries: &[(&str, V)]) -> Vec<u8> {
    let mut out = Vec::new();
    write(entries, &mut out);
    out
}

// --- Fixtures ---

/// Uma conquista no formato mais comum: nome e descrição como mapa de idiomas.
fn bit<'a>(api: &'a str, names: Vec<(&'a str, V<'a>)>, hidden: V<'a>) -> V<'a> {
    V::Map(vec![
        ("name", V::Str(api)),
        (
            "display",
            V::Map(vec![
                ("name", V::Map(names)),
                (
                    "desc",
                    V::Map(vec![
                        ("english", V::Str("Desc EN")),
                        ("token", V::Str("#D")),
                    ]),
                ),
                ("hidden", hidden),
                ("icon", V::Str("abc.jpg")),
                ("icon_gray", V::Str("abc_g.jpg")),
            ]),
        ),
    ])
}

fn english(name: &str) -> Vec<(&str, V<'_>)> {
    vec![("token", V::Str("#TOKEN")), ("english", V::Str(name))]
}

/// Schema com uma estatística de conquistas `stat` e uma numérica.
fn schema(bits: Vec<(&str, V)>) -> Vec<u8> {
    kv(&[(
        APPID,
        V::Map(vec![
            ("gamename", V::Str("Jogo")),
            (
                "stats",
                V::Map(vec![
                    (
                        "1",
                        V::Map(vec![("type", V::Str("1")), ("name", V::Str("kills"))]),
                    ),
                    (
                        "2",
                        V::Map(vec![("type", V::Str("4")), ("bits", V::Map(bits))]),
                    ),
                ]),
            ),
        ]),
    )])
}

fn three_bits() -> Vec<u8> {
    schema(vec![
        ("0", bit("ACH_A", english("Alpha"), V::Str("0"))),
        ("1", bit("ACH_B", english("Beta"), V::Str("1"))),
        ("2", bit("ACH_C", english("Gamma"), V::Int(0))),
    ])
}

/// Arquivo do usuário: estatística 2 com a máscara e as horas dadas.
fn user(mask: i32, times: Vec<(&str, V)>) -> Vec<u8> {
    kv(&[(
        "cache",
        V::Map(vec![
            ("crc", V::Int(1)),
            ("PendingChanges", V::Int(0)),
            ("1", V::Map(vec![("data", V::Int(77))])),
            (
                "2",
                V::Map(vec![
                    ("data", V::Int(mask)),
                    ("AchievementTimes", V::Map(times)),
                ]),
            ),
        ]),
    )])
}

struct Steam {
    _tmp: tempfile::TempDir,
    root: PathBuf,
}

impl Steam {
    fn new() -> Steam {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("Steam");
        fs::create_dir_all(root.join("appcache/stats")).unwrap();
        fs::create_dir_all(root.join("config")).unwrap();
        Steam { _tmp: tmp, root }
    }

    fn stats(&self, name: &str, bytes: &[u8]) -> PathBuf {
        let p = self.root.join("appcache/stats").join(name);
        fs::write(&p, bytes).unwrap();
        p
    }

    fn schema(&self, bytes: &[u8]) {
        self.stats(&format!("UserGameStatsSchema_{APPID}.bin"), bytes);
    }

    fn user(&self, account: u32, bytes: &[u8]) -> PathBuf {
        self.stats(&format!("UserGameStats_{account}_{APPID}.bin"), bytes)
    }

    fn login_users(&self, users: &[(u64, &[(&str, &str)])]) {
        let mut text = String::from("\"users\"\n{\n");
        for (id, fields) in users {
            text.push_str(&format!("\t\"{id}\"\n\t{{\n"));
            for (k, v) in *fields {
                text.push_str(&format!("\t\t\"{k}\"\t\t\"{v}\"\n"));
            }
            text.push_str("\t}\n");
        }
        text.push_str("}\n");
        fs::write(self.root.join("config/loginusers.vdf"), text).unwrap();
    }

    fn me(&self) {
        let id = STEAMID_BASE + u64::from(ACCOUNT);
        self.login_users(&[(id, &[("AccountName", "eu"), ("MostRecent", "1")])]);
    }
}

fn game(source: SourceId, source_id: &str) -> Game {
    let db = Db::open_in_memory().unwrap();
    let g = ImportedGame {
        source,
        source_id: source_id.into(),
        name: "Jogo".into(),
        install_dir: "C:/Jogo".into(),
        launch: LaunchSpec::Uri {
            uri: "x://run".into(),
        },
    };
    Games::reconcile(&db, &FakeClock::new(1), source, &[g]).unwrap();
    Games::list(&db).unwrap().remove(0)
}

fn steam_game() -> Game {
    game(SourceId::Steam, APPID)
}

fn creds(pairs: &[(&str, &str)]) -> Arc<MemoryCredentials> {
    let c = MemoryCredentials::default();
    for (k, v) in pairs {
        c.set(k, v).unwrap();
    }
    Arc::new(c)
}

fn source(root: Option<&Path>, base: &str, c: Arc<MemoryCredentials>) -> SteamAchievements {
    SteamAchievements::new(
        root.map(Path::to_path_buf),
        Arc::new(Http::new(Duration::ZERO)),
        c,
        base,
    )
}

/// Fonte sem chave, com a API apontando para um servidor que só responde 404.
async fn local(steam: &Steam) -> (MockServer, SteamAchievements) {
    let server = MockServer::start().await;
    let s = source(Some(&steam.root), &server.uri(), creds(&[]));
    (server, s)
}

async fn fetch(s: &SteamAchievements, lang: &str) -> Option<AchievementSet> {
    s.fetch(&steam_game(), lang).await.unwrap()
}

fn api_names(set: &AchievementSet) -> Vec<&str> {
    set.defs.iter().map(|d| d.api_name.as_str()).collect()
}

// --- Conta ativa ---

#[test]
fn active_account_reads_most_recent() {
    let steam = Steam::new();
    steam.login_users(&[
        (
            STEAMID_BASE + 10,
            &[("AccountName", "a"), ("Timestamp", "900")],
        ),
        (
            STEAMID_BASE + 20,
            &[
                ("AccountName", "b"),
                ("MostRecent", "1"),
                ("Timestamp", "100"),
            ],
        ),
    ]);
    assert_eq!(active_account(&steam.root), Some(20));
}

#[test]
fn active_account_falls_back_to_newest_timestamp() {
    let steam = Steam::new();
    steam.login_users(&[
        (
            STEAMID_BASE + 10,
            &[("MostRecent", "0"), ("timestamp", "100")],
        ),
        (STEAMID_BASE + 30, &[("timestamp", "900")]),
        (STEAMID_BASE + 20, &[("timestamp", "500")]),
    ]);
    assert_eq!(active_account(&steam.root), Some(30));
}

/// Ruling R6: sem `MostRecent` e sem `Timestamp`, não há conta ativa conhecida.
#[test]
fn active_account_none_without_most_recent_or_timestamp() {
    let steam = Steam::new();
    steam.login_users(&[
        (STEAMID_BASE + 10, &[("AccountName", "a")]),
        (
            STEAMID_BASE + 20,
            &[("MostRecent", "0"), ("Timestamp", "x")],
        ),
    ]);
    assert_eq!(active_account(&steam.root), None);
}

#[test]
fn active_account_none_without_file() {
    let steam = Steam::new();
    assert_eq!(active_account(&steam.root), None);
}

// --- Arquivos locais ---

#[tokio::test]
async fn local_schema_and_unlocks() {
    let steam = Steam::new();
    steam.me();
    steam.schema(&three_bits());
    steam.user(
        ACCOUNT,
        &user(
            0b101,
            vec![("0", V::Int(1_700_000_000)), ("2", V::Int(1_700_000_500))],
        ),
    );
    let (_server, s) = local(&steam).await;
    let set = fetch(&s, "en").await.unwrap();
    assert_eq!(api_names(&set), ["ACH_A", "ACH_B", "ACH_C"]);
    assert_eq!(
        set.unlocked,
        vec![
            ("ACH_A".to_string(), 1_700_000_000),
            ("ACH_C".to_string(), 1_700_000_500)
        ]
    );
    let a = &set.defs[0];
    assert_eq!(a.name, "Alpha");
    assert_eq!(a.description, "Desc EN");
    assert!(!a.hidden);
    assert!(set.defs[1].hidden);
    assert!(!set.defs[2].hidden);
    assert_eq!(
        a.icon_url.as_deref(),
        Some(&*format!("{ICON_CDN}/{APPID}/abc.jpg"))
    );
    assert_eq!(
        a.icon_locked_url.as_deref(),
        Some(&*format!("{ICON_CDN}/{APPID}/abc_g.jpg"))
    );
    assert_eq!(a.rarity, None);
}

#[tokio::test]
async fn schema_variants_are_accepted() {
    // `type` "ACHIEVEMENTS", bits com buraco e fora de ordem, nome e descrição como texto
    // simples, `hidden` ausente, sem ícone, e uma hora para um bit que não está no schema.
    let steam = Steam::new();
    steam.me();
    let bytes = kv(&[(
        APPID,
        V::Map(vec![(
            "stats",
            V::Map(vec![(
                "7",
                V::Map(vec![
                    ("type", V::Str("ACHIEVEMENTS")),
                    (
                        "bits",
                        V::Map(vec![
                            (
                                "5",
                                V::Map(vec![
                                    ("name", V::Str("LATE")),
                                    (
                                        "display",
                                        V::Map(vec![
                                            ("name", V::Str("Tarde")),
                                            ("desc", V::Str("Texto")),
                                        ]),
                                    ),
                                ]),
                            ),
                            ("0", bit("FIRST", english("Primeira"), V::Str("1"))),
                        ]),
                    ),
                ]),
            )]),
        )]),
    )]);
    steam.schema(&bytes);
    let user_bytes = kv(&[(
        "cache",
        V::Map(vec![(
            "7",
            V::Map(vec![
                // Bits 5 e 9 ligados; o 9 não existe no schema.
                ("data", V::Int((1 << 5) | (1 << 9))),
                (
                    "AchievementTimes",
                    V::Map(vec![("5", V::Int(50)), ("9", V::Int(90))]),
                ),
            ]),
        )]),
    )]);
    steam.user(ACCOUNT, &user_bytes);
    let (_server, s) = local(&steam).await;
    let set = fetch(&s, "en").await.unwrap();
    assert_eq!(api_names(&set), ["FIRST", "LATE"]);
    let late = &set.defs[1];
    assert_eq!(
        (late.name.as_str(), late.description.as_str()),
        ("Tarde", "Texto")
    );
    assert!(!late.hidden);
    assert_eq!(late.icon_url, None);
    assert_eq!(late.icon_locked_url, None);
    assert!(set.defs[0].hidden);
    assert_eq!(set.unlocked, vec![("LATE".to_string(), 50)]);
}

#[tokio::test]
async fn negative_mask_and_missing_time() {
    // Bit 31 deixa o int32 negativo; bit 1 ligado sem hora vira hora 0.
    let steam = Steam::new();
    steam.me();
    steam.schema(&schema(vec![
        ("1", bit("ONE", english("Um"), V::Str("0"))),
        ("31", bit("TOP", english("Topo"), V::Str("0"))),
    ]));
    steam.user(ACCOUNT, &user(i32::MIN | 0b10, vec![("31", V::Int(310))]));
    let (_server, s) = local(&steam).await;
    let set = fetch(&s, "en").await.unwrap();
    assert_eq!(
        set.unlocked,
        vec![("ONE".to_string(), 0), ("TOP".to_string(), 310)]
    );
}

#[tokio::test]
async fn localized_name_falls_back_to_english() {
    let steam = Steam::new();
    steam.schema(&three_bits());
    let (_server, s) = local(&steam).await;
    let set = fetch(&s, "pt-BR").await.unwrap();
    assert_eq!(set.defs[0].name, "Alpha");
    assert_eq!(set.defs[0].description, "Desc EN");
}

#[tokio::test]
async fn brazilian_name_used() {
    let steam = Steam::new();
    steam.schema(&schema(vec![(
        "0",
        bit(
            "ACH_A",
            vec![
                ("english", V::Str("Alpha")),
                ("brazilian", V::Str("Alfa")),
                ("token", V::Str("#T")),
            ],
            V::Str("0"),
        ),
    )]));
    let (_server, s) = local(&steam).await;
    assert_eq!(fetch(&s, "pt-BR").await.unwrap().defs[0].name, "Alfa");
    assert_eq!(fetch(&s, "en").await.unwrap().defs[0].name, "Alpha");
    // Idioma desconhecido vira inglês.
    assert_eq!(fetch(&s, "xx").await.unwrap().defs[0].name, "Alpha");
}

#[tokio::test]
async fn no_user_file_means_nothing_unlocked() {
    let steam = Steam::new();
    steam.me();
    steam.schema(&three_bits());
    let (_server, s) = local(&steam).await;
    let set = fetch(&s, "en").await.unwrap();
    assert_eq!(set.defs.len(), 3);
    assert!(set.unlocked.is_empty());
}

#[tokio::test]
async fn other_accounts_file_is_ignored_when_account_known() {
    let steam = Steam::new();
    steam.me();
    steam.schema(&three_bits());
    steam.user(999, &user(0b111, vec![("0", V::Int(1))]));
    let (_server, s) = local(&steam).await;
    assert!(fetch(&s, "en").await.unwrap().unlocked.is_empty());
}

#[tokio::test]
async fn newest_user_file_used_without_account() {
    let steam = Steam::new();
    steam.schema(&three_bits());
    let old = steam.user(111, &user(0b001, vec![("0", V::Int(10))]));
    let new = steam.user(222, &user(0b100, vec![("2", V::Int(20))]));
    let now = SystemTime::now();
    let set_mtime = |p: &Path, t: SystemTime| {
        fs::File::options()
            .write(true)
            .open(p)
            .unwrap()
            .set_modified(t)
            .unwrap()
    };
    set_mtime(&old, now - Duration::from_secs(3600));
    set_mtime(&new, now);
    let (_server, s) = local(&steam).await;
    assert_eq!(
        fetch(&s, "en").await.unwrap().unlocked,
        vec![("ACH_C".to_string(), 20)]
    );
}

#[tokio::test]
async fn schema_without_bits_is_none() {
    let steam = Steam::new();
    steam.schema(&kv(&[(
        APPID,
        V::Map(vec![(
            "stats",
            V::Map(vec![("1", V::Map(vec![("type", V::Str("INT"))]))]),
        )]),
    )]));
    let (_server, s) = local(&steam).await;
    assert_eq!(fetch(&s, "en").await, None);
}

/// Ruling R10/R20: arquivo do usuário corrompido é erro (o Core guarda os desbloqueios salvos),
/// nunca "nada desbloqueado".
#[tokio::test]
async fn corrupt_user_file_is_an_error() {
    let steam = Steam::new();
    steam.me();
    steam.schema(&three_bits());
    let full = user(0b101, vec![("0", V::Int(1)), ("2", V::Int(2))]);
    steam.user(ACCOUNT, &full[..full.len() - 6]);
    let (_server, s) = local(&steam).await;
    assert!(s.fetch(&steam_game(), "en").await.is_err());
}

/// Arquivo do usuário que existe mas não abre (aqui, uma pasta no lugar dele) também é erro.
#[tokio::test]
async fn unreadable_user_file_is_an_error() {
    let steam = Steam::new();
    steam.me();
    steam.schema(&three_bits());
    fs::create_dir(
        steam
            .root
            .join("appcache/stats")
            .join(format!("UserGameStats_{ACCOUNT}_{APPID}.bin")),
    )
    .unwrap();
    let (_server, s) = local(&steam).await;
    assert!(s.fetch(&steam_game(), "en").await.is_err());
}

#[tokio::test]
async fn corrupt_schema_without_key_is_none() {
    let steam = Steam::new();
    let full = three_bits();
    steam.schema(&full[..full.len() / 2]);
    let (_server, s) = local(&steam).await;
    assert_eq!(fetch(&s, "en").await, None);
}

// --- Rede ---

#[tokio::test]
async fn rarity_from_public_api() {
    let steam = Steam::new();
    steam.schema(&three_bits());
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path(RARITY_PATH))
        .and(query_param("gameid", APPID))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "achievementpercentages": { "achievements": [
                { "name": "ACH_C", "percent": 3.5 },
                { "name": "ACH_A", "percent": "42.25" },
                { "name": "ACH_B", "percent": 150.0 },
                { "name": "OUTRO", "percent": 1.0 }
            ]}
        })))
        .expect(1)
        .mount(&server)
        .await;
    let s = source(Some(&steam.root), &server.uri(), creds(&[]));
    let set = fetch(&s, "en").await.unwrap();
    let rarity: Vec<Option<f32>> = set.defs.iter().map(|d| d.rarity).collect();
    assert_eq!(rarity, [Some(42.25), None, Some(3.5)]);
}

/// Raridade gravada há menos de 7 dias vale sem pedir de novo; mais velha, pede.
#[tokio::test]
async fn rarity_is_reused_for_seven_days() {
    let steam = Steam::new();
    steam.schema(&three_bits());
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path(RARITY_PATH))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "achievementpercentages": { "achievements": [{ "name": "ACH_A", "percent": 42.0 }] }
        })))
        .expect(2)
        .mount(&server)
        .await;
    let db = Arc::new(Db::open_in_memory().unwrap());
    let g = ImportedGame {
        source: SourceId::Steam,
        source_id: APPID.into(),
        name: "Jogo".into(),
        install_dir: "C:/Jogo".into(),
        launch: LaunchSpec::Uri { uri: "x://run".into() },
    };
    Games::reconcile(&db, &FakeClock::new(1), SourceId::Steam, &[g]).unwrap();
    let game = Games::list(&db).unwrap().remove(0);
    let clock = Arc::new(FakeClock::new(1_000_000));
    let s = source(Some(&steam.root), &server.uri(), creds(&[])).with_rarity_cache(db.clone(), clock.clone());
    let first = s.fetch(&game, "en").await.unwrap().unwrap();
    assert_eq!(first.defs[0].rarity, Some(42.0));
    AchievementStore::save(&db, game.id, "steam", &first).unwrap();

    clock.advance(6 * 24 * 3600);
    let again = s.fetch(&game, "en").await.unwrap().unwrap();
    assert_eq!(again.defs[0].rarity, Some(42.0), "veio do banco");
    assert_eq!(server.received_requests().await.unwrap().len(), 1);

    clock.advance(2 * 24 * 3600);
    s.fetch(&game, "en").await.unwrap();
    assert_eq!(server.received_requests().await.unwrap().len(), 2, "passou de 7 dias: pede de novo");
}

#[tokio::test]
async fn rarity_nan_is_dropped() {
    let steam = Steam::new();
    steam.schema(&three_bits());
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path(RARITY_PATH))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "achievementpercentages": { "achievements": [
                { "name": "ACH_A", "percent": "NaN" },
                { "name": "ACH_B", "percent": -1 },
                { "name": "ACH_C", "percent": 100 }
            ]}
        })))
        .mount(&server)
        .await;
    let s = source(Some(&steam.root), &server.uri(), creds(&[]));
    let rarity: Vec<Option<f32>> = fetch(&s, "en")
        .await
        .unwrap()
        .defs
        .iter()
        .map(|d| d.rarity)
        .collect();
    assert_eq!(rarity, [None, None, Some(100.0)]);
}

#[tokio::test]
async fn rarity_failure_is_not_fatal() {
    let steam = Steam::new();
    steam.schema(&three_bits());
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path(RARITY_PATH))
        .respond_with(ResponseTemplate::new(500))
        .expect(1)
        .mount(&server)
        .await;
    let s = source(Some(&steam.root), &server.uri(), creds(&[]));
    let set = fetch(&s, "en").await.unwrap();
    assert_eq!(set.defs.len(), 3);
    assert!(set.defs.iter().all(|d| d.rarity.is_none()));
}

#[tokio::test]
async fn web_api_fallback_without_local_files() {
    let steam = Steam::new();
    steam.me();
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/ISteamUserStats/GetSchemaForGame/v2/"))
        .and(query_param("key", "chave"))
        .and(query_param("appid", APPID))
        .and(query_param("l", "brazilian"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "game": { "gameName": "Jogo", "availableGameStats": { "achievements": [
                { "name": "W_A", "displayName": "Web A", "description": "Desc A", "hidden": 0,
                  "icon": "https://cdn/a.jpg", "icongray": "https://cdn/a_g.jpg" },
                { "name": "W_B", "displayName": "Web B", "hidden": 1 }
            ]}}
        })))
        .expect(1)
        .mount(&server)
        .await;
    let steamid = (STEAMID_BASE + u64::from(ACCOUNT)).to_string();
    Mock::given(method("GET"))
        .and(path("/ISteamUserStats/GetPlayerAchievements/v1/"))
        .and(query_param("key", "chave"))
        .and(query_param("steamid", steamid.as_str()))
        .and(query_param("appid", APPID))
        .and(query_param("l", "brazilian"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "playerstats": { "steamID": steamid, "success": true, "achievements": [
                { "apiname": "W_A", "achieved": 0, "unlocktime": 0 },
                { "apiname": "W_B", "achieved": 1, "unlocktime": 1_650_000_000 }
            ]}
        })))
        .expect(1)
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path(RARITY_PATH))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "achievementpercentages": { "achievements": [ { "name": "W_B", "percent": 7.5 } ]}
        })))
        .mount(&server)
        .await;
    let s = source(
        Some(&steam.root),
        &server.uri(),
        creds(&[(KEY_STEAM_WEB_API, "chave")]),
    );
    let set = fetch(&s, "pt-BR").await.unwrap();
    assert_eq!(api_names(&set), ["W_A", "W_B"]);
    let a = &set.defs[0];
    assert_eq!(
        (a.name.as_str(), a.description.as_str()),
        ("Web A", "Desc A")
    );
    assert!(!a.hidden);
    assert_eq!(a.icon_url.as_deref(), Some("https://cdn/a.jpg"));
    assert_eq!(a.icon_locked_url.as_deref(), Some("https://cdn/a_g.jpg"));
    let b = &set.defs[1];
    assert_eq!(b.description, "");
    assert!(b.hidden);
    assert_eq!(b.icon_url, None);
    assert_eq!(b.rarity, Some(7.5));
    assert_eq!(set.unlocked, vec![("W_B".to_string(), 1_650_000_000)]);
}

#[tokio::test]
async fn web_api_500_is_an_error() {
    let steam = Steam::new();
    steam.me();
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/ISteamUserStats/GetSchemaForGame/v2/"))
        .respond_with(ResponseTemplate::new(500))
        .expect(1)
        .mount(&server)
        .await;
    let s = source(
        Some(&steam.root),
        &server.uri(),
        creds(&[(KEY_STEAM_WEB_API, "chave")]),
    );
    assert!(s.fetch(&steam_game(), "en").await.is_err());
}

#[tokio::test]
async fn web_api_without_active_account_is_an_error() {
    // Sem `loginusers.vdf`: a lista de desbloqueios viria vazia e apagaria a salva.
    let steam = Steam::new();
    let server = MockServer::start().await;
    let s = source(
        Some(&steam.root),
        &server.uri(),
        creds(&[(KEY_STEAM_WEB_API, "chave")]),
    );
    assert!(s.fetch(&steam_game(), "en").await.is_err());
    assert!(server.received_requests().await.unwrap().is_empty());
}

#[tokio::test]
async fn no_files_no_key_is_none() {
    let steam = Steam::new();
    steam.me();
    let server = MockServer::start().await;
    let s = source(Some(&steam.root), &server.uri(), creds(&[]));
    assert_eq!(fetch(&s, "en").await, None);
    assert!(server.received_requests().await.unwrap().is_empty());
}

#[tokio::test]
async fn no_steam_root_no_key_is_none() {
    let server = MockServer::start().await;
    let s = source(None, &server.uri(), creds(&[]));
    assert_eq!(fetch(&s, "en").await, None);
}

#[test]
fn non_steam_game_not_handled() {
    let s = source(None, STEAM_API_BASE_URL, creds(&[]));
    assert_eq!(s.name(), "steam");
    assert!(s.handles(&steam_game()));
    assert!(!s.handles(&game(SourceId::Gog, APPID)));
    assert!(!s.handles(&game(SourceId::Epic, APPID)));
}
