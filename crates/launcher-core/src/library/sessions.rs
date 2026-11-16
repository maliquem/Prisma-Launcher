//! Sessões de jogo (`play_sessions`).

use rusqlite::params;
use serde::Serialize;

use super::db::{Db, DbError};

/// Uma sessão de jogo já gravada. `seconds` é o tempo jogado (`last_seen_at - started_at`).
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionInfo {
    pub id: i64,
    pub started_at: i64,
    /// `None` enquanto a sessão está aberta.
    pub ended_at: Option<i64>,
    pub seconds: i64,
}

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

    /// As últimas `limit` sessões do jogo, da mais recente para a mais antiga.
    pub fn recent(db: &Db, game_id: i64, limit: usize) -> Result<Vec<SessionInfo>, DbError> {
        db.with(|c| {
            c.prepare(
                "SELECT id, started_at, ended_at, last_seen_at - started_at FROM play_sessions
                 WHERE game_id = ?1 ORDER BY started_at DESC, id DESC LIMIT ?2",
            )?
            .query_map(params![game_id, limit as i64], |r| {
                Ok(SessionInfo {
                    id: r.get(0)?,
                    started_at: r.get(1)?,
                    ended_at: r.get(2)?,
                    seconds: r.get(3)?,
                })
            })?
            .collect()
        })
    }

    /// Sessões iniciadas a partir de `since` e, se forem menos de `min`, completa com as
    /// `min` mais recentes. Da mais recente para a mais antiga.
    pub fn window(
        db: &Db,
        game_id: i64,
        since: i64,
        min: usize,
    ) -> Result<Vec<SessionInfo>, DbError> {
        db.with(|c| {
            c.prepare(
                "SELECT id, started_at, ended_at, last_seen_at - started_at FROM play_sessions
                 WHERE game_id = ?1 AND (started_at >= ?2 OR id IN (
                     SELECT id FROM play_sessions WHERE game_id = ?1
                     ORDER BY started_at DESC, id DESC LIMIT ?3))
                 ORDER BY started_at DESC, id DESC",
            )?
            .query_map(params![game_id, since, min as i64], |r| {
                Ok(SessionInfo {
                    id: r.get(0)?,
                    started_at: r.get(1)?,
                    ended_at: r.get(2)?,
                    seconds: r.get(3)?,
                })
            })?
            .collect()
        })
    }

    /// Total de sessões do jogo.
    pub fn count(db: &Db, game_id: i64) -> Result<i64, DbError> {
        db.with(|c| {
            c.query_row(
                "SELECT COUNT(*) FROM play_sessions WHERE game_id = ?1",
                params![game_id],
                |r| r.get(0),
            )
        })
    }

    /// Sessões começadas depois de `since`.
    pub fn count_since(db: &Db, game_id: i64, since: i64) -> Result<i64, DbError> {
        db.with(|c| {
            c.query_row(
                "SELECT COUNT(*) FROM play_sessions WHERE game_id = ?1 AND started_at > ?2",
                params![game_id, since],
                |r| r.get(0),
            )
        })
    }

    /// Janelas `(início, fim)` de todas as sessões do jogo; a aberta termina em `now`.
    pub fn windows(db: &Db, game_id: i64, now: i64) -> Result<Vec<(i64, i64)>, DbError> {
        db.with(|c| {
            c.prepare(
                "SELECT started_at, COALESCE(ended_at, ?2) FROM play_sessions
                 WHERE game_id = ?1 ORDER BY started_at",
            )?
            .query_map(params![game_id, now], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect()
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
