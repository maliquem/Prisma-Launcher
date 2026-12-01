//! Convite curto de amigo: oito letras e números (`K7M2-QX9P`), válido por 30 minutos.
//!
//! Mesmo esquema do convite curto do Prisma (`K:\src\Prisma\src\stream\code.rs`): do código sai
//! uma chave ed25519 que assina um registro pkarr com o id do launcher; quem tem o código acha o
//! registro pela mesma chave. Só o domínio de derivação muda, para um código do Prisma nunca
//! achar um launcher e vice-versa.

use std::fmt;
use std::time::Duration;

use async_trait::async_trait;
use iroh::address_lookup::pkarr::PkarrRelayClient;
use iroh::{EndpointAddr, EndpointId, RelayUrl, SecretKey};
use iroh_dns::pkarr::SignedPacket;

/// Base32 de Crockford: sem I, L, O e U, que se confundem ao ditar.
const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const LEN: usize = 8;
const RELAYS: [&str; 3] = ["https://dns.iroh.link/pkarr", "https://relay.pkarr.org", "https://pkarr.pubky.org"];
const NAME: &str = "_prisma";
const WAIT: Duration = Duration::from_secs(8);
const ROUNDS: u32 = 1 << 22;
const DOMAIN_ROOT: &str = "prisma-launcher/amigo/1 raiz";
const DOMAIN_KEY: &str = "prisma-launcher/amigo/1 chave do registro";
/// Quanto um convite curto vale.
pub const CODE_TTL: Duration = Duration::from_secs(30 * 60);

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum CodeError {
    #[error("código inválido")]
    Invalid,
    #[error("o convite venceu")]
    Expired,
    #[error("convite não encontrado")]
    NotFound,
    #[error("rede: {0}")]
    Net(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct FriendCode(String);

impl FriendCode {
    pub fn random() -> FriendCode {
        let r = SecretKey::generate().to_bytes();
        FriendCode(r[..LEN].iter().map(|b| ALPHABET[(b & 31) as usize] as char).collect())
    }

    /// Aceita como a pessoa digitar: com ou sem traço, espaços, minúsculas, O por 0 e I ou L por 1.
    pub fn parse(s: &str) -> Result<FriendCode, CodeError> {
        let mut out = String::new();
        for c in s.trim().chars() {
            let c = match c.to_ascii_uppercase() {
                '-' | ' ' | '\t' => continue,
                'O' => '0',
                'I' | 'L' => '1',
                c => c,
            };
            if !c.is_ascii() || !ALPHABET.contains(&(c as u8)) {
                return Err(CodeError::Invalid);
            }
            out.push(c);
        }
        if out.len() == LEN { Ok(FriendCode(out)) } else { Err(CodeError::Invalid) }
    }
}

impl fmt::Display for FriendCode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}-{}", &self.0[..4], &self.0[4..])
    }
}

#[async_trait]
pub trait CodeDirectory: Send + Sync {
    async fn publish(&self, code: &FriendCode, addr: &EndpointAddr, valid_for: Duration) -> Result<(), CodeError>;
    async fn resolve(&self, code: &FriendCode) -> Result<EndpointAddr, CodeError>;
}

/// Diretório vazio para o modo local/VPN sem n0: não publica nem consulta servidores públicos.
pub struct NoDirectory;

#[async_trait]
impl CodeDirectory for NoDirectory {
    async fn publish(&self, _: &FriendCode, _: &EndpointAddr, _: Duration) -> Result<(), CodeError> {
        Err(CodeError::Net("modo local/VPN sem n0".into()))
    }

    async fn resolve(&self, _: &FriendCode) -> Result<EndpointAddr, CodeError> {
        Err(CodeError::Net("modo local/VPN sem n0".into()))
    }
}

/// Diretório em memória para os testes.
#[cfg(test)]
pub(crate) mod memory {
    use std::collections::HashMap;
    use std::sync::{Arc, Mutex};
    use std::time::Duration;

    use async_trait::async_trait;
    use iroh::EndpointAddr;
    use launcher_core::clock::Clock;

    use super::{CodeDirectory, CodeError, FriendCode};

    pub struct MemoryDirectory {
        clock: Arc<dyn Clock>,
        map: Mutex<HashMap<FriendCode, (EndpointAddr, i64)>>,
    }

    impl MemoryDirectory {
        pub fn new(clock: Arc<dyn Clock>) -> MemoryDirectory {
            MemoryDirectory { clock, map: Mutex::default() }
        }
    }

