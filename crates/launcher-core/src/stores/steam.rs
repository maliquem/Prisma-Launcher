//! Steam: jogos comprados pela Web API (`GetOwnedGames`), com a chave que a pessoa já guarda e a conta
//! ativa neste PC. Sem login novo.

use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Arc;

use async_trait::async_trait;
use serde::Deserialize;

use super::{Owned, OwnedGame, Store, StoreError, StoreStatus};
use crate::metadata::{Http, ProviderError};
use crate::sources::SourceId;
use crate::sources::steam::{STEAMID64_BASE, active_account, steam_accounts};
use crate::sys::credentials::{Credentials, KEY_STEAM_WEB_API};

pub struct SteamOwned {
    root: Option<PathBuf>,
    http: Arc<Http>,
    credentials: Arc<dyn Credentials>,
    api_base: String,
}

impl SteamOwned {
    pub fn new(
        root: Option<PathBuf>,
        http: Arc<Http>,
        credentials: Arc<dyn Credentials>,
        api_base: impl Into<String>,
    ) -> Self {
        Self { root, http, credentials, api_base: api_base.into() }
    }

    fn key(&self) -> Option<String> {
        self.credentials.get(KEY_STEAM_WEB_API).map(|k| k.trim().to_string()).filter(|k| !k.is_empty())
    }

    fn account(&self) -> Option<u32> {
        self.root.as_deref().and_then(active_account)
    }
}

#[derive(Deserialize)]
struct Reply {
    response: Option<Inner>,
}

#[derive(Deserialize)]
struct Inner {
    game_count: Option<u64>,
    #[serde(default)]
    games: Option<Vec<Item>>,
}

#[derive(Deserialize)]
struct Item {
    appid: u64,
    #[serde(default)]
    name: String,
}

#[async_trait]
impl Store for SteamOwned {
    fn source(&self) -> SourceId {
        SourceId::Steam
    }

    fn status(&self) -> StoreStatus {
        let account = self.account();
        let connected = self.key().is_some() && account.is_some();
        let name = account.and_then(|id| {
            let root = self.root.as_deref()?;
            steam_accounts(root).into_iter().find(|a| a.id == id).map(|a| a.name)
        });
        StoreStatus { store: SourceId::Steam, connected, account: connected.then_some(name).flatten(), login: false }
    }

    async fn owned(&self, known: &HashSet<String>) -> Result<Owned, StoreError> {
        let (Some(key), Some(account)) = (self.key(), self.account()) else {
            return Err(StoreError::NotConnected);
        };
        let steamid = STEAMID64_BASE + u64::from(account);
        let url = format!(
            "{}/IPlayerService/GetOwnedGames/v1/?key={key}&steamid={steamid}&include_appinfo=1&include_played_free_games=1&format=json",
            self.api_base
        );
        // Chave recusada: a Steam responde 401/403 (não é falta de rede).
        let reply: Reply = self.http.get_json(&url, &[]).await.map_err(|e| match e {
            ProviderError::Http(401 | 403) => StoreError::LoginFailed,
            other => other.into(),
        })?;
        // Perfil de jogos privado: a resposta vem vazia, sem `game_count`; conta sem jogos traz `game_count: 0`.
        let inner = reply.response.ok_or(StoreError::PrivateProfile)?;
        if inner.game_count.is_none() && inner.games.is_none() {
            return Err(StoreError::PrivateProfile);
        }
        let games = inner.games.unwrap_or_default();
        let mut out = Owned::default();
        for g in games {
            let id = g.appid.to_string();
            let name = g.name.trim();
            if known.contains(&id) || name.is_empty() {
                continue;
            }
            out.games.push(OwnedGame { source_id: id, name: name.to_string() });
        }
        Ok(out)
    }
}
