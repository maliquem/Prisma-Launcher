//! GOG: login pelo código do fim do fluxo da loja (client público da Galaxy, como o gogdl), jogos comprados e
//! conquistas. Uso não oficial: pode mudar sem aviso.

use std::collections::HashSet;
use std::sync::Arc;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::Mutex;

use super::{Owned, OwnedGame, Store, StoreError, StoreStatus, iso_unix, to_provider};
use crate::achievements::{AchievementDef, AchievementSet, AchievementSource};
use crate::clock::Clock;
use crate::library::Game;
use crate::metadata::{Http, ProviderError, form_encode};
use crate::sources::SourceId;
use crate::sys::credentials::{Credentials, KEY_GOG_SESSION};

/// Credenciais públicas da Galaxy (as mesmas do gogdl): não são da pessoa.
const CLIENT_ID: &str = "46899977096215655";
const CLIENT_SECRET: &str = "9d85c43b1482497dbbce61f6e4aa173a433796eeae2ca8c5f6129f2dc4de46d9";
pub const REDIRECT_URI: &str = "https://embed.gog.com/on_login_success?origin=client";

pub fn login_url() -> String {
    format!(
        "https://auth.gog.com/auth?{}",
        form_encode(&[
            ("client_id", CLIENT_ID),
            ("redirect_uri", REDIRECT_URI),
            ("response_type", "code"),
            ("layout", "client2"),
        ])
    )
}

const REFRESH_MARGIN: i64 = 600;
/// Marca em `store_links` do id que não é jogo (DLC, pacote): não se pergunta de novo.
const SKIP: &str = "skip";

#[derive(Clone, Debug)]
pub struct GogUrls {
    pub auth: String,
    pub embed: String,
    pub api: String,
    pub gameplay: String,
}

impl Default for GogUrls {
    fn default() -> Self {
        Self {
            auth: "https://auth.gog.com".into(),
            embed: "https://embed.gog.com".into(),
            api: "https://api.gog.com".into(),
            gameplay: "https://gameplay.gog.com".into(),
        }
    }
}

#[derive(Serialize, Deserialize)]
struct Saved {
    refresh_token: String,
    user_id: String,
    name: String,
}

struct Access {
    token: String,
    user_id: String,
    expires_at: i64,
}

#[derive(Deserialize)]
struct Token {
    access_token: String,
    refresh_token: String,
    #[serde(default)]
    expires_in: i64,
    user_id: Value,
}

fn id_text(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        other => other.to_string(),
    }
}

pub struct GogLibrary {
    http: Arc<Http>,
    credentials: Arc<dyn Credentials>,
    clock: Arc<dyn Clock>,
    urls: GogUrls,
    access: Mutex<Option<Access>>,
}

impl GogLibrary {
    pub fn new(http: Arc<Http>, credentials: Arc<dyn Credentials>, clock: Arc<dyn Clock>, urls: GogUrls) -> Self {
        Self { http, credentials, clock, urls, access: Mutex::new(None) }
    }

    fn saved(&self) -> Option<Saved> {
        serde_json::from_str(&self.credentials.get(KEY_GOG_SESSION)?).ok()
    }

    fn save(&self, s: &Saved) -> Result<(), StoreError> {
        let json = serde_json::to_string(s).map_err(|e| StoreError::Parse(e.to_string()))?;
        self.credentials.set(KEY_GOG_SESSION, &json).map_err(StoreError::Network)
    }

    pub(crate) fn connected(&self) -> bool {
        self.saved().is_some()
    }

    async fn token(&self, fields: &[(&str, &str)]) -> Result<Token, ProviderError> {
        let mut all = vec![("client_id", CLIENT_ID), ("client_secret", CLIENT_SECRET)];
        all.extend_from_slice(fields);
        let url = format!("{}/token?{}", self.urls.auth, form_encode(&all));
        self.http.get_json(&url, &[]).await
    }

