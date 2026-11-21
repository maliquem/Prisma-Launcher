//! Arte do SteamGridDB (capa, fundo, logotipo, ícone). Só arte, sem texto.

use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use serde::de::DeserializeOwned;

use super::{ArtKind, Candidate, Fetched, Field, Http, MetadataProvider, ProviderError, score};
use crate::library::Game;
use crate::sources::SourceId;
use crate::sys::credentials::{Credentials, KEY_STEAMGRIDDB};

pub const DEFAULT_BASE_URL: &str = "https://www.steamgriddb.com/api/v2";

pub struct SteamGridDb {
    http: Arc<Http>,
    credentials: Arc<dyn Credentials>,
    base_url: String,
    /// A chave que o servidor recusou (401/403): não é usada de novo até mudar.
    rejected: Mutex<Option<String>>,
}

impl SteamGridDb {
    pub fn new(
        http: Arc<Http>,
        credentials: Arc<dyn Credentials>,
        base_url: impl Into<String>,
    ) -> SteamGridDb {
        SteamGridDb {
            http,
            credentials,
            base_url: base_url.into().trim_end_matches('/').to_string(),
            rejected: Mutex::new(None),
        }
    }

    /// GET com a chave lida na hora, para que uma chave nova valha sem reiniciar. Chave
    /// recusada (401/403) vira `NoCredentials` e não sai mais pela rede até ser trocada.
    async fn get<T: DeserializeOwned>(&self, url: &str) -> Result<T, ProviderError> {
        let key = self
            .credentials
            .get(KEY_STEAMGRIDDB)
            .filter(|k| !k.trim().is_empty())
            .ok_or(ProviderError::NoCredentials)?;
        if self.rejected.lock().unwrap().as_ref() == Some(&key) {
            return Err(ProviderError::NoCredentials);
        }
        let auth = format!("Bearer {}", key.trim());
        match self.http.get_json::<Envelope<T>>(url, &[("Authorization", &auth)]).await {
            Ok(env) => Ok(env.data),
            Err(ProviderError::Http(401 | 403)) => {
                tracing::warn!("steamgriddb: chave recusada; só volta com uma chave nova");
                *self.rejected.lock().unwrap() = Some(key);
                Err(ProviderError::NoCredentials)
            }
            Err(e) => Err(e),
        }
    }

    fn search_url(&self, name: &str) -> Result<String, ProviderError> {
        let mut url = reqwest::Url::parse(&format!("{}/search/autocomplete/", self.base_url))
            .map_err(|e| ProviderError::Parse(e.to_string()))?;
        url.path_segments_mut()
            .map_err(|_| ProviderError::Parse("url base inválida".into()))?
            .pop_if_empty()
            .push(name);
        Ok(url.to_string())
    }
}

#[derive(Deserialize)]
struct Envelope<T> {
    data: T,
}

#[derive(Deserialize)]
struct SgdbGame {
    id: i64,
    name: String,
    release_date: Option<i64>,
}

#[derive(Deserialize)]
struct SgdbImage {
    url: String,
    #[serde(default)]
    thumb: Option<String>,
    #[serde(default)]
    width: u32,
    #[serde(default)]
    height: u32,
}

/// Uma arte que a busca do SteamGridDB oferece na tela "Editar jogo".
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtCandidate {
    pub url: String,
    pub thumb_url: String,
    pub width: u32,
    pub height: u32,
}

impl SteamGridDb {
    fn art_url(&self, kind: ArtKind, id: &str) -> String {
        let b = &self.base_url;
        match kind {
            ArtKind::Cover => format!("{b}/grids/game/{id}?dimensions=600x900"),
            ArtKind::Background => format!("{b}/heroes/game/{id}"),
            ArtKind::Logo => format!("{b}/logos/game/{id}"),
            ArtKind::Icon => format!("{b}/icons/game/{id}"),
            // "Steam Horizontal": 460×215 ocupa menos espaço; 920×430 entra só como reserva.
            ArtKind::Banner => format!("{b}/grids/game/{id}?dimensions=460x215,920x430"),
        }
    }

