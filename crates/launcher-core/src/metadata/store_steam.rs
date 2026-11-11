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
}

#[derive(Deserialize)]
struct Entry {
    #[serde(default)]
    success: bool,
    data: Option<Details>,
}

#[derive(Deserialize, Default)]
struct Details {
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
            Field::Description,
            Field::Genres,
            Field::ReleaseDate,
            Field::Developer,
            Field::Publisher,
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
