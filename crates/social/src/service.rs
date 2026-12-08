//! O serviço social: junta o nó, o banco e o diretório de códigos, e conta à interface o que
//! mudou por `SocialEvent`.

use std::collections::{HashMap, HashSet};
use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use iroh::{EndpointAddr, EndpointId, RelayUrl};
use launcher_core::clock::Clock;
use serde::Serialize;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;

use crate::SocialError;
use crate::code::{CODE_TTL, CodeDirectory, FriendCode};
use crate::discovery::Discovery;
use crate::identity::Identity;
use crate::link::FriendLink;
use crate::node::{Bucket, Gate, Node, NodeConfig, PathKind, RelayChoice};
use crate::proto::{FileOfferBody, Frame, InviteBody, ShareAccess, Status};
use crate::store::{ConvKind, Conversation, Delivery, Friend, FriendState, Message, MessageRow, MsgKind, Store, direct_conv_id};

/// Quantos pedidos de amizade esperando resposta cabem de uma vez.
pub const MAX_PENDING_REQUESTS: usize = 20;
/// Pedido sem resposta por esse tempo para de ocupar vaga (o recebido) e de ser repetido (o enviado).
pub const REQUEST_TTL: i64 = 7 * 24 * 3600;
/// Até quando um convite de jogo espera o link do Prisma (segundos).
pub const INVITE_WAIT: i64 = 10 * 60;
/// O sinal de "escrevendo" sai no máximo a cada tanto (segundos).
const TYPING_EVERY: i64 = 3;
/// Tamanho máximo de uma mensagem de texto, em caracteres.
pub const MAX_TEXT: usize = 4000;
/// Máximo de pessoas num grupo, contando comigo (o mesmo da chamada de voz).
pub const MAX_GROUP: usize = 8;
/// Convites de grupo esperando resposta, no máximo.
const MAX_GROUP_INVITES: usize = 32;
/// De quanto em quanto o serviço tenta achar os amigos offline e confere quem caiu.
const RECONNECT_EVERY: Duration = Duration::from_secs(60);
const WATCH_EVERY: Duration = Duration::from_millis(500);

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PresenceView {
    pub online: bool,
    pub status: Status,
    pub game: Option<String>,
    pub since: Option<i64>,
    pub voice: Option<String>,
    pub note: Option<String>,
    pub via: Option<String>,
}

impl PresenceView {
    /// O que a tela vê: invisível é offline (por dentro a conexão segue e a fila é entregue).
    fn public(&self) -> PresenceView {
        if self.status == Status::Invisible { PresenceView::default() } else { self.clone() }
    }
}

/// Maior foto aceita (PNG 128×128; em base64 cabe folgado num quadro).
pub const MAX_AVATAR: usize = 96 * 1024;
/// Maior recado.
pub const MAX_NOTE: usize = 60;

/// A foto em base64, se for um PNG de tamanho aceito.
pub fn decode_avatar(b64: &str) -> Option<Vec<u8>> {
    let v = data_encoding::BASE64.decode(b64.as_bytes()).ok()?;
    (v.len() <= MAX_AVATAR && v.starts_with(b"\x89PNG\r\n\x1a\n")).then_some(v)
}

