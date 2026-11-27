use rusqlite::Connection;

pub const SCHEMA_VERSION: i64 = 18;

/// `MIGRATIONS[i]` leva o banco da versão `i` para `i + 1`.
const MIGRATIONS: [&str; SCHEMA_VERSION as usize] = [V1, V2, V3, V4, V5, V6, V7, V8, V9, V10, V11, V12, V13, V14, V15, V16, V17, V18];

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

/// Edição de jogo (Plano 7): listas de termos, links, ações, companheiros, scripts e os
/// companheiros abertos. A plataforma editada (override `platform`, texto livre) vira termo.
const V10: &str = "
ALTER TABLE games ADD COLUMN modified_at INTEGER;
CREATE TABLE terms (id INTEGER PRIMARY KEY, field TEXT NOT NULL, name TEXT NOT NULL, UNIQUE(field, name));
CREATE TABLE game_terms (game_id INTEGER NOT NULL REFERENCES games(id), field TEXT NOT NULL,
  term_id INTEGER NOT NULL REFERENCES terms(id), ord INTEGER NOT NULL, PRIMARY KEY(game_id, field, term_id));
CREATE TABLE game_links (game_id INTEGER NOT NULL REFERENCES games(id), ord INTEGER NOT NULL,
  name TEXT NOT NULL, url TEXT NOT NULL, PRIMARY KEY(game_id, ord));
CREATE TABLE game_actions (id INTEGER PRIMARY KEY, game_id INTEGER NOT NULL REFERENCES games(id), ord INTEGER NOT NULL,
  name TEXT NOT NULL, is_play INTEGER NOT NULL, kind TEXT NOT NULL, tracking TEXT NOT NULL,
  path TEXT NOT NULL, args TEXT NOT NULL DEFAULT '', workdir TEXT NOT NULL DEFAULT '');
CREATE TABLE game_companions (game_id INTEGER NOT NULL REFERENCES games(id), ord INTEGER NOT NULL,
  path TEXT NOT NULL, args TEXT NOT NULL DEFAULT '', close_on_exit INTEGER NOT NULL, PRIMARY KEY(game_id, ord));
CREATE TABLE game_scripts (game_id INTEGER NOT NULL REFERENCES games(id), stage TEXT NOT NULL,
  body TEXT NOT NULL, run_global INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(game_id, stage));
CREATE TABLE companion_runs (game_id INTEGER NOT NULL REFERENCES games(id), pid INTEGER NOT NULL,
  exe TEXT NOT NULL, started_at INTEGER NOT NULL, PRIMARY KEY(game_id, pid));
INSERT INTO terms (field, name) VALUES ('completion', 'Não jogado'), ('completion', 'Jogando'),
  ('completion', 'Pausado'), ('completion', 'Concluído'), ('completion', '100%'),
  ('completion', 'Abandonado'), ('completion', 'Planejado');
INSERT OR IGNORE INTO terms (field, name)
  SELECT 'platform', TRIM(value) FROM game_overrides WHERE key = 'platform' AND TRIM(value) <> '';
INSERT INTO game_terms (game_id, field, term_id, ord)
  SELECT o.game_id, 'platform', t.id, 0 FROM game_overrides o
  JOIN terms t ON t.field = 'platform' AND t.name = TRIM(o.value) WHERE o.key = 'platform';
INSERT INTO game_overrides (game_id, key, value)
  SELECT DISTINCT game_id, 'terms.platform', '1' FROM game_terms WHERE field = 'platform';
DELETE FROM game_overrides WHERE key = 'platform';
";

/// Social (Plano 10): amigos, conversas, mensagens e a fila de entrega por destinatário.
const V11: &str = "
CREATE TABLE IF NOT EXISTS social_friends (node_id TEXT PRIMARY KEY, name TEXT NOT NULL, avatar BLOB, relay TEXT,
  state TEXT NOT NULL, last_seen INTEGER);
CREATE TABLE IF NOT EXISTS social_conversations (id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL DEFAULT '',
  owner TEXT);
