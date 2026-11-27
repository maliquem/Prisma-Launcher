//! IGDB (Twitch): texto e arte. Autenticação por client credentials, com o token
//! guardado em memória até um minuto antes de expirar. O token vale só para o par
//! client_id/secret que o pediu e é descartado quando a API responde 401.
//!
//! Sem credenciais próprias no cofre, usa o proxy (`proxy/igdb-worker`), que guarda as da
//! Twitch e recebe a mesma consulta sem autenticação. Com credenciais próprias, o proxy não é
//! usado (a cota é da pessoa).

use std::sync::Arc;

use async_trait::async_trait;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use tokio::sync::Mutex;

use super::{
    ArtKind, Candidate, Fetched, Field, Http, MAX_SCREENSHOTS, MetadataProvider, ProviderError,
    score,
};
use crate::clock::Clock;
use crate::library::Game;
use crate::sources::SourceId;
use crate::sys::credentials::{Credentials, KEY_IGDB_CLIENT_ID, KEY_IGDB_CLIENT_SECRET};

pub const DEFAULT_TOKEN_URL: &str = "https://id.twitch.tv/oauth2/token";
pub const DEFAULT_API_URL: &str = "https://api.igdb.com/v4";

const IMAGE_BASE: &str = "https://images.igdb.com/igdb/image/upload";
/// Folga antes do fim da validade do token, em segundos.
const TOKEN_MARGIN: i64 = 60;

/// Endereço do proxy, lido a cada consulta (a configuração muda com o launcher aberto).
pub type ProxyUrl = Arc<dyn Fn() -> Option<String> + Send + Sync>;

pub struct Igdb {
    http: Arc<Http>,
    credentials: Arc<dyn Credentials>,
    clock: Arc<dyn Clock>,
    token_url: String,
    api_url: String,
    token: Mutex<Option<CachedToken>>,
    /// Par recusado pelo Twitch: não sai mais pela rede até ser trocado.
    rejected: std::sync::Mutex<Option<(String, String)>>,
    proxy: Option<ProxyUrl>,
}

/// Como a consulta se autentica.
enum Auth {
    Own(String, String),
    Proxy(String),
}

struct CachedToken {
    client_id: String,
    client_secret: String,
    token: String,
    expires_at: i64,
}

impl Igdb {
    pub fn new(
        http: Arc<Http>,
        credentials: Arc<dyn Credentials>,
        clock: Arc<dyn Clock>,
        token_url: impl Into<String>,
        api_url: impl Into<String>,
    ) -> Igdb {
        Igdb {
            http,
            credentials,
            clock,
            token_url: token_url.into(),
            api_url: api_url.into().trim_end_matches('/').to_string(),
            token: Mutex::new(None),
            rejected: std::sync::Mutex::new(None),
            proxy: None,
        }
    }

    /// Liga o proxy como alternativa para quem não tem credenciais próprias.
    pub fn with_proxy(mut self, proxy: ProxyUrl) -> Igdb {
        self.proxy = Some(proxy);
        self
    }

    /// Credenciais próprias primeiro; sem elas, o proxy (só http/https); sem nenhum, `NoCredentials`.
    fn auth(&self) -> Result<Auth, ProviderError> {
        if let Ok((id, secret)) = self.client_pair() {
            return Ok(Auth::Own(id, secret));
        }
        let url = self.proxy.as_ref().and_then(|p| p())
            .map(|u| u.trim().trim_end_matches('/').to_string())
            .filter(|u| reqwest::Url::parse(u).is_ok_and(|p| matches!(p.scheme(), "http" | "https")));
        url.map(Auth::Proxy).ok_or(ProviderError::NoCredentials)
    }

