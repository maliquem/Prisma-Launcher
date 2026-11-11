use rusqlite::OptionalExtension;

use super::db::{Db, DbError};

pub struct Settings;

impl Settings {
    pub fn get(db: &Db, key: &str) -> Result<Option<String>, DbError> {
        db.with(|c| {
            c.query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| {
                r.get(0)
            })
            .optional()
        })
    }

    pub fn set(db: &Db, key: &str, value: &str) -> Result<(), DbError> {
        db.with(|c| {
            c.execute(
                "INSERT INTO settings (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                [key, value],
            )
            .map(|_| ())
        })
    }
}
