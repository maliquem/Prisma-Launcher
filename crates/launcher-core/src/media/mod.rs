//! Mídia dos jogos: arquivos em disco (`MediaCache`) e o registro por provedor no banco.

mod cache;
mod palette;

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use rusqlite::{OptionalExtension, params};

use crate::library::{Db, DbError, Games};
use crate::metadata::{ArtKind, OrderKind, SourceOrder};

pub use cache::{MediaCache, StoredMedia, icon_rgba};
pub(crate) use cache::{jpeg_of_width, make_thumb};
pub use palette::{MIN_CHROMA, Palette, extract};

/// Arquivo que o `MediaCache` gravou para este jogo com este hash (`<id>/<tipo>-<hash>.<ext>`
/// ou `<id>/thumb-<hash>.jpg`): só esses podem ser apagados, nunca um arquivo do usuário.
fn is_cached_file(path: &Path, game_id: i64, hash: &str) -> bool {
    let in_game_dir = path
        .parent()
        .and_then(Path::file_name)
        .is_some_and(|d| d == game_id.to_string().as_str());
    let named_by_hash = path
        .file_stem()
        .and_then(|s| s.to_str())
        .and_then(|s| s.split_once('-'))
        .is_some_and(|(_, h)| h == hash);
    in_game_dir && named_by_hash
}

pub struct MediaStore;

/// Registro de quem já foi perguntado por cada tipo de arte de cada jogo.
pub struct ArtAttempts;

/// Um par `(jogo, tipo, provedor)` já perguntado.
pub type Attempt = (i64, String, String);

impl ArtAttempts {
    /// Marca que `provider` já foi perguntado pelo `kind` deste jogo, com ou sem resultado.
    pub fn mark(
        db: &Db,
        game_id: i64,
        kind: ArtKind,
        provider: &str,
        now: i64,
    ) -> Result<(), DbError> {
        db.with(|c| {
            c.execute(
                "INSERT INTO art_attempts (game_id, kind, provider, tried_at)
                 VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(game_id, kind, provider) DO UPDATE SET tried_at = excluded.tried_at",
                params![game_id, kind.as_str(), provider, now],
            )
            .map(|_| ())
        })
    }

    /// Tudo que já foi perguntado, de todos os jogos, numa consulta só.
    pub fn asked(db: &Db) -> Result<HashSet<Attempt>, DbError> {
        db.with(|c| {
            c.prepare("SELECT game_id, kind, provider FROM art_attempts")?
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
                .collect()
        })
    }

    /// Os pares `(jogo, tipo)` que já têm arte guardada, de qualquer provedor.
    pub fn already_stored(db: &Db) -> Result<HashSet<(i64, String)>, DbError> {
        db.with(|c| {
            c.prepare("SELECT DISTINCT game_id, kind FROM media")?
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
                .collect()
        })
    }
}

/// Provedor da arte que o usuário escolheu na tela "Editar jogo".
pub const USER_PROVIDER: &str = "user";

/// Posição do provedor na ordem de preferência: a arte do usuário sempre vence; depois o
/// override `pref.art`, que só ordena as fontes da loja entre si; depois a ordem global.
fn art_rank(order: &SourceOrder, preferred: Option<&str>, provider: &str) -> usize {
    if provider == USER_PROVIDER {
        0
    } else if preferred == Some(provider) {
        1
    } else {
        order.rank(provider) + 2
    }
}

