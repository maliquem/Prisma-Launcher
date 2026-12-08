//! Por onde passa a conexão com cada amigo: que rede é cada caminho (direto, uma VPN ou o relé),
//! o seletor do iroh que só escolhe redes permitidas pelos dois lados (direto e VPN antes do relé)
//! e o portão e a vigia que não deixam quadro nem voz correr por uma rede bloqueada.
//!
//! Portado do Prisma (`src/stream/route.rs`). Aqui as redes bloqueadas são do launcher todo, e cada
//! lado conta as suas ao amigo na presença: o seletor de cada lado evita as dos dois.

use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use iroh::endpoint::Connection;
use iroh::endpoint::transports::{FourTuple, PathSelection, PathSelectionContext, PathSelectionData, PathSelector};
use iroh::{EndpointId, TransportAddr};

/// A chave da rede direta (rede local ou internet, sem VPN) e a do relé.
pub const DIRECT: &str = "direto";
pub const RELAY: &str = "rele";
/// Teto da lista que vem de um amigo (chaves de até 32 letras).
const MAX_DENY: usize = 16;

/// As VPNs reconhecidas pelo nome ou pela descrição do adaptador.
const VPNS: [(&str, &str); 9] = [
    ("zerotier", "ZeroTier"),
    ("tailscale", "Tailscale"),
    ("radmin", "Radmin VPN"),
    ("hamachi", "Hamachi"),
    ("wireguard", "WireGuard"),
    ("netbird", "NetBird"),
    ("openvpn", "OpenVPN"),
    ("tap-windows", "OpenVPN"),
    ("softether", "SoftEther"),
];

fn vendor(name_desc: &str) -> Option<&'static str> {
    let t = name_desc.to_lowercase();
    VPNS.iter().find(|(k, _)| t.contains(k)).map(|(_, v)| *v)
}

/// Diz se o rótulo retornado por `Node::via` corresponde a uma VPN reconhecida.
pub fn is_vpn_label(label: &str) -> bool {
    VPNS.iter().any(|(_, v)| *v == label)
}

type NetCards = Arc<Vec<(String, Vec<(IpAddr, u8)>)>>;

static CARDS_CACHE: Mutex<Option<(Instant, NetCards)>> = Mutex::new(None);

/// As placas de rede (em cache por 5 s para não sobrecarregar o SO no vigia de 500 ms).
fn cards() -> NetCards {
    let mut c = CARDS_CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((_, v)) = c.as_ref().filter(|(t, _)| t.elapsed() < Duration::from_secs(5)) {
        return v.clone();
    }
    let v: NetCards = Arc::new(
        netdev::get_interfaces()
            .into_iter()
            .map(|n| {
                let text = format!("{} {} {}", n.name, n.friendly_name.unwrap_or_default(), n.description.unwrap_or_default());
                let v4 = n.ipv4.iter().map(|a| (IpAddr::V4(a.addr()), a.prefix_len()));
                let v6 = n.ipv6.iter().map(|a| (IpAddr::V6(a.addr()), a.prefix_len()));
                (text, v4.chain(v6).collect())
            })
            .collect(),
    );
    *c = Some((Instant::now(), v.clone()));
    v
}

/// Descarta o cache de interfaces (ex.: botão "Tentar agora" ou mudança de rede).
pub fn refresh_interfaces() {
    *CARDS_CACHE.lock().unwrap_or_else(|e| e.into_inner()) = None;
}

