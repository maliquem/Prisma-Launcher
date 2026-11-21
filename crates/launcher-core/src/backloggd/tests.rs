use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use serde_json::json;
use wiremock::matchers::{body_string_contains, header, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::*;
use crate::clock::FakeClock;
use crate::library::{Db, Game, Games, Settings};
use crate::metadata::Igdb;
use crate::sources::{ImportedGame, LaunchSpec, SourceId};
use crate::sys::credentials::{Credentials, KEY_IGDB_CLIENT_ID, KEY_IGDB_CLIENT_SECRET, MemoryCredentials};

const NOW: i64 = 1_000_000;
const COOKIE: &str = "_backloggd_session=abc";
/// Trecho da página do jogo como o site serve (atributos na ordem do site, nome com entidade HTML).
const PAGE: &str = r#"<html><head><meta name="csrf-param" content="authenticity_token" />
<meta name="csrf-token" content="tok+/=" /></head><body>
<div id="game-page-meta" class="d-none" data-game-id="113112" data-name="Hades" data-slug="hades--1"></div>
</body></html>"#;

fn db() -> Db {
    Db::open_in_memory().unwrap()
}

fn game(db: &Db, name: &str) -> Game {
    let r = Games::reconcile(
        db,
        &FakeClock::new(1),
        SourceId::Steam,
        &[ImportedGame {
            source: SourceId::Steam,
            source_id: "1145360".into(),
            name: name.into(),
            install_dir: PathBuf::from("C:\\Games\\x"),
            launch: LaunchSpec::Uri { uri: "steam://rungameid/1145360".into() },
        }],
    )
    .unwrap();
    Games::get(db, r.added[0]).unwrap().unwrap()
}

fn http() -> Arc<Http> {
    Arc::new(Http::new(Duration::ZERO))
}

fn client(server: &MockServer) -> Client {
    Client::new(http(), server.uri())
}

/// Conta ligada no Backloggd e chaves do IGDB no cofre.
fn creds() -> Arc<MemoryCredentials> {
    let c = MemoryCredentials::default();
    c.set(KEY_SESSION, COOKIE).unwrap();
    c.set(KEY_IGDB_CLIENT_ID, "id").unwrap();
    c.set(KEY_IGDB_CLIENT_SECRET, "secret").unwrap();
    Arc::new(c)
}

fn igdb(server: &MockServer, creds: &Arc<MemoryCredentials>) -> Igdb {
    let uri = server.uri();
    Igdb::new(http(), creds.clone(), Arc::new(FakeClock::new(NOW)), format!("{uri}/token"), format!("{uri}/igdb"))
}

/// IGDB: o jogo da Steam vira o id 1234, de nome `name`, com o slug `hades--1`.
async fn mount_igdb(server: &MockServer, name: &str) {
    Mock::given(method("POST"))
        .and(path("/token"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"access_token": "t", "expires_in": 3600})))
        .mount(server)
        .await;
    Mock::given(method("POST"))
        .and(path("/igdb/external_games"))
        .and(body_string_contains("1145360"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!([{"game": {"id": 1234, "name": name}}])))
        .mount(server)
        .await;
    Mock::given(method("POST"))
        .and(path("/igdb/games"))
        .and(body_string_contains("where id = 1234"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!([{"slug": "hades--1"}])))
        .mount(server)
        .await;
}

/// Sessão válida (o site manda quem entrou para fora da página de entrar) e a página do jogo.
async fn mount_site(server: &MockServer) {
    Mock::given(method("GET"))
        .and(path("/users/sign_in"))
        .respond_with(ResponseTemplate::new(302).insert_header("Location", "/"))
        .mount(server)
        .await;
    Mock::given(method("GET")).and(path("/")).respond_with(ResponseTemplate::new(200)).mount(server).await;
    Mock::given(method("GET"))
        .and(path("/games/hades--1/"))
        .and(header("Cookie", COOKIE))
        .respond_with(ResponseTemplate::new(200).set_body_string(PAGE))
        .mount(server)
        .await;
}