    /// Token de acesso e id do usuário, renovando pela sessão do cofre quando preciso.
    pub async fn access(&self) -> Result<(String, String), StoreError> {
        let mut guard = self.access.lock().await;
        if let Some(a) = guard.as_ref()
            && a.expires_at - REFRESH_MARGIN > self.clock.now()
        {
            return Ok((a.token.clone(), a.user_id.clone()));
        }
        let saved = self.saved().ok_or(StoreError::NotConnected)?;
        let token = match self
            .token(&[("grant_type", "refresh_token"), ("refresh_token", &saved.refresh_token)])
            .await
        {
            Ok(t) => t,
            Err(ProviderError::Http(400 | 401 | 403)) => {
                *guard = None;
                let _ = self.credentials.delete(KEY_GOG_SESSION);
                return Err(StoreError::SessionExpired);
            }
            Err(e) => return Err(e.into()),
        };
        // Saiu da conta enquanto a renovação rodava: não regrava a sessão que a pessoa acabou de apagar.
        if self.saved().is_none() {
            return Err(StoreError::NotConnected);
        }
        let user_id = id_text(&token.user_id);
        self.save(&Saved { refresh_token: token.refresh_token, user_id: user_id.clone(), name: saved.name })?;
        let a = Access { token: token.access_token, user_id, expires_at: self.clock.now() + token.expires_in };
        let out = (a.token.clone(), a.user_id.clone());
        *guard = Some(a);
        Ok(out)
    }
}

#[derive(Deserialize)]
struct OwnedIds {
    #[serde(default)]
    owned: Vec<u64>,
}

#[derive(Deserialize)]
struct Product {
    #[serde(default)]
    title: String,
    #[serde(default)]
    game_type: String,
}

#[async_trait]
impl Store for GogLibrary {
    fn source(&self) -> SourceId {
        SourceId::Gog
    }

    fn status(&self) -> StoreStatus {
        let saved = self.saved();
        StoreStatus {
            store: SourceId::Gog,
            connected: saved.is_some(),
            account: saved.map(|s| s.name).filter(|n| !n.is_empty()),
            login: true,
        }
    }

    async fn owned(&self, known: &HashSet<String>) -> Result<Owned, StoreError> {
        let (token, _) = self.access().await?;
        let bearer = format!("Bearer {token}");
        let headers = [("authorization", bearer.as_str())];
        let ids: OwnedIds = self.http.get_json(&format!("{}/user/data/games", self.urls.embed), &headers).await?;

        let mut out = Owned::default();
        for id in ids.owned {
            let id = id.to_string();
            if known.contains(&id) {
                continue;
            }
            let product: Product = match self.http.get_json(&format!("{}/products/{id}", self.urls.api), &[]).await {
                Ok(p) => p,
                Err(ProviderError::RateLimited { .. }) => {
                    out.incomplete = Some(StoreError::RateLimited);
                    break;
                }
                // Sem rede, os outros ids também falhariam, cada um esperando o tempo limite.
                Err(ProviderError::Network(m)) => {
                    out.incomplete = Some(StoreError::Network(m));
                    break;
                }
                // Produto retirado da loja: fica marcado para não ser pedido de novo.
                Err(ProviderError::Http(404)) => {
                    out.links.push((id, SKIP.into()));
                    continue;
                }
                Err(e) => {
                    // Um produto que falha volta na próxima atualização.
                    tracing::warn!(error = %e, "produto da GOG indisponível");
                    continue;
                }
            };
            let title = product.title.trim();
            if product.game_type == "game" && !title.is_empty() {
                out.games.push(OwnedGame { source_id: id.clone(), name: title.to_string() });
                out.links.push((id, "game".into()));
            } else {
                out.links.push((id, SKIP.into()));
            }
        }
        Ok(out)
    }

