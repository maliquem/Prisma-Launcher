use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use serde_json::{Value, json};
use wiremock::matchers::{body_string_contains, header, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::*;
use crate::clock::FakeClock;
use crate::library::{Db, Game, Games, Sessions, Settings};
use crate::metadata::{Http, ProviderError};
use crate::sources::{ImportedGame, LaunchSpec, SourceId};
use crate::sys::credentials::{Credentials, MemoryCredentials};

const SEARCH: &str = include_str!("../metadata/fixtures/hltb_search.json");
/// Resposta real do site para "Elden Ring" (2026-11-22).
const ELDEN: &str = include_str!("../metadata/fixtures/hltb_search_elden_ring.json");
const NOW: i64 = 1_000_000;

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
            source_id: name.into(),
            name: name.into(),
            install_dir: PathBuf::from("C:\\Games\\x"),
            launch: LaunchSpec::Uri { uri: "steam://rungameid/1".into() },
        }],
    )
    .unwrap();
    Games::get(db, r.added[0]).unwrap().unwrap()
}

fn client(server: &MockServer) -> Client {
    Client::new(Arc::new(Http::new(Duration::ZERO)), server.uri())
}

/// Como o site de verdade: sem `Origin` e `Referer` o `init` falha a impressão digital e a busca dá 404 (aqui o
/// mock sem correspondência também responde 404).
async fn mount_search(server: &MockServer, body: &str, times: u64) {
    let origin = server.uri();
    let referer = format!("{origin}/");
    Mock::given(method("GET"))
        .and(path("/api/search/site/init"))
        .and(header("origin", origin.as_str()))
        .and(header("referer", referer.as_str()))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"token": "tok"})))
        .mount(server)
        .await;
    Mock::given(method("POST"))
        .and(path("/api/search/site"))
        .and(header("x-auth-token", "tok"))
        .and(header("origin", origin.as_str()))
        .and(header("referer", referer.as_str()))
        .respond_with(ResponseTemplate::new(200).set_body_string(body))
        .expect(times)
        .mount(server)
        .await;
}

#[tokio::test]
async fn lookup_aplica_nome_identico_mesmo_com_continuacao_e_guarda() {
    let server = MockServer::start().await;
    mount_search(&server, SEARCH, 1).await; // a segunda chamada tem de vir do cache
    let db = db();
    let g = game(&db, "Hades");
    let c = client(&server);

    let t = lookup(&db, &c, &g, NOW).await.unwrap().unwrap();
    assert_eq!((t.hltb_id, t.main, t.plus, t.full, t.all), (62941, 84_950, 175_340, 343_179, 160_295));
    let again = lookup(&db, &c, &g, NOW + 86_400).await.unwrap().unwrap();
    assert_eq!(again.hltb_id, 62941);
}

#[tokio::test]
async fn lookup_sem_correspondencia_segura_nao_guarda_tempos_e_lembra() {
    let server = MockServer::start().await;
    mount_search(&server, SEARCH, 1).await;
    let db = db();
    let g = game(&db, "Hades III Reloaded Edition");
    let c = client(&server);

    assert_eq!(lookup(&db, &c, &g, NOW).await.unwrap(), None);
    assert_eq!(lookup(&db, &c, &g, NOW + 10).await.unwrap(), None);
    assert_eq!(Hltb::row(&db, g.id).unwrap().unwrap().hltb_id, 0);
}

#[tokio::test]
async fn lookup_acha_elden_ring_na_resposta_real_do_site() {
    let server = MockServer::start().await;
    mount_search(&server, ELDEN, 1).await;
    let db = db();
    let g = game(&db, "ELDEN RING");

    let t = lookup(&db, &client(&server), &g, NOW).await.unwrap().unwrap();
    assert_eq!((t.hltb_id, t.name.as_str(), t.main), (68151, "Elden Ring", 216_441));
}

#[tokio::test]
async fn erro_na_busca_nao_vira_sem_correspondencia_nem_e_guardado() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/api/search/site/init"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"token": "tok"})))
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/api/search/site"))
        .respond_with(ResponseTemplate::new(500))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/api/search/site"))
        .respond_with(ResponseTemplate::new(404))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    let db = db();
    let g = game(&db, "Elden Ring");
    let c = client(&server);

    assert!(matches!(lookup(&db, &c, &g, NOW).await, Err(ProviderError::Http(500))));
    assert!(matches!(lookup(&db, &c, &g, NOW + 1).await, Err(ProviderError::Http(404))));
    assert_eq!(Hltb::row(&db, g.id).unwrap(), None);
}

