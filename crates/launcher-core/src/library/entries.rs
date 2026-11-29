//! Entradas (Plano 19): o mesmo jogo em várias lojas vira uma entrada só. A linha principal representa a
//! entrada; as outras apontam para ela em `group_id`. Nada é apagado ou movido: juntar e separar só mexem no
//! `group_id` (e copiam coleções, etiquetas e favorito para a principal, sem tirar das outras).

use std::collections::{HashMap, HashSet};


use rusqlite::{Connection, OptionalExtension, params};

use super::db::{Db, DbError};
use super::games::{Game, StoreRef};
use super::ignored::{self, Ignored};
use crate::sources::LaunchSpec;
use std::path::Path;

use crate::metadata::normalize;

/// Só jogos de loja de PC se juntam sozinhos: ROM, recomp e jogo manual de mesmo nome podem ser outra coisa.
const STORE_SOURCES: [&str; 4] = ["steam", "epic", "gog", "xbox"];

pub struct Entries;

/// Jogos de loja tirados da biblioteca (`"fonte:id"`, em JSON); a importação os pula.
pub const REMOVED_KEY: &str = "library.removed";

fn removed_list(c: &Connection) -> rusqlite::Result<Vec<String>> {
    ignored::read_list(c, REMOVED_KEY)
}

fn save_removed(c: &Connection, removed: &[String]) -> rusqlite::Result<()> {
    let json = serde_json::to_string(removed).map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?;
    c.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![REMOVED_KEY, json],
    )?;
    Ok(())
}

/// O que a junção automática sabe de uma entrada.
#[derive(Default)]
struct Seen {
    main: i64,
    sources: HashSet<String>,
    pages: HashSet<String>,
    names: HashSet<String>,
}

impl Seen {
    fn add(&mut self, source: String, page: Option<String>, name: String) {
        self.sources.insert(source);
        self.pages.extend(page);
        self.names.insert(name);
    }

    /// Mesma página do PCGamingWiki (o ID externo comum) ou, sem página que discorde, o mesmo nome
    /// normalizado; e nunca duas linhas da mesma loja (dois "Doom" na Steam são jogos diferentes).
    fn fits(&self, source: &str, page: Option<&str>, name: &str) -> bool {
        if self.sources.contains(source) {
            return false;
        }
        match page {
            Some(p) if !self.pages.is_empty() => self.pages.contains(p),
            _ => self.names.contains(name),
        }
    }
}

/// As entradas que a junção automática conhece, indexadas por nome e por página.
#[derive(Default)]
struct Known {
    entries: Vec<Seen>,
    by_main: HashMap<i64, usize>,
    index: HashMap<String, Vec<usize>>,
}

/// Chaves do índice: o nome e, se houver, a página ("p:" separa a página de um nome igual a ela).
fn keys(name: &str, page: Option<&str>) -> Vec<String> {
    std::iter::once(name.to_owned()).chain(page.map(|p| format!("p:{p}"))).collect()
}

impl Known {
    fn note(&mut self, main: i64, source: String, page: Option<String>, name: String) {
        let entries = &mut self.entries;
        let i = *self.by_main.entry(main).or_insert_with(|| {
            entries.push(Seen { main, ..Seen::default() });
            entries.len() - 1
        });
        for key in keys(&name, page.as_deref()) {
            let list = self.index.entry(key).or_default();
            if !list.contains(&i) {
                list.push(i);
            }
        }
        self.entries[i].add(source, page, name);
    }

    /// As entradas em que a linha cabe; só olha as de mesmo nome ou mesma página.
    fn fits(&self, source: &str, page: Option<&str>, name: &str) -> Vec<usize> {
        let mut fit: Vec<usize> = keys(name, page)
            .iter()
            .filter_map(|k| self.index.get(k))
            .flatten()
            .copied()
            .filter(|&i| self.entries[i].fits(source, page, name))
            .collect();
        fit.sort_unstable();
        fit.dedup();
        fit
    }
}

