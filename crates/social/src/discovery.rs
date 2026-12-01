//! Descoberta local via mDNS (`_prisma-social._udp.local.`): encontra amigos na mesma LAN ou
//! em redes VPN com multicast (ex.: ZeroTier) mesmo sem acesso aos servidores da n0.

use std::net::SocketAddr;

use iroh::{EndpointAddr, EndpointId};
use mdns_sd::{ServiceDaemon, ServiceEvent, ServiceInfo};
use tokio::task::JoinHandle;

use crate::route;

const SERVICE_TYPE: &str = "_prisma-social._udp.local.";

pub struct Discovery {
    daemon: ServiceDaemon,
    task: JoinHandle<()>,
}

impl Discovery {
    /// Anuncia este nó na porta UDP `port` e descobre outros nós locais em segundo plano.
    pub fn start(
        me: EndpointId,
        port: u16,
        on_peer: impl Fn(EndpointAddr) + Send + Sync + 'static,
    ) -> Option<Self> {
        if port == 0 {
            return None;
        }
        let daemon = match ServiceDaemon::new() {
            Ok(d) => d,
            Err(e) => {
                tracing::debug!("mDNS indisponível: {e}");
                return None;
            }
        };
        let short = me.fmt_short().to_string();
        let host = format!("prisma-{short}.local.");
        let props = [("id", me.to_string())];
        let Ok(info) = ServiceInfo::new(SERVICE_TYPE, &short, &host, "", port, &props[..]) else {
            let _ = daemon.shutdown();
            return None;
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
                let Some(id) = res.get_property_val_str("id").and_then(|s| s.parse::<EndpointId>().ok()) else {
                    continue;
                };
                if id == me {
                    continue;
                }
                let port = res.get_port();
                if port == 0 {
                    continue;
                }
                let mut addr = EndpointAddr::new(id);
                let mut any = false;
                for scoped in res.get_addresses() {
                    let ip = scoped.to_ip_addr();
                    if route::is_usable_addr(ip) {
                        addr = addr.with_ip_addr(SocketAddr::new(ip, port));
                        any = true;
                    }
                }
                if any {
                    on_peer(addr);
                }
            }
        });
        Some(Self { daemon, task })
    }
}

impl Drop for Discovery {
    fn drop(&mut self) {
        self.task.abort();
        let _ = self.daemon.shutdown();
    }
}
