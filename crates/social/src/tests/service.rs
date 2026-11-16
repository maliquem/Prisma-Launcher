use std::sync::{Arc, Mutex};
use std::time::Duration;

use launcher_core::clock::FakeClock;
use launcher_core::library::Db;
use launcher_core::sys::credentials::MemoryCredentials;

use crate::code::MemoryDirectory;
use crate::identity::Identity;
use crate::node::RelayChoice;
use crate::service::{Social, SocialConfig, SocialEvent};
use crate::store::{FriendState, Store};

/// Um launcher de teste: banco num diretório temporário, cofre em memória e eventos guardados.
pub struct Peer {
    pub social: Arc<Social>,
    pub events: Arc<Mutex<Vec<SocialEvent>>>,
    pub creds: Arc<MemoryCredentials>,
    pub dir: tempfile::TempDir,
}

pub struct World {
    pub clock: Arc<FakeClock>,
    pub codes: Arc<MemoryDirectory>,
}

impl World {
    pub fn new() -> World {
        let clock = Arc::new(FakeClock::new(1_000_000));
        World { codes: Arc::new(MemoryDirectory::new(clock.clone())), clock }
    }

    pub async fn peer(&self, name: &str) -> Peer {
        let dir = tempfile::tempdir().unwrap();
        self.start(name, dir, Arc::new(MemoryCredentials::default())).await
    }

    /// Sobe (ou reabre) um launcher com o banco e o cofre dados.
    pub async fn start(&self, name: &str, dir: tempfile::TempDir, creds: Arc<MemoryCredentials>) -> Peer {
        let db = Arc::new(Db::open(&dir.path().join("l.db")).unwrap());
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let social = Social::start(
            SocialConfig { relay: RelayChoice::Disabled, me_name: name.into(), show_game: true },
            Identity::load_or_create(&*creds).unwrap(),
            Store::new(db),
            self.codes.clone(),
            self.clock.clone(),
            Arc::new(move |e| ev.lock().unwrap().push(e)),
        )
        .await
        .unwrap();
        Peer { social, events, creds, dir }
    }
}

impl Peer {
    pub fn id(&self) -> String {
        self.social.node_id()
    }

    pub fn state_of(&self, other: &Peer) -> Option<FriendState> {
        self.social.store().friend(&other.id()).unwrap().map(|f| f.state)
    }

    pub fn saw(&self, pred: impl Fn(&SocialEvent) -> bool) -> bool {
        self.events.lock().unwrap().iter().any(pred)
    }

    /// Fecha o launcher e devolve o banco e o cofre, para reabrir depois.
    pub async fn stop(self) -> (tempfile::TempDir, Arc<MemoryCredentials>) {
        self.social.shutdown().await;
        (self.dir, self.creds)
    }
}

/// Espera a condição valer, por até 5 s.
pub async fn until(what: &str, f: impl Fn() -> bool) {
    let t = tokio::time::Instant::now();
    while !f() {
        assert!(t.elapsed() < Duration::from_secs(5), "esperando: {what}");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

/// A e B já amigos (pelo código de B).
pub async fn friends(w: &World, a: &Peer, b: &Peer) {
    a.social.learn_addr(b.social.node().addr());
    b.social.learn_addr(a.social.node().addr());
    let (code, _) = b.social.my_code().await.unwrap();
    a.social.add_by_code(&code.to_string()).await.unwrap();
    until("pedido chega", || b.state_of(a) == Some(FriendState::RequestReceived)).await;
    b.social.answer_request(&a.id(), true).await.unwrap();
    until("A vira amigo", || a.state_of(b) == Some(FriendState::Friend)).await;
    let _ = w;
}

#[tokio::test(flavor = "multi_thread")]
async fn add_by_code_then_accept() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    let (code, until_at) = b.social.my_code().await.unwrap();
    assert_eq!(until_at, 1_000_000 + 30 * 60);
    a.social.add_by_code(&code.to_string().to_lowercase()).await.unwrap();
    assert_eq!(a.state_of(&b), Some(FriendState::RequestSent));
    until("pedido chega", || b.saw(|e| matches!(e, SocialEvent::FriendRequest { name, .. } if name == "Ana"))).await;
    b.social.answer_request(&a.id(), true).await.unwrap();
    assert_eq!(b.state_of(&a), Some(FriendState::Friend));
    until("A vira amigo", || a.state_of(&b) == Some(FriendState::Friend)).await;
    assert_eq!(a.social.store().friend(&b.id()).unwrap().unwrap().name, "Bia");
}

#[tokio::test(flavor = "multi_thread")]
async fn refused_request_leaves_no_friend() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    a.social.learn_addr(b.social.node().addr());
    a.social.add_by_link(&b.social.my_link()).await.unwrap();
    until("pedido chega", || b.state_of(&a).is_some()).await;
    b.social.answer_request(&a.id(), false).await.unwrap();
    assert_eq!(b.state_of(&a), None);
    assert_eq!(a.state_of(&b), Some(FriendState::RequestSent));
}