/// `/api/user/games/logs`: `before` na primeira leitura, `after` nas seguintes.
async fn mount_logs(server: &MockServer, before: serde_json::Value, after: serde_json::Value) {
    let logs = || {
        Mock::given(method("POST"))
            .and(path("/api/user/games/logs"))
            .and(header("X-CSRF-Token", "tok+/="))
            .and(body_string_contains("ids%5B%5D=113112"))
    };
    logs().respond_with(ResponseTemplate::new(200).set_body_json(before)).up_to_n_times(1).mount(server).await;
    logs().respond_with(ResponseTemplate::new(200).set_body_json(after)).mount(server).await;
}

async fn mount_log(server: &MockServer, kind: &str, times: u64) {
    Mock::given(method("POST"))
        .and(path("/log/"))
        .and(header("X-CSRF-Token", "tok+/="))
        .and(header("Referer", format!("{}/games/hades--1/", server.uri()).as_str()))
        .and(body_string_contains(format!("type={kind}&game_id=113112").as_str()))
        .respond_with(ResponseTemplate::new(200).set_body_string(""))
        .expect(times)
        .mount(server)
        .await;
}

fn playing(on: bool) -> serde_json::Value {
    json!({"113112": {"is_play": false, "is_playing": on, "is_backlog": false, "game_log_id": 7}})
}

async fn run(db: &Db, server: &MockServer, creds: &Arc<MemoryCredentials>) -> Outcome {
    process_queue(db, &client(server), &igdb(server, creds), creds.as_ref(), NOW).await
}

