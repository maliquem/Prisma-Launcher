//! Conquistas: modelo comum, interface de fonte e armazenamento no banco.

pub mod disc;
pub(crate) mod kv_bin;
pub mod retroachievements;
pub mod steam;

use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::{Path, PathBuf};

use async_trait::async_trait;
use rusqlite::{params, OptionalExtension};
use serde::Serialize;

use crate::library::{Db, DbError, Game, Games};
use crate::metadata::ProviderError;

#[derive(Clone, Debug, PartialEq)]
pub struct AchievementDef {
    pub api_name: String,
    pub name: String,
    pub description: String,
    pub hidden: bool,
    pub icon_url: Option<String>,
    pub icon_locked_url: Option<String>,
    /// Porcentagem global de jogadores que desbloquearam (0–100).
    pub rarity: Option<f32>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct AchievementSet {
    /// Na ordem do esquema do jogo.
    pub defs: Vec<AchievementDef>,
    /// (api_name, unix)
    pub unlocked: Vec<(String, i64)>,
    /// `api_name`s desbloqueadas só em softcore (RetroAchievements); as demais valem como hardcore.
    pub softcore: Vec<String>,
}

/// Chave (em `game_overrides`, por fonte) com as desbloqueadas só em softcore, `api_name` separadas por vírgula.
/// Fica fora das tabelas de conquistas para não precisar de migração.
const SOFTCORE_KEY: &str = "ach.softcore.";

/// Chave (em `game_overrides`) com a hora da última busca do jogo em que nenhuma fonte falhou.
const CHECKED_AT_KEY: &str = "ach.checked_at";

#[async_trait]
pub trait AchievementSource: Send + Sync {
    /// "steam", "gog"
    fn name(&self) -> &'static str;
    fn handles(&self, game: &Game) -> bool;
    /// `Ok(None)`: jogo sem conquistas nesta fonte.
    async fn fetch(&self, game: &Game, lang: &str)
    -> Result<Option<AchievementSet>, ProviderError>;
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AchievementView {
    pub api_name: String,
    pub name: String,
    pub description: String,
    pub hidden: bool,
    pub icon_path: Option<PathBuf>,
    pub icon_locked_path: Option<PathBuf>,
    pub rarity: Option<f32>,
    pub unlocked_at: Option<i64>,
    /// Desbloqueada só em softcore (RetroAchievements).
    pub softcore: bool,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AchievementsView {
    pub total: usize,
    pub unlocked: usize,
    pub items: Vec<AchievementView>,
}

/// Uma conquista desbloqueada com o jogo dela, para a aba Conquistas.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HighlightItem {
    pub game_id: i64,
    #[serde(flatten)]
    pub achievement: AchievementView,
}

/// Destaques de todos os jogos: as últimas desbloqueadas e as mais raras desbloqueadas.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AchievementHighlights {
    pub recent: Vec<HighlightItem>,
    pub rarest: Vec<HighlightItem>,
}

pub struct AchievementStore;

/// (ord, definição) de uma linha de `achievements`.
type StoredDef = (i64, AchievementDef);

/// Mantém o caminho do ícone só se a URL é a mesma de antes.
fn keep_path(
    old_url: Option<&Option<String>>,
    new_url: &Option<String>,
    old_path: Option<&Option<String>>,
) -> Option<String> {
    match (old_url, old_path) {
        (Some(u), Some(p)) if u == new_url => p.clone(),
        _ => None,
    }
}

/// Quantas conquistas cada jogo tem e quantas já saíram, para a lista.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct AchievementCount {
    pub unlocked: u32,
    pub total: u32,
}

impl AchievementStore {
    /// Contagem de cada jogo que tem conquistas.
    pub fn counts(db: &Db) -> Result<HashMap<i64, AchievementCount>, DbError> {
        db.with(|c| {
            c.prepare(
                "SELECT a.game_id, COUNT(u.api_name), COUNT(*)
                 FROM achievements a
                 LEFT JOIN achievement_unlocks u
                   ON u.game_id = a.game_id AND u.source = a.source AND u.api_name = a.api_name
                 GROUP BY a.game_id",
            )?
            .query_map([], |r| Ok((r.get(0)?, AchievementCount { unlocked: r.get(1)?, total: r.get(2)? })))?
            .collect()
        })
    }

