//! Arte do SteamGridDB (capa, fundo, logotipo, ícone). Só arte, sem texto.

use std::sync::Arc;

use async_trait::async_trait;
use serde::Deserialize;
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
        }
    }

    /// GET com a chave lida na hora, para que uma chave nova valha sem reiniciar.
    async fn get<T: DeserializeOwned>(&self, url: &str) -> Result<T, ProviderError> {
        let key = self
            .credentials
            .get(KEY_STEAMGRIDDB)
            .filter(|k| !k.trim().is_empty())
            .ok_or(ProviderError::NoCredentials)?;
        let auth = format!("Bearer {}", key.trim());
        let env: Envelope<T> = self.http.get_json(url, &[("Authorization", &auth)]).await?;
        Ok(env.data)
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
        ]
    }

    async fn find(&self, game: &Game) -> Result<Vec<Candidate>, ProviderError> {
        let store_url = match game.source {
            SourceId::Steam => Some(format!("{}/games/steam/{}", self.base_url, game.source_id)),
            SourceId::Gog => Some(format!("{}/games/gog/{}", self.base_url, game.source_id)),
            SourceId::Epic | SourceId::Manual => None,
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
        let endpoints = [
            (
                ArtKind::Cover,
                format!("{}/grids/game/{id}?dimensions=600x900", self.base_url),
            ),
            (
                ArtKind::Background,
                format!("{}/heroes/game/{id}", self.base_url),
            ),
            (ArtKind::Logo, format!("{}/logos/game/{id}", self.base_url)),
            (ArtKind::Icon, format!("{}/icons/game/{id}", self.base_url)),
        ];
        let mut art = Vec::new();
        for (kind, url) in endpoints {
            let images: Vec<SgdbImage> = match self.get(&url).await {
                Ok(v) => v,
                Err(ProviderError::Http(404)) => continue,
                Err(e) => return Err(e),
            };
            if let Some(first) = images.into_iter().next() {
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
