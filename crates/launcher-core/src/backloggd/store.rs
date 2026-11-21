//! Jogos já achados no site e fila de registros a enviar. Tabelas criadas no uso, como as do HLTB.

use rusqlite::{OptionalExtension, params};

use crate::hltb::backoff;
use crate::library::{Db, DbError};

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS backloggd_games (game_id INTEGER PRIMARY KEY, slug TEXT NOT NULL,
  fetched_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS backloggd_queue (id INTEGER PRIMARY KEY, game_id INTEGER NOT NULL, action TEXT NOT NULL,
  status_id INTEGER NOT NULL DEFAULT 5, tries INTEGER NOT NULL DEFAULT 0, next_try INTEGER NOT NULL DEFAULT 0,
  UNIQUE (game_id, action));
";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    /// "Jogando" (sessão começou).
    Playing,
    /// "Jogado" com o `status_id` escolhido na página do jogo.
    Played(i64),
}

/// Um registro esperando.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Item {
    pub id: i64,
    pub game_id: i64,
    pub action: Action,
}

pub struct Backloggd;

impl Backloggd {
    fn ensure(db: &Db) -> Result<(), DbError> {
        db.with(|c| c.execute_batch(SCHEMA))
    }

    /// O slug do jogo no site e quando foi achado. Slug vazio guarda "sem correspondência segura".
    pub fn link(db: &Db, game_id: i64) -> Result<Option<(String, i64)>, DbError> {
        Self::ensure(db)?;
        db.with(|c| {
            c.query_row("SELECT slug, fetched_at FROM backloggd_games WHERE game_id = ?1", [game_id], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .optional()
        })
    }

    pub fn save_link(db: &Db, game_id: i64, slug: &str, now: i64) -> Result<(), DbError> {
        Self::ensure(db)?;
        db.with(|c| {
            c.execute(
                "INSERT INTO backloggd_games (game_id, slug, fetched_at) VALUES (?1, ?2, ?3)
                 ON CONFLICT(game_id) DO UPDATE SET slug = excluded.slug, fetched_at = excluded.fetched_at",
                params![game_id, slug, now],
            )
            .map(|_| ())
        })
    }

    /// "Jogando": um por jogo na fila; repetir não duplica.
    pub fn enqueue_playing(db: &Db, game_id: i64) -> Result<bool, DbError> {
        Self::ensure(db)?;
        db.with(|c| {
            c.execute("INSERT OR IGNORE INTO backloggd_queue (game_id, action) VALUES (?1, 'playing')", [game_id])
                .map(|n| n > 0)
        })
    }

    /// "Jogado": a última escolha da pessoa vale, e sai na hora.
    pub fn enqueue_played(db: &Db, game_id: i64, status: i64) -> Result<(), DbError> {
        Self::ensure(db)?;
        db.with(|c| {
            c.execute(
                "INSERT INTO backloggd_queue (game_id, action, status_id) VALUES (?1, 'played', ?2)
                 ON CONFLICT(game_id, action) DO UPDATE SET status_id = excluded.status_id, tries = 0, next_try = 0",
                params![game_id, status],
            )
            .map(|_| ())
        })
    }

    /// Vencidos (`next_try <= now`), na ordem em que entraram ("jogando" antes de "jogado").
    pub fn due(db: &Db, now: i64) -> Result<Vec<Item>, DbError> {
        Self::ensure(db)?;
        db.with(|c| {
            c.prepare("SELECT id, game_id, action, status_id FROM backloggd_queue WHERE next_try <= ?1 ORDER BY id")?
                .query_map([now], |r| {
                    let action: String = r.get(2)?;
                    Ok(Item {
                        id: r.get(0)?,
                        game_id: r.get(1)?,
                        action: if action == "playing" { Action::Playing } else { Action::Played(r.get(3)?) },
                    })
                })?
                .collect()
        })
    }

    /// Registros na fila. Sem a tabela (integração nunca usada) é 0, sem criá-la.
    pub fn len(db: &Db) -> Result<i64, DbError> {
        db.with(|c| {
            let exists: i64 =
                c.query_row("SELECT COUNT(*) FROM sqlite_master WHERE name = 'backloggd_queue'", [], |r| r.get(0))?;
            if exists == 0 {
                return Ok(0);
            }
            c.query_row("SELECT COUNT(*) FROM backloggd_queue", [], |r| r.get(0))
        })
    }

    /// Tira da fila o que foi enviado. Uma escolha nova feita durante o envio ("Zerado" logo depois de
    /// "Jogado") mudou o `status_id` e fica para o próximo envio.
    pub fn done(db: &Db, item: &Item) -> Result<(), DbError> {
        let status = match item.action {
            Action::Playing => 5,
            Action::Played(s) => s,
        };
        db.with(|c| {
            c.execute("DELETE FROM backloggd_queue WHERE id = ?1 AND status_id = ?2", params![item.id, status])
                .map(|_| ())
        })
    }

    /// Falha: espera crescente, a mesma do HLTB.
    pub fn failed(db: &Db, id: i64, now: i64) -> Result<(), DbError> {
        db.with(|c| {
            let tries: i64 = c.query_row("SELECT tries FROM backloggd_queue WHERE id = ?1", [id], |r| r.get(0))?;
            c.execute(
                "UPDATE backloggd_queue SET tries = tries + 1, next_try = ?2 WHERE id = ?1",
                params![id, now + backoff(tries)],
            )
            .map(|_| ())
        })
    }

    pub fn retry_now(db: &Db) -> Result<(), DbError> {
        Self::ensure(db)?;
        db.with(|c| c.execute("UPDATE backloggd_queue SET next_try = 0", []).map(|_| ()))
    }

    pub fn clear_all(db: &Db) -> Result<(), DbError> {
        Self::ensure(db)?;
        db.with(|c| c.execute_batch("DELETE FROM backloggd_queue; DELETE FROM backloggd_games;"))
    }
}