    /// Substitui as conquistas e desbloqueios do jogo naquela fonte; mantém `icon_path`/`icon_locked_path`
    /// de quem tem o mesmo `api_name` e a mesma URL. Devolve se algo mudou.
    pub fn save(
        db: &Db,
        game_id: i64,
        source: &str,
        set: &AchievementSet,
    ) -> Result<bool, DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;

            let mut old_defs: BTreeMap<String, StoredDef> = BTreeMap::new();
            // api_name -> (icon_path, icon_locked_path)
            let mut old_paths: HashMap<String, (Option<String>, Option<String>)> = HashMap::new();
            {
                let mut stmt = tx.prepare(
                    "SELECT api_name, ord, name, description, hidden, icon_url, icon_locked_url,
                            icon_path, icon_locked_path, rarity
                     FROM achievements WHERE game_id = ?1 AND source = ?2",
                )?;
                let rows = stmt.query_map(params![game_id, source], |r| {
                    let api_name: String = r.get(0)?;
                    let def = AchievementDef {
                        api_name: api_name.clone(),
                        name: r.get(2)?,
                        description: r.get(3)?,
                        hidden: r.get::<_, i64>(4)? != 0,
                        icon_url: r.get(5)?,
                        icon_locked_url: r.get(6)?,
                        rarity: r.get::<_, Option<f64>>(9)?.map(|v| v as f32),
                    };
                    Ok((api_name, r.get::<_, i64>(1)?, def, r.get(7)?, r.get(8)?))
                })?;
                for row in rows {
                    let (api_name, ord, def, path, locked_path) = row?;
                    old_paths.insert(api_name.clone(), (path, locked_path));
                    old_defs.insert(api_name, (ord, def));
                }
            }
            let old_unlocks: BTreeMap<String, i64> = tx
                .prepare(
                    "SELECT api_name, unlocked_at FROM achievement_unlocks
                     WHERE game_id = ?1 AND source = ?2",
                )?
                .query_map(params![game_id, source], |r| Ok((r.get(0)?, r.get(1)?)))?
                .collect::<rusqlite::Result<_>>()?;

            let new_defs: BTreeMap<String, StoredDef> = set
                .defs
                .iter()
                .enumerate()
                .map(|(i, d)| (d.api_name.clone(), (i as i64, d.clone())))
                .collect();
            let new_unlocks: BTreeMap<String, i64> = set.unlocked.iter().cloned().collect();

            let soft_key = format!("{SOFTCORE_KEY}{source}");
            let old_soft: Option<String> = tx
                .query_row(
                    "SELECT value FROM game_overrides WHERE game_id = ?1 AND key = ?2",
                    params![game_id, soft_key],
                    |r| r.get(0),
                )
                .optional()?;
            let new_soft = (!set.softcore.is_empty()).then(|| {
                let names: std::collections::BTreeSet<_> = set.softcore.iter().map(String::as_str).collect();
                names.into_iter().collect::<Vec<_>>().join(",")
            });
            let soft_changed = old_soft != new_soft;
            if soft_changed {
                Games::set_override_in(&tx, game_id, &soft_key, new_soft.as_deref())?;
            }

            if old_defs == new_defs && old_unlocks == new_unlocks {
                tx.commit()?;
                return Ok(soft_changed);
            }

