use serde::Serialize;

use super::db::{Db, DbError};

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Collection {
    pub id: i64,
    pub name: String,
    pub game_count: i64,
}

/// Tags e coleções. Apagar uma coleção nunca apaga jogos.
pub struct Organize;

impl Organize {
    pub fn tag(db: &Db, game_id: i64, name: &str) -> Result<(), DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            tx.execute("INSERT OR IGNORE INTO tags (name) VALUES (?1)", [name])?;
            tx.execute(
                "INSERT OR IGNORE INTO game_tags (game_id, tag_id)
                 SELECT ?1, id FROM tags WHERE name = ?2",
                rusqlite::params![game_id, name],
            )?;
            tx.commit()
        })
    }

    /// Remove a tag do jogo; a tag que ficar sem jogos some.
    pub fn untag(db: &Db, game_id: i64, name: &str) -> Result<(), DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            tx.execute(
                "DELETE FROM game_tags WHERE game_id = ?1
                 AND tag_id = (SELECT id FROM tags WHERE name = ?2)",
                rusqlite::params![game_id, name],
            )?;
            tx.execute(
                "DELETE FROM tags WHERE NOT EXISTS (SELECT 1 FROM game_tags WHERE tag_id = tags.id)",
                [],
            )?;
            tx.commit()
        })
    }

    pub fn tags(db: &Db) -> Result<Vec<String>, DbError> {
        db.with(|c| {
            c.prepare("SELECT name FROM tags ORDER BY name")?
                .query_map([], |r| r.get(0))?
                .collect()
        })
    }

    pub fn create_collection(db: &Db, name: &str) -> Result<i64, DbError> {
        db.with(|c| {
            c.execute("INSERT INTO collections (name) VALUES (?1)", [name])?;
            Ok(c.last_insert_rowid())
        })
    }

    pub fn rename_collection(db: &Db, id: i64, name: &str) -> Result<(), DbError> {
        db.with(|c| {
            c.execute(
                "UPDATE collections SET name = ?2 WHERE id = ?1",
                rusqlite::params![id, name],
            )
            .map(|_| ())
        })
    }

    pub fn delete_collection(db: &Db, id: i64) -> Result<(), DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            tx.execute(
                "DELETE FROM collection_games WHERE collection_id = ?1",
                [id],
            )?;
            tx.execute("DELETE FROM collections WHERE id = ?1", [id])?;
            tx.commit()
        })
    }

    pub fn add_to_collection(db: &Db, id: i64, game_id: i64) -> Result<(), DbError> {
        db.with(|c| {
            c.execute(
                "INSERT OR IGNORE INTO collection_games (collection_id, game_id) VALUES (?1, ?2)",
                rusqlite::params![id, game_id],
            )
            .map(|_| ())
        })
    }

    pub fn remove_from_collection(db: &Db, id: i64, game_id: i64) -> Result<(), DbError> {
        db.with(|c| {
            c.execute(
                "DELETE FROM collection_games WHERE collection_id = ?1 AND game_id = ?2",
                rusqlite::params![id, game_id],
            )
            .map(|_| ())
        })
    }

    pub fn collections(db: &Db) -> Result<Vec<Collection>, DbError> {
        Self::collections_shown(db, &[])
    }

    /// Como `collections`, contando só as entradas que a biblioteca mostra com as lojas de `only` em
    /// "só instalados": a principal aparece, ou alguma outra loja dela (a mesma regra de `shown_rule`).
    pub fn collections_shown(db: &Db, only: &[&str]) -> Result<Vec<Collection>, DbError> {
        // Linha `x` aparece: instalada (com a edição de "instalado", se houver) ou de loja fora de `only`.
        let shown = |x: &str| {
            format!(
                "(COALESCE((SELECT o.value = '1' FROM game_overrides o WHERE o.game_id = {x}.id
                   AND o.key = 'installed'), {x}.installed)
                  OR {x}.source NOT IN (SELECT value FROM json_each(?1)))"
            )
        };
        let sql = format!(
            "SELECT c.id, c.name, COUNT(g.id) FROM collections c
             LEFT JOIN collection_games cg ON cg.collection_id = c.id
             LEFT JOIN games g ON g.id = cg.game_id AND g.group_id IS NULL
               AND ({} OR EXISTS (SELECT 1 FROM games m WHERE m.group_id = g.id AND {}))
             GROUP BY c.id ORDER BY c.name",
            shown("g"),
            shown("m"),
        );
        let only = serde_json::to_string(only).unwrap_or_else(|_| "[]".into());
        db.with(|c| {
            c.prepare(&sql)?
            .query_map([only], |r| {
                Ok(Collection {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    game_count: r.get(2)?,
                })
            })?
            .collect()
        })
    }
}
