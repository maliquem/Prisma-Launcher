//! Epic: login pelo código do fim do fluxo da loja (client público do launcher, como o Legendary), biblioteca
//! comprada e conquistas (GraphQL da loja). Uso não oficial: pode mudar sem aviso.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Arc;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::sync::Mutex;

use super::{Owned, OwnedGame, Store, StoreError, StoreStatus, base64, iso_unix, to_provider};
use crate::achievements::{AchievementDef, AchievementSet, AchievementSource};
use crate::clock::Clock;
use crate::library::{Db, Game, StoreLinks};
use crate::metadata::{Http, ProviderError, form_encode};
use crate::sources::SourceId;
use crate::sys::credentials::{Credentials, KEY_EPIC_SESSION};

/// Credenciais públicas do launcher da Epic (as mesmas do Legendary): não são da pessoa.
const CLIENT_ID: &str = "34a02cf8f4414e29b15921876da36f9a";
const CLIENT_SECRET: &str = "daafbccc737745039dffe53d94fc76cf";

/// Página de login que a janela abre; no fim ela mostra `{"authorizationCode": "..."}`.
pub fn login_url() -> String {
    let redirect = format!("https://www.epicgames.com/id/api/redirect?clientId={CLIENT_ID}&responseType=code");
    format!("https://www.epicgames.com/id/login?{}", form_encode(&[("redirectUrl", &redirect)]))
}

/// Renova o token quando faltam menos de 10 minutos.
const REFRESH_MARGIN: i64 = 600;
/// Teto de páginas da biblioteca (200 itens por página, no mínimo): corta laço de cursor.
const MAX_PAGES: usize = 200;

#[derive(Clone, Debug)]
pub struct EpicUrls {
    pub account: String,
    pub library: String,
    pub catalog: String,
    pub graphql: String,
}

impl Default for EpicUrls {
    fn default() -> Self {
        Self {
            account: "https://account-public-service-prod03.ol.epicgames.com".into(),
            library: "https://library-service.live.use1a.on.epicgames.com".into(),
            catalog: "https://catalog-public-service-prod06.ol.epicgames.com".into(),
            graphql: "https://launcher.store.epicgames.com/graphql".into(),
        }
    }
}

/// O que vai para o cofre: pouco (o Credential Manager aceita entradas pequenas); o access token fica na memória.
#[derive(Serialize, Deserialize)]
struct Saved {
    refresh_token: String,
    account_id: String,
    name: String,
}

struct Access {
    token: String,
    account_id: String,
    expires_at: i64,
}

#[derive(Deserialize)]
struct Token {
    access_token: String,
    refresh_token: String,
    account_id: String,
    #[serde(default)]
    expires_in: i64,
    #[serde(default, rename = "displayName")]
    display_name: Option<String>,
}

pub struct EpicLibrary {
    http: Arc<Http>,
    credentials: Arc<dyn Credentials>,
    clock: Arc<dyn Clock>,
    urls: EpicUrls,
    access: Mutex<Option<Access>>,
}

impl EpicLibrary {
    pub fn new(http: Arc<Http>, credentials: Arc<dyn Credentials>, clock: Arc<dyn Clock>, urls: EpicUrls) -> Self {
        Self { http, credentials, clock, urls, access: Mutex::new(None) }
    }

    fn saved(&self) -> Option<Saved> {
        serde_json::from_str(&self.credentials.get(KEY_EPIC_SESSION)?).ok()
    }

    fn save(&self, s: &Saved) -> Result<(), StoreError> {
        let json = serde_json::to_string(s).map_err(|e| StoreError::Parse(e.to_string()))?;
        self.credentials.set(KEY_EPIC_SESSION, &json).map_err(StoreError::Network)
    }

    async fn exchange(&self, fields: &[(&str, &str)]) -> Result<Token, ProviderError> {
        let auth = format!("Basic {}", base64(format!("{CLIENT_ID}:{CLIENT_SECRET}").as_bytes()));
        let url = format!("{}/account/api/oauth/token", self.urls.account);
        self.http.post_form(&url, &[("authorization", auth.as_str())], fields).await
    }

