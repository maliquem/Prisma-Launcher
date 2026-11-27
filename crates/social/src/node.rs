//! O nó iroh da parte social: uma conexão por amigo, um stream unidirecional por quadro, e um
//! `Gate` que decide, quadro a quadro, o que entra.

use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use iroh::endpoint::{Connection, QuicTransportConfig, presets};
use iroh::{Endpoint, EndpointAddr, EndpointId, RelayMode, SecretKey, TransportAddr};
use tokio::sync::mpsc;
use url::Url;

use crate::SocialError;
use crate::proto::{ALPN, Frame, read_frame, write_frame};
use crate::route::{self, Picker};

const CONNECT_WAIT: Duration = Duration::from_secs(10);
const READ_WAIT: Duration = Duration::from_secs(10);
/// Quem me liga manda logo um quadro; calado até aqui, a conexão fecha (estranho segurando vaga).
const FIRST_WAIT: Duration = if cfg!(test) { Duration::from_secs(1) } else { Duration::from_secs(10) };
/// Teto de conexões que chegam abertas ao mesmo tempo (amigos + desconhecidos esperando o primeiro quadro).
const MAX_INBOUND: usize = 256;
/// Quanto um quadro espera o caminho sair de uma rede bloqueada (o direto leva uns segundos).
const GATE_WAIT: Duration = if cfg!(test) { Duration::from_secs(3) } else { Duration::from_secs(10) };

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub enum RelayChoice {
    /// Os relés públicos da n0 (padrão).
    #[default]
    N0,
    /// Um relé próprio; todo o grupo de amigos precisa usar o mesmo.
    Custom(Url),
    /// Sem relé nem descoberta: só para testes locais.
    Disabled,
}

pub struct NodeConfig {
    pub secret: SecretKey,
    pub relay: RelayChoice,
    /// Redes bloqueadas (chaves de [`route`]): nenhum quadro nem voz passa por elas.
    pub nets_off: Vec<String>,
}

/// Ritmo de quadros por conexão, antes do filtro (que consulta o banco): rajada de `CONN_BURST`, depois
/// `CONN_RATE` por segundo; estourou, a conexão fecha. Acima do ritmo por pessoa do serviço, que é quem descarta.
pub(crate) const CONN_BURST: f64 = 240.0;
const CONN_RATE: f64 = 20.0;

/// Decide se um quadro de `peer` entra. Quadro barrado é descartado; se for o primeiro da
/// conexão, ou se `peer` é um estranho, ela fecha.
pub trait Gate: Send + Sync {
    fn allow(&self, peer: &EndpointId, frame: &Frame) -> bool;
    /// Sem amizade nem pedido meu esperando resposta: qualquer quadro barrado fecha a conexão.
    fn stranger(&self, _peer: &EndpointId) -> bool {
        true
    }
}

/// Balde de fichas: `cap` de rajada, `rate` fichas por segundo.
pub(crate) struct Bucket {
    tokens: f64,
    cap: f64,
    rate: f64,
    last: tokio::time::Instant,
}

impl Bucket {
    pub(crate) fn new(cap: f64, rate: f64) -> Bucket {
        Bucket { tokens: cap, cap, rate, last: tokio::time::Instant::now() }
    }

