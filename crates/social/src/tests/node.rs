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
    let cfg = NodeConfig { secret: SecretKey::generate(), relay: RelayChoice::Disabled };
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
