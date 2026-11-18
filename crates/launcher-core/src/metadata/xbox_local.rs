//! Arte que vem dentro do pacote do jogo do Xbox (logotipo quadrado e tela de abertura). Sem rede.

use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

use async_trait::async_trait;

use super::{ArtKind, Candidate, Fetched, Field, MetadataProvider, ProviderError};
use crate::library::Game;
use crate::sources::SourceId;
use crate::sources::xbox::{GAME_CONFIG, attr, package_root};
use crate::sys::registry::RegistryReader;

pub struct XboxLocalArt {
    registry: Arc<dyn RegistryReader>,
}

impl XboxLocalArt {
    pub fn new(registry: Arc<dyn RegistryReader>) -> XboxLocalArt {
        XboxLocalArt { registry }
    }
}

/// (tipo, elemento, atributo) em ordem de preferência; o primeiro que existir no disco vale.
const CONFIG_ART: [(ArtKind, &str, &str); 5] = [
    (ArtKind::Icon, "ShellVisuals", "Square480x480Logo"),
    (ArtKind::Icon, "ShellVisuals", "Square150x150Logo"),
    (ArtKind::Icon, "ShellVisuals", "StoreLogo"),
    (ArtKind::Background, "ShellVisuals", "SplashScreenImage"),
    (ArtKind::Icon, "uap:VisualElements", "Square150x150Logo"),
];

/// Um caminho relativo dentro do pacote. Sem o arquivo exato, a maior variante qualificada
/// (`Logo.scale-200.png`, `Logo.targetsize-256.png`) da mesma pasta.
fn asset(root: &Path, rel: &str) -> Option<PathBuf> {
    let rel = Path::new(rel);
    if rel.components().any(|c| !matches!(c, Component::Normal(_))) {
        return None;
    }
    let exact = root.join(rel);
    if exact.is_file() {
        return Some(exact);
    }
    let stem = format!("{}.", rel.file_stem()?.to_str()?.to_lowercase());
    let ext = format!(".{}", rel.extension()?.to_str()?.to_lowercase());
    let dir = exact.parent()?;
    std::fs::read_dir(dir)
        .ok()?
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_lowercase();
            let quals = name.strip_prefix(&stem)?.strip_suffix(&ext)?;
            let size: u32 = quals
                .split(|c: char| !c.is_ascii_digit())
                .find(|d| !d.is_empty())?
                .parse()
                .ok()?;
            Some((size, e.path()))
        })
        .max_by_key(|(size, _)| *size)
        .map(|(_, p)| p)
}

#[async_trait]
impl MetadataProvider for XboxLocalArt {
    fn name(&self) -> &'static str {
        "xbox_local"
    }

    fn fields(&self) -> &'static [Field] {
        &[]
    }

    fn art(&self) -> &'static [ArtKind] {
        &[ArtKind::Background, ArtKind::Icon]
    }

    async fn find(&self, game: &Game) -> Result<Vec<Candidate>, ProviderError> {
        if game.source != SourceId::Xbox {
            return Ok(Vec::new());
        }
        Ok(vec![Candidate {
            provider: "xbox_local",
            provider_id: game.source_id.clone(),
            name: game.name.clone(),
            year: None,
            cover_url: None,
            confidence: 1.0,
        }])
    }

    async fn fetch(&self, c: &Candidate) -> Result<Fetched, ProviderError> {
        // A pasta vem do registro pela família, nunca do candidato: só arte de pacote registrado.
        let Some(root) = package_root(self.registry.as_ref(), &c.provider_id) else {
            return Ok(Fetched::default());
        };
        let read = |f: &str| std::fs::read_to_string(root.join(f)).unwrap_or_default();
        let (config, manifest) = (read(GAME_CONFIG), read("AppxManifest.xml"));
        let mut art: Vec<(ArtKind, String)> = Vec::new();
        for (kind, tag, name) in CONFIG_ART {
            if art.iter().any(|(k, _)| *k == kind) {
                continue;
            }
            let xml = if tag.starts_with("uap:") {
                &manifest
            } else {
                &config
            };
            if let Some(p) = attr(xml, tag, name).and_then(|rel| asset(&root, &rel)) {
                art.push((kind, p.to_string_lossy().into_owned()));
            }
        }
        Ok(Fetched {
            art,
            ..Default::default()
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sources::xbox::PACKAGES_KEY;
    use crate::sys::registry::{FakeRegistry, Hive};

    #[test]
    fn asset_picks_the_exact_file_or_the_biggest_variant_and_never_leaves_the_package() {
        let dir = tempfile::tempdir().unwrap();
        let assets = dir.path().join("Assets");
        std::fs::create_dir_all(&assets).unwrap();
        for f in [
            "Logo.scale-100.png",
            "Logo.scale-200.png",
            "Logo.targetsize-48.png",
            "Splash.png",
            "Outro.scale-400.png",
        ] {
            std::fs::write(assets.join(f), b"x").unwrap();
        }
        assert_eq!(
            asset(dir.path(), r"Assets\Logo.png"),
            Some(assets.join("Logo.scale-200.png"))
        );
        assert_eq!(
            asset(dir.path(), r"Assets\Splash.png"),
            Some(assets.join("Splash.png"))
        );
        assert_eq!(asset(dir.path(), r"Assets\Nada.png"), None);
        assert_eq!(asset(dir.path(), r"..\Assets\Splash.png"), None);
        assert_eq!(asset(dir.path(), r"C:\Windows\x.png"), None);
    }

    #[tokio::test]
    async fn fetch_reads_the_art_of_the_registered_package() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join(GAME_CONFIG),
            r#"<ShellVisuals Square480x480Logo="Logo480.png" Square150x150Logo="Logo150.png" SplashScreenImage="Splash.png" />"#,
        )
        .unwrap();
        for f in ["Logo150.png", "Splash.png"] {
            std::fs::write(dir.path().join(f), b"x").unwrap();
        }
        let reg = FakeRegistry::default().with(
            Hive::CurrentUser,
            &format!(r"{PACKAGES_KEY}\Jogo_1.0.0.0_x64__abc"),
            "PackageRootFolder",
            &dir.path().to_string_lossy(),
        );
        let p = XboxLocalArt::new(Arc::new(reg));
        let cand = |id: &str| Candidate {
            provider: "xbox_local",
            provider_id: id.into(),
            name: "Jogo".into(),
            year: None,
            cover_url: None,
            confidence: 1.0,
        };
        let got = p.fetch(&cand("Jogo_abc")).await.unwrap();
        assert_eq!(
            got.art,
            vec![
                (
                    ArtKind::Icon,
                    dir.path()
                        .join("Logo150.png")
                        .to_string_lossy()
                        .into_owned()
                ),
                (
                    ArtKind::Background,
                    dir.path().join("Splash.png").to_string_lossy().into_owned()
                ),
            ]
        );
        assert!(
            p.fetch(&cand(&dir.path().to_string_lossy()))
                .await
                .unwrap()
                .art
                .is_empty()
        );
    }
}
