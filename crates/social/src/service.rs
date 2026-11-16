//! O serviço social: junta o nó, o banco e o diretório de códigos, e conta à interface o que
//! mudou por `SocialEvent`.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use iroh::{EndpointAddr, EndpointId, RelayUrl};
use launcher_core::clock::Clock;
use serde::Serialize;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;

use crate::SocialError;
use crate::code::{CODE_TTL, CodeDirectory, FriendCode};
use crate::identity::Identity;
use crate::link::FriendLink;
use crate::node::{Gate, Node, NodeConfig, RelayChoice};
use crate::proto::{Frame, Status};
use crate::store::{ConvKind, Conversation, Delivery, Friend, FriendState, Store, direct_conv_id};

/// Quantos pedidos de amizade esperando resposta cabem de uma vez.
pub const MAX_PENDING_REQUESTS: usize = 20;
/// O sinal de "escrevendo" sai no máximo a cada tanto (segundos).
const TYPING_EVERY: i64 = 3;
/// De quanto em quanto o serviço tenta achar os amigos offline e confere quem caiu.
const RECONNECT_EVERY: Duration = Duration::from_secs(60);
const WATCH_EVERY: Duration = Duration::from_millis(500);

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PresenceView {
    pub online: bool,
    pub game: Option<String>,
    pub since: Option<i64>,
    pub voice: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum SocialEvent {
    FriendsChanged,
    FriendRequest { node_id: String, name: String },
    Presence { node_id: String, online: bool, game: Option<String>, since: Option<i64>, voice: Option<String> },
    Typing { conv: String, node_id: String },
    Message { conv: String, id: String },
    Delivery { id: String, peer: String, state: Delivery },
    ConversationsChanged,
    InviteReady { conv: String, msg_id: String },
    Error { code: String },
}

pub type Emit = Arc<dyn Fn(SocialEvent) + Send + Sync>;

pub struct SocialConfig {
    pub relay: RelayChoice,
    pub me_name: String,
    pub show_game: bool,
}

struct State {
    name: String,
    show_game: bool,
    /// Endereços conhecidos além do id (o do código, o do link e, nos testes, o IP local).
    addrs: HashMap<EndpointId, EndpointAddr>,
    /// O jogo aberto agora e desde quando.
    activity: Option<(String, i64)>,
    /// A conversa de voz em que estou (Plano 10B).
    voice: Option<String>,
    presence: HashMap<EndpointId, PresenceView>,
    last_typing: HashMap<String, i64>,
}

pub struct Social {
    node: Node,
    store: Store,
    dir: Arc<dyn CodeDirectory>,
    clock: Arc<dyn Clock>,
    emit: Emit,
    relay: RelayChoice,
    state: Mutex<State>,
    tasks: Mutex<Vec<JoinHandle<()>>>,
}

/// O filtro de quem entra: pedido de amizade de qualquer um (com limite), o resto só de amigos.
struct SocialGate {
    store: Store,
}

impl Gate for SocialGate {
    fn allow(&self, peer: &EndpointId, frame: &Frame) -> bool {
        let state = self.store.friend(&peer.to_string()).ok().flatten().map(|f| f.state);
        match (state, frame) {
            (Some(FriendState::Blocked), _) => false,
            (Some(_), Frame::FriendRequest { .. }) => true,
            (None, Frame::FriendRequest { .. }) => pending_requests(&self.store) < MAX_PENDING_REQUESTS,
            (Some(FriendState::RequestSent | FriendState::Friend), Frame::FriendAccept { .. }) => true,
            (Some(FriendState::Friend), _) => true,
            _ => false,
        }
    }
}

fn pending_requests(store: &Store) -> usize {
    store.friends().map(|v| v.iter().filter(|f| f.state == FriendState::RequestReceived).count()).unwrap_or(0)
}

impl Social {
    pub async fn start(
        cfg: SocialConfig,
        identity: Identity,
        store: Store,
        dir: Arc<dyn CodeDirectory>,
        clock: Arc<dyn Clock>,
        emit: Emit,
    ) -> Result<Arc<Social>, SocialError> {
        let (tx, mut rx) = mpsc::channel(256);
        let gate = Arc::new(SocialGate { store: store.clone() });
        let node = Node::start(NodeConfig { secret: identity.secret, relay: cfg.relay.clone() }, gate, tx).await?;
        let social = Arc::new(Social {
            node,
            store,
            dir,
            clock,
            emit,
            relay: cfg.relay,
            state: Mutex::new(State {
                name: cfg.me_name,
                show_game: cfg.show_game,
                addrs: HashMap::new(),
                activity: None,
                voice: None,
                presence: HashMap::new(),
                last_typing: HashMap::new(),
            }),
            tasks: Mutex::default(),
        });
        let weak = Arc::downgrade(&social);
        let inbox = tokio::spawn(async move {
            while let Some((peer, frame)) = rx.recv().await {
                let Some(s) = weak.upgrade() else { break };
                s.handle(peer, frame).await;
            }
        });
        let weak = Arc::downgrade(&social);
        let reconnect = tokio::spawn(async move {
            loop {
                let Some(s) = weak.upgrade() else { break };
                s.reconnect_all().await;
                drop(s);
                tokio::time::sleep(RECONNECT_EVERY).await;
            }
        });
        let weak = Arc::downgrade(&social);
        let watch = tokio::spawn(async move {
            loop {
                tokio::time::sleep(WATCH_EVERY).await;
                let Some(s) = weak.upgrade() else { break };
                s.watch_disconnects();
            }
        });
        social.tasks.lock().unwrap().extend([inbox, reconnect, watch]);
        Ok(social)
    }

    pub fn node_id(&self) -> String {
        self.node.id().to_string()
    }

    pub fn node(&self) -> &Node {
        &self.node
    }

    pub fn store(&self) -> &Store {
        &self.store
    }

    fn name(&self) -> String {
        self.state.lock().unwrap().name.clone()
    }

    pub fn set_name(&self, name: &str) {
        self.state.lock().unwrap().name = name.to_string();
    }

    fn relay_hint(&self) -> Option<String> {
        self.node.addr().relay_urls().next().map(|r| r.to_string())
    }

    /// Guarda um endereço que funciona para o amigo (usado ao conectar de novo).
    pub fn learn_addr(&self, addr: EndpointAddr) {
        // Só o id não acrescenta nada ao que já se sabe.
        if addr.is_empty() {
            return;
        }
        self.state.lock().unwrap().addrs.insert(addr.id, addr);
    }

    fn addr_of(&self, id: EndpointId) -> EndpointAddr {
        if let Some(a) = self.state.lock().unwrap().addrs.get(&id) {
            return a.clone();
        }
        let relay = self.store.friend(&id.to_string()).ok().flatten().and_then(|f| f.relay);
        let mut addr = EndpointAddr::new(id);
        if let Some(r) = relay.and_then(|r| r.parse::<RelayUrl>().ok()) {
            addr = addr.with_relay_url(r);
        }
        addr
    }

    pub(crate) async fn send_to(&self, id: EndpointId, f: &Frame) -> Result<(), SocialError> {
        self.node.send(&self.addr_of(id), f).await
    }

    fn fire(&self, e: SocialEvent) {
        (self.emit)(e);
    }

    // ---------- Pareamento ----------

    /// Gera um convite curto e publica o endereço deste launcher. Devolve o código e quando vence.
    pub async fn my_code(&self) -> Result<(FriendCode, i64), SocialError> {
        if self.relay != RelayChoice::Disabled {
            self.node.online(Duration::from_secs(5)).await;
        }
        let code = FriendCode::random();
        self.dir.publish(&code, &self.node.addr(), CODE_TTL).await.map_err(|e| SocialError::Net(e.to_string()))?;
        Ok((code, self.clock.now() + CODE_TTL.as_secs() as i64))
    }

    pub fn my_link(&self) -> FriendLink {
        FriendLink {
            node_id: self.node.id(),
            relay: self.relay_hint().and_then(|r| r.parse().ok()),
            name: self.name(),
        }
    }

    pub async fn add_by_code(&self, code: &str) -> Result<(), SocialError> {
        let code = FriendCode::parse(code).map_err(|_| SocialError::BadCode)?;
        let addr = self.dir.resolve(&code).await.map_err(|e| match e {
            crate::code::CodeError::Expired => SocialError::Expired,
            crate::code::CodeError::NotFound | crate::code::CodeError::Invalid => SocialError::BadCode,
            crate::code::CodeError::Net(e) => SocialError::Net(e),
        })?;
        self.request(addr, code.to_string()).await
    }

    pub async fn add_by_link(&self, link: &FriendLink) -> Result<(), SocialError> {
        let mut addr = EndpointAddr::new(link.node_id);
        if let Some(r) = &link.relay {
            addr = addr.with_relay_url(RelayUrl::from(r.clone()));
        }
        self.request(addr, link.name.clone()).await
    }

    async fn request(&self, addr: EndpointAddr, name: String) -> Result<(), SocialError> {
        if addr.id == self.node.id() {
            return Err(SocialError::BadCode);
        }
        let id = addr.id.to_string();
        let relay = addr.relay_urls().next().map(|r| r.to_string());
        self.learn_addr(addr.clone());
        let existing = self.store.friend(&id)?;
        let state = match existing.as_ref().map(|f| f.state) {
            Some(FriendState::Friend) => return Ok(()),
            // Os dois pediram: o pedido que mandamos agora vale como aceite.
            Some(FriendState::RequestReceived) => return self.answer_request(&id, true).await,
            _ => FriendState::RequestSent,
        };
        self.store.upsert_friend(&Friend {
            node_id: id,
            name: existing.as_ref().map(|f| f.name.clone()).filter(|n| !n.is_empty()).unwrap_or(name),
            avatar: existing.and_then(|f| f.avatar),
            relay,
            state,
            last_seen: None,
        })?;
        self.fire(SocialEvent::FriendsChanged);
        self.send_to(addr.id, &Frame::FriendRequest { name: self.name(), relay: self.relay_hint() }).await
    }

    pub async fn answer_request(&self, node: &str, accept: bool) -> Result<(), SocialError> {
        let Some(mut f) = self.store.friend(node)? else { return Ok(()) };
        if f.state != FriendState::RequestReceived {
            return Ok(());
        }
        if !accept {
            self.store.remove_friend(node)?;
            self.fire(SocialEvent::FriendsChanged);
            return Ok(());
        }
        f.state = FriendState::Friend;
        self.store.upsert_friend(&f)?;
        let id = parse_id(node)?;
        self.ensure_direct(id)?;
        self.fire(SocialEvent::FriendsChanged);
        self.send_to(id, &Frame::FriendAccept { name: self.name() }).await?;
        self.on_friend_online(id).await;
        Ok(())
    }

    pub async fn remove_friend(&self, node: &str) -> Result<(), SocialError> {
        let id = parse_id(node)?;
        if self.store.friend(node)?.is_some_and(|f| f.state == FriendState::Friend) {
            let _ = tokio::time::timeout(Duration::from_secs(3), self.send_to(id, &Frame::FriendRemove)).await;
        }
        self.store.remove_friend(node)?;
        self.node.disconnect(&id);
        self.fire(SocialEvent::FriendsChanged);
        Ok(())
    }

    /// Bloqueia: nada dele entra, nem pedido novo.
    pub async fn block(&self, node: &str) -> Result<(), SocialError> {
        let id = parse_id(node)?;
        let name = self.store.friend(node)?.map(|f| f.name).unwrap_or_default();
        self.store.remove_friend(node)?;
        self.store.upsert_friend(&Friend {
            node_id: node.to_string(),
            name,
            avatar: None,
            relay: None,
            state: FriendState::Blocked,
            last_seen: None,
        })?;
        self.node.disconnect(&id);
        self.fire(SocialEvent::FriendsChanged);
        Ok(())
    }

    pub fn friends(&self) -> Result<Vec<Friend>, SocialError> {
        Ok(self.store.friends()?)
    }

    pub async fn shutdown(&self) {
        for t in self.tasks.lock().unwrap().drain(..) {
            t.abort();
        }
        self.node.shutdown().await;
    }

    // ---------- Quadros que chegam ----------

    async fn handle(self: &Arc<Self>, peer: EndpointId, frame: Frame) {
        if let Err(e) = self.handle_inner(peer, frame).await {
            tracing::warn!("quadro de {} falhou: {e}", peer.fmt_short());
        }
    }

    async fn handle_inner(self: &Arc<Self>, peer: EndpointId, frame: Frame) -> Result<(), SocialError> {
        let id = peer.to_string();
        match frame {
            Frame::FriendRequest { name, relay } => {
                match self.store.friend(&id)?.map(|f| f.state) {
                    Some(FriendState::Friend) => {
                        // Ele perdeu a gente (reinstalou?): confirma de novo.
                        self.send_to(peer, &Frame::FriendAccept { name: self.name() }).await?;
                    }
                    Some(FriendState::RequestSent) => {
                        self.become_friend(peer, name).await?;
                        self.send_to(peer, &Frame::FriendAccept { name: self.name() }).await?;
                    }
                    Some(FriendState::Blocked) => {}
                    Some(FriendState::RequestReceived) | None => {
                        if self.store.friend(&id)?.is_none() && pending_requests(&self.store) >= MAX_PENDING_REQUESTS {
                            return Ok(());
                        }
                        let name = clean_name(&name);
                        self.store.upsert_friend(&Friend {
                            node_id: id.clone(),
                            name: name.clone(),
                            avatar: None,
                            relay,
                            state: FriendState::RequestReceived,
                            last_seen: None,
                        })?;
                        self.fire(SocialEvent::FriendRequest { node_id: id, name });
                        self.fire(SocialEvent::FriendsChanged);
                    }
                }
            }
            Frame::FriendAccept { name } => {
                if self.store.friend(&id)?.is_some_and(|f| f.state == FriendState::RequestSent) {
                    self.become_friend(peer, name).await?;
                }
            }
            Frame::Presence { status, game, since, voice } => {
                if !self.store.friend(&id)?.is_some_and(|f| f.state == FriendState::Friend) {
                    return Ok(());
                }
                let view = PresenceView { online: true, game, since, voice };
                let _ = status;
                let was_online = {
                    let mut st = self.state.lock().unwrap();
                    st.presence.insert(peer, view.clone()).is_some_and(|p| p.online)
                };
                self.fire_presence(peer, &view);
                if !was_online {
                    self.on_friend_online(peer).await;
                }
            }
            Frame::Typing { conv } => {
                if self.is_member(&conv, &peer) {
                    self.fire(SocialEvent::Typing { conv, node_id: id });
                }
            }
            Frame::FriendRemove => {
                self.store.remove_friend(&id)?;
                self.node.disconnect(&peer);
                self.fire(SocialEvent::FriendsChanged);
            }
            _ => {}
        }
        Ok(())
    }

    async fn become_friend(&self, peer: EndpointId, name: String) -> Result<(), SocialError> {
        let Some(mut f) = self.store.friend(&peer.to_string())? else { return Ok(()) };
        f.state = FriendState::Friend;
        let name = clean_name(&name);
        if !name.is_empty() {
            f.name = name;
        }
        self.store.upsert_friend(&f)?;
        self.ensure_direct(peer)?;
        self.fire(SocialEvent::FriendsChanged);
        self.on_friend_online(peer).await;
        Ok(())
    }

    /// A conversa em dupla com o amigo, criada quando a amizade fecha.
    fn ensure_direct(&self, peer: EndpointId) -> Result<(), SocialError> {
        let (me, other) = (self.node_id(), peer.to_string());
        let id = direct_conv_id(&me, &other);
        if self.store.conversation(&id)?.is_none() {
            self.store.upsert_conversation(&Conversation {
                id,
                kind: ConvKind::Direct,
                name: String::new(),
                owner: None,
                members: vec![me, other],
            })?;
            self.fire(SocialEvent::ConversationsChanged);
        }
        Ok(())
    }

    // ---------- Presença ----------

    fn my_presence(&self) -> Frame {
        let st = self.state.lock().unwrap();
        let (game, since) = match (&st.activity, st.show_game) {
            (Some((g, t)), true) => (Some(g.clone()), Some(*t)),
            _ => (None, None),
        };
        Frame::Presence { status: Status::Online, game, since, voice: st.voice.clone() }
    }

    fn friend_ids(&self) -> Vec<EndpointId> {
        self.store
            .friends()
            .unwrap_or_default()
            .into_iter()
            .filter(|f| f.state == FriendState::Friend)
            .filter_map(|f| f.node_id.parse().ok())
            .collect()
    }

    /// Manda a minha presença a todos os amigos conectados agora.
    async fn broadcast_presence(&self) {
        let f = self.my_presence();
        for id in self.friend_ids() {
            if self.node.is_connected(&id) {
                let _ = self.send_to(id, &f).await;
            }
        }
    }

    /// O Tauri chama ao abrir e ao fechar um jogo.
    pub async fn set_activity(&self, game: Option<String>) {
        let now = self.clock.now();
        self.state.lock().unwrap().activity = game.map(|g| (g, now));
        self.broadcast_presence().await;
    }

    pub async fn set_show_game(&self, show: bool) {
        self.state.lock().unwrap().show_game = show;
        self.broadcast_presence().await;
    }

    pub async fn set_voice(&self, conv: Option<String>) {
        self.state.lock().unwrap().voice = conv;
        self.broadcast_presence().await;
    }

    pub fn presence(&self) -> Vec<(String, PresenceView)> {
        self.state.lock().unwrap().presence.iter().map(|(k, v)| (k.to_string(), v.clone())).collect()
    }

    pub fn is_online(&self, peer: &EndpointId) -> bool {
        self.state.lock().unwrap().presence.get(peer).is_some_and(|p| p.online)
    }

    /// Tenta achar os amigos offline mandando a presença; quem responder entra online.
    pub async fn reconnect_all(&self) {
        let f = self.my_presence();
        let jobs: Vec<_> = self
            .friend_ids()
            .into_iter()
            .filter(|id| !self.node.is_connected(id))
            .map(|id| {
                let (node, addr, f) = (self.node.clone(), self.addr_of(id), f.clone());
                tokio::spawn(async move {
                    let _ = node.send(&addr, &f).await;
                })
            })
            .collect();
        for j in jobs {
            let _ = j.await;
        }
    }

    /// Quem estava online e perdeu a conexão vira offline, com a hora em que foi visto.
    fn watch_disconnects(&self) {
        let gone: Vec<EndpointId> = {
            let st = self.state.lock().unwrap();
            st.presence.iter().filter(|(id, p)| p.online && !self.node.is_connected(id)).map(|(id, _)| *id).collect()
        };
        for id in gone {
            self.set_offline(id);
        }
    }

    fn set_offline(&self, id: EndpointId) {
        let view = PresenceView::default();
        self.state.lock().unwrap().presence.insert(id, view.clone());
        if let Ok(Some(mut f)) = self.store.friend(&id.to_string()) {
            f.last_seen = Some(self.clock.now());
            let _ = self.store.upsert_friend(&f);
        }
        self.fire_presence(id, &view);
    }

    fn fire_presence(&self, id: EndpointId, v: &PresenceView) {
        self.fire(SocialEvent::Presence {
            node_id: id.to_string(),
            online: v.online,
            game: v.game.clone(),
            since: v.since,
            voice: v.voice.clone(),
        });
    }

    /// Avisa os outros da conversa que estou escrevendo (no máximo a cada 3 s).
    pub async fn typing(&self, conv: &str) {
        let now = self.clock.now();
        {
            let mut st = self.state.lock().unwrap();
            if st.last_typing.get(conv).is_some_and(|t| now - t < TYPING_EVERY) {
                return;
            }
            st.last_typing.insert(conv.to_string(), now);
        }
        let f = Frame::Typing { conv: conv.to_string() };
        for id in self.others_in(conv) {
            if self.node.is_connected(&id) {
                let _ = self.send_to(id, &f).await;
            }
        }
    }

    /// Os outros membros da conversa.
    fn others_in(&self, conv: &str) -> Vec<EndpointId> {
        let me = self.node.id();
        self.store
            .conversation(conv)
            .ok()
            .flatten()
            .map(|c| c.members.iter().filter_map(|m| m.parse().ok()).filter(|m| *m != me).collect())
            .unwrap_or_default()
    }

    fn is_member(&self, conv: &str, peer: &EndpointId) -> bool {
        self.store.conversation(conv).ok().flatten().is_some_and(|c| c.members.contains(&peer.to_string()))
    }

    /// Um amigo apareceu: manda a minha presença e a fila dele.
    async fn on_friend_online(&self, peer: EndpointId) {
        let _ = self.send_to(peer, &self.my_presence()).await;
        self.flush_queue(peer).await;
    }

    async fn flush_queue(&self, _peer: EndpointId) {}
}

fn clean_name(s: &str) -> String {
    s.trim().chars().filter(|c| !c.is_control()).take(32).collect()
}

pub(crate) fn parse_id(node: &str) -> Result<EndpointId, SocialError> {
    node.parse().map_err(|_| SocialError::NotFriend)
}
