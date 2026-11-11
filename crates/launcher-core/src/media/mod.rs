//! Mídia dos jogos: arquivos em disco (`MediaCache`) e o registro por provedor no banco.

mod cache;
mod palette;

use std::path::PathBuf;

use rusqlite::params;

use crate::library::{Db, DbError, Games};
use crate::metadata::ArtKind;

pub use cache::{MediaCache, StoredMedia};
pub use palette::{MIN_CHROMA, Palette, extract};

/// Ordem padrão de preferência entre provedores de arte.
const DEFAULT_ART_ORDER: [&str; 3] = ["steam_local", "steamgriddb", "igdb"];

pub struct MediaStore;

/// Só capa e fundo têm paleta.
fn has_palette(kind: ArtKind) -> bool {
    matches!(kind, ArtKind::Cover | ArtKind::Background)
}

/// Valor da coluna `palette`: `NULL` para tipos sem paleta, `'[]'` para "sem cor".
fn palette_column(kind: ArtKind, palette: Option<&Palette>) -> Option<String> {
    has_palette(kind).then(|| match palette {
        Some(p) => serde_json::to_string(p).unwrap_or_else(|_| "[]".into()),
        None => "[]".into(),
    })
}

impl MediaStore {
    pub fn save(
        db: &Db,
        game_id: i64,
        kind: ArtKind,
        provider: &str,
        media: &StoredMedia,
    ) -> Result<(), DbError> {
        db.with(|c| {
            c.execute(
                "INSERT INTO media (game_id, kind, provider, path, thumb_path, hash, palette)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                 ON CONFLICT(game_id, kind, provider)
                 DO UPDATE SET path = excluded.path, thumb_path = excluded.thumb_path,
                               hash = excluded.hash, palette = excluded.palette",
                params![
                    game_id,
                    kind.as_str(),
                    provider,
                    media.path.to_string_lossy(),
                    media
                        .thumb_path
                        .as_ref()
                        .map(|p| p.to_string_lossy().into_owned()),
                    media.hash,
                    palette_column(kind, media.palette.as_ref()),
                ],
            )
            .map(|_| ())
        })
    }

