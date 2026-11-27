//! Sessões de jogo (`play_sessions`).

use std::collections::HashMap;

use rusqlite::{Connection, OptionalExtension, params};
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
    /// Tempo ausente já fechado dentro da sessão.
    pub afk_secs: i64,
}

/// Uma sessão com tudo o que a aba Sessões mostra. `game_id` é o da entrada (a linha principal);
/// `seconds` é bruto (`last_seen_at - started_at`), sem descontar `afk_secs`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionRow {
    pub id: i64,
    pub game_id: i64,
    pub started_at: i64,
    pub ended_at: Option<i64>,
    pub seconds: i64,
    pub afk_secs: i64,
    pub note: Option<String>,
    pub manual: bool,
    /// Trechos ausentes `(início, fim)`; fim `None` no trecho aberto.
    pub afk: Vec<(i64, Option<i64>)>,
}

/// Sessão posta, editada ou apagada à mão que não pode ser gravada.
#[derive(Clone, Copy, Debug, PartialEq, Eq, thiserror::Error)]
pub enum SessionError {
    #[error("session ends before it starts")]
    EndBeforeStart,
    #[error("session overlaps another session of the same game")]
    Overlap,
    #[error("session ends in the future")]
    InFuture,
    /// A sessão em andamento é do tracker: não se edita nem se apaga.
    #[error("session is still running")]
    Open,
    #[error("session not found")]
    NotFound,
}

/// As linhas (`games.id`) da mesma entrada que o jogo do parâmetro dado.
macro_rules! same_entry {
    ($n:literal) => {
        concat!(
            "(SELECT id FROM games WHERE COALESCE(group_id, id) = (SELECT COALESCE(group_id, id) FROM games WHERE id = ",
            $n,
            "))"
        )
    };
}

/// Recalcula `afk_secs` da sessão `?1` pelos trechos fechados.
const SUM_AFK: &str = "UPDATE play_sessions SET afk_secs = (SELECT COALESCE(SUM(a.ended_at - a.started_at), 0)
    FROM play_afk a WHERE a.session_id = play_sessions.id AND a.ended_at IS NOT NULL) WHERE id = ?1";

/// Fecha o trecho aberto da sessão em `at` (nunca antes do começo dele) e soma em `afk_secs`.
fn close_afk(c: &Connection, session_id: i64, at: i64) -> rusqlite::Result<()> {
    c.execute(
        "UPDATE play_afk SET ended_at = MAX(started_at, ?2) WHERE session_id = ?1 AND ended_at IS NULL",
        params![session_id, at],
    )?;
    c.execute(SUM_AFK, [session_id])?;
    Ok(())
}

/// Confere uma sessão à mão do jogo em `start..end` (`except`: a própria, na edição). Sessão aberta vai
/// até `now`.
fn check(
    c: &Connection,
    game_id: i64,
    start: i64,
    end: i64,
    now: i64,
    except: i64,
) -> rusqlite::Result<Result<(), SessionError>> {
    if end <= start {
        return Ok(Err(SessionError::EndBeforeStart));
    }
    if end > now {
        return Ok(Err(SessionError::InFuture));
    }
    let overlap: bool = c.query_row(
        concat!(
            "SELECT EXISTS(SELECT 1 FROM play_sessions WHERE game_id IN ",
            same_entry!("?1"),
            " AND id <> ?5 AND started_at < ?3 AND COALESCE(ended_at, ?4) > ?2)"
        ),
        params![game_id, start, end, now, except],
        |r| r.get(0),
    )?;
    Ok(if overlap { Err(SessionError::Overlap) } else { Ok(()) })
}

