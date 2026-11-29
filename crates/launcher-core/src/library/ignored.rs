//! "Não é jogo · Ignorar": o que a pessoa disse que não é jogo. Fica em `settings` (`IGNORED_KEY`, JSON) e
//! vale em toda importação: a mesma loja e id não voltam, e o mesmo exe ou ROM não entra por outra fonte.

use std::path::Path;

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::sources::LaunchSpec;

pub const IGNORED_KEY: &str = "library.ignored";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Ignored {
    pub source: String,
    pub source_id: String,
    /// O exe, a ROM ou a pasta do jogo, no formato de `path_key`. Sem caminho conhecido: `None`.
    #[serde(default)]
    pub path: Option<String>,
    pub name: String,
}

impl Ignored {
    /// Se este item barra o jogo `source:source_id` com o caminho `path` (de `path_of`).
    pub(crate) fn blocks(&self, source: &str, source_id: &str, path: Option<&str>) -> bool {
        (self.source == source && self.source_id == source_id) || (self.path.is_some() && self.path.as_deref() == path)
    }
}

/// O caminho que identifica o jogo em qualquer fonte: o exe, a ROM ou (loja) a pasta instalada.
pub(crate) fn path_of(launch: &LaunchSpec, install_dir: &Path) -> Option<String> {
    let p = match launch {
        LaunchSpec::Exe { path, .. } => path.as_path(),
        LaunchSpec::Emulator { rom, .. } => rom.as_path(),
        LaunchSpec::Uri { .. } => install_dir,
    };
    (!p.as_os_str().is_empty()).then(|| crate::path_key(p))
}

/// Lista em JSON guardada em `settings[key]`; sem valor, vazia. Ilegível (formato de outra versão,
/// valor estragado) é erro: quem vai regravar a lista não pode gravar por cima do que não leu.
pub(crate) fn read_list<T: serde::de::DeserializeOwned>(c: &Connection, key: &str) -> rusqlite::Result<Vec<T>> {
    let Some(v) = c
        .query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| r.get::<_, String>(0))
        .optional()?
    else {
        return Ok(Vec::new());
    };
    serde_json::from_str(&v).map_err(|e| {
        tracing::warn!(key, error = %e, "lista ilegível em settings; não será regravada");
        rusqlite::Error::FromSqlConversionFailure(0, rusqlite::types::Type::Text, Box::new(e))
    })
}

pub(crate) fn load(c: &Connection) -> rusqlite::Result<Vec<Ignored>> {
    read_list(c, IGNORED_KEY)
}

/// Como `load`, mas lista ilegível vale vazia: para só mostrar. A importação não usa: traria o jogo de volta.
pub(crate) fn load_or_empty(c: &Connection) -> rusqlite::Result<Vec<Ignored>> {
    match load(c) {
        Err(rusqlite::Error::FromSqlConversionFailure(..)) => Ok(Vec::new()),
        other => other,
    }
}

