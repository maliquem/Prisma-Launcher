use std::collections::{HashMap, HashSet};
use std::path::PathBuf;

use rusqlite::types::Type;
use rusqlite::{Connection, OptionalExtension, ToSql, params};
use serde::Serialize;

use super::db::{Db, DbError};
use super::ignored::Ignored;
use crate::clock::Clock;
use crate::metadata::MetadataStore;
use crate::sources::{ImportedGame, LaunchSpec, SourceId};
use crate::stores::{OwnedGame, install_uri};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum MetadataState {
    Pending,
    Done,
    NeedsConfirm,
    None,
}

impl MetadataState {
    fn as_str(self) -> &'static str {
        match self {
            MetadataState::Pending => "pending",
            MetadataState::Done => "done",
            MetadataState::NeedsConfirm => "needs_confirm",
            MetadataState::None => "none",
        }
    }

    fn parse(s: &str) -> Option<MetadataState> {
        match s {
            "pending" => Some(MetadataState::Pending),
            "done" => Some(MetadataState::Done),
            "needs_confirm" => Some(MetadataState::NeedsConfirm),
            "none" => Some(MetadataState::None),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Flag {
    Hidden,
    Favorite,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Game {
    pub id: i64,
    pub source: SourceId,
    pub source_id: String,
    pub name: String,
    /// Nome para ordenar: o editado (`sort_name`) ou o próprio nome.
    pub sort_name: String,
    pub install_dir: PathBuf,
    pub launch: LaunchSpec,
    pub installed: bool,
    pub hidden: bool,
    pub favorite: bool,
    pub added_at: i64,
    pub last_played: Option<i64>,
    pub metadata_state: MetadataState,
    pub playtime_secs: i64,
    /// Ordenadas por nome.
    pub tags: Vec<String>,
    pub collections: Vec<i64>,
    /// Linha principal da entrada; `None` na principal e no jogo sozinho.
    #[serde(skip)]
    pub group_id: Option<i64>,
    #[serde(skip)]
    pub store_off: bool,
    /// Na principal: a loja que o Jogar abre sem perguntar.
    pub store_default: Option<i64>,
    /// As lojas da entrada (a principal primeiro); vazia no jogo sozinho. Só a lista e o detalhe preenchem.
    pub stores: Vec<StoreRef>,
}

/// Uma loja de uma entrada: a linha do jogo naquela loja.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoreRef {
    pub id: i64,
    pub source: SourceId,
    pub installed: bool,
    /// Desligada em Editar: fora da escolha do Jogar.
    pub off: bool,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ReconcileReport {
    pub added: Vec<i64>,
    /// Linhas já existentes cujos dados importados (ou o estado instalado) mudaram.
    pub updated: usize,
    /// Jogos da fonte que sumiram e foram marcados como não instalados.
    pub missing: usize,
}

pub struct Games;

/// Dados extras por jogo de loja (`store_links`): o namespace da Epic.
pub struct StoreLinks;

impl StoreLinks {
    pub fn set_many(db: &Db, source: SourceId, links: &[(String, String)]) -> Result<(), DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            for (id, extra) in links {
                tx.execute(
                    "INSERT INTO store_links (source, source_id, extra) VALUES (?1, ?2, ?3)
                     ON CONFLICT(source, source_id) DO UPDATE SET extra = excluded.extra",
                    params![source.as_str(), id, extra],
                )?;
            }
            tx.commit()
        })
    }

    pub fn get(db: &Db, source: SourceId, source_id: &str) -> Result<Option<String>, DbError> {
        db.with(|c| {
            c.query_row(
                "SELECT extra FROM store_links WHERE source = ?1 AND source_id = ?2",
                params![source.as_str(), source_id],
                |r| Ok(r.get::<_, String>(0)?.trim_start_matches('!').to_string()),
            )
            .optional()
        })
    }

    /// Marca o id com `!`: sai de `Games::known_ids` e a próxima atualização das lojas pergunta por ele e
    /// regrava a linha. `get` segue valendo (conquistas da Epic, mesmo com a loja em "só instalados").
    pub(crate) fn ask_again(c: &Connection, source: &str, source_id: &str) -> rusqlite::Result<()> {
        c.execute(
            "UPDATE store_links SET extra = '!' || extra WHERE source = ?1 AND source_id = ?2",
            params![source, source_id],
        )?;
        Ok(())
    }
}

/// Tempo jogado de cada sessão `s`: sem o ausente, salvo com `sessions.afk_mode = apart` (lido aqui para o
/// modo valer para todo o passado sem mudar assinaturas).
macro_rules! played {
    () => {
        "(s.last_seen_at - s.started_at - CASE WHEN EXISTS (SELECT 1 FROM settings
            WHERE key = 'sessions.afk_mode' AND value = 'apart') THEN 0 ELSE s.afk_secs END)"
    };
}