    /// Token de acesso e id da conta, renovando pela sessão do cofre quando preciso.
    pub async fn access(&self) -> Result<(String, String), StoreError> {
        let mut guard = self.access.lock().await;
        if let Some(a) = guard.as_ref()
            && a.expires_at - REFRESH_MARGIN > self.clock.now()
        {
            return Ok((a.token.clone(), a.account_id.clone()));
        }
        let saved = self.saved().ok_or(StoreError::NotConnected)?;
        let token = match self
            .exchange(&[("grant_type", "refresh_token"), ("refresh_token", &saved.refresh_token), ("token_type", "eg1")])
            .await
        {
            Ok(t) => t,
            Err(ProviderError::Http(400 | 401 | 403)) => {
                *guard = None;
                let _ = self.credentials.delete(KEY_EPIC_SESSION);
                return Err(StoreError::SessionExpired);
            }
            Err(e) => return Err(e.into()),
        };
        // Saiu da conta enquanto a renovação rodava: não regrava a sessão que a pessoa acabou de apagar.
        if self.saved().is_none() {
            return Err(StoreError::NotConnected);
        }
        self.save(&Saved {
            refresh_token: token.refresh_token.clone(),
            account_id: token.account_id.clone(),
            name: token.display_name.clone().unwrap_or(saved.name),
        })?;
        let a = Access {
            token: token.access_token,
            account_id: token.account_id,
            expires_at: self.clock.now() + token.expires_in,
        };
        let out = (a.token.clone(), a.account_id.clone());
        *guard = Some(a);
        Ok(out)
    }

    pub(crate) fn connected(&self) -> bool {
        self.saved().is_some()
    }

    async fn catalog_games(
        &self,
        token: &str,
        namespace: &str,
        ids: &[&Record],
    ) -> Result<HashMap<String, CatalogItem>, ProviderError> {
        let mut query: Vec<(&str, &str)> = ids.iter().map(|r| ("id", r.catalog_item_id.as_str())).collect();
        query.extend([
            ("includeDLCDetails", "true"),
            ("includeMainGameDetails", "true"),
            ("country", "US"),
            ("locale", "en-US"),
        ]);
        let url = format!(
            "{}/catalog/api/shared/namespace/{namespace}/bulk/items?{}",
            self.urls.catalog,
            form_encode(&query)
        );
        let bearer = format!("bearer {token}");
        self.http.get_json(&url, &[("authorization", bearer.as_str())]).await
    }
}

#[derive(Deserialize)]
struct Page {
    #[serde(default)]
    records: Vec<Record>,
    #[serde(default, rename = "responseMetadata")]
    meta: Option<Meta>,
}

#[derive(Deserialize)]
struct Meta {
    #[serde(default, rename = "nextCursor")]
    next_cursor: Option<String>,
}

#[derive(Deserialize)]
struct Record {
    #[serde(default)]
    namespace: String,
    #[serde(default, rename = "catalogItemId")]
    catalog_item_id: String,
    #[serde(default, rename = "appName")]
    app_name: String,
    #[serde(default, rename = "sandboxType")]
    sandbox_type: String,
}

#[derive(Deserialize, Default)]
struct CatalogItem {
    #[serde(default)]
    title: String,
    #[serde(default)]
    categories: Vec<Category>,
    #[serde(default, rename = "mainGameItem")]
    main_game_item: Option<Value>,
}

#[derive(Deserialize)]
struct Category {
    #[serde(default)]
    path: String,
}

impl CatalogItem {
    /// Jogo de verdade: categoria `games`, sem ser complemento, mod, extra digital nem DLC (aponta o jogo principal).
    fn is_game(&self) -> bool {
        let has = |name: &str| {
            self.categories.iter().any(|c| c.path == name || c.path.starts_with(&format!("{name}/")))
        };
        has("games")
            && !["addons", "mods", "digitalextras"].iter().any(|n| has(n))
            && self.main_game_item.as_ref().is_none_or(Value::is_null)
    }
}

