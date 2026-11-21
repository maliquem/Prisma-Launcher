//! Lojas com conta: jogos comprados e não instalados (Steam, Epic, GOG) e as conquistas da Epic e da GOG.
//! Epic e GOG usam as APIs não oficiais dos launchers delas (as mesmas do Legendary e do gogdl).

use std::collections::{HashMap, HashSet};

use async_trait::async_trait;
use serde::Serialize;

use crate::library::{Db, Game, Settings};
use crate::metadata::ProviderError;
use crate::sources::SourceId;

mod api;
pub mod epic;
pub mod gog;
pub mod steam;

/// Prefixo da escolha por loja ("installed" ou "all") em `Settings`.
pub const SCOPE_PREFIX: &str = "stores.scope.";

/// Lojas que têm essa escolha: as que trazem os jogos comprados.
pub const SCOPED: [SourceId; 3] = [SourceId::Steam, SourceId::Epic, SourceId::Gog];

/// A loja está em "só os instalados"? Qualquer outro valor (ou nenhum) é "todos os jogos da conta".
pub fn installed_only(db: &Db, source: SourceId) -> bool {
    let key = format!("{SCOPE_PREFIX}{}", source.as_str());
    Settings::get(db, &key).ok().flatten().is_some_and(|v| v == "installed")
}

/// Uma linha aparece na biblioteca: instalada, ou de uma loja que não está em "só os instalados".
pub fn shown_rule(db: &Db) -> impl Fn(&Game) -> bool {
    let only: Vec<SourceId> = SCOPED.into_iter().filter(|s| installed_only(db, *s)).collect();
    move |g| g.installed || !only.contains(&g.source)
}

/// Os ids das linhas que a biblioteca mostra: cada entrada (a principal e as outras lojas do mesmo
/// jogo) que aparece na grade, menos as ocultas. A entrada some só se nenhuma linha dela aparece.
pub fn shown_rows(db: &Db, games: &[Game]) -> HashSet<i64> {
    let shown = shown_rule(db);
    let mut members: HashMap<i64, Vec<&Game>> = HashMap::new();
    for g in games.iter().filter(|g| shown(g)) {
        if let Some(main) = g.group_id {
            members.entry(main).or_default().push(g);
        }
    }
    let mut out = HashSet::new();
    for g in games.iter().filter(|g| g.group_id.is_none() && !g.hidden) {
        let ms = members.remove(&g.id).unwrap_or_default();
        if shown(g) || !ms.is_empty() {
            out.insert(g.id);
            out.extend(ms.iter().map(|m| m.id));
        }
    }
    out
}

/// Um jogo comprado que a biblioteca ainda não tem.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OwnedGame {
    pub source_id: String,
    pub name: String,
}

/// O que uma loja devolve: os jogos novos e os `(source_id, extra)` para `store_links`
/// (tudo o que ela já classificou, jogo ou não).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Owned {
    pub games: Vec<OwnedGame>,
    pub links: Vec<(String, String)>,
    /// Por que a loja parou antes do fim (limite de pedidos): o que já veio é gravado mesmo assim e o erro é
    /// avisado, para a próxima rodada continuar de onde parou em vez de recomeçar.
    pub incomplete: Option<StoreError>,
}

#[derive(Clone, Debug, PartialEq, Eq, thiserror::Error)]
pub enum StoreError {
    #[error("store not connected")]
    NotConnected,
    #[error("session expired")]
    SessionExpired,
    #[error("login refused")]
    LoginFailed,
    #[error("private profile")]
    PrivateProfile,
    #[error("rate limited")]
    RateLimited,
    #[error("network: {0}")]
    Network(String),
    #[error("parse: {0}")]
    Parse(String),
    #[error("db: {0}")]
    Db(String),
}

impl From<crate::library::DbError> for StoreError {
    fn from(e: crate::library::DbError) -> Self {
        StoreError::Db(e.to_string())
    }
}

impl StoreError {
    pub fn code(&self) -> &'static str {
        match self {
            StoreError::NotConnected => "not_connected",
            StoreError::SessionExpired => "session_expired",
            StoreError::LoginFailed => "login_failed",
            StoreError::PrivateProfile => "private_profile",
            StoreError::RateLimited => "rate_limited",
            StoreError::Network(_) => "network",
            StoreError::Parse(_) => "parse",
            StoreError::Db(_) => "db",
        }
    }
}

impl From<ProviderError> for StoreError {
    fn from(e: ProviderError) -> Self {
        match e {
            ProviderError::NoCredentials => StoreError::NotConnected,
            ProviderError::RateLimited { .. } => StoreError::RateLimited,
            ProviderError::Http(401) => StoreError::SessionExpired,
            ProviderError::Http(c) => StoreError::Network(format!("http {c}")),
            ProviderError::Network(m) => StoreError::Network(m),
            ProviderError::Parse(m) => StoreError::Parse(m),
        }
    }
}

