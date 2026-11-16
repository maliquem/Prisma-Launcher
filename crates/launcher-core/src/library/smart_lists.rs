use serde::Serialize;

use super::db::{Db, DbError};

/// Lista inteligente (Plano 6 D): guarda as regras da busca avançada, não os jogos. O filtro
/// roda no front; aqui só se guarda e valida o formato.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartList {
    pub id: i64,
    pub name: String,
    /// JSON das regras (`{ "v": 1, ... }`), como o front mandou.
    pub rules: String,
    /// Ordem da lista, como o front a nomeia (`last_played_desc`...).
    pub sort: String,
    pub created_at: i64,
}

pub struct SmartLists;

impl SmartLists {
    pub fn list(db: &Db) -> Result<Vec<SmartList>, DbError> {
        db.with(|c| {
            c.prepare("SELECT id, name, rules, sort, created_at FROM smart_lists ORDER BY name")?
                .query_map([], |r| {
                    Ok(SmartList {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        rules: r.get(2)?,
                        sort: r.get(3)?,
                        created_at: r.get(4)?,
                    })
                })?
                .collect()
        })
    }

    pub fn create(db: &Db, name: &str, rules: &str, sort: &str, now: i64) -> Result<i64, DbError> {
        db.with(|c| {
            c.execute(
                "INSERT INTO smart_lists (name, rules, sort, created_at) VALUES (?1, ?2, ?3, ?4)",
                rusqlite::params![name, rules, sort, now],
            )?;
            Ok(c.last_insert_rowid())
        })
    }

    pub fn update(db: &Db, id: i64, name: &str, rules: &str, sort: &str) -> Result<(), DbError> {
        db.with(|c| {
            c.execute(
                "UPDATE smart_lists SET name = ?2, rules = ?3, sort = ?4 WHERE id = ?1",
                rusqlite::params![id, name, rules, sort],
            )
            .map(|_| ())
        })
    }

    pub fn delete(db: &Db, id: i64) -> Result<(), DbError> {
        db.with(|c| c.execute("DELETE FROM smart_lists WHERE id = ?1", [id]).map(|_| ()))
    }
}