type VpnAddrs = Arc<Vec<(IpAddr, u8, &'static str)>>;

/// Os endereços das VPNs deste PC: (endereço, bits da máscara, VPN). Lidos de novo a cada 10 s,
/// porque o seletor roda a cada evento de caminho e a VPN pode ligar no meio.
fn vpn_addrs() -> VpnAddrs {
    static CACHE: Mutex<Option<(Instant, VpnAddrs)>> = Mutex::new(None);
    let mut c = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((_, v)) = c.as_ref().filter(|(t, _)| t.elapsed() < Duration::from_secs(10)) {
        return v.clone();
    }
    let v: VpnAddrs = Arc::new(
        cards()
            .iter()
            .filter_map(|(text, a)| Some((vendor(text)?, a)))
            // O link-local (fe80::/64, 169.254/16) toda placa tem: casaria com a rede local.
            .flat_map(|(v, a)| a.iter().copied().filter(|(ip, _)| !link_local(*ip)).map(move |(ip, bits)| (ip, bits, v)))
            .collect(),
    );
    *c = Some((Instant::now(), v.clone()));
    v
}

/// `ip` está na rede `net/bits`?
fn in_net(ip: IpAddr, net: IpAddr, bits: u8) -> bool {
    match (ip, net) {
        (IpAddr::V4(a), IpAddr::V4(b)) => {
            let m = if bits == 0 { 0 } else { u32::MAX << (32 - bits.min(32) as u32) };
            u32::from(a) & m == u32::from(b) & m
        }
        (IpAddr::V6(a), IpAddr::V6(b)) => {
            let m = if bits == 0 { 0 } else { u128::MAX << (128 - bits.min(128) as u32) };
            u128::from(a) & m == u128::from(b) & m
        }
        _ => false,
    }
}

fn link_local(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(a) => a.is_link_local(),
        IpAddr::V6(a) => a.segments()[0] & 0xffc0 == 0xfe80,
    }
}

fn is_local(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => v.is_private() || v.is_link_local() || v.is_loopback(),
        IpAddr::V6(v) => v.is_loopback() || (v.segments()[0] & 0xfe00) == 0xfc00 || link_local(ip),
    }
}

/// 100.64.0.0/10, onde o Tailscale dá endereços.
fn is_cgnat(ip: IpAddr) -> bool {
    matches!(ip, IpAddr::V4(v) if v.octets()[0] == 100 && (v.octets()[1] & 0xc0) == 64)
}

/// A VPN do caminho: pela placa daqui que ele usa ou pela faixa da VPN (a máscara de verdade do
/// adaptador; o ZeroTier usa /16, e comparar só o /24 dava "rede local").
fn vpn_in(remote: IpAddr, local: Option<IpAddr>, vpns: &[(IpAddr, u8, &'static str)]) -> Option<&'static str> {
    if let Some(v) = local.and_then(|l| vpns.iter().find(|(a, _, _)| *a == l)) {
        return Some(v.2);
    }
    if let Some(v) = vpns.iter().find(|(a, bits, _)| *bits > 0 && in_net(remote, *a, *bits)) {
        return Some(v.2);
    }
    // O Tailscale dá endereços soltos em 100.64.0.0/10, fora da máscara da placa.
    vpns.iter().find(|v| v.2 == "Tailscale" && is_cgnat(remote)).map(|v| v.2)
}

/// Que rede um caminho usa.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Via {
    Lan,
    Internet,
    Vpn(&'static str),
    Relay,
}

impl Via {
    pub fn ip(remote: IpAddr, local: Option<IpAddr>) -> Via {
        match vpn_in(remote, local, &vpn_addrs()) {
            Some(v) => Via::Vpn(v),
            None if is_local(remote) => Via::Lan,
            None => Via::Internet,
        }
    }

    /// A chave da rede, a mesma da lista de bloqueadas.
    pub fn key(self) -> &'static str {
        match self {
            Via::Lan | Via::Internet => DIRECT,
            Via::Vpn(v) => v,
            Via::Relay => RELAY,
        }
    }

    /// Rótulo estável para a interface mostrar qual caminho está ativo (`lan`, `direct`, nome da VPN ou `relay`).
    pub fn label(self) -> &'static str {
        match self {
            Via::Lan => "lan",
            Via::Internet => "direct",
            Via::Vpn(v) => v,
            Via::Relay => "relay",
        }
    }

    fn of(t: &FourTuple) -> Via {
        match t {
            FourTuple::Ip { remote, local } => Via::ip(remote.ip(), *local),
            FourTuple::Relay { .. } => Via::Relay,
            _ => Via::Internet,
        }
    }
}

/// As redes que a tela mostra: direto, cada VPN instalada neste PC e o relé.
pub fn networks() -> Vec<&'static str> {
    let mut v = vec![DIRECT];
    for (text, _) in cards().iter() {
        if let Some(x) = vendor(text).filter(|x| !v.contains(x)) {
            v.push(x);
        }
    }
    v.push(RELAY);
    v
}