    fn client_pair(&self) -> Result<(String, String), ProviderError> {
        let get = |k: &str| {
            self.credentials
                .get(k)
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty())
        };
        match (get(KEY_IGDB_CLIENT_ID), get(KEY_IGDB_CLIENT_SECRET)) {
            (Some(id), Some(secret)) => Ok((id, secret)),
            _ => Err(ProviderError::NoCredentials),
        }
    }

    /// Devolve o token válido para este par de credenciais, pedindo outro se o atual
    /// venceu (ou vence em menos de 60 s) ou foi emitido para outras credenciais.
    async fn token(&self, client_id: &str, client_secret: &str) -> Result<String, ProviderError> {
        let pair = (client_id.to_string(), client_secret.to_string());
        if self.rejected.lock().unwrap().as_ref() == Some(&pair) {
            return Err(ProviderError::NoCredentials);
        }
        let mut guard = self.token.lock().await;
        if let Some(t) = guard.as_ref()
            && t.client_id == client_id
            && t.client_secret == client_secret
            && self.clock.now() < t.expires_at - TOKEN_MARGIN
        {
            return Ok(t.token.clone());
        }
        let url = reqwest::Url::parse_with_params(
            &self.token_url,
            [
                ("client_id", client_id),
                ("client_secret", client_secret),
                ("grant_type", "client_credentials"),
            ],
        )
        .map_err(|e| ProviderError::Parse(e.to_string()))?;
        let t: TokenResponse = match self.http.post_text(url.as_str(), &[], String::new()).await {
            Ok(t) => t,
            Err(ProviderError::Http(400 | 401 | 403)) => {
                tracing::warn!("igdb: client id/secret recusados; só volta com um par novo");
                *self.rejected.lock().unwrap() = Some(pair);
                return Err(ProviderError::NoCredentials);
            }
            Err(e) => return Err(e),
        };
        *guard = Some(CachedToken {
            client_id: client_id.to_string(),
            client_secret: client_secret.to_string(),
            token: t.access_token.clone(),
            expires_at: self.clock.now() + t.expires_in,
        });
        Ok(t.access_token)
    }

    /// Descarta o token guardado se ainda for `rejected`.
    async fn forget_token(&self, rejected: &str) {
        let mut guard = self.token.lock().await;
        if guard.as_ref().is_some_and(|t| t.token == rejected) {
            *guard = None;
        }
    }

    /// Consulta a API. Em 401 descarta o token e tenta uma vez com um novo.
    async fn query<T: DeserializeOwned>(
        &self,
        endpoint: &str,
        body: String,
    ) -> Result<T, ProviderError> {
        let (id, secret) = match self.auth()? {
            Auth::Own(id, secret) => (id, secret),
            Auth::Proxy(base) => {
                return self.http.post_text(&format!("{base}/{endpoint}"), &[], body).await;
            }
        };
        let url = format!("{}/{endpoint}", self.api_url);
        let mut retried = false;
        loop {
            let token = self.token(&id, &secret).await?;
            let auth = format!("Bearer {token}");
            let headers = [("Client-ID", id.as_str()), ("Authorization", auth.as_str())];
            match self.http.post_text(&url, &headers, body.clone()).await {
                Err(ProviderError::Http(401)) if !retried => {
                    tracing::info!("igdb: token recusado (401); pedindo outro");
                    self.forget_token(&token).await;
                    retried = true;
                }
                other => return other,
            }
        }
    }

    async fn find_by_store(&self, game: &Game) -> Result<Vec<Candidate>, ProviderError> {
        let source = match game.source {
            SourceId::Steam => 1,
            SourceId::Gog => 5,
            SourceId::Epic => 26,
            // O IGDB guarda o id da Microsoft Store, que o pacote não tem: o Xbox vai pelo nome.
            SourceId::Xbox | SourceId::Manual | SourceId::Emulator | SourceId::Recomp => return Ok(Vec::new()),
        };
        let body = format!(
            "fields game.name,game.first_release_date,game.cover.url; \
             where external_game_source = {source} & uid = \"{}\"; limit 1;",
            escape(&game.source_id)
        );
        let rows: Vec<ExternalGame> = self.query("external_games", body).await?;
        Ok(rows
            .into_iter()
            .filter_map(|r| r.game)
            .map(|g| Candidate {
                provider: "igdb",
                provider_id: g.id.to_string(),
                year: g.first_release_date.map(|t| civil_from_unix(t).0),
                cover_url: g
                    .cover
                    .and_then(|c| c.url)
                    .map(|u| cover_url_from_thumb(&u)),
                name: g.name,
                confidence: 1.0,
            })
            .collect())
    }
}

