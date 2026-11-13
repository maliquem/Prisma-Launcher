//! Arte já baixada pelo cliente da Steam em `appcache/librarycache`. Sem rede.

use std::path::{Path, PathBuf};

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

/// Na pasta nova do jogo o ícone é o único arquivo com nome de hash (40 dígitos hex
/// minúsculos), como `6b0312cda02f5f777efa2f3318c307ff9acafbb5.jpg`; o resto da pasta tem
/// nome fixo. É por isso que o ícone não entra em `FILES` na forma nova.
fn is_icon_name(name: &str) -> bool {
    let Some((stem, ext)) = name.rsplit_once('.') else {
        return false;
    };
    matches!(ext, "jpg" | "png")
        && stem.len() == 40
        && stem
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
}

/// O ícone da pasta `<appid>`; com mais de um candidato, o primeiro em ordem de nome.
fn hash_icon(dir: &Path) -> Option<PathBuf> {
    let mut found: Option<String> = None;
    for entry in std::fs::read_dir(dir).ok()?.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if is_icon_name(&name) && found.as_ref().is_none_or(|f| &name < f) {
            found = Some(name);
        }
    }
    found.map(|n| dir.join(n))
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
                .find(|p| p.is_file())
                .or_else(|| {
                    (kind == ArtKind::Icon).then(|| hash_icon(&dir.join(&c.provider_id)))?
                });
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_hash_name_is_an_icon() {
        assert!(is_icon_name("6b0312cda02f5f777efa2f3318c307ff9acafbb5.jpg"));
        assert!(is_icon_name("6b0312cda02f5f777efa2f3318c307ff9acafbb5.png"));
        for outro in [
            "library_600x900.jpg",
            "library_hero.jpg",
            "library_hero_blur.jpg",
            "header.jpg",
            "logo.png",
            // hash curto, hash em maiúsculas, sem extensão, extensão errada
            "6b0312cda02f5f777efa2f3318c307ff9acafbb.jpg",
            "6B0312CDA02F5F777EFA2F3318C307FF9ACAFBB5.jpg",
            "6b0312cda02f5f777efa2f3318c307ff9acafbb5",
            "6b0312cda02f5f777efa2f3318c307ff9acafbb5.txt",
        ] {
            assert!(!is_icon_name(outro), "{outro} não devia passar por ícone");
        }
    }

    #[test]
    fn hash_icon_picks_the_icon_among_the_fixed_names() {
        let dir = tempfile::tempdir().unwrap();
        for nome in [
            "library_600x900.jpg",
            "header.jpg",
            "logo.png",
            "ff0312cda02f5f777efa2f3318c307ff9acafbb5.jpg",
            "0a0312cda02f5f777efa2f3318c307ff9acafbb5.jpg",
        ] {
            std::fs::write(dir.path().join(nome), b"x").unwrap();
        }
        let achado = hash_icon(dir.path()).unwrap();
        assert_eq!(
            achado.file_name().unwrap(),
            "0a0312cda02f5f777efa2f3318c307ff9acafbb5.jpg"
        );
    }

    #[test]
    fn hash_icon_without_candidate_is_none() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("logo.png"), b"x").unwrap();
        assert!(hash_icon(dir.path()).is_none());
        assert!(hash_icon(&dir.path().join("nao-existe")).is_none());
    }
}
