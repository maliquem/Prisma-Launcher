//! Texto da loja da GOG (`/products/<id>`). Só jogos da fonte GOG.

use std::sync::Arc;

use async_trait::async_trait;
use serde::Deserialize;

use super::{ArtKind, Candidate, Fetched, Field, Http, MetadataProvider, ProviderError};
use crate::library::Game;
use crate::sources::SourceId;

pub const DEFAULT_BASE_URL: &str = "https://api.gog.com";

pub struct GogStore {
    http: Arc<Http>,
    base_url: String,
}

impl GogStore {
    pub fn new(http: Arc<Http>, base_url: impl Into<String>) -> GogStore {
        GogStore {
            http,
            base_url: base_url.into().trim_end_matches('/').to_string(),
        }
    }
}

#[derive(Deserialize)]
struct Product {
    title: Option<String>,
    release_date: Option<String>,
    description: Option<Description>,
}

#[derive(Deserialize)]
struct Description {
    full: Option<String>,
}

fn non_empty(s: Option<String>) -> Option<String> {
    s.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

#[async_trait]
impl MetadataProvider for GogStore {
    fn name(&self) -> &'static str {
        "gog"
    }

    fn fields(&self) -> &'static [Field] {
        &[Field::Name, Field::Description, Field::ReleaseDate]
    }

    fn art(&self) -> &'static [ArtKind] {
        &[]
    }

    async fn find(&self, game: &Game) -> Result<Vec<Candidate>, ProviderError> {
        if game.source != SourceId::Gog {
            return Ok(Vec::new());
        }
        Ok(vec![Candidate {
            provider: "gog",
            provider_id: game.source_id.clone(),
            name: game.name.clone(),
            year: None,
            cover_url: None,
            confidence: 1.0,
        }])
    }

    async fn fetch(&self, c: &Candidate) -> Result<Fetched, ProviderError> {
        let url = format!(
            "{}/products/{}?expand=description",
            self.base_url, c.provider_id
        );
        let p: Product = self.http.get_json(&url, &[]).await?;
        let mut text = Vec::new();
        if let Some(v) = non_empty(p.title) {
            text.push((Field::Name, v));
        }
        if let Some(v) = non_empty(p.description.and_then(|d| d.full)) {
            text.push((Field::Description, v));
        }
        if let Some(v) = non_empty(p.release_date) {
            text.push((Field::ReleaseDate, v));
        }
        Ok(Fetched {
            text,
            art: Vec::new(),
            ..Default::default()
        })
    }
}
