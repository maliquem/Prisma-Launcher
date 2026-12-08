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
            SocialConfig { relay: RelayChoice::Disabled, me_name: name.into(), show_game: true, ..Default::default() },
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

#[tokio::test(flavor = "multi_thread")]
async fn stale_requests_free_their_slots() {
    let w = World::new();
    let b = w.peer("Bia").await;
    let mut others = Vec::new();
    for i in 0..20 {
        let p = w.peer(&format!("p{i}")).await;
        p.social.learn_addr(b.social.node().addr());
        let _ = p.social.add_by_link(&b.social.my_link()).await;
        others.push(p);
    }
    let pending = |b: &Peer| b.social.friends().unwrap().into_iter().filter(|f| f.state == FriendState::RequestReceived).count();
    until("as 20 vagas enchem", || pending(&b) == 20).await;
    w.clock.advance(crate::service::REQUEST_TTL + 1);
    let late = w.peer("Tardio").await;
    late.social.learn_addr(b.social.node().addr());
    late.social.add_by_link(&b.social.my_link()).await.unwrap();
    until("o pedido novo entra", || b.social.store().friend(&late.id().to_string()).unwrap().is_some()).await;
    assert_eq!(pending(&b), 1, "os vencidos saem");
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
async fn blocked_networks_reach_friend() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    until("online", || presence_of(&b, &a).is_some_and(|p| p.online)).await;
    let a_id = a.id().parse().unwrap();
    a.social.set_nets_off(&["rele".into(), "ZeroTier".into()]).await;
    until("B sabe das redes de A", || b.social.node().deny_with(&a_id) == ["rele", "ZeroTier"]).await;
    a.social.set_nets_off(&[]).await;
    until("B libera", || b.social.node().deny_with(&a_id).is_empty()).await;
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

fn delivery_of(p: &Peer, conv: &str, msg: &str) -> Option<crate::store::Delivery> {
    let all = p.social.messages(conv, None, 100).unwrap();
    all.into_iter().find(|(m, _)| m.id == msg).and_then(|(_, d)| d.first().map(|(_, s)| *s))
}

fn has_msg(p: &Peer, conv: &str, msg: &str) -> bool {
    p.social.messages(conv, None, 100).unwrap().iter().any(|(m, _)| m.id == msg)
}

#[tokio::test(flavor = "multi_thread")]
async fn online_message_is_delivered() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    let conv = crate::store::direct_conv_id(&a.id(), &b.id());
    let m = a.social.send_text(&conv, "oi").await.unwrap();
    until("entregue", || delivery_of(&a, &conv, &m.id) == Some(crate::store::Delivery::Delivered)).await;
    assert!(has_msg(&b, &conv, &m.id));
    assert!(b.saw(|e| matches!(e, SocialEvent::Message { id, author, .. } if *id == m.id && *author == a.id())));
}

#[tokio::test(flavor = "multi_thread")]
async fn offline_message_waits_then_delivers() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    let conv = crate::store::direct_conv_id(&a.id(), &b.id());
    let (dir, creds) = b.stop().await;
    until("A vê B offline", || !a.social.node().is_connected(&dir_id(&a, &conv))).await;
    let m = a.social.send_text(&conv, "tá aí?").await.unwrap();
    assert_eq!(delivery_of(&a, &conv, &m.id), Some(crate::store::Delivery::Queued));
    let b = w.start("Bia", dir, creds).await;
    a.social.learn_addr(b.social.node().addr());
    b.social.learn_addr(a.social.node().addr());
    b.social.reconnect_all().await;
    until("entregue", || delivery_of(&a, &conv, &m.id) == Some(crate::store::Delivery::Delivered)).await;
    assert!(has_msg(&b, &conv, &m.id));
}