            tx.execute(
                "DELETE FROM achievements WHERE game_id = ?1 AND source = ?2",
                params![game_id, source],
            )?;
            tx.execute(
                "DELETE FROM achievement_unlocks WHERE game_id = ?1 AND source = ?2",
                params![game_id, source],
            )?;
            for (ord, def) in new_defs.values() {
                let old = old_defs.get(&def.api_name).map(|(_, d)| d);
                let paths = old_paths.get(&def.api_name);
                let icon_path = keep_path(
                    old.map(|d| &d.icon_url),
                    &def.icon_url,
                    paths.map(|p| &p.0),
                );
                let locked_path = keep_path(
                    old.map(|d| &d.icon_locked_url),
                    &def.icon_locked_url,
                    paths.map(|p| &p.1),
                );
                tx.execute(
                    "INSERT INTO achievements (game_id, source, api_name, ord, name, description, hidden,
                        icon_url, icon_locked_url, icon_path, icon_locked_path, rarity)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                    params![
                        game_id,
                        source,
                        def.api_name,
                        ord,
                        def.name,
                        def.description,
                        def.hidden,
                        def.icon_url,
                        def.icon_locked_url,
                        icon_path,
                        locked_path,
                        def.rarity.map(f64::from),
                    ],
                )?;
            }
            for (api_name, at) in &new_unlocks {
                tx.execute(
                    "INSERT INTO achievement_unlocks (game_id, source, api_name, unlocked_at)
                     VALUES (?1, ?2, ?3, ?4)",
                    params![game_id, source, api_name, at],
                )?;
            }
            tx.commit()?;
            Ok(true)
        })
    }

    pub fn mark_checked(db: &Db, game_id: i64, at: i64) -> Result<(), DbError> {
        Games::set_override(db, game_id, CHECKED_AT_KEY, Some(&at.to_string()))
    }

    /// Jogos já buscados e não jogados desde então. Vale a coluna `last_played` (importação e sessões),
    /// não a última vez editada à mão.
    pub fn up_to_date(db: &Db) -> Result<HashSet<i64>, DbError> {
        db.with(|c| {
            c.prepare(
                "SELECT g.id FROM games g JOIN game_overrides o ON o.game_id = g.id AND o.key = ?1
                 WHERE CAST(o.value AS INTEGER) >= COALESCE(g.last_played, 0)",
            )?
            .query_map([CHECKED_AT_KEY], |r| r.get(0))?
            .collect()
        })
    }

    /// (fonte, api_name) das desbloqueadas só em softcore do jogo.
    fn softcore_of(db: &Db, game_id: i64) -> Result<HashSet<(String, String)>, DbError> {
        let rows: Vec<(String, String)> = db.with(|c| {
            c.prepare("SELECT key, value FROM game_overrides WHERE game_id = ?1 AND key LIKE 'ach.softcore.%'")?
                .query_map([game_id], |r| Ok((r.get(0)?, r.get(1)?)))?
                .collect()
        })?;
        Ok(rows
            .iter()
            .filter_map(|(k, v)| Some((k.strip_prefix(SOFTCORE_KEY)?, v)))
            .flat_map(|(source, v)| v.split(',').map(move |n| (source.to_string(), n.to_string())))
            .collect())
    }

    /// Raridade gravada de cada conquista do jogo naquela fonte (`api_name -> rarity`).
    pub fn rarities(db: &Db, game_id: i64, source: &str) -> Result<HashMap<String, Option<f32>>, DbError> {
        db.with(|c| {
            c.prepare("SELECT api_name, rarity FROM achievements WHERE game_id = ?1 AND source = ?2")?
                .query_map(params![game_id, source], |r| {
                    Ok((r.get(0)?, r.get::<_, Option<f64>>(1)?.map(|v| v as f32)))
                })?
                .collect()
        })
    }

    fn valid_icon(path: &Path, media_root: Option<&Path>) -> bool {
    media_root.is_none_or(|r| path.starts_with(r)) && path.is_file()
}

