//! O link do QR: `prisma-launcher://amigo/<id>?relay=<url>&nome=<nome>`. Não vence, porque só
//! diz quem a pessoa é; a amizade ainda pede o aceite dos dois lados.

use std::fmt;

use iroh::EndpointId;
use url::Url;

const SCHEME: &str = "prisma-launcher";
const HOST: &str = "amigo";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FriendLink {
    pub node_id: EndpointId,
    pub relay: Option<Url>,
    pub name: String,
}

impl FriendLink {
    pub fn parse(s: &str) -> Option<FriendLink> {
        let u = Url::parse(s.trim()).ok()?;
        if u.scheme() != SCHEME || u.host_str() != Some(HOST) {
            return None;
        }
        let node_id = u.path().trim_matches('/').parse().ok()?;
        let mut relay = None;
        let mut name = String::new();
        for (k, v) in u.query_pairs() {
            match &*k {
                "relay" => relay = Url::parse(&v).ok().filter(|r| matches!(r.scheme(), "https" | "http")),
                "nome" => name = v.chars().take(64).collect(),
                _ => {}
            }
        }
        Some(FriendLink { node_id, relay, name })
    }
}

impl fmt::Display for FriendLink {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let mut u = Url::parse(&format!("{SCHEME}://{HOST}/{}", self.node_id)).map_err(|_| fmt::Error)?;
        {
            let mut q = u.query_pairs_mut();
            if let Some(r) = &self.relay {
                q.append_pair("relay", r.as_str());
            }
            q.append_pair("nome", &self.name);
        }
        f.write_str(u.as_str())
    }
}

/// O QR do link, em SVG, para a tela mostrar sem gerar imagem.
pub fn qr_svg(text: &str) -> String {
    match qrcode::QrCode::new(text.as_bytes()) {
        Ok(code) => code
            .render::<qrcode::render::svg::Color>()
            .min_dimensions(200, 200)
            .dark_color(qrcode::render::svg::Color("#0c131b"))
            .light_color(qrcode::render::svg::Color("#ffffff"))
            .build(),
        Err(_) => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn link() -> FriendLink {
        FriendLink {
            node_id: iroh::SecretKey::generate().public(),
            relay: Some(Url::parse("https://relay.amigos.net/").unwrap()),
            name: "Ana Lúcia & cia".into(),
        }
    }

    #[test]
    fn link_roundtrip() {
        let l = link();
        let s = l.to_string();
        assert!(s.starts_with("prisma-launcher://amigo/"));
        assert_eq!(FriendLink::parse(&s), Some(l));
        let mut no_relay = link();
        no_relay.relay = None;
        assert_eq!(FriendLink::parse(&no_relay.to_string()), Some(no_relay));
    }

    #[test]
    fn link_rejects_other_scheme() {
        let s = link().to_string();
        assert!(FriendLink::parse(&s.replace("prisma-launcher://", "prisma://")).is_none());
        assert!(FriendLink::parse(&s.replace("/amigo/", "/parear/")).is_none());
        assert!(FriendLink::parse("prisma-launcher://amigo/naoehid").is_none());
    }

    #[test]
    fn qr_svg_starts_with_svg() {
        let svg = qr_svg(&link().to_string());
        assert!(svg.contains("<svg"), "{}", &svg[..svg.len().min(80)]);
    }
}