/// O outro membro da conversa em dupla, visto por `p`.
fn dir_id(p: &Peer, conv: &str) -> iroh::EndpointId {
    let c = p.social.store().conversation(conv).unwrap().unwrap();
    c.members.iter().find(|m| **m != p.id()).unwrap().parse().unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn queue_survives_restart() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    let conv = crate::store::direct_conv_id(&a.id(), &b.id());
    let (bdir, bcreds) = b.stop().await;
    until("A vê B offline", || !a.social.node().is_connected(&dir_id(&a, &conv))).await;
    let m = a.social.send_text(&conv, "guardada").await.unwrap();
    let (adir, acreds) = a.stop().await;
    let a = w.start("Ana", adir, acreds).await;
    assert_eq!(delivery_of(&a, &conv, &m.id), Some(crate::store::Delivery::Queued));
    let b = w.start("Bia", bdir, bcreds).await;
    a.social.learn_addr(b.social.node().addr());
    b.social.learn_addr(a.social.node().addr());
    b.social.reconnect_all().await;
    until("entregue", || delivery_of(&a, &conv, &m.id) == Some(crate::store::Delivery::Delivered)).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    let n = b.events.lock().unwrap().iter().filter(|e| matches!(e, SocialEvent::Message { .. })).count();
    assert_eq!(n, 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn duplicate_is_ignored() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    let conv = crate::store::direct_conv_id(&a.id(), &b.id());
    let m = a.social.send_text(&conv, "uma vez").await.unwrap();
    until("entregue", || delivery_of(&a, &conv, &m.id) == Some(crate::store::Delivery::Delivered)).await;
    let again = crate::proto::Frame::Msg { id: m.id.clone(), conv: conv.clone(), at: m.at, text: m.text.clone(), invite: None, file: None };
    a.social.node().send(&b.social.node().addr(), &again).await.unwrap();
    let acks = || {
        a.events
            .lock()
            .unwrap()
            .iter()
            .filter(|e| matches!(e, SocialEvent::Delivery { state: crate::store::Delivery::Delivered, .. }))
            .count()
    };
    // Pode chegar mais de um Ack: a fila reenvia o que está em Sent quando o amigo aparece.
    until("2 confirmações", || acks() >= 2).await;
    assert_eq!(b.social.messages(&conv, None, 100).unwrap().len(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn too_long_is_error() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    let conv = crate::store::direct_conv_id(&a.id(), &b.id());
    assert!(a.social.send_text(&conv, &"x".repeat(4001)).await.is_err());
    assert!(a.social.send_text(&conv, &"é".repeat(4000)).await.is_ok());
}

/// A amigo de B e de C; B e C não são amigos. A cria o grupo e os dois aceitam.
pub async fn group3() -> (World, Peer, Peer, Peer, String) {
    let w = World::new();
    let (a, b, c) = (w.peer("Ana").await, w.peer("Bia").await, w.peer("Caio").await);
    friends(&w, &a, &b).await;
    friends(&w, &a, &c).await;
    b.social.learn_addr(c.social.node().addr());
    c.social.learn_addr(b.social.node().addr());
    let g = a.social.create_group("Turma", &[b.id(), c.id()]).await.unwrap();
    for p in [&b, &c] {
        until("convite chega", || p.saw(|e| matches!(e, SocialEvent::GroupInvite { .. }))).await;
        p.social.answer_group(&g.id, true).await.unwrap();
    }
    let all = |p: &Peer| p.social.store().conversation(&g.id).unwrap().is_some_and(|c| c.members.len() == 3);
    until("todos com a lista inteira", || all(&a) && all(&b) && all(&c)).await;
    (w, a, b, c, g.id)
}

#[tokio::test(flavor = "multi_thread")]
async fn friend_of_friend_chats_in_group() {
    let (_w, _a, b, c, g) = group3().await;
    let m = b.social.send_text(&g, "oi, Caio").await.unwrap();
    until("C recebe", || has_msg(&c, &g, &m.id)).await;
    until("entregue", || delivery_of(&b, &g, &m.id).is_some()).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn non_friend_cannot_dm() {
    let (_w, _a, b, c, _g) = group3().await;
    let dm = crate::store::direct_conv_id(&b.id(), &c.id());
    let f = crate::proto::Frame::Msg { id: "x".into(), conv: dm.clone(), at: 1, text: "psiu".into(), invite: None, file: None };
    let _ = b.social.node().send(&c.social.node().addr(), &f).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert!(c.social.messages(&dm, None, 10).unwrap().is_empty());
    assert!(!c.saw(|e| matches!(e, SocialEvent::Message { id, .. } if id == "x")));
}

#[tokio::test(flavor = "multi_thread")]
async fn non_friend_gets_no_presence() {
    let (_w, _a, b, c, g) = group3().await;
    let m = b.social.send_text(&g, "conectando").await.unwrap();
    until("C recebe", || has_msg(&c, &g, &m.id)).await;
    b.social.set_activity(Some("Hades II".into())).await;
    let f = crate::proto::Frame::Presence { status: crate::proto::Status::Online, game: None, since: None, voice: None, note: None, name: None, nets_off: vec![], prisma_id: None };
    let _ = b.social.node().send(&c.social.node().addr(), &f).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert!(presence_of(&c, &b).is_none());
}

#[tokio::test(flavor = "multi_thread")]
async fn owner_removes_member() {
    let (_w, a, b, c, g) = group3().await;
    a.social.remove_from_group(&g, &b.id()).await.unwrap();
    until("C tira B", || c.social.store().conversation(&g).unwrap().is_some_and(|x| x.members.len() == 2)).await;
    until("B sai do grupo", || b.social.store().conversation(&g).unwrap().is_none()).await;
    let f = crate::proto::Frame::Msg { id: "y".into(), conv: g.clone(), at: 1, text: "ainda aqui".into(), invite: None, file: None };
    let _ = b.social.node().send(&c.social.node().addr(), &f).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert!(!has_msg(&c, &g, "y"));
}

#[tokio::test(flavor = "multi_thread")]
async fn only_owner_removes_or_invites() {
    let (_w, a, b, c, g) = group3().await;
    assert!(b.social.remove_from_group(&g, &c.id()).await.is_err());
    assert!(matches!(b.social.invite_to_group(&g, &a.id()).await, Err(crate::SocialError::NotOwner)));
    assert_eq!(a.social.store().conversation(&g).unwrap().unwrap().members.len(), 3);
}

#[tokio::test(flavor = "multi_thread")]
async fn member_cannot_add_others() {
    let (_w, _a, b, c, g) = group3().await;
    let mut more = members_of(&b, &g);
    more.push(fake_id(9));
    let f = crate::proto::Frame::GroupMembers { conv: g.clone(), members: more };
    c.social.node().send(&b.social.node().addr(), &f).await.unwrap();
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert!(!members_of(&b, &g).contains(&fake_id(9)), "só o dono põe alguém no grupo");
}

struct FakePrisma {
    fail: bool,
    armed: Mutex<Vec<String>>,
}

#[async_trait::async_trait]
impl crate::service::PrismaInvites for FakePrisma {
    async fn invite_now(&self, _mode: crate::proto::ShareAccess) -> Result<String, String> {
        if self.fail { Err("sem Prisma".into()) } else { Ok("prisma://parear/K7M2-QX9P".into()) }
    }
    async fn arm_for_game(&self, exe: &str, _mode: crate::proto::ShareAccess) -> Result<(), String> {
        if self.fail {
            return Err("sem Prisma".into());
        }
        self.armed.lock().unwrap().push(exe.into());
        Ok(())
    }
}

fn fake(fail: bool) -> Arc<FakePrisma> {
    Arc::new(FakePrisma { fail, armed: Mutex::new(Vec::new()) })
}

fn invite_in(p: &Peer, conv: &str) -> Option<(String, Option<String>)> {
    p.social.messages(conv, None, 10).unwrap().into_iter().find_map(|(m, _)| match m.kind {
        crate::store::MsgKind::Invite { link, game, .. } => Some((link, game)),
        _ => None,
    })
}

#[tokio::test(flavor = "multi_thread")]
async fn invite_without_game_sends_card() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    let conv = crate::store::direct_conv_id(&a.id(), &b.id());
    a.social.set_prisma(fake(false));
    a.social.invite_prisma(&conv, None, crate::proto::ShareAccess::Watch).await.unwrap();
    until("cartão chega", || invite_in(&b, &conv).is_some()).await;
    assert_eq!(invite_in(&b, &conv), Some(("prisma://parear/K7M2-QX9P".into(), None)));
}

#[tokio::test(flavor = "multi_thread")]
async fn invite_with_game_waits_for_link() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    let conv = crate::store::direct_conv_id(&a.id(), &b.id());
    let p = fake(false);
    a.social.set_prisma(p.clone());
    a.social.invite_prisma(&conv, Some(("Hades II".into(), "hades.exe".into())), crate::proto::ShareAccess::Watch).await.unwrap();
    assert_eq!(*p.armed.lock().unwrap(), vec!["hades.exe".to_string()]);
    assert_eq!(invite_in(&a, &conv), Some((String::new(), Some("Hades II".into()))));
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert!(invite_in(&b, &conv).is_none());
    a.social.invite_link_arrived("outro.exe", "https://prismashare.github.io/c/#OUTRO".into()).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(invite_in(&a, &conv), Some((String::new(), Some("Hades II".into()))), "link de outro jogo não entra");
    a.social.invite_link_arrived("hades.exe", "https://prismashare.github.io/c/#K7Q-2PX".into()).await;
    until("cartão chega", || invite_in(&b, &conv).is_some()).await;
    assert_eq!(invite_in(&b, &conv), Some(("https://prismashare.github.io/c/#K7Q-2PX".into(), Some("Hades II".into()))));
    assert!(a.saw(|e| matches!(e, SocialEvent::InviteReady { .. })));
}

#[tokio::test(flavor = "multi_thread")]
async fn stale_game_invite_never_leaves() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    let conv = crate::store::direct_conv_id(&a.id(), &b.id());
    a.social.set_prisma(fake(false));
    a.social.invite_prisma(&conv, Some(("Hades II".into(), "hades.exe".into())), crate::proto::ShareAccess::Watch).await.unwrap();
    w.clock.advance(crate::service::INVITE_WAIT + 1);
    a.social.invite_link_arrived("hades.exe", "https://prismashare.github.io/c/#VELHO".into()).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(invite_in(&a, &conv), Some((String::new(), Some("Hades II".into()))), "o cartão vencido fica sem link");
    assert!(invite_in(&b, &conv).is_none());
}

#[tokio::test(flavor = "multi_thread")]
async fn request_received_closes_on_barred_frame() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    a.social.learn_addr(b.social.node().addr());
    a.social.add_by_link(&b.social.my_link()).await.unwrap();
    until("o pedido chega", || b.state_of(&a) == Some(FriendState::RequestReceived)).await;
    let f = crate::proto::Frame::Typing { conv: "x".into() };
    a.social.node().send(&b.social.node().addr(), &f).await.unwrap();
    let bid = b.social.node().addr().id;
    until("B fecha a conexão", || !a.social.node().is_connected(&bid)).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn prisma_failure_emits_error() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    let conv = crate::store::direct_conv_id(&a.id(), &b.id());
    a.social.set_prisma(fake(true));
    assert!(a.social.invite_prisma(&conv, None, crate::proto::ShareAccess::Watch).await.is_err());
    assert!(a.saw(|e| matches!(e, SocialEvent::Error { code } if code == "prisma_invite")));
}