#[test]
fn esquecer_sem_correspondencia_deixa_os_tempos_achados() {
    let db = db();
    let (miss, hit) = (game(&db, "Sem Par"), game(&db, "Hades"));
    Hltb::save_no_match(&db, miss.id, NOW).unwrap();
    let t = Times { hltb_id: 5, name: "Hades".into(), main: 1, plus: 2, full: 3, all: 4, fetched_at: NOW };
    Hltb::save_times(&db, hit.id, &t).unwrap();

    Hltb::forget_misses(&db).unwrap();
    assert_eq!(Hltb::row(&db, miss.id).unwrap(), None);
    assert_eq!(Hltb::row(&db, hit.id).unwrap(), Some(t));
}

#[test]
fn limpeza_dos_sem_correspondencia_antigos_roda_so_uma_vez() {
    let db = db();
    let g = game(&db, "Elden Ring");
    Hltb::save_no_match(&db, g.id, NOW).unwrap();
    glue::forget_old_misses(&db).unwrap();
    assert_eq!(Hltb::row(&db, g.id).unwrap(), None);

    // Um "sem correspondência" de verdade, gravado depois, não é apagado na próxima chamada.
    Hltb::save_no_match(&db, g.id, NOW).unwrap();
    glue::forget_old_misses(&db).unwrap();
    assert!(Hltb::row(&db, g.id).unwrap().is_some());
}

#[tokio::test]
async fn lookup_busca_de_novo_depois_de_30_dias() {
    let server = MockServer::start().await;
    mount_search(&server, SEARCH, 2).await;
    let db = db();
    let g = game(&db, "Hades");
    let c = client(&server);

    lookup(&db, &c, &g, NOW).await.unwrap();
    lookup(&db, &c, &g, NOW + 31 * 86_400).await.unwrap();
}

#[tokio::test]
async fn busca_pede_outro_token_uma_vez_quando_o_403_vem() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/api/search/site/init"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"token": "tok"})))
        .expect(2)
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/api/search/site"))
        .respond_with(ResponseTemplate::new(403))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/api/search/site"))
        .respond_with(ResponseTemplate::new(200).set_body_string(SEARCH))
        .mount(&server)
        .await;

    let hits = client(&server).search("Hades").await.unwrap();
    assert_eq!(hits.len(), 3);
}