/// IP utilizável para anunciar no link ou descobrir na LAN/VPN (ignora loopback, APIPA e multicast).
pub fn is_usable_addr(ip: IpAddr) -> bool {
    !ip.is_loopback() && !link_local(ip) && !ip.is_multicast()
}

/// IPs locais ordenados para troca direta: VPNs primeiro, depois LAN utilizável.
pub fn usable_ips() -> Vec<IpAddr> {
    let mut vpns = Vec::new();
    let mut other = Vec::new();
    for (text, addrs) in cards().iter() {
        let is_vpn = vendor(text).is_some();
        for &(ip, _) in addrs {
            if !is_usable_addr(ip) {
                continue;
            }
            let target = if is_vpn { &mut vpns } else { &mut other };
            if !target.contains(&ip) {
                target.push(ip);
            }
        }
    }
    vpns.extend(other);
    vpns
}

/// Há ao menos uma interface ativa com IP roteável/LAN/VPN neste PC.
pub fn has_network() -> bool {
    cards().iter().flat_map(|(_, a)| a).any(|&(ip, _)| is_usable_addr(ip))
}

/// Todas as redes disponíveis deste PC estão bloqueadas na lista `deny`.
pub fn all_blocked(deny: &[String]) -> bool {
    !deny.is_empty() && networks().into_iter().all(|k| !allowed(deny, k))
}

/// Limpa uma lista de redes bloqueadas (minha ou de um amigo): sem controle nem vírgula (é o
/// separador gravado), sem vazio, sem repetida, até [`MAX_DENY`] de até 32 letras.
pub fn clean_deny<S: AsRef<str>>(list: &[S]) -> Vec<String> {
    let mut v: Vec<String> = Vec::new();
    for k in list.iter().map(|k| k.as_ref().chars().filter(|c| !c.is_control() && *c != ',').collect::<String>()) {
        let k = k.trim();
        if !k.is_empty() && k.chars().count() <= 32 && !v.iter().any(|x| x.eq_ignore_ascii_case(k)) && v.len() < MAX_DENY {
            v.push(k.to_string());
        }
    }
    v
}

/// O texto gravado nas configurações (`social.nets_off`): as chaves separadas por vírgula.
pub fn parse_deny(s: &str) -> Vec<String> {
    clean_deny(&s.split(',').collect::<Vec<_>>())
}

pub fn allowed(deny: &[String], key: &str) -> bool {
    !deny.iter().any(|d| d.eq_ignore_ascii_case(key))
}

/// Este endereço de transporte (`Ip` ou `Relay`) usa uma rede permitida por `deny`?
pub fn transport_allowed(addr: &TransportAddr, deny: &[String]) -> bool {
    if deny.is_empty() {
        return true;
    }
    match addr {
        TransportAddr::Ip(sock) => allowed(deny, Via::ip(sock.ip(), None).key()),
        TransportAddr::Relay(_) => allowed(deny, RELAY),
        _ => true,
    }
}

// ---------- O seletor ----------

/// Seletor de caminho do iroh que só escolhe redes permitidas. Entre elas, o mesmo do iroh: IP
/// antes do relé, o menor tempo de ida e volta (IPv6 com 3 ms de vantagem) e só troca por 5 ms.
#[derive(Debug, Default)]
pub struct Picker {
    /// As minhas redes bloqueadas.
    mine: Mutex<Vec<String>>,
    /// As de cada amigo, do que ele mandou na presença.
    peers: Mutex<HashMap<EndpointId, Vec<String>>>,
}

impl Picker {
    pub fn new(mine: Vec<String>) -> Arc<Picker> {
        Arc::new(Picker { mine: Mutex::new(mine), ..Default::default() })
    }