#[tokio::test(flavor = "multi_thread")]
async fn accept_while_requester_offline_heals() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    a.social.learn_addr(b.social.node().addr());
    a.social.add_by_link(&b.social.my_link()).await.unwrap();
    until("pedido chega", || b.state_of(&a) == Some(FriendState::RequestReceived)).await;
    let (adir, acreds) = a.stop().await;
    let _ = b.social.answer_request(&a_id(&b), true).await;
    let a = w.start("Ana", adir, acreds).await;
    assert_eq!(a.state_of(&b), Some(FriendState::RequestSent));
    a.social.learn_addr(b.social.node().addr());
    b.social.learn_addr(a.social.node().addr());
    a.social.reconnect_all().await;
    until("A vira amigo", || a.state_of(&b) == Some(FriendState::Friend)).await;
}

/// O único outro amigo que `p` conhece.
fn a_id(p: &Peer) -> String {
    p.social.store().friends().unwrap()[0].node_id.clone()
}

fn fake_id(n: u8) -> String {
    iroh::SecretKey::from_bytes(&[n; 32]).public().to_string()
}

fn members_of(p: &Peer, conv: &str) -> Vec<String> {
    p.social.store().conversation(conv).unwrap().map(|c| c.members).unwrap_or_default()
}

#[tokio::test(flavor = "multi_thread")]
async fn invitee_only_adds_itself() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    let g = a.social.create_group("Turma", &[b.id()]).await.unwrap();
    until("convite chega", || b.saw(|e| matches!(e, SocialEvent::GroupInvite { .. }))).await;
    let f = crate::proto::Frame::GroupMembers { conv: g.id.clone(), members: vec![a.id(), b.id(), fake_id(7)] };
    b.social.node().send(&a.social.node().addr(), &f).await.unwrap();
    until("B entra", || members_of(&a, &g.id).contains(&b.id())).await;
    assert!(!members_of(&a, &g.id).contains(&fake_id(7)));
}