/// Erro de loja visto como erro de fonte de conquistas.
pub(crate) fn to_provider(e: StoreError) -> ProviderError {
    match e {
        StoreError::NotConnected | StoreError::SessionExpired | StoreError::LoginFailed => {
            ProviderError::NoCredentials
        }
        StoreError::PrivateProfile => ProviderError::Parse("private profile".into()),
        StoreError::RateLimited => ProviderError::RateLimited { retry_after: None },
        StoreError::Network(m) | StoreError::Db(m) => ProviderError::Network(m),
        StoreError::Parse(m) => ProviderError::Parse(m),
    }
}

/// Estado de uma loja para as Configurações.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoreStatus {
    pub store: SourceId,
    pub connected: bool,
    /// Nome da conta, quando conectada.
    pub account: Option<String>,
    /// A loja pede login pela janela do Prisma (Epic e GOG).
    pub login: bool,
}

#[async_trait]
pub trait Store: Send + Sync {
    fn source(&self) -> SourceId;
    fn status(&self) -> StoreStatus;
    /// `known`: o que a biblioteca e `store_links` já têm, para não pedir de novo.
    async fn owned(&self, known: &HashSet<String>) -> Result<Owned, StoreError>;
    /// Troca o código do fim do login por uma sessão; devolve o nome da conta.
    async fn login(&self, _code: &str) -> Result<String, StoreError> {
        Err(StoreError::LoginFailed)
    }
    fn logout(&self) {}
}

/// URI que abre a página de instalar no app da loja.
pub fn install_uri(source: SourceId, source_id: &str) -> Option<String> {
    let id = source_id.trim();
    if id.is_empty() || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
        return None;
    }
    match source {
        SourceId::Steam => Some(format!("steam://install/{id}")),
        SourceId::Epic => Some(format!("com.epicgames.launcher://apps/{id}?action=install")),
        SourceId::Gog => Some(format!("goggalaxy://openGameView/{id}")),
        _ => None,
    }
}

/// "2023-04-05T06:07:08.123Z" ou "...+0200" / "...-03:00" → unix.
pub(crate) fn iso_unix(s: &str) -> Option<i64> {
    let s = s.trim();
    let head = s.get(..19)?;
    let base = crate::achievements::retroachievements::unix(&head.replacen('T', " ", 1))?;
    let mut rest = s.get(19..)?;
    if let Some(r) = rest.strip_prefix('.') {
        rest = r.trim_start_matches(|c: char| c.is_ascii_digit());
    }
    let sign = match rest.chars().next() {
        Some('+') => 1,
        Some('-') => -1,
        _ => return Some(base),
    };
    let digits: String = rest[1..].chars().filter(char::is_ascii_digit).collect();
    let h = digits.get(..2)?.parse::<i64>().ok()?;
    let m = digits.get(2..4).unwrap_or("00").parse::<i64>().ok()?;
    Some(base - sign * (h * 3600 + m * 60))
}

/// Base64 padrão, só para o cabeçalho `Basic` da Epic.
pub(crate) fn base64(input: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for c in input.chunks(3) {
        let n = (u32::from(c[0]) << 16)
            | (u32::from(*c.get(1).unwrap_or(&0)) << 8)
            | u32::from(*c.get(2).unwrap_or(&0));
        for i in 0..4 {
            if i <= c.len() {
                out.push(T[((n >> (18 - 6 * i)) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn install_uris_per_store() {
        assert_eq!(install_uri(SourceId::Steam, "570").unwrap(), "steam://install/570");
        assert_eq!(
            install_uri(SourceId::Epic, "Sugar").unwrap(),
            "com.epicgames.launcher://apps/Sugar?action=install"
        );
        assert_eq!(install_uri(SourceId::Gog, "1207").unwrap(), "goggalaxy://openGameView/1207");
        assert_eq!(install_uri(SourceId::Manual, "1"), None);
        assert_eq!(install_uri(SourceId::Epic, "a b&c"), None, "id com caractere perigoso não vira URI");
        assert_eq!(install_uri(SourceId::Steam, ""), None);
    }

    #[test]
    fn iso_dates_with_fraction_and_offset() {
        assert_eq!(iso_unix("1970-01-02T00:00:00Z"), Some(86_400));
        assert_eq!(iso_unix("1970-01-02T00:00:00.123Z"), Some(86_400));
        assert_eq!(iso_unix("1970-01-02T02:00:00+0200"), Some(86_400));
        assert_eq!(iso_unix("1970-01-01T21:00:00-03:00"), Some(86_400));
        assert_eq!(iso_unix("lixo"), None);
    }

    #[test]
    fn base64_matches_rfc4648() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foo"), "Zm9v");
        assert_eq!(base64(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn errors_map_to_codes() {
        assert_eq!(StoreError::from(ProviderError::Http(401)).code(), "session_expired");
        assert_eq!(StoreError::from(ProviderError::Http(500)).code(), "network");
        assert_eq!(StoreError::from(ProviderError::RateLimited { retry_after: None }).code(), "rate_limited");
    }
}