/// Desbloqueadas primeiro (a mais recente no topo), depois as bloqueadas na ordem do esquema.
    pub fn view(db: &Db, game_id: i64) -> Result<AchievementsView, DbError> {
        Ok(Self::view_with(db, game_id, None)?.0)
    }

    /// Igual a `view`, mas remove caminhos ausentes/fora de `media_root` e indica se há ícones baixáveis.
    pub fn view_checked(
        db: &Db,
        game_id: i64,
        media_root: &Path,
    ) -> Result<(AchievementsView, bool), DbError> {
        Self::view_with(db, game_id, Some(media_root))
    }

    fn view_with(
        db: &Db,
        game_id: i64,
        media_root: Option<&Path>,
    ) -> Result<(AchievementsView, bool), DbError> {
        let softcore = Self::softcore_of(db, game_id)?;
        let mut needs_download = false;
        let items: Vec<AchievementView> = db.with(|c| {
            let mut stmt = c.prepare(
                "SELECT a.api_name, a.name, a.description, a.hidden, a.icon_path, a.icon_locked_path,
                        a.rarity, u.unlocked_at, a.source,
                        a.icon_url IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ach_icon_failures f WHERE f.url = a.icon_url),
                        a.icon_locked_url IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ach_icon_failures f WHERE f.url = a.icon_locked_url)
                 FROM achievements a
                 LEFT JOIN achievement_unlocks u
                   ON u.game_id = a.game_id AND u.source = a.source AND u.api_name = a.api_name
                 WHERE a.game_id = ?1
                 ORDER BY u.unlocked_at IS NULL, u.unlocked_at DESC, a.ord, a.source, a.api_name",
            )?;
            let rows = stmt.query_map(params![game_id], |r| {
                let api_name: String = r.get(0)?;
                let source: String = r.get(8)?;
                Ok((
                    AchievementView {
                        softcore: softcore.contains(&(source, api_name.clone())),
                        api_name,
                        name: r.get(1)?,
                        description: r.get(2)?,
                        hidden: r.get::<_, i64>(3)? != 0,
                        icon_path: r.get::<_, Option<String>>(4)?.map(PathBuf::from),
                        icon_locked_path: r.get::<_, Option<String>>(5)?.map(PathBuf::from),
                        rarity: r.get::<_, Option<f64>>(6)?.map(|v| v as f32),
                        unlocked_at: r.get(7)?,
                    },
                    r.get::<_, i64>(9)? != 0,
                    r.get::<_, i64>(10)? != 0,
                ))
            })?;
            let mut out = Vec::new();
            for row in rows {
                let (mut item, can_dl_icon, can_dl_locked) = row?;
                if let Some(root) = media_root {
                    for (slot, can_dl) in [
                        (&mut item.icon_path, can_dl_icon),
                        (&mut item.icon_locked_path, can_dl_locked),
                    ] {
                        if slot.as_deref().is_none_or(|p| !Self::valid_icon(p, Some(root))) {
                            *slot = None;
                            needs_download |= can_dl;
                        }
                    }
                }
                out.push(item);
            }
            Ok(out)
        })?;
        Ok((
            AchievementsView {
                total: items.len(),
                unlocked: items.iter().filter(|i| i.unlocked_at.is_some()).count(),
                items,
            },
            needs_download,
        ))
    }

    /// As `limit` últimas desbloqueadas e as `limit` mais raras desbloqueadas (com raridade
    /// conhecida), de todos os jogos e de todas as fontes.
    pub fn highlights(db: &Db, limit: usize) -> Result<AchievementHighlights, DbError> {
        Ok(Self::highlights_with(db, limit, None)?.0)
    }

    /// Igual a `highlights`, mas limpa caminhos inválidos em `media_root` e lista jogos com ícones baixáveis.
    pub fn highlights_checked(
        db: &Db,
        limit: usize,
        media_root: &Path,
    ) -> Result<(AchievementHighlights, Vec<i64>), DbError> {
        Self::highlights_with(db, limit, Some(media_root))
    }

    fn highlights_with(
        db: &Db,
        limit: usize,
        media_root: Option<&Path>,
    ) -> Result<(AchievementHighlights, Vec<i64>), DbError> {
        let mut missing_games = Vec::new();
        let mut query = |order: &str| -> Result<Vec<HighlightItem>, DbError> {
            db.with(|c| {
                let mut stmt = c.prepare(&format!(
                    "SELECT a.game_id, a.api_name, a.name, a.description, a.hidden, a.icon_path,
                            a.icon_locked_path, a.rarity, u.unlocked_at,
                            a.icon_url IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ach_icon_failures f WHERE f.url = a.icon_url),
                            a.icon_locked_url IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ach_icon_failures f WHERE f.url = a.icon_locked_url)
                     FROM achievements a
                     JOIN achievement_unlocks u
                       ON u.game_id = a.game_id AND u.source = a.source AND u.api_name = a.api_name
                     {order} LIMIT ?1"
                ))?;
                let rows = stmt.query_map(params![limit as i64], |r| {
                    Ok((
                        HighlightItem {
                            game_id: r.get(0)?,
                            achievement: AchievementView {
                                api_name: r.get(1)?,
                                name: r.get(2)?,
                                description: r.get(3)?,
                                hidden: r.get::<_, i64>(4)? != 0,
                                icon_path: r.get::<_, Option<String>>(5)?.map(PathBuf::from),
                                icon_locked_path: r.get::<_, Option<String>>(6)?.map(PathBuf::from),
                                rarity: r.get::<_, Option<f64>>(7)?.map(|v| v as f32),
                                unlocked_at: r.get(8)?,
                                // A aba Conquistas só usa o jogo dos destaques; a marca fica para as listas do jogo.
                                softcore: false,
                            },
                        },
                        r.get::<_, i64>(9)? != 0,
                        r.get::<_, i64>(10)? != 0,
                    ))
                })?;
                let mut out = Vec::new();
                for row in rows {
                    let (mut h, can_dl_icon, can_dl_locked) = row?;
                    if let Some(root) = media_root {
                        for (slot, can_dl) in [
                            (&mut h.achievement.icon_path, can_dl_icon),
                            (&mut h.achievement.icon_locked_path, can_dl_locked),
                        ] {
                            if slot.as_deref().is_none_or(|p| !Self::valid_icon(p, Some(root))) {
                                *slot = None;
                                if can_dl {
                                    missing_games.push(h.game_id);
                                }
                            }
                        }
                    }
                    out.push(h);
                }
                Ok(out)
            })
        };
        let recent = query("ORDER BY u.unlocked_at DESC, a.game_id, a.api_name")?;
        let rarest = query("WHERE a.rarity IS NOT NULL ORDER BY a.rarity ASC, u.unlocked_at DESC, a.api_name")?;
        missing_games.sort_unstable();
        missing_games.dedup();
        Ok((AchievementHighlights { recent, rarest }, missing_games))
    }

    /// (source, api_name, url, locked) dos ícones ainda sem arquivo válido em `media_root`.
    pub fn missing_icons(
        db: &Db,
        game_id: i64,
        media_root: Option<&Path>,
    ) -> Result<Vec<(String, String, String, bool)>, DbError> {
        let rows: Vec<(String, String, String, Option<String>, bool)> = db.with(|c| {
            c.prepare(
                "SELECT source, api_name, icon_url, icon_path, 0 FROM achievements
                   WHERE game_id = ?1 AND icon_url IS NOT NULL
                     AND icon_url NOT IN (SELECT url FROM ach_icon_failures)
                 UNION ALL
                 SELECT source, api_name, icon_locked_url, icon_locked_path, 1 FROM achievements
                   WHERE game_id = ?1 AND icon_locked_url IS NOT NULL
                     AND icon_locked_url NOT IN (SELECT url FROM ach_icon_failures)
                 ORDER BY 1, 2, 5",
            )?
            .query_map(params![game_id], |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get::<_, i64>(4)? != 0,
                ))
            })?
            .collect()
        })?;
        Ok(rows
            .into_iter()
            .filter(|(_, _, _, path, _)| {
                path.as_deref().is_none_or(|p| !Self::valid_icon(Path::new(p), media_root))
            })
            .map(|(source, api_name, url, _, locked)| (source, api_name, url, locked))
            .collect())
    }

    pub fn set_icon(
        db: &Db,
        game_id: i64,
        source: &str,
        api_name: &str,
        locked: bool,
        url: &str,
        path: &Path,
    ) -> Result<(), DbError> {
        // Confere a URL para download em voo não gravar em cima de URL já trocada por `save`.
        let sql = if locked {
            "UPDATE achievements SET icon_locked_path = ?4
             WHERE game_id = ?1 AND source = ?2 AND api_name = ?3 AND icon_locked_url = ?5"
        } else {
            "UPDATE achievements SET icon_path = ?4
             WHERE game_id = ?1 AND source = ?2 AND api_name = ?3 AND icon_url = ?5"
        };
        db.with(|c| {
            c.execute(
                sql,
                params![game_id, source, api_name, path.to_string_lossy(), url],
            )
            .map(|_| ())
        })
    }

    /// Guarda a URL que o servidor deu como inexistente (404/410) para não baixar de novo.
    /// Se a definição trocar de URL, o ícone volta para a fila.
    pub fn mark_icon_failed(db: &Db, url: &str, now: i64) -> Result<(), DbError> {
        db.with(|c| {
            c.execute(
                "INSERT OR REPLACE INTO ach_icon_failures (url, failed_at) VALUES (?1, ?2)",
                params![url, now],
            )
            .map(|_| ())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clock::FakeClock;
    use crate::library::Games;
    use crate::sources::{ImportedGame, LaunchSpec, SourceId};

    fn game(db: &Db) -> i64 {
        let r = Games::reconcile(
            db,
            &FakeClock::new(1_000),
            SourceId::Steam,
            &[ImportedGame {
                source: SourceId::Steam,
                source_id: "1".into(),
                name: "Halo".into(),
                install_dir: PathBuf::from("C:\\Games\\Halo"),
                launch: LaunchSpec::Uri {
                    uri: "steam://rungameid/1".into(),
                },
            }],
        )
        .unwrap();
        r.added[0]
    }

    fn def(api: &str) -> AchievementDef {
        AchievementDef {
            api_name: api.into(),
            name: format!("Nome {api}"),
            description: format!("Desc {api}"),
            hidden: false,
            icon_url: Some(format!("https://x/{api}.jpg")),
            icon_locked_url: Some(format!("https://x/{api}_g.jpg")),
            rarity: Some(12.5),
        }
    }

    fn set(apis: &[&str], unlocked: &[(&str, i64)]) -> AchievementSet {
        AchievementSet {
            defs: apis.iter().map(|a| def(a)).collect(),
            unlocked: unlocked.iter().map(|(a, t)| (a.to_string(), *t)).collect(),
            ..Default::default()
        }
    }

    fn names(v: &AchievementsView) -> Vec<&str> {
        v.items.iter().map(|i| i.api_name.as_str()).collect()
    }

    #[test]
    fn save_then_view_orders_unlocked_first() {
        let db = Db::open_in_memory().unwrap();
        let g = game(&db);
        let s = set(&["A", "B", "C", "D"], &[("C", 100), ("B", 200)]);
        assert!(AchievementStore::save(&db, g, "steam", &s).unwrap());
        let v = AchievementStore::view(&db, g).unwrap();
        assert_eq!(names(&v), ["B", "C", "A", "D"]);
        assert_eq!((v.total, v.unlocked), (4, 2));
        assert_eq!(v.items[0].unlocked_at, Some(200));
        assert_eq!(v.items[2].unlocked_at, None);
        assert_eq!(v.items[0].rarity, Some(12.5));
        assert_eq!(v.items[0].name, "Nome B");
    }

    #[test]
    fn softcore_marks_are_kept_per_source_and_count_as_a_change() {
        let db = Db::open_in_memory().unwrap();
        let g = game(&db);
        let mut s = set(&["A", "B", "C"], &[("A", 1), ("B", 2)]);
        s.softcore = vec!["B".into()];
        assert!(AchievementStore::save(&db, g, "retroachievements", &s).unwrap());
        let soft = |db: &Db| -> Vec<bool> {
            let v = AchievementStore::view(db, g).unwrap();
            ["A", "B", "C"].iter().map(|n| v.items.iter().find(|i| i.api_name == *n).unwrap().softcore).collect()
        };
        assert_eq!(soft(&db), [false, true, false], "só a B foi em softcore");
        assert!(!AchievementStore::save(&db, g, "retroachievements", &s).unwrap(), "igual: nada mudou");
        // Mesma lista de desbloqueios, mas a B virou hardcore: muda só a marca.
        s.softcore.clear();
        assert!(AchievementStore::save(&db, g, "retroachievements", &s).unwrap());
        assert_eq!(soft(&db), [false, false, false]);
        // Outra fonte do mesmo jogo não herda a marca.
        s.softcore = vec!["A".into()];
        AchievementStore::save(&db, g, "steam", &s).unwrap();
        assert!(!AchievementStore::view(&db, g).unwrap().items.iter().any(|i| i.softcore && i.api_name == "B"));
    }

    #[test]
    fn counts_per_game() {
        let db = Db::open_in_memory().unwrap();
        let g = game(&db);
        assert!(AchievementStore::counts(&db).unwrap().is_empty());
        AchievementStore::save(&db, g, "steam", &set(&["A", "B", "C"], &[("A", 1)])).unwrap();
        assert_eq!(
            AchievementStore::counts(&db).unwrap()[&g],
            AchievementCount { unlocked: 1, total: 3 }
        );
    }

    #[test]
    fn highlights_list_recent_and_rarest_unlocked() {
        let db = Db::open_in_memory().unwrap();
        let g = game(&db);
        let mut s = set(&["A", "B", "C", "D"], &[("A", 10), ("B", 30), ("C", 20)]);
        for (d, r) in s.defs.iter_mut().zip([Some(50.0), Some(2.5), None, Some(0.1)]) {
            d.rarity = r;
        }
        AchievementStore::save(&db, g, "steam", &s).unwrap();
        let h = AchievementStore::highlights(&db, 2).unwrap();
        let api = |v: &[HighlightItem]| -> Vec<String> {
            v.iter().map(|i| i.achievement.api_name.clone()).collect()
        };
        assert_eq!(api(&h.recent), ["B", "C"]);
        // D é a mais rara, mas não foi desbloqueada; C não tem raridade.
        assert_eq!(api(&h.rarest), ["B", "A"]);
        assert!(h.recent.iter().all(|i| i.game_id == g));
    }

    #[test]
    fn save_replaces_removed_achievements() {
        let db = Db::open_in_memory().unwrap();
        let g = game(&db);
        AchievementStore::save(&db, g, "steam", &set(&["A", "B"], &[("A", 1), ("B", 2)])).unwrap();
        assert!(AchievementStore::save(&db, g, "steam", &set(&["B"], &[("B", 2)])).unwrap());
        let v = AchievementStore::view(&db, g).unwrap();
        assert_eq!(names(&v), ["B"]);
        assert_eq!((v.total, v.unlocked), (1, 1));
    }

    #[test]
    fn save_reports_no_change_when_identical() {
        let db = Db::open_in_memory().unwrap();
        let g = game(&db);
        let s = set(&["A", "B"], &[("A", 1)]);
        assert!(AchievementStore::save(&db, g, "steam", &s).unwrap());
        assert!(!AchievementStore::save(&db, g, "steam", &s).unwrap());
        let mut next = set(&["B", "A"], &[("A", 1)]);
        assert!(
            AchievementStore::save(&db, g, "steam", &next).unwrap(),
            "ord mudou"
        );
        next.defs[0].rarity = Some(1.0);
        assert!(
            AchievementStore::save(&db, g, "steam", &next).unwrap(),
            "raridade mudou"
        );
        next.unlocked.push(("B".into(), 5));
        assert!(
            AchievementStore::save(&db, g, "steam", &next).unwrap(),
            "desbloqueio novo"
        );
    }

    #[test]
    fn icon_path_kept_when_url_same() {
        let db = Db::open_in_memory().unwrap();
        let g = game(&db);
        let mut s = set(&["A"], &[]);
        AchievementStore::save(&db, g, "steam", &s).unwrap();
        AchievementStore::set_icon(&db, g, "steam", "A", false, "https://x/A.jpg", Path::new("a.jpg")).unwrap();
        AchievementStore::set_icon(&db, g, "steam", "A", true, "https://x/A_g.jpg", Path::new("a_g.jpg")).unwrap();
        s.unlocked.push(("A".into(), 7));
        assert!(AchievementStore::save(&db, g, "steam", &s).unwrap());
        let v = AchievementStore::view(&db, g).unwrap();
        assert_eq!(v.items[0].icon_path, Some(PathBuf::from("a.jpg")));
        assert_eq!(v.items[0].icon_locked_path, Some(PathBuf::from("a_g.jpg")));
    }

    #[test]
    fn icon_path_cleared_when_url_changes_and_stale_url_ignored() {
        let db = Db::open_in_memory().unwrap();
        let g = game(&db);
        let mut s = set(&["A"], &[]);
        AchievementStore::save(&db, g, "steam", &s).unwrap();
        AchievementStore::set_icon(&db, g, "steam", "A", false, "https://x/A.jpg", Path::new("a.jpg")).unwrap();
        AchievementStore::set_icon(&db, g, "steam", "A", true, "https://x/A_g.jpg", Path::new("a_g.jpg")).unwrap();
        s.defs[0].icon_url = Some("https://x/new.jpg".into());
        assert!(AchievementStore::save(&db, g, "steam", &s).unwrap());
        AchievementStore::set_icon(&db, g, "steam", "A", false, "https://x/A.jpg", Path::new("stale.jpg")).unwrap();
        let v = AchievementStore::view(&db, g).unwrap();
        assert_eq!(v.items[0].icon_path, None);
        assert_eq!(v.items[0].icon_locked_path, Some(PathBuf::from("a_g.jpg")));
    }

    #[test]
    fn missing_icons_lists_both_kinds() {
        let db = Db::open_in_memory().unwrap();
        let g = game(&db);
        let existing = tempfile::NamedTempFile::new().unwrap();
        AchievementStore::save(&db, g, "steam", &set(&["A", "B"], &[])).unwrap();
        AchievementStore::set_icon(&db, g, "steam", "A", false, "https://x/A.jpg", existing.path()).unwrap();
        let m = AchievementStore::missing_icons(&db, g, None).unwrap();
        assert_eq!(
            m,
            vec![
                ("steam".into(), "A".into(), "https://x/A_g.jpg".into(), true),
                ("steam".into(), "B".into(), "https://x/B.jpg".into(), false),
                ("steam".into(), "B".into(), "https://x/B_g.jpg".into(), true),
            ]
        );
    }

    #[test]
    fn missing_icons_includes_deleted_and_outside_root_files() {
        let db = Db::open_in_memory().unwrap();
        let g = game(&db);
        let dir = tempfile::tempdir().unwrap();
        let outside = tempfile::NamedTempFile::new().unwrap();
        let icon = dir.path().join("ach-a.jpg");
        let locked = dir.path().join("ach-a-g.jpg");
        std::fs::write(&icon, b"ok").unwrap();
        std::fs::write(&locked, b"ok").unwrap();
        AchievementStore::save(&db, g, "steam", &set(&["A"], &[])).unwrap();
        AchievementStore::set_icon(&db, g, "steam", "A", false, "https://x/A.jpg", &icon).unwrap();
        AchievementStore::set_icon(&db, g, "steam", "A", true, "https://x/A_g.jpg", &locked).unwrap();
        assert!(AchievementStore::missing_icons(&db, g, Some(dir.path())).unwrap().is_empty());

        std::fs::remove_file(&icon).unwrap();
        let m = AchievementStore::missing_icons(&db, g, Some(dir.path())).unwrap();
        assert_eq!(m, vec![("steam".into(), "A".into(), "https://x/A.jpg".into(), false)]);

        // Arquivo existente fora da pasta de mídia configurada também precisa rebaixar.
        AchievementStore::set_icon(&db, g, "steam", "A", false, "https://x/A.jpg", outside.path()).unwrap();
        let m = AchievementStore::missing_icons(&db, g, Some(dir.path())).unwrap();
        assert_eq!(m, vec![("steam".into(), "A".into(), "https://x/A.jpg".into(), false)]);
    }

    #[test]
    fn failed_icon_url_is_skipped_until_url_changes() {
        let db = Db::open_in_memory().unwrap();
        let g = game(&db);
        AchievementStore::save(&db, g, "steam", &set(&["A"], &[])).unwrap();
        AchievementStore::mark_icon_failed(&db, "https://x/A.jpg", 1_000).unwrap();
        let m = AchievementStore::missing_icons(&db, g, None).unwrap();
        assert_eq!(m, vec![("steam".into(), "A".into(), "https://x/A_g.jpg".into(), true)]);

        let mut s = set(&["A"], &[]);
        s.defs[0].icon_url = Some("https://x/A2.jpg".into());
        AchievementStore::save(&db, g, "steam", &s).unwrap();
        let m = AchievementStore::missing_icons(&db, g, None).unwrap();
        assert_eq!(m.len(), 2);
        assert!(m.contains(&("steam".into(), "A".into(), "https://x/A2.jpg".into(), false)));
    }

    #[test]
    fn view_of_game_without_achievements_is_default() {
        let db = Db::open_in_memory().unwrap();
        let g = game(&db);
        assert_eq!(
            AchievementStore::view(&db, g).unwrap(),
            AchievementsView::default()
        );
    }
}