#[tokio::test(flavor = "multi_thread")]
async fn group_never_passes_eight() {
    let (_w, a, _b, c, g) = group3().await;
    let mut big = members_of(&a, &g);
    big.extend((10..16).map(fake_id));
    assert_eq!(big.len(), 9);
    let f = crate::proto::Frame::GroupMembers { conv: g.clone(), members: big };
    c.social.node().send(&a.social.node().addr(), &f).await.unwrap();
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert_eq!(members_of(&a, &g).len(), 3);
}

#[tokio::test(flavor = "multi_thread")]
async fn received_invite_link_must_be_prisma() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    let conv = crate::store::direct_conv_id(&a.id(), &b.id());
    let body = |link: &str| Some(crate::proto::InviteBody { link: link.into(), game: None, mode: None });
    for (id, link) in [("x1", "https://phish.example/login"), ("x2", "prisma://parear/K7M2-QX9P")] {
        let f = crate::proto::Frame::Msg { id: id.into(), conv: conv.clone(), at: 1, text: String::new(), invite: body(link), file: None };
        a.social.node().send(&b.social.node().addr(), &f).await.unwrap();
    }
    until("as duas chegam", || has_msg(&b, &conv, "x1") && has_msg(&b, &conv, "x2")).await;
    let kind = |id: &str| {
        b.social.messages(&conv, None, 100).unwrap().into_iter().find(|(m, _)| m.id == id).unwrap().0.kind
    };
    assert!(matches!(kind("x1"), crate::store::MsgKind::Text));
    assert!(matches!(kind("x2"), crate::store::MsgKind::Invite { .. }));
}