    /// Gasta uma ficha; `false` se acabaram.
    pub(crate) fn take(&mut self) -> bool {
        let now = tokio::time::Instant::now();
        self.tokens = (self.tokens + now.duration_since(self.last).as_secs_f64() * self.rate).min(self.cap);
        self.last = now;
        if self.tokens < 1.0 {
            return false;
        }
        self.tokens -= 1.0;
        true
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PathKind {
    Direct,
    Relay,
}

type Slot = Arc<tokio::sync::Mutex<Option<Connection>>>;
/// Quem recebe os datagramas (a voz). Sem ninguém, eles são descartados.
pub type DatagramSink = Arc<dyn Fn(EndpointId, &[u8]) + Send + Sync>;

struct Inner {
    ep: Endpoint,
    gate: Arc<dyn Gate>,
    picker: Arc<Picker>,
    inbox: mpsc::Sender<(EndpointId, Frame)>,
    conns: Mutex<HashMap<EndpointId, Slot>>,
    /// A última conexão aberta com cada amigo, para ler sem esperar um envio em andamento.
    live: Mutex<HashMap<EndpointId, Connection>>,
    #[cfg(test)]
    opened: AtomicUsize,
    inbound: AtomicUsize,
    dgram_sink: Mutex<Option<DatagramSink>>,
    #[cfg(test)]
    dgram_sent: AtomicUsize,
    #[cfg(test)]
    dgram_recv: AtomicUsize,
}

#[derive(Clone)]
pub struct Node {
    inner: Arc<Inner>,
}

impl Node {
    pub async fn start(
        cfg: NodeConfig,
        gate: Arc<dyn Gate>,
        inbox: mpsc::Sender<(EndpointId, Frame)>,
    ) -> Result<Node, SocialError> {
        let transport = QuicTransportConfig::builder().keep_alive_interval(Duration::from_secs(5)).build();
        let b = match &cfg.relay {
            RelayChoice::N0 => Endpoint::builder(presets::N0),
            RelayChoice::Custom(u) => Endpoint::builder(presets::N0).relay_mode(RelayMode::Custom(
                iroh::RelayUrl::from(u.clone()).into(),
            )),
            RelayChoice::Disabled => Endpoint::builder(presets::Minimal).relay_mode(RelayMode::Disabled),
        };
        let picker = Picker::new(route::clean_deny(&cfg.nets_off));
        let ep = b
            .path_selector(picker.clone())
            .secret_key(cfg.secret)
            .alpns(vec![ALPN.to_vec()])
            .transport_config(transport)
            .bind()
            .await
            .map_err(|e| SocialError::Net(e.to_string()))?;
        let inner = Arc::new(Inner {
            ep,
            gate,
            picker,
            inbox,
            conns: Mutex::default(),
            live: Mutex::default(),
            #[cfg(test)]
            opened: AtomicUsize::new(0),
            inbound: AtomicUsize::new(0),
            dgram_sink: Mutex::default(),
            #[cfg(test)]
            dgram_sent: AtomicUsize::new(0),
            #[cfg(test)]
            dgram_recv: AtomicUsize::new(0),
        });
        let accept = inner.clone();
        tokio::spawn(async move {
            while let Some(incoming) = accept.ep.accept().await {
                if accept.inbound.load(Ordering::Relaxed) >= MAX_INBOUND {
                    incoming.refuse();
                    continue;
                }
                accept.inbound.fetch_add(1, Ordering::Relaxed);
                let me = accept.clone();
                tokio::spawn(async move {
                    let Ok(conn) = async { incoming.accept()?.await.map_err(Into::into) }
                        .await
                        .map_err(|e: Box<dyn std::error::Error + Send + Sync>| tracing::debug!("conexão recusada: {e}"))
                    else {
                        me.inbound.fetch_sub(1, Ordering::Relaxed);
                        return;
                    };
                    let peer = conn.remote_id();
                    *me.slot(peer).lock().await = Some(conn.clone());
                    me.adopt(peer, &conn);
                    me.clone().read_loop(peer, conn, Some(FIRST_WAIT)).await;
                    me.inbound.fetch_sub(1, Ordering::Relaxed);
                });
            }
        });
        Ok(Node { inner })
    }

    pub fn id(&self) -> EndpointId {
        self.inner.ep.id()
    }

    pub fn addr(&self) -> EndpointAddr {
        self.inner.ep.addr()
    }

    /// Espera o endereço ter relé ou IP, para o convite levar um endereço que funcione.
    pub async fn online(&self, wait: Duration) {
        let _ = tokio::time::timeout(wait, self.inner.ep.online()).await;
    }

    /// Manda um quadro, reusando a conexão aberta com o amigo (ou abrindo uma).
    pub async fn send(&self, to: &EndpointAddr, f: &Frame) -> Result<(), SocialError> {
        let slot = self.inner.slot(to.id);
        let mut guard = slot.lock().await;
        for attempt in 0..2 {
            let conn = match guard.as_ref().filter(|c| c.close_reason().is_none()) {
                Some(c) => c.clone(),
                None => {
                    let c = tokio::time::timeout(CONNECT_WAIT, self.inner.ep.connect(to.clone(), ALPN))
                        .await
                        .map_err(|_| SocialError::Net("sem resposta".into()))?
                        .map_err(|e| SocialError::Net(e.to_string()))?;
                    #[cfg(test)]
                    self.inner.opened.fetch_add(1, Ordering::Relaxed);
                    *guard = Some(c.clone());
                    self.inner.adopt(to.id, &c);
                    let me = self.inner.clone();
                    let (peer, rc) = (to.id, c.clone());
                    tokio::spawn(async move { me.read_loop(peer, rc, None).await });
                    c
                }
            };
            // Rede bloqueada (minha ou dele) e nenhuma outra apareceu: o quadro não sai por ela.
            if !route::gate(&conn, &self.inner.picker.deny_for(Some(&to.id)), GATE_WAIT).await {
                conn.close(route::CLOSE_NET.into(), b"rede fora");
                *guard = None;
                return Err(SocialError::Net("sem caminho por uma rede liberada".into()));
            }
            // Par que segura a conexão e não aceita streams não prende o slot (e quem envia) para sempre.
            let Ok(sent) = tokio::time::timeout(READ_WAIT, send_on(&conn, f)).await else {
                conn.close(1u32.into(), b"lento");
                *guard = None;
                return Err(SocialError::Net("sem resposta".into()));
            };
            match sent {
                Ok(()) => return Ok(()),
                // A conexão guardada morreu sem a gente saber: abre outra uma vez.
                Err(e) if attempt == 0 => {
                    tracing::debug!("conexão velha com {}: {e}", to.id.fmt_short());
                    *guard = None;
                }
                Err(e) => return Err(e),
            }
        }
        unreachable!()
    }

    pub fn is_connected(&self, peer: &EndpointId) -> bool {
        self.conn(peer).is_some()
    }

    /// O caminho escolhido agora e a latência dele.
    pub fn path(&self, peer: &EndpointId) -> Option<(PathKind, Duration)> {
        let conn = self.conn(peer)?;
        conn.paths().iter().find(|p| p.is_selected()).map(|p| {
            let kind = match p.remote_addr() {
                TransportAddr::Relay(_) => PathKind::Relay,
                _ => PathKind::Direct,
            };
            (kind, p.rtt())
        })
    }

    /// A conexão viva com o amigo, se houver (a voz manda datagramas por ela).
    pub fn conn(&self, peer: &EndpointId) -> Option<Connection> {
        self.inner.live.lock().unwrap().get(peer).filter(|c| c.close_reason().is_none()).cloned()
    }

    pub fn disconnect(&self, peer: &EndpointId) {
        if let Some(c) = self.conn(peer) {
            c.close(0u32.into(), b"tchau");
        }
        self.inner.live.lock().unwrap().remove(peer);
    }

    /// Troca as minhas redes bloqueadas; vale já nas conexões abertas.
    pub fn set_nets_off(&self, v: &[String]) {
        let before = self.deny_now(None);
        self.inner.picker.set_mine(route::clean_deny(v));
        self.drop_off_net(before);
    }

    pub fn nets_off(&self) -> Vec<String> {
        self.inner.picker.mine()
    }

    /// As redes que o amigo bloqueou (da presença dele): o caminho com ele também as evita.
    pub fn set_peer_nets_off(&self, peer: EndpointId, v: &[String]) {
        let before = self.deny_now(Some(&peer));
        self.inner.picker.set_peer(peer, route::clean_deny(v));
        self.drop_off_net(before);
    }

    /// As conexões vivas (todas ou só a do amigo), com as redes que valiam nelas até agora.
    fn deny_now(&self, only: Option<&EndpointId>) -> Vec<(EndpointId, Connection, Vec<String>)> {
        let live = self.inner.live.lock().unwrap();
        let mine = live.iter().filter(|(p, _)| only.is_none_or(|o| o == *p));
        mine.map(|(p, c)| (*p, c.clone(), self.inner.picker.deny_for(Some(p)))).collect()
    }

    /// Depois de trocar uma lista: o iroh só reescolhe o caminho quando um abre ou cai, então fecha a
    /// conexão que ficou numa rede bloqueada, ou que está no relé quando uma rede foi liberada. O
    /// próximo envio abre outra pelo caminho certo.
    fn drop_off_net(&self, before: Vec<(EndpointId, Connection, Vec<String>)>) {
        for (peer, conn, old) in before {
            let now = self.inner.picker.deny_for(Some(&peer));
            if route::off_net(&conn, &now) || (route::freed(&old, &now) && route::on_relay(&conn)) {
                conn.close(route::CLOSE_NET.into(), b"rede fora");
            }
        }
    }

    /// As redes que valem com o amigo: as minhas e as dele (para os testes).
    #[cfg(test)]
    pub(crate) fn deny_with(&self, peer: &EndpointId) -> Vec<String> {
        self.inner.picker.deny_for(Some(peer))
    }

    /// Quantas entradas os mapas por par têm (para os testes).
    #[cfg(test)]
    pub(crate) fn tracked(&self) -> (usize, usize) {
        (self.inner.conns.lock().unwrap().len(), self.inner.live.lock().unwrap().len())
    }

    /// Quantas conexões este nó abriu (para os testes conferirem o reuso).
    #[cfg(test)]
    pub(crate) fn opened(&self) -> usize {
        self.inner.opened.load(Ordering::Relaxed)
    }

    /// Liga (ou desliga, com `None`) quem recebe os datagramas.
    pub fn on_datagram(&self, sink: Option<DatagramSink>) {
        *self.inner.dgram_sink.lock().unwrap() = sink;
    }

    /// Manda um datagrama pela conexão viva com o amigo; sem conexão, não manda.
    pub fn send_datagram(&self, peer: &EndpointId, data: Vec<u8>) -> bool {
        let Some(c) = self.conn(peer) else { return false };
        let ok = c.send_datagram(data.into()).is_ok();
        #[cfg(test)]
        if ok {
            self.inner.dgram_sent.fetch_add(1, Ordering::Relaxed);
        }
        ok
    }

    /// Datagramas (enviados, recebidos), para os testes.
    #[cfg(all(test, feature = "voz"))]
    pub(crate) fn datagrams(&self) -> (usize, usize) {
        (self.inner.dgram_sent.load(Ordering::Relaxed), self.inner.dgram_recv.load(Ordering::Relaxed))
    }

    pub async fn shutdown(&self) {
        self.inner.ep.close().await;
    }
}

async fn send_on(conn: &Connection, f: &Frame) -> Result<(), SocialError> {
    let mut s = conn.open_uni().await.map_err(|e| SocialError::Net(e.to_string()))?;
    write_frame(&mut s, f).await?;
    s.finish().map_err(|e| SocialError::Net(e.to_string()))
}

impl Inner {
    fn slot(&self, peer: EndpointId) -> Slot {
        self.conns.lock().unwrap().entry(peer).or_default().clone()
    }

    /// Guarda a conexão nova como a viva e liga a voz e a vigia das redes nela. A velha do mesmo lado (o par religou, ou a gente) fecha; a do outro
    /// lado fica, porque na ligação simultânea os dois lados fechariam uma conexão diferente cada.
    fn adopt(self: &Arc<Self>, peer: EndpointId, conn: &Connection) {
        let old = self.live.lock().unwrap().insert(peer, conn.clone());
        if let Some(old) = old.filter(|o| o.stable_id() != conn.stable_id() && o.side() == conn.side()) {
            old.close(0u32.into(), b"trocada");
        }
        self.clone().spawn_datagrams(peer, conn.clone());
        let picker = self.picker.clone();
        tokio::spawn(route::guard(conn.clone(), move || picker.deny_for(Some(&peer))));
    }

    /// A conexão acabou: tira dos mapas o que ainda aponta para ela (desconhecidos não acumulam).
    fn forget(&self, peer: EndpointId, conn: &Connection) {
        let same = |c: &Connection| c.stable_id() == conn.stable_id();
        let mut live = self.live.lock().unwrap();
        if live.get(&peer).is_some_and(same) {
            live.remove(&peer);
        }
        drop(live);
        let mut conns = self.conns.lock().unwrap();
        // Slot ocupado é um envio em andamento: fica, e ele mesmo troca a conexão.
        let idle = conns.get(&peer).is_some_and(|s| s.try_lock().is_ok_and(|g| g.as_ref().is_none_or(same)));
        if idle {
            conns.remove(&peer);
        }
    }

    fn spawn_datagrams(self: Arc<Self>, peer: EndpointId, conn: Connection) {
        tokio::spawn(async move {
            while let Ok(d) = conn.read_datagram().await {
                #[cfg(test)]
                self.dgram_recv.fetch_add(1, Ordering::Relaxed);
                let sink = self.dgram_sink.lock().unwrap().clone();
                if let Some(f) = sink {
                    f(peer, &d);
                }
            }
        });
    }

    /// `first_wait`: prazo para o primeiro quadro aceito, nas conexões que chegam.
    async fn read_loop(self: Arc<Self>, peer: EndpointId, conn: Connection, first_wait: Option<Duration>) {
        self.read_frames(peer, &conn, first_wait).await;
        self.forget(peer, &conn);
    }

    async fn read_frames(&self, peer: EndpointId, conn: &Connection, first_wait: Option<Duration>) {
        let mut first = true;
        let mut bucket = Bucket::new(CONN_BURST, CONN_RATE);
        let deadline = first_wait.map(|w| tokio::time::Instant::now() + w);
        loop {
            let next = match deadline.filter(|_| first) {
                Some(d) => match tokio::time::timeout_at(d, conn.accept_uni()).await {
                    Ok(r) => r,
                    Err(_) => {
                        conn.close(1u32.into(), b"calado");
                        return;
                    }
                },
                None => conn.accept_uni().await,
            };
            let Ok(mut r) = next else { break };
            if !bucket.take() {
                tracing::warn!("quadros demais de {}", peer.fmt_short());
                conn.close(1u32.into(), b"rapido");
                return;
            }
            let frame = match tokio::time::timeout(READ_WAIT, read_frame(&mut r)).await {
                Ok(Ok(Some(f))) => f,
                Ok(Ok(None)) => continue,
                Ok(Err(e)) => {
                    tracing::warn!("quadro inválido de {}: {e}", peer.fmt_short());
                    continue;
                }
                Err(_) => continue,
            };
            if !self.gate.allow(&peer, &frame) {
                tracing::warn!("quadro barrado de {}", peer.fmt_short());
                // Pedido meu esperando resposta fica: um quadro dele pode chegar antes do aceite que muda o estado.
                if first || self.gate.stranger(&peer) {
                    conn.close(1u32.into(), b"recusado");
                    return;
                }
                continue;
            }
            // O meu caminho com o amigo está numa rede que eu bloqueei: o quadro só entra se ele sair
            // dela. Por onde o amigo manda (versão antiga, ou que ainda não sabe) a vigia confere.
            if !route::gate(conn, &self.picker.mine(), GATE_WAIT).await {
                conn.close(route::CLOSE_NET.into(), b"rede fora");
                return;
            }
            first = false;
            if self.inbox.send((peer, frame)).await.is_err() {
                return;
            }
        }
    }
}