    /// A mídia do provedor preferido: o do override `pref.art`, depois `steam_local`,
    /// `steamgriddb`, `igdb` e por fim os demais em ordem alfabética.
    pub fn best(db: &Db, game_id: i64, kind: ArtKind) -> Result<Option<StoredMedia>, DbError> {
        let preferred = Games::overrides(db, game_id)?.remove("pref.art");
        let rows: Vec<(String, StoredMedia)> = db.with(|c| {
            c.prepare(
                "SELECT provider, path, thumb_path, hash, palette
                 FROM media WHERE game_id = ?1 AND kind = ?2",
            )?
            .query_map(params![game_id, kind.as_str()], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    StoredMedia {
                        path: PathBuf::from(r.get::<_, String>(1)?),
                        thumb_path: r.get::<_, Option<String>>(2)?.map(PathBuf::from),
                        hash: r.get(3)?,
                        palette: r
                            .get::<_, Option<String>>(4)?
                            .and_then(|json| serde_json::from_str(&json).ok()),
                    },
                ))
            })?
            .collect()
        })?;
        let rank = |provider: &str| -> usize {
            if preferred.as_deref() == Some(provider) {
                0
            } else {
                match DEFAULT_ART_ORDER.iter().position(|p| *p == provider) {
                    Some(i) => i + 1,
                    None => DEFAULT_ART_ORDER.len() + 1,
                }
            }
        };
        Ok(rows
            .into_iter()
            .min_by_key(|(provider, _)| (rank(provider), provider.clone()))
            .map(|(_, m)| m))
    }

    /// Paleta do jogo: a do melhor fundo; se ele não tem, a da melhor capa.
    pub fn palette_of(db: &Db, game_id: i64) -> Result<Option<Palette>, DbError> {
        for kind in [ArtKind::Background, ArtKind::Cover] {
            if let Some(p) = Self::best(db, game_id, kind)?.and_then(|m| m.palette) {
                return Ok(Some(p));
            }
        }
        Ok(None)
    }

    /// Linhas de capa e fundo ainda sem paleta calculada: `(game_id, tipo, provedor, caminho)`.
    pub fn pending_palettes(
        db: &Db,
        limit: usize,
    ) -> Result<Vec<(i64, String, String, PathBuf)>, DbError> {
        db.with(|c| {
            c.prepare(
                "SELECT game_id, kind, provider, path FROM media
                 WHERE palette IS NULL AND kind IN ('cover', 'background')
                 ORDER BY game_id, kind, provider LIMIT ?1",
            )?
            .query_map(params![i64::try_from(limit).unwrap_or(i64::MAX)], |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    PathBuf::from(r.get::<_, String>(3)?),
                ))
            })?
            .collect()
        })
    }

    /// Grava a paleta calculada (`None` = arte sem cor suficiente, vira `'[]'`).
    pub fn set_palette(
        db: &Db,
        game_id: i64,
        kind: ArtKind,
        provider: &str,
        palette: Option<&Palette>,
    ) -> Result<(), DbError> {
        db.with(|c| {
            c.execute(
                "UPDATE media SET palette = ?4 WHERE game_id = ?1 AND kind = ?2 AND provider = ?3",
                params![
                    game_id,
                    kind.as_str(),
                    provider,
                    palette_column(kind, palette)
                ],
            )
            .map(|_| ())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clock::FakeClock;
    use crate::sources::{ImportedGame, LaunchSpec, SourceId};
    use image::{ImageFormat, Rgba, RgbaImage};
    use std::io::Cursor;

    /// PNG 64x64 com três faixas de cores bem distintas.
    fn three_color_png() -> Vec<u8> {
        let mut img = RgbaImage::new(64, 64);
        for (_, y, p) in img.enumerate_pixels_mut() {
            *p = Rgba(match y {
                0..=31 => [0xe0, 0x40, 0x20, 255],
                32..=51 => [0x20, 0xa0, 0x90, 255],
                _ => [0xf0, 0xc0, 0x40, 255],
            });
        }
        let mut out = Vec::new();
        img.write_to(&mut Cursor::new(&mut out), ImageFormat::Png)
            .unwrap();
        out
    }

    fn game() -> (Db, i64) {
        let db = Db::open_in_memory().unwrap();
        let g = ImportedGame {
            source: SourceId::Steam,
            source_id: "1".into(),
            name: "G".into(),
            install_dir: "C:/G".into(),
            launch: LaunchSpec::Uri {
                uri: "x://run".into(),
            },
        };
        Games::reconcile(&db, &FakeClock::new(1), SourceId::Steam, &[g]).unwrap();
        let id = Games::list(&db).unwrap().remove(0).id;
        (db, id)
    }

    fn pal(c: &str) -> Palette {
        Palette([c.to_string(), "#00ff00".into(), "#0000ff".into()])
    }

    fn stored(name: &str, palette: Option<Palette>) -> StoredMedia {
        StoredMedia {
            path: name.into(),
            thumb_path: None,
            hash: name.into(),
            palette,
        }
    }

    fn column(db: &Db, id: i64, kind: ArtKind) -> Option<String> {
        db.with(|c| {
            c.query_row(
                "SELECT palette FROM media WHERE game_id = ?1 AND kind = ?2",
                params![id, kind.as_str()],
                |r| r.get(0),
            )
        })
        .unwrap()
    }

    #[test]
    fn store_computes_palette_for_cover_only() {
        let dir = tempfile::tempdir().unwrap();
        let cache = MediaCache::new(dir.path().to_path_buf());
        let png = three_color_png();
        let cover = cache.store(1, ArtKind::Cover, &png, "png").unwrap();
        assert!(cover.palette.is_some());
        let background = cache.store(1, ArtKind::Background, &png, "png").unwrap();
        assert!(background.palette.is_some());
        let logo = cache.store(1, ArtKind::Logo, &png, "png").unwrap();
        assert_eq!(logo.palette, None);
    }

    #[test]
    fn save_writes_empty_marker() {
        let (db, id) = game();
        MediaStore::save(&db, id, ArtKind::Cover, "igdb", &stored("c", None)).unwrap();
        MediaStore::save(&db, id, ArtKind::Logo, "igdb", &stored("l", None)).unwrap();
        assert_eq!(column(&db, id, ArtKind::Cover).as_deref(), Some("[]"));
        assert_eq!(column(&db, id, ArtKind::Logo), None);
        let bg = stored("b", Some(pal("#ff0000")));
        MediaStore::save(&db, id, ArtKind::Background, "igdb", &bg).unwrap();
        assert_eq!(
            column(&db, id, ArtKind::Background).as_deref(),
            Some(r##"["#ff0000","#00ff00","#0000ff"]"##)
        );
    }

    #[test]
    fn palette_prefers_background() {
        let (db, id) = game();
        let (a, b) = (pal("#aa0000"), pal("#bb0000"));
        let cover = stored("c", Some(b.clone()));
        MediaStore::save(&db, id, ArtKind::Cover, "igdb", &cover).unwrap();
        assert_eq!(MediaStore::palette_of(&db, id).unwrap(), Some(b.clone()));
        let bg = stored("bg", Some(a.clone()));
        MediaStore::save(&db, id, ArtKind::Background, "igdb", &bg).unwrap();
        assert_eq!(MediaStore::palette_of(&db, id).unwrap(), Some(a));
        let bg = stored("bg", None);
        MediaStore::save(&db, id, ArtKind::Background, "igdb", &bg).unwrap();
        assert_eq!(MediaStore::palette_of(&db, id).unwrap(), Some(b));
    }

    #[test]
    fn pending_and_set_palette_round_trip() {
        let (db, id) = game();
        db.with(|c| {
            c.execute(
                "INSERT INTO media (game_id, kind, provider, path, hash)
                 VALUES (?1, 'cover', 'igdb', 'p', 'h')",
                params![id],
            )
        })
        .unwrap();
        let pending = MediaStore::pending_palettes(&db, 10).unwrap();
        assert_eq!(
            pending,
            vec![(
                id,
                "cover".to_string(),
                "igdb".to_string(),
                PathBuf::from("p")
            )]
        );
        MediaStore::set_palette(&db, id, ArtKind::Cover, "igdb", None).unwrap();
        assert!(MediaStore::pending_palettes(&db, 10).unwrap().is_empty());
        assert_eq!(column(&db, id, ArtKind::Cover).as_deref(), Some("[]"));
    }
}