pub(crate) fn save(c: &Connection, list: &[Ignored]) -> rusqlite::Result<()> {
    let json = serde_json::to_string(list).map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?;
    c.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![IGNORED_KEY, json],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use crate::clock::FakeClock;
    use crate::library::{Db, Entries, Games, MetadataState, Settings};
    use crate::sources::{ImportedGame, LaunchSpec, SourceId};
    use crate::stores::OwnedGame;

    fn uri(source: SourceId, sid: &str, dir: &str) -> ImportedGame {
        ImportedGame {
            source,
            source_id: sid.into(),
            name: format!("jogo {sid}"),
            install_dir: dir.into(),
            launch: LaunchSpec::Uri { uri: "x://".into() },
        }
    }

    /// Lista ilegível (outra versão, valor estragado): remover e ignorar falham sem gravar por cima,
    /// e a tela segue lendo como vazia.
    #[test]
    fn unreadable_lists_are_not_overwritten() {
        let db = Db::open_in_memory().unwrap();
        let clock = FakeClock::new(1);
        Games::reconcile(&db, &clock, SourceId::Steam, &[uri(SourceId::Steam, "1", "C:/a")]).unwrap();
        let id = Games::list(&db).unwrap()[0].id;
        let raw = |key: &str| {
            db.with(|c| c.query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| r.get::<_, String>(0)))
                .unwrap()
        };
        for key in [super::IGNORED_KEY, crate::library::entries::REMOVED_KEY] {
            db.with(|c| c.execute("INSERT INTO settings (key, value) VALUES (?1, '{v2')", [key])).unwrap();
        }
        assert!(Entries::ignore(&db, id).is_err());
        assert!(Entries::remove(&db, id).is_err());
        assert_eq!(raw(super::IGNORED_KEY), "{v2");
        assert_eq!(raw(crate::library::entries::REMOVED_KEY), "{v2");
        assert_eq!(Games::list(&db).unwrap().len(), 1, "nada foi apagado");
        assert!(Entries::ignored(&db).unwrap().is_empty());
        Games::reconcile(&db, &clock, SourceId::Steam, &[uri(SourceId::Steam, "1", "C:/a")]).unwrap();
    }

    /// Com uma das listas ilegível, a importação não traz de volta o que a pessoa tirou: nenhum jogo novo
    /// entra, os que já estão são atualizados, o adicionado à mão entra e a lista fica como estava.
    #[test]
    fn unreadable_list_keeps_new_games_out_of_the_import() {
        use crate::library::entries::REMOVED_KEY;
        for bad in [REMOVED_KEY, super::IGNORED_KEY] {
            let db = Db::open_in_memory().unwrap();
            let clock = FakeClock::new(1);
            let first = [uri(SourceId::Steam, "1", "C:/a"), uri(SourceId::Steam, "2", "C:/b")];
            Games::reconcile(&db, &clock, SourceId::Steam, &first).unwrap();
            let out = id_of(&db, SourceId::Steam, "1").unwrap();
            if bad == REMOVED_KEY {
                Entries::remove(&db, out).unwrap();
            } else {
                Entries::ignore(&db, out).unwrap();
                // Sem a de removidos: só a de ignorados, ilegível, segura o jogo.
                db.with(|c| c.execute("DELETE FROM settings WHERE key = ?1", [REMOVED_KEY])).unwrap();
            }
            db.with(|c| c.execute("UPDATE settings SET value = '{v2' WHERE key = ?1", [bad])).unwrap();

            let mut again = [first[0].clone(), first[1].clone(), uri(SourceId::Steam, "3", "C:/c")];
            again[1].name = "novo nome".into();
            let r = Games::reconcile(&db, &clock, SourceId::Steam, &again).unwrap();
            assert_eq!((r.added.len(), r.updated, r.missing), (0, 1, 0), "{bad}");
            let owned = [OwnedGame { source_id: "1".into(), name: "Um".into() }];
            assert!(Games::add_owned(&db, &clock, SourceId::Steam, &owned).unwrap().is_empty(), "{bad}");
            assert_eq!(id_of(&db, SourceId::Steam, "1"), None, "{bad}");
            assert_eq!(id_of(&db, SourceId::Steam, "3"), None, "{bad}");
            let raw: String = db
                .with(|c| c.query_row("SELECT value FROM settings WHERE key = ?1", [bad], |r| r.get(0)))
                .unwrap();
            assert_eq!(raw, "{v2");

            Games::reconcile(&db, &clock, SourceId::Manual, &[exe(SourceId::Manual, "m1", "C:/J.exe")]).unwrap();
            assert!(id_of(&db, SourceId::Manual, "m1").is_some(), "{bad}");
        }
    }

    fn exe(source: SourceId, sid: &str, path: &str) -> ImportedGame {
        ImportedGame {
            launch: LaunchSpec::Exe { path: path.into(), args: vec![], workdir: None },
            ..uri(source, sid, "C:/jogos")
        }
    }

    fn id_of(db: &Db, source: SourceId, sid: &str) -> Option<i64> {
        Games::by_source(db, source).unwrap().into_iter().find(|g| g.source_id == sid).map(|g| g.id)
    }

    #[test]
    fn ignored_steam_game_stays_out_until_shown_again() {
        let db = Db::open_in_memory().unwrap();
        let clock = FakeClock::new(1);
        let found = [uri(SourceId::Steam, "1", "C:/Steam/common/Ferramenta")];
        Games::reconcile(&db, &clock, SourceId::Steam, &found).unwrap();
        Entries::ignore(&db, id_of(&db, SourceId::Steam, "1").unwrap()).unwrap();

        Games::reconcile(&db, &clock, SourceId::Steam, &found).unwrap();
        let owned = [OwnedGame { source_id: "1".into(), name: "Ferramenta".into() }];
        assert!(Games::add_owned(&db, &clock, SourceId::Steam, &owned).unwrap().is_empty());
        assert_eq!(id_of(&db, SourceId::Steam, "1"), None);
        let list = Entries::ignored(&db).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].name, "jogo 1");
        assert_eq!(list[0].path.as_deref(), Some(crate::path_key("C:/Steam/common/Ferramenta".as_ref()).as_str()));

        Entries::unignore(&db, "steam", "1").unwrap();
        assert!(Entries::ignored(&db).unwrap().is_empty());
        Games::reconcile(&db, &clock, SourceId::Steam, &found).unwrap();
        assert!(id_of(&db, SourceId::Steam, "1").is_some(), "voltar a mostrar: a importação traz de novo");
    }

    #[test]
    fn ignored_exe_does_not_come_in_from_another_source() {
        let db = Db::open_in_memory().unwrap();
        let clock = FakeClock::new(1);
        Games::reconcile(&db, &clock, SourceId::Gog, &[exe(SourceId::Gog, "7", "C:/Jogos/Setup.exe")]).unwrap();
        Entries::ignore(&db, id_of(&db, SourceId::Gog, "7").unwrap()).unwrap();

        // O mesmo exe (com outra grafia) pela pasta de recomps não entra; outro exe entra.
        let same = if cfg!(windows) { r"c:\jogos\setup.exe" } else { "C:/Jogos/Setup.exe" };
        let other = [exe(SourceId::Recomp, "r1", same), exe(SourceId::Recomp, "r2", "C:/Jogos/Jogo.exe")];
        Games::reconcile(&db, &clock, SourceId::Recomp, &other).unwrap();
        assert_eq!(id_of(&db, SourceId::Recomp, "r1"), None);
        assert!(id_of(&db, SourceId::Recomp, "r2").is_some());

        // Adicionado à mão, entra: a pessoa escolheu aquele exe.
        Games::reconcile(&db, &clock, SourceId::Manual, &[exe(SourceId::Manual, "m1", "C:/Jogos/Setup.exe")]).unwrap();
        assert!(id_of(&db, SourceId::Manual, "m1").is_some());
    }

    #[test]
    fn new_games_skip_the_queue_when_automatic_metadata_is_off() {
        let db = Db::open_in_memory().unwrap();
        let clock = FakeClock::new(1);
        Settings::set(&db, crate::library::AUTO_METADATA_KEY, "false").unwrap();
        Games::reconcile(&db, &clock, SourceId::Steam, &[uri(SourceId::Steam, "1", "C:/a")]).unwrap();
        let owned = [OwnedGame { source_id: "2".into(), name: "Dois".into() }];
        Games::add_owned(&db, &clock, SourceId::Steam, &owned).unwrap();
        let states: Vec<MetadataState> = Games::list(&db).unwrap().into_iter().map(|g| g.metadata_state).collect();
        assert_eq!(states, [MetadataState::None, MetadataState::None]);

        Settings::set(&db, crate::library::AUTO_METADATA_KEY, "true").unwrap();
        Games::reconcile(&db, &clock, SourceId::Steam, &[uri(SourceId::Steam, "3", "C:/b")]).unwrap();
        let g = Games::get(&db, id_of(&db, SourceId::Steam, "3").unwrap()).unwrap().unwrap();
        assert_eq!(g.metadata_state, MetadataState::Pending);
    }
}