    /// Todas as artes de `kind` do jogo mais parecido. Jogo não achado: lista vazia.
    pub async fn search_art(&self, game: &Game, kind: ArtKind) -> Result<Vec<ArtCandidate>, ProviderError> {
        let found = self.find(game).await?;
        let Some(best) = found.iter().max_by(|a, b| a.confidence.total_cmp(&b.confidence)) else {
            return Ok(Vec::new());
        };
        let images: Vec<SgdbImage> = match self.get(&self.art_url(kind, &best.provider_id)).await {
            Ok(v) => v,
            Err(ProviderError::Http(404)) => Vec::new(),
            Err(e) => return Err(e),
        };
        Ok(images
            .into_iter()
            .map(|i| ArtCandidate {
                thumb_url: i.thumb.unwrap_or_else(|| i.url.clone()),
                url: i.url,
                width: i.width,
                height: i.height,
            })
            .collect())
    }
}

#[async_trait]
impl MetadataProvider for SteamGridDb {
    fn name(&self) -> &'static str {
        "steamgriddb"
    }

    fn fields(&self) -> &'static [Field] {
        &[]
    }

    fn art(&self) -> &'static [ArtKind] {
        &[
            ArtKind::Cover,
            ArtKind::Background,
            ArtKind::Logo,
            ArtKind::Icon,
            ArtKind::Banner,
        ]
    }

    async fn find(&self, game: &Game) -> Result<Vec<Candidate>, ProviderError> {
        let store_url = match game.source {
            SourceId::Steam => Some(format!("{}/games/steam/{}", self.base_url, game.source_id)),
            SourceId::Gog => Some(format!("{}/games/gog/{}", self.base_url, game.source_id)),
            SourceId::Epic | SourceId::Xbox | SourceId::Manual | SourceId::Emulator | SourceId::Recomp => None,
        };
        if let Some(url) = store_url {
            match self.get::<SgdbGame>(&url).await {
                Ok(g) => {
                    return Ok(vec![Candidate {
                        provider: "steamgriddb",
                        provider_id: g.id.to_string(),
                        year: g.release_date.map(year_of),
                        name: g.name,
                        cover_url: None,
                        confidence: 1.0,
                    }]);
                }
                // Jogo desconhecido na loja: cai para a busca por nome.
                Err(ProviderError::Http(404)) => {}
                Err(e) => return Err(e),
            }
        }
        let url = self.search_url(&game.name)?;
        let found: Vec<SgdbGame> = self.get(&url).await?;
        Ok(found
            .into_iter()
            .map(|g| Candidate {
                provider: "steamgriddb",
                confidence: score(&game.name, &g.name),
                provider_id: g.id.to_string(),
                year: g.release_date.map(year_of),
                name: g.name,
                cover_url: None,
            })
            .collect())
    }

    async fn fetch(&self, c: &Candidate) -> Result<Fetched, ProviderError> {
        let id = &c.provider_id;
        let endpoints = [ArtKind::Cover, ArtKind::Background, ArtKind::Logo, ArtKind::Icon, ArtKind::Banner]
            .map(|k| (k, self.art_url(k, id)));
        let mut art = Vec::new();
        for (kind, url) in endpoints {
            let images: Vec<SgdbImage> = match self.get(&url).await {
                Ok(v) => v,
                Err(ProviderError::Http(404)) => continue,
                Err(e) => return Err(e),
            };
            // Banner: o 460×215 primeiro; sem ele, o que vier (a ordem do site é mantida).
            let pick = images.into_iter().min_by_key(|i| kind == ArtKind::Banner && i.width != 460);
            if let Some(first) = pick {
                art.push((kind, first.url));
            }
        }
        Ok(Fetched {
            text: Vec::new(),
            art,
            ..Default::default()
        })
    }
}

/// Ano (UTC) de um instante Unix em segundos.
fn year_of(secs: i64) -> i32 {
    super::igdb::civil_from_unix(secs).0
}