#[test]
fn le_a_pagina_do_jogo() {
    let meta = tag_with(PAGE, r#"id="game-page-meta""#).unwrap();
    assert_eq!(attr(meta, "data-game-id").as_deref(), Some("113112"));
    assert_eq!(attr(r#"<a data-name="Ratchet &amp; Clank">"#, "data-name").as_deref(), Some("Ratchet & Clank"));
    assert_eq!(attr(r#"<a meta-data-name="x">"#, "data-name"), None);
}

#[tokio::test]
async fn jogando_le_antes_liga_e_confere() {
    let server = MockServer::start().await;
    mount_igdb(&server, "Hades").await;
    mount_site(&server).await;
    mount_logs(&server, json!({}), playing(true)).await;
    mount_log(&server, "playing", 1).await;
    let db = db();
    let g = game(&db, "Hades");
    Backloggd::enqueue_playing(&db, g.id).unwrap();

    assert_eq!(run(&db, &server, &creds()).await, Outcome::Sent(1));
    assert_eq!(Backloggd::len(&db).unwrap(), 0);
    assert_eq!(Backloggd::link(&db, g.id).unwrap().unwrap().0, "hades--1");
}

#[tokio::test]
async fn jogando_que_ja_esta_ligado_nao_e_tocado() {
    let server = MockServer::start().await;
    mount_igdb(&server, "Hades").await;
    mount_site(&server).await;
    mount_logs(&server, playing(true), playing(true)).await;
    mount_log(&server, "playing", 0).await; // liga/desliga: mandar de novo desligaria
    let db = db();
    let g = game(&db, "Hades");
    Backloggd::enqueue_playing(&db, g.id).unwrap();
    assert_eq!(run(&db, &server, &creds()).await, Outcome::Sent(1));
}

#[tokio::test]
async fn zerado_marca_jogado_e_o_estado() {
    let server = MockServer::start().await;
    mount_igdb(&server, "Hades").await;
    mount_site(&server).await;
    mount_logs(&server, playing(true), json!({"113112": {"is_play": true, "is_playing": false}})).await;
    mount_log(&server, "play", 1).await;
    Mock::given(method("PATCH"))
        .and(path("/log/status/"))
        .and(body_string_contains("game_id=113112&status_id=0"))
        .respond_with(ResponseTemplate::new(200))
        .expect(1)
        .mount(&server)
        .await;
    let db = db();
    let g = game(&db, "Hades");
    Backloggd::enqueue_played(&db, g.id, 0).unwrap();
    assert_eq!(run(&db, &server, &creds()).await, Outcome::Sent(1));
}

#[tokio::test]
async fn escrita_que_nao_aparece_para_e_nunca_repete() {
    let server = MockServer::start().await;
    mount_igdb(&server, "Hades").await;
    mount_site(&server).await;
    mount_logs(&server, json!({}), json!({})).await;
    mount_log(&server, "playing", 1).await;
    let db = db();
    let g = game(&db, "Hades");
    Backloggd::enqueue_playing(&db, g.id).unwrap();

    assert_eq!(run(&db, &server, &creds()).await, Outcome::SiteChanged);
    assert_eq!(work::state(&db).0, "site_changed");
    assert_eq!(Backloggd::len(&db).unwrap(), 0, "descartado: tentar de novo poderia desligar");
}

#[tokio::test]
async fn sessao_vencida_pede_login_e_nao_perde_nada() {
    let server = MockServer::start().await;
    // Sem login o site mostra a página de entrar (sem redirecionar para fora dela).
    Mock::given(method("GET")).and(path("/users/sign_in")).respond_with(ResponseTemplate::new(200)).mount(&server).await;
    let db = db();
    let g = game(&db, "Hades");
    Backloggd::enqueue_playing(&db, g.id).unwrap();
    assert_eq!(run(&db, &server, &creds()).await, Outcome::SignIn);
    assert_eq!(Backloggd::len(&db).unwrap(), 1);
}

#[tokio::test]
async fn sem_chaves_do_igdb_a_fila_espera() {
    let server = MockServer::start().await;
    mount_site(&server).await;
    let db = db();
    let g = game(&db, "Hades");
    Backloggd::enqueue_playing(&db, g.id).unwrap();
    let only_site = Arc::new(MemoryCredentials::default());
    only_site.set(KEY_SESSION, COOKIE).unwrap();
    assert_eq!(run(&db, &server, &only_site).await, Outcome::NoIgdb);
    assert_eq!((Backloggd::len(&db).unwrap(), work::state(&db).0.as_str()), (1, "no_igdb"));
}

#[tokio::test]
async fn nome_que_nao_bate_e_sem_correspondencia_e_lembrado() {
    let server = MockServer::start().await;
    mount_igdb(&server, "Hades").await;
    mount_site(&server).await;
    let db = db();
    let g = game(&db, "Hades");
    // O IGDB acha pela loja, mas a página do slug é de outro jogo.
    server.reset().await;
    mount_igdb(&server, "Hades II").await;
    mount_site(&server).await;
    Backloggd::enqueue_playing(&db, g.id).unwrap();
    assert_eq!(run(&db, &server, &creds()).await, Outcome::Sent(0));
    assert_eq!(Backloggd::link(&db, g.id).unwrap().unwrap().0, "");

    // Dentro de 30 dias nem pergunta ao IGDB.
    server.reset().await;
    mount_site(&server).await;
    Backloggd::enqueue_playing(&db, g.id).unwrap();
    assert_eq!(run(&db, &server, &creds()).await, Outcome::Sent(0));
}

#[tokio::test]
async fn campo_que_some_da_resposta_e_site_mudado() {
    let server = MockServer::start().await;
    mount_igdb(&server, "Hades").await;
    mount_site(&server).await;
    // Sem `is_playing`: não dá para saber se "jogando" já está ligado, então não escreve.
    mount_logs(&server, json!({"113112": {"is_play": false}}), json!({})).await;
    mount_log(&server, "playing", 0).await;
    let db = db();
    let g = game(&db, "Hades");
    Backloggd::enqueue_playing(&db, g.id).unwrap();
    assert_eq!(run(&db, &server, &creds()).await, Outcome::SiteChanged);
    assert_eq!(Backloggd::len(&db).unwrap(), 1);
}

#[tokio::test]
async fn pagina_guardada_que_sumiu_vira_sem_correspondencia() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/users/sign_in"))
        .respond_with(ResponseTemplate::new(302).insert_header("Location", "/"))
        .mount(&server)
        .await;
    Mock::given(method("GET")).and(path("/")).respond_with(ResponseTemplate::new(200)).mount(&server).await;
    let db = db();
    let g = game(&db, "Hades");
    Backloggd::save_link(&db, g.id, "hades--1", NOW).unwrap();
    Backloggd::enqueue_playing(&db, g.id).unwrap();
    assert_eq!(run(&db, &server, &creds()).await, Outcome::Sent(0));
    assert_eq!((Backloggd::len(&db).unwrap(), Backloggd::link(&db, g.id).unwrap().unwrap().0), (0, String::new()));
}

#[test]
fn desligado_nao_escreve_nada() {
    let db = db();
    assert!(!glue::enqueue_playing(&db, creds().as_ref(), 1).unwrap());
    assert_eq!(Backloggd::len(&db).unwrap(), 0);
    let n: i64 = db
        .with(|c| c.query_row("SELECT COUNT(*) FROM sqlite_master WHERE name LIKE 'backloggd%'", [], |r| r.get(0)))
        .unwrap();
    assert_eq!(n, 0);
    Settings::set(&db, "backloggd.enabled", "1").unwrap();
    assert!(!glue::enqueue_playing(&db, &MemoryCredentials::default(), 1).unwrap(), "sem conta");
    assert!(glue::enqueue_playing(&db, creds().as_ref(), 1).unwrap());
    assert!(!glue::enqueue_playing(&db, creds().as_ref(), 1).unwrap(), "não duplica");
}

#[test]
fn escolha_nova_durante_o_envio_fica_na_fila() {
    let db = db();
    Backloggd::enqueue_played(&db, 1, 5).unwrap();
    let sending = Backloggd::due(&db, NOW).unwrap().remove(0);
    Backloggd::enqueue_played(&db, 1, 0).unwrap(); // "Zerado" enquanto "Jogado" ia
    Backloggd::done(&db, &sending).unwrap();
    assert_eq!(Backloggd::due(&db, NOW).unwrap()[0].action, Action::Played(0));
}

#[test]
fn falha_espera_cada_vez_mais() {
    let db = db();
    Backloggd::enqueue_playing(&db, 1).unwrap();
    let id = Backloggd::due(&db, NOW).unwrap()[0].id;
    Backloggd::failed(&db, id, NOW).unwrap();
    assert!(Backloggd::due(&db, NOW + 59).unwrap().is_empty());
    Backloggd::failed(&db, id, NOW).unwrap();
    assert!(Backloggd::due(&db, NOW + 299).unwrap().is_empty());
    assert_eq!(Backloggd::due(&db, NOW + 300).unwrap().len(), 1);
}

#[tokio::test]
async fn login_guarda_so_os_cookies_da_sessao() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/users/sign_in"))
        .and(header("Cookie", "_backloggd_session=abc"))
        .respond_with(ResponseTemplate::new(302).insert_header("Location", "/"))
        .mount(&server)
        .await;
    Mock::given(method("GET")).and(path("/users/sign_in")).respond_with(ResponseTemplate::new(200)).mount(&server).await;
    Mock::given(method("GET")).and(path("/")).respond_with(ResponseTemplate::new(200)).mount(&server).await;
    let db = db();
    let k = MemoryCredentials::default();
    let cookies = [("_ga".to_string(), "1".to_string()), ("_backloggd_session".to_string(), "abc".to_string())];
    glue::save_login(&db, &k, &client(&server), &cookies, NOW).await.unwrap();
    assert_eq!(k.get(KEY_SESSION).as_deref(), Some("_backloggd_session=abc"));

    let wrong = [("_ga".to_string(), "1".to_string())];
    assert!(glue::save_login(&db, &MemoryCredentials::default(), &client(&server), &wrong, NOW).await.is_err());
}
