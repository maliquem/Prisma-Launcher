//! Repositórios da tela "Editar jogo" (Plano 7): termos, links, ações, companheiros, scripts e
//! companheiros abertos. Recebem `&Connection` para caber na transação do salvamento.

use rusqlite::{Connection, OptionalExtension, Result, params};
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TermField {
    Platform,
    Series,
    AgeRating,
    Genres,
    Region,
    Developers,
    Origin,
    Publishers,
    Completion,
    Categories,
    Features,
}

impl TermField {
    pub const ALL: [TermField; 11] = [
        TermField::Platform,
        TermField::Series,
        TermField::AgeRating,
        TermField::Genres,
        TermField::Region,
        TermField::Developers,
        TermField::Origin,
        TermField::Publishers,
        TermField::Completion,
        TermField::Categories,
        TermField::Features,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            TermField::Platform => "platform",
            TermField::Series => "series",
            TermField::AgeRating => "age_rating",
            TermField::Genres => "genres",
            TermField::Region => "region",
            TermField::Developers => "developers",
            TermField::Origin => "origin",
            TermField::Publishers => "publishers",
            TermField::Completion => "completion",
            TermField::Categories => "categories",
            TermField::Features => "features",
        }
    }

    pub fn parse(s: &str) -> Option<TermField> {
        TermField::ALL.into_iter().find(|f| f.as_str() == s)
    }

    /// Lista de um valor só.
    pub fn single(self) -> bool {
        matches!(
            self,
            TermField::Platform
                | TermField::Series
                | TermField::AgeRating
                | TermField::Region
                | TermField::Origin
                | TermField::Completion
        )
    }
}

pub struct Terms;

impl Terms {
    /// Troca os termos do jogo naquele campo (na ordem dada) e apaga os termos órfãos.
    /// Os de `completion` ficam mesmo sem jogo: são a lista inicial.
    pub fn set(conn: &Connection, game_id: i64, field: TermField, names: &[String]) -> Result<()> {
        let names: Vec<&str> = names.iter().map(|n| n.trim()).filter(|n| !n.is_empty()).collect();
        if field.single() && names.len() > 1 {
            return Err(rusqlite::Error::InvalidParameterName(format!(
                "{} aceita um valor só",
                field.as_str()
            )));
        }
        let f = field.as_str();
        conn.execute(
            "DELETE FROM game_terms WHERE game_id = ?1 AND field = ?2",
            params![game_id, f],
        )?;
        for (ord, name) in names.iter().enumerate() {
            conn.execute(
                "INSERT OR IGNORE INTO terms (field, name) VALUES (?1, ?2)",
                params![f, name],
            )?;
            conn.execute(
                "INSERT OR IGNORE INTO game_terms (game_id, field, term_id, ord)
                 SELECT ?1, ?2, id, ?4 FROM terms WHERE field = ?2 AND name = ?3",
                params![game_id, f, name, ord as i64],
            )?;
        }
        conn.execute(
            "DELETE FROM terms WHERE field <> 'completion'
               AND NOT EXISTS (SELECT 1 FROM game_terms gt WHERE gt.term_id = terms.id)",
            [],
        )?;
        Ok(())
    }

    pub fn get(conn: &Connection, game_id: i64, field: TermField) -> Result<Vec<String>> {
        conn.prepare(
            "SELECT t.name FROM game_terms gt JOIN terms t ON t.id = gt.term_id
             WHERE gt.game_id = ?1 AND gt.field = ?2 ORDER BY gt.ord",
        )?
        .query_map(params![game_id, field.as_str()], |r| r.get(0))?
        .collect()
    }

    /// Todos os termos já usados no campo, por nome.
    pub fn suggest(conn: &Connection, field: TermField) -> Result<Vec<String>> {
        conn.prepare("SELECT name FROM terms WHERE field = ?1 ORDER BY name COLLATE NOCASE")?
            .query_map([field.as_str()], |r| r.get(0))?
            .collect()
    }

