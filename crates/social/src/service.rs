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
use crate::proto::Frame;
use crate::store::{Delivery, Friend, FriendState, Store};

/// Quantos pedidos de amizade esperando resposta cabem de uma vez.
pub const MAX_PENDING_REQUESTS: usize = 20;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum SocialEvent {
    FriendsChanged,
    FriendRequest { node_id: String, name: String },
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
            state: Mutex::new(State { name: cfg.me_name, show_game: cfg.show_game, addrs: HashMap::new() }),
            tasks: Mutex::default(),
        });
        let weak = Arc::downgrade(&social);
        let inbox = tokio::spawn(async move {
            while let Some((peer, frame)) = rx.recv().await {
                let Some(s) = weak.upgrade() else { break };
                s.handle(peer, frame).await;
            }
        });
        social.tasks.lock().unwrap().push(inbox);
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
        self.fire(SocialEvent::FriendsChanged);
        let id = parse_id(node)?;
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
        self.fire(SocialEvent::FriendsChanged);
        self.on_friend_online(peer).await;
        Ok(())
    }

    /// Um amigo apareceu: hora de mandar a presença e a fila (Tasks 7 e 8).
    async fn on_friend_online(&self, _peer: EndpointId) {}
}

fn clean_name(s: &str) -> String {
    s.trim().chars().filter(|c| !c.is_control()).take(32).collect()
}

pub(crate) fn parse_id(node: &str) -> Result<EndpointId, SocialError> {
    node.parse().map_err(|_| SocialError::NotFriend)
}