#[tokio::test(flavor = "multi_thread")]
async fn slow_peer_does_not_hold_others() {
    let (tx, rx) = tokio::sync::mpsc::channel(8);
    let seen = Arc::new(Mutex::new(Vec::new()));
    let s = seen.clone();
    let slow = iroh::SecretKey::from_bytes(&[1; 32]).public();
    let quick = iroh::SecretKey::from_bytes(&[2; 32]).public();
    tokio::spawn(crate::service::per_peer(rx, move |peer, _f| {
        let s = s.clone();
        async move {
            if peer == slow {
                tokio::time::sleep(Duration::from_secs(3600)).await;
            }
            s.lock().unwrap().push(peer);
            true
        }
    }));
    let f = || crate::proto::Frame::Typing { conv: "c".into() };
    tx.send((slow, f())).await.unwrap();
    tx.send((quick, f())).await.unwrap();
    until("o rápido passa", || seen.lock().unwrap().contains(&quick)).await;
}

#[tokio::test(start_paused = true)]
async fn per_peer_drops_floods() {
    let (tx, rx) = tokio::sync::mpsc::channel(8);
    let seen = Arc::new(Mutex::new(0usize));
    let s = seen.clone();
    let peer = iroh::SecretKey::from_bytes(&[3; 32]).public();
    tokio::spawn(crate::service::per_peer(rx, move |_, _| {
        let s = s.clone();
        async move {
            *s.lock().unwrap() += 1;
            true
        }
    }));
    for _ in 0..1000 {
        tx.send((peer, crate::proto::Frame::Typing { conv: "c".into() })).await.unwrap();
    }
    tokio::time::sleep(Duration::from_millis(10)).await;
    let n = *seen.lock().unwrap();
    assert!((1..=crate::service::PEER_BURST as usize + 1).contains(&n), "{n}");
}

#[test]
fn invite_link_only_in_prisma_shapes() {
    use crate::service::is_invite_link;
    assert!(is_invite_link("prisma://parear/K7M2-QX9P"));
    assert!(is_invite_link("https://prismashare.github.io/c/#K7Q-2PX"));
    for bad in [
        "prisma://",
        "prisma://parear/",
        "prisma://abrir?exe=C:/x.exe",
        "prisma://parear/K7M2 --flag",
        "prisma://parear/K7M2/../../x",
        "https://prismashare.github.io/c/#K7Q-2PX&x=1",
        "https://phish.example/c/#K7Q",
    ] {
        assert!(!is_invite_link(bad), "{bad}");
    }
}