    async fn login(&self, code: &str) -> Result<String, StoreError> {
        let token = self
            .token(&[("grant_type", "authorization_code"), ("code", code.trim()), ("redirect_uri", REDIRECT_URI)])
            .await
            .map_err(|e| match e {
                ProviderError::Http(400..=403) => StoreError::LoginFailed,
                other => other.into(),
            })?;
        let user_id = id_text(&token.user_id);
        // O nome é só enfeite: se falhar, fica "GOG".
        let bearer = format!("Bearer {}", token.access_token);
        let data: Option<Value> = self
            .http
            .get_json(&format!("{}/userData.json", self.urls.embed), &[("authorization", bearer.as_str())])
            .await
            .ok();
        let name = data
            .as_ref()
            .and_then(|d| d.get("username"))
            .and_then(Value::as_str)
            .filter(|n| !n.is_empty())
            .unwrap_or("GOG")
            .to_string();
        self.save(&Saved { refresh_token: token.refresh_token, user_id: user_id.clone(), name: name.clone() })?;
        *self.access.lock().await =
            Some(Access { token: token.access_token, user_id, expires_at: self.clock.now() + token.expires_in });
        Ok(name)
    }

    fn logout(&self) {
        let _ = self.credentials.delete(KEY_GOG_SESSION);
        if let Ok(mut a) = self.access.try_lock() {
            *a = None;
        }
    }
}

// --- Conquistas ---

#[derive(Deserialize)]
struct AchPage {
    #[serde(default)]
    items: Vec<AchItem>,
    #[serde(default)]
    page_token: Option<String>,
}

#[derive(Deserialize)]
struct AchItem {
    achievement_key: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    description: String,
    #[serde(default = "yes")]
    visible: bool,
    #[serde(default)]
    image_url_unlocked: Option<String>,
    #[serde(default)]
    image_url_locked: Option<String>,
    #[serde(default)]
    rarity: Option<f64>,
    #[serde(default)]
    date_unlocked: Option<String>,
}

fn yes() -> bool {
    true
}

const MAX_ACH_PAGES: usize = 50;

pub struct GogAchievements {
    library: Arc<GogLibrary>,
}

impl GogAchievements {
    pub fn new(library: Arc<GogLibrary>) -> Self {
        Self { library }
    }
}

#[async_trait]
impl AchievementSource for GogAchievements {
    fn name(&self) -> &'static str {
        "gog"
    }

    fn handles(&self, game: &Game) -> bool {
        game.source == SourceId::Gog && self.library.connected()
    }

    async fn fetch(&self, game: &Game, _lang: &str) -> Result<Option<AchievementSet>, ProviderError> {
        let id = game.source_id.trim();
        if id.is_empty() || !id.bytes().all(|b| b.is_ascii_digit()) {
            return Ok(None);
        }
        let (token, user) = self.library.access().await.map_err(to_provider)?;
        let bearer = format!("Bearer {token}");
        let mut items: Vec<AchItem> = Vec::new();
        let mut page_token: Option<String> = None;
        for _ in 0..MAX_ACH_PAGES {
            let mut url = format!("{}/clients/{id}/users/{user}/achievements", self.library.urls.gameplay);
            if let Some(t) = &page_token {
                url.push_str(&format!("?{}", form_encode(&[("page_token", t)])));
            }
            let page: AchPage = match self.library.http.get_json(&url, &[("authorization", bearer.as_str())]).await {
                Ok(p) => p,
                // Jogo sem conquistas na GOG.
                Err(ProviderError::Http(404)) => return Ok(None),
                Err(e) => return Err(e),
            };
            items.extend(page.items);
            page_token = page.page_token.filter(|t| !t.is_empty());
            if page_token.is_none() {
                break;
            }
        }
        if items.is_empty() {
            return Ok(None);
        }
        let mut set = AchievementSet::default();
        for i in items {
            if let Some(at) = i.date_unlocked.as_deref().filter(|d| !d.is_empty()) {
                set.unlocked.push((i.achievement_key.clone(), iso_unix(at).unwrap_or(0)));
            }
            set.defs.push(AchievementDef {
                name: if i.name.trim().is_empty() { i.achievement_key.clone() } else { i.name.trim().to_string() },
                description: i.description.trim().to_string(),
                hidden: !i.visible,
                icon_url: i.image_url_unlocked.filter(|s| !s.is_empty()),
                icon_locked_url: i.image_url_locked.filter(|s| !s.is_empty()),
                rarity: i.rarity.map(|r| r as f32),
                api_name: i.achievement_key,
            });
        }
        Ok(Some(set))
    }
}