    #[async_trait]
    impl CodeDirectory for MemoryDirectory {
        async fn publish(&self, code: &FriendCode, addr: &EndpointAddr, valid_for: Duration) -> Result<(), CodeError> {
            let until = self.clock.now() + valid_for.as_secs() as i64;
            self.map.lock().unwrap_or_else(|e| e.into_inner()).insert(code.clone(), (addr.clone(), until));
            Ok(())
        }

        async fn resolve(&self, code: &FriendCode) -> Result<EndpointAddr, CodeError> {
            let (addr, until) = self.map.lock().unwrap_or_else(|e| e.into_inner()).get(code).cloned().ok_or(CodeError::NotFound)?;
            if until < self.clock.now() {
                return Err(CodeError::Expired);
            }
            Ok(addr)
        }
    }
}
#[cfg(test)]
pub(crate) use memory::MemoryDirectory;

fn stretch_n(raw: &str, rounds: u32) -> [u8; 32] {
    let mut h = blake3::derive_key(DOMAIN_ROOT, raw.as_bytes());
    for _ in 0..rounds {
        h = *blake3::hash(&h).as_bytes();
    }
    h
}

fn key(root: &[u8; 32]) -> SecretKey {
    SecretKey::from_bytes(&blake3::derive_key(DOMAIN_KEY, root))
}

async fn code_key(code: &FriendCode) -> SecretKey {
    let raw = code.0.clone();
    let root = tokio::task::spawn_blocking(move || stretch_n(&raw, ROUNDS)).await.unwrap_or_default();
    key(&root)
}

fn client(url: &str) -> Result<PkarrRelayClient, CodeError> {
    let net = |e: String| CodeError::Net(e);
    let tls = iroh::tls::CaTlsConfig::embedded()
        .client_config(iroh::tls::default_provider())
        .map_err(|e| net(e.to_string()))?;
    let url = url.parse().map_err(|e: url::ParseError| net(e.to_string()))?;
    Ok(PkarrRelayClient::new(url, tls, iroh::dns::DnsResolver::new()))
}

fn unix_now() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

/// O diretório de verdade: os mesmos relés pkarr do Prisma.
pub struct PkarrDirectory;

#[async_trait]
impl CodeDirectory for PkarrDirectory {
    async fn publish(&self, code: &FriendCode, addr: &EndpointAddr, valid_for: Duration) -> Result<(), CodeError> {
        let mut values = vec![
            format!("id={}", data_encoding::HEXLOWER.encode(addr.id.as_bytes())),
            format!("ate={}", unix_now() + valid_for.as_secs() as i64),
        ];
        if let Some(r) = addr.relay_urls().next() {
            values.push(format!("relay={r}"));
        }
        let packet = SignedPacket::from_txt_strings(&code_key(code).await, NAME, values, 600)
            .map_err(|e| CodeError::Net(e.to_string()))?;
        let jobs: Vec<_> = RELAYS
            .iter()
            .map(|url| {
                let packet = packet.clone();
                tokio::spawn(async move {
                    let c = client(url)?;
                    match tokio::time::timeout(WAIT, c.publish(&packet)).await {
                        Ok(Ok(())) => Ok(()),
                        Ok(Err(e)) => Err(CodeError::Net(format!("{url}: {e}"))),
                        Err(_) => Err(CodeError::Net(format!("{url}: sem resposta"))),
                    }
                })
            })
            .collect();
        let mut last = CodeError::Net("nenhum relé respondeu".into());
        let mut ok = false;
        for j in jobs {
            match j.await {
                Ok(Ok(())) => ok = true,
                Ok(Err(e)) => {
                    tracing::warn!("relé recusou o convite de amigo: {e}");
                    last = e;
                }
                Err(_) => {}
            }
        }
        if ok { Ok(()) } else { Err(last) }
    }

    async fn resolve(&self, code: &FriendCode) -> Result<EndpointAddr, CodeError> {
        let public = code_key(code).await.public();
        let (tx, mut rx) = tokio::sync::mpsc::channel(RELAYS.len());
        for url in RELAYS {
            let tx = tx.clone();
            tokio::spawn(async move {
                let r = async {
                    let c = client(url)?;
                    let p = tokio::time::timeout(WAIT, c.resolve(public))
                        .await
                        .map_err(|_| CodeError::Net("sem resposta".into()))?
                        .map_err(|_| CodeError::NotFound)?;
                    read(&p.txt_records(NAME), unix_now())
                }
                .await;
                let _ = tx.send(r).await;
            });
        }
        drop(tx);
        let mut last = CodeError::NotFound;
        while let Some(r) = rx.recv().await {
            match r {
                Ok(a) => return Ok(a),
                // "Venceu" diz mais à pessoa do que "não achei".
                Err(e) if last != CodeError::Expired => last = e,
                Err(_) => {}
            }
        }
        Err(last)
    }
}