/// Override que esconde a arte da loja de um tipo (a do usuário continua valendo).
pub fn hidden_key(kind: ArtKind) -> String {
    format!("art.hidden.{}", kind.as_str())
}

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
    /// Grava a arte do provedor. Se ela troca de arquivo, o anterior (e a miniatura) sai do
    /// disco quando mais nenhuma linha de `media` aponta para ele.
    pub fn save(
        db: &Db,
        game_id: i64,
        kind: ArtKind,
        provider: &str,
        media: &StoredMedia,
    ) -> Result<(), DbError> {
        let orphans = db.with(|c| {
            let old: Option<(String, Option<String>, String)> = c
                .query_row(
                    "SELECT path, thumb_path, hash FROM media
                     WHERE game_id = ?1 AND kind = ?2 AND provider = ?3",
                    params![game_id, kind.as_str(), provider],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .optional()?;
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
            )?;
            let Some((path, thumb, hash)) = old else {
                return Ok(Vec::new());
            };
            let mut orphans = Vec::new();
            for p in [Some(path), thumb].into_iter().flatten() {
                let used: bool = c.query_row(
                    "SELECT EXISTS(SELECT 1 FROM media WHERE path = ?1 OR thumb_path = ?1)",
                    [&p],
                    |r| r.get(0),
                )?;
                if !used {
                    orphans.push(p);
                }
            }
            Ok(orphans
                .into_iter()
                .filter(|p| is_cached_file(Path::new(p), game_id, &hash))
                .collect::<Vec<_>>())
        })?;
        for p in orphans {
            if let Err(e) = std::fs::remove_file(&p) {
                tracing::debug!("arte antiga {p} não apagada: {e}");
            }
        }
        Ok(())
    }

    /// A mídia do provedor preferido: o do override `pref.art`, depois a ordem global de arte
    /// (`metadata.order.art`) e por fim os demais em ordem alfabética.
    pub fn best(db: &Db, game_id: i64, kind: ArtKind) -> Result<Option<StoredMedia>, DbError> {
        let mut ov = Games::overrides(db, game_id)?;
        let preferred = ov.remove("pref.art");
        let order = SourceOrder::load(db, OrderKind::Art)?;
        let hidden = ov.contains_key(&hidden_key(kind));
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
                            .and_then(|json| serde_json::from_str::<Palette>(&json).ok())
                            .filter(|p| (1..=3).contains(&p.0.len())),
                    },
                ))
            })?
            .collect()
        })?;
        Ok(rows
            .into_iter()
            .filter(|(provider, _)| !hidden || provider == USER_PROVIDER)
            .min_by_key(|(provider, _)| {
                (art_rank(&order, preferred.as_deref(), provider), provider.clone())
            })
            .map(|(_, m)| m))
    }

    /// Miniaturas de capa, ícone e banner de todos os jogos, `(capa, ícone, banner)` por jogo, com
    /// a mesma regra de `best` (override `pref.art`) e em duas consultas no total. A capa usa a
    /// miniatura dela; ícone e banner usam a miniatura ou, sem ela, o próprio arquivo. Jogo sem
    /// mídia não aparece.
    #[allow(clippy::type_complexity)]
    pub fn list_thumbs(
        db: &Db,
    ) -> Result<HashMap<i64, (Option<PathBuf>, Option<PathBuf>, Option<PathBuf>)>, DbError> {
        let order = SourceOrder::load(db, OrderKind::Art)?;
        let preferred: HashMap<i64, String> = db.with(|c| {
            c.prepare("SELECT game_id, value FROM game_overrides WHERE key = 'pref.art'")?
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
                .collect()
        })?;
        let hidden: HashSet<(i64, String)> = db.with(|c| {
            c.prepare(
                "SELECT game_id, substr(key, 12) FROM game_overrides WHERE key LIKE 'art.hidden.%'",
            )?
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect()
        })?;
        let rows: Vec<(i64, String, String, String, Option<String>)> = db.with(|c| {
            c.prepare(
                "SELECT game_id, kind, provider, path, thumb_path FROM media
                 WHERE kind IN ('cover', 'icon', 'banner')",
            )?
            .query_map([], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
            })?
            .collect()
        })?;
        // Melhor linha por (jogo, tipo): menor (posição, provedor).
        let mut best: HashMap<(i64, String), (usize, String, String, Option<String>)> =
            HashMap::new();
        for (game, kind, provider, path, thumb) in rows {
            if provider != USER_PROVIDER && hidden.contains(&(game, kind.clone())) {
                continue;
            }
            let rank = art_rank(&order, preferred.get(&game).map(String::as_str), &provider);
            let better = best
                .get(&(game, kind.clone()))
                .is_none_or(|(r, p, _, _)| (rank, &provider) < (*r, p));
            if better {
                best.insert((game, kind), (rank, provider, path, thumb));
            }
        }
        let mut out: HashMap<i64, (Option<PathBuf>, Option<PathBuf>, Option<PathBuf>)> =
            HashMap::new();
        for ((game, kind), (_, _, path, thumb)) in best {
            let entry = out.entry(game).or_default();
            // Arte que o `image` não lê fica sem miniatura: a tela mostra o original.
            let file = Some(PathBuf::from(thumb.unwrap_or(path)));
            match ArtKind::parse(&kind) {
                Some(ArtKind::Cover) => entry.0 = file,
                Some(ArtKind::Banner) => entry.2 = file,
                _ => entry.1 = file,
            }
        }
        Ok(out)
    }

    /// Tipos de arte que o usuário trocou (provedor `user`).
    pub fn user_kinds(db: &Db, game_id: i64) -> Result<Vec<ArtKind>, DbError> {
        let kinds: Vec<String> = db.with(|c| {
            c.prepare("SELECT kind FROM media WHERE game_id = ?1 AND provider = 'user' ORDER BY kind")?
                .query_map([game_id], |r| r.get(0))?
                .collect()
        })?;
        Ok(kinds.iter().filter_map(|k| ArtKind::parse(k)).collect())
    }

    /// Apaga a arte e as capturas oficiais baixadas dos provedores (a arte do usuário fica) e o
    /// registro de quem já foi perguntado, para a busca poder refazer tudo. Um arquivo só sai do
    /// disco se está direto na pasta do jogo dentro de `root` (`<root>/<id>/arquivo`, onde o
    /// `MediaCache` grava) e nenhuma arte que ficou aponta para ele (o mesmo conteúdo reaproveita o
    /// arquivo). Devolve quantas linhas saíram.
    pub fn clear_downloaded(db: &Db, root: &Path) -> Result<usize, DbError> {
        let (rows, orphans) = db.with(|c| {
            let tx = c.unchecked_transaction()?;
            let mut files: Vec<(i64, String)> = Vec::new();
            for sql in [
                "SELECT game_id, path, thumb_path FROM media WHERE provider <> 'user'",
                "SELECT game_id, path, thumb_path FROM screenshots",
            ] {
                let mut st = tx.prepare(sql)?;
                for r in st.query_map([], |r| {
                    Ok((r.get::<_, i64>(0)?, r.get::<_, Option<String>>(1)?, r.get::<_, Option<String>>(2)?))
                })? {
                    let (id, path, thumb) = r?;
                    files.extend([path, thumb].into_iter().flatten().map(|f| (id, f)));
                }
            }
            let rows = tx.execute("DELETE FROM media WHERE provider <> 'user'", [])?
                + tx.execute("DELETE FROM screenshots", [])?;
            tx.execute("DELETE FROM art_attempts", [])?;
            let mut used =
                tx.prepare("SELECT EXISTS(SELECT 1 FROM media WHERE path = ?1 OR thumb_path = ?1)")?;
            let mut orphans = Vec::new();
            for (id, f) in files {
                if !used.query_row([&f], |r| r.get::<_, bool>(0))? {
                    orphans.push((id, f));
                }
            }
            drop(used);
            tx.commit()?;
            Ok((rows, orphans))
        })?;
        for (id, f) in orphans {
            let p = Path::new(&f);
            // Comparação por componentes: `<root>/<id>/../x` não passa.
            if p.parent() != Some(root.join(id.to_string()).as_path()) {
                continue;
            }
            if let Err(e) = std::fs::remove_file(p) {
                tracing::debug!("arquivo de mídia {f} não apagado: {e}");
            }
        }
        Ok(rows)
    }

    /// Apaga a arte de um provedor; diz se havia uma.
    pub fn remove(db: &Db, game_id: i64, kind: ArtKind, provider: &str) -> Result<bool, DbError> {
        db.with(|c| {
            c.execute(
                "DELETE FROM media WHERE game_id = ?1 AND kind = ?2 AND provider = ?3",
                params![game_id, kind.as_str(), provider],
            )
            .map(|n| n > 0)
        })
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
        Self::set_palettes(db, &[(game_id, kind, provider, palette)]).map(|_| ())
    }

    /// Grava várias paletas numa única transação SQLite.
    pub fn set_palettes(
        db: &Db,
        updates: &[(i64, ArtKind, &str, Option<&Palette>)],
    ) -> Result<usize, DbError> {
        if updates.is_empty() {
            return Ok(0);
        }
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            let mut n = 0usize;
            {
                let mut stmt = tx.prepare_cached(
                    "UPDATE media SET palette = ?4 WHERE game_id = ?1 AND kind = ?2 AND provider = ?3",
                )?;
                for &(game_id, kind, provider, palette) in updates {
                    n += stmt.execute(params![
                        game_id,
                        kind.as_str(),
                        provider,
                        palette_column(kind, palette),
                    ])?;
                }
            }
            tx.commit()?;
            Ok(n)
        })
    }
}

