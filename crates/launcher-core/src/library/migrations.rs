use rusqlite::Connection;

pub const SCHEMA_VERSION: i64 = 1;

/// `MIGRATIONS[i]` leva o banco da versão `i` para `i + 1`.
const MIGRATIONS: [&str; SCHEMA_VERSION as usize] = [V1];

const V1: &str = "
CREATE TABLE games (id INTEGER PRIMARY KEY, source TEXT NOT NULL, source_id TEXT NOT NULL,
  name TEXT NOT NULL, install_dir TEXT NOT NULL, launch TEXT NOT NULL,
  installed INTEGER NOT NULL DEFAULT 1, hidden INTEGER NOT NULL DEFAULT 0, favorite INTEGER NOT NULL DEFAULT 0,
  added_at INTEGER NOT NULL, last_played INTEGER,
  metadata_state TEXT NOT NULL DEFAULT 'pending',
  UNIQUE(source, source_id));
CREATE TABLE game_overrides (game_id INTEGER NOT NULL REFERENCES games(id), key TEXT NOT NULL, value TEXT NOT NULL,
  PRIMARY KEY(game_id, key));
CREATE TABLE metadata (game_id INTEGER NOT NULL REFERENCES games(id), field TEXT NOT NULL, provider TEXT NOT NULL,
  value TEXT NOT NULL, fetched_at INTEGER NOT NULL, PRIMARY KEY(game_id, field, provider));
CREATE TABLE media (game_id INTEGER NOT NULL REFERENCES games(id), kind TEXT NOT NULL, provider TEXT NOT NULL,
  path TEXT NOT NULL, thumb_path TEXT, hash TEXT NOT NULL, PRIMARY KEY(game_id, kind, provider));
CREATE TABLE play_sessions (id INTEGER PRIMARY KEY, game_id INTEGER NOT NULL REFERENCES games(id),
  started_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL, ended_at INTEGER);
CREATE INDEX play_sessions_game ON play_sessions(game_id);
CREATE TABLE tags (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
CREATE TABLE game_tags (game_id INTEGER NOT NULL REFERENCES games(id), tag_id INTEGER NOT NULL REFERENCES tags(id), PRIMARY KEY(game_id, tag_id));
CREATE TABLE collections (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
CREATE TABLE collection_games (collection_id INTEGER NOT NULL REFERENCES collections(id), game_id INTEGER NOT NULL REFERENCES games(id), PRIMARY KEY(collection_id, game_id));
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
";

pub(super) fn current_version(conn: &Connection) -> rusqlite::Result<i64> {
    conn.pragma_query_value(None, "user_version", |r| r.get(0))
}

pub(super) fn has_user_tables(conn: &Connection) -> rusqlite::Result<bool> {
    conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%')",
        [],
        |r| r.get(0),
    )
}

/// Aplica as migrações pendentes numa única transação.
pub(super) fn migrate(conn: &mut Connection) -> rusqlite::Result<()> {
    let from = current_version(conn)?;
    // Versão negativa é recusada em `Db::open`; aqui só não indexa fora da lista.
    if !(0..SCHEMA_VERSION).contains(&from) {
        return Ok(());
    }
    let tx = conn.transaction()?;
    for sql in &MIGRATIONS[from as usize..] {
        tx.execute_batch(sql)?;
    }
    tx.pragma_update(None, "user_version", SCHEMA_VERSION)?;
    tx.commit()
}
