use std::collections::HashSet;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use iroh::{EndpointId, SecretKey};
use tokio::sync::mpsc;

use crate::node::{Gate, Node, NodeConfig, RelayChoice};
use crate::proto::Frame;

/// Deixa entrar só quem está na lista.
#[derive(Default)]
pub struct ListGate(pub Mutex<HashSet<EndpointId>>);

impl Gate for ListGate {
    fn allow(&self, peer: &EndpointId, _: &Frame) -> bool {
        self.0.lock().unwrap().contains(peer)
    }
}

pub async fn node(gate: Arc<dyn Gate>) -> (Node, mpsc::Receiver<(EndpointId, Frame)>) {
    let (tx, rx) = mpsc::channel(64);
    let cfg = NodeConfig { secret: SecretKey::generate(), relay: RelayChoice::Disabled, nets_off: Vec::new() };
    (Node::start(cfg, gate, tx).await.unwrap(), rx)
}

fn typing() -> Frame {
    Frame::Typing { conv: "c".into() }
}

#[tokio::test(flavor = "multi_thread")]
async fn friend_frame_arrives() {
    let gb = Arc::new(ListGate::default());
    let (a, _ra) = node(Arc::new(ListGate::default())).await;
    let (b, mut rb) = node(gb.clone()).await;
    gb.0.lock().unwrap().insert(a.id());
    a.send(&b.addr(), &typing()).await.unwrap();
    let (from, f) = tokio::time::timeout(Duration::from_secs(5), rb.recv()).await.unwrap().unwrap();
    assert_eq!((from, f), (a.id(), typing()));
    assert!(a.is_connected(&b.id()));
}