    /// O primeiro termo de cada jogo no campo (para as listas de um valor na biblioteca).
    pub fn first_by_game(
        conn: &Connection,
        field: TermField,
    ) -> Result<std::collections::HashMap<i64, String>> {
        conn.prepare(
            "SELECT gt.game_id, t.name FROM game_terms gt JOIN terms t ON t.id = gt.term_id
             WHERE gt.field = ?1 ORDER BY gt.ord DESC",
        )?
        .query_map([field.as_str()], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect()
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Link {
    pub name: String,
    pub url: String,
}

pub struct Links;

impl Links {
    pub fn replace(conn: &Connection, game_id: i64, links: &[Link]) -> Result<()> {
        conn.execute("DELETE FROM game_links WHERE game_id = ?1", [game_id])?;
        for (ord, l) in links.iter().enumerate() {
            conn.execute(
                "INSERT INTO game_links (game_id, ord, name, url) VALUES (?1, ?2, ?3, ?4)",
                params![game_id, ord as i64, l.name, l.url],
            )?;
        }
        Ok(())
    }

    pub fn list(conn: &Connection, game_id: i64) -> Result<Vec<Link>> {
        conn.prepare("SELECT name, url FROM game_links WHERE game_id = ?1 ORDER BY ord")?
            .query_map([game_id], |r| Ok(Link { name: r.get(0)?, url: r.get(1)? }))?
            .collect()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ActionKind {
    File,
    Url,
    /// A ROM do jogo (ou `path`) aberta pelo perfil `profile_id`; `args` vão depois dos do perfil.
    Emulator,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Tracking {
    Default,
    Folder,
    Process,
    None,
}

fn enum_str<T: Serialize>(v: &T) -> String {
    serde_json::to_value(v)
        .ok()
        .and_then(|v| v.as_str().map(str::to_string))
        .unwrap_or_default()
}

fn enum_parse<T: for<'de> Deserialize<'de>>(col: usize, s: String) -> Result<T> {
    serde_json::from_value(serde_json::Value::String(s.clone())).map_err(|_| {
        rusqlite::Error::FromSqlConversionFailure(
            col,
            rusqlite::types::Type::Text,
            format!("valor desconhecido {s}").into(),
        )
    })
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Action {
    pub id: Option<i64>,
    pub name: String,
    pub is_play: bool,
    pub kind: ActionKind,
    pub tracking: Tracking,
    pub path: String,
    #[serde(default)]
    pub args: String,
    #[serde(default)]
    pub workdir: String,
    #[serde(default)]
    pub profile_id: Option<i64>,
}

pub struct Actions;

impl Actions {
    /// Troca a lista. Ação com `id` desse jogo mantém o id (o `actions.last` continua valendo).
    pub fn replace(conn: &Connection, game_id: i64, actions: &[Action]) -> Result<()> {
        let keep: Vec<i64> = actions.iter().filter_map(|a| a.id).collect();
        let existing: Vec<i64> = conn
            .prepare("SELECT id FROM game_actions WHERE game_id = ?1")?
            .query_map([game_id], |r| r.get(0))?
            .collect::<Result<_>>()?;
        for id in existing.iter().filter(|id| !keep.contains(id)) {
            conn.execute("DELETE FROM game_actions WHERE id = ?1", [id])?;
        }
        for (ord, a) in actions.iter().enumerate() {
            // Id de outro jogo (ou inexistente) vira ação nova.
            let id = a.id.filter(|id| existing.contains(id));
            conn.execute(
                "INSERT INTO game_actions (id, game_id, ord, name, is_play, kind, tracking, path, args, workdir, profile_id)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
                 ON CONFLICT(id) DO UPDATE SET ord = excluded.ord, name = excluded.name,
                   is_play = excluded.is_play, kind = excluded.kind, tracking = excluded.tracking,
                   path = excluded.path, args = excluded.args, workdir = excluded.workdir,
                   profile_id = excluded.profile_id",
                params![
                    id,
                    game_id,
                    ord as i64,
                    a.name,
                    a.is_play,
                    enum_str(&a.kind),
                    enum_str(&a.tracking),
                    a.path,
                    a.args,
                    a.workdir,
                    a.profile_id
                ],
            )?;
        }
        Ok(())
    }

    pub fn list(conn: &Connection, game_id: i64) -> Result<Vec<Action>> {
        conn.prepare(
            "SELECT id, name, is_play, kind, tracking, path, args, workdir, profile_id FROM game_actions
             WHERE game_id = ?1 ORDER BY ord",
        )?
        .query_map([game_id], |r| {
            Ok(Action {
                id: Some(r.get(0)?),
                name: r.get(1)?,
                is_play: r.get(2)?,
                kind: enum_parse(3, r.get(3)?)?,
                tracking: enum_parse(4, r.get(4)?)?,
                path: r.get(5)?,
                args: r.get(6)?,
                workdir: r.get(7)?,
                profile_id: r.get(8)?,
            })
        })?
        .collect()
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Companion {
    pub path: String,
    #[serde(default)]
    pub args: String,
    pub close_on_exit: bool,
}

pub struct Companions;

impl Companions {
    pub fn replace(conn: &Connection, game_id: i64, list: &[Companion]) -> Result<()> {
        conn.execute("DELETE FROM game_companions WHERE game_id = ?1", [game_id])?;
        for (ord, c) in list.iter().enumerate() {
            conn.execute(
                "INSERT INTO game_companions (game_id, ord, path, args, close_on_exit)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![game_id, ord as i64, c.path, c.args, c.close_on_exit],
            )?;
        }
        Ok(())
    }

    pub fn list(conn: &Connection, game_id: i64) -> Result<Vec<Companion>> {
        conn.prepare(
            "SELECT path, args, close_on_exit FROM game_companions WHERE game_id = ?1 ORDER BY ord",
        )?
        .query_map([game_id], |r| {
            Ok(Companion { path: r.get(0)?, args: r.get(1)?, close_on_exit: r.get(2)? })
        })?
        .collect()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Stage {
    Pre,
    PostStart,
    PostExit,
}

impl Stage {
    pub const ALL: [Stage; 3] = [Stage::Pre, Stage::PostStart, Stage::PostExit];

    pub fn as_str(self) -> &'static str {
        match self {
            Stage::Pre => "pre",
            Stage::PostStart => "post_start",
            Stage::PostExit => "post_exit",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Script {
    pub body: String,
    pub run_global: bool,
}

impl Default for Script {
    fn default() -> Script {
        Script { body: String::new(), run_global: true }
    }
}

pub struct Scripts;

impl Scripts {
    /// Script vazio com o global ligado é o padrão: não guarda linha.
    pub fn set(conn: &Connection, game_id: i64, stage: Stage, body: &str, run_global: bool) -> Result<()> {
        if body.trim().is_empty() && run_global {
            conn.execute(
                "DELETE FROM game_scripts WHERE game_id = ?1 AND stage = ?2",
                params![game_id, stage.as_str()],
            )?;
            return Ok(());
        }
        conn.execute(
            "INSERT INTO game_scripts (game_id, stage, body, run_global) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(game_id, stage) DO UPDATE SET body = excluded.body, run_global = excluded.run_global",
            params![game_id, stage.as_str(), body, run_global],
        )?;
        Ok(())
    }

    pub fn get(conn: &Connection, game_id: i64, stage: Stage) -> Result<Script> {
        Ok(conn
            .query_row(
                "SELECT body, run_global FROM game_scripts WHERE game_id = ?1 AND stage = ?2",
                params![game_id, stage.as_str()],
                |r| Ok(Script { body: r.get(0)?, run_global: r.get(1)? }),
            )
            .optional()?
            .unwrap_or_default())
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CompanionRun {
    pub game_id: i64,
    pub pid: u32,
    pub exe: String,
    pub started_at: i64,
}

pub struct CompanionRuns;

impl CompanionRuns {
    pub fn add(conn: &Connection, game_id: i64, pid: u32, exe: &str, at: i64) -> Result<()> {
        conn.execute(
            "INSERT OR REPLACE INTO companion_runs (game_id, pid, exe, started_at) VALUES (?1, ?2, ?3, ?4)",
            params![game_id, pid, exe, at],
        )?;
        Ok(())
    }

    pub fn list(conn: &Connection, game_id: i64) -> Result<Vec<CompanionRun>> {
        Self::query(conn, "WHERE game_id = ?1", &[&game_id])
    }

    pub fn all(conn: &Connection) -> Result<Vec<CompanionRun>> {
        Self::query(conn, "", &[])
    }

    pub fn remove(conn: &Connection, game_id: i64, pid: u32) -> Result<()> {
        conn.execute(
            "DELETE FROM companion_runs WHERE game_id = ?1 AND pid = ?2",
            params![game_id, pid],
        )?;
        Ok(())
    }

    fn query(conn: &Connection, filter: &str, args: &[&dyn rusqlite::ToSql]) -> Result<Vec<CompanionRun>> {
        conn.prepare(&format!(
            "SELECT game_id, pid, exe, started_at FROM companion_runs {filter} ORDER BY started_at, pid"
        ))?
        .query_map(args, |r| {
            Ok(CompanionRun { game_id: r.get(0)?, pid: r.get(1)?, exe: r.get(2)?, started_at: r.get(3)? })
        })?
        .collect()
    }
}