fn safe_namespace(ns: &str) -> bool {
    !ns.is_empty() && ns.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

#[async_trait]
impl Store for EpicLibrary {
    fn source(&self) -> SourceId {
        SourceId::Epic
    }

    fn status(&self) -> StoreStatus {
        let saved = self.saved();
        StoreStatus {
            store: SourceId::Epic,
            connected: saved.is_some(),
            account: saved.map(|s| s.name).filter(|n| !n.is_empty()),
            login: true,
        }
    }

    async fn owned(&self, known: &HashSet<String>) -> Result<Owned, StoreError> {
        let (token, _) = self.access().await?;
        let bearer = format!("bearer {token}");
        let headers = [("authorization", bearer.as_str())];

        let mut records: Vec<Record> = Vec::new();
        let mut cursor: Option<String> = None;
        for _ in 0..MAX_PAGES {
            let mut url = format!("{}/library/api/public/items?includeMetadata=true", self.urls.library);
            if let Some(c) = &cursor {
                url.push_str(&format!("&{}", form_encode(&[("cursor", c)])));
            }
            let page: Page = self.http.get_json(&url, &headers).await?;
            records.extend(page.records);
            let next = page.meta.and_then(|m| m.next_cursor).filter(|c| !c.is_empty());
            if next.is_none() || next == cursor {
                break;
            }
            cursor = next;
        }

        // Só o que é da loja pública e não é da Unreal (assets do Marketplace/Fab).
        let mut seen = HashSet::new();
        records.retain(|r| {
            !r.app_name.is_empty()
                && r.sandbox_type.eq_ignore_ascii_case("PUBLIC")
                && r.namespace != "ue"
                && seen.insert(r.app_name.clone())
        });

        let mut out = Owned::default();
        let mut by_namespace: BTreeMap<&str, Vec<&Record>> = BTreeMap::new();
        for r in &records {
            if known.contains(&r.app_name) {
                out.links.push((r.app_name.clone(), r.namespace.clone()));
            } else if safe_namespace(&r.namespace) {
                by_namespace.entry(r.namespace.as_str()).or_default().push(r);
            }
        }
        for (ns, recs) in by_namespace {
            let items = match self.catalog_games(&token, ns, &recs).await {
                Ok(i) => i,
                // Falha de um namespace não derruba o resto: ele volta na próxima atualização.
                Err(ProviderError::RateLimited { .. }) => {
                    out.incomplete = Some(StoreError::RateLimited);
                    break;
                }
                // Sem rede, os outros namespaces também falhariam, cada um esperando o tempo limite.
                Err(ProviderError::Network(m)) => {
                    out.incomplete = Some(StoreError::Network(m));
                    break;
                }
                // Namespace retirado da loja: os itens ficam ligados para não serem pedidos de novo.
                Err(ProviderError::Http(404)) => {
                    out.links.extend(recs.iter().map(|r| (r.app_name.clone(), r.namespace.clone())));
                    continue;
                }
                Err(e) => {
                    tracing::warn!(error = %e, "catálogo da Epic indisponível para um namespace");
                    continue;
                }
            };
            for r in recs {
                let Some(item) = items.get(&r.catalog_item_id) else { continue };
                out.links.push((r.app_name.clone(), r.namespace.clone()));
                let title = item.title.trim();
                if item.is_game() && !title.is_empty() {
                    out.games.push(OwnedGame { source_id: r.app_name.clone(), name: title.to_string() });
                }
            }
        }
        Ok(out)
    }

    async fn login(&self, code: &str) -> Result<String, StoreError> {
        let token = self
            .exchange(&[("grant_type", "authorization_code"), ("code", code.trim()), ("token_type", "eg1")])
            .await
            .map_err(|e| match e {
                ProviderError::Http(400..=403) => StoreError::LoginFailed,
                other => other.into(),
            })?;
        let name = token.display_name.clone().filter(|n| !n.is_empty()).unwrap_or_else(|| "Epic".into());
        self.save(&Saved {
            refresh_token: token.refresh_token,
            account_id: token.account_id.clone(),
            name: name.clone(),
        })?;
        *self.access.lock().await = Some(Access {
            token: token.access_token,
            account_id: token.account_id,
            expires_at: self.clock.now() + token.expires_in,
        });
        Ok(name)
    }

    fn logout(&self) {
        let _ = self.credentials.delete(KEY_EPIC_SESSION);
        if let Ok(mut a) = self.access.try_lock() {
            *a = None;
        }
    }
}

// --- Conquistas ---

const Q_DEFS: &str = "query Achievement($sandboxId: String!, $locale: String!) { Achievement { productAchievementsRecordBySandbox(sandboxId: $sandboxId, locale: $locale) { achievements { achievement { name hidden unlockedDisplayName lockedDisplayName unlockedDescription lockedDescription unlockedIconLink lockedIconLink rarity { percent } } } } } }";
const Q_PLAYER: &str = "query PlayerAchievement($epicAccountId: String!, $sandboxId: String!) { PlayerAchievement { playerAchievementGameRecordsBySandbox(epicAccountId: $epicAccountId, sandboxId: $sandboxId) { records { playerAchievements { playerAchievement { unlocked unlockDate achievementName } } } } } }";

pub struct EpicAchievements {
    library: Arc<EpicLibrary>,
    db: Arc<Db>,
}

impl EpicAchievements {
    pub fn new(library: Arc<EpicLibrary>, db: Arc<Db>) -> Self {
        Self { library, db }
    }

    async fn query(&self, token: &str, query: &str, variables: Value) -> Result<Value, ProviderError> {
        let bearer = format!("bearer {token}");
        let body = json!({ "query": query, "variables": variables });
        self.library
            .http
            .post_json(&self.library.urls.graphql, &[("authorization", bearer.as_str())], &body)
            .await
    }
}

fn text(v: &Value, key: &str) -> Option<String> {
    v.get(key).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).map(str::to_string)
}

