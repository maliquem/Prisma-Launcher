//! Arte já baixada pelo cliente da Steam em `appcache/librarycache`. Sem rede.

use std::path::PathBuf;

use async_trait::async_trait;

use super::{ArtKind, Candidate, Fetched, Field, MetadataProvider, ProviderError};
use crate::library::Game;
use crate::sources::SourceId;

pub struct SteamLocalArt {
    steam_root: Option<PathBuf>,
}

impl SteamLocalArt {
    pub fn new(steam_root: Option<PathBuf>) -> SteamLocalArt {
        SteamLocalArt { steam_root }
    }
}

/// (tipo, nome na forma antiga `<appid>_<sufixo>`, nome na forma nova `<appid>/<arquivo>`).
const FILES: [(ArtKind, &str, Option<&str>); 4] = [
    (
        ArtKind::Cover,
        "library_600x900.jpg",
        Some("library_600x900.jpg"),
    ),
    (
        ArtKind::Background,
        "library_hero.jpg",
        Some("library_hero.jpg"),
    ),
    (ArtKind::Logo, "logo.png", Some("logo.png")),
    (ArtKind::Icon, "icon.jpg", None),
];

#[async_trait]
impl MetadataProvider for SteamLocalArt {
    fn name(&self) -> &'static str {
        "steam_local"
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
        if game.source != SourceId::Steam || self.steam_root.is_none() {
            return Ok(Vec::new());
        }
        Ok(vec![Candidate {
            provider: "steam_local",
            provider_id: game.source_id.clone(),
            name: game.name.clone(),
            year: None,
            cover_url: None,
            confidence: 1.0,
        }])
    }

    async fn fetch(&self, c: &Candidate) -> Result<Fetched, ProviderError> {
        let Some(root) = &self.steam_root else {
            return Ok(Fetched::default());
        };
        // O appid vira parte de um caminho: só dígitos.
        if c.provider_id.is_empty() || !c.provider_id.bytes().all(|b| b.is_ascii_digit()) {
            return Ok(Fetched::default());
        }
        let dir = root.join("appcache").join("librarycache");
        let mut art = Vec::new();
        for (kind, old, new) in FILES {
            let old_path = dir.join(format!("{}_{}", c.provider_id, old));
            let new_path = new.map(|n| dir.join(&c.provider_id).join(n));
            let found = std::iter::once(old_path)
                .chain(new_path)
                .find(|p| p.is_file());
            if let Some(p) = found {
                art.push((kind, p.to_string_lossy().into_owned()));
            }
        }
        Ok(Fetched {
            text: Vec::new(),
            art,
            ..Default::default()
        })
    }
}