// ---------- Perfil (Plano 10C) ----------

use crate::proto::Status;

#[tokio::test(flavor = "multi_thread")]
async fn busy_and_note_reach_friend() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    a.social.set_status(Status::Busy, Some(format!("  jantando{}", "x".repeat(80)))).await;
    until("ocupada chega", || presence_of(&b, &a).is_some_and(|p| p.status == Status::Busy)).await;
    let note = presence_of(&b, &a).unwrap().note.unwrap();
    assert!(note.starts_with("jantando") && note.chars().count() == 60);
    assert!(b.saw(|e| matches!(e, SocialEvent::Presence { status: Status::Busy, .. })));
}

#[tokio::test(flavor = "multi_thread")]
async fn idle_turns_online_into_away() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    a.social.set_idle(true).await;
    until("ausente sozinha", || presence_of(&b, &a).is_some_and(|p| p.status == Status::Away)).await;
    a.social.set_idle(false).await;
    until("volta", || presence_of(&b, &a).is_some_and(|p| p.status == Status::Online)).await;
    // Ocupada não vira ausente por ficar parada.
    a.social.set_status(Status::Busy, None).await;
    a.social.set_idle(true).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(presence_of(&b, &a).unwrap().status, Status::Busy);
}

#[tokio::test(flavor = "multi_thread")]
async fn invisible_shows_offline_but_gets_messages() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    until("online", || presence_of(&a, &b).is_some_and(|p| p.online)).await;
    b.social.set_status(Status::Invisible, Some("segredo".into())).await;
    until("some", || presence_of(&a, &b).is_some_and(|p| !p.online)).await;
    let p = presence_of(&a, &b).unwrap();
    assert_eq!((p.status, p.note, p.game), (Status::Online, None, None));
    let conv = crate::store::direct_conv_id(&a.id(), &b.id());
    let m = a.social.send_text(&conv, "tá aí?").await.unwrap();
    until("entregue mesmo invisível", || delivery_of(&a, &conv, &m.id) == Some(crate::store::Delivery::Delivered)).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn name_change_reaches_friend() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    b.events.lock().unwrap().clear();
    a.social.set_name("Aninha").await;
    until("nome novo", || b.social.store().friend(&a.id()).unwrap().unwrap().name == "Aninha").await;
    assert!(b.saw(|e| matches!(e, SocialEvent::FriendsChanged)));
}

/// Um PNG de mentira: só a assinatura e uns bytes (quem recebe só confere a assinatura e o tamanho).
fn png(n: usize) -> Vec<u8> {
    let mut v = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
    v.resize(n, 7);
    v
}

fn b64(v: &[u8]) -> String {
    data_encoding::BASE64.encode(v)
}

fn avatar_of(p: &Peer, other: &Peer) -> Option<Vec<u8>> {
    p.social.store().friend(&other.id()).unwrap().unwrap().avatar
}

#[tokio::test(flavor = "multi_thread")]
async fn avatar_reaches_friend_and_bad_png_is_dropped() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    // Foto escolhida antes da amizade: vai quando o amigo aparece.
    a.social.set_avatar(Some(b64(&png(100)))).await.unwrap();
    friends(&w, &a, &b).await;
    until("foto chega", || avatar_of(&b, &a) == Some(png(100))).await;
    // Troca: vai de novo.
    a.social.set_avatar(Some(b64(&png(200)))).await.unwrap();
    until("foto nova", || avatar_of(&b, &a) == Some(png(200))).await;
    // Não é PNG, ou grande demais: recusada aqui e lá.
    assert!(a.social.set_avatar(Some(b64(b"GIF89a....."))).await.is_err());
    assert!(a.social.set_avatar(Some(b64(&png(97 * 1024)))).await.is_err());
    let f = crate::proto::Frame::Avatar { png_b64: b64(b"GIF89a.....") };
    let _ = a.social.node().send(&b.social.node().addr(), &f).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(avatar_of(&b, &a), Some(png(200)));
    // Tirou a foto.
    a.social.set_avatar(None).await.unwrap();
    until("foto some", || avatar_of(&b, &a).is_none()).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn invisible_sends_no_typing() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    a.social.set_status(Status::Invisible, None).await;
    let conv = crate::store::direct_conv_id(&a.id(), &b.id());
    a.social.typing(&conv).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert!(!b.saw(|e| matches!(e, SocialEvent::Typing { .. })));
}