fn read(values: &[String], now: i64) -> Result<EndpointAddr, CodeError> {
    let get = |k: &str| values.iter().find_map(|v| v.strip_prefix(k));
    if get("ate=").and_then(|s| s.parse::<i64>().ok()).is_some_and(|until| until < now) {
        return Err(CodeError::Expired);
    }
    let b: [u8; 32] = get("id=")
        .and_then(|h| data_encoding::HEXLOWER_PERMISSIVE.decode(h.as_bytes()).ok())
        .and_then(|b| b.try_into().ok())
        .ok_or(CodeError::Invalid)?;
    let id = EndpointId::from_bytes(&b).map_err(|_| CodeError::Invalid)?;
    let mut addr = EndpointAddr::new(id);
    if let Some(r) = get("relay=").and_then(|s| s.parse::<RelayUrl>().ok()) {
        addr = addr.with_relay_url(r);
    }
    Ok(addr)
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use super::*;
    use launcher_core::clock::FakeClock;

    #[test]
    fn parse_normalizes() {
        let a = FriendCode::parse("k7m2 qx9p").unwrap();
        assert_eq!(a, FriendCode::parse("K7M2QX9P").unwrap());
        assert_eq!(a, FriendCode::parse("K7M2-QX9P").unwrap());
        assert_eq!(a.to_string(), "K7M2-QX9P");
        assert_eq!(FriendCode::parse("K7M2-QX9O").unwrap().to_string(), "K7M2-QX90");
        assert_eq!(FriendCode::parse("il23-4567").unwrap().to_string(), "1123-4567");
        let r = FriendCode::random();
        assert_eq!(FriendCode::parse(&r.to_string()).unwrap(), r);
    }

    #[test]
    fn parse_rejects_bad_length() {
        assert_eq!(FriendCode::parse("K7M2-QX9"), Err(CodeError::Invalid));
        assert_eq!(FriendCode::parse("K7M2-QX9PP"), Err(CodeError::Invalid));
        assert_eq!(FriendCode::parse("K7M2-QX9U"), Err(CodeError::Invalid));
    }

    #[tokio::test]
    async fn memory_directory_expires() {
        let clock = Arc::new(FakeClock::new(1_000));
        let dir = MemoryDirectory::new(clock.clone());
        let code = FriendCode::random();
        let addr = EndpointAddr::new(SecretKey::generate().public());
        dir.publish(&code, &addr, CODE_TTL).await.unwrap();
        assert_eq!(dir.resolve(&code).await.unwrap(), addr);
        clock.advance(31 * 60);
        assert_eq!(dir.resolve(&code).await, Err(CodeError::Expired));
        assert_eq!(dir.resolve(&FriendCode::random()).await, Err(CodeError::NotFound));
    }

    #[test]
    fn domain_differs_from_prisma() {
        // A raiz do Prisma para "K7M2QX9P" começa com dc90b15df09aa0c8 (teste dele); a nossa não pode.
        let mut prisma = blake3::derive_key("Prisma 2026-12 convite curto, raiz", b"K7M2QX9P");
        let mut ours = blake3::derive_key(DOMAIN_ROOT, b"K7M2QX9P");
        for _ in 0..4 {
            prisma = *blake3::hash(&prisma).as_bytes();
            ours = *blake3::hash(&ours).as_bytes();
        }
        assert_ne!(prisma, ours);
        assert_eq!(stretch_n("K7M2QX9P", 4), ours);
        assert_ne!(key(&ours).public(), key(&prisma).public());
    }

    #[test]
    fn read_checks_expiry_and_relay() {
        let id = SecretKey::generate().public();
        let v = vec![
            format!("id={}", data_encoding::HEXLOWER.encode(id.as_bytes())),
            "ate=100".to_string(),
            "relay=https://relay.example.com/".to_string(),
        ];
        assert_eq!(read(&v, 101), Err(CodeError::Expired));
        let a = read(&v, 99).unwrap();
        assert_eq!(a.id, id);
        assert_eq!(a.relay_urls().next().unwrap().to_string(), "https://relay.example.com/");
    }
}