    pub fn mine(&self) -> Vec<String> {
        self.mine.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn set_mine(&self, v: Vec<String>) {
        *self.mine.lock().unwrap_or_else(|e| e.into_inner()) = v;
    }

    pub fn set_peer(&self, peer: EndpointId, v: Vec<String>) {
        let mut p = self.peers.lock().unwrap_or_else(|e| e.into_inner());
        if v.is_empty() {
            p.remove(&peer);
        } else {
            p.insert(peer, v);
        }
    }

    /// As minhas somadas às do amigo.
    pub fn deny_for(&self, peer: Option<&EndpointId>) -> Vec<String> {
        let mut v = self.mine();
        if let Some(p) = peer.and_then(|p| self.peers.lock().unwrap_or_else(|e| e.into_inner()).get(p).cloned()) {
            v.extend(p.into_iter().filter(|k| allowed(&v, k)).collect::<Vec<_>>());
        }
        v
    }
}

/// Um candidato: a rede, se é IPv6, o tempo de ida e volta e se é o caminho de agora.
#[derive(Clone, Copy)]
struct Cand {
    via: Via,
    v6: bool,
    rtt: Duration,
    current: bool,
}

/// O índice do caminho a escolher, ou None para ficar no de agora. O de agora numa rede fora
/// troca na hora por qualquer permitido.
fn best(c: &[Cand], deny: &[String]) -> Option<usize> {
    let key = |x: &Cand| {
        let bias = if x.v6 { 3_000_000i128 } else { 0 };
        (x.via == Via::Relay, x.rtt.as_nanos() as i128 - bias)
    };
    let ok: Vec<usize> = (0..c.len()).filter(|&i| allowed(deny, c[i].via.key())).collect();
    let b = *ok.iter().min_by_key(|&&i| key(&c[i]))?;
    let Some(cur) = ok.iter().filter(|&&i| c[i].current).map(|&i| key(&c[i])).min() else {
        return Some(b);
    };
    let (tier, rtt) = key(&c[b]);
    (tier != cur.0 || rtt + 5_000_000 <= cur.1).then_some(b)
}

impl PathSelector for Picker {
    fn select(&self, ctx: &PathSelectionContext<'_>) -> PathSelection {
        let current = ctx.current();
        let mut data: Vec<PathSelectionData<'_>> = Vec::new();
        let mut cands = Vec::new();
        let mut who = None;
        for p in ctx.paths() {
            let Some(stats) = p.stats() else { continue };
            let t = p.network_path();
            if let FourTuple::Relay { endpoint_id, .. } = t {
                who = Some(*endpoint_id);
            }
            let v6 = matches!(t, FourTuple::Ip { remote: SocketAddr::V6(_), .. });
            cands.push(Cand { via: Via::of(t), v6, rtt: stats.rtt, current: Some(t) == current });
            data.push(p);
        }
        // shortcut: o iroh não diz de quem é o caminho; o amigo sai do caminho pelo relé. Sem relé
        // (só nos testes) valem só as minhas, e o portão do envio ainda soma as dele.
        let deny = self.deny_for(who.as_ref());
        let mut sel = PathSelection::none();
        if let Some(i) = best(&cands, &deny) {
            sel.set(&data[i]);
        }
        sel
    }
}

// ---------- Portão e vigia ----------

/// A conexão está agora numa rede da lista.
pub fn off_net(conn: &Connection, deny: &[String]) -> bool {
    via(conn).is_some_and(|v| !allowed(deny, v.key()))
}

/// A conexão está agora no relé.
pub fn on_relay(conn: &Connection) -> bool {
    via(conn) == Some(Via::Relay)
}

/// A lista nova liberou alguma rede da velha.
pub fn freed(before: &[String], after: &[String]) -> bool {
    before.iter().any(|k| allowed(after, k))
}

/// A rede de um caminho, pelos endereços dele.
fn via_at(remote: &TransportAddr, local: &iroh::endpoint::LocalTransportAddr) -> Option<Via> {
    match remote {
        TransportAddr::Ip(a) => {
            let local = match local {
                iroh::endpoint::LocalTransportAddr::Ip(l) => *l,
                _ => None,
            };
            Some(Via::ip(a.ip(), local))
        }
        TransportAddr::Relay(_) => Some(Via::Relay),
        _ => None,
    }
}

/// A rede do caminho escolhido agora (o meu, de envio).
pub fn via(conn: &Connection) -> Option<Via> {
    let paths = conn.paths();
    let p = paths.iter().find(|p| p.is_selected())?;
    via_at(p.remote_addr(), p.local_addr())
}

/// Espera até `wait` o caminho cair numa rede permitida. O relé leva o aperto de mão antes de o
/// caminho direto existir; quadro, não.
pub async fn gate(conn: &Connection, deny: &[String], wait: Duration) -> bool {
    if deny.is_empty() {
        return true;
    }
    let until = Instant::now() + wait;
    loop {
        if via(conn).is_some_and(|v| allowed(deny, v.key())) {
            return true;
        }
        if Instant::now() >= until || conn.close_reason().is_some() {
            return false;
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
}

/// Código de fechamento quando a conexão fica numa rede bloqueada.
pub const CLOSE_NET: u32 = 5;

/// Vigia a conexão: mais de 4 s seguidos enviando por uma rede bloqueada fecha (o caminho permitido
/// caiu e o iroh voltou para o relé ou para outra rede). Também fecha quando o amigo manda dados por
/// uma rede bloqueada depois de 4 s, tempo de a presença contar a ele (amigo de versão antiga nunca
/// sabe). A voz anda em datagramas, sem portão: é por ela.
pub async fn guard(conn: Connection, deny: impl Fn() -> Vec<String>) {
    let start = Instant::now();
    let mut bad = 0;
    // Quadros de dados (stream e datagrama) recebidos em cada caminho, para ver por onde o amigo manda.
    let mut seen = HashMap::new();
    while conn.close_reason().is_none() {
        tokio::time::sleep(Duration::from_secs(1)).await;
        let d = deny();
        let mut came = false;
        for p in conn.paths().iter() {
            let rx = p.stats().frame_rx;
            let n = rx.stream + rx.datagram;
            let grew = seen.insert(p.id(), n).is_some_and(|o| n > o);
            came |= grew && via_at(p.remote_addr(), p.local_addr()).is_some_and(|v| !allowed(&d, v.key()));
        }
        if came && start.elapsed() >= Duration::from_secs(4) {
            tracing::info!("conexão fechada: o amigo manda por uma rede bloqueada");
            conn.close(CLOSE_NET.into(), b"rede fora");
            return;
        }
        match via(&conn) {
            Some(v) if !allowed(&d, v.key()) => {
                bad += 1;
                if bad >= 4 {
                    tracing::info!("conexão fechada: ficou na rede bloqueada {}", v.key());
                    conn.close(CLOSE_NET.into(), b"rede fora");
                    return;
                }
            }
            _ => bad = 0,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn c(via: Via, v6: bool, ms: u64, current: bool) -> Cand {
        Cand { via, v6, rtt: Duration::from_millis(ms), current }
    }

    #[test]
    fn picks_only_allowed_networks() {
        let zt = Via::Vpn("ZeroTier");
        let paths = [c(Via::Relay, false, 80, true), c(zt, false, 10, false), c(Via::Internet, false, 20, false)];
        // Tudo liberado: o mais rápido.
        assert_eq!(best(&paths, &[]), Some(1));
        // Sem ZeroTier: o direto, mesmo mais lento.
        assert_eq!(best(&paths, &parse_deny("ZeroTier")), Some(2));
        // Só o relé: fica nele (já é o de agora).
        assert_eq!(best(&paths, &parse_deny("direto,zerotier")), None);
        // Nada permitido: fica como está, e a vigia fecha.
        assert_eq!(best(&paths, &parse_deny("direto,ZeroTier,rele")), None);
        // O de agora numa rede fora troca na hora, mesmo para um mais lento.
        let now = [c(zt, false, 10, true), c(Via::Relay, false, 90, false)];
        assert_eq!(best(&now, &parse_deny("ZeroTier")), Some(1));
        // Relé só por último: um direto lento ganha de um relé rápido.
        let slow = [c(Via::Relay, false, 5, true), c(Via::Lan, false, 200, false)];
        assert_eq!(best(&slow, &[]), Some(1));
        // Troca só por 5 ms de diferença, com 3 ms a favor do IPv6.
        let near = [c(Via::Internet, false, 20, true), c(Via::Internet, true, 19, false)];
        assert_eq!(best(&near, &[]), None);
        let far = [c(Via::Internet, false, 20, true), c(Via::Internet, true, 17, false)];
        assert_eq!(best(&far, &[]), Some(1));
    }

    #[test]
    fn deny_lists_are_cleaned_and_merged() {
        assert_eq!(parse_deny(" rele, ZeroTier ,,rele\n"), vec!["rele", "ZeroTier"]);
        assert!(allowed(&parse_deny("rele"), DIRECT) && !allowed(&parse_deny("RELE"), RELAY));
        assert!(freed(&parse_deny("rele,ZeroTier"), &parse_deny("zerotier")));
        assert!(!freed(&parse_deny("rele"), &parse_deny("RELE,direto")) && !freed(&[], &parse_deny("rele")));
        // A lista de um amigo é limitada: nada de chave gigante nem lista sem fim.
        let long: Vec<String> = (0..40).map(|i| format!("r{i}")).chain(["x".repeat(33)]).collect();
        assert_eq!(clean_deny(&long).len(), MAX_DENY);
        assert!(clean_deny(&["x".repeat(33)]).is_empty());
        // O seletor soma as minhas às do amigo, sem repetir.
        let p = Picker::new(parse_deny("rele"));
        let id = iroh::SecretKey::generate().public();
        p.set_peer(id, parse_deny("RELE,ZeroTier"));
        assert_eq!(p.deny_for(Some(&id)), vec!["rele", "ZeroTier"]);
        assert_eq!(p.deny_for(None), vec!["rele"]);
        p.set_peer(id, Vec::new());
        assert_eq!(p.deny_for(Some(&id)), vec!["rele"]);
    }

    #[test]
    fn vpn_by_mask_and_by_local_card() {
        let ip = |s: &str| s.parse::<IpAddr>().unwrap();
        let vpns = [(ip("172.24.66.19"), 16, "ZeroTier"), (ip("fd80:56c2:e21c::1"), 88, "ZeroTier"), (ip("100.101.1.2"), 32, "Tailscale")];
        // ZeroTier /16, o outro lado em 172.24.175.x (comparando só o /24 saía "rede local").
        assert_eq!(vpn_in(ip("172.24.175.246"), None, &vpns), Some("ZeroTier"));
        assert_eq!(vpn_in(ip("192.168.0.9"), Some(ip("172.24.66.19")), &vpns), Some("ZeroTier"));
        assert_eq!(vpn_in(ip("fd80:56c2:e21c:0:0:12:3456:7"), None, &vpns), Some("ZeroTier"));
        assert_eq!(vpn_in(ip("100.90.3.4"), None, &vpns), Some("Tailscale"));
        assert_eq!(vpn_in(ip("192.168.0.9"), None, &vpns), None);
        assert_eq!(vendor("Radmin VPN Radmin VPN Ethernet Adapter"), Some("Radmin VPN"));
        assert_eq!(vendor("{GUID} Ethernet 3 TAP-Windows Adapter V9"), Some("OpenVPN"));
        assert_eq!(vendor("Ethernet Realtek PCIe"), None);
        assert!(link_local(ip("fe80::1")) && link_local(ip("169.254.3.4")) && !link_local(ip("fd80::1")));
        assert!(is_cgnat(ip("100.64.0.1")) && !is_cgnat(ip("100.128.0.1")));
        assert!(is_local(ip("192.168.1.2")) && is_local(ip("fd00::1")) && !is_local(ip("8.8.8.8")));
    }

    #[test]
    fn networks_has_direct_first_and_relay_last() {
        let n = networks();
        assert_eq!((n.first(), n.last()), (Some(&DIRECT), Some(&RELAY)));
    }

    #[test]
    fn via_label_and_usable_addr_filters() {
        assert_eq!(Via::Lan.label(), "lan");
        assert_eq!(Via::Internet.label(), "direct");
        assert_eq!(Via::Relay.label(), "relay");
        assert_eq!(Via::Vpn("ZeroTier").label(), "ZeroTier");
        assert!(!is_usable_addr("127.0.0.1".parse().unwrap()));
        assert!(!is_usable_addr("169.254.1.2".parse().unwrap()));
        assert!(!is_usable_addr("fe80::1".parse().unwrap()));
        assert!(is_usable_addr("10.254.64.127".parse().unwrap()));
        let all: Vec<String> = networks().into_iter().map(String::from).collect();
        assert!(all_blocked(&all));
    }
}