/// Uma captura oficial de um provedor: o link e, depois de baixada, os arquivos locais.
#[derive(Clone, Debug, PartialEq)]
pub struct OfficialShot {
    pub provider: String,
    pub ord: i64,
    pub url: String,
    pub path: Option<PathBuf>,
    pub thumb_path: Option<PathBuf>,
}

pub struct ScreenshotStore;

impl ScreenshotStore {
    /// Troca as linhas do provedor pelas `urls`, em ordem. Mantém `path`/`thumb_path` das
    /// linhas cujo `ord` e `url` não mudaram.
    pub fn replace(db: &Db, game_id: i64, provider: &str, urls: &[String]) -> Result<(), DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            let old: Vec<(i64, String, Option<String>, Option<String>)> = tx
                .prepare(
                    "SELECT ord, url, path, thumb_path FROM screenshots
                     WHERE game_id = ?1 AND provider = ?2",
                )?
                .query_map(params![game_id, provider], |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
                })?
                .collect::<Result<_, _>>()?;
            tx.execute(
                "DELETE FROM screenshots WHERE game_id = ?1 AND provider = ?2",
                params![game_id, provider],
            )?;
            for (i, url) in urls.iter().enumerate() {
                let ord = i64::try_from(i).unwrap_or(i64::MAX);
                let kept = old.iter().find(|(o, u, _, _)| *o == ord && u == url);
                tx.execute(
                    "INSERT INTO screenshots (game_id, provider, ord, url, path, thumb_path)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![
                        game_id,
                        provider,
                        ord,
                        url,
                        kept.and_then(|k| k.2.as_deref()),
                        kept.and_then(|k| k.3.as_deref()),
                    ],
                )?;
            }
            tx.commit()
        })
    }

    /// Todas as capturas oficiais do jogo, por provedor e ordem.
    pub fn list(db: &Db, game_id: i64) -> Result<Vec<OfficialShot>, DbError> {
        db.with(|c| {
            c.prepare(
                "SELECT provider, ord, url, path, thumb_path FROM screenshots
                 WHERE game_id = ?1 ORDER BY provider, ord",
            )?
            .query_map([game_id], |r| {
                Ok(OfficialShot {
                    provider: r.get(0)?,
                    ord: r.get(1)?,
                    url: r.get(2)?,
                    path: r.get::<_, Option<String>>(3)?.map(PathBuf::from),
                    thumb_path: r.get::<_, Option<String>>(4)?.map(PathBuf::from),
                })
            })?
            .collect()
        })
    }

    /// Registra os arquivos baixados de uma captura.
    pub fn set_files(
        db: &Db,
        game_id: i64,
        provider: &str,
        ord: i64,
        path: &Path,
        thumb: Option<&Path>,
    ) -> Result<(), DbError> {
        db.with(|c| {
            c.execute(
                "UPDATE screenshots SET path = ?4, thumb_path = ?5
                 WHERE game_id = ?1 AND provider = ?2 AND ord = ?3",
                params![
                    game_id,
                    provider,
                    ord,
                    path.to_string_lossy(),
                    thumb.map(|p| p.to_string_lossy().into_owned()),
                ],
            )
            .map(|_| ())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::Settings;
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
        Palette(vec![c.to_string(), "#00ff00".into(), "#0000ff".into()])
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

    /// A capa antiga sai do disco quando ninguém mais a usa; arquivo fora do cache nunca sai.
    #[test]
    fn replacing_art_deletes_the_old_file_once_unused() {
        let (db, id) = game();
        let dir = tempfile::tempdir().unwrap();
        let cache = MediaCache::new(dir.path().to_path_buf());
        let a = cache.store(id, ArtKind::Cover, &three_color_png(), "png").unwrap();
        let b = cache.store(id, ArtKind::Cover, b"outra capa", "jpg").unwrap();
        let a_thumb = a.thumb_path.clone().unwrap();
        MediaStore::save(&db, id, ArtKind::Cover, "igdb", &a).unwrap();
        MediaStore::save(&db, id, ArtKind::Cover, "steamgriddb", &a).unwrap();

        MediaStore::save(&db, id, ArtKind::Cover, "igdb", &b).unwrap();
        assert!(a.path.is_file(), "o steamgriddb ainda usa a capa A");
        MediaStore::save(&db, id, ArtKind::Cover, "steamgriddb", &b).unwrap();
        assert!(!a.path.exists() && !a_thumb.exists());
        assert!(b.path.is_file());

        let user = dir.path().join("minha-capa.png");
        std::fs::write(&user, b"do usuario").unwrap();
        let mut theirs = stored("x", None);
        theirs.path = user.clone();
        MediaStore::save(&db, id, ArtKind::Logo, "user", &theirs).unwrap();
        MediaStore::save(&db, id, ArtKind::Logo, "user", &b).unwrap();
        assert!(user.is_file(), "arquivo fora do cache fica");
    }

    /// Capa sem miniatura (o `image` não a lê) aparece na grade pelo arquivo original.
    #[test]
    fn cover_without_thumb_falls_back_to_the_file() {
        let (db, id) = game();
        MediaStore::save(&db, id, ArtKind::Cover, "igdb", &stored("capa.avif", None)).unwrap();
        let thumbs = MediaStore::list_thumbs(&db).unwrap();
        assert_eq!(thumbs[&id].0.as_deref(), Some(Path::new("capa.avif")));
    }

    /// A ordem global de arte decide entre as fontes; o preferido do jogo e a arte do usuário
    /// continuam por cima.
    #[test]
    fn global_art_order_picks_the_source() {
        let (db, id) = game();
        for p in ["igdb", "steamgriddb"] {
            MediaStore::save(&db, id, ArtKind::Cover, p, &stored(p, None)).unwrap();
        }
        let best = |db: &Db| MediaStore::best(db, id, ArtKind::Cover).unwrap().unwrap().hash;
        assert_eq!(best(&db), "steamgriddb", "padrão");
        let thumb = |db: &Db| MediaStore::list_thumbs(db).unwrap()[&id].0.clone().unwrap();

        Settings::set(&db, crate::metadata::ORDER_ART_KEY, "igdb,steamgriddb").unwrap();
        assert_eq!(best(&db), "igdb");
        assert_eq!(thumb(&db), Path::new("igdb"));

        Games::set_override(&db, id, "pref.art", Some("steamgriddb")).unwrap();
        assert_eq!(best(&db), "steamgriddb", "o preferido do jogo vence a ordem");
        MediaStore::save(&db, id, ArtKind::Cover, "user", &stored("user", None)).unwrap();
        assert_eq!(best(&db), "user");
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
    fn thumbs_are_named_by_key() {
        let dir = tempfile::tempdir().unwrap();
        let cache = MediaCache::new(dir.path().to_path_buf());
        assert_eq!(cache.thumb_for(3, "a|1|2"), None);
        let a = cache.store_thumb(3, "a|1|2", b"jpeg").unwrap();
        let name = a.file_name().unwrap().to_string_lossy().into_owned();
        assert!(name.starts_with("cap-") && name.ends_with(".jpg") && name.len() == 24);
        assert_eq!(a.parent().unwrap(), dir.path().join("3"));
        assert_eq!(cache.thumb_for(3, "a|1|2"), Some(a.clone()));
        // Mesmo conteúdo, outra chave (arquivo trocado): outra miniatura.
        let b = cache.store_thumb(3, "a|1|3", b"jpeg").unwrap();
        assert_ne!(a, b);
        assert_eq!(cache.thumb_for(4, "a|1|2"), None);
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
    fn one_color_palette_is_read_back() {
        let (db, id) = game();
        let one = Palette(vec!["#d4a640".into()]);
        let cover = stored("c", Some(one.clone()));
        MediaStore::save(&db, id, ArtKind::Cover, "igdb", &cover).unwrap();
        assert_eq!(MediaStore::palette_of(&db, id).unwrap(), Some(one));
        let four = Palette(vec!["#1".into(), "#2".into(), "#3".into(), "#4".into()]);
        let cover = stored("c", Some(four));
        MediaStore::save(&db, id, ArtKind::Cover, "igdb", &cover).unwrap();
        assert_eq!(
            MediaStore::palette_of(&db, id).unwrap(),
            None,
            "mais de 3 é inválido"
        );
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

    #[test]
    fn replace_keeps_downloaded_files_when_unchanged() {
        let (db, id) = game();
        let urls = |v: &[&str]| v.iter().map(|u| u.to_string()).collect::<Vec<_>>();
        ScreenshotStore::replace(&db, id, "igdb", &urls(&["u0", "u1", "u2"])).unwrap();
        ScreenshotStore::set_files(
            &db,
            id,
            "igdb",
            0,
            Path::new("s0.jpg"),
            Some(Path::new("t0.jpg")),
        )
        .unwrap();
        ScreenshotStore::set_files(&db, id, "igdb", 1, Path::new("s1.jpg"), None).unwrap();
        // Outro provedor não é tocado.
        ScreenshotStore::replace(&db, id, "steam", &urls(&["x0"])).unwrap();

        // ord 0 igual, ord 1 com url nova, ord 2 some.
        ScreenshotStore::replace(&db, id, "igdb", &urls(&["u0", "novo"])).unwrap();
        let all = ScreenshotStore::list(&db, id).unwrap();
        let igdb: Vec<_> = all.iter().filter(|s| s.provider == "igdb").collect();
        assert_eq!(igdb.len(), 2);
        assert_eq!(igdb[0].url, "u0");
        assert_eq!(igdb[0].path.as_deref(), Some(Path::new("s0.jpg")));
        assert_eq!(igdb[0].thumb_path.as_deref(), Some(Path::new("t0.jpg")));
        assert_eq!(igdb[1].url, "novo");
        assert_eq!(igdb[1].path, None);
        assert_eq!(igdb[1].thumb_path, None);
        let steam: Vec<_> = all.iter().filter(|s| s.provider == "steam").collect();
        assert_eq!(steam.len(), 1);
    }
    /// Apagar tudo o que foi baixado: some a arte e as capturas dos provedores e o registro de quem
    /// foi perguntado, e os arquivos saem só se estão na pasta de mídia e nenhuma arte do
    /// usuário os usa. A arte do usuário e as edições (`game_overrides`) ficam.
    #[test]
    fn clear_downloaded_keeps_user_art_and_edits() {
        let (db, id) = game();
        let root = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let dir = root.path().join(id.to_string());
        std::fs::create_dir_all(&dir).unwrap();
        let file = |d: &Path, n: &str| {
            let p = d.join(n);
            std::fs::write(&p, b"x").unwrap();
            p
        };
        let (down, shared, user_only, foreign) = (
            file(&dir, "cover-a.png"),
            file(&dir, "background-s.png"),
            file(&dir, "icon-u.png"),
            file(outside.path(), "logo-o.png"),
        );
        let m = |p: &Path| StoredMedia {
            path: p.to_path_buf(),
            thumb_path: None,
            hash: "h".into(),
            palette: None,
        };
        MediaStore::save(&db, id, ArtKind::Cover, "steam", &m(&down)).unwrap();
        MediaStore::save(&db, id, ArtKind::Background, "steam", &m(&shared)).unwrap();
        MediaStore::save(&db, id, ArtKind::Background, USER_PROVIDER, &m(&shared)).unwrap();
        MediaStore::save(&db, id, ArtKind::Icon, USER_PROVIDER, &m(&user_only)).unwrap();
        MediaStore::save(&db, id, ArtKind::Logo, "steam", &m(&foreign)).unwrap();
        ScreenshotStore::replace(&db, id, "steam", &["https://x.test/a.jpg".into(), "https://x.test/b.jpg".into()]).unwrap();
        let (shot, escape) = (file(&dir, "shot-1.jpg"), file(root.path(), "fora.png"));
        ScreenshotStore::set_files(&db, id, "steam", 0, &shot, None).unwrap();
        let sneaky = dir.join("..").join("fora.png");
        ScreenshotStore::set_files(&db, id, "steam", 1, &sneaky, None).unwrap();
        ArtAttempts::mark(&db, id, ArtKind::Cover, "steam", 1).unwrap();
        Games::set_override(&db, id, "name", Some("Meu nome")).unwrap();
        Games::set_override(&db, id, "art.hidden.logo", Some("1")).unwrap();

        assert_eq!(MediaStore::clear_downloaded(&db, root.path()).unwrap(), 5);
        assert!(!shot.exists(), "captura baixada sai do disco");
        assert!(escape.exists(), "caminho com `..` não sai da pasta do jogo");

        assert!(!down.exists(), "arte baixada sai do disco");
        assert!(shared.exists(), "o arquivo que a arte do usuário também usa fica");
        assert!(user_only.exists());
        assert!(foreign.exists(), "arquivo fora da pasta de mídia nunca sai");
        let kinds = ArtAttempts::already_stored(&db).unwrap();
        assert_eq!(kinds.len(), 2, "só Background e Icon do usuário ficam: {kinds:?}");
        assert!(ArtAttempts::asked(&db).unwrap().is_empty());
        assert!(ScreenshotStore::list(&db, id).unwrap().is_empty());
        let ov = Games::overrides(&db, id).unwrap();
        assert_eq!(ov["name"], "Meu nome");
        assert!(ov.contains_key("art.hidden.logo"));
    }

    #[test]
    fn set_palettes_updates_batch_in_one_transaction() {
        let (db, id) = game();
        let cover_pal = Palette(vec!["#112233".into(), "#445566".into()]);
        for (kind, prov) in [
            (ArtKind::Cover, "steam"),
            (ArtKind::Background, "steam"),
            (ArtKind::Cover, "igdb"),
        ] {
            MediaStore::save(
                &db,
                id,
                kind,
                prov,
                &StoredMedia { path: PathBuf::from("x.png"), thumb_path: None, hash: "h".into(), palette: None },
            )
            .unwrap();
        }
        // `save` grava `'[]'` quando `palette` é `None`; `backfill` só pega linhas antigas (`palette IS NULL`).
        db.with(|c| c.execute("UPDATE media SET palette = NULL", []).map(|_| ())).unwrap();
        assert_eq!(MediaStore::pending_palettes(&db, 50).unwrap().len(), 3);
        let n = MediaStore::set_palettes(
            &db,
            &[
                (id, ArtKind::Cover, "steam", Some(&cover_pal)),
                (id, ArtKind::Background, "steam", None),
                (id, ArtKind::Cover, "igdb", None),
            ],
        )
        .unwrap();
        assert_eq!(n, 3);
        assert!(MediaStore::pending_palettes(&db, 50).unwrap().is_empty());
        let pal = |kind: ArtKind, prov: &str| {
            db.with(|c| {
                c.query_row(
                    "SELECT palette FROM media WHERE game_id = ?1 AND kind = ?2 AND provider = ?3",
                    params![id, kind.as_str(), prov],
                    |r| r.get::<_, Option<String>>(0),
                )
            })
            .unwrap()
        };
        assert_eq!(
            pal(ArtKind::Cover, "steam").as_deref(),
            Some("[\"#112233\",\"#445566\"]")
        );
        assert_eq!(pal(ArtKind::Background, "steam").as_deref(), Some("[]"));
        assert_eq!(pal(ArtKind::Cover, "igdb").as_deref(), Some("[]"));
    }
}