impl Igdb {
    /// O `slug` do jogo, o nome no endereço que o Backloggd usa (`/games/<slug>/`).
    pub async fn slug(&self, id: i64) -> Result<Option<String>, ProviderError> {
        #[derive(Deserialize)]
        struct S {
            slug: Option<String>,
        }
        let rows: Vec<S> = self.query("games", format!("fields slug; where id = {id};")).await?;
        Ok(rows.into_iter().next().and_then(|s| s.slug).filter(|s| !s.trim().is_empty()))
    }
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    expires_in: i64,
}

#[derive(Deserialize)]
struct ExternalGame {
    game: Option<IgdbGame>,
}

#[derive(Deserialize)]
struct IgdbGame {
    id: i64,
    #[serde(default)]
    name: String,
    first_release_date: Option<i64>,
    cover: Option<Cover>,
    #[serde(default)]
    platforms: Vec<Abbreviated>,
}

#[derive(Deserialize)]
struct Cover {
    url: Option<String>,
}

#[derive(Deserialize)]
struct Detail {
    name: Option<String>,
    summary: Option<String>,
    first_release_date: Option<i64>,
    #[serde(default)]
    genres: Vec<Named>,
    #[serde(default)]
    involved_companies: Vec<Involved>,
    #[serde(default)]
    platforms: Vec<Abbreviated>,
    #[serde(default)]
    release_dates: Vec<ReleaseDate>,
    cover: Option<ImageRef>,
    #[serde(default)]
    artworks: Vec<ImageRef>,
    #[serde(default)]
    screenshots: Vec<ImageRef>,
    aggregated_rating: Option<f64>,
    /// Séries (o antigo `collection`).
    #[serde(default)]
    collections: Vec<Named>,
    #[serde(default)]
    age_ratings: Vec<AgeRating>,
    #[serde(default)]
    websites: Vec<Website>,
}

#[derive(Deserialize)]
struct AgeRating {
    organization: Option<Named>,
    rating_category: Option<RatingCategory>,
}

#[derive(Deserialize)]
struct RatingCategory {
    rating: Option<String>,
}

#[derive(Deserialize)]
struct Website {
    url: Option<String>,
}

/// "PEGI 18" de preferência; senão a primeira classificação que vier.
fn age_rating(d: &Detail) -> Option<String> {
    let all: Vec<(String, String)> = d
        .age_ratings
        .iter()
        .filter_map(|a| {
            let org = a.organization.as_ref()?.name.trim().to_string();
            let r = a.rating_category.as_ref()?.rating.as_deref()?.trim().to_string();
            (!r.is_empty()).then_some((org, r))
        })
        .collect();
    let (org, r) = all.iter().find(|(o, _)| o == "PEGI").or(all.first())?;
    Some(format!("{org} {r}").trim().to_string())
}

/// Links em JSON, `[{"name": host, "url": ...}]`, só http(s).
fn links_json(d: &Detail) -> Option<String> {
    let links: Vec<serde_json::Value> = d
        .websites
        .iter()
        .filter_map(|w| {
            let url = w.url.as_deref()?.trim();
            let parsed = reqwest::Url::parse(url).ok()?;
            if !matches!(parsed.scheme(), "http" | "https") {
                return None;
            }
            let host = parsed.host_str()?.trim_start_matches("www.").to_string();
            Some(serde_json::json!({ "name": host, "url": url }))
        })
        .collect();
    (!links.is_empty()).then(|| serde_json::Value::Array(links).to_string())
}

#[derive(Deserialize)]
struct Named {
    name: String,
}

#[derive(Deserialize)]
struct Abbreviated {
    abbreviation: Option<String>,
}

#[derive(Deserialize)]
struct ReleaseDate {
    date: Option<i64>,
    platform: Option<Abbreviated>,
}

