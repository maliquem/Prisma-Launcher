//! Cache de mídia em disco: `<raiz>/<game_id>/<tipo>-<hash>.<ext>` e miniaturas de capa.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;

use crate::media::palette::{self, Palette};
use crate::metadata::ArtKind;

const THUMB_WIDTH: u32 = 300;
const THUMB_QUALITY: u8 = 85;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct StoredMedia {
    pub path: PathBuf,
    pub thumb_path: Option<PathBuf>,
    pub hash: String,
    /// Só capa e fundo; `None` também quando a arte não tem cor suficiente.
    pub palette: Option<Palette>,
}

pub struct MediaCache {
    root: PathBuf,
}

impl MediaCache {
    pub fn new(root: PathBuf) -> MediaCache {
        MediaCache { root }
    }

    /// Grava os bytes (nome pelo conteúdo: o mesmo conteúdo reaproveita o arquivo) e,
    /// para capas, uma miniatura JPEG de 300 px de largura. Imagem ilegível para o
    /// `image` fica guardada como veio, sem miniatura.
    pub fn store(
        &self,
        game_id: i64,
        kind: ArtKind,
        bytes: &[u8],
        ext: &str,
    ) -> io::Result<StoredMedia> {
        let hash = hash16(bytes);
        let path = self.store_file(game_id, kind.as_str(), bytes, ext)?;
        let dir = self.root.join(game_id.to_string());

        let thumb_path = if kind == ArtKind::Cover {
            let thumb = dir.join(format!("thumb-{hash}.jpg"));
            if thumb.is_file() {
                Some(thumb)
            } else {
                match make_thumb(bytes) {
                    Some(jpeg) => {
                        write_if_missing(&thumb, &jpeg)?;
                        Some(thumb)
                    }
                    None => None,
                }
            }
        } else {
            None
        };
        let palette = matches!(kind, ArtKind::Cover | ArtKind::Background)
            .then(|| palette::extract(bytes))
            .flatten();
        Ok(StoredMedia {
            path,
            thumb_path,
            hash,
            palette,
        })
    }

    /// Grava um arquivo qualquer como `<raiz>/<game_id>/<prefixo>-<hash16>.<ext>`, com a mesma
    /// gravação atômica de `store` (o mesmo conteúdo reaproveita o arquivo).
    pub fn store_file(
        &self,
        game_id: i64,
        prefix: &str,
        bytes: &[u8],
        ext: &str,
    ) -> io::Result<PathBuf> {
        let dir = self.root.join(game_id.to_string());
        fs::create_dir_all(&dir)?;
        let path = dir.join(format!(
            "{prefix}-{}.{}",
            hash16(bytes),
            ext.trim_start_matches('.')
        ));
        write_if_missing(&path, bytes)?;
        Ok(path)
    }
}

fn hash16(bytes: &[u8]) -> String {
    blake3::hash(bytes).to_hex().chars().take(16).collect()
}

fn write_if_missing(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if path.is_file() {
        return Ok(());
    }
    // Grava em arquivo temporário e renomeia, para nunca deixar um arquivo pela metade.
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, bytes)?;
    fs::rename(&tmp, path)
}

fn make_thumb(bytes: &[u8]) -> Option<Vec<u8>> {
    let img = image::load_from_memory(bytes).ok()?;
    let (w, h) = (img.width(), img.height());
    if w == 0 || h == 0 {
        return None;
    }
    let height =
        ((u64::from(h) * u64::from(THUMB_WIDTH) + u64::from(w) / 2) / u64::from(w)).max(1) as u32;
    let small = img
        .resize_exact(THUMB_WIDTH, height, FilterType::Lanczos3)
        .to_rgb8();
    let mut out = Vec::new();
    JpegEncoder::new_with_quality(&mut out, THUMB_QUALITY)
        .encode_image(&small)
        .ok()?;
    Some(out)
}