#[tokio::test(flavor = "multi_thread")]
async fn avatar_goes_again_after_refriending() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    a.social.set_avatar(Some(b64(&png(100)))).await.unwrap();
    friends(&w, &a, &b).await;
    until("foto chega", || avatar_of(&b, &a) == Some(png(100))).await;
    b.social.remove_friend(&a.id()).await.unwrap();
    until("A perde B", || a.state_of(&b).is_none()).await;
    friends(&w, &a, &b).await;
    until("foto chega de novo", || avatar_of(&b, &a) == Some(png(100))).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn bad_avatar_is_invalid_avatar() {
    let w = World::new();
    let a = w.peer("Ana").await;
    let e = a.social.set_avatar(Some(b64(b"GIF89a....."))).await.unwrap_err();
    assert!(matches!(e, crate::SocialError::InvalidAvatar));
}

#[tokio::test(flavor = "multi_thread")]
async fn group_create_and_invite_reject_above_max_and_owner_cannot_remove_self() {
    let w = World::new();
    let a = w.peer("Ana").await;
    let mut others = Vec::new();
    for i in 0..crate::MAX_GROUP {
        let p = w.peer(&format!("P{i}")).await;
        friends(&w, &a, &p).await;
        others.push(p);
    }
    let ids8: Vec<String> = others.iter().map(|p| p.id()).collect();
    let err = a.social.create_group("Lotado", &ids8).await.unwrap_err();
    assert!(matches!(err, crate::SocialError::GroupFull));

    let g = a.social.create_group("Turma", &ids8[..crate::MAX_GROUP - 1]).await.unwrap();
    for p in &others[..crate::MAX_GROUP - 1] {
        until("convite chega", || {
            p.events.lock().unwrap().iter().any(|e| matches!(e, SocialEvent::GroupInvite { conv, .. } if conv == &g.id))
        })
        .await;
        p.social.answer_group(&g.id, true).await.unwrap();
    }
    until("grupo com 8", || {
        a.social.store().conversation(&g.id).ok().flatten().is_some_and(|c| c.members.len() == crate::MAX_GROUP)
    })
    .await;

    let full = a.social.invite_to_group(&g.id, &others[crate::MAX_GROUP - 1].id()).await.unwrap_err();
    assert!(matches!(full, crate::SocialError::GroupFull));

    let self_rm = a.social.remove_from_group(&g.id, &a.id()).await.unwrap_err();
    assert!(matches!(self_rm, crate::SocialError::NotOwner));
}

#[tokio::test(flavor = "multi_thread")]
async fn cancel_pending_invites_drops_old_game() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    let p = fake(false);
    a.social.set_prisma(p);
    let conv = crate::store::direct_conv_id(&a.id(), &b.id());
    a.social.invite_prisma(&conv, Some(("Hades II".into(), "42".into())), crate::proto::ShareAccess::Play).await.unwrap();
    a.social.cancel_pending_invites(Some("99"));
    a.social.invite_link_arrived("42", "prisma://parear/K7M2-QX9P".into()).await;
    assert!(!a.saw(|e| matches!(e, SocialEvent::InviteReady { .. })));
}

#[tokio::test(flavor = "multi_thread")]
async fn peer_addrs_persist_and_connect_without_code_directory() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    // Adiciona via link com IP direto embutido (zero uso de PkarrDirectory/n0).
    let link = b.social.my_link();
    assert!(link.to_string().contains("ip=") || b.social.local_addrs().is_empty());
    let sock = *b.social.node().addr().ip_addrs().next().unwrap();
    let manual = crate::link::FriendLink {
        node_id: b.id().parse().unwrap(),
        relay: None,
        name: "Bia".into(),
        addrs: vec![sock],
    };
    a.social.add_by_link(&manual).await.unwrap();
    until("pedido por IP direto chega sem directory", || b.state_of(&a) == Some(FriendState::RequestReceived)).await;
    assert_eq!(a.social.peer_addrs(&b.id()).unwrap(), vec![sock]);
}