#[tokio::test(flavor = "multi_thread")]
async fn stranger_is_refused() {
    let (a, _ra) = node(Arc::new(ListGate::default())).await;
    let (b, mut rb) = node(Arc::new(ListGate::default())).await;
    a.send(&b.addr(), &typing()).await.unwrap();
    let closed = async {
        while a.is_connected(&b.id()) {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(2), closed).await.expect("a conexão do estranho fecha");
    assert!(rb.try_recv().is_err(), "nada chega ao inbox");
}

/// Deixa entrar só o pedido de amizade; `known` diz se quem manda tem um pedido em andamento.
struct AskGate {
    known: bool,
}

impl Gate for AskGate {
    fn allow(&self, _: &EndpointId, f: &Frame) -> bool {
        matches!(f, Frame::FriendRequest { .. })
    }
    fn stranger(&self, _: &EndpointId) -> bool {
        !self.known
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn stranger_closes_on_any_barred_frame() {
    for known in [false, true] {
        let (a, _ra) = node(Arc::new(ListGate::default())).await;
        let (b, mut rb) = node(Arc::new(AskGate { known })).await;
        a.send(&b.addr(), &Frame::FriendRequest { name: "Ana".into(), relay: None }).await.unwrap();
        tokio::time::timeout(Duration::from_secs(5), rb.recv()).await.unwrap().unwrap();
        a.send(&b.addr(), &typing()).await.unwrap();
        tokio::time::sleep(Duration::from_millis(500)).await;
        assert_eq!(a.is_connected(&b.id()), known, "estranho cai no segundo quadro barrado; pedido meu esperando fica");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn flood_closes_connection() {
    let gb = Arc::new(ListGate::default());
    let (a, _ra) = node(Arc::new(ListGate::default())).await;
    let (b, mut rb) = node(gb.clone()).await;
    gb.0.lock().unwrap().insert(a.id());
    tokio::spawn(async move { while rb.recv().await.is_some() {} });
    for _ in 0..crate::node::CONN_BURST as usize + 150 {
        let _ = a.send(&b.addr(), &typing()).await;
    }
    assert!(a.opened() >= 2, "B fechou a conexão da enxurrada e A teve que abrir outra");
}

#[tokio::test(flavor = "multi_thread")]
async fn refused_stranger_leaves_no_entries() {
    let (a, _ra) = node(Arc::new(ListGate::default())).await;
    let (b, _rb) = node(Arc::new(ListGate::default())).await;
    a.send(&b.addr(), &typing()).await.unwrap();
    let gone = async {
        while b.tracked() != (0, 0) {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(3), gone).await.expect("os mapas de B esquecem o estranho");
}

#[tokio::test(flavor = "multi_thread")]
async fn silent_stranger_is_dropped() {
    let (b, _rb) = node(Arc::new(ListGate::default())).await;
    let ep = iroh::Endpoint::builder(iroh::endpoint::presets::Minimal)
        .relay_mode(iroh::RelayMode::Disabled)
        .bind()
        .await
        .unwrap();
    let conn = ep.connect(b.addr(), crate::proto::ALPN).await.unwrap();
    // Não manda nada: o outro lado fecha depois do prazo do primeiro quadro (1 s nos testes).
    tokio::time::timeout(Duration::from_secs(5), conn.closed()).await.expect("a conexão calada fecha");
}

#[tokio::test(flavor = "multi_thread")]
async fn send_reuses_connection() {
    let gb = Arc::new(ListGate::default());
    let (a, _ra) = node(Arc::new(ListGate::default())).await;
    let (b, mut rb) = node(gb.clone()).await;
    gb.0.lock().unwrap().insert(a.id());
    for _ in 0..3 {
        a.send(&b.addr(), &typing()).await.unwrap();
    }
    for _ in 0..3 {
        tokio::time::timeout(Duration::from_secs(5), rb.recv()).await.unwrap().unwrap();
    }
    assert_eq!(a.opened(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn reply_uses_incoming_connection() {
    let ga = Arc::new(ListGate::default());
    let gb = Arc::new(ListGate::default());
    let (a, mut ra) = node(ga.clone()).await;
    let (b, mut rb) = node(gb.clone()).await;
    ga.0.lock().unwrap().insert(b.id());
    gb.0.lock().unwrap().insert(a.id());
    a.send(&b.addr(), &typing()).await.unwrap();
    tokio::time::timeout(Duration::from_secs(5), rb.recv()).await.unwrap().unwrap();
    b.send(&a.addr(), &typing()).await.unwrap();
    tokio::time::timeout(Duration::from_secs(5), ra.recv()).await.unwrap().unwrap();
    assert_eq!(b.opened(), 0, "B responde pela conexão que A abriu");
}

/// Todas as redes deste PC: bloqueadas, nada sai nem entra (sem depender de ter VPN aqui).
fn all_nets() -> Vec<String> {
    crate::route::networks().into_iter().map(String::from).collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn blocked_network_stops_sending() {
    let gb = Arc::new(ListGate::default());
    let (a, _ra) = node(Arc::new(ListGate::default())).await;
    let (b, mut rb) = node(gb.clone()).await;
    gb.0.lock().unwrap().insert(a.id());
    a.set_nets_off(&all_nets());
    assert!(a.send(&b.addr(), &typing()).await.is_err());
    assert!(tokio::time::timeout(Duration::from_millis(500), rb.recv()).await.is_err());
    // Só o relé bloqueado: o direto passa.
    a.set_nets_off(&["rele".into()]);
    a.send(&b.addr(), &typing()).await.unwrap();
    tokio::time::timeout(Duration::from_secs(5), rb.recv()).await.unwrap().unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn friends_block_counts_on_both_sides() {
    let gb = Arc::new(ListGate::default());
    let (a, _ra) = node(Arc::new(ListGate::default())).await;
    let (b, mut rb) = node(gb.clone()).await;
    gb.0.lock().unwrap().insert(a.id());
    // B bloqueou e A ainda não sabe: B não aceita o quadro.
    b.set_nets_off(&all_nets());
    let _ = a.send(&b.addr(), &typing()).await;
    assert!(tokio::time::timeout(Duration::from_secs(4), rb.recv()).await.is_err());
    // A sabe (veio na presença de B): A nem manda.
    a.set_peer_nets_off(b.id(), &all_nets());
    assert!(a.send(&b.addr(), &typing()).await.is_err());
}

#[tokio::test(flavor = "multi_thread")]
async fn guard_closes_connection_on_blocked_network() {
    let mk = || {
        iroh::Endpoint::builder(iroh::endpoint::presets::Minimal)
            .relay_mode(iroh::RelayMode::Disabled)
            .alpns(vec![b"t".to_vec()])
            .bind()
    };
    let (a, b) = (mk().await.unwrap(), mk().await.unwrap());
    let to = b.addr();
    let acc = tokio::spawn(async move {
        let c = b.accept().await.unwrap().await.unwrap();
        (b, c)
    });
    let conn = a.connect(to, b"t").await.unwrap();
    let _keep = acc.await.unwrap();
    let t = tokio::time::Instant::now();
    tokio::spawn(crate::route::guard(conn.clone(), all_nets));
    tokio::time::timeout(Duration::from_secs(8), conn.closed()).await.expect("a vigia fecha");
    assert!(t.elapsed() >= Duration::from_secs(3), "só depois de uns segundos na rede bloqueada");
}
