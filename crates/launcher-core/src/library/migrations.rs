use rusqlite::Connection;

pub const SCHEMA_VERSION: i64 = 9;

/// `MIGRATIONS[i]` leva o banco da versão `i` para `i + 1`.
const MIGRATIONS: [&str; SCHEMA_VERSION as usize] = [V1, V2, V3, V4, V5, V6, V7, V8, V9];

pub(super) const V1: &str = "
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

const V2: &str = "
ALTER TABLE media ADD COLUMN palette TEXT;
CREATE TABLE achievements (game_id INTEGER NOT NULL REFERENCES games(id), source TEXT NOT NULL,
  api_name TEXT NOT NULL, ord INTEGER NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL,
  hidden INTEGER NOT NULL, icon_url TEXT, icon_locked_url TEXT, icon_path TEXT, icon_locked_path TEXT,
  rarity REAL, PRIMARY KEY(game_id, source, api_name));
CREATE TABLE achievement_unlocks (game_id INTEGER NOT NULL REFERENCES games(id), source TEXT NOT NULL,
  api_name TEXT NOT NULL, unlocked_at INTEGER NOT NULL, PRIMARY KEY(game_id, source, api_name));
CREATE TABLE screenshots (game_id INTEGER NOT NULL REFERENCES games(id), provider TEXT NOT NULL,
  ord INTEGER NOT NULL, url TEXT NOT NULL, path TEXT, thumb_path TEXT, PRIMARY KEY(game_id, provider, ord));
";

/// Paleta de duas cores: a arte marcada "sem cor" (`'[]'`) volta a "não calculada" (`NULL`),
/// e `Core::backfill_palettes` a recalcula pela regra nova.
const V3: &str = "UPDATE media SET palette = NULL WHERE palette = '[]';";

/// Paleta de uma cor: de novo, a arte "sem cor" (`'[]'`) volta a `NULL` para o backfill
/// recalcular, agora aceitando uma cor só (arte com um único matiz, como dourado sobre preto).
pub(super) const V4: &str = "UPDATE media SET palette = NULL WHERE palette = '[]';";

/// Quem já foi perguntado por cada tipo de arte. Sem esta marca, um provedor que não tem a
/// arte seria consultado de novo a cada subida; com ela, cada provedor é perguntado uma vez
/// por jogo e por tipo, e quando todos já foram, o launcher desiste e espera a escolha manual.
pub(super) const V5: &str = "
CREATE TABLE art_attempts (game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, provider TEXT NOT NULL, tried_at INTEGER NOT NULL,
  PRIMARY KEY(game_id, kind, provider));
";

/// Ícones de conquista que a CDN respondeu 404/410. A marca é pela URL: se a Steam trocar a
/// URL do ícone, ele volta a ser baixado; enquanto for a mesma, não é pedido de novo.
pub(super) const V6: &str = "
CREATE TABLE ach_icon_failures (url TEXT PRIMARY KEY, failed_at INTEGER NOT NULL);
";

/// Paleta em duas passadas: a arte "sem cor" (`'[]'`) volta a `NULL` para o backfill recalcular,
/// agora com a segunda passada que aceita fundos pouco saturados.
const V7: &str = "UPDATE media SET palette = NULL WHERE palette = '[]';";

/// Tempo de jogo que a Steam registrou (`localconfig.vdf`), em segundos. O tempo mostrado é o
/// maior entre ele e a soma das sessões do launcher: jogar pelo launcher também conta na Steam.
const V8: &str = "ALTER TABLE games ADD COLUMN steam_playtime_secs INTEGER NOT NULL DEFAULT 0;";

/// Listas inteligentes (Plano 6 D): regras da busca avançada em JSON; o filtro roda no front.
const V9: &str = "
CREATE TABLE smart_lists (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    rules TEXT NOT NULL,
    sort TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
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