/// Junta cada jogo de loja sozinho à única entrada em que ele cabe. Ambíguo (cabe em duas) fica sozinho,
/// e oculto também: como principal, esconderia a entrada toda. Devolve quantas linhas entraram numa entrada.
pub(super) fn auto_group_in(c: &Connection) -> rusqlite::Result<usize> {
    type Row = (i64, String, String, Option<i64>, bool, Option<String>);
    let rows: Vec<Row> = c
        .prepare(
            "SELECT g.id, g.source,
                    COALESCE((SELECT o.value FROM game_overrides o WHERE o.game_id = g.id AND o.key = 'name'), g.name),
                    g.group_id, g.group_lock OR g.hidden,
                    (SELECT p.page FROM pcgw p WHERE p.game_id = g.id AND p.state = 'ok' AND p.page <> '')
             FROM games g ORDER BY g.id",
        )?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)))?
        .collect::<rusqlite::Result<_>>()?;
    let mains: HashSet<i64> = rows.iter().filter_map(|r| r.3).collect();
    let mut known = Known::default();
    // Entradas que já existem (juntadas antes, à mão ou não) entram primeiro.
    for (id, source, name, group, _, page) in &rows {
        if group.is_some() || mains.contains(id) {
            known.note(group.unwrap_or(*id), source.clone(), page.clone(), normalize(name));
        }
    }
    let mut joined = 0;
    for (id, source, name, group, lock, page) in rows {
        if group.is_some() || mains.contains(&id) || lock || !STORE_SOURCES.contains(&source.as_str()) {
            continue;
        }
        let name = normalize(&name);
        if name.is_empty() {
            continue;
        }
        match known.fits(&source, page.as_deref(), &name)[..] {
            [i] => {
                let main = known.entries[i].main;
                join_rows(c, main, &[id])?;
                known.note(main, source, page, name);
                joined += 1;
            }
            [] => known.note(id, source, page, name),
            _ => {}
        }
    }
    Ok(joined)
}

/// Põe `ids` na entrada de `main` e copia para ela coleções, etiquetas e favorito deles.
fn join_rows(c: &Connection, main: i64, ids: &[i64]) -> rusqlite::Result<()> {
    for &id in ids {
        c.execute(
            "UPDATE games SET group_id = ?1, store_default = NULL WHERE id = ?2",
            params![main, id],
        )?;
        copy_organize(c, id, main)?;
    }
    Ok(())
}

/// Coleções, etiquetas e favorito de `from` também em `to` (sem tirar de `from`).
fn copy_organize(c: &Connection, from: i64, to: i64) -> rusqlite::Result<()> {
    c.execute(
        "INSERT OR IGNORE INTO collection_games (collection_id, game_id)
         SELECT collection_id, ?2 FROM collection_games WHERE game_id = ?1",
        params![from, to],
    )?;
    c.execute(
        "INSERT OR IGNORE INTO game_tags (game_id, tag_id) SELECT ?2, tag_id FROM game_tags WHERE game_id = ?1",
        params![from, to],
    )?;
    c.execute(
        "UPDATE games SET favorite = 1 WHERE id = ?2 AND (SELECT favorite FROM games WHERE id = ?1) = 1",
        params![from, to],
    )?;
    Ok(())
}

/// Toda tabela com `game_id`: as de HLTB e Backloggd nascem só quando usadas.
pub(super) fn game_tables(c: &Connection) -> rusqlite::Result<Vec<String>> {
    c.prepare(
        "SELECT m.name FROM sqlite_master m, pragma_table_info(m.name) p
         WHERE m.type = 'table' AND p.name = 'game_id'",
    )?
    .query_map([], |r| r.get(0))?
    .collect()
}

/// A linha principal da entrada de `id` (ela mesma se for a principal ou estiver sozinha). Id que não existe
/// é `QueryReturnedNoRows`; o núcleo confere o id antes.
fn main_of(c: &Connection, id: i64) -> rusqlite::Result<i64> {
    c.query_row("SELECT COALESCE(group_id, id) FROM games WHERE id = ?1", [id], |r| r.get(0))
}