const SELECT: &str = concat!("SELECT g.id, g.source, g.source_id, g.name, g.install_dir, g.launch,
    g.installed, g.hidden, g.favorite, g.added_at, g.last_played, g.metadata_state,
    MAX(g.steam_playtime_secs,
        COALESCE((SELECT SUM(", played!(), ") FROM play_sessions s WHERE s.game_id = g.id), 0)),
    (SELECT json_extract(o.value, '$.secs') + COALESCE((SELECT SUM(", played!(), ")
        FROM play_sessions s WHERE s.game_id = g.id AND s.started_at > json_extract(o.value, '$.since')), 0)
     FROM game_overrides o WHERE o.game_id = g.id AND o.key = 'stats.playtime'),
    (SELECT CASE WHEN EXISTS (SELECT 1 FROM play_sessions s WHERE s.game_id = g.id
                              AND s.started_at > json_extract(o.value, '$.since'))
            THEN NULL ELSE json_extract(o.value, '$.at') END
     FROM game_overrides o WHERE o.game_id = g.id AND o.key = 'stats.last_played'),
    g.group_id, g.store_off, g.store_default
    FROM games g");

fn bad(col: usize, msg: String) -> rusqlite::Error {
    rusqlite::Error::FromSqlConversionFailure(col, Type::Text, msg.into())
}

/// O jogo com os valores importados, mais o tempo e a última partida editados (colunas 13 e
/// 14, já com as sessões novas somadas; `None` sem edição ou com sessão mais nova).
fn base_row(r: &rusqlite::Row) -> rusqlite::Result<(Game, Option<i64>, Option<i64>)> {
    let source: String = r.get(1)?;
    let launch: String = r.get(5)?;
    let state: String = r.get(11)?;
    let install_dir: String = r.get(4)?;
    let name: String = r.get(3)?;
    let game = Game {
        id: r.get(0)?,
        source: SourceId::parse(&source)
            .ok_or_else(|| bad(1, format!("unknown source {source}")))?,
        source_id: r.get(2)?,
        sort_name: name.clone(),
        name,
        install_dir: PathBuf::from(install_dir),
        launch: serde_json::from_str(&launch).map_err(|e| bad(5, e.to_string()))?,
        installed: r.get(6)?,
        hidden: r.get(7)?,
        favorite: r.get(8)?,
        added_at: r.get(9)?,
        last_played: r.get(10)?,
        metadata_state: MetadataState::parse(&state)
            .ok_or_else(|| bad(11, format!("unknown metadata state {state}")))?,
        playtime_secs: r.get(12)?,
        tags: Vec::new(),
        collections: Vec::new(),
        group_id: r.get(15)?,
        store_off: r.get(16)?,
        store_default: r.get(17)?,
        stores: Vec::new(),
    };
    Ok((game, r.get(13)?, r.get(14)?))
}

/// Carrega jogos filtrados por `filter` (usa `?1..` de `args`), com tags e coleções.
/// Com `apply_overrides`, `name` e `launch` vêm com a edição do usuário; o nome vem do título
/// da fonte (`titles`), e a edição à mão ainda vale mais que ele.
fn query_games(
    c: &Connection,
    filter: &str,
    args: &[&dyn ToSql],
    apply_overrides: bool,
    titles: &HashMap<i64, String>,
) -> rusqlite::Result<Vec<Game>> {
    let sql = format!("{SELECT} {filter} ORDER BY g.id");
    let rows: Vec<(Game, Option<i64>, Option<i64>)> = c
        .prepare(&sql)?
        .query_map(args, base_row)?
        .collect::<rusqlite::Result<_>>()?;
    let mut edited_stats = HashMap::new();
    let mut games: Vec<Game> = Vec::with_capacity(rows.len());
    for (g, playtime, last) in rows {
        edited_stats.insert(g.id, (playtime, last));
        games.push(g);
    }
    let ids = format!("SELECT g.id FROM games g {filter}");

    let mut tags: HashMap<i64, Vec<String>> = HashMap::new();
    let tag_sql = format!(
        "SELECT gt.game_id, t.name FROM game_tags gt JOIN tags t ON t.id = gt.tag_id
         WHERE gt.game_id IN ({ids}) ORDER BY t.name"
    );
    for row in c
        .prepare(&tag_sql)?
        .query_map(args, |r| Ok((r.get(0)?, r.get(1)?)))?
    {
        let (id, name): (i64, String) = row?;
        tags.entry(id).or_default().push(name);
    }

    let mut cols: HashMap<i64, Vec<i64>> = HashMap::new();
    let col_sql = format!(
        "SELECT game_id, collection_id FROM collection_games
         WHERE game_id IN ({ids}) ORDER BY collection_id"
    );
    for row in c
        .prepare(&col_sql)?
        .query_map(args, |r| Ok((r.get(0)?, r.get(1)?)))?
    {
        let (id, col): (i64, i64) = row?;
        cols.entry(id).or_default().push(col);
    }

    let mut overrides: HashMap<i64, Vec<(String, String)>> = HashMap::new();
    if apply_overrides {
        let ov_sql =
            format!("SELECT game_id, key, value FROM game_overrides WHERE game_id IN ({ids})");
        for row in c
            .prepare(&ov_sql)?
            .query_map(args, |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        {
            let (id, k, v): (i64, String, String) = row?;
            overrides.entry(id).or_default().push((k, v));
        }
    }

    for g in &mut games {
        g.tags = tags.remove(&g.id).unwrap_or_default();
        g.collections = cols.remove(&g.id).unwrap_or_default();
        if apply_overrides && let Some((playtime, last)) = edited_stats.remove(&g.id) {
            if let Some(p) = playtime {
                g.playtime_secs = p;
            }
            if last.is_some() {
                g.last_played = last;
            }
        }
        if apply_overrides && let Some(title) = titles.get(&g.id) {
            g.name = title.clone();
        }
        let mut sort_name = None;
        for (k, v) in overrides.remove(&g.id).unwrap_or_default() {
            match k.as_str() {
                "name" => g.name = v,
                "sort_name" => sort_name = Some(v),
                "install_dir" => g.install_dir = PathBuf::from(v),
                "installed" => g.installed = v == "1",
                "added_at" => g.added_at = v.parse().unwrap_or(g.added_at),
                // Edição ilegível não derruba a biblioteca: vale o valor importado.
                "launch" => match serde_json::from_str(&v) {
                    Ok(spec) => g.launch = spec,
                    Err(e) => {
                        tracing::warn!(game = g.id, error = %e, "ignoring invalid launch override")
                    }
                },
                _ => {}
            }
        }
        g.sort_name = sort_name.unwrap_or_else(|| g.name.clone());
    }
    Ok(games)
}

/// O que a pessoa tem de um jogo e passa de uma linha de disco para a do disco 1 (as sessões somam o tempo).
/// Chave repetida: vale a do disco 1. As demais tabelas (arte, metadados, ações) ficam as do disco 1.
const DISC_TABLES: [&str; 12] = [
    "play_sessions", "achievements", "achievement_unlocks", "game_overrides", "game_terms", "game_tags",
    "collection_games", "game_links", "game_companions", "game_scripts", "hltb_games", "backloggd_games",
];

/// Jogo de vários discos que a biblioteca tinha como uma linha por disco: junta as linhas dos discos 2+ na do
/// disco 1 (a do primeiro disco que existir, se o 1 não tiver linha, que passa a ter o `source_id` do disco 1).
/// Linha de disco que está numa entrada com outras lojas fica como está.
fn merge_discs(c: &Connection, found: &[ImportedGame]) -> rusqlite::Result<()> {
    for g in found {
        let LaunchSpec::Emulator { discs, .. } = &g.launch else { continue };
        if discs.len() < 2 {
            continue;
        }
        let tables = super::entries::game_tables(c)?;
        let mut rows = Vec::new();
        for d in discs {
            let id: Option<i64> = c
                .query_row(
                    "SELECT id FROM games WHERE source = 'emulator' AND source_id = ?1
                       AND group_id IS NULL AND NOT EXISTS (SELECT 1 FROM games m WHERE m.group_id = games.id)",
                    [crate::emulators::roms::rom_id(d)],
                    |r| r.get(0),
                )
                .optional()?;
            rows.extend(id);
        }
        let Some((&main, rest)) = rows.split_first() else { continue };
        c.execute(
            "UPDATE games SET source_id = ?2 WHERE id = ?1
               AND NOT EXISTS (SELECT 1 FROM games WHERE source = 'emulator' AND source_id = ?2)",
            params![main, g.source_id],
        )?;
        for &old in rest {
            for t in DISC_TABLES.iter().filter(|t| tables.iter().any(|x| x == *t)) {
                c.execute(&format!("UPDATE OR IGNORE \"{t}\" SET game_id = ?1 WHERE game_id = ?2"), [main, old])?;
            }
            c.execute(
                "UPDATE games SET
                   favorite = MAX(favorite, (SELECT favorite FROM games WHERE id = ?2)),
                   added_at = MIN(added_at, (SELECT added_at FROM games WHERE id = ?2)),
                   last_played = NULLIF(MAX(COALESCE(last_played, 0),
                                            COALESCE((SELECT last_played FROM games WHERE id = ?2), 0)), 0)
                 WHERE id = ?1",
                [main, old],
            )?;
            for t in &tables {
                c.execute(&format!("DELETE FROM \"{t}\" WHERE game_id = ?1"), [old])?;
            }
            c.execute("DELETE FROM games WHERE id = ?1", [old])?;
        }
    }
    Ok(())
}

/// O que a pessoa tirou da biblioteca: os `source_id` removidos desta fonte (`Entries::remove`) e os ignorados.
/// `None`: uma das listas está ilegível, e a importação não acrescenta jogo para não trazer de volta o que saiu.
fn taken_out(c: &Connection, source: SourceId) -> rusqlite::Result<Option<(HashSet<String>, Vec<Ignored>)>> {
    let lists = super::entries::removed_list(c).and_then(|removed| Ok((removed, super::ignored::load(c)?)));
    match lists {
        Ok((removed, ignored)) => {
            let prefix = format!("{}:", source.as_str());
            let removed = removed.iter().filter_map(|k| k.strip_prefix(&prefix).map(str::to_string)).collect();
            Ok(Some((removed, ignored)))
        }
        Err(rusqlite::Error::FromSqlConversionFailure(..)) => {
            tracing::warn!(source = source.as_str(), "importação sem jogos novos: lista de removidos ou ignorados ilegível");
            Ok(None)
        }
        Err(e) => Err(e),
    }
}

/// "Baixar metadados ao adicionar jogos" (Configurações › Metadados). Desligado (`"false"`), o jogo novo entra
/// com `metadata_state = none`: a fila não o toca e ele aparece na Análise manual.
pub const AUTO_METADATA_KEY: &str = "metadata.auto";

/// O estado de metadados de um jogo que acabou de entrar.
fn new_state(c: &Connection) -> rusqlite::Result<&'static str> {
    let off = c
        .query_row("SELECT value FROM settings WHERE key = ?1", [AUTO_METADATA_KEY], |r| r.get::<_, String>(0))
        .optional()?
        .is_some_and(|v| v == "false");
    Ok(if off { MetadataState::None } else { MetadataState::Pending }.as_str())
}

impl Games {
    /// Importa o resultado de uma fonte numa única transação. Nunca apaga linhas nem toca
    /// `game_overrides`. Jogos existentes recebem os dados importados e voltam a
    /// `installed = true`; `added_at`, `hidden`, `favorite` e `metadata_state` ficam como estão.
    /// Jogos da fonte que não vieram em `found` são marcados como não instalados.
    pub fn reconcile(
        db: &Db,
        clock: &dyn Clock,
        source: SourceId,
        found: &[ImportedGame],
    ) -> Result<ReconcileReport, DbError> {
        let now = clock.now();
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            let mut report = ReconcileReport::default();
            let mut seen: HashSet<&str> = HashSet::with_capacity(found.len());
            // Jogo adicionado à mão passa: a pessoa escolheu aquele exe.
            let out = if source == SourceId::Manual { Some(Default::default()) } else { taken_out(&tx, source)? };
            let state = new_state(&tx)?;
            if source == SourceId::Emulator {
                merge_discs(&tx, found)?;
            }
            for g in found
                .iter()
                .filter(|g| g.source == source && !out.as_ref().is_some_and(|(removed, _)| removed.contains(&g.source_id)))
            {
                seen.insert(&g.source_id);
                let launch = serde_json::to_string(&g.launch)
                    .map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?;
                let install_dir = g.install_dir.to_string_lossy();
                let changed = tx.execute(
                    "UPDATE games SET name = ?3, install_dir = ?4, launch = ?5, installed = 1
                     WHERE source = ?1 AND source_id = ?2
                       AND (name IS NOT ?3 OR install_dir IS NOT ?4 OR launch IS NOT ?5
                            OR installed = 0)",
                    params![source.as_str(), g.source_id, g.name, install_dir, launch],
                )?;
                let exists = changed > 0
                    || tx.query_row(
                        "SELECT EXISTS(SELECT 1 FROM games WHERE source = ?1 AND source_id = ?2)",
                        params![source.as_str(), g.source_id],
                        |r| r.get::<_, bool>(0),
                    )?;
                let path = super::ignored::path_of(&g.launch, &g.install_dir);
                let blocked = || {
                    out.as_ref().is_none_or(|(_, ignored)| {
                        ignored.iter().any(|i| i.blocks(source.as_str(), &g.source_id, path.as_deref()))
                    })
                };
                if changed > 0 {
                    report.updated += 1;
                } else if !exists && !blocked() {
                    tx.execute(
                        "INSERT INTO games (source, source_id, name, install_dir, launch, added_at, metadata_state)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                        params![
                            source.as_str(),
                            g.source_id,
                            g.name,
                            install_dir,
                            launch,
                            now,
                            state
                        ],
                    )?;
                    report.added.push(tx.last_insert_rowid());
                }
            }
            let present: Vec<(i64, String)> = tx
                .prepare("SELECT id, source_id FROM games WHERE source = ?1 AND installed = 1")?
                .query_map([source.as_str()], |r| Ok((r.get(0)?, r.get(1)?)))?
                .collect::<rusqlite::Result<_>>()?;
            for (id, sid) in present {
                if !seen.contains(sid.as_str()) {
                    tx.execute("UPDATE games SET installed = 0 WHERE id = ?1", [id])?;
                    report.missing += 1;
                }
            }
            tx.commit()?;
            Ok(report)
        })
    }

    /// Os `source_id` que a biblioteca já tem daquela fonte (instalados ou não) e os que as lojas já
    /// classificaram (`store_links`), para não pedir os dois de novo.
    pub fn known_ids(db: &Db, source: SourceId) -> Result<HashSet<String>, DbError> {
        db.with(|c| {
            c.prepare(
                "SELECT source_id FROM games WHERE source = ?1
                 UNION SELECT source_id FROM store_links WHERE source = ?1 AND extra NOT LIKE '!%'",
            )?
                .query_map([source.as_str()], |r| r.get(0))?
                .collect()
        })
    }

    /// `false` com a lista de removidos ou ignorados ilegível: a importação não acrescenta jogo da fonte.
    pub(crate) fn can_add(db: &Db, source: SourceId) -> Result<bool, DbError> {
        db.with(|c| Ok(taken_out(c, source)?.is_some()))
    }

    /// Jogos comprados e não instalados: entram com `installed = 0` e `launch` = a URI de instalar. Só
    /// insere o que ainda não existe; linha existente (instalada ou não) nunca é tocada. Devolve os ids novos.
    pub fn add_owned(
        db: &Db,
        clock: &dyn Clock,
        source: SourceId,
        owned: &[OwnedGame],
    ) -> Result<Vec<i64>, DbError> {
        let now = clock.now();
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            let mut added = Vec::new();
            let Some((removed, ignored)) = taken_out(&tx, source)? else { return Ok(added) };
            let state = new_state(&tx)?;
            let keep = |g: &&OwnedGame| {
                !removed.contains(&g.source_id) && !ignored.iter().any(|i| i.blocks(source.as_str(), &g.source_id, None))
            };
            for g in owned.iter().filter(keep) {
                let Some(uri) = install_uri(source, &g.source_id) else { continue };
                let launch = serde_json::to_string(&LaunchSpec::Uri { uri })
                    .map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?;
                let n = tx.execute(
                    "INSERT OR IGNORE INTO games (source, source_id, name, install_dir, launch, installed, added_at, metadata_state)
                     VALUES (?1, ?2, ?3, '', ?4, 0, ?5, ?6)",
                    params![source.as_str(), g.source_id, g.name, launch, now, state],
                )?;
                if n > 0 {
                    added.push(tx.last_insert_rowid());
                }
            }
            tx.commit()?;
            Ok(added)
        })
    }

    /// Todos os jogos, com as edições (`name`, `launch`) aplicadas. O nome é o editado à mão; sem ele,
    /// o título da fonte de metadados; sem ele, o importado.
    pub fn list(db: &Db) -> Result<Vec<Game>, DbError> {
        let titles = MetadataStore::names(db, None)?;
        db.with(|c| query_games(c, "", &[], true, &titles))
    }

    /// As outras linhas da entrada cuja principal é `main`, com as edições, em ordem de id.
    pub fn members_of(db: &Db, main: i64) -> Result<Vec<Game>, DbError> {
        let titles = MetadataStore::names(db, None)?;
        db.with(|c| query_games(c, "WHERE g.group_id = ?1", &[&main], true, &titles))
    }

    pub fn get(db: &Db, id: i64) -> Result<Option<Game>, DbError> {
        let titles = MetadataStore::names(db, Some(id))?;
        db.with(|c| Ok(query_games(c, "WHERE g.id = ?1", &[&id], true, &titles)?.pop()))
    }

    /// Jogos de uma fonte com os valores BASE (importados), SEM aplicar edições. Quem
    /// reemite jogos para `reconcile` (ex.: jogos manuais) precisa disso para não gravar
    /// a edição do usuário nas colunas importadas. Para exibir, use `list`/`get`.
    pub fn by_source(db: &Db, source: SourceId) -> Result<Vec<Game>, DbError> {
        let s = source.as_str();
        db.with(|c| query_games(c, "WHERE g.source = ?1", &[&s], false, &HashMap::new()))
    }

    /// Um jogo com os valores importados e medidos, sem nenhuma edição.
    pub fn get_base(db: &Db, id: i64) -> Result<Option<Game>, DbError> {
        db.with(|c| Ok(query_games(c, "WHERE g.id = ?1", &[&id], false, &HashMap::new())?.pop()))
    }

    pub fn modified_at(db: &Db, id: i64) -> Result<Option<i64>, DbError> {
        db.with(|c| {
            c.query_row("SELECT modified_at FROM games WHERE id = ?1", [id], |r| r.get(0))
                .optional()
                .map(Option::flatten)
        })
    }

    /// Nome importado (coluna `name`), sem aplicar a edição do usuário.
    pub fn imported_name(db: &Db, id: i64) -> Result<Option<String>, DbError> {
        db.with(|c| {
            c.query_row("SELECT name FROM games WHERE id = ?1", [id], |r| r.get(0))
                .optional()
        })
    }

    /// `value = None` remove a edição.
    pub fn set_override(db: &Db, id: i64, key: &str, value: Option<&str>) -> Result<(), DbError> {
        db.with(|c| Games::set_override_in(c, id, key, value))
    }

    /// Como `set_override`, numa conexão (ou transação) já aberta.
    pub fn set_override_in(
        c: &Connection,
        id: i64,
        key: &str,
        value: Option<&str>,
    ) -> rusqlite::Result<()> {
        match value {
            Some(v) => c.execute(
                "INSERT INTO game_overrides (game_id, key, value) VALUES (?1, ?2, ?3)
                 ON CONFLICT(game_id, key) DO UPDATE SET value = excluded.value",
                params![id, key, v],
            )?,
            None => c.execute(
                "DELETE FROM game_overrides WHERE game_id = ?1 AND key = ?2",
                params![id, key],
            )?,
        };
        Ok(())
    }

    pub fn overrides(db: &Db, id: i64) -> Result<HashMap<String, String>, DbError> {
        db.with(|c| {
            c.prepare("SELECT key, value FROM game_overrides WHERE game_id = ?1")?
                .query_map([id], |r| Ok((r.get(0)?, r.get(1)?)))?
                .collect()
        })
    }

    /// Grava o que a Steam sabe de cada app (`appid -> (última vez, segundos jogados)`) nos
    /// jogos da Steam: o tempo substitui o anterior; a última vez só avança. Jogo com a edição
    /// `steam.sync` (desligado) fica de fora.
    pub fn set_steam_stats(
        db: &Db,
        stats: &HashMap<String, (Option<i64>, i64)>,
    ) -> Result<(), DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            for (appid, (last, secs)) in stats {
                tx.execute(
                    "UPDATE games SET steam_playtime_secs = ?2,
                         last_played = CASE WHEN ?3 > COALESCE(last_played, 0) THEN ?3 ELSE last_played END
                     WHERE source = 'steam' AND source_id = ?1
                       AND NOT EXISTS (SELECT 1 FROM game_overrides o
                                       WHERE o.game_id = games.id AND o.key = 'steam.sync')",
                    params![appid, secs, last],
                )?;
            }
            tx.commit()
        })
    }

    /// Esquece o que veio da Steam: tempo zerado e última vez de volta à última sessão do launcher.
    pub fn clear_steam_stats(db: &Db, id: i64) -> Result<(), DbError> {
        db.with(|c| {
            c.execute(
                "UPDATE games SET steam_playtime_secs = 0,
                     last_played = (SELECT MAX(s.last_seen_at) FROM play_sessions s WHERE s.game_id = ?1)
                 WHERE id = ?1",
                [id],
            )?;
            Ok(())
        })
    }

    pub fn set_flag(db: &Db, id: i64, flag: Flag, on: bool) -> Result<(), DbError> {
        let sql = match flag {
            Flag::Hidden => "UPDATE games SET hidden = ?2 WHERE id = ?1",
            Flag::Favorite => "UPDATE games SET favorite = ?2 WHERE id = ?1",
        };
        db.with(|c| c.execute(sql, params![id, on]).map(|_| ()))
    }

    /// Volta para `pending` os jogos que ficaram sem metadados (`none`), para que uma
    /// chave nova seja usada na próxima atualização. Devolve quantos voltaram.
    pub fn requeue_without_metadata(db: &Db) -> Result<usize, DbError> {
        db.with(|c| {
            c.execute(
                "UPDATE games SET metadata_state = 'pending' WHERE metadata_state = 'none'",
                [],
            )
        })
    }

    /// Volta todos os jogos para `pending`, para a fila buscar tudo de novo. Devolve quantos.
    pub fn reset_metadata_state(db: &Db) -> Result<usize, DbError> {
        db.with(|c| c.execute("UPDATE games SET metadata_state = 'pending'", []))
    }

    /// Dos jogos `ids`, põe em `pending` os que estão sem metadados: `none`, `pending` (que já
    /// esperam e contam) e `done` sem nenhum texto e sem capa. Devolve quantos são.
    pub fn requeue_missing(db: &Db, ids: &HashSet<i64>) -> Result<usize, DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            let mut n = 0;
            {
                let mut set = tx.prepare(
                    "UPDATE games SET metadata_state = 'pending' WHERE id = ?1 AND (
                       metadata_state IN ('none', 'pending')
                       OR (metadata_state = 'done'
                           AND NOT EXISTS (SELECT 1 FROM metadata WHERE game_id = ?1)
                           AND NOT EXISTS (SELECT 1 FROM media WHERE game_id = ?1 AND kind = 'cover')))",
                )?;
                for id in ids {
                    n += set.execute([id])?;
                }
            }
            tx.commit()?;
            Ok(n)
        })
    }

    /// Como `set_metadata_state`, mas só se o jogo ainda estiver `pending` e `still_valid()`,
    /// conferido dentro da trava do banco (compare-and-set). Devolve se gravou.
    pub fn set_metadata_state_if_pending(
        db: &Db,
        id: i64,
        state: MetadataState,
        still_valid: impl FnOnce() -> bool,
    ) -> Result<bool, DbError> {
        db.with(|c| {
            if !still_valid() {
                return Ok(false);
            }
            c.execute(
                "UPDATE games SET metadata_state = ?2 WHERE id = ?1 AND metadata_state = 'pending'",
                params![id, state.as_str()],
            )
            .map(|n| n > 0)
        })
    }

    /// Volta os jogos de `ids` que existem para `Pending` numa transação só; devolve quantos.
    pub fn requeue_metadata(db: &Db, ids: &[i64]) -> Result<usize, DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            let mut n = 0;
            {
                let mut stmt = tx.prepare("UPDATE games SET metadata_state = ?2 WHERE id = ?1")?;
                for &id in ids {
                    n += stmt.execute(params![id, MetadataState::Pending.as_str()])?;
                }
            }
            tx.commit()?;
            Ok(n)
        })
    }

    pub fn set_metadata_state(db: &Db, id: i64, state: MetadataState) -> Result<(), DbError> {
        db.with(|c| {
            c.execute(
                "UPDATE games SET metadata_state = ?2 WHERE id = ?1",
                params![id, state.as_str()],
            )
            .map(|_| ())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clock::FakeClock;
    use crate::library::Organize;

    fn imported(source: SourceId, sid: &str, name: &str) -> ImportedGame {
        ImportedGame {
            source,
            source_id: sid.into(),
            name: name.into(),
            install_dir: PathBuf::from(format!("C:\\Games\\{name}")),
            launch: LaunchSpec::Uri {
                uri: format!("steam://rungameid/{sid}"),
            },
        }
    }

    fn setup() -> (Db, FakeClock) {
        (Db::open_in_memory().unwrap(), FakeClock::new(1_000))
    }

    fn insert_one(db: &Db, clock: &FakeClock, name: &str) -> i64 {
        let r = Games::reconcile(
            db,
            clock,
            SourceId::Steam,
            &[imported(SourceId::Steam, "1", name)],
        )
        .unwrap();
        r.added[0]
    }

    #[test]
    fn reset_and_requeue_missing_only_touch_what_lacks_data() {
        let (db, clock) = setup();
        let games: Vec<_> = (1..=4)
            .map(|i| imported(SourceId::Steam, &i.to_string(), &format!("J{i}")))
            .collect();
        let ids = Games::reconcile(&db, &clock, SourceId::Steam, &games).unwrap().added;
        for id in &ids[1..] {
            Games::set_metadata_state(&db, *id, MetadataState::Done).unwrap();
        }
        Games::set_metadata_state(&db, ids[0], MetadataState::None).unwrap();
        let state = |i: usize| Games::get(&db, ids[i]).unwrap().unwrap().metadata_state;
        // J1 sem dados, J2..J4 "feitos" mas sem texto nem capa: todos faltam; fora do conjunto não mexe.
        let some: HashSet<i64> = ids[..3].iter().copied().collect();
        assert_eq!(Games::requeue_missing(&db, &some).unwrap(), 3);
        assert_eq!((state(0), state(2), state(3)), (MetadataState::Pending, MetadataState::Pending, MetadataState::Done));
        assert_eq!(Games::reset_metadata_state(&db).unwrap(), 4);
    }

    #[test]
    fn steam_stats_set_playtime_and_only_advance_last_played() {
        let (db, clock) = setup();
        let id = insert_one(&db, &clock, "Halo");
        db.with(|c| {
            c.execute(
                "INSERT INTO play_sessions (game_id, started_at, last_seen_at, ended_at) VALUES (?1, 100, 160, 160)",
                [id],
            )?;
            c.execute("UPDATE games SET last_played = 5000 WHERE id = ?1", [id])
        })
        .unwrap();
        let stats = |last: Option<i64>, secs: i64| HashMap::from([("1".to_string(), (last, secs))]);

        Games::set_steam_stats(&db, &stats(Some(4000), 3600)).unwrap();
        let g = Games::get(&db, id).unwrap().unwrap();
        assert_eq!(g.playtime_secs, 3600, "o maior entre Steam e sessões");
        assert_eq!(g.last_played, Some(5000), "data mais velha da Steam não volta");

        Games::set_steam_stats(&db, &stats(Some(9000), 30)).unwrap();
        let g = Games::get(&db, id).unwrap().unwrap();
        assert_eq!(g.playtime_secs, 60);
        assert_eq!(g.last_played, Some(9000));
    }

    #[test]
    fn steam_sync_off_skips_the_game_and_clear_restores_launcher_values() {
        let (db, clock) = setup();
        let id = insert_one(&db, &clock, "Halo");
        db.with(|c| {
            c.execute(
                "INSERT INTO play_sessions (game_id, started_at, last_seen_at, ended_at) VALUES (?1, 100, 160, 160)",
                [id],
            )
        })
        .unwrap();
        let stats = HashMap::from([("1".to_string(), (Some(9000), 3600))]);
        Games::set_steam_stats(&db, &stats).unwrap();
        Games::set_override(&db, id, "steam.sync", Some("off")).unwrap();
        Games::clear_steam_stats(&db, id).unwrap();
        let g = Games::get(&db, id).unwrap().unwrap();
        assert_eq!((g.playtime_secs, g.last_played), (60, Some(160)));

        Games::set_steam_stats(&db, &stats).unwrap();
        let g = Games::get(&db, id).unwrap().unwrap();
        assert_eq!((g.playtime_secs, g.last_played), (60, Some(160)), "desligado não sincroniza");
    }

    #[test]
    fn steam_stats_keep_never_played_as_none() {
        let (db, clock) = setup();
        let id = insert_one(&db, &clock, "Halo");
        Games::set_steam_stats(&db, &HashMap::from([("1".to_string(), (None, 600))])).unwrap();
        let g = Games::get(&db, id).unwrap().unwrap();
        assert_eq!(g.last_played, None);
        assert_eq!(g.playtime_secs, 600);
    }

    #[test]
    fn new_game_is_inserted() {
        let (db, clock) = setup();
        let r = Games::reconcile(
            &db,
            &clock,
            SourceId::Steam,
            &[imported(SourceId::Steam, "1", "Halo")],
        )
        .unwrap();
        assert_eq!(r.added.len(), 1);
        let list = Games::list(&db).unwrap();
        assert_eq!(list.len(), 1);
        assert!(list[0].installed);
        assert_eq!(list[0].added_at, clock.now());
        assert_eq!(list[0].metadata_state, MetadataState::Pending);
    }

    #[test]
    fn reimport_does_not_duplicate() {
        let (db, clock) = setup();
        Games::reconcile(
            &db,
            &clock,
            SourceId::Steam,
            &[imported(SourceId::Steam, "1", "Halo")],
        )
        .unwrap();
        let again = [imported(SourceId::Steam, "1", "Halo MCC")];
        let r = Games::reconcile(&db, &clock, SourceId::Steam, &again).unwrap();
        assert_eq!(Games::list(&db).unwrap().len(), 1);
        assert_eq!(r.updated, 1);
        assert!(r.added.is_empty());
    }

    #[test]
    fn identical_reimport_reports_no_update() {
        let (db, clock) = setup();
        let g = [imported(SourceId::Steam, "1", "Halo")];
        Games::reconcile(&db, &clock, SourceId::Steam, &g).unwrap();
        let r = Games::reconcile(&db, &clock, SourceId::Steam, &g).unwrap();
        assert_eq!(r, ReconcileReport::default());
        let all = Games::list(&db).unwrap();
        assert_eq!(all.len(), 1);
        assert!(all[0].installed);
    }

    #[test]
    fn import_updates_fields_but_keeps_overrides() {
        let (db, clock) = setup();
        let id = insert_one(&db, &clock, "Halo");
        Games::set_override(&db, id, "name", Some("Meu Halo")).unwrap();
        Games::reconcile(
            &db,
            &clock,
            SourceId::Steam,
            &[imported(SourceId::Steam, "1", "Halo MCC")],
        )
        .unwrap();
        assert_eq!(Games::get(&db, id).unwrap().unwrap().name, "Meu Halo");
        assert_eq!(
            Games::by_source(&db, SourceId::Steam).unwrap()[0].name,
            "Halo MCC"
        );
        assert_eq!(Games::overrides(&db, id).unwrap()["name"], "Meu Halo");
        Games::set_override(&db, id, "name", None).unwrap();
        assert_eq!(Games::get(&db, id).unwrap().unwrap().name, "Halo MCC");
        assert!(Games::overrides(&db, id).unwrap().is_empty());
    }

    #[test]
    fn missing_game_is_marked_not_installed_not_deleted() {
        let (db, clock) = setup();
        let a = imported(SourceId::Steam, "1", "A");
        let b = imported(SourceId::Steam, "2", "B");
        Games::reconcile(&db, &clock, SourceId::Steam, &[a.clone(), b]).unwrap();
        let r = Games::reconcile(&db, &clock, SourceId::Steam, std::slice::from_ref(&a)).unwrap();
        assert_eq!(r.missing, 1);
        let list = Games::list(&db).unwrap();
        assert_eq!(list.len(), 2);
        assert!(list.iter().find(|g| g.name == "A").unwrap().installed);
        assert!(!list.iter().find(|g| g.name == "B").unwrap().installed);
        // Repetir a importação não conta o mesmo jogo como novo desaparecimento.
        let r = Games::reconcile(&db, &clock, SourceId::Steam, &[a]).unwrap();
        assert_eq!(r.missing, 0);
    }

    #[test]
    fn reinstalled_game_keeps_id_and_data() {
        let (db, clock) = setup();
        let g = [imported(SourceId::Steam, "1", "Halo")];
        let id = insert_one(&db, &clock, "Halo");
        Games::reconcile(&db, &clock, SourceId::Steam, &[]).unwrap();
        assert!(!Games::get(&db, id).unwrap().unwrap().installed);
        Games::set_flag(&db, id, Flag::Favorite, true).unwrap();
        Games::set_metadata_state(&db, id, MetadataState::Done).unwrap();
        db.with(|c| {
            c.execute(
                "INSERT INTO play_sessions (game_id, started_at, last_seen_at, ended_at) VALUES (?1, 100, 160, 160)",
                [id],
            )
        })
        .unwrap();
        let before = Games::get(&db, id).unwrap().unwrap();
        assert_eq!(before.playtime_secs, 60);

        clock.advance(500);
        let r = Games::reconcile(&db, &clock, SourceId::Steam, &g).unwrap();
        assert!(r.added.is_empty());
        let after = Games::get(&db, id).unwrap().unwrap();
        assert_eq!(after.id, id);
        assert!(after.installed);
        assert!(after.favorite);
        assert_eq!(after.playtime_secs, 60);
        assert_eq!(after.added_at, before.added_at);
        assert_eq!(after.metadata_state, MetadataState::Done);
    }

    #[test]
    fn other_sources_untouched() {
        let (db, clock) = setup();
        Games::reconcile(
            &db,
            &clock,
            SourceId::Epic,
            &[imported(SourceId::Epic, "e1", "Fortnite")],
        )
        .unwrap();
        let r = Games::reconcile(&db, &clock, SourceId::Steam, &[]).unwrap();
        assert_eq!(r.missing, 0);
        let list = Games::list(&db).unwrap();
        assert_eq!(list.len(), 1);
        assert!(list[0].installed);
    }

    #[test]
    fn launch_override_applies() {
        let (db, clock) = setup();
        let id = insert_one(&db, &clock, "Halo");
        let exe = LaunchSpec::Exe {
            path: PathBuf::from("C:\\Halo\\halo.exe"),
            args: vec!["-windowed".into()],
            workdir: None,
        };
        let json = serde_json::to_string(&exe).unwrap();
        Games::set_override(&db, id, "launch", Some(&json)).unwrap();
        assert_eq!(Games::get(&db, id).unwrap().unwrap().launch, exe);
        assert!(matches!(
            Games::by_source(&db, SourceId::Steam).unwrap()[0].launch,
            LaunchSpec::Uri { .. }
        ));
    }

    #[test]
    fn tags_and_collections() {
        let (db, clock) = setup();
        let id = insert_one(&db, &clock, "Halo");
        Organize::tag(&db, id, "RPG").unwrap();
        Organize::tag(&db, id, "RPG").unwrap();
        Organize::tag(&db, id, "Co-op").unwrap();
        assert_eq!(Games::get(&db, id).unwrap().unwrap().tags, ["Co-op", "RPG"]);
        Organize::untag(&db, id, "RPG").unwrap();
        Organize::untag(&db, id, "Co-op").unwrap();
        assert!(Organize::tags(&db).unwrap().is_empty());

        let col = Organize::create_collection(&db, "Favoritos de 2026").unwrap();
        Organize::add_to_collection(&db, col, id).unwrap();
        assert_eq!(Games::get(&db, id).unwrap().unwrap().collections, [col]);
        assert_eq!(Organize::collections(&db).unwrap()[0].game_count, 1);
        Organize::rename_collection(&db, col, "Outro").unwrap();
        assert_eq!(Organize::collections(&db).unwrap()[0].name, "Outro");
        Organize::delete_collection(&db, col).unwrap();
        let g = Games::get(&db, id).unwrap().unwrap();
        assert!(g.collections.is_empty());
        assert_eq!(Games::list(&db).unwrap().len(), 1);
    }

    fn disc_game(discs: &[&str]) -> ImportedGame {
        use crate::emulators::roms::rom_id;
        let discs: Vec<PathBuf> = discs.iter().map(PathBuf::from).collect();
        ImportedGame {
            source: SourceId::Emulator,
            source_id: rom_id(&discs[0]),
            name: "FF7".into(),
            install_dir: "D:/psx".into(),
            launch: LaunchSpec::Emulator { rom: discs[0].clone(), profile: None, platform: "PS1".into(), discs },
        }
    }

    /// Como a biblioteca antiga tinha: um jogo por disco, sem lista de discos.
    fn one_disc(path: &str) -> ImportedGame {
        let mut g = disc_game(&[path]);
        if let LaunchSpec::Emulator { discs, .. } = &mut g.launch {
            discs.clear();
        }
        g
    }

    fn count(db: &Db, sql: &str) -> i64 {
        db.with(|c| c.query_row(sql, [], |r| r.get(0))).unwrap()
    }

    #[test]
    fn one_row_per_disc_merges_into_disc_one_keeping_what_the_user_has() {
        let (db, clock) = setup();
        let (d1, d2, d3) = ("D:/psx/FF7 (Disc 1).chd", "D:/psx/FF7 (Disc 2).chd", "D:/psx/FF7 (Disc 3).chd");
        let old = [one_disc(d1), one_disc(d2), one_disc(d3)];
        Games::reconcile(&db, &clock, SourceId::Emulator, &old).unwrap();
        let ids: Vec<i64> = Games::list(&db).unwrap().iter().map(|g| g.id).collect();
        let [a, b, c3] = ids[..] else { panic!("{ids:?}") };
        db.with(|c| {
            for (g, start, secs) in [(a, 100, 60), (b, 200, 30), (c3, 300, 10)] {
                c.execute(
                    "INSERT INTO play_sessions (game_id, started_at, last_seen_at, ended_at) VALUES (?1, ?2, ?3, ?3)",
                    params![g, start, start + secs],
                )?;
            }
            c.execute("INSERT INTO game_overrides (game_id, key, value) VALUES (?1, 'name', 'Meu FF7')", [a])?;
            c.execute("INSERT INTO game_overrides (game_id, key, value) VALUES (?1, 'name', 'Outro')", [b])?;
            c.execute("INSERT INTO game_overrides (game_id, key, value) VALUES (?1, 'notes', 'disco 2')", [b])?;
            c.execute(
                "INSERT INTO achievement_unlocks (game_id, source, api_name, unlocked_at) VALUES (?1, 'ra', 'x', 5)",
                [b],
            )?;
            c.execute("UPDATE games SET favorite = 1 WHERE id = ?1", [c3])
        })
        .unwrap();

        // A varredura agora traz um jogo só, com os três discos.
        let r = Games::reconcile(&db, &clock, SourceId::Emulator, &[disc_game(&[d1, d2, d3])]).unwrap();
        assert!(r.added.is_empty());
        let games = Games::list(&db).unwrap();
        assert_eq!(games.len(), 1);
        let g = &games[0];
        assert_eq!((g.id, g.installed, g.favorite), (a, true, true));
        assert_eq!(g.playtime_secs, 100, "as sessões dos três discos somam");
        assert_eq!(g.name, "Meu FF7", "a edição do disco 1 vale");
        assert_eq!(count(&db, &format!("SELECT COUNT(*) FROM play_sessions WHERE game_id = {a}")), 3);
        assert_eq!(count(&db, "SELECT COUNT(*) FROM game_overrides WHERE key = 'notes'"), 1, "edição que só o disco 2 tinha");
        assert_eq!(count(&db, &format!("SELECT COUNT(*) FROM achievement_unlocks WHERE game_id = {a}")), 1);
        assert_eq!(count(&db, &format!("SELECT COUNT(*) FROM game_overrides WHERE game_id <> {a}")), 0);

        // Repetir a varredura não muda nada.
        let r = Games::reconcile(&db, &clock, SourceId::Emulator, &[disc_game(&[d1, d2, d3])]).unwrap();
        assert_eq!((r.added.len(), r.updated, r.missing), (0, 0, 0));
    }

    #[test]
    fn only_a_later_disc_in_the_library_takes_the_id_of_disc_one() {
        let (db, clock) = setup();
        let (d1, d2) = ("D:/psx/FF7 (Disc 1).chd", "D:/psx/FF7 (Disc 2).chd");
        let id = Games::reconcile(&db, &clock, SourceId::Emulator, &[one_disc(d2)]).unwrap().added[0];
        Games::reconcile(&db, &clock, SourceId::Emulator, &[disc_game(&[d1, d2])]).unwrap();
        let games = Games::list(&db).unwrap();
        assert_eq!(games.len(), 1);
        assert_eq!(games[0].id, id);
        assert_eq!(games[0].source_id, crate::emulators::roms::rom_id(std::path::Path::new(d1)));
    }

    #[test]
    fn game_serializes_camel_case() {
        let (db, clock) = setup();
        let id = insert_one(&db, &clock, "Halo");
        let v = serde_json::to_value(Games::get(&db, id).unwrap().unwrap()).unwrap();
        assert_eq!(v["sourceId"], "1");
        assert_eq!(v["metadataState"], "pending");
        assert_eq!(v["playtimeSecs"], 0);
    }
}
