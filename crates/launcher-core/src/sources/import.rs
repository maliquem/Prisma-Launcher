//! Orquestra a importação de todas as fontes, isolando as falhas de cada uma.

use std::sync::Arc;

use crate::clock::Clock;
use crate::events::{CoreEvent, EventSink};
use crate::library::{Db, DbError, Entries, Games, ReconcileReport};
use crate::sources::{Source, SourceError, SourceId};

#[derive(Debug, thiserror::Error)]
pub enum ImportError {
    #[error(transparent)]
    Source(#[from] SourceError),
    #[error(transparent)]
    Db(#[from] DbError),
}

impl ImportError {
    pub fn code(&self) -> &'static str {
        match self {
            ImportError::Source(SourceError::NotInstalled) => "not_installed",
            ImportError::Source(SourceError::Io(_)) => "io",
            ImportError::Source(SourceError::Parse { .. }) => "parse",
            ImportError::Db(_) => "db",
        }
    }
}

/// Importa as fontes em sequência. A falha de uma não interrompe as outras e
/// nunca concilia o banco: os jogos já conhecidos daquela fonte ficam como estão.
pub fn import_all(
    db: &Db,
    clock: &dyn Clock,
    sources: &[Arc<dyn Source>],
    sink: &EventSink,
) -> Vec<(SourceId, Result<ReconcileReport, ImportError>)> {
    let mut changed = false;
    let mut results = Vec::with_capacity(sources.len());
    for source in sources {
        let id = source.id();
        sink(CoreEvent::ImportStarted { source: id });
        let outcome = source.scan().map_err(ImportError::from).and_then(|found| {
            let count = found.len();
            Games::reconcile(db, clock, id, &found)
                .map(|report| (count, report))
                .map_err(ImportError::from)
        });
        match outcome {
            Ok((count, report)) => {
                changed |= !report.added.is_empty() || report.updated > 0 || report.missing > 0;
                sink(CoreEvent::ImportFinished { source: id, count });
                results.push((id, Ok(report)));
            }
            Err(e) => {
                tracing::warn!(source = id.as_str(), error = %e, "falha ao importar fonte");
                sink(CoreEvent::ImportFailed {
                    source: id,
                    code: e.code().to_string(),
                });
                results.push((id, Err(e)));
            }
        }
    }
    if changed {
        // Jogo novo pode ser o mesmo de outra loja: entra na entrada dele. Falhar aqui não desfaz a importação.
        if let Err(e) = Entries::auto_group(db) {
            tracing::warn!(error = %e, "falha ao juntar jogos de lojas diferentes");
        }
        sink(CoreEvent::LibraryChanged);
    }
    results
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;
    use std::sync::Mutex;

    use super::*;
    use crate::clock::FakeClock;
    use crate::events::CoreEvent;
    use crate::sources::{ImportedGame, LaunchSpec};

    struct FakeSource {
        id: SourceId,
        result: Mutex<Option<Result<Vec<ImportedGame>, SourceError>>>,
    }

    impl FakeSource {
        fn boxed(id: SourceId, r: Result<Vec<ImportedGame>, SourceError>) -> Arc<dyn Source> {
            Arc::new(FakeSource {
                id,
                result: Mutex::new(Some(r)),
            })
        }
    }

    impl Source for FakeSource {
        fn id(&self) -> SourceId {
            self.id
        }
        fn scan(&self) -> Result<Vec<ImportedGame>, SourceError> {
            self.result
                .lock()
                .unwrap()
                .take()
                .expect("scan chamado uma vez")
        }
    }

    fn game(source: SourceId, sid: &str) -> ImportedGame {
        ImportedGame {
            source,
            source_id: sid.into(),
            name: sid.into(),
            install_dir: PathBuf::from("C:/Games").join(sid),
            launch: LaunchSpec::Uri {
                uri: format!("x://{sid}"),
            },
        }
    }

    fn sink() -> (EventSink, Arc<Mutex<Vec<CoreEvent>>>) {
        let events = Arc::new(Mutex::new(Vec::new()));
        let e = events.clone();
        (Arc::new(move |ev| e.lock().unwrap().push(ev)), events)
    }

    fn io_err() -> SourceError {
        SourceError::Io(std::io::Error::other("boom"))
    }

    #[test]
    fn one_failing_source_does_not_stop_others() {
        let db = Db::open_in_memory().unwrap();
        let clock = FakeClock::new(1_000);
        let (sink, events) = sink();
        let sources = vec![
            FakeSource::boxed(SourceId::Steam, Err(io_err())),
            FakeSource::boxed(SourceId::Epic, Ok(vec![game(SourceId::Epic, "a")])),
        ];
        let out = import_all(&db, &clock, &sources, &sink);
        assert_eq!(out.len(), 2);
        assert_eq!(out[0].0, SourceId::Steam);
        assert!(out[0].1.is_err());
        assert_eq!(out[1].1.as_ref().unwrap().added.len(), 1);
        assert_eq!(Games::list(&db).unwrap().len(), 1);
        assert_eq!(
            *events.lock().unwrap(),
            vec![
                CoreEvent::ImportStarted {
                    source: SourceId::Steam
                },
                CoreEvent::ImportFailed {
                    source: SourceId::Steam,
                    code: "io".into()
                },
                CoreEvent::ImportStarted {
                    source: SourceId::Epic
                },
                CoreEvent::ImportFinished {
                    source: SourceId::Epic,
                    count: 1
                },
                CoreEvent::LibraryChanged,
            ]
        );
    }

    #[test]
    fn not_installed_source_keeps_existing_games() {
        let db = Db::open_in_memory().unwrap();
        let clock = FakeClock::new(1_000);
        let (sink, events) = sink();
        let first = vec![FakeSource::boxed(
            SourceId::Epic,
            Ok(vec![game(SourceId::Epic, "a")]),
        )];
        import_all(&db, &clock, &first, &sink);
        events.lock().unwrap().clear();

        let second = vec![FakeSource::boxed(
            SourceId::Epic,
            Err(SourceError::NotInstalled),
        )];
        let out = import_all(&db, &clock, &second, &sink);
        assert_eq!(out[0].1.as_ref().unwrap_err().code(), "not_installed");
        let games = Games::list(&db).unwrap();
        assert_eq!(games.len(), 1);
        assert!(games[0].installed);
        assert_eq!(
            *events.lock().unwrap(),
            vec![
                CoreEvent::ImportStarted {
                    source: SourceId::Epic
                },
                CoreEvent::ImportFailed {
                    source: SourceId::Epic,
                    code: "not_installed".into()
                },
            ]
        );
    }

    #[test]
    fn no_change_no_library_event() {
        let db = Db::open_in_memory().unwrap();
        let clock = FakeClock::new(1_000);
        let (sink, events) = sink();
        let sources = vec![
            FakeSource::boxed(SourceId::Steam, Ok(vec![])),
            FakeSource::boxed(SourceId::Gog, Err(io_err())),
        ];
        import_all(&db, &clock, &sources, &sink);
        assert!(!events.lock().unwrap().contains(&CoreEvent::LibraryChanged));
    }

    #[test]
    fn unchanged_reimport_emits_no_library_event() {
        let db = Db::open_in_memory().unwrap();
        let clock = FakeClock::new(1_000);
        let (sink, events) = sink();
        let run = || {
            vec![FakeSource::boxed(
                SourceId::Epic,
                Ok(vec![game(SourceId::Epic, "a")]),
            )]
        };
        import_all(&db, &clock, &run(), &sink);
        events.lock().unwrap().clear();
        import_all(&db, &clock, &run(), &sink);
        assert_eq!(
            *events.lock().unwrap(),
            vec![
                CoreEvent::ImportStarted {
                    source: SourceId::Epic
                },
                CoreEvent::ImportFinished {
                    source: SourceId::Epic,
                    count: 1
                },
            ]
        );
    }

    #[test]
    fn error_codes_cover_every_variant() {
        let parse = SourceError::Parse {
            file: PathBuf::from("x"),
            msg: "m".into(),
        };
        assert_eq!(ImportError::from(parse).code(), "parse");
        assert_eq!(ImportError::from(io_err()).code(), "io");
        let db = DbError::TooNew {
            found: 2,
            supported: 1,
        };
        assert_eq!(ImportError::from(db).code(), "db");
    }
}