impl Entries {
    /// Junção automática (depois de importar ou de atualizar as lojas).
    pub fn auto_group(db: &Db) -> Result<usize, DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            let n = auto_group_in(&tx)?;
            tx.commit()?;
            Ok(n)
        })
    }

    /// Junta à mão a entrada de `other` (a linha e as que já estavam com ela) à de `into`.
    pub fn join(db: &Db, into: i64, other: i64) -> Result<(), DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            let main = main_of(&tx, into)?;
            let from = main_of(&tx, other)?;
            if main == from {
                return Ok(());
            }
            let ids: Vec<i64> = tx
                .prepare("SELECT id FROM games WHERE id = ?1 OR group_id = ?1 ORDER BY id")?
                .query_map([from], |r| r.get(0))?
                .collect::<rusqlite::Result<_>>()?;
            join_rows(&tx, main, &ids)?;
            tx.commit()
        })
    }

    /// Tira a linha `id` da entrada; ela volta a ser um jogo sozinho e a junção automática não a pega mais.
    /// Se for a principal, a linha mais antiga que sobra vira a principal (e herda coleções e etiquetas).
    pub fn separate(db: &Db, id: i64) -> Result<(), DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            let main = main_of(&tx, id)?;
            if main == id {
                let next: Option<i64> = tx
                    .query_row("SELECT MIN(id) FROM games WHERE group_id = ?1", [id], |r| r.get(0))?;
                if let Some(next) = next {
                    tx.execute(
                        "UPDATE games SET group_id = ?2 WHERE group_id = ?1 AND id <> ?2",
                        params![id, next],
                    )?;
                    tx.execute(
                        "UPDATE games SET group_id = NULL,
                             store_default = (SELECT NULLIF(store_default, ?1) FROM games WHERE id = ?1)
                         WHERE id = ?2",
                        params![id, next],
                    )?;
                    copy_organize(&tx, id, next)?;
                }
            } else {
                tx.execute(
                    "UPDATE games SET store_default = NULL WHERE id = ?1 AND store_default = ?2",
                    params![main, id],
                )?;
            }
            tx.execute(
                "UPDATE games SET group_id = NULL, store_off = 0, store_default = NULL, group_lock = 1 WHERE id = ?1",
                [id],
            )?;
            tx.commit()
        })
    }

    /// Tira a entrada de `id` (todas as lojas dela) da biblioteca: apaga as linhas e tudo o que aponta para
    /// elas. As de loja entram em `REMOVED_KEY`, para a importação não trazer de volta; jogo manual não, porque
    /// só volta se a pessoa o adicionar de novo. Devolve os ids apagados.
    pub fn remove(db: &Db, id: i64) -> Result<Vec<i64>, DbError> {
        Entries::remove_with(db, id, false)
    }

    /// "Não é jogo · Ignorar": como `remove`, e cada linha (inclusive a manual) entra também na lista de
    /// ignorados, que barra o mesmo exe ou ROM vindo de outra fonte.
    pub fn ignore(db: &Db, id: i64) -> Result<Vec<i64>, DbError> {
        Entries::remove_with(db, id, true)
    }

    /// Os jogos ignorados, na ordem em que foram ignorados.
    pub fn ignored(db: &Db) -> Result<Vec<Ignored>, DbError> {
        db.with(ignored::load_or_empty)
    }

    /// "Voltar a mostrar": tira o jogo das listas de ignorados e de removidos; a próxima importação o traz.
    pub fn unignore(db: &Db, source: &str, source_id: &str) -> Result<(), DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            let mut list = ignored::load(&tx)?;
            list.retain(|i| !(i.source == source && i.source_id == source_id));
            ignored::save(&tx, &list)?;
            let key = format!("{source}:{source_id}");
            let mut removed = removed_list(&tx)?;
            removed.retain(|k| *k != key);
            save_removed(&tx, &removed)?;
            // Com a linha aqui a loja segue conhecendo o id (`Games::known_ids`) e o comprado não instalado não volta.
            tx.execute("DELETE FROM store_links WHERE source = ?1 AND source_id = ?2", params![source, source_id])?;
            tx.commit()
        })
    }

    fn remove_with(db: &Db, id: i64, ignore: bool) -> Result<Vec<i64>, DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            let main = main_of(&tx, id)?;
            type Row = (i64, String, String, String, String, String);
            let rows: Vec<Row> = tx
                .prepare(
                    "SELECT id, source, source_id, name, launch, install_dir FROM games
                     WHERE id = ?1 OR group_id = ?1 ORDER BY id",
                )?
                .query_map([main], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)))?
                .collect::<rusqlite::Result<_>>()?;
            let tables = game_tables(&tx)?;
            let mut removed = removed_list(&tx)?;
            // Só remover não regrava os ignorados: lista ilegível ali não impede a remoção.
            let mut ignored_list = if ignore { ignored::load(&tx)? } else { Vec::new() };
            for (row, source, sid, name, launch, dir) in &rows {
                for t in &tables {
                    tx.execute(&format!("DELETE FROM \"{t}\" WHERE game_id = ?1"), [row])?;
                }
                tx.execute("DELETE FROM games WHERE id = ?1", [row])?;
                let key = format!("{source}:{sid}");
                if source != "manual" && !removed.contains(&key) {
                    removed.push(key);
                }
                if ignore && !ignored_list.iter().any(|i| i.source == *source && i.source_id == *sid) {
                    let path = serde_json::from_str::<LaunchSpec>(launch)
                        .ok()
                        .and_then(|l| ignored::path_of(&l, Path::new(dir)));
                    ignored_list.push(Ignored { source: source.clone(), source_id: sid.clone(), path, name: name.clone() });
                }
            }
            save_removed(&tx, &removed)?;
            if ignore {
                ignored::save(&tx, &ignored_list)?;
            }
            tx.commit()?;
            Ok(rows.into_iter().map(|r| r.0).collect())
        })
    }

    /// Liga ou desliga a loja `id` na entrada; desligada, deixa de ser a padrão.
    pub fn set_off(db: &Db, id: i64, off: bool) -> Result<(), DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            tx.execute("UPDATE games SET store_off = ?2 WHERE id = ?1", params![id, off])?;
            if off {
                tx.execute("UPDATE games SET store_default = NULL WHERE store_default = ?1", [id])?;
            }
            tx.commit()
        })
    }

    /// A loja que o Jogar abre sem perguntar (`None` volta a perguntar). Devolve `false` (sem gravar) se
    /// `store` não for da entrada.
    pub fn set_default(db: &Db, entry: i64, store: Option<i64>) -> Result<bool, DbError> {
        db.with(|c| {
            let main = main_of(c, entry)?;
            if let Some(s) = store
                && main_of(c, s).optional()? != Some(main)
            {
                return Ok(false);
            }
            c.execute("UPDATE games SET store_default = ?2 WHERE id = ?1", params![main, store])?;
            Ok(true)
        })
    }

    /// Soma na principal o que a entrada mostra: tempo somado, última partida mais recente, instalada se
    /// alguma loja ligada estiver, e a lista das lojas.
    pub fn fold(main: &mut Game, members: &[Game]) {
        if members.is_empty() {
            return;
        }
        let all = || std::iter::once(&*main).chain(members);
        let stores: Vec<StoreRef> = all()
            .map(|g| StoreRef { id: g.id, source: g.source, installed: g.installed, off: g.store_off })
            .collect();
        let playtime = all().map(|g| g.playtime_secs).sum();
        let last = all().filter_map(|g| g.last_played).max();
        let installed = stores.iter().any(|s| s.installed && !s.off);
        main.playtime_secs = playtime;
        main.last_played = last;
        main.installed = installed;
        main.stores = stores;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clock::FakeClock;
    use crate::library::{Flag, Games, Organize};
    use crate::sources::{ImportedGame, LaunchSpec, SourceId};

    fn add(db: &Db, source: SourceId, sid: &str, name: &str) -> i64 {
        let g = ImportedGame {
            source,
            source_id: sid.into(),
            name: name.into(),
            install_dir: format!("C:/{sid}").into(),
            launch: LaunchSpec::Uri { uri: format!("x://{sid}") },
        };
        Games::reconcile(db, &FakeClock::new(1), source, &[g]).unwrap().added[0]
    }

    fn session(db: &Db, id: i64, start: i64, secs: i64) {
        db.with(|c| {
            c.execute(
                "INSERT INTO play_sessions (game_id, started_at, last_seen_at, ended_at) VALUES (?1, ?2, ?3, ?3)",
                params![id, start, start + secs],
            )
        })
        .unwrap();
    }

    fn page(db: &Db, id: i64, page: &str) {
        db.with(|c| c.execute("INSERT INTO pcgw (game_id, state, page) VALUES (?1, 'ok', ?2)", params![id, page]))
            .unwrap();
    }

    fn group(db: &Db, id: i64) -> Option<i64> {
        Games::get(db, id).unwrap().unwrap().group_id
    }

    #[test]
    fn remove_drops_the_whole_entry_and_import_skips_it() {
        let db = Db::open_in_memory().unwrap();
        let steam = add(&db, SourceId::Steam, "1", "Hades");
        let gog = add(&db, SourceId::Gog, "2", "Hades");
        let other = add(&db, SourceId::Steam, "3", "Celeste");
        let manual = add(&db, SourceId::Manual, "m", "Doom");
        Entries::join(&db, steam, gog).unwrap();
        session(&db, gog, 10, 60);
        page(&db, steam, "Hades");
        let col = Organize::create_collection(&db, "RPG").unwrap();
        Organize::add_to_collection(&db, col, steam).unwrap();

        let mut gone = Entries::remove(&db, gog).unwrap();
        gone.sort();
        assert_eq!(gone, vec![steam, gog]);
        assert!(Games::get(&db, steam).unwrap().is_none());
        assert!(Games::get(&db, other).unwrap().is_some());
        let left: i64 = db
            .with(|c| c.query_row("SELECT COUNT(*) FROM play_sessions", [], |r| r.get(0)))
            .unwrap();
        assert_eq!(left, 0);

        // A importação seguinte não traz de volta; a outra loja e o jogo novo, sim.
        let again = |sid: &str| ImportedGame {
            source: SourceId::Steam,
            source_id: sid.into(),
            name: sid.into(),
            install_dir: "C:/x".into(),
            launch: LaunchSpec::Uri { uri: "x://".into() },
        };
        let r = Games::reconcile(&db, &FakeClock::new(2), SourceId::Steam, &[again("1"), again("3"), again("9")]).unwrap();
        assert_eq!(r.added.len(), 1);
        assert_eq!(Games::by_source(&db, SourceId::Steam).unwrap().len(), 2);

        // Jogo manual não entra na lista: adicionado de novo, volta.
        Entries::remove(&db, manual).unwrap();
        let raw = crate::library::Settings::get(&db, REMOVED_KEY).unwrap().unwrap();
        assert_eq!(raw, r#"["steam:1","gog:2"]"#);
    }

    #[test]
    fn same_name_in_other_stores_joins_but_sequels_demos_and_roms_do_not() {
        let db = Db::open_in_memory().unwrap();
        let steam = add(&db, SourceId::Steam, "1", "Hades");
        let gog = add(&db, SourceId::Gog, "2", "HADES™");
        let epic = add(&db, SourceId::Epic, "3", "Hades");
        let sequel = add(&db, SourceId::Gog, "4", "Hades II");
        let demo = add(&db, SourceId::Epic, "5", "Hades Demo");
        let rom = add(&db, SourceId::Emulator, "6", "Hades");
        assert_eq!(Entries::auto_group(&db).unwrap(), 2);
        assert_eq!((group(&db, steam), group(&db, gog), group(&db, epic)), (None, Some(steam), Some(steam)));
        for alone in [sequel, demo, rom] {
            assert_eq!(group(&db, alone), None);
        }
        assert_eq!(Entries::auto_group(&db).unwrap(), 0, "repetir não junta de novo");
    }

    #[test]
    fn hidden_row_stays_alone_so_it_never_hides_the_other_store() {
        let db = Db::open_in_memory().unwrap();
        let steam = add(&db, SourceId::Steam, "1", "Hades");
        let gog = add(&db, SourceId::Gog, "2", "Hades");
        Games::set_flag(&db, steam, Flag::Hidden, true).unwrap();
        Entries::auto_group(&db).unwrap();
        assert_eq!((group(&db, steam), group(&db, gog)), (None, None));
    }

    #[test]
    fn two_rows_of_one_store_never_join_and_make_a_third_ambiguous() {
        let db = Db::open_in_memory().unwrap();
        let a = add(&db, SourceId::Steam, "1", "Doom");
        let b = add(&db, SourceId::Steam, "2", "DOOM");
        let gog = add(&db, SourceId::Gog, "3", "Doom");
        Entries::auto_group(&db).unwrap();
        for id in [a, b, gog] {
            assert_eq!(group(&db, id), None);
        }
    }

    #[test]
    fn pcgw_page_joins_other_names_and_splits_equal_names() {
        let db = Db::open_in_memory().unwrap();
        let steam = add(&db, SourceId::Steam, "1", "DOOM");
        let gog = add(&db, SourceId::Gog, "2", "DOOM (2016)");
        let classic = add(&db, SourceId::Epic, "3", "DOOM");
        page(&db, steam, "Doom (2016)");
        page(&db, gog, "Doom (2016)");
        page(&db, classic, "Doom (1993)");
        Entries::auto_group(&db).unwrap();
        assert_eq!(group(&db, gog), Some(steam), "mesma página do wiki, nomes diferentes");
        assert_eq!(group(&db, classic), None, "mesmo nome, página diferente");
    }

    #[test]
    fn join_and_separate_keep_everything_and_separated_rows_stay_alone() {
        let db = Db::open_in_memory().unwrap();
        let steam = add(&db, SourceId::Steam, "1", "Celeste");
        let gog = add(&db, SourceId::Gog, "2", "Celeste Deluxe");
        session(&db, steam, 100, 60);
        session(&db, gog, 200, 30);
        Games::set_override(&db, gog, "name", Some("Minha Celeste")).unwrap();
        let col = Organize::create_collection(&db, "Plataforma").unwrap();
        Organize::add_to_collection(&db, col, gog).unwrap();
        Organize::tag(&db, gog, "Difícil").unwrap();
        Games::set_flag(&db, gog, Flag::Favorite, true).unwrap();

        Entries::join(&db, steam, gog).unwrap();
        let main = Games::get(&db, steam).unwrap().unwrap();
        assert_eq!(main.collections, [col]);
        assert_eq!(main.tags, ["Difícil"]);
        assert!(main.favorite);
        assert_eq!(Organize::collections(&db).unwrap()[0].game_count, 1, "a entrada conta uma vez");
        let mut shown = main.clone();
        Entries::fold(&mut shown, &Games::members_of(&db, steam).unwrap());
        assert_eq!(shown.playtime_secs, 90);
        assert_eq!(shown.stores.iter().map(|s| s.id).collect::<Vec<_>>(), [steam, gog]);

        Entries::separate(&db, gog).unwrap();
        let back = Games::get(&db, gog).unwrap().unwrap();
        assert_eq!((back.group_id, back.name.as_str(), back.playtime_secs), (None, "Minha Celeste", 30));
        assert_eq!(back.collections, [col], "a linha separada continua na coleção");
        add(&db, SourceId::Epic, "3", "Minha Celeste");
        Entries::auto_group(&db).unwrap();
        assert_eq!(group(&db, gog), None, "separada à mão não volta sozinha");
    }

    #[test]
    fn separating_the_main_promotes_the_next_store() {
        let db = Db::open_in_memory().unwrap();
        let steam = add(&db, SourceId::Steam, "1", "Hades");
        let gog = add(&db, SourceId::Gog, "2", "Hades");
        let epic = add(&db, SourceId::Epic, "3", "Hades");
        Entries::auto_group(&db).unwrap();
        assert!(Entries::set_default(&db, steam, Some(epic)).unwrap());
        Entries::separate(&db, steam).unwrap();
        assert_eq!((group(&db, steam), group(&db, gog), group(&db, epic)), (None, None, Some(gog)));
        assert_eq!(Games::get(&db, gog).unwrap().unwrap().store_default, Some(epic));
        assert_eq!(Games::get(&db, steam).unwrap().unwrap().store_default, None);
    }

    #[test]
    fn default_store_must_belong_and_turning_it_off_clears_it() {
        let db = Db::open_in_memory().unwrap();
        let steam = add(&db, SourceId::Steam, "1", "Hades");
        let gog = add(&db, SourceId::Gog, "2", "Hades");
        let other = add(&db, SourceId::Gog, "3", "Celeste");
        Entries::auto_group(&db).unwrap();
        assert!(!Entries::set_default(&db, steam, Some(other)).unwrap());
        assert!(Entries::set_default(&db, gog, Some(gog)).unwrap(), "pela loja também acha a entrada");
        assert_eq!(Games::get(&db, steam).unwrap().unwrap().store_default, Some(gog));
        Entries::set_off(&db, gog, true).unwrap();
        assert_eq!(Games::get(&db, steam).unwrap().unwrap().store_default, None);

        // Instalada só pela loja desligada: a entrada conta como não instalada.
        db.with(|c| c.execute("UPDATE games SET installed = 0 WHERE id = ?1", [steam])).unwrap();
        let mut main = Games::get(&db, steam).unwrap().unwrap();
        Entries::fold(&mut main, &Games::members_of(&db, steam).unwrap());
        assert!(!main.installed);
        assert!(main.stores[1].off);
    }
}
