//! Sessões de jogo (`play_sessions`).

use rusqlite::params;

use super::db::{Db, DbError};

pub struct Sessions;

impl Sessions {
    pub fn open(db: &Db, game_id: i64, now: i64) -> Result<i64, DbError> {
        db.with(|c| {
            c.execute(
                "INSERT INTO play_sessions (game_id, started_at, last_seen_at) VALUES (?1, ?2, ?2)",
                params![game_id, now],
            )?;
            Ok(c.last_insert_rowid())
        })
    }

    pub fn touch(db: &Db, session_id: i64, now: i64) -> Result<(), DbError> {
        db.with(|c| {
            c.execute(
                "UPDATE play_sessions SET last_seen_at = ?2 WHERE id = ?1 AND ended_at IS NULL",
                params![session_id, now],
            )?;
            Ok(())
        })
    }

    /// Encerra a sessão em `now` e registra `games.last_played`.
    pub fn close(db: &Db, session_id: i64, now: i64) -> Result<(), DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            tx.execute(
                "UPDATE play_sessions SET last_seen_at = ?2, ended_at = ?2 WHERE id = ?1",
                params![session_id, now],
            )?;
            tx.execute(
                "UPDATE games SET last_played = ?2
                 WHERE id = (SELECT game_id FROM play_sessions WHERE id = ?1)",
                params![session_id, now],
            )?;
            tx.commit()
        })
    }

    /// Fecha sessões que ficaram abertas (launcher morto) em `last_seen_at`,
    /// sem somar o tempo em que o launcher esteve fechado.
    pub fn recover(db: &Db) -> Result<usize, DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            tx.execute(
                "UPDATE games SET last_played = (
                     SELECT MAX(s.last_seen_at) FROM play_sessions s
                     WHERE s.game_id = games.id AND s.ended_at IS NULL)
                 WHERE COALESCE(last_played, 0) < COALESCE((
                     SELECT MAX(s.last_seen_at) FROM play_sessions s
                     WHERE s.game_id = games.id AND s.ended_at IS NULL), 0)",
                [],
            )?;
            let n = tx.execute(
                "UPDATE play_sessions SET ended_at = last_seen_at WHERE ended_at IS NULL",
                [],
            )?;
            tx.commit()?;
            Ok(n)
        })
    }
}