#[tokio::test(flavor = "multi_thread")]
async fn presence_exposes_via_route_label_for_online_friend() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    until("presença com rede Via", || presence_of(&b, &a).is_some_and(|p| p.online && p.via.is_some())).await;
    let via = presence_of(&b, &a).unwrap().via.unwrap();
    assert!(matches!(via.as_str(), "lan" | "direct" | "ZeroTier" | "Tailscale" | "WireGuard"), "{via}");
}

#[tokio::test(flavor = "multi_thread")]
async fn group_pending_invites_count_toward_limit_and_allow_resend() {
    let w = World::new();
    let a = w.peer("Ana").await;
    let mut others = Vec::new();
    for i in 0..crate::MAX_GROUP {
        let p = w.peer(&format!("P{i}")).await;
        friends(&w, &a, &p).await;
        others.push(p);
    }
    let first = &others[0];
    let g = a.social.create_group("Turma", &[first.id()]).await.unwrap();
    // Aceita só o primeiro membro (total 2); convida mais 6 pendentes até bater 8.
    until("convite 0 chega", || {
        first.events.lock().unwrap().iter().any(|e| matches!(e, SocialEvent::GroupInvite { conv, .. } if conv == &g.id))
    })
    .await;
    first.social.answer_group(&g.id, true).await.unwrap();
    for p in &others[1..crate::MAX_GROUP - 1] {
        a.social.invite_to_group(&g.id, &p.id()).await.unwrap();
    }
    // Reenviar ao mesmo pendente ainda é idempotente.
    a.social.invite_to_group(&g.id, &others[1].id()).await.unwrap();
    // Um nono membro contando os pendentes é bloqueado.
    let overflow = a.social.invite_to_group(&g.id, &others[crate::MAX_GROUP - 1].id()).await.unwrap_err();
    assert!(matches!(overflow, crate::SocialError::GroupFull));
}

#[tokio::test(flavor = "multi_thread")]
async fn set_peer_addrs_replaces_and_clears_old_ips() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    let bid: iroh::EndpointId = b.id().parse().unwrap();
    let old: std::net::SocketAddr = "198.51.100.10:41001".parse().unwrap();
    let next: std::net::SocketAddr = "198.51.100.20:41002".parse().unwrap();
    a.social.set_peer_addrs(&b.id(), vec![old]).await.unwrap();
    assert_eq!(a.social.peer_addrs(&b.id()).unwrap(), vec![old]);
    a.social.set_peer_addrs(&b.id(), vec![next]).await.unwrap();
    assert_eq!(a.social.peer_addrs(&b.id()).unwrap(), vec![next]);
    assert_eq!(a.social.addr_of(bid).ip_addrs().copied().collect::<Vec<_>>(), vec![next]);
    assert_eq!(a.social.node().resolved_ips(&bid), vec![next]);
    a.social.set_peer_addrs(&b.id(), vec![]).await.unwrap();
    assert!(a.social.peer_addrs(&b.id()).unwrap().is_empty());
    assert!(a.social.addr_of(bid).ip_addrs().next().is_none());
    assert!(a.social.node().resolved_ips(&bid).is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn cancel_pending_invites_deletes_orphan_message() {
    let w = World::new();
    let (a, b) = (w.peer("Ana").await, w.peer("Bia").await);
    friends(&w, &a, &b).await;
    a.social.set_prisma(fake(false));
    let conv = crate::store::direct_conv_id(&a.id(), &b.id());
    a.social.invite_prisma(&conv, Some(("Hades II".into(), "42".into())), crate::proto::ShareAccess::Play).await.unwrap();
    assert_eq!(a.social.messages(&conv, None, 20).unwrap().len(), 1);
    a.social.cancel_pending_invites(Some("99"));
    assert!(a.social.messages(&conv, None, 20).unwrap().is_empty());
    assert!(a.saw(|e| matches!(e, SocialEvent::InviteCanceled { .. })));
    assert!(!a.saw(|e| matches!(e, SocialEvent::InviteReady { .. })));
}