#[async_trait]
impl AchievementSource for EpicAchievements {
    fn name(&self) -> &'static str {
        "epic"
    }

    fn handles(&self, game: &Game) -> bool {
        game.source == SourceId::Epic && self.library.connected()
    }

    async fn fetch(&self, game: &Game, lang: &str) -> Result<Option<AchievementSet>, ProviderError> {
        let namespace = StoreLinks::get(&self.db, SourceId::Epic, &game.source_id)
            .map_err(|e| ProviderError::Network(e.to_string()))?;
        // Sem o namespace (a lista de compras ainda não rodou) não há como perguntar.
        let Some(namespace) = namespace.filter(|n| safe_namespace(n)) else {
            return Ok(None);
        };
        let (token, account) = self.library.access().await.map_err(to_provider)?;
        let locale = if lang.starts_with("pt") { "pt-BR" } else { "en-US" };

        let defs_reply = self
            .query(&token, Q_DEFS, json!({ "sandboxId": namespace, "locale": locale }))
            .await?;
        let list = defs_reply
            .pointer("/data/Achievement/productAchievementsRecordBySandbox/achievements")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let defs: Vec<AchievementDef> = list
            .iter()
            .filter_map(|a| a.get("achievement"))
            .filter_map(|a| {
                let api_name = text(a, "name")?;
                Some(AchievementDef {
                    name: text(a, "unlockedDisplayName").or_else(|| text(a, "lockedDisplayName")).unwrap_or_else(|| api_name.clone()),
                    description: text(a, "unlockedDescription").or_else(|| text(a, "lockedDescription")).unwrap_or_default(),
                    hidden: a.get("hidden").and_then(Value::as_bool).unwrap_or(false),
                    icon_url: text(a, "unlockedIconLink"),
                    icon_locked_url: text(a, "lockedIconLink"),
                    rarity: a.pointer("/rarity/percent").and_then(Value::as_f64).map(|p| p as f32),
                    api_name,
                })
            })
            .collect();
        if defs.is_empty() {
            return Ok(None);
        }

        let mine_reply = self
            .query(&token, Q_PLAYER, json!({ "epicAccountId": account, "sandboxId": namespace }))
            .await?;
        let mine = mine_reply
            .pointer("/data/PlayerAchievement/playerAchievementGameRecordsBySandbox/records/0/playerAchievements")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let mut unlocked = Vec::new();
        for d in &defs {
            let found = mine.iter().filter_map(|p| p.get("playerAchievement")).find(|p| {
                text(p, "achievementName").as_deref() == Some(d.api_name.as_str())
                    && p.get("unlocked").and_then(Value::as_bool) == Some(true)
            });
            if let Some(p) = found {
                let at = text(p, "unlockDate").and_then(|s| iso_unix(&s)).unwrap_or(0);
                unlocked.push((d.api_name.clone(), at));
            }
        }
        Ok(Some(AchievementSet { defs, unlocked, ..Default::default() }))
    }
}
