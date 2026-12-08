//! Descoberta local via mDNS (`_prisma-social._udp.local.`): encontra amigos na mesma LAN ou
//! em redes VPN com multicast (ex.: ZeroTier) mesmo sem acesso aos servidores da n0.

use std::net::{IpAddr, SocketAddr};

use iroh::{EndpointAddr, EndpointId};
use mdns_sd::{ServiceDaemon, ServiceEvent, ServiceInfo};
use tokio::task::JoinHandle;

use crate::route;

const SERVICE_TYPE: &str = "_prisma-social._udp.local.";

#[derive(Debug, Clone)]
pub struct DiscoveredPeer {
    pub addr: EndpointAddr,
    pub vpn_auto: bool,
    pub name: Option<String>,
}

fn build_service_info(me: EndpointId, port: u16, vpn_auto: bool, name: &str) -> Option<ServiceInfo> {
    if port == 0 {
        return None;
    }
    let short = me.fmt_short().to_string();
    let host = format!("prisma-{short}.local.");
    let clean: String = name.trim().chars().filter(|c| !c.is_control()).take(32).collect();
    let props = [
        ("id", me.to_string()),
        ("vpn_auto", if vpn_auto { "1" } else { "0" }.to_string()),
        ("name", clean),
    ];
    ServiceInfo::new(SERVICE_TYPE, &short, &host, "", port, &props[..]).ok()
}

fn extract_peer_addr(me: EndpointId, raw_id: Option<&str>, port: u16, ips: impl IntoIterator<Item = IpAddr>) -> Option<EndpointAddr> {
    let id = raw_id.and_then(|s| s.parse::<EndpointId>().ok()).filter(|&id| id != me)?;
    if port == 0 {
        return None;
    }
    let mut addr = EndpointAddr::new(id);
    let mut any = false;
    for ip in ips {
        if route::is_usable_addr(ip) {
            addr = addr.with_ip_addr(SocketAddr::new(ip, port));
            any = true;
        }
    }
    any.then_some(addr)
}

pub struct Discovery {
    daemon: ServiceDaemon,
    me: EndpointId,
    port: u16,
    task: JoinHandle<()>,
}

impl Discovery {
    /// Anuncia este nó na porta UDP `port` e descobre outros nós locais em segundo plano.
    pub fn start(
        me: EndpointId,
        port: u16,
        vpn_auto: bool,
        name: &str,
        on_peer: impl Fn(DiscoveredPeer) + Send + Sync + 'static,
    ) -> Option<Self> {
        let info = build_service_info(me, port, vpn_auto, name)?;
        let daemon = match ServiceDaemon::new() {
            Ok(d) => d,
            Err(e) => {
                tracing::debug!("mDNS indisponível: {e}");
                return None;
            }
        };
        if let Err(e) = daemon.register(info.enable_addr_auto()) {
            tracing::debug!("falha ao registrar mDNS: {e}");
            let _ = daemon.shutdown();
            return None;
        }
        let Ok(rx) = daemon.browse(SERVICE_TYPE) else {
            let _ = daemon.shutdown();
            return None;
        };
        let task = tokio::spawn(async move {
            while let Ok(ev) = rx.recv_async().await {
                let ServiceEvent::ServiceResolved(res) = ev else { continue };
                if let Some(addr) = extract_peer_addr(
                    me,
                    res.get_property_val_str("id"),
                    res.get_port(),
                    res.get_addresses().iter().map(|s| s.to_ip_addr()),
                ) {
                    let vpn_auto = res.get_property_val_str("vpn_auto") == Some("1");
                    let name = res.get_property_val_str("name").map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
                    on_peer(DiscoveredPeer { addr, vpn_auto, name });
                }
            }
        });
        Some(Self { daemon, me, port, task })
    }

    /// Atualiza os metadados anunciados (`vpn_auto` / `name`) sem interromper a descoberta.
    pub fn update(&self, vpn_auto: bool, name: &str) {
        if let Some(info) = build_service_info(self.me, self.port, vpn_auto, name) {
            let _ = self.daemon.register(info.enable_addr_auto());
        }
    }
}

impl Drop for Discovery {
    fn drop(&mut self) {
        self.task.abort();
        let _ = self.daemon.shutdown();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use iroh::SecretKey;

    fn id(n: u8) -> EndpointId {
        SecretKey::from_bytes(&[n; 32]).public()
    }

    #[test]
    fn builds_valid_mdns_service_info() {
        let me = id(1);
        assert!(build_service_info(me, 0, false, "Ana").is_none());
        let info = build_service_info(me, 45123, true, "Ana").unwrap();
        assert_eq!(info.get_type(), SERVICE_TYPE);
        assert_eq!(info.get_port(), 45123);
        assert_eq!(info.get_property_val_str("id"), Some(me.to_string().as_str()));
        assert_eq!(info.get_property_val_str("vpn_auto"), Some("1"));
        assert_eq!(info.get_property_val_str("name"), Some("Ana"));
    }

    #[test]
    fn filters_self_unusable_and_keeps_usable_ips() {
        let (me, peer) = (id(1), id(2));
        let peer_s = peer.to_string();
        let me_s = me.to_string();
        assert!(extract_peer_addr(me, Some(&me_s), 5000, ["192.168.1.20".parse().unwrap()]).is_none());
        assert!(extract_peer_addr(me, Some(&peer_s), 0, ["192.168.1.20".parse().unwrap()]).is_none());
        let bad_only = ["127.0.0.1".parse().unwrap(), "169.254.1.2".parse().unwrap()];
        assert!(extract_peer_addr(me, Some(&peer_s), 5000, bad_only).is_none());
        let mixed = [
            "127.0.0.1".parse().unwrap(),
            "169.254.10.20".parse().unwrap(),
            "192.168.1.42".parse().unwrap(),
        ];
        let got = extract_peer_addr(me, Some(&peer_s), 5000, mixed).unwrap();
        let ips: Vec<SocketAddr> = got.ip_addrs().copied().collect();
        assert_eq!(ips, vec!["192.168.1.42:5000".parse().unwrap()]);
    }
}