#[tokio::test(flavor = "multi_thread")]
async fn blocked_peer_cannot_request_again() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    a.social.learn_addr(b.social.node().addr());
    a.social.add_by_link(&b.social.my_link()).await.unwrap();
    until("pedido chega", || b.state_of(&a).is_some()).await;
    b.social.block(&a.id()).await.unwrap();
    b.events.lock().unwrap().clear();
    a.social.store().remove_friend(&b.id()).unwrap();
    let _ = a.social.add_by_link(&b.social.my_link()).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(b.state_of(&a), Some(FriendState::Blocked));
    assert!(!b.saw(|e| matches!(e, SocialEvent::FriendRequest { .. })));
}

#[tokio::test(flavor = "multi_thread")]
async fn request_flood_is_capped() {
    let w = World::new();
    let b = w.peer("Bia").await;
    let mut others = Vec::new();
    for i in 0..21 {
        let p = w.peer(&format!("p{i}")).await;
        p.social.learn_addr(b.social.node().addr());
        let _ = p.social.add_by_link(&b.social.my_link()).await;
        others.push(p);
    }
    tokio::time::sleep(Duration::from_millis(500)).await;
    let pending =
        b.social.friends().unwrap().iter().filter(|f| f.state == FriendState::RequestReceived).count();
    assert_eq!(pending, 20);
}

fn presence_of(p: &Peer, other: &Peer) -> Option<crate::service::PresenceView> {
    p.social.presence().into_iter().find(|(id, _)| *id == other.id()).map(|(_, v)| v)
}

#[tokio::test(flavor = "multi_thread")]
async fn presence_reaches_friend() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    until("online", || presence_of(&b, &a).is_some_and(|p| p.online)).await;
    a.social.set_activity(Some("Hades II".into())).await;
    until("jogo chega", || presence_of(&b, &a).and_then(|p| p.game).as_deref() == Some("Hades II")).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn show_game_off_hides_game() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    a.social.set_activity(Some("Hades II".into())).await;
    until("jogo chega", || presence_of(&b, &a).is_some_and(|p| p.game.is_some())).await;
    a.social.set_show_game(false).await;
    until("jogo some", || presence_of(&b, &a).is_some_and(|p| p.online && p.game.is_none())).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn typing_is_throttled() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    let conv = crate::store::direct_conv_id(&a.id(), &b.id());
    for _ in 0..10 {
        a.social.typing(&conv).await;
    }
    until("escrevendo chega", || b.saw(|e| matches!(e, SocialEvent::Typing { .. }))).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    let n = b.events.lock().unwrap().iter().filter(|e| matches!(e, SocialEvent::Typing { .. })).count();
    assert_eq!(n, 1);
    w.clock.advance(3);
    a.social.typing(&conv).await;
    until("de novo depois de 3 s", || {
        b.events.lock().unwrap().iter().filter(|e| matches!(e, SocialEvent::Typing { .. })).count() == 2
    })
    .await;
}

#[tokio::test(flavor = "multi_thread")]
async fn disconnect_marks_offline() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    until("online", || presence_of(&a, &b).is_some_and(|p| p.online)).await;
    let b_id = b.id();
    b.stop().await;
    until("offline", || a.social.presence().iter().any(|(id, p)| *id == b_id && !p.online)).await;
    assert!(a.social.store().friend(&b_id).unwrap().unwrap().last_seen.is_some());
}