/// Plataformas pela abreviação, a do lançamento mais antigo na frente (é a que um recomp
/// sem marca usa). Sem data, mantém a ordem do IGDB, depois das datadas.
fn platforms_by_release(d: &Detail) -> Vec<String> {
    let mut dated: Vec<(i64, &str)> = d
        .release_dates
        .iter()
        .filter_map(|r| Some((r.date?, r.platform.as_ref()?.abbreviation.as_deref()?)))
        .collect();
    dated.sort_by_key(|(t, _)| *t);
    let mut out: Vec<String> = Vec::new();
    let rest = d.platforms.iter().filter_map(|p| p.abbreviation.as_deref());
    for p in dated.into_iter().map(|(_, p)| p).chain(rest) {
        if !out.iter().any(|o| o == p) {
            out.push(p.to_string());
        }
    }
    out
}

#[derive(Deserialize)]
struct Involved {
    #[serde(default)]
    developer: bool,
    #[serde(default)]
    publisher: bool,
    company: Option<Named>,
}

#[derive(Deserialize)]
struct ImageRef {
    image_id: Option<String>,
}

/// Escapa `\` e `"` para uma string Apicalypse entre aspas.
fn escape(s: &str) -> String {
    s.replace('\\', "\\\\").replace('"', "\\\"")
}

/// A API devolve `//images.igdb.com/.../t_thumb/<id>.jpg`; troca por https e `t_cover_big`.
fn cover_url_from_thumb(url: &str) -> String {
    let url = if url.starts_with("//") {
        format!("https:{url}")
    } else {
        url.to_string()
    };
    url.replace("/t_thumb/", "/t_cover_big/")
}

fn image_url(size: &str, image_id: &str) -> String {
    format!("{IMAGE_BASE}/{size}/{image_id}.jpg")
}

/// (ano, mês, dia) UTC de um instante Unix em segundos.
pub(super) fn civil_from_unix(secs: i64) -> (i32, u32, u32) {
    // Algoritmo de Howard Hinnant (civil_from_days).
    let z = secs.div_euclid(86_400) + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let y = (yoe + era * 400 + i64::from(m <= 2)) as i32;
    (y, m, d)
}