fn clean_note(s: Option<String>) -> Option<String> {
    let s: String = s?.trim().chars().filter(|c| !c.is_control()).take(MAX_NOTE).collect();
    (!s.is_empty()).then_some(s)
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum SocialEvent {
    FriendsChanged,
    FriendRequest { node_id: String, name: String },
    GroupInvite { conv: String, name: String, from: String },
    Presence {
        node_id: String,
        online: bool,
        status: Status,
        game: Option<String>,
        since: Option<i64>,
        voice: Option<String>,
        note: Option<String>,
        via: Option<String>,
    },
    NetStatus {
        online: bool,
    },
    Typing { conv: String, node_id: String },
    Message { conv: String, id: String, author: String },
    Delivery { id: String, peer: String, state: Delivery },
    ConversationsChanged,
    InviteReady { conv: String, msg_id: String },
    InviteCanceled { conv: String, msg_id: String },
    Error { code: String },
    /// Quem está na chamada (eu primeiro); vazio quando saio.
    VoiceRoster { conv: String, members: Vec<VoiceMember> },
    /// Nível de voz de cada um, a cada 100 ms.
    VoiceLevels { levels: Vec<VoiceLevel> },
    /// `device` (microfone caiu), `output` (saída caiu) ou `full` (chamada cheia).
    VoiceError { code: String },
    /// ID público do Prisma anunciado por um amigo na presença (para arquivos P2P).
    PeerPrismaId { node_id: String, prisma_id: String },
    /// Um amigo pediu para assistir ou jogar junto (abre aviso no overlay do host).
    StreamRequest {
        id: String,
        from: String,
        name: String,
        mode: ShareAccess,
        game: Option<String>,
    },
    /// Resposta do host ao pedido de assistir ou jogar junto.
    StreamRequestReply {
        id: String,
        from: String,
        name: String,
        accepted: bool,
        mode: Option<ShareAccess>,
        link: Option<String>,
        game: Option<String>,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceMember {
    pub node_id: String,
    pub muted: bool,
    pub path: Option<PathKind>,
    pub rtt_ms: Option<u32>,
    pub via: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceLevel {
    pub node_id: String,
    pub level: f32,
}

pub type Emit = Arc<dyn Fn(SocialEvent) + Send + Sync>;

#[derive(Default)]
pub struct SocialConfig {
    pub relay: RelayChoice,
    /// Redes bloqueadas (chaves de [`crate::route`]).
    pub nets_off: Vec<String>,
    pub me_name: String,
    pub show_game: bool,
    /// O status que escolhi (ausente por ficar parado é à parte).
    pub status: Status,
    pub note: Option<String>,
    /// Minha foto, PNG em base64.
    pub avatar: Option<String>,
    /// Anuncia e descobre pares locais por mDNS (LAN / ZeroTier com multicast). Desligado em testes unitários.
    pub local_discovery: bool,
    /// Adiciona automaticamente amigos detectados na mesma VPN (exige ambos com a opção ligada).
    pub vpn_auto_add: bool,
    /// ID público do Prisma deste computador (para compartilhamento direcionado de arquivos).
    pub prisma_id: Option<String>,
}

struct State {
    name: String,
    show_game: bool,
    status: Status,
    note: Option<String>,
    /// Sem mexer no PC há um tempo (o Tauri avisa).
    idle: bool,
    avatar: Option<String>,
    /// Versão da foto de agora (sobe a cada troca).
    avatar_ver: u64,
    /// Qual versão da foto já foi a cada um nesta sessão.
    avatar_sent: HashMap<EndpointId, u64>,
    /// Endereços conhecidos além do id (o do código, o do link e, nos testes, o IP local).
    addrs: HashMap<EndpointId, EndpointAddr>,
    /// O jogo aberto agora e desde quando.
    activity: Option<(String, i64)>,
    /// A conversa de voz em que estou (Plano 10B).
    voice: Option<String>,
    presence: HashMap<EndpointId, PresenceView>,
    last_typing: HashMap<String, i64>,
    /// Convites de grupo recebidos, esperando a resposta (só em memória: quem convidou pode mandar de novo).
    group_invites: HashMap<String, GroupInviteIn>,
    /// Convites de jogo esperando o link do Prisma: (jogo, conversa, mensagem local, quando).
    pending_invites: Vec<(String, String, String, i64)>,
    /// Convites de grupo que mandei: a resposta do convidado ainda não está na lista.
    sent_invites: HashSet<(String, EndpointId)>,
    /// Pares cuja conexão fechou por bloqueio de rede: avisamos ao liberar uma rede.
    net_dropped: HashSet<EndpointId>,
    last_online: bool,
    vpn_auto_add: bool,
    prisma_id: Option<String>,
    peer_prisma_ids: HashMap<EndpointId, String>,
}

struct GroupInviteIn {
    from: EndpointId,
    name: String,
    owner: Option<String>,
    members: Vec<String>,
}

pub struct Social {
    node: Node,
    store: Store,
    dir: Arc<dyn CodeDirectory>,
    clock: Arc<dyn Clock>,
    emit: Emit,
    relay: RelayChoice,
    state: Mutex<State>,
    vpn_auto_gate: Arc<AtomicBool>,
    discovery: Mutex<Option<Discovery>>,
    tasks: Mutex<Vec<JoinHandle<()>>>,
    prisma: Mutex<Option<Arc<dyn PrismaInvites>>>,
    #[cfg(feature = "voz")]
    pub(crate) voice: crate::voice::session::Hub,
}

/// O Prisma visto pelo chat: o Tauri liga na ponte que já existe.
#[async_trait::async_trait]
pub trait PrismaInvites: Send + Sync {
    /// Pede um convite agora e devolve o link, respeitando o modo (`Watch` ou `Play`).
    async fn invite_now(&self, mode: ShareAccess) -> Result<String, String>;
    /// Arma o convite do jogo; o link chega depois por `invite_link_arrived`.
    async fn arm_for_game(&self, exe: &str, mode: ShareAccess) -> Result<(), String>;
}

/// O filtro de quem entra: pedido de amizade de qualquer um (com limite), o resto só de amigos.
struct SocialGate {
    store: Store,
    clock: Arc<dyn Clock>,
    vpn_auto_add: Arc<AtomicBool>,
}

impl Gate for SocialGate {
    /// Só o pedido que eu mandei espera quadro fora de ordem; quem me pediu grava "amigo" antes de mandar o aceite.
    fn stranger(&self, peer: &EndpointId) -> bool {
        let state = self.store.friend(&peer.to_string()).ok().flatten().map(|f| f.state);
        !matches!(state, Some(FriendState::RequestSent | FriendState::Friend))
    }

    fn allow(&self, peer: &EndpointId, frame: &Frame) -> bool {
        let state = self.store.friend(&peer.to_string()).ok().flatten().map(|f| f.state);
        match (state, frame) {
            (Some(FriendState::Blocked), _) => false,
            (_, Frame::VpnAutoPair { .. }) => self.vpn_auto_add.load(Ordering::Relaxed),
            (Some(_), Frame::FriendRequest { .. }) => true,
            (None, Frame::FriendRequest { .. }) => pending_requests(&self.store, self.clock.now()) < MAX_PENDING_REQUESTS,
            (Some(FriendState::RequestSent | FriendState::Friend), Frame::FriendAccept { .. }) => true,
            (None | Some(FriendState::RequestReceived), Frame::FriendAccept { .. }) => self.vpn_auto_add.load(Ordering::Relaxed),
            (Some(FriendState::Friend), _) => true,
            (
                _,
                Frame::Msg { conv, .. }
                | Frame::Typing { conv }
                | Frame::GroupMembers { conv, .. }
                | Frame::GroupLeave { conv }
                | Frame::VoiceJoin { conv }
                | Frame::VoiceLeave { conv }
                | Frame::VoiceRoster { conv, .. }
                | Frame::VoiceFull { conv }
                | Frame::VoiceMute { conv, .. },
            ) => self.co_member(conv, peer),
            (_, Frame::Ack { .. }) => {
                let me = peer.to_string();
                self.store
                    .conversations()
                    .unwrap_or_default()
                    .iter()
                    .any(|c| c.kind == ConvKind::Group && c.members.contains(&me))
            }
            _ => false,
        }
    }
}

impl SocialGate {
    /// Quem não é amigo passa só se for membro desse grupo.
    fn co_member(&self, conv: &str, peer: &EndpointId) -> bool {
        self.store
            .conversation(conv)
            .ok()
            .flatten()
            .is_some_and(|c| c.kind == ConvKind::Group && c.members.contains(&peer.to_string()))
    }
}

/// Pedidos recebidos dentro do prazo. `last_seen` de um pedido é quando ele chegou (sem hora: de antes do prazo existir).
fn pending_requests(store: &Store, now: i64) -> usize {
    store.pending_requests(now, REQUEST_TTL).unwrap_or(0)
}

fn fresh_request(f: &Friend, now: i64) -> bool {
    f.last_seen.is_none_or(|t| now - t < REQUEST_TTL)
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
        let (tx, rx) = mpsc::channel(256);
        let vpn_auto_gate = Arc::new(AtomicBool::new(cfg.vpn_auto_add));
        let gate = Arc::new(SocialGate { store: store.clone(), clock: clock.clone(), vpn_auto_add: vpn_auto_gate.clone() });
        let node = Node::start(NodeConfig { secret: identity.secret, relay: cfg.relay.clone(), nets_off: cfg.nets_off }, gate, tx).await?;
        let init_online = node.is_online();
        let init_name = cfg.me_name.clone();
        let init_vpn_auto = cfg.vpn_auto_add;
        let social = Arc::new(Social {
            node,
            store,
            dir,
            clock,
            emit,
            relay: cfg.relay,
            vpn_auto_gate,
            discovery: Mutex::default(),
            state: Mutex::new(State {
                name: cfg.me_name,
                show_game: cfg.show_game,
                status: cfg.status,
                note: clean_note(cfg.note),
                idle: false,
                avatar: cfg.avatar.filter(|a| decode_avatar(a).is_some()),
                avatar_ver: 0,
                avatar_sent: HashMap::new(),
                addrs: HashMap::new(),
                activity: None,
                voice: None,
                presence: HashMap::new(),
                last_typing: HashMap::new(),
                group_invites: HashMap::new(),
                pending_invites: Vec::new(),
                sent_invites: HashSet::new(),
                net_dropped: HashSet::new(),
                last_online: init_online,
                vpn_auto_add: cfg.vpn_auto_add,
                prisma_id: cfg.prisma_id,
                peer_prisma_ids: HashMap::new(),
            }),
            tasks: Mutex::default(),
            prisma: Mutex::default(),
            #[cfg(feature = "voz")]
            voice: Default::default(),
        });
        if cfg.local_discovery {
            let weak = Arc::downgrade(&social);
            let me_id = social.node.id();
            let port = social.node.local_port();
            *social.discovery.lock().unwrap_or_else(|e| e.into_inner()) = Discovery::start(me_id, port, init_vpn_auto, &init_name, move |disc| {
                let Some(s) = weak.upgrade() else { return };
                let addr = disc.addr;
                let peer = addr.id;
                let cur_state = s.store.friend(&peer.to_string()).ok().flatten().map(|f| f.state);
                if matches!(cur_state, Some(FriendState::Friend | FriendState::RequestSent)) {
                    s.learn_addr(addr.clone());
                    if !s.node.is_connected(&peer) {
                        tokio::spawn(async move {
                            let f = match s.store.friend(&peer.to_string()).ok().flatten().map(|x| x.state) {
                                Some(FriendState::Friend) => s.my_presence(),
                                Some(FriendState::RequestSent) => Frame::FriendRequest { name: s.name(), relay: s.relay_hint() },
                                _ => return,
                            };
                            let _ = s.node.send(&addr, &f).await;
                        });
                    }
                } else if disc.vpn_auto
                    && s.vpn_auto_gate.load(Ordering::Relaxed)
                    && !matches!(cur_state, Some(FriendState::Friend | FriendState::Blocked))
                    && has_vpn_addr(&addr)
                {
                    let peer_name = disc.name;
                    tokio::spawn(async move {
                        let _ = s.try_vpn_auto_pair(addr, peer_name).await;
                    });
                }
            });
        }
        let weak = Arc::downgrade(&social);
        let inbox = tokio::spawn(per_peer(rx, move |peer, frame| {
            let weak = weak.clone();
            async move {
                let Some(s) = weak.upgrade() else { return false };
                s.handle(peer, frame).await;
                true
            }
        }));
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
                s.watch_tick();
            }
        });
        social.tasks.lock().unwrap_or_else(|e| e.into_inner()).extend([inbox, reconnect, watch]);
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
        self.state.lock().unwrap_or_else(|e| e.into_inner()).name.clone()
    }

    /// Nome novo: vai aos amigos na presença.
    pub async fn set_name(&self, name: &str) {
        let vpn_auto = {
            let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            st.name = name.to_string();
            st.vpn_auto_add
        };
        if let Some(d) = self.discovery.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
            d.update(vpn_auto, name);
        }
        self.broadcast_presence().await;
    }

    /// Liga/desliga o auto-add mútuo por VPN e atualiza o anúncio mDNS.
    pub fn set_vpn_auto_add(&self, on: bool) {
        let name = {
            let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            st.vpn_auto_add = on;
            st.name.clone()
        };
        self.vpn_auto_gate.store(on, Ordering::Relaxed);
        if let Some(d) = self.discovery.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
            d.update(on, &name);
        }
    }

    /// Atualiza o ID público do Prisma deste PC e anuncia na presença aos amigos conectados.
    pub async fn set_prisma_id(&self, prisma_id: Option<String>) {
        let changed = {
            let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            if st.prisma_id == prisma_id {
                false
            } else {
                st.prisma_id = prisma_id;
                true
            }
        };
        if changed {
            self.broadcast_presence().await;
        }
    }

    /// Último ID público do Prisma conhecido de um amigo (em memória).
    pub fn peer_prisma_id(&self, node: &str) -> Option<String> {
        let id = node.parse::<EndpointId>().ok()?;
        self.state.lock().unwrap_or_else(|e| e.into_inner()).peer_prisma_ids.get(&id).cloned()
    }

    /// Inicia pareamento automático com um par descoberto na mesma VPN (só usa IPs VPN; não persiste antes do aceite mútuo).
    async fn try_vpn_auto_pair(&self, addr: EndpointAddr, _peer_name: Option<String>) -> Result<(), SocialError> {
        let peer = addr.id;
        let id = peer.to_string();
        if self.store.friend(&id)?.is_some_and(|f| matches!(f.state, FriendState::Friend | FriendState::Blocked)) {
            return Ok(());
        }
        let vpn_ips: Vec<SocketAddr> = addr
            .ip_addrs()
            .copied()
            .filter(|a| matches!(crate::route::Via::ip(a.ip(), None), crate::route::Via::Vpn(_)))
            .collect();
        let mut vpn_only = EndpointAddr::new(peer);
        for ip in &vpn_ips {
            vpn_only = vpn_only.with_ip_addr(*ip);
        }
        if vpn_only.is_empty() {
            return Ok(());
        }
        self.learn_addr(vpn_only.clone());
        self.node.send(&vpn_only, &Frame::VpnAutoPair { name: self.name(), relay: self.relay_hint() }).await?;
        Ok(())
    }

    pub async fn set_status(&self, status: Status, note: Option<String>) {
        {
            let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            st.status = status;
            st.note = clean_note(note);
        }
        self.broadcast_presence().await;
    }

    /// Parado há 10 min (ou voltou): Disponível vira Ausente e volta.
    pub async fn set_idle(&self, idle: bool) {
        {
            let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            if st.idle == idle {
                return;
            }
            st.idle = idle;
        }
        self.broadcast_presence().await;
    }

    /// Foto nova (PNG em base64) ou nenhuma; vai já aos amigos conectados e aos outros quando aparecerem.
    pub async fn set_avatar(&self, png_b64: Option<String>) -> Result<(), SocialError> {
        if png_b64.as_deref().is_some_and(|a| decode_avatar(a).is_none()) {
            return Err(SocialError::InvalidAvatar);
        }
        {
            let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            st.avatar = png_b64;
            st.avatar_ver += 1;
        }
        for id in self.friend_ids() {
            if self.node.is_connected(&id) {
                self.send_avatar(id).await;
            }
        }
        Ok(())
    }

    /// Manda a foto (vazia = sem foto) a quem ainda não recebeu a de agora.
    async fn send_avatar(&self, peer: EndpointId) {
        let (f, ver) = {
            let st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            if st.avatar_sent.get(&peer) == Some(&st.avatar_ver) {
                return;
            }
            (Frame::Avatar { png_b64: st.avatar.clone().unwrap_or_default() }, st.avatar_ver)
        };
        if self.send_to(peer, &f).await.is_ok() {
            // Só marca se a foto não trocou enquanto esta ia.
            let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            if st.avatar_ver == ver {
                st.avatar_sent.insert(peer, ver);
            }
        }
    }

    /// Esquece que a foto já foi a ele (amizade desfeita ou refeita).
    fn forget_avatar(&self, peer: &EndpointId) {
        self.state.lock().unwrap_or_else(|e| e.into_inner()).avatar_sent.remove(peer);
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
        self.node.learn_addr(&addr);
        self.state.lock().unwrap_or_else(|e| e.into_inner()).addrs.insert(addr.id, addr);
    }

    pub(crate) fn addr_of(&self, id: EndpointId) -> EndpointAddr {
        let mut addr = self
            .state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .addrs
            .get(&id)
            .cloned()
            .unwrap_or_else(|| EndpointAddr::new(id));
        if addr.relay_urls().next().is_none()
            && let Some(r) = self
                .store
                .friend(&id.to_string())
                .ok()
                .flatten()
                .and_then(|f| f.relay)
                .and_then(|r| r.parse::<RelayUrl>().ok())
        {
            addr = addr.with_relay_url(r);
        }
        if let Ok(saved) = self.store.peer_addrs(&id.to_string()) {
            for sock in saved {
                if !addr.ip_addrs().any(|a| *a == sock) {
                    addr = addr.with_ip_addr(sock);
                }
            }
        }
        addr
    }

    pub fn is_local_only(&self) -> bool {
        self.relay == RelayChoice::Disabled
    }

    pub fn is_online(&self) -> bool {
        self.node.is_online()
    }

    pub fn local_addrs(&self) -> Vec<SocketAddr> {
        self.node.local_addrs()
    }

    pub fn peer_addrs(&self, node: &str) -> Result<Vec<SocketAddr>, SocialError> {
        let _ = parse_id(node)?;
        Ok(self.store.peer_addrs(node)?)
    }

    pub async fn set_peer_addrs(self: &Arc<Self>, node: &str, addrs: Vec<SocketAddr>) -> Result<(), SocialError> {
        let id = parse_id(node)?;
        if self.store.friend(node)?.is_none() {
            return Err(SocialError::NotFriend);
        }
        self.store.set_peer_addrs(node, &addrs)?;
        self.node.set_peer_ips(id, &addrs);
        {
            let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            let mut next = EndpointAddr::new(id);
            if let Some(prev) = st.addrs.get(&id) {
                for r in prev.relay_urls() {
                    next = next.with_relay_url(r.clone());
                }
            }
            for a in &addrs {
                next = next.with_ip_addr(*a);
            }
            if next.is_empty() {
                st.addrs.remove(&id);
            } else {
                st.addrs.insert(id, next);
            }
        }
        let addr = self.addr_of(id);
        let f = self.my_presence();
        let node = self.node.clone();
        tokio::spawn(async move {
            let _ = node.send(&addr, &f).await;
        });
        Ok(())
    }

    pub async fn reconnect_now(self: &Arc<Self>) -> bool {
        self.node.network_change().await;
        self.reconnect_all().await;
        self.watch_tick();
        self.is_online()
    }

    pub(crate) async fn send_to(&self, id: EndpointId, f: &Frame) -> Result<(), SocialError> {
        self.node.send(&self.addr_of(id), f).await
    }

    #[cfg(feature = "voz")]
    pub(crate) fn clock(&self) -> Arc<dyn Clock> {
        self.clock.clone()
    }

    pub(crate) fn fire(&self, e: SocialEvent) {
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
            addrs: self.node.local_addrs().into_iter().take(4).collect(),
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
        for a in &link.addrs {
            addr = addr.with_ip_addr(*a);
        }
        self.request(addr, link.name.clone()).await
    }

    async fn request(&self, addr: EndpointAddr, name: String) -> Result<(), SocialError> {
        if addr.id == self.node.id() {
            return Err(SocialError::BadCode);
        }
        let id = addr.id.to_string();
        let relay = addr.relay_urls().next().map(|r| r.to_string());
        let saved_ips: Vec<SocketAddr> = addr.ip_addrs().copied().collect();
        if !saved_ips.is_empty() {
            let _ = self.store.set_peer_addrs(&id, &saved_ips);
        }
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
            last_seen: Some(self.clock.now()),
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
        let id = parse_id(node)?;
        // A conversa antes do estado: quem vê "amigo" já pode escrever.
        self.ensure_direct(id)?;
        self.store.upsert_friend(&f)?;
        self.fire(SocialEvent::FriendsChanged);
        // Offline: o pedido que ele repete ao voltar (reconnect_all) recebe o aceite.
        if self.send_to(id, &Frame::FriendAccept { name: self.name() }).await.is_ok() {
            self.on_friend_online(id).await;
        }
        Ok(())
    }

    pub async fn remove_friend(&self, node: &str) -> Result<(), SocialError> {
        let id = parse_id(node)?;
        if self.store.friend(node)?.is_some_and(|f| f.state == FriendState::Friend) {
            let _ = tokio::time::timeout(Duration::from_secs(3), self.send_to(id, &Frame::FriendRemove)).await;
        }
        self.store.remove_friend(node)?;
        self.forget_avatar(&id);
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
        self.forget_avatar(&id);
        self.node.disconnect(&id);
        self.fire(SocialEvent::FriendsChanged);
        Ok(())
    }

    pub fn friends(&self) -> Result<Vec<Friend>, SocialError> {
        Ok(self.store.friends()?)
    }

    pub async fn shutdown(&self) {
        #[cfg(feature = "voz")]
        self.voice_leave().await;
        drop(self.discovery.lock().unwrap_or_else(|e| e.into_inner()).take());
        for t in self.tasks.lock().unwrap_or_else(|e| e.into_inner()).drain(..) {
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
                        // Ele perdeu a gente (reinstalou?): confirma de novo e manda a foto outra vez.
                        self.send_to(peer, &Frame::FriendAccept { name: self.name() }).await?;
                        self.forget_avatar(&peer);
                        self.send_avatar(peer).await;
                    }
                    Some(FriendState::RequestSent) => {
                        self.become_friend(peer, name).await?;
                        self.send_to(peer, &Frame::FriendAccept { name: self.name() }).await?;
                    }
                    Some(FriendState::Blocked) => {}
                    Some(FriendState::RequestReceived) | None => {
                        let now = self.clock.now();
                        let existing = self.store.friend(&id)?;
                        if existing.is_none() {
                            // Vencidos saem da lista: um monte de desconhecidos não segura as vagas para sempre.
                            for f in self.store.friends()? {
                                if f.state == FriendState::RequestReceived && !fresh_request(&f, now) {
                                    self.store.remove_friend(&f.node_id)?;
                                }
                            }
                            if pending_requests(&self.store, now) >= MAX_PENDING_REQUESTS {
                                return Ok(());
                            }
                        }
                        let name = clean_name(&name);
                        // O relé veio de um desconhecido: só https e curto, como nas configurações.
                        let relay = relay.filter(|r| r.len() <= 256 && r.starts_with("https://"));
                        self.store.upsert_friend(&Friend {
                            node_id: id.clone(),
                            name: name.clone(),
                            avatar: None,
                            relay,
                            state: FriendState::RequestReceived,
                            last_seen: existing.and_then(|f| f.last_seen).or(Some(now)),
                        })?;
                        self.fire(SocialEvent::FriendRequest { node_id: id, name });
                        self.fire(SocialEvent::FriendsChanged);
                    }
                }
            }
            Frame::FriendAccept { name } => {
                match self.store.friend(&id)?.map(|f| f.state) {
                    Some(FriendState::RequestSent) => {
                        self.become_friend(peer, name).await?;
                    }
                    None | Some(FriendState::RequestReceived)
                        if self.vpn_auto_gate.load(Ordering::Relaxed)
                            && self.node.via(&peer).is_some_and(|v| crate::route::is_vpn_label(&v)) =>
                    {
                        let clean = clean_name(&name);
                        self.store.upsert_friend(&Friend {
                            node_id: id.clone(),
                            name: if clean.is_empty() { peer.fmt_short().to_string() } else { clean },
                            avatar: None,
                            relay: None,
                            state: FriendState::Friend,
                            last_seen: Some(self.clock.now()),
                        })?;
                        self.ensure_direct(peer)?;
                        self.forget_avatar(&peer);
                        self.fire(SocialEvent::FriendsChanged);
                        self.on_friend_online(peer).await;
                    }
                    _ => {}
                }
            }
            Frame::VpnAutoPair { name, relay } => {
                if !self.vpn_auto_gate.load(Ordering::Relaxed) {
                    return Ok(());
                }
                let via_vpn = self.node.via(&peer).is_some_and(|v| crate::route::is_vpn_label(&v));
                if !via_vpn {
                    return Ok(());
                }
                match self.store.friend(&id)?.map(|f| f.state) {
                    Some(FriendState::Blocked) => return Ok(()),
                    Some(FriendState::Friend) => {
                        self.send_to(peer, &Frame::FriendAccept { name: self.name() }).await?;
                        self.on_friend_online(peer).await;
                    }
                    _ => {
                        let clean = clean_name(&name);
                        let relay = relay.filter(|r| r.len() <= 256 && r.starts_with("https://"));
                        self.store.upsert_friend(&Friend {
                            node_id: id.clone(),
                            name: if clean.is_empty() { peer.fmt_short().to_string() } else { clean },
                            avatar: None,
                            relay,
                            state: FriendState::Friend,
                            last_seen: Some(self.clock.now()),
                        })?;
                        self.ensure_direct(peer)?;
                        self.forget_avatar(&peer);
                        self.fire(SocialEvent::FriendsChanged);
                        let _ = self.send_to(peer, &Frame::FriendAccept { name: self.name() }).await;
                        self.on_friend_online(peer).await;
                    }
                }
            }
            Frame::Presence { status, game, since, voice, note, name, nets_off, prisma_id } => {
                let Some(mut f) = self.store.friend(&id)?.filter(|f| f.state == FriendState::Friend) else {
                    return Ok(());
                };
                self.node.set_peer_nets_off(peer, &nets_off);
                if let Some(pid) = prisma_id.filter(|p| !p.trim().is_empty() && p.len() <= 128) {
                    let changed = {
                        let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
                        st.peer_prisma_ids.insert(peer, pid.clone()).as_deref() != Some(pid.as_str())
                    };
                    if changed {
                        self.fire(SocialEvent::PeerPrismaId { node_id: id.clone(), prisma_id: pid });
                    }
                }
                let name = name.map(|n| clean_name(&n)).unwrap_or_default();
                if !name.is_empty() && name != f.name {
                    f.name = name;
                    self.store.upsert_friend(&f)?;
                    self.fire(SocialEvent::FriendsChanged);
                }
                let game = game.map(|g| clean_name(&g));
                let voice = voice.filter(|v| clean_id(v));
                let view = PresenceView {
                    online: true,
                    status,
                    game,
                    since,
                    voice,
                    note: clean_note(note),
                    via: self.node.via(&peer),
                };
                let was_online = {
                    let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
                    st.presence.insert(peer, view.clone()).is_some_and(|p| p.online)
                };
                self.fire_presence(peer, &view);
                if !was_online {
                    self.on_friend_online(peer).await;
                } else {
                    // Caiu e voltou antes de o vigia notar: a fila ainda precisa sair.
                    self.flush_queue(peer).await;
                }
            }
            Frame::Avatar { png_b64 } => {
                let Some(mut f) = self.store.friend(&id)?.filter(|f| f.state == FriendState::Friend) else {
                    return Ok(());
                };
                // Vazio: tirou a foto. Fora do formato: ignora e fica a que estava.
                let new = if png_b64.is_empty() { None } else { decode_avatar(&png_b64) };
                if (new.is_some() || png_b64.is_empty()) && new != f.avatar {
                    f.avatar = new;
                    self.store.upsert_friend(&f)?;
                    self.fire(SocialEvent::FriendsChanged);
                }
            }
            Frame::Typing { conv } => {
                if self.is_member(&conv, &peer) {
                    self.fire(SocialEvent::Typing { conv, node_id: id });
                }
            }
            Frame::Msg { id: msg_id, conv, at, text, invite, file } => {
                if !clean_id(&msg_id) || !self.is_member(&conv, &peer) || text.chars().count() > MAX_TEXT {
                    return Ok(());
                }
                let kind = if let Some(offer) = file.filter(|o| !o.host_id.trim().is_empty() && !o.name.trim().is_empty()) {
                    MsgKind::FileShare { file: offer }
                } else {
                    match invite {
                        Some(InviteBody { link, game, mode }) if link.is_empty() || is_invite_link(&link) => {
                            MsgKind::Invite { link, game: game.map(|g| clean_name(&g)), mode }
                        }
                        // Link de fora do Prisma vira texto: o cartão não abre página que outra pessoa escolheu.
                        _ => MsgKind::Text,
                    }
                };
                // A hora vem do relógio do outro: adiantada, a mensagem ficaria presa no fim da conversa.
                let at = at.min(self.clock.now());
                let mut m = Message { id: msg_id.clone(), conv: conv.clone(), author: id.clone(), text, at, kind };
                let mut fresh = self.store.insert_message(&m, &[])?;
                // Id já usado por outra pessoa (um membro do grupo pode adiantar o id de outro): guarda à parte.
                if !fresh && self.store.message_author(&msg_id)?.is_some_and(|a| a != id) {
                    m.id = format!("{msg_id}-{}", &id[..16]);
                    fresh = self.store.insert_message(&m, &[])?;
                }
                if fresh {
                    self.fire(SocialEvent::Message { conv, id: m.id, author: id });
                }
                // Sempre confirma, mesmo repetida: o outro lado pode não ter visto o primeiro Ack.
                self.send_to(peer, &Frame::Ack { id: msg_id }).await?;
                // Membro do grupo que não é amigo não manda presença: a fila dele sai aqui.
                if !self.friend_ids().contains(&peer) {
                    self.flush_later(peer);
                }
            }
            Frame::GroupInvite { conv, name, owner, members } => {
                if !clean_id(&conv) || self.store.conversation(&conv)?.is_some() || members.len() >= MAX_GROUP {
                    return Ok(());
                }
                let name = clean_name(&name);
                let owner = Some(owner).filter(|o| !o.is_empty());
                {
                    let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
                    // Um amigo com defeito (ou de má-fé) não enche a memória de convites.
                    if st.group_invites.len() >= MAX_GROUP_INVITES && !st.group_invites.contains_key(&conv) {
                        return Ok(());
                    }
                    st.group_invites.insert(conv.clone(), GroupInviteIn { from: peer, name: name.clone(), owner, members });
                }
                self.fire(SocialEvent::GroupInvite { conv, name, from: id });
            }
            Frame::GroupMembers { conv, members } => self.on_group_members(peer, conv, members).await?,
            Frame::GroupLeave { conv } => {
                if let Some(mut c) = self.store.conversation(&conv)?.filter(|c| c.kind == ConvKind::Group) {
                    c.members.retain(|m| *m != id);
                    self.store.upsert_conversation(&c)?;
                    self.fire(SocialEvent::ConversationsChanged);
                }
            }
            Frame::Ack { id: msg_id } => {
                self.store.set_delivery(&msg_id, &id, Delivery::Delivered)?;
                self.fire(SocialEvent::Delivery { id: msg_id, peer: id, state: Delivery::Delivered });
            }
            Frame::StreamRequest { id: req_id, mode, game } => {
                if !clean_id(&req_id) {
                    return Ok(());
                }
                let Some(f) = self.store.friend(&id)?.filter(|f| f.state == FriendState::Friend) else {
                    return Ok(());
                };
                self.fire(SocialEvent::StreamRequest {
                    id: req_id,
                    from: id,
                    name: f.name,
                    mode,
                    game: game.map(|g| clean_name(&g)),
                });
            }
            Frame::StreamRequestReply { id: req_id, accepted, mode, link, game } => {
                if !clean_id(&req_id) {
                    return Ok(());
                }
                let Some(f) = self.store.friend(&id)?.filter(|f| f.state == FriendState::Friend) else {
                    return Ok(());
                };
                let safe_link = link.filter(|l| is_invite_link(l));
                self.fire(SocialEvent::StreamRequestReply {
                    id: req_id,
                    from: id,
                    name: f.name,
                    accepted: accepted && safe_link.is_some(),
                    mode,
                    link: safe_link,
                    game: game.map(|g| clean_name(&g)),
                });
            }
            Frame::FriendRemove => {
                self.store.remove_friend(&id)?;
                self.node.disconnect(&peer);
                self.fire(SocialEvent::FriendsChanged);
            }
            #[cfg(feature = "voz")]
            Frame::VoiceJoin { ref conv }
            | Frame::VoiceLeave { ref conv }
            | Frame::VoiceRoster { ref conv, .. }
            | Frame::VoiceFull { ref conv }
            | Frame::VoiceMute { ref conv, .. } => {
                if self.is_member(conv, &peer) {
                    self.on_voice(peer, frame).await;
                }
            }
            #[cfg(not(feature = "voz"))]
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
        self.ensure_direct(peer)?;
        self.store.upsert_friend(&f)?;
        self.forget_avatar(&peer);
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
        self.my_presence_with(self.node.nets_off())
    }

    fn my_presence_with(&self, nets_off: Vec<String>) -> Frame {
        let st = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let (game, since) = match (&st.activity, st.show_game) {
            (Some((g, t)), true) => (Some(g.clone()), Some(*t)),
            _ => (None, None),
        };
        let status = if st.status == Status::Online && st.idle { Status::Away } else { st.status };
        // Invisível não conta nada além de "estou aqui" (quem recebe mostra offline).
        if status == Status::Invisible {
            return Frame::Presence { status, game: None, since: None, voice: None, note: None, name: Some(st.name.clone()), nets_off, prisma_id: st.prisma_id.clone() };
        }
        Frame::Presence { status, game, since, voice: st.voice.clone(), note: st.note.clone(), name: Some(st.name.clone()), nets_off, prisma_id: st.prisma_id.clone() }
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
        let to = self.friend_ids().into_iter().filter(|id| self.node.is_connected(id)).collect();
        self.send_all(to, &self.my_presence()).await;
    }

    /// Manda o quadro a todos ao mesmo tempo: um amigo travado não segura os outros.
    pub(crate) async fn send_all(&self, to: Vec<EndpointId>, f: &Frame) {
        let mut jobs = tokio::task::JoinSet::new();
        for id in to {
            let (node, addr, f) = (self.node.clone(), self.addr_of(id), f.clone());
            jobs.spawn(async move {
                let _ = node.send(&addr, &f).await;
            });
        }
        jobs.join_all().await;
    }

    /// O Tauri chama ao abrir e ao fechar um jogo.
    pub async fn set_activity(&self, game: Option<String>) {
        let now = self.clock.now();
        self.state.lock().unwrap_or_else(|e| e.into_inner()).activity = game.map(|g| (g, now));
        self.broadcast_presence().await;
    }

    pub async fn set_show_game(&self, show: bool) {
        self.state.lock().unwrap_or_else(|e| e.into_inner()).show_game = show;
        self.broadcast_presence().await;
    }

    /// Troca as redes bloqueadas e conta aos amigos, para o caminho dos dois lados sair delas.
    pub async fn set_nets_off(&self, nets: &[String]) {
        let prev = self.node.nets_off();
        let clean = crate::route::clean_deny(nets);
        let freed = crate::route::freed(&prev, &clean);
        let notice = self.my_presence_with(clean.clone());
        let was: HashSet<_> = self.friend_ids().into_iter().filter(|id| self.node.is_connected(id)).collect();
        let (closed, notified) = self.node.set_nets_off_notify(&clean, &was, &notice).await;
        let to_send: Vec<EndpointId> = {
            let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            let mut targets: HashSet<_> = was.into_iter().filter(|id| !notified.contains(id)).collect();
            if freed {
                targets.extend(st.net_dropped.drain().filter(|id| !notified.contains(id)));
            }
            for id in closed {
                st.net_dropped.insert(id);
            }
            targets.into_iter().collect()
        };
        if !to_send.is_empty() {
            self.send_all(to_send, &notice).await;
        }
    }

    pub async fn set_voice(&self, conv: Option<String>) {
        self.state.lock().unwrap_or_else(|e| e.into_inner()).voice = conv;
        self.broadcast_presence().await;
    }

    pub fn presence(&self) -> Vec<(String, PresenceView)> {
        self.state.lock().unwrap_or_else(|e| e.into_inner()).presence.iter().map(|(k, v)| (k.to_string(), v.public())).collect()
    }

    /// Tenta achar os amigos offline mandando a presença; quem responder entra online.
    pub async fn reconnect_all(self: &Arc<Self>) {
        let friends: HashSet<_> = self.friend_ids().into_iter().collect();
        for p in self.store.queued_peers().unwrap_or_default() {
            if let Ok(id) = p.parse::<EndpointId>()
                && !friends.contains(&id)
                && !self.node.is_connected(&id)
            {
                self.flush_later(id);
            }
        }
        // Pedido sem resposta: repete; se ele aceitou enquanto eu estava fora, responde com o aceite.
        let pending: Vec<_> = self
            .store
            .friends()
            .unwrap_or_default()
            .into_iter()
            .filter(|f| f.state == FriendState::RequestSent && fresh_request(f, self.clock.now()))
            .filter_map(|f| f.node_id.parse::<EndpointId>().ok())
            .collect();
        let ask = Frame::FriendRequest { name: self.name(), relay: self.relay_hint() };
        let mut jobs: Vec<_> = pending
            .into_iter()
            .map(|id| {
                let (node, addr, f) = (self.node.clone(), self.addr_of(id), ask.clone());
                tokio::spawn(async move {
                    let _ = node.send(&addr, &f).await;
                })
            })
            .collect();
        let f = self.my_presence();
        jobs.extend(self
            .friend_ids()
            .into_iter()
            .filter(|id| !self.node.is_connected(id))
            .map(|id| {
                let (node, addr, f) = (self.node.clone(), self.addr_of(id), f.clone());
                tokio::spawn(async move {
                    let _ = node.send(&addr, &f).await;
                })
            }));
        for j in jobs {
            let _ = j.await;
        }
    }

    /// Confere quem desconectou, mudanças na rota (`Via`) dos conectados e estado geral de rede.
    fn watch_tick(&self) {
        let (gone, route_changed): (Vec<EndpointId>, Vec<(EndpointId, PresenceView)>) = {
            let mut gone = Vec::new();
            let mut changed = Vec::new();
            let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            for (&id, p) in st.presence.iter_mut() {
                if !p.online {
                    continue;
                }
                if !self.node.is_connected(&id) {
                    gone.push(id);
                    continue;
                }
                let via = self.node.via(&id);
                if p.via != via {
                    p.via = via;
                    changed.push((id, p.clone()));
                }
            }
            (gone, changed)
        };
        for id in gone {
            self.set_offline(id);
        }
        for (id, view) in route_changed {
            self.fire_presence(id, &view);
        }
        let online = self.is_online();
        let net_changed = {
            let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            std::mem::replace(&mut st.last_online, online) != online
        };
        if net_changed {
            self.fire(SocialEvent::NetStatus { online });
        }
    }

    fn set_offline(&self, id: EndpointId) {
        let view = PresenceView::default();
        // last_seen antes: quem vê "offline" já acha a hora gravada.
        if let Ok(Some(mut f)) = self.store.friend(&id.to_string()) {
            f.last_seen = Some(self.clock.now());
            let _ = self.store.upsert_friend(&f);
        }
        self.state.lock().unwrap_or_else(|e| e.into_inner()).presence.insert(id, view.clone());
        self.fire_presence(id, &view);
    }

    fn fire_presence(&self, id: EndpointId, v: &PresenceView) {
        let v = v.public();
        self.fire(SocialEvent::Presence {
            node_id: id.to_string(),
            online: v.online,
            status: v.status,
            game: v.game,
            since: v.since,
            voice: v.voice,
            note: v.note,
            via: v.via,
        });
    }

    /// Avisa os outros da conversa que estou escrevendo (no máximo a cada 3 s).
    pub async fn typing(&self, conv: &str) {
        let now = self.clock.now();
        {
            let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            // Invisível não denuncia que está aqui.
            if st.status == Status::Invisible {
                return;
            }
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
    pub(crate) fn others_in(&self, conv: &str) -> Vec<EndpointId> {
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
        self.send_avatar(peer).await;
        self.flush_queue(peer).await;
    }

    /// Manda, em ordem, o que ainda não teve Ack (Sent só quer dizer que saiu daqui).
    async fn flush_queue(&self, peer: EndpointId) {
        let id = peer.to_string();
        for m in self.store.queued_for(&id).unwrap_or_default() {
            if self.send_to(peer, &msg_frame(&m)).await.is_err() {
                break;
            }
            // Só sai de Queued: se o Ack já chegou, fica Delivered.
            if self.store.mark_sent(&m.id, &id).unwrap_or(false) {
                self.fire(SocialEvent::Delivery { id: m.id, peer: id.clone(), state: Delivery::Sent });
            }
        }
    }

    /// Tenta esvaziar a fila sem segurar quem chamou (a conexão pode demorar).
    fn flush_later(self: &Arc<Self>, peer: EndpointId) {
        let s = self.clone();
        tokio::spawn(async move { s.flush_queue(peer).await });
    }

    // ---------- Grupos ----------

    /// Cria o grupo comigo como dono e convida os amigos dados.
    pub async fn create_group(&self, name: &str, members: &[String]) -> Result<Conversation, SocialError> {
        let me = self.node_id();
        let mut unique = Vec::new();
        for m in members {
            if m != &me && !unique.contains(m) {
                unique.push(m.clone());
            }
        }
        if 1 + unique.len() > MAX_GROUP {
            return Err(SocialError::GroupFull);
        }
        let c = Conversation {
            id: new_msg_id(&me),
            kind: ConvKind::Group,
            name: clean_name(name),
            owner: Some(me.clone()),
            members: vec![me],
        };
        self.store.upsert_conversation(&c)?;
        self.fire(SocialEvent::ConversationsChanged);
        for m in &unique {
            let _ = self.invite_to_group(&c.id, m).await;
        }
        Ok(c)
    }

    /// Só o dono convida (a lista de outro membro não põe ninguém no grupo); o convidado é amigo dele.
    pub async fn invite_to_group(&self, conv: &str, friend: &str) -> Result<(), SocialError> {
        let c = self.group(conv)?;
        if c.owner.as_deref() != Some(self.node_id().as_str()) {
            return Err(SocialError::NotOwner);
        }
        if !self.store.friend(friend)?.is_some_and(|f| f.state == FriendState::Friend) {
            return Err(SocialError::NotFriend);
        }
        if c.members.iter().any(|m| m == friend) {
            return Ok(());
        }
        let peer = parse_id(friend)?;
        {
            let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            let pending = st
                .sent_invites
                .iter()
                .filter(|(id, p)| id == &c.id && !c.members.iter().any(|m| m == &p.to_string()))
                .count();
            if !st.sent_invites.contains(&(c.id.clone(), peer)) && c.members.len() + pending >= MAX_GROUP {
                return Err(SocialError::GroupFull);
            }
            st.sent_invites.insert((c.id.clone(), peer));
        }
        let conv_id = c.id.clone();
        let f = Frame::GroupInvite { conv: c.id, name: c.name, owner: c.owner.unwrap_or_default(), members: c.members };
        let res = self.send_to(peer, &f).await;
        if res.is_err() {
            self.state.lock().unwrap_or_else(|e| e.into_inner()).sent_invites.remove(&(conv_id, peer));
        }
        res
    }

    /// Aceita (fica com a lista de quem convidou e se anuncia a ele) ou recusa.
    pub async fn answer_group(&self, conv: &str, accept: bool) -> Result<(), SocialError> {
        let Some(inv) = self.state.lock().unwrap_or_else(|e| e.into_inner()).group_invites.remove(conv) else {
            return Err(SocialError::Expired);
        };
        if !accept {
            return Ok(());
        }
        let mut members = inv.members;
        members.push(self.node_id());
        members.sort();
        members.dedup();
        self.store.upsert_conversation(&Conversation {
            id: conv.into(),
            kind: ConvKind::Group,
            name: inv.name,
            owner: inv.owner,
            members: members.clone(),
        })?;
        self.fire(SocialEvent::ConversationsChanged);
        self.send_to(inv.from, &Frame::GroupMembers { conv: conv.into(), members }).await
    }

    /// Só o dono remove. O removido recebe a lista sem ele e apaga o grupo.
    pub async fn remove_from_group(&self, conv: &str, node: &str) -> Result<(), SocialError> {
        let mut c = self.group(conv)?;
        if c.owner.as_deref() != Some(self.node_id().as_str()) || node == self.node_id() {
            return Err(SocialError::NotOwner);
        }
        c.members.retain(|m| m != node);
        self.store.upsert_conversation(&c)?;
        self.fire(SocialEvent::ConversationsChanged);
        let f = Frame::GroupMembers { conv: conv.into(), members: c.members };
        let mut to = self.others_in(conv);
        to.extend(parse_id(node).ok());
        for p in to {
            let _ = self.send_to(p, &f).await;
        }
        Ok(())
    }

    pub async fn leave_group(&self, conv: &str) -> Result<(), SocialError> {
        self.group(conv)?;
        for p in self.others_in(conv) {
            let _ = self.send_to(p, &Frame::GroupLeave { conv: conv.into() }).await;
        }
        self.store.delete_conversation(conv)?;
        self.fire(SocialEvent::ConversationsChanged);
        Ok(())
    }

    /// Um grupo em que estou.
    fn group(&self, conv: &str) -> Result<Conversation, SocialError> {
        let me = self.node_id();
        self.store
            .conversation(conv)?
            .filter(|c| c.kind == ConvKind::Group && c.members.contains(&me))
            .ok_or(SocialError::NotFound)
    }

    /// Lista nova vinda de um membro: a do dono vale inteira; um outro só anuncia a si mesmo (um par alterado não
    /// põe um id estranho no grupo).
    async fn on_group_members(&self, peer: EndpointId, conv: String, mut members: Vec<String>) -> Result<(), SocialError> {
        let Some(mut c) = self.store.conversation(&conv)?.filter(|c| c.kind == ConvKind::Group) else {
            return Ok(());
        };
        let from = peer.to_string();
        let invited = self.state.lock().unwrap_or_else(|e| e.into_inner()).sent_invites.remove(&(conv.clone(), peer));
        if !c.members.contains(&from) && !invited {
            return Ok(());
        }
        members.sort();
        members.dedup();
        let mut new = if c.owner.as_deref() == Some(from.as_str()) {
            members.clone()
        } else {
            c.members.iter().cloned().chain([from.clone()]).collect()
        };
        new.sort();
        new.dedup();
        if new.len() > MAX_GROUP {
            let f = Frame::GroupMembers { conv: conv.clone(), members: c.members };
            let _ = self.send_to(peer, &f).await;
            return Ok(());
        }
        if !new.contains(&self.node_id()) {
            self.store.delete_conversation(&conv)?;
            self.fire(SocialEvent::ConversationsChanged);
            return Ok(());
        }
        let changed = new != c.members;
        if changed {
            c.members = new.clone();
            self.store.upsert_conversation(&c)?;
            self.fire(SocialEvent::ConversationsChanged);
        }
        // Espalha a lista que vale a quem ainda não a tem.
        let f = Frame::GroupMembers { conv: conv.clone(), members: new.clone() };
        for p in self.others_in(&conv) {
            let send = if p == peer { members != new } else { changed };
            if send {
                let _ = self.send_to(p, &f).await;
            }
        }
        Ok(())
    }

    // ---------- Mensagens ----------

    /// Grava e manda a mensagem a cada membro; quem está offline fica na fila.
    pub async fn send_text(self: &Arc<Self>, conv: &str, text: &str) -> Result<Message, SocialError> {
        if text.chars().count() > MAX_TEXT {
            return Err(SocialError::TooLong);
        }
        self.send_message(conv, text.to_string(), MsgKind::Text).await
    }

    pub(crate) async fn send_message(self: &Arc<Self>, conv: &str, text: String, kind: MsgKind) -> Result<Message, SocialError> {
        if !self.is_member(conv, &self.node.id()) {
            return Err(SocialError::NotFriend);
        }
        let m = Message { id: new_msg_id(&self.node_id()), conv: conv.into(), author: self.node_id(), text, at: self.clock.now(), kind };
        let others = self.others_in(conv);
        let rcpt: Vec<_> = others.iter().map(|p| (p.to_string(), Delivery::Queued)).collect();
        self.store.insert_message(&m, &rcpt)?;
        self.fire(SocialEvent::Message { conv: m.conv.clone(), id: m.id.clone(), author: m.author.clone() });
        self.deliver(others).await;
        Ok(m)
    }

    /// Tudo entra na fila e sai por ela: a ordem por pessoa fica a do banco.
    async fn deliver(self: &Arc<Self>, to: Vec<EndpointId>) {
        for p in to {
            if self.node.is_connected(&p) {
                self.flush_queue(p).await;
            } else {
                self.flush_later(p);
            }
        }
    }

    // ---------- Convites do Prisma ----------

    pub fn set_prisma(&self, p: Arc<dyn PrismaInvites>) {
        *self.prisma.lock().unwrap_or_else(|e| e.into_inner()) = Some(p);
    }

    fn prisma_failed(&self, why: String) -> SocialError {
        self.fire(SocialEvent::Error { code: "prisma_invite".into() });
        SocialError::Net(format!("prisma: {why}"))
    }

    /// Compartilha um arquivo/pasta P2P (via Prisma) na conversa.
    pub async fn send_file_share(self: &Arc<Self>, conv: &str, file: FileOfferBody) -> Result<Message, SocialError> {
        self.send_message(conv, String::new(), MsgKind::FileShare { file }).await
    }

    /// Envia um pedido para assistir ou jogar junto com um amigo (abre aviso no overlay dele).
    pub async fn request_stream(&self, peer_node: &str, mode: ShareAccess, game: Option<String>) -> Result<String, SocialError> {
        let peer = parse_id(peer_node)?;
        if !self.store.friend(peer_node)?.is_some_and(|f| f.state == FriendState::Friend) {
            return Err(SocialError::NotFriend);
        }
        let req_id = new_msg_id(&self.node_id());
        self.send_to(peer, &Frame::StreamRequest { id: req_id.clone(), mode, game }).await?;
        Ok(req_id)
    }

    /// Responde a um pedido de assistir/jogar junto recebido no overlay.
    pub async fn reply_stream_request(
        &self,
        peer_node: &str,
        req_id: &str,
        accepted: bool,
        mode: Option<ShareAccess>,
        link: Option<String>,
        game: Option<String>,
    ) -> Result<(), SocialError> {
        let peer = parse_id(peer_node)?;
        if !self.store.friend(peer_node)?.is_some_and(|f| f.state == FriendState::Friend) {
            return Err(SocialError::NotFriend);
        }
        self.send_to(
            peer,
            &Frame::StreamRequestReply {
                id: req_id.to_string(),
                accepted,
                mode,
                link,
                game,
            },
        )
        .await
    }

    /// Sem jogo: pede o link e manda o cartão. Com jogo (nome, exe): arma o convite e deixa
    /// um cartão "Preparando convite…" só aqui, até o link chegar.
    pub async fn invite_prisma(self: &Arc<Self>, conv: &str, game: Option<(String, String)>, mode: ShareAccess) -> Result<(), SocialError> {
        if !self.is_member(conv, &self.node.id()) {
            return Err(SocialError::NotFound);
        }
        let Some(prisma) = self.prisma.lock().unwrap_or_else(|e| e.into_inner()).clone() else {
            return Err(self.prisma_failed("não instalado".into()));
        };
        match game {
            None => {
                let link = prisma.invite_now(mode).await.map_err(|e| self.prisma_failed(e))?;
                self.send_message(conv, String::new(), MsgKind::Invite { link, game: None, mode: Some(mode) }).await?;
            }
            Some((name, exe)) => {
                prisma.arm_for_game(&exe, mode).await.map_err(|e| self.prisma_failed(e))?;
                let me = self.node_id();
                let m = Message {
                    id: new_msg_id(&me),
                    conv: conv.into(),
                    author: me,
                    text: String::new(),
                    at: self.clock.now(),
                    kind: MsgKind::Invite { link: String::new(), game: Some(name), mode: Some(mode) },
                };
                self.store.insert_message(&m, &[])?;
                self.state.lock().unwrap_or_else(|e| e.into_inner()).pending_invites.push((exe, m.conv.clone(), m.id.clone(), m.at));
                self.fire(SocialEvent::Message { conv: m.conv, id: m.id, author: m.author });
            }
        }
        Ok(())
    }

    /// Descarta convites locais ainda sem link (p. ex. ao cancelar ou trocar de jogo), mantendo `keep_game` se dado.
    pub fn cancel_pending_invites(&self, keep_game: Option<&str>) {
        let dropped: Vec<_> = {
            let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            let (keep, drop) = std::mem::take(&mut st.pending_invites)
                .into_iter()
                .partition(|(g, ..)| keep_game == Some(g.as_str()));
            st.pending_invites = keep;
            drop
        };
        for (_, conv, msg_id, _) in dropped {
            let _ = self.store.delete_message(&msg_id);
            self.fire(SocialEvent::InviteCanceled { conv, msg_id });
        }
    }

    /// O link do convite do jogo `game` chegou: os cartões locais desse jogo ganham o link e saem para a conversa.
    pub async fn invite_link_arrived(self: &Arc<Self>, game: &str, link: String) {
        let now = self.clock.now();
        let ready: Vec<_> = {
            let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            // Passado o prazo, o Tauri desistiu de esperar o link: o cartão não sai mais.
            st.pending_invites.retain(|(.., at)| now - at <= INVITE_WAIT);
            let (ready, rest) = std::mem::take(&mut st.pending_invites).into_iter().partition(|(g, ..)| g == game);
            st.pending_invites = rest;
            ready
        };
        for (_, conv, msg_id, _) in ready {
            let others = self.others_in(&conv);
            let peers: Vec<String> = others.iter().map(|p| p.to_string()).collect();
            if self.store.attach_invite(&msg_id, &link, &peers).is_err() {
                continue;
            }
            self.fire(SocialEvent::InviteReady { conv, msg_id });
            self.deliver(others).await;
        }
    }

    pub fn messages(
        &self,
        conv: &str,
        before: Option<i64>,
        limit: usize,
    ) -> Result<Vec<MessageRow>, SocialError> {
        Ok(self.store.messages(conv, before, limit)?)
    }
}

/// Fila de cada pessoa: cheia, o excesso cai (o que importa volta: `Msg` sem `Ack` é reenviada).
const PEER_QUEUE: usize = 256;
/// Ritmo por pessoa: rajada de até `PEER_BURST` quadros, depois `PEER_RATE` por segundo.
pub(crate) const PEER_BURST: f64 = 120.0;
const PEER_RATE: f64 = 10.0;
/// Sem quadros por esse tempo, o trabalhador da pessoa acaba (desconhecidos não acumulam).
const PEER_IDLE: Duration = Duration::from_secs(120);

/// Um trabalhador por pessoa: a ordem de cada uma fica, e quem espera a rede (até 10 s por envio) não segura os
/// quadros dos outros, como o sinal de vida da voz. `handle` devolve false quando o serviço acabou.
pub(crate) async fn per_peer<F, Fut>(mut rx: mpsc::Receiver<(EndpointId, Frame)>, handle: F)
where
    F: Fn(EndpointId, Frame) -> Fut + Clone + Send + 'static,
    Fut: std::future::Future<Output = bool> + Send + 'static,
{
    let mut workers: HashMap<EndpointId, mpsc::Sender<Frame>> = HashMap::new();
    while let Some((peer, frame)) = rx.recv().await {
        workers.retain(|_, tx| !tx.is_closed());
        let tx = workers.entry(peer).or_insert_with(|| {
            let (tx, mut rx) = mpsc::channel(PEER_QUEUE);
            let handle = handle.clone();
            tokio::spawn(async move {
                let mut bucket = Bucket::new(PEER_BURST, PEER_RATE);
                // shortcut: um quadro que chega no instante em que o ocioso acaba se perde; reenvio cobre.
                while let Ok(Some(f)) = tokio::time::timeout(PEER_IDLE, rx.recv()).await {
                    if !bucket.take() {
                        continue;
                    }
                    if !handle(peer, f).await {
                        break;
                    }
                }
            });
            tx
        });
        let _ = tx.try_send(frame);
    }
}

/// Convite do Prisma: só as duas formas que ele cria (`prisma://parear/CODIGO` e a página
/// `https://prismashare.github.io/c/#CODIGO`), com um código curto de letras, números e hífen.
/// O texto veio de outra pessoa e vai para o Windows abrir.
pub fn is_invite_link(link: &str) -> bool {
    let code = ["prisma://parear/", "https://prismashare.github.io/c/#"]
        .iter()
        .find_map(|p| link.strip_prefix(p));
    code.is_some_and(|c| (1..=16).contains(&c.len()) && c.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '-'))
}