CREATE TABLE IF NOT EXISTS social_members (conv TEXT NOT NULL REFERENCES social_conversations(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL, PRIMARY KEY(conv, node_id));
CREATE TABLE IF NOT EXISTS social_messages (id TEXT PRIMARY KEY, conv TEXT NOT NULL, author TEXT NOT NULL, text TEXT NOT NULL,
  at INTEGER NOT NULL, kind TEXT NOT NULL, link TEXT, game TEXT);
CREATE INDEX IF NOT EXISTS social_messages_conv ON social_messages(conv, at);
CREATE TABLE IF NOT EXISTS social_delivery (msg_id TEXT NOT NULL REFERENCES social_messages(id) ON DELETE CASCADE,
  peer TEXT NOT NULL, state TEXT NOT NULL, PRIMARY KEY(msg_id, peer));
";

/// Overlay (Plano 11): API gráfica do jogo (`dx9` por enquanto), vista nos módulos do processo.
const V12: &str = "ALTER TABLE games ADD COLUMN graphics_api TEXT;";

/// Emuladores (Plano 12): emuladores, perfis (um por core no RetroArch), pastas de ROMs e o perfil das
/// ações do tipo Emulador. `platforms` e `extensions` são listas em JSON; `preset_key` liga ao preset.
const V13: &str = "
CREATE TABLE IF NOT EXISTS emulators (id INTEGER PRIMARY KEY, name TEXT NOT NULL, preset TEXT, exe TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS emulator_profiles (id INTEGER PRIMARY KEY,
  emulator_id INTEGER NOT NULL REFERENCES emulators(id) ON DELETE CASCADE, name TEXT NOT NULL,
  platforms TEXT NOT NULL DEFAULT '[]', args TEXT NOT NULL DEFAULT '', extensions TEXT NOT NULL DEFAULT '[]',
  workdir TEXT NOT NULL DEFAULT '', enabled INTEGER NOT NULL DEFAULT 1, preset_key TEXT);
CREATE TABLE IF NOT EXISTS rom_folders (id INTEGER PRIMARY KEY, path TEXT NOT NULL UNIQUE, platform TEXT,
  profile_id INTEGER REFERENCES emulator_profiles(id) ON DELETE SET NULL, scan TEXT NOT NULL DEFAULT 'startup',
  last_scan INTEGER);
ALTER TABLE game_actions ADD COLUMN profile_id INTEGER;
";

/// Índices pelo termo e pela etiqueta: limpar termo ou etiqueta órfã (e a checagem de chave
/// estrangeira ao apagá-los) procura por `term_id`/`tag_id`, que a chave primária não cobre.
const V14: &str = "
CREATE INDEX IF NOT EXISTS game_terms_term ON game_terms(term_id);
CREATE INDEX IF NOT EXISTS game_tags_tag ON game_tags(tag_id);
";

/// Dado extra por jogo de loja (o namespace da Epic, para as conquistas), preenchido ao atualizar as lojas.
const V15: &str = "
CREATE TABLE IF NOT EXISTS store_links (
  source TEXT NOT NULL, source_id TEXT NOT NULL, extra TEXT NOT NULL,
  PRIMARY KEY (source, source_id)
);
";

/// Plano 18: o que o PCGamingWiki informou de cada jogo (`state` é o da última tentativa; `data` guarda o
/// último bom). Repete `store_links` porque os Planos 15 e 18 nasceram ambos como V15: um banco que já está
/// na 15 por um deles ganha aqui a tabela do outro.
const V16: &str = "
CREATE TABLE IF NOT EXISTS pcgw (game_id INTEGER PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE, state TEXT NOT NULL,
  page TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '', fetched_at INTEGER NOT NULL DEFAULT 0,
  retry_at INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS store_links (
  source TEXT NOT NULL, source_id TEXT NOT NULL, extra TEXT NOT NULL,
  PRIMARY KEY (source, source_id)
);
";

/// Plano 19: o mesmo jogo em várias lojas vira uma entrada. `group_id` aponta a linha principal da entrada
/// (nula nela e nos jogos sozinhos); cada linha guarda o próprio tempo, sessões, edições e metadados.
/// `store_off` tira a loja da escolha do Jogar; `store_default` (na principal) é a loja que abre sem perguntar;
/// `group_lock` marca a linha separada à mão, que a junção automática não pega mais.
const V17: &str = "
ALTER TABLE games ADD COLUMN group_id INTEGER;
ALTER TABLE games ADD COLUMN store_off INTEGER NOT NULL DEFAULT 0;
ALTER TABLE games ADD COLUMN store_default INTEGER;
ALTER TABLE games ADD COLUMN group_lock INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS games_group ON games(group_id);
";

/// Sessões de jogo: o tempo ausente (AFK) somado de cada sessão, nota e marca de sessão posta à mão, e os
/// trechos ausentes (`ended_at` nulo = trecho aberto).
const V18: &str = "
ALTER TABLE play_sessions ADD COLUMN afk_secs INTEGER NOT NULL DEFAULT 0;
ALTER TABLE play_sessions ADD COLUMN note TEXT;
ALTER TABLE play_sessions ADD COLUMN manual INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS play_afk (id INTEGER PRIMARY KEY,
  session_id INTEGER NOT NULL REFERENCES play_sessions(id) ON DELETE CASCADE,
  started_at INTEGER NOT NULL, ended_at INTEGER);
CREATE INDEX IF NOT EXISTS play_afk_session ON play_afk(session_id);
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

fn has_column(conn: &Connection, table: &str, column: &str) -> rusqlite::Result<bool> {
    conn.query_row("SELECT EXISTS(SELECT 1 FROM pragma_table_info(?1) WHERE name = ?2)", [table, column], |r| r.get(0))
}

/// Aplica as migrações pendentes numa única transação.
pub(super) fn migrate(conn: &mut Connection) -> rusqlite::Result<()> {
    let from = current_version(conn)?;
    // Versão negativa é recusada em `Db::open`; aqui só não indexa fora da lista.
    if !(0..SCHEMA_VERSION).contains(&from) {
        return Ok(());
    }
    let tx = conn.transaction()?;
    for (i, sql) in MIGRATIONS.iter().enumerate().skip(from as usize) {
        // A V17 e a V18 acrescentam colunas: um banco que voltou de versão já as tem e o ALTER falharia.
        if (i == 16 && has_column(&tx, "games", "group_id")?) || (i == 17 && has_column(&tx, "play_sessions", "afk_secs")?) {
            continue;
        }
        tx.execute_batch(sql)?;
    }
    // Banco que já tinha jogos ganha a junção na hora de subir para a V17.
    if from > 0 && from < 17 {
        super::entries::auto_group_in(&tx)?;
    }
    tx.pragma_update(None, "user_version", SCHEMA_VERSION)?;
    tx.commit()
}
