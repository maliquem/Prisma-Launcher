//! Tempos guardados e fila de sessões a enviar. As tabelas são criadas no uso (sem migração numerada) para
//! não colidir com os planos que também mexem no esquema.

use rusqlite::{OptionalExtension, params};

use super::Times;
use crate::library::{Db, DbError};

/// Sessões menores que isso não são enviadas.
pub const MIN_SESSION_SECS: i64 = 60;
/// Espera depois de cada falha seguida; a última se repete.
const BACKOFF_SECS: [i64; 5] = [60, 300, 1_800, 10_800, 21_600];

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS hltb_games (game_id INTEGER PRIMARY KEY, hltb_id INTEGER NOT NULL, name TEXT NOT NULL,
  main INTEGER NOT NULL, plus INTEGER NOT NULL, full INTEGER NOT NULL, all_styles INTEGER NOT NULL,
  fetched_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS hltb_queue (session_id INTEGER PRIMARY KEY, game_id INTEGER NOT NULL,
  seconds INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0, next_try INTEGER NOT NULL DEFAULT 0);
";

/// Um jogo com sessões esperando, já somadas.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Queued {
    pub game_id: i64,
    pub sessions: Vec<i64>,
    pub seconds: i64,
}

pub struct Hltb;

impl Hltb {
    fn ensure(db: &Db) -> Result<(), DbError> {
        db.with(|c| c.execute_batch(SCHEMA))
    }

    /// `hltb_id = 0` guarda "sem correspondência segura" para não buscar de novo a cada abertura.
    pub fn save_times(db: &Db, game_id: i64, t: &Times) -> Result<(), DbError> {
        Self::ensure(db)?;
        db.with(|c| {
            c.execute(
                "INSERT INTO hltb_games (game_id, hltb_id, name, main, plus, full, all_styles, fetched_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                 ON CONFLICT(game_id) DO UPDATE SET hltb_id = excluded.hltb_id, name = excluded.name,
                   main = excluded.main, plus = excluded.plus, full = excluded.full,
                   all_styles = excluded.all_styles, fetched_at = excluded.fetched_at",
                params![game_id, t.hltb_id, t.name, t.main, t.plus, t.full, t.all, t.fetched_at],
            )
            .map(|_| ())
        })
    }

    pub fn save_no_match(db: &Db, game_id: i64, now: i64) -> Result<(), DbError> {
        let none = Times { hltb_id: 0, name: String::new(), main: 0, plus: 0, full: 0, all: 0, fetched_at: now };
        Self::save_times(db, game_id, &none)
    }

    /// A linha guardada, inclusive a de "sem correspondência" (`hltb_id == 0`).
    pub fn row(db: &Db, game_id: i64) -> Result<Option<Times>, DbError> {
        Self::ensure(db)?;
        db.with(|c| {
            c.query_row(
                "SELECT hltb_id, name, main, plus, full, all_styles, fetched_at FROM hltb_games WHERE game_id = ?1",
                [game_id],
                |r| {
                    Ok(Times {
                        hltb_id: r.get(0)?,
                        name: r.get(1)?,
                        main: r.get(2)?,
                        plus: r.get(3)?,
                        full: r.get(4)?,
                        all: r.get(5)?,
                        fetched_at: r.get(6)?,
                    })
                },
            )
            .optional()
        })
    }

    /// Entra na fila se a sessão tem pelo menos [`MIN_SESSION_SECS`]. Repetir a mesma sessão não duplica.
    pub fn enqueue(db: &Db, session_id: i64, game_id: i64, seconds: i64) -> Result<bool, DbError> {
        if seconds < MIN_SESSION_SECS {
            return Ok(false);
        }
        Self::ensure(db)?;
        db.with(|c| {
            c.execute(
                "INSERT OR IGNORE INTO hltb_queue (session_id, game_id, seconds) VALUES (?1, ?2, ?3)",
                params![session_id, game_id, seconds],
            )
            .map(|n| n > 0)
        })
    }

    /// Jogos com sessões vencidas (`next_try <= now`), uma entrada por jogo.
    pub fn due(db: &Db, now: i64) -> Result<Vec<Queued>, DbError> {
        Self::ensure(db)?;
        let rows: Vec<(i64, i64, i64)> = db.with(|c| {
            c.prepare(
                "SELECT session_id, game_id, seconds FROM hltb_queue WHERE next_try <= ?1 ORDER BY session_id",
            )?
            .query_map([now], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            .collect()
        })?;
        let mut out: Vec<Queued> = Vec::new();
        for (session, game_id, seconds) in rows {
            match out.iter_mut().find(|q| q.game_id == game_id) {
                Some(q) => {
                    q.sessions.push(session);
                    q.seconds += seconds;
                }
                None => out.push(Queued { game_id, sessions: vec![session], seconds }),
            }
        }
        Ok(out)
    }

    pub fn len(db: &Db) -> Result<i64, DbError> {
        Self::ensure(db)?;
        db.with(|c| c.query_row("SELECT COUNT(*) FROM hltb_queue", [], |r| r.get(0)))
    }

    pub fn done(db: &Db, sessions: &[i64]) -> Result<(), DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            for s in sessions {
                tx.execute("DELETE FROM hltb_queue WHERE session_id = ?1", [s])?;
            }
            tx.commit()
        })
    }

    /// Falha: espera crescente antes da próxima tentativa.
    pub fn failed(db: &Db, sessions: &[i64], now: i64) -> Result<(), DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            for s in sessions {
                let tries: i64 =
                    tx.query_row("SELECT tries FROM hltb_queue WHERE session_id = ?1", [s], |r| r.get(0))?;
                let wait = BACKOFF_SECS[(tries as usize).min(BACKOFF_SECS.len() - 1)];
                tx.execute(
                    "UPDATE hltb_queue SET tries = tries + 1, next_try = ?2 WHERE session_id = ?1",
                    params![s, now + wait],
                )?;
            }
            tx.commit()
        })
    }

    /// Libera a fila para tentar agora ("Tentar de novo").
    pub fn retry_now(db: &Db) -> Result<(), DbError> {
        Self::ensure(db)?;
        db.with(|c| c.execute("UPDATE hltb_queue SET next_try = 0", []).map(|_| ()))
    }

    pub fn clear_queue(db: &Db) -> Result<(), DbError> {
        Self::ensure(db)?;
        db.with(|c| c.execute("DELETE FROM hltb_queue", []).map(|_| ()))
    }

    pub fn clear_all(db: &Db) -> Result<(), DbError> {
        Self::ensure(db)?;
        db.with(|c| c.execute_batch("DELETE FROM hltb_queue; DELETE FROM hltb_games;"))
    }
}
