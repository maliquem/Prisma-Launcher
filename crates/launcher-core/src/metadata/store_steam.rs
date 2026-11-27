//! Texto da loja da Steam (`appdetails`). Só jogos da fonte Steam.

use std::collections::HashMap;
use std::sync::Arc;

use async_trait::async_trait;
use serde::Deserialize;

use super::{
    ArtKind, Candidate, Fetched, Field, Http, MAX_SCREENSHOTS, MetadataProvider, ProviderError,
};
use crate::library::Game;
use crate::sources::SourceId;

pub const DEFAULT_BASE_URL: &str = "https://store.steampowered.com";

pub struct SteamStore {
    http: Arc<Http>,
    base_url: String,
}

impl SteamStore {
    pub fn new(http: Arc<Http>, base_url: impl Into<String>) -> SteamStore {
        SteamStore {
            http,
            base_url: base_url.into().trim_end_matches('/').to_string(),
        }
    }

    /// Nota da comunidade pelo `appreviews`. Falha que passa (limite, rede, 5xx) volta como erro, para
    /// a fila tentar de novo em vez de gravar o jogo sem nota para sempre; as outras só deixam a nota vazia.
    async fn community(&self, appid: &str) -> Result<Option<i64>, ProviderError> {
        let url = format!(
            "{}/appreviews/{appid}?json=1&language=all&purchase_type=all&num_per_page=0",
            self.base_url
        );
        match self.http.get_json::<Reviews>(&url, &[]).await {
            Ok(r) => Ok(r.query_summary.and_then(|s| community_score(s.total_positive, s.total_reviews))),
            Err(e @ (ProviderError::RateLimited { .. } | ProviderError::Network(_))) => Err(e),
            Err(ProviderError::Http(s)) if s >= 500 => Err(ProviderError::Http(s)),
            Err(e) => {
                tracing::debug!(appid, error = %e, "sem avaliações da Steam");
                Ok(None)
            }
        }
    }
}

#[derive(Deserialize)]
struct Entry {
    #[serde(default)]
    success: bool,
    data: Option<Details>,
}

#[derive(Deserialize, Default)]
struct Details {
    name: Option<String>,
    short_description: Option<String>,
    #[serde(default)]
    genres: Vec<Genre>,
    release_date: Option<ReleaseDate>,
    #[serde(default)]
    developers: Vec<String>,
    #[serde(default)]
    publishers: Vec<String>,
    #[serde(default)]
    screenshots: Vec<Screenshot>,
    metacritic: Option<Metacritic>,
    /// Categorias da loja ("Single-player", "Steam Achievements"): viram recursos.
    #[serde(default)]
    categories: Vec<Genre>,
    /// Idade mínima; a Steam manda número ou texto.
    #[serde(default)]
    required_age: serde_json::Value,
}

#[derive(Deserialize)]
struct Metacritic {
    score: Option<i64>,
}

#[derive(Deserialize)]
struct Reviews {
    query_summary: Option<ReviewSummary>,
}

#[derive(Deserialize)]
struct ReviewSummary {
    #[serde(default)]
    total_positive: u64,
    #[serde(default)]
    total_reviews: u64,
}

/// Abaixo disso a % de positivas não diz muito.
const MIN_REVIEWS: u64 = 10;

/// % de avaliações positivas, arredondada; vazia com menos de [`MIN_REVIEWS`].
pub fn community_score(positive: u64, total: u64) -> Option<i64> {
    (total >= MIN_REVIEWS).then(|| ((100 * positive + total / 2) / total) as i64)
}

fn age_of(v: &serde_json::Value) -> Option<i64> {
    match v {
        serde_json::Value::Number(n) => n.as_i64(),
        serde_json::Value::String(s) => s.trim().parse().ok(),
        _ => None,
    }
    .filter(|a| *a > 0)
}

#[derive(Deserialize)]
struct Screenshot {
    path_full: Option<String>,
}

#[derive(Deserialize)]
struct Genre {
    description: String,
}

#[derive(Deserialize)]
struct ReleaseDate {
    date: Option<String>,
}

fn non_empty(s: Option<String>) -> Option<String> {
    s.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

#[async_trait]
impl MetadataProvider for SteamStore {
    fn name(&self) -> &'static str {
        "steam"
    }

    fn fields(&self) -> &'static [Field] {
        &[
            Field::Name,
            Field::Description,
            Field::Genres,
            Field::ReleaseDate,
            Field::Developer,
            Field::Publisher,
            Field::CriticScore,
            Field::CriticSource,
            Field::CommunityScore,
            Field::Features,
            Field::AgeRating,
        ]
    }

    fn art(&self) -> &'static [ArtKind] {
        &[]
    }

    async fn find(&self, game: &Game) -> Result<Vec<Candidate>, ProviderError> {
        if game.source != SourceId::Steam {
            return Ok(Vec::new());
        }
        Ok(vec![Candidate {
            provider: "steam",
            provider_id: game.source_id.clone(),
            name: game.name.clone(),
            year: None,
            cover_url: None,
            confidence: 1.0,
        }])
    }

    async fn fetch(&self, c: &Candidate) -> Result<Fetched, ProviderError> {
        let url = format!(
            "{}/api/appdetails?appids={}&l=english",
            self.base_url, c.provider_id
        );
        let mut body: HashMap<String, Entry> = self.http.get_json(&url, &[]).await?;
        let Some(Entry {
            success: true,
            data: Some(d),
        }) = body.remove(&c.provider_id)
        else {
            return Ok(Fetched::default());
        };
        let mut text = Vec::new();
        if let Some(v) = non_empty(d.name) {
            text.push((Field::Name, v));
        }
        if let Some(v) = non_empty(d.short_description) {
            text.push((Field::Description, v));
        }
        let genres: Vec<String> = d.genres.into_iter().map(|g| g.description).collect();
        if !genres.is_empty() {
            text.push((Field::Genres, genres.join(", ")));
        }
        if let Some(v) = non_empty(d.release_date.and_then(|r| r.date)) {
            text.push((Field::ReleaseDate, v));
        }
        if let Some(v) = non_empty(d.developers.into_iter().next()) {
            text.push((Field::Developer, v));
        }
        if let Some(v) = non_empty(d.publishers.into_iter().next()) {
            text.push((Field::Publisher, v));
        }
        if let Some(s) = d.metacritic.and_then(|m| m.score).filter(|s| (0..=100).contains(s)) {
            text.push((Field::CriticScore, s.to_string()));
            text.push((Field::CriticSource, "metacritic".into()));
        }
        let features: Vec<String> = d.categories.into_iter().map(|g| g.description).collect();
        if !features.is_empty() {
            text.push((Field::Features, features.join(", ")));
        }
        if let Some(age) = age_of(&d.required_age) {
            text.push((Field::AgeRating, format!("{age}+")));
        }
        if let Some(s) = self.community(&c.provider_id).await? {
            text.push((Field::CommunityScore, s.to_string()));
        }
        let screenshots = d
            .screenshots
            .into_iter()
            .filter_map(|s| non_empty(s.path_full))
            .take(MAX_SCREENSHOTS)
            .collect();
        Ok(Fetched {
            text,
            art: Vec::new(),
            screenshots,
        })
    }
}