/// Id que vem da rede (mensagem, conversa): curto, letras, números e hífen. Os nossos têm 32 a 64.
fn clean_id(s: &str) -> bool {
    (1..=128).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

fn clean_name(s: &str) -> String {
    s.trim().chars().filter(|c| !c.is_control()).take(32).collect()
}

pub(crate) fn parse_id(node: &str) -> Result<EndpointId, SocialError> {
    node.parse().map_err(|_| SocialError::NotFriend)
}

fn has_vpn_addr(addr: &EndpointAddr) -> bool {
    addr.ip_addrs().any(|sa| matches!(crate::route::Via::ip(sa.ip(), None), crate::route::Via::Vpn(_)))
}

fn msg_frame(m: &Message) -> Frame {
    let (invite, file) = match &m.kind {
        MsgKind::Invite { link, game, mode } => (Some(InviteBody { link: link.clone(), game: game.clone(), mode: *mode }), None),
        MsgKind::FileShare { file } => (None, Some(file.clone())),
        MsgKind::Text => (None, None),
    };
    Frame::Msg { id: m.id.clone(), conv: m.conv.clone(), at: m.at, text: m.text.clone(), invite, file }
}

/// Id único da mensagem: meu nó + hora fina + contador (não precisa ser secreto).
fn new_msg_id(me: &str) -> String {
    use std::sync::atomic::{AtomicU64, Ordering};
    static N: AtomicU64 = AtomicU64::new(0);
    let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos();
    let mut h = blake3::Hasher::new();
    h.update(me.as_bytes());
    h.update(&nanos.to_le_bytes());
    h.update(&N.fetch_add(1, Ordering::Relaxed).to_le_bytes());
    h.finalize().to_hex()[..32].to_string()
}
