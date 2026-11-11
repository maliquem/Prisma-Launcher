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
                "INSERT INTO media (game_id, kind, provider, path, thumb_path, hash)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT(game_id, kind, provider)
                 DO UPDATE SET path = excluded.path, thumb_path = excluded.thumb_path, hash = excluded.hash",
                params![
                    game_id,
                    kind.as_str(),
                    provider,
                    media.path.to_string_lossy(),
                    media.thumb_path.as_ref().map(|p| p.to_string_lossy().into_owned()),
                    media.hash,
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
            c.prepare("SELECT provider, path, thumb_path, hash FROM media WHERE game_id = ?1 AND kind = ?2")?
                .query_map(params![game_id, kind.as_str()], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        StoredMedia {
                            path: PathBuf::from(r.get::<_, String>(1)?),
                            thumb_path: r.get::<_, Option<String>>(2)?.map(PathBuf::from),
                            hash: r.get(3)?,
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
}