/// O jogo (a linha) da sessão fechada `id`.
/// O jogo e o fim de uma sessão fechada.
fn owner(c: &Connection, id: i64) -> rusqlite::Result<Result<(i64, i64), SessionError>> {
    let row: Option<(i64, i64, bool)> = c
        .query_row(
            "SELECT game_id, last_seen_at, ended_at IS NULL FROM play_sessions WHERE id = ?1",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    Ok(match row {
        None => Err(SessionError::NotFound),
        Some((_, _, true)) => Err(SessionError::Open),
        Some((game, end, false)) => Ok((game, end)),
    })
}

/// "Jogado por último" acompanha a sessão editada ou apagada (que terminava em `old_end`): se a data vinha dela,
/// ou se a sessão passou dela, vira o fim da sessão mais recente do jogo. Data de loja anterior fica.
fn sync_last_played(c: &Connection, game: i64, old_end: i64) -> rusqlite::Result<()> {
    c.execute(
        "UPDATE games SET last_played = (SELECT MAX(last_seen_at) FROM play_sessions WHERE game_id = ?1)
         WHERE id = ?1 AND (last_played = ?2
           OR COALESCE(last_played, 0) < (SELECT MAX(last_seen_at) FROM play_sessions WHERE game_id = ?1))",
        params![game, old_end],
    )
    .map(|_| ())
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
            close_afk(&tx, session_id, now)?;
            tx.execute(
                "UPDATE games SET last_played = ?2
                 WHERE id = (SELECT game_id FROM play_sessions WHERE id = ?1)",
                params![session_id, now],
            )?;
            tx.commit()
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
                "SELECT id, started_at, ended_at, last_seen_at - started_at, afk_secs FROM play_sessions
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
                    afk_secs: r.get(4)?,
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

    /// Os outros jogos com sessão em algum instante de `from..=to`. Sessão aberta não tem fim.
    pub fn other_games_between(
        db: &Db,
        game_id: i64,
        from: i64,
        to: i64,
    ) -> Result<Vec<i64>, DbError> {
        db.with(|c| {
            c.prepare(
                "SELECT DISTINCT game_id FROM play_sessions WHERE game_id <> ?1
                 AND started_at <= ?3 AND COALESCE(ended_at, ?3) >= ?2",
            )?
            .query_map(params![game_id, from, to], |r| r.get(0))?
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
            // Trecho ausente aberto fecha no último instante em que a sessão foi vista.
            let afk: Vec<(i64, i64)> = tx
                .prepare(
                    "SELECT DISTINCT s.id, s.last_seen_at FROM play_afk a JOIN play_sessions s ON s.id = a.session_id
                     WHERE a.ended_at IS NULL",
                )?
                .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
                .collect::<rusqlite::Result<_>>()?;
            for (id, at) in afk {
                close_afk(&tx, id, at)?;
            }
            let n = tx.execute(
                "UPDATE play_sessions SET ended_at = last_seen_at WHERE ended_at IS NULL",
                [],
            )?;
            tx.commit()?;
            Ok(n)
        })
    }

    /// Sessões que começam em `from..=to`, de um jogo (todas as lojas da entrada dele) ou de todos, da mais
    /// recente para a mais antiga, com os trechos ausentes.
    pub fn list(db: &Db, from: i64, to: i64, game_id: Option<i64>) -> Result<Vec<SessionRow>, DbError> {
        const WHERE: &str = concat!(
            "WHERE s.started_at BETWEEN ?1 AND ?2 AND (?3 IS NULL OR s.game_id IN ",
            same_entry!("?3"),
            ")"
        );
        db.with(|c| {
            let mut afk: HashMap<i64, Vec<(i64, Option<i64>)>> = HashMap::new();
            let sql = format!(
                "SELECT a.session_id, a.started_at, a.ended_at FROM play_afk a
                 JOIN play_sessions s ON s.id = a.session_id {WHERE} ORDER BY a.started_at, a.id"
            );
            for row in c
                .prepare(&sql)?
                .query_map(params![from, to, game_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            {
                let (id, a, b): (i64, i64, Option<i64>) = row?;
                afk.entry(id).or_default().push((a, b));
            }
            let sql = format!(
                "SELECT s.id, COALESCE(g.group_id, g.id), s.started_at, s.ended_at, s.last_seen_at - s.started_at,
                        s.afk_secs, s.note, s.manual
                 FROM play_sessions s JOIN games g ON g.id = s.game_id {WHERE}
                 ORDER BY s.started_at DESC, s.id DESC"
            );
            c.prepare(&sql)?
                .query_map(params![from, to, game_id], |r| {
                    let id = r.get(0)?;
                    Ok(SessionRow {
                        id,
                        game_id: r.get(1)?,
                        started_at: r.get(2)?,
                        ended_at: r.get(3)?,
                        seconds: r.get(4)?,
                        afk_secs: r.get(5)?,
                        note: r.get(6)?,
                        manual: r.get(7)?,
                        afk: afk.remove(&id).unwrap_or_default(),
                    })
                })?
                .collect()
        })
    }

    /// Grava uma sessão posta à mão no jogo. Devolve o id dela.
    pub fn add_manual(
        db: &Db,
        game_id: i64,
        start: i64,
        end: i64,
        note: Option<&str>,
        now: i64,
    ) -> Result<Result<i64, SessionError>, DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            if let Err(e) = check(&tx, game_id, start, end, now, 0)? {
                return Ok(Err(e));
            }
            tx.execute(
                "INSERT INTO play_sessions (game_id, started_at, last_seen_at, ended_at, note, manual)
                 VALUES (?1, ?2, ?3, ?3, ?4, 1)",
                params![game_id, start, end, note],
            )?;
            let id = tx.last_insert_rowid();
            tx.execute(
                "UPDATE games SET last_played = ?2 WHERE id = ?1 AND COALESCE(last_played, 0) < ?2",
                params![game_id, end],
            )?;
            tx.commit()?;
            Ok(Ok(id))
        })
    }

    /// Muda início, fim e nota de uma sessão fechada. Trechos ausentes fora do novo intervalo somem e os que
    /// cruzam a borda são cortados. Devolve o jogo (a linha) da sessão.
    pub fn edit(
        db: &Db,
        id: i64,
        start: i64,
        end: i64,
        note: Option<&str>,
        now: i64,
    ) -> Result<Result<i64, SessionError>, DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            let (game, old_end) = match owner(&tx, id)? {
                Ok(g) => g,
                Err(e) => return Ok(Err(e)),
            };
            if let Err(e) = check(&tx, game, start, end, now, id)? {
                return Ok(Err(e));
            }
            tx.execute(
                "UPDATE play_sessions SET started_at = ?2, last_seen_at = ?3, ended_at = ?3, note = ?4 WHERE id = ?1",
                params![id, start, end, note],
            )?;
            tx.execute(
                "DELETE FROM play_afk WHERE session_id = ?1 AND (ended_at <= ?2 OR started_at >= ?3)",
                params![id, start, end],
            )?;
            tx.execute(
                "UPDATE play_afk SET started_at = MAX(started_at, ?2), ended_at = MIN(ended_at, ?3)
                 WHERE session_id = ?1",
                params![id, start, end],
            )?;
            tx.execute(SUM_AFK, [id])?;
            sync_last_played(&tx, game, old_end)?;
            tx.commit()?;
            Ok(Ok(game))
        })
    }

    /// Apaga uma sessão fechada (os trechos vão junto). Devolve o jogo (a linha) da sessão.
    pub fn delete(db: &Db, id: i64) -> Result<Result<i64, SessionError>, DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            let (game, old_end) = match owner(&tx, id)? {
                Ok(g) => g,
                Err(e) => return Ok(Err(e)),
            };
            tx.execute("DELETE FROM play_sessions WHERE id = ?1", [id])?;
            sync_last_played(&tx, game, old_end)?;
            tx.commit()?;
            Ok(Ok(game))
        })
    }

    /// Abre um trecho ausente na sessão em `at`.
    pub fn afk_open(db: &Db, session_id: i64, at: i64) -> Result<(), DbError> {
        db.with(|c| {
            c.execute(
                "INSERT INTO play_afk (session_id, started_at) VALUES (?1, ?2)",
                params![session_id, at],
            )
            .map(|_| ())
        })
    }

    /// Fecha o trecho ausente aberto da sessão em `at` e soma em `afk_secs`.
    pub fn afk_close(db: &Db, session_id: i64, at: i64) -> Result<(), DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            close_afk(&tx, session_id, at)?;
            tx.commit()
        })
    }
}
