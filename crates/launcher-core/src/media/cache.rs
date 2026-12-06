//! Cache de mídia em disco: `<raiz>/<game_id>/<tipo>-<hash>.<ext>` e miniaturas de capa.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use image::DynamicImage;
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

#[derive(Clone, Debug)]
pub struct MediaCache {
    root: PathBuf,
}

impl MediaCache {
    pub fn new(root: PathBuf) -> MediaCache {
        MediaCache { root }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// A pasta de mídia de um jogo.
    pub fn dir(&self, game_id: i64) -> PathBuf {
        self.root.join(game_id.to_string())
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
                match make_thumb(bytes, THUMB_WIDTH) {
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

    /// Grava a miniatura de uma captura como `<raiz>/<game_id>/cap-<hash16 da chave>.jpg`. A chave
    /// identifica a origem (caminho, data e tamanho, no caso do jogador), não o conteúdo.
    pub fn store_thumb(&self, game_id: i64, key: &str, jpeg: &[u8]) -> io::Result<PathBuf> {
        let path = self.thumb_path(game_id, key);
        fs::create_dir_all(self.root.join(game_id.to_string()))?;
        write_if_missing(&path, jpeg)?;
        Ok(path)
    }

    /// O caminho da miniatura de `key`, se ela já existe.
    pub fn thumb_for(&self, game_id: i64, key: &str) -> Option<PathBuf> {
        Some(self.thumb_path(game_id, key)).filter(|p| p.is_file())
    }

    /// Grava a prévia grande de uma captura como
    /// `<raiz>/<game_id>/previews/<hash16 da chave>.jpg`.
    pub fn store_preview(&self, game_id: i64, key: &str, jpeg: &[u8]) -> io::Result<PathBuf> {
        let path = self.preview_path(game_id, key);
        fs::create_dir_all(self.root.join(game_id.to_string()).join("previews"))?;
        write_if_missing(&path, jpeg)?;
        Ok(path)
    }

    /// O caminho da prévia de `key`, se ela já existe.
    pub fn preview_for(&self, game_id: i64, key: &str) -> Option<PathBuf> {
        Some(self.preview_path(game_id, key)).filter(|p| p.is_file())
    }

    fn preview_path(&self, game_id: i64, key: &str) -> PathBuf {
        self.root
            .join(game_id.to_string())
            .join("previews")
            .join(format!("{}.jpg", hash16(key.as_bytes())))
    }

    fn thumb_path(&self, game_id: i64, key: &str) -> PathBuf {
        self.root
            .join(game_id.to_string())
            .join(format!("cap-{}.jpg", hash16(key.as_bytes())))
    }
}

fn hash16(bytes: &[u8]) -> String {
    blake3::hash(bytes).to_hex().chars().take(16).collect()
}

fn write_if_missing(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if path.is_file() {
        return Ok(());
    }
    // Grava em arquivo temporário e renomeia, para nunca deixar um arquivo pela metade. O nome
    // é único: duas gravações ao mesmo tempo no mesmo `.tmp` deixariam o arquivo truncado.
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let n = NEXT.fetch_add(1, Ordering::Relaxed);
    let tmp = path.with_extension(format!("{}.{n}.tmp", std::process::id()));
    fs::write(&tmp, bytes)?;
    fs::rename(&tmp, path).or_else(|e| {
        let _ = fs::remove_file(&tmp);
        // Outra gravação do mesmo conteúdo chegou antes (e o arquivo dela está inteiro).
        if path.is_file() { Ok(()) } else { Err(e) }
    })
}

/// Miniatura JPEG de `width` px de largura dos bytes de uma imagem; `None` se ilegível.
pub(crate) fn make_thumb(bytes: &[u8], width: u32) -> Option<Vec<u8>> {
    jpeg_of_width(&image::load_from_memory(bytes).ok()?, width)
}

/// A imagem como JPEG (qualidade 85) com `width` px de largura, mantendo a proporção.
pub(crate) fn jpeg_of_width(img: &DynamicImage, width: u32) -> Option<Vec<u8>> {
    let (w, h) = (img.width(), img.height());
    if w == 0 || h == 0 || width == 0 {
        return None;
    }
    let height =
        ((u64::from(h) * u64::from(width) + u64::from(w) / 2) / u64::from(w)).max(1) as u32;
    let small = if (w, h) == (width, height) {
        img.to_rgb8()
    } else {
        img.resize_exact(width, height, FilterType::Lanczos3)
            .to_rgb8()
    };
    let mut out = Vec::new();
    JpegEncoder::new_with_quality(&mut out, THUMB_QUALITY)
        .encode_image(&small)
        .ok()?;
    Some(out)
}

/// Decodifica um ícone e ajusta para `size`×`size` RGBA (centralizado preservando proporção), para a bandeja.
pub fn icon_rgba(path: &Path, size: u32) -> Option<(Vec<u8>, u32, u32)> {
    if size == 0 {
        return None;
    }
    let img = image::open(path).ok()?;
    if img.width() == 0 || img.height() == 0 {
        return None;
    }
    let resized = img.resize(size, size, FilterType::Triangle).into_rgba8();
    if resized.width() == size && resized.height() == size {
        return Some((resized.into_raw(), size, size));
    }
    let mut canvas = image::RgbaImage::new(size, size);
    let x = ((size - resized.width()) / 2) as i64;
    let y = ((size - resized.height()) / 2) as i64;
    image::imageops::overlay(&mut canvas, &resized, x, y);
    Some((canvas.into_raw(), size, size))
}

#[cfg(test)]
mod icon_tests {
    use super::icon_rgba;
    use image::{ImageBuffer, Rgba};

    #[test]
    fn resizes_non_square_icon_into_centered_rgba_and_ignores_invalid() {
        let dir = tempfile::tempdir().unwrap();
        let png = dir.path().join("icon.png");
        let img = ImageBuffer::from_pixel(64, 32, Rgba([255u8, 10, 20, 255]));
        img.save(&png).unwrap();

        let (rgba, w, h) = icon_rgba(&png, 32).unwrap();
        assert_eq!((w, h), (32, 32));
        assert_eq!(rgba.len(), 32 * 32 * 4);
        assert_eq!(icon_rgba(&dir.path().join("missing.png"), 32), None);
        assert_eq!(icon_rgba(&png, 0), None);
    }
}