#[tokio::test]
async fn busca_com_resposta_fora_do_formato_vira_parse() {
    let server = MockServer::start().await;
    mount_search(&server, r#"{"outra":"coisa"}"#, 1).await;
    let err = client(&server).search("Hades").await.unwrap_err();
    assert!(matches!(err, ProviderError::Parse(_)), "{err:?}");
}

#[test]
fn fila_ignora_sessao_curta_e_nao_duplica() {
    let db = db();
    assert!(!Hltb::enqueue(&db, 1, 7, 59).unwrap());
    assert!(Hltb::enqueue(&db, 2, 7, 60).unwrap());
    assert!(!Hltb::enqueue(&db, 2, 7, 60).unwrap());
    assert_eq!(Hltb::len(&db).unwrap(), 1);
}

#[test]
fn fila_soma_por_jogo_e_espera_cresce_a_cada_falha() {
    let db = db();
    Hltb::enqueue(&db, 1, 7, 100).unwrap();
    Hltb::enqueue(&db, 2, 7, 200).unwrap();
    Hltb::enqueue(&db, 3, 8, 300).unwrap();
    let due = Hltb::due(&db, NOW).unwrap();
    assert_eq!(due.len(), 2);
    let p = |id, seconds| Pending { id, seconds, target: None };
    assert_eq!(due[0], Queued { game_id: 7, sessions: vec![p(1, 100), p(2, 200)] });

    Hltb::failed(&db, &[1, 2], NOW).unwrap();
    assert_eq!(Hltb::due(&db, NOW + 59).unwrap().len(), 1, "o jogo 7 espera 60 s");
    assert_eq!(Hltb::due(&db, NOW + 60).unwrap().len(), 2);
    Hltb::failed(&db, &[1], NOW + 60).unwrap();
    assert!(Hltb::due(&db, NOW + 60 + 299).unwrap().iter().all(|q| q.ids() != [1]), "segunda falha: 5 min");

    Hltb::retry_now(&db).unwrap();
    assert_eq!(Hltb::due(&db, 0).unwrap().len(), 2);
    Hltb::done(&db, &[1, 2, 3]).unwrap();
    assert_eq!(Hltb::len(&db).unwrap(), 0);
}

#[test]
fn limpar_apaga_tempos_e_fila() {
    let db = db();
    Hltb::save_no_match(&db, 1, NOW).unwrap();
    Hltb::enqueue(&db, 1, 1, 100).unwrap();
    Hltb::clear_all(&db).unwrap();
    assert_eq!((Hltb::row(&db, 1).unwrap(), Hltb::len(&db).unwrap()), (None, 0));
}

fn user() -> User {
    User { id: 9, name: "ana".into(), labels: json!({"custom": "Meu"}) }
}

#[test]
fn progress_body_grava_o_total_e_guarda_o_anterior() {
    let edit = json!({"gameId": 1, "general": {"progress": {"hours": 1, "minutes": "59", "seconds": 30}}, "x": [1]});
    let b = progress_body(&edit, &user(), 2 * 3600 + 44 * 60 + 30).unwrap();
    assert_eq!(b["general"]["progress"], json!({"hours": 2, "minutes": 44, "seconds": 30}));
    assert_eq!(b["general"]["progressBefore"], json!({"hours": 1, "minutes": "59", "seconds": 30}));
    assert_eq!((b["userId"].clone(), b["x"].clone()), (json!(9), json!([1])));
}

#[test]
fn progress_body_sem_o_campo_do_progresso_e_site_mudou() {
    let err = progress_body(&json!({"general": {}}), &user(), 60).unwrap_err();
    assert!(matches!(err, ProviderError::Parse(_)));
}

const COOKIE: &str = "session=abc";

async fn mount_account(server: &MockServer) {
    Mock::given(method("GET"))
        .and(path("/api/user"))
        .and(header("Cookie", COOKIE))
        .respond_with(ResponseTemplate::new(200).set_body_json(
            json!({"data": [{"user_id": 9, "user_name": "ana", "set_customtab": "Meu"}]}),
        ))
        .mount(server)
        .await;
}

async fn mount_site(server: &MockServer, edit: Value, submit: ResponseTemplate, submits: u64) {
    Mock::given(method("GET"))
        .and(path("/"))
        .respond_with(ResponseTemplate::new(200).set_body_string(r#"<script>{"buildId":"B-1_x"}</script>"#))
        .mount(server)
        .await;
    Mock::given(method("GET"))
        .and(path("/_next/data/B-1_x/game/62941/edit/ana.json"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"pageProps": {"editData": edit}})))
        .mount(server)
        .await;
    Mock::given(method("POST"))
        .and(path("/api/submit"))
        .and(header("Cookie", COOKIE))
        .and(header("Origin", server.uri().as_str()))
        .and(header("Referer", format!("{}/submit/edit/62941", server.uri()).as_str()))
        // 1 h 5 min 0 s já no perfil + 25 min das duas sessões somadas
        .and(body_string_contains(r#""progress":{"hours":1,"minutes":30,"seconds":0}"#))
        .respond_with(submit)
        .expect(submits)
        .mount(server)
        .await;
}

fn queued_db() -> Db {
    let db = db();
    let g = game(&db, "Hades");
    let t = Times { hltb_id: 62941, name: "Hades".into(), main: 1, plus: 1, full: 1, all: 1, fetched_at: NOW };
    Hltb::save_times(&db, g.id, &t).unwrap();
    Hltb::enqueue(&db, 1, g.id, 600).unwrap();
    Hltb::enqueue(&db, 2, g.id, 900).unwrap();
    db
}

fn edit_form() -> Value {
    json!({"gameId": 62941, "general": {"progress": {"hours": 1, "minutes": 5, "seconds": 0}}})
}

#[tokio::test]
async fn envia_a_fila_somada_e_esvazia() {
    let server = MockServer::start().await;
    mount_account(&server).await;
    mount_site(&server, edit_form(), ResponseTemplate::new(200).set_body_json(json!({"error": null})), 1).await;
    let db = queued_db();
    let creds = MemoryCredentials::default();
    creds.set(KEY_SESSION, COOKIE).unwrap();

    let out = process_queue(&db, &client(&server), &creds, NOW).await;
    assert_eq!(out, Outcome::Sent(1));
    assert_eq!(Hltb::len(&db).unwrap(), 0);
    assert_eq!(work::state(&db).0, "ok");
}

#[tokio::test]
async fn sem_cookie_pede_login_e_nao_perde_nada() {
    let server = MockServer::start().await;
    let db = queued_db();
    let out = process_queue(&db, &client(&server), &MemoryCredentials::default(), NOW).await;
    assert_eq!(out, Outcome::SignIn);
    assert_eq!((Hltb::len(&db).unwrap(), work::state(&db).0.as_str()), (2, "sign_in"));
}

#[tokio::test]
async fn sessao_vencida_401_pede_login() {
    let server = MockServer::start().await;
    Mock::given(method("GET")).and(path("/api/user")).respond_with(ResponseTemplate::new(401)).mount(&server).await;
    let db = queued_db();
    let creds = MemoryCredentials::default();
    creds.set(KEY_SESSION, COOKIE).unwrap();
    assert_eq!(process_queue(&db, &client(&server), &creds, NOW).await, Outcome::SignIn);
    assert_eq!(Hltb::len(&db).unwrap(), 2);
}

#[tokio::test]
async fn resposta_com_erro_para_a_fila_e_avisa_que_o_site_mudou() {
    let server = MockServer::start().await;
    mount_account(&server).await;
    mount_site(&server, edit_form(), ResponseTemplate::new(200).set_body_json(json!({"error": "boom"})), 1).await;
    let db = queued_db();
    let creds = MemoryCredentials::default();
    creds.set(KEY_SESSION, COOKIE).unwrap();

    assert_eq!(process_queue(&db, &client(&server), &creds, NOW).await, Outcome::SiteChanged);
    assert_eq!(Hltb::len(&db).unwrap(), 2, "nada é descartado");
    // Parado até passar um dia, sem nem chamar o site (o `expect(1)` acima não admite outra chamada).
    assert_eq!(process_queue(&db, &client(&server), &creds, NOW + 3_600).await, Outcome::SiteChanged);
}

#[tokio::test]
async fn falha_de_servidor_tenta_de_novo_mais_tarde() {
    let server = MockServer::start().await;
    mount_account(&server).await;
    mount_site(&server, edit_form(), ResponseTemplate::new(500), 1).await;
    let db = queued_db();
    let creds = MemoryCredentials::default();
    creds.set(KEY_SESSION, COOKIE).unwrap();

    assert_eq!(process_queue(&db, &client(&server), &creds, NOW).await, Outcome::Retry);
    assert_eq!(Hltb::due(&db, NOW + 59).unwrap().len(), 0);
    assert_eq!(Hltb::due(&db, NOW + 60).unwrap().len(), 1);
}

#[tokio::test]
async fn fila_sem_nada_vencido_nao_chama_o_site() {
    let server = MockServer::start().await; // qualquer chamada seria 404 e quebraria o resultado
    let out = process_queue(&db(), &client(&server), &MemoryCredentials::default(), NOW).await;
    assert_eq!(out, Outcome::Idle);
}

#[tokio::test]
async fn conta_sem_usuario_no_corpo_e_sessao_vencida() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/api/user"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"data": [{"user_id": 0}]})))
        .mount(&server)
        .await;
    let err = client(&server).user(COOKIE).await.unwrap_err();
    assert!(matches!(err, ProviderError::Http(401)));
}

#[test]
fn configuracao_fica_desligada_por_padrao() {
    // A chave de ligar só existe depois de a pessoa ligar: sem ela, nada do HLTB roda.
    assert_eq!(Settings::get(&db(), "hltb.enabled").unwrap(), None);
}

fn creds() -> MemoryCredentials {
    let c = MemoryCredentials::default();
    c.set(KEY_SESSION, COOKIE).unwrap();
    c
}

#[test]
fn len_sem_a_tabela_e_zero_e_nao_cria_nada() {
    let db = db();
    assert_eq!(Hltb::len(&db).unwrap(), 0);
    let n: i64 = db
        .with(|c| c.query_row("SELECT COUNT(*) FROM sqlite_master WHERE name LIKE 'hltb%'", [], |r| r.get(0)))
        .unwrap();
    assert_eq!(n, 0);
}

#[tokio::test]
async fn jogo_que_ainda_nao_esta_no_perfil_e_criado_antes_do_envio() {
    let server = MockServer::start().await;
    mount_account(&server).await;
    // Primeira leitura: o jogo não está no perfil. Depois do actionAdd ele aparece.
    Mock::given(method("GET"))
        .and(path("/_next/data/B-1_x/game/62941/edit/ana.json"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"pageProps": {"editData": null}})))
        .up_to_n_times(1)
        .mount(&server)
        .await;
    Mock::given(method("POST"))
        .and(path("/api/game/62941/user/9/actionAdd"))
        .and(header("Origin", server.uri().as_str()))
        .and(body_string_contains(r#""type":"playing""#))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"success": true})))
        .expect(1)
        .mount(&server)
        .await;
    mount_site(&server, edit_form(), ResponseTemplate::new(200).set_body_json(json!({})), 1).await;
    let db = queued_db();
    assert_eq!(process_queue(&db, &client(&server), &creds(), NOW).await, Outcome::Sent(1));
    assert_eq!(Hltb::len(&db).unwrap(), 0);
}

#[tokio::test]
async fn segundo_jogo_falhando_nao_desfaz_o_primeiro() {
    let server = MockServer::start().await;
    mount_account(&server).await;
    mount_site(&server, edit_form(), ResponseTemplate::new(200).set_body_json(json!({})), 1).await;
    Mock::given(method("GET"))
        .and(path("/_next/data/B-1_x/game/7/edit/ana.json"))
        .respond_with(ResponseTemplate::new(500))
        .mount(&server)
        .await;
    let db = queued_db();
    let g2 = game(&db, "Celeste");
    let t = Times { hltb_id: 7, name: "Celeste".into(), main: 1, plus: 1, full: 1, all: 1, fetched_at: NOW };
    Hltb::save_times(&db, g2.id, &t).unwrap();
    Hltb::enqueue(&db, 3, g2.id, 120).unwrap();

    assert_eq!(process_queue(&db, &client(&server), &creds(), NOW).await, Outcome::Retry);
    let left = Hltb::due(&db, NOW + 60).unwrap();
    assert_eq!(left.len(), 1);
    assert_eq!((left[0].game_id, left[0].ids()), (g2.id, vec![3]));
    assert!(Hltb::due(&db, NOW + 59).unwrap().is_empty(), "o que falhou espera");
}

#[tokio::test]
async fn site_mudado_tenta_de_novo_depois_de_um_dia() {
    let server = MockServer::start().await;
    mount_account(&server).await;
    mount_site(&server, edit_form(), ResponseTemplate::new(200).set_body_json(json!({"error": "boom"})), 1).await;
    let db = queued_db();
    assert_eq!(process_queue(&db, &client(&server), &creds(), NOW).await, Outcome::SiteChanged);

    server.reset().await;
    mount_account(&server).await;
    mount_site(&server, edit_form(), ResponseTemplate::new(200).set_body_json(json!({})), 1).await;
    assert_eq!(process_queue(&db, &client(&server), &creds(), NOW + 86_400).await, Outcome::Sent(1));
    assert_eq!(work::state(&db).0, "ok");
}

#[tokio::test]
async fn resposta_duvidosa_que_o_site_gravou_nao_soma_de_novo() {
    let server = MockServer::start().await;
    mount_account(&server).await;
    // 200 sem JSON: não dá para saber se gravou.
    mount_site(&server, edit_form(), ResponseTemplate::new(200).set_body_string("<html>"), 1).await;
    let db = queued_db();
    assert_eq!(process_queue(&db, &client(&server), &creds(), NOW).await, Outcome::SiteChanged);
    assert_eq!(Hltb::len(&db).unwrap(), 2);

    // Gravou: o perfil já mostra 1 h 30 min. Nenhum envio novo (`submits = 0`).
    server.reset().await;
    mount_account(&server).await;
    let saved = json!({"gameId": 62941, "general": {"progress": {"hours": 1, "minutes": 30, "seconds": 0}}});
    mount_site(&server, saved, ResponseTemplate::new(200).set_body_json(json!({})), 0).await;
    assert_eq!(process_queue(&db, &client(&server), &creds(), NOW + 86_400).await, Outcome::Sent(1));
    assert_eq!(Hltb::len(&db).unwrap(), 0);
}

#[tokio::test]
async fn sem_internet_na_hora_do_envio_a_sessao_espera() {
    let server = MockServer::start().await;
    mount_account(&server).await; // a busca do jogo não tem resposta: 404
    let db = db();
    let g = game(&db, "Hades");
    Hltb::enqueue(&db, 1, g.id, 600).unwrap();
    assert_eq!(process_queue(&db, &client(&server), &creds(), NOW).await, Outcome::Retry);
    assert_eq!(Hltb::len(&db).unwrap(), 1, "nada se perde");
    assert!(Hltb::due(&db, NOW + 59).unwrap().is_empty());
}

#[tokio::test]
async fn jogo_sem_correspondencia_descarta_as_sessoes() {
    let server = MockServer::start().await;
    mount_account(&server).await;
    let db = db();
    let g = game(&db, "Hades");
    Hltb::save_no_match(&db, g.id, NOW).unwrap();
    Hltb::enqueue(&db, 1, g.id, 600).unwrap();
    assert_eq!(process_queue(&db, &client(&server), &creds(), NOW).await, Outcome::Sent(0));
    assert_eq!(Hltb::len(&db).unwrap(), 0);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn dois_envios_ao_mesmo_tempo_mandam_uma_vez() {
    let server = MockServer::start().await;
    mount_account(&server).await;
    mount_site(&server, edit_form(), ResponseTemplate::new(200).set_body_json(json!({})), 1).await;
    let db = queued_db();
    let (c, k) = (client(&server), creds());
    let (a, b) = tokio::join!(process_queue(&db, &c, &k, NOW), process_queue(&db, &c, &k, NOW));
    let mut outs = [a, b];
    outs.sort_by_key(|o| format!("{o:?}"));
    assert_eq!(outs, [Outcome::Idle, Outcome::Sent(1)]);
}

#[test]
fn fim_de_sessao_so_entra_na_fila_ligado_e_com_conta() {
    let db = db();
    let g = game(&db, "Hades");
    let s = Sessions::open(&db, g.id, 100).unwrap();
    Sessions::afk_open(&db, s, 200).unwrap();
    Sessions::afk_close(&db, s, 250).unwrap();
    Sessions::close(&db, s, 400).unwrap();

    assert!(!glue::enqueue_last(&db, &creds(), g.id).unwrap(), "desligado");
    assert_eq!(Hltb::len(&db).unwrap(), 0);
    Settings::set(&db, "hltb.enabled", "1").unwrap();
    assert!(!glue::enqueue_last(&db, &MemoryCredentials::default(), g.id).unwrap(), "sem conta");
    assert!(glue::enqueue_last(&db, &creds(), g.id).unwrap());
    assert_eq!(Hltb::due(&db, NOW).unwrap()[0].sessions[0].seconds, 250, "sem o ausente");
}

#[test]
fn cookies_tenta_so_os_da_sessao_e_depois_todos() {
    let c = |k: &str, v: &str| (k.to_string(), v.to_string());
    let all = [c("ads", "1"), c("hltb_alive", "x"), c("hltb_online", "y")];
    assert_eq!(
        cookie_candidates(&all, |k| k.starts_with("hltb")),
        ["hltb_alive=x; hltb_online=y", "ads=1; hltb_alive=x; hltb_online=y"]
    );
    assert_eq!(cookie_candidates(&all[..1], |k| k.starts_with("hltb")), ["ads=1"]);
}

#[tokio::test]
async fn login_guarda_so_os_cookies_da_sessao_quando_bastam() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/api/user"))
        .and(header("Cookie", "hltb_alive=x"))
        .respond_with(ResponseTemplate::new(200).set_body_json(json!({"data": [{"user_id": 9, "user_name": "ana"}]})))
        .mount(&server)
        .await;
    Mock::given(method("GET")).and(path("/api/user")).respond_with(ResponseTemplate::new(401)).mount(&server).await;
    let db = db();
    let k = MemoryCredentials::default();
    let cookies = [("ads".to_string(), "1".to_string()), ("hltb_alive".to_string(), "x".to_string())];

    let name = glue::save_login(&db, &k, &client(&server), &cookies, NOW).await.unwrap();
    assert_eq!((name.as_str(), k.get(KEY_SESSION).as_deref()), ("ana", Some("hltb_alive=x")));

    let none = [("ads".to_string(), "1".to_string())];
    assert!(glue::save_login(&db, &MemoryCredentials::default(), &client(&server), &none, NOW).await.is_err());
}