fn non_empty(s: Option<String>) -> Option<String> {
    s.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

#[async_trait]
impl MetadataProvider for Igdb {
    fn name(&self) -> &'static str {
        "igdb"
    }

    fn fields(&self) -> &'static [Field] {
        &[
            Field::Name,
            Field::Description,
            Field::Genres,
            Field::ReleaseDate,
            Field::Developer,
            Field::Publisher,
            Field::Platforms,
            Field::CriticScore,
            Field::CriticSource,
            Field::Series,
            Field::AgeRating,
            Field::Links,
        ]
    }

    fn art(&self) -> &'static [ArtKind] {
        &[ArtKind::Cover, ArtKind::Background]
    }

    async fn find(&self, game: &Game) -> Result<Vec<Candidate>, ProviderError> {
        // Valida as credenciais (ou o proxy) antes de qualquer consulta.
        self.auth()?;
        let by_store = self.find_by_store(game).await?;
        if !by_store.is_empty() {
            return Ok(by_store);
        }
        let body = format!(
            "search \"{}\"; fields name,first_release_date,cover.url,platforms.abbreviation; limit 10;",
            escape(&game.name)
        );
        let rows: Vec<IgdbGame> = self.query("games", body).await?;
        // ROM: o lançamento na plataforma da pasta ganha do de mesmo nome em outra (remakes, ports).
        let wanted = match &game.launch {
            crate::sources::LaunchSpec::Emulator { platform, .. } => Some(crate::platform::alias(platform)),
            _ => None,
        };
        Ok(rows
            .into_iter()
            .map(|g| Candidate {
                provider: "igdb",
                confidence: {
                    let on_platform = wanted.as_ref().is_some_and(|w| {
                        g.platforms
                            .iter()
                            .filter_map(|p| p.abbreviation.as_deref())
                            .any(|a| crate::platform::alias(a) == *w)
                    });
                    let base = score(&game.name, &g.name);
                    // O bônus para em 0,99: só o nome igual é exato ("Tekken" não empata com "Tekken 2").
                    if on_platform {
                        if base >= 1.0 { 1.0 } else { (base + 0.1).min(0.99) }
                    } else if wanted.is_some() {
                        base * 0.9
                    } else {
                        base
                    }
                },
                provider_id: g.id.to_string(),
                year: g.first_release_date.map(|t| civil_from_unix(t).0),
                cover_url: g
                    .cover
                    .and_then(|c| c.url)
                    .map(|u| cover_url_from_thumb(&u)),
                name: g.name,
            })
            .collect())
    }

    async fn fetch(&self, c: &Candidate) -> Result<Fetched, ProviderError> {
        let id: i64 = c
            .provider_id
            .parse()
            .map_err(|_| ProviderError::Parse(format!("id do IGDB inválido: {}", c.provider_id)))?;
        let body = format!(
            "fields name,summary,genres.name,first_release_date,involved_companies.developer,\
             involved_companies.publisher,involved_companies.company.name,\
             platforms.abbreviation,release_dates.date,release_dates.platform.abbreviation,\
             cover.image_id,artworks.image_id,screenshots.image_id,aggregated_rating,\
             collections.name,age_ratings.organization.name,age_ratings.rating_category.rating,\
             websites.url; where id = {id};"
        );
        let rows: Vec<Detail> = self.query("games", body).await?;
        let Some(d) = rows.into_iter().next() else {
            return Ok(Fetched::default());
        };
        let mut text = Vec::new();
        if let Some(v) = non_empty(d.name.clone()) {
            text.push((Field::Name, v));
        }
        if let Some(v) = non_empty(d.summary.clone()) {
            text.push((Field::Description, v));
        }
        let genres: Vec<&str> = d.genres.iter().map(|g| g.name.as_str()).collect();
        if !genres.is_empty() {
            text.push((Field::Genres, genres.join(", ")));
        }
        if let Some(t) = d.first_release_date {
            let (y, m, day) = civil_from_unix(t);
            text.push((Field::ReleaseDate, format!("{y:04}-{m:02}-{day:02}")));
        }
        let platforms = platforms_by_release(&d);
        if !platforms.is_empty() {
            text.push((Field::Platforms, platforms.join(", ")));
        }
        let company = |pick: fn(&Involved) -> bool| {
            d.involved_companies
                .iter()
                .find(|i| pick(i))
                .and_then(|i| i.company.as_ref())
                .map(|c| c.name.clone())
        };
        if let Some(v) = company(|i| i.developer) {
            text.push((Field::Developer, v));
        }
        if let Some(v) = company(|i| i.publisher) {
            text.push((Field::Publisher, v));
        }
        if let Some(r) = d.aggregated_rating.map(|r| r.round() as i64).filter(|r| (0..=100).contains(r)) {
            text.push((Field::CriticScore, r.to_string()));
            text.push((Field::CriticSource, "igdb".into()));
        }
        // A série é um valor só na tela de edição: fica a primeira.
        if let Some(s) = non_empty(d.collections.first().map(|s| s.name.clone())) {
            text.push((Field::Series, s));
        }
        if let Some(v) = age_rating(&d) {
            text.push((Field::AgeRating, v));
        }
        if let Some(v) = links_json(&d) {
            text.push((Field::Links, v));
        }
        let mut art = Vec::new();
        if let Some(id) = d.cover.and_then(|c| c.image_id) {
            art.push((ArtKind::Cover, image_url("t_cover_big", &id)));
        }
        if let Some(id) = d.artworks.into_iter().find_map(|a| a.image_id) {
            art.push((ArtKind::Background, image_url("t_1080p", &id)));
        }
        let screenshots = d
            .screenshots
            .into_iter()
            .filter_map(|s| s.image_id)
            .take(MAX_SCREENSHOTS)
            .map(|id| image_url("t_1080p", &id))
            .collect();
        Ok(Fetched {
            text,
            art,
            screenshots,
        })
    }
}
