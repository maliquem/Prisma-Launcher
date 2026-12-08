use std::path::PathBuf;
use std::sync::Mutex;

use super::*;
use crate::clock::FakeClock;
use crate::events::CoreEvent;
use crate::library::{MetadataState, PcgwState};
use crate::sys::credentials::MemoryCredentials;
use crate::sys::processes::FakeProcesses;
use crate::sys::registry::FakeRegistry;
use crate::sys::shell::{RecordingShell, ShellCall};

struct Fixture {
    dir: tempfile::TempDir,
    core: Core,
    clock: Arc<FakeClock>,
    shell: Arc<RecordingShell>,
    procs: Arc<FakeProcesses>,
    events: Arc<Mutex<Vec<CoreEvent>>>,
    /// Scripts e companheiros, na ordem em que rodaram.
    log: Arc<Mutex<Vec<String>>>,
}

fn paths(dir: &Path) -> Paths {
    Paths {
        db: dir.join("library.db"),
        media: dir.join("media"),
        logs: dir.join("logs"),
        data: dir.to_path_buf(),
    }
}

fn deps_with(
    clock: &Arc<FakeClock>,
    shell: Arc<dyn Shell>,
    procs: &Arc<FakeProcesses>,
    epic: PathBuf,
) -> CoreDeps {
    CoreDeps {
        clock: clock.clone(),
        registry: Arc::new(FakeRegistry::default()),
        credentials: Arc::new(MemoryCredentials::default()),
        shell,
        processes: procs.clone(),
        scripts: Arc::new(crate::launch::scripts::fake::FakeScriptRunner::new(Default::default())),
        process_control: Arc::new(crate::launch::companions::fake::FakeProcessControl::new(Default::default())),
        app_data: epic.with_file_name("appdata"),
        epic_manifests: Some(epic),
        prisma_pipe: None,
        thumbnailer: Arc::new(FakeThumbnailer::new()),
        videos_dir: None,
        user_registry: Arc::new(crate::overlay::gamebar::MemoryRegistry::default()),
        input: Arc::new(crate::sys::input::FakeInput::default()),
    }
}

fn fixture() -> Fixture {
    let dir = tempfile::tempdir().unwrap();
    let clock = Arc::new(FakeClock::new(1_000));
    let shell = Arc::new(RecordingShell::new());
    let procs = Arc::new(FakeProcesses::new());
    let events = Arc::new(Mutex::new(Vec::new()));
    let e = events.clone();
    let sink: EventSink = Arc::new(move |ev| e.lock().unwrap().push(ev));
    let log: Arc<Mutex<Vec<String>>> = Default::default();
    let core = core_with_log(dir.path(), sink, &clock, shell.clone(), &procs, &log);
    Fixture {
        dir,
        core,
        clock,
        shell,
        procs,
        events,
        log,
    }
}

fn core_with_log(
    dir: &Path,
    sink: EventSink,
    clock: &Arc<FakeClock>,
    shell: Arc<dyn Shell>,
    procs: &Arc<FakeProcesses>,
    log: &Arc<Mutex<Vec<String>>>,
) -> Core {
    let mut deps = deps_with(clock, shell, procs, dir.join("epic"));
    deps.scripts = Arc::new(crate::launch::scripts::fake::FakeScriptRunner::new(log.clone()));
    deps.process_control = Arc::new(crate::launch::companions::fake::FakeProcessControl::new(log.clone()));
    Core::with_deps(paths(dir), sink, deps).unwrap()
}

fn sink() -> EventSink {
    Arc::new(|_| {})
}

fn add_game(f: &Fixture, sid: &str, install: &str) -> i64 {
    let g = ImportedGame {
        source: SourceId::Steam,
        source_id: sid.into(),
        name: format!("Game {sid}"),
        install_dir: PathBuf::from(install),
        launch: sources::LaunchSpec::Uri {
            uri: format!("steam://rungameid/{sid}"),
        },
    };
    let report = Games::reconcile(&f.core.db, f.clock.as_ref(), SourceId::Steam, &[g]).unwrap();
    report.added[0]
}

fn code<T: std::fmt::Debug>(r: Result<T, CoreError>) -> &'static str {
    r.unwrap_err().code()
}

#[test]
fn unknown_ids_are_not_found() {
    let f = fixture();
    let c = &f.core;
    assert!(matches!(
        c.game_detail(99),
        Err(CoreError::NotFound { id: 99 })
    ));
    assert_eq!(code(c.set_favorite(99, true)), "not_found");
    assert_eq!(code(c.set_hidden(99, true)), "not_found");
    assert_eq!(code(c.set_override(99, "name", Some("x"))), "not_found");
    assert_eq!(code(c.launch_game(99, None, None)), "not_found");
    assert_eq!(code(c.tag_game(99, "rpg")), "not_found");
    assert_eq!(code(c.delete_collection(5)), "not_found");
    assert_eq!(code(c.rename_collection(5, "x")), "not_found");
    let id = add_game(&f, "1", "C:/G/one");
    let col = c.create_collection("Favs").unwrap();
    assert_eq!(code(c.add_to_collection(col, 99)), "not_found");
    assert_eq!(code(c.add_to_collection(77, id)), "not_found");
    assert_eq!(code(c.remove_from_collection(77, id)), "not_found");
}

#[test]
fn blank_names_are_invalid_arguments() {
    let f = fixture();
    let c = &f.core;
    let id = add_game(&f, "1", "C:/G/one");
    assert_eq!(code(c.tag_game(id, "   ")), "invalid_argument");
    assert_eq!(code(c.untag_game(id, "")), "invalid_argument");
    assert_eq!(code(c.create_collection(" \t")), "invalid_argument");
    let col = c.create_collection("A").unwrap();
    assert_eq!(code(c.rename_collection(col, "")), "invalid_argument");
    assert_eq!(
        code(c.create_collection("A")),
        "invalid_argument",
        "duplicate name"
    );
    assert_eq!(code(c.set_override(id, " ", Some("x"))), "invalid_argument");
}

#[test]
fn smart_lists_validate_rules_sort_and_names() {
    let f = fixture();
    let c = &f.core;
    let rules = r#"{"v":1,"text":"fire","groups":{"platform":{"any":["PS1"]}},"year":[1995,null]}"#;
    let id = c.save_smart_list(None, " JRPGs ", rules, "name_asc").unwrap();
    let all = c.list_smart_lists().unwrap();
    assert_eq!(
        (all[0].name.as_str(), all[0].rules.as_str(), all[0].created_at),
        ("JRPGs", rules, 1_000)
    );
    assert_eq!(c.save_smart_list(Some(id), "JRPGs", r#"{"v":1}"#, "added_desc").unwrap(), id);
    assert_eq!(c.list_smart_lists().unwrap()[0].sort, "added_desc");
    for (bad_rules, sort) in [
        ("não é json", "name_asc"),
        (r#"[1]"#, "name_asc"),
        (r#"{"v":2}"#, "name_asc"),
        (r#"{"v":1,"x":1}"#, "name_asc"),
        (r#"{"v":1,"groups":{"cor":{}}}"#, "name_asc"),
        (r#"{"v":1}"#, "rating_desc"),
    ] {
        assert_eq!(
            code(c.save_smart_list(None, "B", bad_rules, sort)),
            "invalid_argument",
            "{bad_rules} {sort}"
        );
    }
    assert_eq!(code(c.save_smart_list(None, " ", r#"{"v":1}"#, "name_asc")), "invalid_argument");
    assert_eq!(code(c.save_smart_list(None, "JRPGs", r#"{"v":1}"#, "name_asc")), "invalid_argument");
    assert_eq!(code(c.save_smart_list(Some(99), "C", r#"{"v":1}"#, "name_asc")), "not_found");
    assert_eq!(code(c.delete_smart_list(99)), "not_found");
    c.delete_smart_list(id).unwrap();
    assert!(c.list_smart_lists().unwrap().is_empty());
}

#[test]
fn tags_and_collections_round_trip_with_trimmed_names() {
    let f = fixture();
    let c = &f.core;
    let id = add_game(&f, "1", "C:/G/one");
    c.tag_game(id, "  rpg ").unwrap();
    assert_eq!(c.list_tags().unwrap(), vec!["rpg"]);
    let col = c.create_collection(" Favs ").unwrap();
    c.add_to_collection(col, id).unwrap();
    let cols = c.list_collections().unwrap();
    assert_eq!((cols[0].name.as_str(), cols[0].game_count), ("Favs", 1));
    c.untag_game(id, "rpg").unwrap();
    assert!(c.list_tags().unwrap().is_empty());
}

#[test]
fn only_known_credential_keys_are_accepted_and_value_never_returned() {
    let f = fixture();
    let c = &f.core;
    assert_eq!(code(c.set_credential("evil.key", "v")), "invalid_argument");
    assert_eq!(code(c.has_credential("evil.key")), "invalid_argument");
    assert_eq!(code(c.clear_credential("evil.key")), "invalid_argument");
    assert_eq!(
        code(c.set_credential(KEY_STEAMGRIDDB, "  ")),
        "invalid_argument"
    );
    assert!(!c.has_credential(KEY_STEAMGRIDDB).unwrap());
    c.set_credential(KEY_STEAMGRIDDB, "secret").unwrap();
    assert!(c.has_credential(KEY_STEAMGRIDDB).unwrap());
    c.clear_credential(KEY_STEAMGRIDDB).unwrap();
    assert!(!c.has_credential(KEY_STEAMGRIDDB).unwrap());
}

#[test]
fn settings_round_trip() {
    let f = fixture();
    assert_eq!(f.core.get_setting("tray.on_launch").unwrap(), None);
    f.core.set_setting("tray.on_launch", "false").unwrap();
    assert_eq!(
        f.core.get_setting("tray.on_launch").unwrap().as_deref(),
        Some("false")
    );
    assert_eq!(code(f.core.get_setting(" ")), "invalid_argument");
}

#[test]
fn launch_game_starts_then_tracks_the_session() {
    let f = fixture();
    let id = add_game(&f, "620", "C:/Steam/common/Portal 2");
    f.core.launch_game(id, None, None).unwrap();
    assert_eq!(
        f.shell.calls(),
        vec![ShellCall::Uri("steam://rungameid/620".into())]
    );
    assert!(
        f.core.has_active_session(),
        "a launch still waiting for the process counts"
    );

    f.procs.set(vec![(
        7,
        PathBuf::from("C:/Steam/common/Portal 2/portal2.exe"),
    )]);
    f.clock.advance(2);
    f.core.tick();
    assert!(f.core.has_active_session());
    assert!(
        f.events
            .lock()
            .unwrap()
            .contains(&CoreEvent::SessionStarted { game_id: id })
    );

    f.clock.advance(120);
    f.core.tick();
    f.procs.set(vec![]);
    f.clock.advance(6);
    f.core.tick();
    assert!(!f.core.has_active_session());
    let detail = f.core.game_detail(id).unwrap();
    assert_eq!(detail.sessions.len(), 1);
    assert_eq!(detail.sessions[0].seconds, 120);
}

struct FailingShell;

impl Shell for FailingShell {
    fn open_uri(&self, _: &str) -> io::Result<()> {
        Err(io::Error::other("no handler"))
    }
    fn spawn(&self, _: &Path, _: &[String], _: Option<&Path>) -> io::Result<()> {
        Err(io::Error::other("no handler"))
    }
}

#[test]
fn launch_failure_is_launch_failed_and_not_tracked() {
    let dir = tempfile::tempdir().unwrap();
    let clock = Arc::new(FakeClock::new(1_000));
    let procs = Arc::new(FakeProcesses::new());
    let deps = deps_with(
        &clock,
        Arc::new(FailingShell),
        &procs,
        dir.path().join("epic"),
    );
    let core = Core::with_deps(paths(dir.path()), sink(), deps).unwrap();
    let g = ImportedGame {
        source: SourceId::Steam,
        source_id: "1".into(),
        name: "One".into(),
        install_dir: PathBuf::from("C:/G/one"),
        launch: sources::LaunchSpec::Uri {
            uri: "steam://rungameid/1".into(),
        },
    };
    let id = Games::reconcile(&core.db, clock.as_ref(), SourceId::Steam, &[g])
        .unwrap()
        .added[0];
    assert_eq!(code(core.launch_game(id, None, None)), "launch_failed");
    procs.set(vec![(1, PathBuf::from("C:/G/one/one.exe"))]);
    clock.advance(2);
    core.tick();
    assert!(
        !core.has_active_session(),
        "failed launch must not be watched"
    );
}

#[test]
fn game_detail_serializes_the_contract_shape() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    MetadataStore::save_text(
        &f.core.db,
        id,
        "steam",
        &[(Field::Description, "Um jogo".into())],
        1_000,
    )
    .unwrap();
    let stored = media::StoredMedia {
        path: PathBuf::from("C:/m/1/cover-a.jpg"),
        thumb_path: Some(PathBuf::from("C:/m/1/thumb-a.jpg")),
        hash: "a".into(),
        palette: None,
    };
    MediaStore::save(&f.core.db, id, ArtKind::Cover, "steam_local", &stored).unwrap();
    f.core.set_override(id, "pref.text", Some("steam")).unwrap();
    for i in 0..12 {
        let sid = Sessions::open(&f.core.db, id, 100 + i * 100).unwrap();
        Sessions::close(&f.core.db, sid, 150 + i * 100).unwrap();
    }

    let v = serde_json::to_value(f.core.game_detail(id).unwrap()).unwrap();
    assert_eq!(v["id"], id);
    assert_eq!(v["name"], "Game 1");
    assert_eq!(v["text"]["description"], "Um jogo");
    assert_eq!(v["art"]["cover"]["path"], "C:/m/1/cover-a.jpg");
    assert_eq!(v["art"]["cover"]["thumbPath"], "C:/m/1/thumb-a.jpg");
    assert_eq!(v["overrides"]["pref.text"], "steam");
    assert_eq!(v["importedName"], "Game 1");
    let sessions = v["sessions"].as_array().unwrap();
    assert_eq!(sessions.len(), 12, "all sessions of the last 31 days");
    assert_eq!(v["sessionCount"], 12);
    assert_eq!(sessions[0]["startedAt"], 1_200, "most recent first");
    assert_eq!(sessions[0]["seconds"], 50);
}

#[test]
fn game_detail_sessions_cover_the_month_or_the_latest_ten() {
    let f = fixture();
    let id = add_game(&f, "a", "C:/G/a");
    let day = 24 * 3600;
    // Relógio em 1_000: 15 sessões nos últimos dias.
    f.clock.set(100 * day);
    for i in 0..15 {
        let sid = Sessions::open(&f.core.db, id, 100 * day - i * 1_000 - 5_000).unwrap();
        Sessions::close(&f.core.db, sid, 100 * day - i * 1_000 - 4_000).unwrap();
    }
    let d = f.core.game_detail(id).unwrap();
    assert_eq!(d.sessions.len(), 15, "more than 10 in the month");
    assert_eq!(d.session_count, 15);

    // Outro jogo, só com sessões antigas: completa com as 10 mais recentes.
    let old = add_game(&f, "b", "C:/G/b");
    for i in 0..14 {
        let sid = Sessions::open(&f.core.db, old, i * 1_000).unwrap();
        Sessions::close(&f.core.db, sid, i * 1_000 + 500).unwrap();
    }
    let d = f.core.game_detail(old).unwrap();
    assert_eq!(d.sessions.len(), 10);
    assert_eq!(d.sessions[0].started_at, 13_000);
    assert_eq!(d.session_count, 14);
}

#[test]
fn add_manual_game_is_idempotent_and_keeps_other_manual_games() {
    let f = fixture();
    let exe_a = f.dir.path().join("A").join("a.exe");
    let exe_b = f.dir.path().join("B").join("b.exe");
    for p in [&exe_a, &exe_b] {
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, b"MZ").unwrap();
    }
    let a = f
        .core
        .add_manual_game(&exe_a, Some(" Jogo A ".into()))
        .unwrap();
    let b = f.core.add_manual_game(&exe_b, None).unwrap();
    assert_ne!(a, b);
    assert_eq!(
        f.core
            .add_manual_game(&exe_a, Some("Jogo A".into()))
            .unwrap(),
        a
    );
    let games = f.core.list_games().unwrap();
    assert!(
        games.iter().all(|g| g.installed),
        "adding B must not mark A missing"
    );
    assert_eq!(games.iter().find(|g| g.id == a).unwrap().name, "Jogo A");
    assert_eq!(games.iter().find(|g| g.id == b).unwrap().name, "b");

    assert_eq!(
        code(f.core.add_manual_game(&f.dir.path().join("nope.exe"), None)),
        "invalid_argument"
    );
    let txt = f.dir.path().join("x.txt");
    std::fs::write(&txt, b"x").unwrap();
    assert_eq!(code(f.core.add_manual_game(&txt, None)), "invalid_argument");
    assert_eq!(
        code(f.core.add_manual_game(&exe_a, Some("  ".into()))),
        "invalid_argument"
    );

    // A sumiu do disco e a importação o marcou como não instalado: adicionar outro jogo
    // manual não pode trazê-lo de volta.
    std::fs::remove_file(&exe_a).unwrap();
    f.core.import_library();
    let installed = |id| {
        f.core
            .list_games()
            .unwrap()
            .iter()
            .find(|g| g.id == id)
            .unwrap()
            .installed
    };
    assert!(!installed(a));
    assert_eq!(f.core.add_manual_game(&exe_b, None).unwrap(), b);
    assert!(!installed(a), "a missing manual game must stay missing");
    assert!(installed(b));
}

#[test]
fn scan_folder_requires_a_directory() {
    let f = fixture();
    let exe = f.dir.path().join("g").join("game.exe");
    std::fs::create_dir_all(exe.parent().unwrap()).unwrap();
    std::fs::write(&exe, b"MZ").unwrap();
    assert_eq!(f.core.scan_folder(f.dir.path()).unwrap(), vec![exe]);
    assert_eq!(
        code(f.core.scan_folder(&f.dir.path().join("missing"))),
        "invalid_argument"
    );
}

#[test]
fn import_library_emits_events_and_keeps_manual_games() {
    let f = fixture();
    let exe = f.dir.path().join("M").join("m.exe");
    std::fs::create_dir_all(exe.parent().unwrap()).unwrap();
    std::fs::write(&exe, b"MZ").unwrap();
    let id = f.core.add_manual_game(&exe, None).unwrap();
    f.core.import_library();
    let started: Vec<SourceId> = f
        .events
        .lock()
        .unwrap()
        .iter()
        .filter_map(|e| match e {
            CoreEvent::ImportStarted { source } => Some(*source),
            _ => None,
        })
        .collect();
    assert_eq!(
        started,
        vec![
            SourceId::Steam,
            SourceId::Epic,
            SourceId::Gog,
            SourceId::Xbox,
            SourceId::Recomp,
            SourceId::Manual,
            SourceId::Emulator
        ]
    );
    assert!(
        f.core
            .list_games()
            .unwrap()
            .iter()
            .any(|g| g.id == id && g.installed)
    );
}

#[test]
fn providers_are_built_in_the_documented_order() {
    let creds: Arc<dyn Credentials> = Arc::new(MemoryCredentials::default());
    let clock: Arc<dyn Clock> = Arc::new(FakeClock::new(0));
    let db = Arc::new(Db::open_in_memory().unwrap());
    let names: Vec<&str> = build_providers(&db, None, &(Arc::new(FakeRegistry::default()) as Arc<dyn RegistryReader>), &creds, &clock)
        .iter()
        .map(|p| p.name())
        .collect();
    assert_eq!(
        names,
        ["steam_local", "xbox_local", "steamgriddb", "igdb", "steam", "gog"]
    );
}

#[test]
fn reopening_closes_sessions_left_open_at_last_seen() {
    let dir = tempfile::tempdir().unwrap();
    let clock = Arc::new(FakeClock::new(5_000));
    let procs = Arc::new(FakeProcesses::new());
    let open = || {
        let deps = deps_with(
            &clock,
            Arc::new(RecordingShell::new()),
            &procs,
            dir.path().join("epic"),
        );
        Core::with_deps(paths(dir.path()), sink(), deps).unwrap()
    };
    let core = open();
    let g = ImportedGame {
        source: SourceId::Steam,
        source_id: "1".into(),
        name: "One".into(),
        install_dir: PathBuf::from("C:/G/one"),
        launch: sources::LaunchSpec::Uri {
            uri: "x://1".into(),
        },
    };
    let id = Games::reconcile(&core.db, clock.as_ref(), SourceId::Steam, &[g])
        .unwrap()
        .added[0];
    let sid = Sessions::open(&core.db, id, 5_000).unwrap();
    Sessions::touch(&core.db, sid, 5_060).unwrap();
    drop(core);
    clock.advance(100_000);

    let core = open();
    let s = &core.game_detail(id).unwrap().sessions[0];
    assert_eq!((s.ended_at, s.seconds), (Some(5_060), 60));
}

#[test]
fn queue_and_import_errors_map_to_codes() {
    assert_eq!(
        CoreError::from_queue(QueueError::NotFound, 3).code(),
        "not_found"
    );
    let parse = QueueError::Provider(ProviderError::Parse("unknown provider".into()));
    assert_eq!(CoreError::from_queue(parse, 3).code(), "invalid_argument");
    let key = QueueError::Provider(ProviderError::NoCredentials);
    assert_eq!(CoreError::from_queue(key, 3).code(), "credentials");
    let net = QueueError::Provider(ProviderError::Network("down".into()));
    assert_eq!(CoreError::from_queue(net, 3).code(), "io");
    let imp = ImportError::Source(SourceError::NotInstalled);
    assert_eq!(CoreError::from(imp).code(), "io");
}

#[tokio::test]
async fn choose_candidate_validates_ids_and_provider() {
    let f = fixture();
    assert_eq!(
        code(f.core.choose_candidate(1, " ", "x").await),
        "invalid_argument"
    );
    assert_eq!(
        code(f.core.choose_candidate(99, "steam", "620").await),
        "not_found"
    );
    let id = add_game(&f, "1", "C:/G/one");
    assert_eq!(
        code(f.core.choose_candidate(id, "nope", "1").await),
        "invalid_argument"
    );
    assert_eq!(code(f.core.metadata_candidates(99, None).await), "not_found");
}

/// Fonte que avisa que começou e só termina quando liberada.
struct BlockingSource {
    started: Mutex<std::sync::mpsc::Sender<()>>,
    release: Mutex<std::sync::mpsc::Receiver<()>>,
}

impl Source for BlockingSource {
    fn id(&self) -> SourceId {
        SourceId::Steam
    }
    fn scan(&self) -> Result<Vec<ImportedGame>, SourceError> {
        self.started.lock().unwrap().send(()).unwrap();
        let _ = self
            .release
            .lock()
            .unwrap()
            .recv_timeout(Duration::from_secs(10));
        Ok(Vec::new())
    }
}

#[test]
fn add_manual_game_during_import_is_not_marked_missing() {
    let mut f = fixture();
    let (started_tx, started_rx) = std::sync::mpsc::channel();
    let (release_tx, release_rx) = std::sync::mpsc::channel();
    f.core.sources = vec![Arc::new(BlockingSource {
        started: Mutex::new(started_tx),
        release: Mutex::new(release_rx),
    })];
    let exe = f.dir.path().join("M").join("m.exe");
    std::fs::create_dir_all(exe.parent().unwrap()).unwrap();
    std::fs::write(&exe, b"MZ").unwrap();
    let core = Arc::new(f.core);

    let importer = core.clone();
    let import = std::thread::spawn(move || importer.import_library());
    started_rx
        .recv_timeout(Duration::from_secs(10))
        .expect("import started");
    let adder = core.clone();
    let add = std::thread::spawn(move || adder.add_manual_game(&exe, None).unwrap());
    // Sem a trava, o jogo seria gravado agora e a importação (que leu a lista antes)
    // o marcaria como não instalado ao terminar.
    std::thread::sleep(Duration::from_millis(200));
    release_tx.send(()).unwrap();
    import.join().unwrap();
    let id = add.join().unwrap();
    let game = core
        .list_games()
        .unwrap()
        .into_iter()
        .find(|g| g.id == id)
        .unwrap();
    assert!(
        game.installed,
        "manual game added during an import must stay installed"
    );
}

#[test]
fn credential_changes_requeue_games_without_metadata() {
    let f = fixture();
    let none = add_game(&f, "1", "C:/G/one");
    let done = add_game(&f, "2", "C:/G/two");
    let state = |id| Games::get(&f.core.db, id).unwrap().unwrap().metadata_state;
    let reset = || {
        Games::set_metadata_state(&f.core.db, none, MetadataState::None).unwrap();
        Games::set_metadata_state(&f.core.db, done, MetadataState::Done).unwrap();
    };
    reset();
    f.core.set_credential(KEY_STEAMGRIDDB, "k").unwrap();
    assert_eq!(state(none), MetadataState::Pending);
    assert_eq!(state(done), MetadataState::Done);

    reset();
    f.core.clear_credential(KEY_STEAMGRIDDB).unwrap();
    assert_eq!(state(none), MetadataState::Pending);
    assert_eq!(state(done), MetadataState::Done);
}

/// "Apagar todos os metadados": some o que veio dos provedores e os jogos voltam para a fila;
/// ficam o jogo, as sessões, as edições manuais e a arte que ela escolheu.
#[test]
fn clear_metadata_wipes_downloaded_data_and_keeps_what_is_hers() {
    use crate::media::{MediaStore, StoredMedia, USER_PROVIDER};
    use crate::metadata::{ArtKind, Field, MetadataStore};
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    let dir = f.dir.path().join("media").join(id.to_string());
    std::fs::create_dir_all(&dir).unwrap();
    let mk = |name: &str| {
        let path = dir.join(name);
        std::fs::write(&path, b"x").unwrap();
        StoredMedia { path, thumb_path: None, hash: "h".into(), palette: None }
    };
    let (down, mine) = (mk("cover-a.png"), mk("background-b.png"));
    MediaStore::save(&f.core.db, id, ArtKind::Cover, "steam", &down).unwrap();
    MediaStore::save(&f.core.db, id, ArtKind::Background, USER_PROVIDER, &mine).unwrap();
    MetadataStore::save_text(&f.core.db, id, "steam", &[(Field::Description, "baixado".into())], 1).unwrap();
    Games::set_override(&f.core.db, id, "name", Some("Meu nome")).unwrap();
    Games::set_override(&f.core.db, id, "description", Some("Minha nota")).unwrap();
    Games::set_metadata_state(&f.core.db, id, MetadataState::Done).unwrap();
    f.core.db.with(|c| c.execute(
        "INSERT INTO play_sessions (game_id, started_at, last_seen_at, ended_at) VALUES (?1, 100, 160, 160)",
        [id],
    )).unwrap();
    f.events.lock().unwrap().clear();

    assert_eq!(f.core.clear_metadata().unwrap(), 1);

    assert!(MetadataStore::source_text(&f.core.db, id).unwrap().is_empty());
    assert_eq!(MetadataStore::text(&f.core.db, id).unwrap()[&Field::Description], "Minha nota");
    assert!(!down.path.exists() && mine.path.exists());
    assert!(MediaStore::best(&f.core.db, id, ArtKind::Cover).unwrap().is_none());
    assert!(MediaStore::best(&f.core.db, id, ArtKind::Background).unwrap().is_some());
    let g = Games::get(&f.core.db, id).unwrap().unwrap();
    assert_eq!(g.metadata_state, MetadataState::Pending);
    let ov = Games::overrides(&f.core.db, id).unwrap();
    assert_eq!((ov["name"].as_str(), ov["description"].as_str()), ("Meu nome", "Minha nota"));
    let sessions: i64 = f.core.db
        .with(|c| c.query_row("SELECT COUNT(*) FROM play_sessions WHERE game_id = ?1", [id], |r| r.get(0)))
        .unwrap();
    assert_eq!(sessions, 1);
    assert!(f.events.lock().unwrap().contains(&CoreEvent::LibraryChanged));
}

/// "Buscar de novo os que faltaram": voltam os sem dados (`none`, `pending` e `done` sem texto nem
/// capa); quem já tem dados fica, e quem já esperava na fila também conta.
#[test]
fn requeue_missing_metadata_only_takes_games_without_data() {
    use crate::metadata::{Field, MetadataStore};
    let f = fixture();
    let (none, waiting, empty_done, done) = (
        add_game(&f, "1", "C:/G/one"),
        add_game(&f, "2", "C:/G/two"),
        add_game(&f, "3", "C:/G/three"),
        add_game(&f, "4", "C:/G/four"),
    );
    for (id, st) in [
        (none, MetadataState::None),
        (waiting, MetadataState::Pending),
        (empty_done, MetadataState::Done),
        (done, MetadataState::Done),
    ] {
        Games::set_metadata_state(&f.core.db, id, st).unwrap();
    }
    MetadataStore::save_text(&f.core.db, done, "steam", &[(Field::Description, "tem".into())], 1).unwrap();
    assert_eq!(f.core.requeue_missing_metadata().unwrap(), 3);
    let state = |id| Games::get(&f.core.db, id).unwrap().unwrap().metadata_state;
    assert_eq!(
        (state(none), state(waiting), state(empty_done), state(done)),
        (MetadataState::Pending, MetadataState::Pending, MetadataState::Pending, MetadataState::Done)
    );
    // Quem esperava na fila ainda conta (é isso que faz o botão rodar a fila de novo).
    assert_eq!(f.core.requeue_missing_metadata().unwrap(), 3);
}

/// Depois de "Apagar todos", o botão fala só dos jogos que a biblioteca mostra: com a Steam em
/// "só instalados", não contam os comprados não instalados nem os ocultos.
#[test]
fn requeue_missing_metadata_counts_only_what_the_library_shows() {
    use crate::library::Flag;
    use crate::stores::OwnedGame;
    let f = fixture();
    // Cada `add_game` desinstala os anteriores da Steam: o oculto vem primeiro, o à mostra por último.
    let hidden = add_game(&f, "2", "C:/G/two");
    add_game(&f, "1", "C:/G/one");
    Games::set_flag(&f.core.db, hidden, Flag::Hidden, true).unwrap();
    Games::add_owned(
        &f.core.db,
        f.clock.as_ref(),
        SourceId::Steam,
        &[OwnedGame { source_id: "9".into(), name: "Comprado".into() }],
    )
    .unwrap();
    f.core.set_setting("stores.scope.steam", "installed").unwrap();
    f.core.clear_metadata().unwrap();
    assert_eq!(f.core.requeue_missing_metadata().unwrap(), 1);

    // Com a loja em "todos", o comprado volta a aparecer e conta; o oculto segue de fora.
    f.core.set_setting("stores.scope.steam", "all").unwrap();
    assert_eq!(f.core.requeue_missing_metadata().unwrap(), 2);
}

#[test]
fn source_order_and_proxy_settings_requeue_games_without_metadata() {
    let f = fixture();
    let none = add_game(&f, "1", "C:/G/one");
    let state = || Games::get(&f.core.db, none).unwrap().unwrap().metadata_state;
    // (chave, valor, volta à fila?): só ligar uma fonte ou trocar o proxy devolve à fila.
    for (key, value, requeue) in [
        ("metadata.order.text", "steam,igdb,gog", false),
        ("metadata.order.art", "-igdb", false),
        ("metadata.order.art", "igdb", true),
        ("metadata.order.text", "-gog", false),
        ("metadata.order.text", "", true),
        ("igdb.proxy_url", "https://p.test", true),
        ("tray.on_launch", "false", false),
    ] {
        Games::set_metadata_state(&f.core.db, none, MetadataState::None).unwrap();
        f.core.set_setting(key, value).unwrap();
        let want = if requeue { MetadataState::Pending } else { MetadataState::None };
        assert_eq!(state(), want, "{key}={value:?}");
    }
}

#[tokio::test]
async fn fetch_metadata_preview_keeps_other_sources_when_one_fails() {
    let f = fixture();
    let id = Games::reconcile(
        &f.core.db,
        f.clock.as_ref(),
        SourceId::Manual,
        &[ImportedGame {
            source: SourceId::Manual,
            source_id: "m1".into(),
            name: "Halo".into(),
            install_dir: PathBuf::from("C:/G/halo"),
            launch: sources::LaunchSpec::Exe {
                path: PathBuf::from("C:/G/halo/halo.exe"),
                args: vec![],
                workdir: None,
            },
        }],
    )
    .unwrap()
    .added[0];
    // IGDB sem chaves falha sozinho, mas não derruba a prévia quando outra fonte responde.
    assert!(f.core.fetch_metadata_preview(id, &[edit::MetadataSource::Igdb], &HashMap::new()).await.is_err());
    let ok = f
        .core
        .fetch_metadata_preview(
            id,
            &[edit::MetadataSource::Steam, edit::MetadataSource::Igdb],
            &HashMap::new(),
        )
        .await;
    assert!(ok.is_ok(), "Steam respondeu vazio sem rede: falha do IGDB não deve derrubar a ação");
}

#[test]
fn launch_with_root_install_dir_opens_without_tracking() {
    let f = fixture();
    let id = add_game(&f, "9", "C:\\");
    f.core.launch_game(id, None, None).unwrap();
    assert_eq!(
        f.shell.calls(),
        vec![ShellCall::Uri("steam://rungameid/9".into())]
    );
    assert!(!f.core.has_active_session());
}

#[test]
fn set_override_accepts_only_known_keys_and_values() {
    let f = fixture();
    let c = &f.core;
    let id = add_game(&f, "1", "C:/G/one");
    let launch = r#"{"kind":"uri","uri":"steam://rungameid/2"}"#;

    c.set_override(id, "name", Some("Outro nome")).unwrap();
    c.set_override(id, "launch", Some(launch)).unwrap();
    for p in ["igdb", "steam", "gog"] {
        c.set_override(id, "pref.text", Some(p)).unwrap();
    }
    for p in ["steam_local", "steamgriddb", "igdb"] {
        c.set_override(id, "pref.art", Some(p)).unwrap();
    }
    let d = c.game_detail(id).unwrap();
    assert_eq!(d.game.name, "Outro nome");
    assert_eq!(
        d.imported_name, "Game 1",
        "o nome importado ignora a edição"
    );
    let o = d.overrides;
    assert_eq!(o["launch"], launch);
    assert_eq!(o["pref.art"], "igdb");

    assert_eq!(
        code(c.set_override(id, "evil", Some("x"))),
        "invalid_argument"
    );
    assert_eq!(code(c.set_override(id, "evil", None)), "invalid_argument");
    assert_eq!(
        code(c.set_override(id, "launch", Some("not json"))),
        "invalid_argument"
    );
    assert_eq!(
        code(c.set_override(id, "launch", Some(r#"{"kind":"nope"}"#))),
        "invalid_argument"
    );
    assert_eq!(
        code(c.set_override(id, "pref.text", Some("steamgriddb"))),
        "invalid_argument"
    );
    assert_eq!(
        code(c.set_override(id, "pref.art", Some("gog"))),
        "invalid_argument"
    );

    c.set_override(id, "launch", None).unwrap();
    c.set_override(id, "pref.art", None).unwrap();
    let o = c.game_detail(id).unwrap().overrides;
    assert!(!o.contains_key("launch") && !o.contains_key("pref.art"));
    assert_eq!(o["name"], "Outro nome");
}

#[test]
fn close_sessions_on_exit_ends_the_running_game_at_last_seen() {
    let f = fixture();
    let id = add_game(&f, "620", "C:/Steam/common/Portal 2");
    f.core.launch_game(id, None, None).unwrap();
    f.procs.set(vec![(
        7,
        PathBuf::from("C:/Steam/common/Portal 2/portal2.exe"),
    )]);
    f.clock.advance(2);
    f.core.tick();
    f.clock.advance(40);
    f.core.tick();
    f.clock.advance(1);
    f.core.close_sessions();
    assert!(!f.core.has_active_session());
    let s = &f.core.game_detail(id).unwrap().sessions[0];
    assert_eq!((s.ended_at, s.seconds), (Some(1_042), 40));
}

#[test]
fn prisma_status_without_bridge_reads_registry() {
    let f = fixture();
    assert_eq!(f.core.prisma_status(), prisma::PrismaStatus::default());
    assert_eq!(
        code(f.core.prisma_open_page(prisma_link::Page::Meter)),
        "prisma_unavailable"
    );
    assert_eq!(code(f.core.prisma_share_invite()), "prisma_unavailable");
    assert_eq!(code(f.core.prisma_save_replay()), "prisma_unavailable");

    let dir = tempfile::tempdir().unwrap();
    let clock = Arc::new(FakeClock::new(1_000));
    let procs = Arc::new(FakeProcesses::new());
    let mut deps = deps_with(
        &clock,
        Arc::new(RecordingShell::new()),
        &procs,
        dir.path().join("epic"),
    );
    deps.registry = Arc::new(FakeRegistry::default().with(
        Hive::CurrentUser,
        r"Software\Classes\prisma\shell\open\command",
        "",
        r#""C:\Program Files\Prisma\prisma.exe" "%1""#,
    ));
    let core = Core::with_deps(paths(dir.path()), sink(), deps).unwrap();
    let s = core.prisma_status();
    assert!(s.installed);
    assert!(!s.connected);
    assert_eq!(s.app_version, None);
    assert!(s.caps.is_empty());
}

/// `PrismaChanged` sai com o mesmo `installed` que `prisma_status()` devolve.
#[cfg(windows)]
#[test]
fn prisma_changed_event_carries_installed() {
    use std::time::{Duration, Instant};
    let name = format!(r"\\.\pipe\prisma-link-test-coreev-{}", std::process::id());
    let n = name.clone();
    std::thread::spawn(move || {
        let info = prisma_link::ServerInfo {
            app_version: "0.15.0".into(),
            caps: vec!["page.meter".into()],
        };
        let _ = prisma_link::serve(&n, info, |_| None);
    });
    let dir = tempfile::tempdir().unwrap();
    let clock = Arc::new(FakeClock::new(1_000));
    let procs = Arc::new(FakeProcesses::new());
    let mut deps = deps_with(
        &clock,
        Arc::new(RecordingShell::new()),
        &procs,
        dir.path().join("epic"),
    );
    deps.prisma_pipe = Some(name);
    let events = Arc::new(Mutex::new(Vec::new()));
    let e = events.clone();
    let sink: EventSink = Arc::new(move |ev| e.lock().unwrap().push(ev));
    let core = Core::with_deps(paths(dir.path()), sink, deps).unwrap();
    let start = Instant::now();
    let status = loop {
        let got = events.lock().unwrap().iter().find_map(|ev| match ev {
            CoreEvent::PrismaChanged { status } if status.connected => Some(status.clone()),
            _ => None,
        });
        if let Some(s) = got {
            break s;
        }
        assert!(
            start.elapsed() < Duration::from_secs(5),
            "sem PrismaChanged"
        );
        std::thread::sleep(Duration::from_millis(10));
    };
    assert!(status.installed, "conectado quer dizer instalado");
    assert_eq!(status, core.prisma_status());
}

#[test]
fn prisma_learn_more_opens_releases() {
    let f = fixture();
    f.core.prisma_learn_more().unwrap();
    assert_eq!(
        f.shell.calls(),
        vec![ShellCall::Uri(prisma::RELEASES_URL.to_string())]
    );
    assert_eq!(
        prisma::RELEASES_URL,
        "https://github.com/maliquem/Prisma/releases"
    );
}

#[test]
fn prisma_options_event_serializes() {
    let e = CoreEvent::PrismaOptionsChanged { game_id: 7 };
    assert_eq!(serde_json::to_string(&e).unwrap(), r#"{"type":"prismaOptionsChanged","gameId":7}"#);
}

#[test]
fn prisma_event_serializes() {
    let e = CoreEvent::PrismaChanged {
        status: prisma::PrismaStatus {
            installed: true,
            connected: true,
            app_version: Some("0.15.0".into()),
            caps: vec!["page.meter".into()],
            protocol_mismatch: false,
        },
    };
    assert_eq!(
        serde_json::to_string(&e).unwrap(),
        r#"{"type":"prismaChanged","status":{"installed":true,"connected":true,"appVersion":"0.15.0","caps":["page.meter"],"protocolMismatch":false}}"#
    );
}

fn three_color_png() -> Vec<u8> {
    let mut img = image::RgbaImage::new(64, 64);
    for (_, y, p) in img.enumerate_pixels_mut() {
        *p = image::Rgba(match y {
            0..=31 => [0xe0, 0x40, 0x20, 255],
            32..=51 => [0x20, 0xa0, 0x90, 255],
            _ => [0xf0, 0xc0, 0x40, 255],
        });
    }
    let mut out = Vec::new();
    img.write_to(&mut std::io::Cursor::new(&mut out), image::ImageFormat::Png)
        .unwrap();
    out
}

#[test]
fn game_detail_has_palette() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    assert_eq!(f.core.game_detail(id).unwrap().palette, None);
    let pal = media::Palette(vec!["#e04020".into(), "#20a090".into(), "#f0c040".into()]);
    let stored = media::StoredMedia {
        path: PathBuf::from("C:/m/1/cover-a.png"),
        thumb_path: None,
        hash: "a".into(),
        palette: Some(pal.clone()),
    };
    MediaStore::save(&f.core.db, id, ArtKind::Cover, "igdb", &stored).unwrap();
    let detail = f.core.game_detail(id).unwrap();
    assert_eq!(detail.palette, Some(pal));
    let v = serde_json::to_value(detail).unwrap();
    assert_eq!(v["palette"][0], "#e04020");
}

#[test]
fn backfill_fills_old_rows() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    let png_path = f.dir.path().join("cover-old.png");
    std::fs::write(&png_path, three_color_png()).unwrap();
    let missing = f.dir.path().join("gone.png");
    for (kind, path) in [("cover", &png_path), ("background", &missing)] {
        f.core
            .db
            .with(|c| {
                c.execute(
                    "INSERT INTO media (game_id, kind, provider, path, hash)
                     VALUES (?1, ?2, 'igdb', ?3, 'h')",
                    rusqlite::params![id, kind, path.to_string_lossy()],
                )
            })
            .unwrap();
    }
    assert_eq!(f.core.backfill_palettes(), 2);
    let column = |kind: &str| -> Option<String> {
        f.core
            .db
            .with(|c| {
                c.query_row(
                    "SELECT palette FROM media WHERE game_id = ?1 AND kind = ?2",
                    rusqlite::params![id, kind],
                    |r| r.get(0),
                )
            })
            .unwrap()
    };
    let cover: Vec<String> = serde_json::from_str(&column("cover").unwrap()).unwrap();
    assert_eq!(cover.len(), 3);
    assert_eq!(column("background").as_deref(), Some("[]"));
    assert_eq!(f.core.backfill_palettes(), 0);
}

// --- Conquistas ---

use crate::achievements::{AchievementDef, AchievementSet, AchievementSource};

/// Fonte falsa: devolve o conjunto de cada `source_id`; `None` no mapa vira erro de rede.
struct FakeAchievements {
    sets: HashMap<String, Option<AchievementSet>>,
    calls: Mutex<Vec<(String, String)>>,
}

#[async_trait::async_trait]
impl AchievementSource for FakeAchievements {
    fn name(&self) -> &'static str {
        "fake"
    }
    fn handles(&self, game: &Game) -> bool {
        self.sets.contains_key(&game.source_id)
    }
    async fn fetch(
        &self,
        game: &Game,
        lang: &str,
    ) -> Result<Option<AchievementSet>, ProviderError> {
        self.calls
            .lock()
            .unwrap()
            .push((game.source_id.clone(), lang.to_string()));
        match self.sets.get(&game.source_id) {
            Some(Some(set)) => Ok(Some(set.clone())),
            _ => Err(ProviderError::Network("down".into())),
        }
    }
}

fn ach_def(name: &str, icon: Option<String>) -> AchievementDef {
    AchievementDef {
        api_name: name.into(),
        name: name.into(),
        description: String::new(),
        hidden: false,
        icon_url: icon,
        icon_locked_url: None,
        rarity: None,
    }
}

fn ach_set(name: &str, icon: Option<String>) -> AchievementSet {
    AchievementSet {
        defs: vec![ach_def(name, icon)],
        unlocked: vec![(name.into(), 500)],
        ..Default::default()
    }
}

fn fake_source(sets: Vec<(&str, Option<AchievementSet>)>) -> Arc<FakeAchievements> {
    Arc::new(FakeAchievements {
        sets: sets.into_iter().map(|(k, v)| (k.to_string(), v)).collect(),
        calls: Mutex::new(Vec::new()),
    })
}

fn ach_updates(f: &Fixture) -> Vec<i64> {
    f.events
        .lock()
        .unwrap()
        .iter()
        .filter_map(|e| match e {
            CoreEvent::AchievementsUpdated { game_id } => Some(*game_id),
            _ => None,
        })
        .collect()
}

#[tokio::test]
async fn refresh_saves_and_emits_once() {
    let mut f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    let src = fake_source(vec![("1", Some(ach_set("A", None)))]);
    f.core.set_achievement_sources(vec![src.clone()]);
    assert_eq!(f.core.refresh_achievements(None).await, 1);
    assert_eq!(f.core.refresh_achievements(None).await, 0);
    assert_eq!(ach_updates(&f), vec![id]);
    let view = f.core.achievements(id).unwrap();
    assert_eq!((view.total, view.unlocked), (1, 1));
    // Sem a configuração `lang`, o idioma é `en`.
    assert_eq!(src.calls.lock().unwrap()[0].1, "en");
}

#[tokio::test]
async fn refresh_uses_the_lang_setting() {
    let mut f = fixture();
    add_game(&f, "1", "C:/G/one");
    f.core.set_setting("lang", "pt-BR").unwrap();
    let src = fake_source(vec![("1", Some(ach_set("A", None)))]);
    f.core.set_achievement_sources(vec![src.clone()]);
    f.core.refresh_achievements(None).await;
    assert_eq!(src.calls.lock().unwrap()[0].1, "pt-BR");
}

#[tokio::test]
async fn refresh_only_one_game() {
    let mut f = fixture();
    let one = add_game(&f, "1", "C:/G/one");
    let two = add_game(&f, "2", "C:/G/two");
    let src = fake_source(vec![
        ("1", Some(ach_set("A", None))),
        ("2", Some(ach_set("B", None))),
    ]);
    f.core.set_achievement_sources(vec![src]);
    assert_eq!(f.core.refresh_achievements(Some(two)).await, 1);
    assert_eq!(ach_updates(&f), vec![two]);
    assert_eq!(f.core.achievements(one).unwrap().total, 0);
    assert_eq!(f.core.achievements(two).unwrap().total, 1);
}

#[tokio::test]
async fn source_error_is_skipped() {
    let mut f = fixture();
    let bad = add_game(&f, "1", "C:/G/one");
    let good = add_game(&f, "2", "C:/G/two");
    let src = fake_source(vec![("1", None), ("2", Some(ach_set("B", None)))]);
    f.core.set_achievement_sources(vec![src]);
    assert_eq!(f.core.refresh_achievements(None).await, 1);
    assert_eq!(ach_updates(&f), vec![good]);
    assert_eq!(f.core.achievements(bad).unwrap().total, 0);
}

/// Fonte que responde bem uma vez e depois falha (ex.: arquivo do usuário corrompido).
struct FailsAfterFirst {
    set: AchievementSet,
    failed: std::sync::atomic::AtomicBool,
}

#[async_trait::async_trait]
impl AchievementSource for FailsAfterFirst {
    fn name(&self) -> &'static str {
        "fake"
    }
    fn handles(&self, _game: &Game) -> bool {
        true
    }
    async fn fetch(
        &self,
        _game: &Game,
        _lang: &str,
    ) -> Result<Option<AchievementSet>, ProviderError> {
        if self.failed.swap(true, std::sync::atomic::Ordering::SeqCst) {
            Err(ProviderError::Parse("corrompido".into()))
        } else {
            Ok(Some(self.set.clone()))
        }
    }
}

#[tokio::test]
async fn stored_unlocks_survive_a_fetch_error() {
    let mut f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    f.core
        .set_achievement_sources(vec![Arc::new(FailsAfterFirst {
            set: ach_set("A", None),
            failed: std::sync::atomic::AtomicBool::new(false),
        })]);
    assert_eq!(f.core.refresh_achievements(None).await, 1);
    let before = f.core.achievements(id).unwrap();
    assert_eq!(f.core.refresh_achievements(None).await, 0);
    assert_eq!(f.core.achievements(id).unwrap(), before);
    assert_eq!(before.unlocked, 1);
    assert_eq!(ach_updates(&f), vec![id]);
}

#[tokio::test]
async fn icons_downloaded_and_paths_returned() {
    use wiremock::matchers::{method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/icons/a.jpg"))
        .respond_with(ResponseTemplate::new(200).set_body_bytes(tiny_png()))
        .mount(&server)
        .await;
    let mut f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    let url = format!("{}/icons/a.jpg", server.uri());
    let src = fake_source(vec![("1", Some(ach_set("A", Some(url))))]);
    f.core.set_achievement_sources(vec![src]);
    assert_eq!(f.core.refresh_achievements(None).await, 1);
    let icon = f.core.achievements(id).unwrap().items[0]
        .icon_path
        .clone()
        .expect("icon path");
    assert!(icon.is_file());
    assert!(
        icon.file_name()
            .unwrap()
            .to_string_lossy()
            .starts_with("ach-")
    );
    // O ícone já baixado não se repete, nem gera novo evento.
    assert_eq!(f.core.refresh_achievements(None).await, 0);
    assert_eq!(ach_updates(&f), vec![id]);
}

fn tiny_png() -> Vec<u8> {
    let img = image::DynamicImage::new_rgba8(1, 1);
    let mut out = Vec::new();
    img.write_to(&mut std::io::Cursor::new(&mut out), image::ImageFormat::Png).unwrap();
    out
}

#[tokio::test]
async fn deleted_achievement_icon_is_stripped_on_read_and_redownloaded_on_demand() {
    use wiremock::matchers::{method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/icons/a.jpg"))
        .respond_with(ResponseTemplate::new(200).set_body_bytes(tiny_png()))
        .mount(&server)
        .await;
    let mut f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    let url = format!("{}/icons/a.jpg", server.uri());
    let src = fake_source(vec![("1", Some(ach_set("A", Some(url))))]);
    f.core.set_achievement_sources(vec![src]);
    assert_eq!(f.core.refresh_achievements(None).await, 1);
    let icon = f.core.achievements(id).unwrap().items[0]
        .icon_path
        .clone()
        .expect("icon path");
    assert!(icon.is_file());

    // Simula arquivo apagado fora do banco (ex.: pasta de mídia movida/limpa).
    std::fs::remove_file(&icon).unwrap();
    let (view, needs_dl) = f.core.achievements_with_missing(id).unwrap();
    assert_eq!(view.items[0].icon_path, None);
    assert!(needs_dl);

    assert!(f.core.download_missing_achievement_icons(id).await);
    let (view, needs_dl) = f.core.achievements_with_missing(id).unwrap();
    assert!(view.items[0].icon_path.as_ref().is_some_and(|p| p.is_file()));
    assert!(!needs_dl);
    assert_eq!(ach_updates(&f), vec![id, id]);

    assert!(!f.core.download_missing_achievement_icons(id).await);
    assert_eq!(ach_updates(&f), vec![id, id]);
}

#[tokio::test]
async fn non_image_achievement_icon_and_highlights_missing_files_behave_safely() {
    use wiremock::matchers::{method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/icons/bad.jpg"))
        .respond_with(ResponseTemplate::new(200).set_body_string("<html>not an image</html>"))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/icons/ok.jpg"))
        .respond_with(ResponseTemplate::new(200).set_body_bytes(tiny_png()))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/icons/gone.jpg"))
        .respond_with(ResponseTemplate::new(404))
        .mount(&server)
        .await;
    let mut f = fixture();
    let id_bad = add_game(&f, "1", "C:/G/bad");
    let id_ok = add_game(&f, "2", "C:/G/ok");
    let id_404 = add_game(&f, "3", "C:/G/gone");
    let src = fake_source(vec![
        ("1", Some(ach_set("B", Some(format!("{}/icons/bad.jpg", server.uri()))))),
        ("2", Some(AchievementSet {
            defs: vec![AchievementDef { rarity: Some(1.0), ..ach_def("O", Some(format!("{}/icons/ok.jpg", server.uri()))) }],
            unlocked: vec![("O".into(), 900)],
            ..Default::default()
        })),
        ("3", Some(ach_set("G", Some(format!("{}/icons/gone.jpg", server.uri()))))),
    ]);
    f.core.set_achievement_sources(vec![src]);
    f.core.refresh_achievements(None).await;

    // Resposta HTTP 200 HTML não é gravada; 404 fica marcado em ach_icon_failures e não dispara nova busca.
    assert_eq!(f.core.achievements(id_bad).unwrap().items[0].icon_path, None);
    let (_, needs_404) = f.core.achievements_with_missing(id_404).unwrap();
    assert!(!needs_404);

    let ok_path = f.core.achievements(id_ok).unwrap().items[0].icon_path.clone().unwrap();
    std::fs::remove_file(&ok_path).unwrap();
    let (hi, missing_games) = f.core.achievement_highlights_with_missing(5).unwrap();
    assert_eq!(hi.recent.iter().find(|h| h.game_id == id_ok).unwrap().achievement.icon_path, None);
    assert_eq!(hi.rarest.iter().find(|h| h.game_id == id_ok).unwrap().achievement.icon_path, None);
    assert!(missing_games.contains(&id_ok));
    assert!(!missing_games.contains(&id_404));
}

#[tokio::test]
async fn download_missing_emits_batches_and_rechecks_on_concurrent_save() {
    use wiremock::matchers::{method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/icons/slow.png"))
        .respond_with(ResponseTemplate::new(200).set_body_bytes(tiny_png()).set_delay(Duration::from_millis(80)))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/icons/batch.png"))
        .respond_with(ResponseTemplate::new(200).set_body_bytes(tiny_png()))
        .mount(&server)
        .await;
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/batch");
    let defs: Vec<_> = (0..17)
        .map(|i| ach_def(&format!("A{i:02}"), Some(format!("{}/icons/batch.png?i={i}", server.uri()))))
        .collect();
    achievements::AchievementStore::save(&f.core.db, id, "steam", &AchievementSet { defs, ..Default::default() }).unwrap();
    assert!(f.core.download_missing_achievement_icons(id).await);
    // 17 ícones em lotes de 16 geram 2 avisos AchievementsUpdated.
    assert_eq!(ach_updates(&f).len(), 2);

    // Concorrência: um save novo enquanto há download lento em curso dispara uma passada extra.
    f.events.lock().unwrap().clear();
    let g2 = add_game(&f, "2", "C:/G/conc");
    achievements::AchievementStore::save(
        &f.core.db,
        g2,
        "steam",
        &ach_set("C1", Some(format!("{}/icons/slow.png?1", server.uri()))),
    )
    .unwrap();
    let (dl1, dl2) = tokio::join!(
        f.core.download_missing_achievement_icons(g2),
        async {
            tokio::time::sleep(Duration::from_millis(20)).await;
            achievements::AchievementStore::save(
                &f.core.db,
                g2,
                "steam",
                &AchievementSet {
                    defs: vec![
                        ach_def("C1", Some(format!("{}/icons/slow.png?1", server.uri()))),
                        ach_def("C2", Some(format!("{}/icons/batch.png?2", server.uri()))),
                    ],
                    ..Default::default()
                },
            )
            .unwrap();
            f.core.download_achievement_icons(g2).await
        }
    );
    assert!(dl1);
    assert!(!dl2, "chamada durante voo marca recheck e devolve false");
    let items = f.core.achievements(g2).unwrap().items;
    assert_eq!(items.len(), 2);
    assert!(items.iter().all(|a| a.icon_path.as_ref().is_some_and(|p| p.is_file())));
}

/// Os `source_id` que a fonte recebeu desde a última pergunta, em ordem.
fn asked(src: &FakeAchievements) -> Vec<String> {
    let mut ids: Vec<String> = src.calls.lock().unwrap().drain(..).map(|c| c.0).collect();
    ids.sort();
    ids
}

fn play(f: &Fixture, id: i64, at: i64) {
    f.core
        .db
        .with(|c| c.execute("UPDATE games SET last_played = ?2 WHERE id = ?1", [id, at]).map(|_| ()))
        .unwrap();
}

#[tokio::test]
async fn due_pass_fetches_only_new_and_played_games() {
    let mut f = fixture();
    let one = add_game(&f, "1", "C:/G/one");
    add_game(&f, "2", "C:/G/two");
    let src = fake_source(vec![
        ("1", Some(ach_set("A", None))),
        ("2", Some(ach_set("B", None))),
        ("3", Some(ach_set("C", None))),
    ]);
    f.core.set_achievement_sources(vec![src.clone()]);
    // Sem passada completa guardada, a primeira busca todos.
    assert_eq!(f.core.refresh_due_achievements().await, 2);
    assert_eq!(asked(&src), ["1", "2"]);

    // Abertura sem nada jogado: nenhuma busca e nada no rodapé.
    f.clock.advance(3600);
    f.events.lock().unwrap().clear();
    assert_eq!(f.core.refresh_due_achievements().await, 0);
    assert!(asked(&src).is_empty());
    assert!(f.events.lock().unwrap().is_empty());

    // Jogo novo e jogo jogado depois da última busca dele; o progresso conta só os dois.
    add_game(&f, "3", "C:/G/three");
    play(&f, one, f.clock.now() - 10);
    f.core.refresh_due_achievements().await;
    assert_eq!(asked(&src), ["1", "3"]);
    assert!(f.events.lock().unwrap().iter().any(|e| matches!(e, CoreEvent::AchievementsProgress { done: 2, total: 2 })));

    // Buscado depois de jogado: não volta.
    f.core.refresh_due_achievements().await;
    assert!(asked(&src).is_empty());
}

#[tokio::test]
async fn session_end_fetch_counts_as_the_last_check() {
    let mut f = fixture();
    let one = add_game(&f, "1", "C:/G/one");
    add_game(&f, "2", "C:/G/two");
    let src = fake_source(vec![("1", Some(ach_set("A", None))), ("2", Some(ach_set("B", None)))]);
    f.core.set_achievement_sources(vec![src.clone()]);
    f.core.refresh_due_achievements().await;
    f.clock.advance(600);
    play(&f, one, f.clock.now());
    f.core.refresh_achievements(Some(one)).await;
    asked(&src);
    f.core.refresh_due_achievements().await;
    assert!(asked(&src).is_empty());
}

#[tokio::test]
async fn full_pass_after_a_day_and_when_asked() {
    let mut f = fixture();
    add_game(&f, "1", "C:/G/one");
    add_game(&f, "2", "C:/G/two");
    let src = fake_source(vec![("1", Some(ach_set("A", None))), ("2", Some(ach_set("B", None)))]);
    f.core.set_achievement_sources(vec![src.clone()]);
    f.core.refresh_due_achievements().await;
    asked(&src);

    f.clock.advance(24 * 3600 - 1);
    f.core.refresh_due_achievements().await;
    assert!(asked(&src).is_empty());
    f.clock.advance(1);
    f.core.refresh_due_achievements().await;
    assert_eq!(asked(&src), ["1", "2"]);

    // O botão busca todos, direto ou pela passada de fundo, e o pedido vale uma vez.
    f.core.refresh_achievements(None).await;
    assert_eq!(asked(&src), ["1", "2"]);
    f.core.want_all_achievements();
    f.core.refresh_due_achievements().await;
    assert_eq!(asked(&src), ["1", "2"]);
    assert!(!f.core.wants_all_achievements());
    f.core.refresh_due_achievements().await;
    assert!(asked(&src).is_empty());

    // Idioma trocado ou chave nova: todos de novo; o mesmo idioma não conta.
    f.core.set_setting("lang", "pt-BR").unwrap();
    // O pedido em memória some ao fechar o app; a hora apagada continua valendo.
    f.core.ach_all_wanted.store(false, std::sync::atomic::Ordering::SeqCst);
    f.core.refresh_due_achievements().await;
    assert_eq!(asked(&src), ["1", "2"]);
    f.core.set_setting("lang", "pt-BR").unwrap();
    f.core.refresh_due_achievements().await;
    assert!(asked(&src).is_empty());
    f.core.set_credential(sys::credentials::KEY_RA_KEY, "x").unwrap();
    f.core.refresh_due_achievements().await;
    assert_eq!(asked(&src), ["1", "2"]);
}

#[tokio::test]
async fn failed_fetch_is_tried_again_and_offline_pass_does_not_count() {
    let mut f = fixture();
    add_game(&f, "1", "C:/G/one");
    add_game(&f, "2", "C:/G/two");
    let offline = fake_source(vec![("1", None), ("2", None)]);
    f.core.set_achievement_sources(vec![offline.clone()]);
    f.core.refresh_due_achievements().await;
    asked(&offline);
    // Ninguém respondeu: a próxima ainda é completa.
    let half = fake_source(vec![("1", Some(ach_set("A", None))), ("2", None)]);
    f.core.set_achievement_sources(vec![half.clone()]);
    f.core.refresh_due_achievements().await;
    assert_eq!(asked(&half), ["1", "2"]);
    // Só o que falhou volta.
    f.core.refresh_due_achievements().await;
    assert_eq!(asked(&half), ["2"]);
}

#[test]
fn achievements_of_unknown_game_is_not_found() {
    let f = fixture();
    assert_eq!(code(f.core.achievements(99)), "not_found");
}

// --- Capturas ---

use crate::captures::{Capture, CaptureKind, CaptureOrigin};
use crate::sys::thumbs::FakeThumbnailer;

/// Conta Steam 10 (SteamID64 = base + 10).
const LOGINUSERS: &str = r#""users" { "76561197960265738" { "MostRecent" "1" } }"#;

struct CapFixture {
    f: Fixture,
    thumbs: Arc<FakeThumbnailer>,
    /// Pasta do Game Bar (`{Vídeos}\Captures`).
    gamebar: PathBuf,
    prisma: PathBuf,
    steam: PathBuf,
}

fn cap_fixture() -> CapFixture {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().to_path_buf();
    let steam = root.join("steam");
    std::fs::create_dir_all(steam.join("config")).unwrap();
    std::fs::write(steam.join("config").join("loginusers.vdf"), LOGINUSERS).unwrap();
    let videos = root.join("videos");
    let gamebar = videos.join("Captures");
    std::fs::create_dir_all(&gamebar).unwrap();
    let prisma = root.join("prisma");
    std::fs::create_dir_all(&prisma).unwrap();

    let clock = Arc::new(FakeClock::new(1_000_000));
    let shell = Arc::new(RecordingShell::new());
    let procs = Arc::new(FakeProcesses::new());
    let events = Arc::new(Mutex::new(Vec::new()));
    let e = events.clone();
    let sink: EventSink = Arc::new(move |ev| e.lock().unwrap().push(ev));
    let thumbs = Arc::new(FakeThumbnailer::new());
    let mut deps = deps_with(&clock, shell.clone(), &procs, root.join("epic"));
    deps.registry = Arc::new(FakeRegistry::default().with(
        Hive::CurrentUser,
        r"Software\Valve\Steam",
        "SteamPath",
        &steam.to_string_lossy(),
    ));
    deps.thumbnailer = thumbs.clone();
    deps.videos_dir = Some(videos);
    let core = Core::with_deps(paths(&root), sink, deps).unwrap();
    let dirs = serde_json::json!({ "shots": prisma, "replays": prisma });
    core.set_setting("prisma.capture_dirs", &dirs.to_string())
        .unwrap();
    CapFixture {
        f: Fixture {
            dir,
            core,
            clock,
            shell,
            procs,
            events,
            log: Default::default(),
        },
        thumbs,
        gamebar,
        prisma,
        steam,
    }
}

fn put(dir: &Path, name: &str, mtime: i64, bytes: &[u8]) -> PathBuf {
    use std::time::{Duration, SystemTime};
    let p = dir.join(name);
    std::fs::write(&p, bytes).unwrap();
    let f = std::fs::File::options().write(true).open(&p).unwrap();
    f.set_modified(SystemTime::UNIX_EPOCH + Duration::from_secs(mtime as u64))
        .unwrap();
    p
}

fn session(f: &Fixture, game: i64, start: i64, end: i64) {
    let s = Sessions::open(&f.core.db, game, start).unwrap();
    Sessions::close(&f.core.db, s, end).unwrap();
}

/// mp4 mínimo: `moov` com um `mvhd` versão 0 de `secs` segundos (escala 1000).
fn tiny_mp4(secs: u32) -> Vec<u8> {
    let mut mvhd = vec![0, 0, 0, 28];
    mvhd.extend_from_slice(b"mvhd");
    mvhd.extend_from_slice(&[0; 12]); // versão/flags, criação, modificação
    mvhd.extend_from_slice(&1000u32.to_be_bytes());
    mvhd.extend_from_slice(&(secs * 1000).to_be_bytes());
    let mut moov = 36u32.to_be_bytes().to_vec();
    moov.extend_from_slice(b"moov");
    moov.extend(mvhd);
    moov
}

fn captures_updated(f: &Fixture) -> Vec<i64> {
    f.events
        .lock()
        .unwrap()
        .iter()
        .filter_map(|e| match e {
            CoreEvent::CapturesUpdated { game_id } => Some(*game_id),
            _ => None,
        })
        .collect()
}

fn names(caps: &[Capture]) -> Vec<String> {
    caps.iter()
        .map(|c| {
            c.path
                .as_ref()
                .unwrap()
                .file_name()
                .unwrap()
                .to_string_lossy()
                .into_owned()
        })
        .collect()
}

#[test]
fn captures_link_gamebar_file_inside_session() {
    let c = cap_fixture();
    let id = add_game(&c.f, "1", "C:/G/one");
    session(&c.f, id, 10_000, 10_500);
    put(&c.gamebar, "in.png", 10_100, b"x");
    put(&c.gamebar, "clip.mp4", 10_200, &tiny_mp4(5));
    put(&c.prisma, "p.jpg", 10_300, b"x");
    let caps = c.f.core.captures(id).unwrap();
    assert_eq!(names(&caps), ["p.jpg", "clip.mp4", "in.png"]);
    assert_eq!(caps[0].origin, CaptureOrigin::Prisma);
    assert_eq!(caps[1].origin, CaptureOrigin::GameBar);
    assert_eq!(caps[1].kind, CaptureKind::Video);
    assert_eq!(caps[1].duration_secs, Some(5));
    assert_eq!(caps[2].kind, CaptureKind::Image);
    assert_eq!(caps[2].duration_secs, None);
    assert_eq!(caps[2].taken_at, Some(10_100));
    assert!(caps.iter().all(|c| c.thumb_path.is_none()));
}

/// Jogo agrupado jogado por outra loja: as capturas da sessão dela aparecem na entrada principal.
#[test]
fn captures_of_a_grouped_game_follow_the_sessions_of_every_store() {
    let c = cap_fixture();
    let main = add_game(&c.f, "1", "C:/G/one");
    let member = add_game(&c.f, "2", "C:/G/two");
    c.f.core
        .db
        .with(|db| db.execute("UPDATE games SET group_id = ?1 WHERE id = ?2", [main, member]))
        .unwrap();
    session(&c.f, member, 10_000, 10_500);
    put(&c.gamebar, "loja2.png", 10_100, b"x");
    assert_eq!(names(&c.f.core.captures(main).unwrap()), ["loja2.png"]);
}

#[test]
fn captures_from_extra_folder_follow_sessions_and_repeat_once() {
    let c = cap_fixture();
    let id = add_game(&c.f, "1", "C:/G/one");
    session(&c.f, id, 10_000, 10_500);
    let extra = c.f.dir.path().join("minhas");
    std::fs::create_dir_all(&extra).unwrap();
    put(&extra, "dentro.png", 10_100, b"x");
    put(&extra, "fora.png", 20_000, b"x");
    c.f.core
        .set_setting("captures.extra_dir", &extra.to_string_lossy())
        .unwrap();
    let caps = c.f.core.captures(id).unwrap();
    assert_eq!(names(&caps), ["dentro.png"]);
    assert_eq!(caps[0].origin, CaptureOrigin::Folder);

    // A mesma pasta do Game Bar escolhida de novo entra uma vez só, como Game Bar.
    put(&c.gamebar, "gb.png", 10_200, b"x");
    c.f.core
        .set_setting("captures.extra_dir", &c.gamebar.to_string_lossy())
        .unwrap();
    let caps = c.f.core.captures(id).unwrap();
    assert_eq!(names(&caps), ["gb.png"]);
    assert_eq!(caps[0].origin, CaptureOrigin::GameBar);

    // Vazio = nenhuma pasta extra.
    c.f.core.set_setting("captures.extra_dir", "").unwrap();
    assert_eq!(names(&c.f.core.captures(id).unwrap()), ["gb.png"]);
}

#[test]
fn organize_captures_files_the_last_session_into_the_game_folder() {
    let c = cap_fixture();
    c.f.core.set_setting("lang", "pt-BR").unwrap();
    let id = add_game(&c.f, "1", "C:/G/one");
    let other = add_game(&c.f, "2", "C:/G/two");
    session(&c.f, id, 5_000, 5_500);
    session(&c.f, id, 10_000, 10_500);
    session(&c.f, other, 10_400, 10_450);
    let old = put(&c.prisma, "Prisma_old.png", 5_100, b"x");
    put(&c.prisma, "Prisma_shot.png", 10_100, b"x");
    put(&c.prisma, "Prisma_clip.mp4", 10_200, &tiny_mp4(5));
    let both = put(&c.prisma, "Prisma_both.png", 10_420, b"x");
    let theirs = put(&c.prisma, "outro.png", 10_300, b"x");
    let bar = put(&c.gamebar, "Prisma_bar.png", 10_300, b"x");

    assert_eq!(c.f.core.organize_captures(id), 2);

    let folder = c.prisma.join(captures::folders::safe_name(&c.f.core.game(id).unwrap().name));
    assert!(folder.join("Fotos").join("Prisma_shot.png").is_file());
    assert!(folder.join("Vídeos").join("Prisma_clip.mp4").is_file());
    // Antigas, de outro jogo aberto junto, de outro programa e fora da pasta do Prisma: ficam.
    assert!(old.is_file() && both.is_file() && theirs.is_file() && bar.is_file());
    assert_eq!(captures_updated(&c.f), [id]);
    // Novas e antigas continuam na tela do jogo.
    assert_eq!(
        names(&c.f.core.captures(id).unwrap()),
        [
            "Prisma_both.png",
            "outro.png",
            "Prisma_bar.png",
            "Prisma_clip.mp4",
            "Prisma_shot.png",
            "Prisma_old.png"
        ]
    );
    // De novo: nada a mover.
    assert_eq!(c.f.core.organize_captures(id), 0);

    // Em inglês os nomes mudam, e o que já foi guardado em português continua listado.
    c.f.core.set_setting("lang", "en").unwrap();
    session(&c.f, id, 20_000, 20_500);
    put(&c.prisma, "Prisma_en.png", 20_100, b"x");
    assert_eq!(c.f.core.organize_captures(id), 1);
    assert!(folder.join("Screenshots").join("Prisma_en.png").is_file());
    assert_eq!(c.f.core.captures(id).unwrap().len(), 7);

    // Guardada na pasta de um jogo, não aparece no que abriu logo depois (dentro da folga).
    session(&c.f, id, 30_000, 30_500);
    session(&c.f, other, 30_540, 30_900);
    put(&c.prisma, "Prisma_slack.png", 30_520, b"x");
    assert_eq!(c.f.core.organize_captures(id), 1);
    assert!(names(&c.f.core.captures(id).unwrap()).contains(&"Prisma_slack.png".to_string()));
    assert!(!names(&c.f.core.captures(other).unwrap()).contains(&"Prisma_slack.png".to_string()));

    // Na pasta extra, subpasta "Fotos" é de outro programa: não entra.
    let extra = c.f.dir.path().join("extra");
    let phone = extra.join("Celular").join("Fotos");
    std::fs::create_dir_all(&phone).unwrap();
    put(&phone, "celular.png", 10_100, b"x");
    c.f.core
        .set_setting("captures.extra_dir", &extra.to_string_lossy())
        .unwrap();
    assert_eq!(c.f.core.captures(id).unwrap().len(), 8);
}

#[test]
fn captures_ignore_file_outside_sessions() {
    let c = cap_fixture();
    let id = add_game(&c.f, "1", "C:/G/one");
    let other = add_game(&c.f, "2", "C:/G/two");
    put(&c.gamebar, "late.png", 20_000, b"x");
    put(&c.prisma, "early.png", 9_000, b"x");
    // Sem sessão nenhuma, nada é ligado.
    assert!(c.f.core.captures(id).unwrap().is_empty());
    session(&c.f, id, 10_000, 10_500);
    // Sessão de outro jogo não liga arquivo a este.
    session(&c.f, other, 19_990, 20_010);
    assert!(c.f.core.captures(id).unwrap().is_empty());
    assert_eq!(names(&c.f.core.captures(other).unwrap()), ["late.png"]);
    assert_eq!(code(c.f.core.captures(99)), "not_found");
}

#[test]
fn steam_captures_need_no_session() {
    let c = cap_fixture();
    let id = add_game(&c.f, "1", "C:/G/one");
    let shots = captures::scan::steam_dir(&c.steam, 10, "1");
    std::fs::create_dir_all(&shots).unwrap();
    put(&shots, "s.jpg", 5, b"x");
    let caps = c.f.core.captures(id).unwrap();
    assert_eq!(names(&caps), ["s.jpg"]);
    assert_eq!(caps[0].origin, CaptureOrigin::Steam);
}

#[tokio::test]
async fn prepare_makes_at_most_24_thumbs_newest_first() {
    let c = cap_fixture();
    let id = add_game(&c.f, "1", "C:/G/one");
    session(&c.f, id, 10_000, 11_000);
    let files: Vec<PathBuf> = (0..30)
        .map(|i| put(&c.gamebar, &format!("s{i:02}.png"), 10_000 + i, b"x"))
        .collect();
    assert_eq!(c.f.core.prepare_captures(id).await, 24);
    let newest: Vec<PathBuf> = files.iter().rev().take(24).cloned().collect();
    assert_eq!(c.thumbs.calls(), newest);
    assert_eq!(captures_updated(&c.f), vec![id]);

    let caps = c.f.core.captures(id).unwrap();
    for cap in &caps[..24] {
        let thumb = cap.thumb_path.as_ref().expect("thumb");
        assert!(thumb.is_file());
        let name = thumb.file_name().unwrap().to_string_lossy();
        assert!(name.starts_with("cap-") && name.ends_with(".jpg"), "{name}");
    }
    assert!(caps[24..].iter().all(|c| c.thumb_path.is_none()));

    // A próxima rodada faz só as 6 que faltam; depois, nada (e nenhum evento).
    assert_eq!(c.f.core.prepare_captures(id).await, 6);
    assert_eq!(c.f.core.prepare_captures(id).await, 0);
    assert_eq!(c.thumbs.calls().len(), 30);
    assert_eq!(captures_updated(&c.f), vec![id, id]);
}

#[tokio::test]
async fn prepare_downloads_official_shots() {
    use wiremock::matchers::{method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/shots/a.png"))
        .respond_with(ResponseTemplate::new(200).set_body_bytes(three_color_png()))
        .mount(&server)
        .await;
    let c = cap_fixture();
    let id = add_game(&c.f, "1", "C:/G/one");
    let urls: Vec<String> = (0..13)
        .map(|i| format!("{}/shots/a.png?n={i}", server.uri()))
        .collect();
    media::ScreenshotStore::replace(&c.f.core.db, id, "igdb", &urls).unwrap();

    assert_eq!(c.f.core.prepare_captures(id).await, 12);
    assert_eq!(captures_updated(&c.f), vec![id]);
    let caps = c.f.core.captures(id).unwrap();
    assert_eq!(caps.len(), 13);
    assert!(caps.iter().all(|c| c.origin == CaptureOrigin::Official));
    for cap in &caps[..12] {
        let shot = cap.path.as_ref().expect("shot");
        assert!(shot.is_file());
        let name = shot.file_name().unwrap().to_string_lossy();
        assert!(
            name.starts_with("shot-") && name.ends_with(".png"),
            "{name}"
        );
        let thumb = cap.thumb_path.as_ref().expect("thumb");
        assert_eq!(image::image_dimensions(thumb).unwrap().0, 320);
    }
    assert_eq!(caps[12].path, None);
    // Capturas oficiais não passam pelo Thumbnailer do Windows.
    assert!(c.thumbs.calls().is_empty());
    // A que faltou sai na rodada seguinte.
    assert_eq!(c.f.core.prepare_captures(id).await, 1);
}

#[tokio::test]
async fn thumbnail_failure_is_skipped() {
    let c = cap_fixture();
    let id = add_game(&c.f, "1", "C:/G/one");
    session(&c.f, id, 10_000, 11_000);
    let fail = put(&c.gamebar, "fail.png", 10_200, b"x");
    let ok = put(&c.gamebar, "ok.png", 10_100, b"x");
    assert_eq!(c.f.core.prepare_captures(id).await, 1);
    assert_eq!(c.thumbs.calls(), vec![fail, ok]);
    let caps = c.f.core.captures(id).unwrap();
    assert_eq!(names(&caps), ["fail.png", "ok.png"]);
    assert_eq!(caps[0].thumb_path, None);
    assert!(caps[1].thumb_path.is_some());
}

#[test]
fn open_capture_rejects_unknown_path() {
    let c = cap_fixture();
    let id = add_game(&c.f, "1", "C:/G/one");
    session(&c.f, id, 10_000, 10_500);
    put(&c.gamebar, "in.png", 10_100, b"x");
    let outside = put(&c.gamebar, "fora.png", 30_000, b"x");
    let exe = c.f.dir.path().join("evil.exe");
    assert_eq!(
        code(c.f.core.open_capture(id, &outside)),
        "invalid_argument"
    );
    assert_eq!(code(c.f.core.open_capture(id, &exe)), "invalid_argument");
    assert_eq!(
        code(c.f.core.open_capture(99, &c.gamebar.join("in.png"))),
        "not_found"
    );
    assert!(c.f.shell.calls().is_empty());
}

#[test]
fn open_capture_opens_listed_path() {
    let c = cap_fixture();
    let id = add_game(&c.f, "1", "C:/G/one");
    session(&c.f, id, 10_000, 10_500);
    let p = put(&c.gamebar, "in.png", 10_100, b"x");
    c.f.core.open_capture(id, &p).unwrap();
    let listed = p.to_string_lossy().into_owned();
    assert_eq!(c.f.shell.calls(), vec![ShellCall::Uri(listed.clone())]);
    // No Windows, maiúsculas e barras normais não importam; abre o caminho da lista.
    #[cfg(windows)]
    {
        let variant = PathBuf::from(listed.to_uppercase().replace('\\', "/"));
        c.f.core.open_capture(id, &variant).unwrap();
        assert_eq!(c.f.shell.calls().len(), 2);
        assert_eq!(c.f.shell.calls()[1], ShellCall::Uri(listed));
    }
}

#[test]
fn url_ext_only_allows_image_extensions() {
    assert_eq!(url_ext("https://h.com"), "jpg");
    assert_eq!(url_ext("https://h/x.exe"), "jpg");
    assert_eq!(url_ext("https://h/a/b.PNG?x=1"), "png");
    assert_eq!(url_ext("https://h/a/b.webp#f"), "webp");
    assert_eq!(url_ext("https://h/a.gif/b"), "jpg");
    assert_eq!(url_ext("https://h/a/b.JpEg"), "jpeg");
    assert_eq!(url_ext("não é url.png"), "jpg");
}

#[test]
fn open_capture_refuses_listed_file_with_bad_extension() {
    let c = cap_fixture();
    let id = add_game(&c.f, "1", "C:/G/one");
    let urls = vec!["http://127.0.0.1:9/a.png".to_string()];
    media::ScreenshotStore::replace(&c.f.core.db, id, "igdb", &urls).unwrap();
    let exe = c.f.dir.path().join("shot-evil.exe");
    std::fs::write(&exe, b"MZ").unwrap();
    media::ScreenshotStore::set_files(&c.f.core.db, id, "igdb", 0, &exe, None).unwrap();
    // Está na lista, mas a extensão não é de captura: recusado sem chamar o Shell.
    assert_eq!(
        c.f.core.captures(id).unwrap()[0].path.as_deref(),
        Some(exe.as_path())
    );
    assert_eq!(code(c.f.core.open_capture(id, &exe)), "invalid_argument");
    assert!(c.f.shell.calls().is_empty());
}

#[tokio::test]
async fn failed_thumbnails_are_bounded_and_remembered() {
    let c = cap_fixture();
    let id = add_game(&c.f, "1", "C:/G/one");
    session(&c.f, id, 10_000, 11_000);
    let files: Vec<PathBuf> = (0..30)
        .map(|i| put(&c.gamebar, &format!("fail{i:02}.png"), 10_000 + i, b"x"))
        .collect();
    let newest_first: Vec<PathBuf> = files.iter().rev().cloned().collect();
    // No máximo 24 tentativas por chamada, mesmo sem nenhum acerto.
    assert_eq!(c.f.core.prepare_captures(id).await, 0);
    assert_eq!(c.thumbs.calls(), newest_first[..24]);
    // As que falharam não voltam; a próxima chamada segue para as 6 restantes.
    assert_eq!(c.f.core.prepare_captures(id).await, 0);
    assert_eq!(c.thumbs.calls(), newest_first);
    assert_eq!(c.f.core.prepare_captures(id).await, 0);
    assert_eq!(c.thumbs.calls().len(), 30);
    assert!(captures_updated(&c.f).is_empty());
}

#[tokio::test]
async fn failed_official_download_is_not_retried() {
    use wiremock::matchers::{method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/shots/a.png"))
        .respond_with(ResponseTemplate::new(200).set_body_bytes(three_color_png()))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/shots/bad.png"))
        .respond_with(ResponseTemplate::new(404))
        .mount(&server)
        .await;
    let c = cap_fixture();
    let id = add_game(&c.f, "1", "C:/G/one");
    let urls = vec![
        format!("{}/shots/bad.png", server.uri()),
        format!("{}/shots/a.png", server.uri()),
    ];
    media::ScreenshotStore::replace(&c.f.core.db, id, "igdb", &urls).unwrap();
    let bad_requests = || async {
        server
            .received_requests()
            .await
            .unwrap()
            .iter()
            .filter(|r| r.url.path() == "/shots/bad.png")
            .count()
    };
    assert_eq!(c.f.core.prepare_captures(id).await, 1);
    assert_eq!(bad_requests().await, 1);
    assert_eq!(c.f.core.prepare_captures(id).await, 0);
    assert_eq!(bad_requests().await, 1);
    let caps = c.f.core.captures(id).unwrap();
    assert_eq!(caps[0].path, None);
    assert!(caps[1].thumb_path.is_some());
}

#[tokio::test]
async fn downloaded_shot_without_thumb_gets_one_later() {
    let c = cap_fixture();
    let id = add_game(&c.f, "1", "C:/G/one");
    let urls = vec![
        "http://127.0.0.1:9/a.png".to_string(),
        "http://127.0.0.1:9/b.png".to_string(),
    ];
    media::ScreenshotStore::replace(&c.f.core.db, id, "igdb", &urls).unwrap();
    // Arquivos já baixados, sem miniatura: um legível, um que não é imagem.
    let good = c.f.dir.path().join("shot-good.png");
    std::fs::write(&good, three_color_png()).unwrap();
    let bad = c.f.dir.path().join("shot-bad.png");
    std::fs::write(&bad, b"not an image").unwrap();
    let db = &c.f.core.db;
    media::ScreenshotStore::set_files(db, id, "igdb", 0, &good, None).unwrap();
    media::ScreenshotStore::set_files(db, id, "igdb", 1, &bad, None).unwrap();

    assert_eq!(c.f.core.prepare_captures(id).await, 1);
    assert_eq!(captures_updated(&c.f), vec![id]);
    let caps = c.f.core.captures(id).unwrap();
    let thumb = caps[0].thumb_path.as_ref().expect("thumb");
    assert_eq!(image::image_dimensions(thumb).unwrap().0, 320);
    assert_eq!(caps[1].thumb_path, None);
    // A que não tem miniatura possível fica lembrada: nada a fazer, nenhum evento novo.
    assert_eq!(c.f.core.prepare_captures(id).await, 0);
    assert_eq!(captures_updated(&c.f), vec![id]);
}

// --- Pastas do Prisma ---

#[test]
fn prisma_dirs_from_cache_when_disconnected() {
    let f = fixture();
    let dirs = serde_json::json!({ "shots": r"C:\Shots", "replays": r"D:\Replays" });
    f.core
        .set_setting("prisma.capture_dirs", &dirs.to_string())
        .unwrap();
    assert_eq!(
        f.core.prisma_capture_dirs(),
        vec![PathBuf::from(r"C:\Shots"), PathBuf::from(r"D:\Replays")]
    );
}

#[test]
fn prisma_dirs_cache_with_one_folder_is_distinct() {
    let f = fixture();
    let dirs = serde_json::json!({ "shots": r"C:\Prisma", "replays": r"C:\Prisma" });
    f.core
        .set_setting("prisma.capture_dirs", &dirs.to_string())
        .unwrap();
    assert_eq!(
        f.core.prisma_capture_dirs(),
        vec![PathBuf::from(r"C:\Prisma")]
    );
}

#[test]
fn prisma_dirs_default_without_cache() {
    let f = fixture();
    let home = std::env::var_os("USERPROFILE").expect("USERPROFILE");
    assert_eq!(
        f.core.prisma_capture_dirs(),
        vec![PathBuf::from(home).join("Videos").join("Prisma")]
    );
}

#[cfg(windows)]
#[test]
fn prisma_dirs_from_bridge_are_cached() {
    use std::time::{Duration, Instant};
    let name = format!(r"\\.\pipe\prisma-link-test-corecap-{}", std::process::id());
    let n = name.clone();
    std::thread::spawn(move || {
        let info = prisma_link::ServerInfo {
            app_version: "0.15.0".into(),
            caps: vec!["capture_dirs".into()],
        };
        let _ = prisma_link::serve(&n, info, |req| match req {
            prisma_link::Request::CaptureDirs => Some(prisma_link::Reply::CaptureDirs {
                shots: r"C:\Shots".into(),
                replays: r"D:\Replays".into(),
            }),
            _ => None,
        });
    });
    let dir = tempfile::tempdir().unwrap();
    let clock = Arc::new(FakeClock::new(1_000));
    let procs = Arc::new(FakeProcesses::new());
    let mut deps = deps_with(
        &clock,
        Arc::new(RecordingShell::new()),
        &procs,
        dir.path().join("epic"),
    );
    deps.prisma_pipe = Some(name);
    let core = Core::with_deps(paths(dir.path()), Arc::new(|_| {}), deps).unwrap();
    // Um valor velho em cache: a resposta do Prisma tem de vencê-lo e substituí-lo.
    core.set_setting(
        "prisma.capture_dirs",
        r#"{"shots":"C:\\Old","replays":"C:\\Old"}"#,
    )
    .unwrap();
    let start = Instant::now();
    while !core.prisma_status().connected {
        assert!(start.elapsed() < Duration::from_secs(5), "sem conexão");
        std::thread::sleep(Duration::from_millis(10));
    }
    assert_eq!(
        core.prisma_capture_dirs(),
        vec![PathBuf::from(r"C:\Shots"), PathBuf::from(r"D:\Replays")]
    );
    let saved: serde_json::Value =
        serde_json::from_str(&core.get_setting("prisma.capture_dirs").unwrap().unwrap()).unwrap();
    assert_eq!(
        saved,
        serde_json::json!({ "shots": r"C:\Shots", "replays": r"D:\Replays" })
    );
}

#[cfg(windows)]
#[test]
fn prisma_dirs_silent_bridge_falls_back_to_cache() {
    use std::time::{Duration, Instant};
    let name = format!(
        r"\\.\pipe\prisma-link-test-coresilent-{}",
        std::process::id()
    );
    let n = name.clone();
    std::thread::spawn(move || {
        let info = prisma_link::ServerInfo {
            app_version: "0.15.0".into(),
            caps: vec!["capture_dirs".into()],
        };
        // Anuncia `capture_dirs` e nunca responde.
        let _ = prisma_link::serve(&n, info, |_| None);
    });
    let f = fixture();
    let mut core = f.core;
    let sink: EventSink = Arc::new(|_| {});
    core.prisma = Some(PrismaBridge::start_with_capture_timeout(
        name,
        Duration::from_millis(50),
        Duration::from_millis(300),
        sink,
    ));
    let cached = serde_json::json!({ "shots": r"C:\Shots", "replays": r"D:\Replays" }).to_string();
    core.set_setting("prisma.capture_dirs", &cached).unwrap();
    let start = Instant::now();
    while !core.prisma_status().connected {
        assert!(start.elapsed() < Duration::from_secs(5), "sem conexão");
        std::thread::sleep(Duration::from_millis(10));
    }
    assert_eq!(
        core.prisma_capture_dirs(),
        vec![PathBuf::from(r"C:\Shots"), PathBuf::from(r"D:\Replays")]
    );
    assert_eq!(
        core.get_setting("prisma.capture_dirs").unwrap().as_deref(),
        Some(cached.as_str()),
        "falha não pode sobrescrever o cache"
    );
}

// --- Miniaturas da lista e prévia de captura ---

fn save_art(f: &Fixture, id: i64, kind: ArtKind, provider: &str, name: &str, thumb: bool) {
    let stored = media::StoredMedia {
        path: PathBuf::from(format!("C:/m/{id}/{name}.png")),
        thumb_path: thumb.then(|| PathBuf::from(format!("C:/m/{id}/thumb-{name}.jpg"))),
        hash: name.into(),
        palette: None,
    };
    MediaStore::save(&f.core.db, id, kind, provider, &stored).unwrap();
}

#[test]
fn list_games_carries_thumbs() {
    let f = fixture();
    let a = add_game(&f, "1", "C:/G/one");
    let b = add_game(&f, "2", "C:/G/two");
    let c = add_game(&f, "3", "C:/G/three");
    save_art(&f, a, ArtKind::Cover, "steam_local", "ca", true);
    save_art(&f, a, ArtKind::Icon, "steam_local", "ia", false);
    // Dois provedores de capa e de ícone no jogo b; o override escolhe o igdb.
    save_art(&f, b, ArtKind::Cover, "steam_local", "cb1", true);
    save_art(&f, b, ArtKind::Cover, "igdb", "cb2", true);
    save_art(&f, b, ArtKind::Icon, "steam_local", "ib1", true);
    save_art(&f, b, ArtKind::Icon, "igdb", "ib2", true);
    f.core.set_override(b, "pref.art", Some("igdb")).unwrap();

    let games = f.core.list_games().unwrap();
    let of = |id: i64| games.iter().find(|g| g.game.id == id).unwrap();
    assert_eq!(
        of(a).cover_thumb,
        Some(PathBuf::from(format!("C:/m/{a}/thumb-ca.jpg")))
    );
    // Ícone sem miniatura: o próprio arquivo.
    assert_eq!(
        of(a).icon_thumb,
        Some(PathBuf::from(format!("C:/m/{a}/ia.png")))
    );
    assert_eq!(
        of(b).cover_thumb,
        Some(PathBuf::from(format!("C:/m/{b}/thumb-cb2.jpg")))
    );
    assert_eq!(
        of(b).icon_thumb,
        Some(PathBuf::from(format!("C:/m/{b}/thumb-ib2.jpg")))
    );
    assert_eq!(of(c).cover_thumb, None);
    assert_eq!(of(c).icon_thumb, None);
    assert_eq!(of(c).banner_thumb, None);
    // Banner: miniatura quando há, senão o próprio arquivo; capa e ícone não se misturam.
    save_art(&f, c, ArtKind::Banner, "steamgriddb", "bc", false);
    let games = f.core.list_games().unwrap();
    let c_row = games.iter().find(|g| g.game.id == c).unwrap();
    assert_eq!(c_row.banner_thumb, Some(PathBuf::from(format!("C:/m/{c}/bc.png"))));
    assert_eq!((c_row.cover_thumb.as_ref(), c_row.icon_thumb.as_ref()), (None, None));

    let v = serde_json::to_value(of(a)).unwrap();
    assert_eq!(v["name"], "Game 1");
    assert_eq!(v["coverThumb"], format!("C:/m/{a}/thumb-ca.jpg"));
    assert!(serde_json::to_value(of(c)).unwrap()["coverThumb"].is_null());
}

#[test]
fn capture_preview_rejects_unlisted_path() {
    let c = cap_fixture();
    let id = add_game(&c.f, "1", "C:/G/one");
    session(&c.f, id, 10_000, 10_500);
    put(&c.gamebar, "in.png", 10_100, b"x");
    let outside = put(&c.gamebar, "fora.png", 30_000, b"x");
    let exe = c.f.dir.path().join("evil.exe");
    assert_eq!(
        code(c.f.core.capture_preview(id, &outside)),
        "invalid_argument"
    );
    assert_eq!(code(c.f.core.capture_preview(id, &exe)), "invalid_argument");
    assert_eq!(
        code(c.f.core.capture_preview(99, &c.gamebar.join("in.png"))),
        "not_found"
    );
    assert!(c.thumbs.calls().is_empty());
}

#[test]
fn capture_preview_is_cached() {
    let c = cap_fixture();
    let id = add_game(&c.f, "1", "C:/G/one");
    session(&c.f, id, 10_000, 10_500);
    let p = put(&c.gamebar, "in.png", 10_100, b"x");
    let first = c.f.core.capture_preview(id, &p).unwrap();
    assert!(first.is_file());
    assert_eq!(
        first.parent().unwrap().file_name().unwrap(),
        "previews",
        "{}",
        first.display()
    );
    let second = c.f.core.capture_preview(id, &p).unwrap();
    assert_eq!(first, second);
    assert_eq!(c.thumbs.calls(), vec![p]);
}

#[test]
fn prisma_exe_candidates_biggest_first_and_set_checks_the_list() {
    let f = fixture();
    let install = f.dir.path().join("Jogo");
    std::fs::create_dir_all(install.join("bin")).unwrap();
    std::fs::write(install.join("bin").join("Jogo.exe"), vec![0u8; 4096]).unwrap();
    std::fs::write(install.join("Launcher.exe"), b"x").unwrap();
    std::fs::write(install.join("unins000.exe"), vec![0u8; 9000]).unwrap();
    let id = add_game(&f, "77", &install.to_string_lossy());
    let c = f.core.prisma_exe_candidates(id).unwrap();
    let names: Vec<_> = c.iter().map(|p| Path::new(p).file_name().unwrap().to_owned()).collect();
    assert_eq!(names, ["Jogo.exe", "Launcher.exe"]);
    assert_eq!(code(f.core.prisma_set_exe(id, r"C:\outro.exe")), "invalid_argument");
    assert_eq!(
        code(f.core.prisma_set_exe(id, &install.join("unins000.exe").to_string_lossy())),
        "invalid_argument"
    );
    let extra = f.dir.path().join("OutroReal.exe");
    std::fs::write(&extra, b"real").unwrap();
    f.core.prisma_set_exe(id, &extra.to_string_lossy()).unwrap();
    f.core.prisma_set_exe(id, &c[0]).unwrap();
    assert_eq!(f.core.game_exe(id).unwrap().as_deref(), Some(c[0].as_str()));
    assert!(f.events.lock().unwrap().contains(&CoreEvent::PrismaOptionsChanged { game_id: id }));
}

#[test]
fn game_exe_ignores_a_stored_helper() {
    let f = fixture();
    let id = add_game(&f, "78", r"K:\Jogos\Castlevania");
    let key = launch::exe_key(id);
    crate::library::Settings::set(&f.core.db, &key, r"K:\Jogos\Castlevania\UnityCrashHandler64.exe").unwrap();
    // O ajudante do Unity guardado antes vale como desconhecido: o atalho é da Steam, não há exe.
    assert_eq!(f.core.game_exe(id).unwrap(), None);
    let game = r"K:\Jogos\Castlevania\Castlevania.exe";
    crate::library::Settings::set(&f.core.db, &key, game).unwrap();
    assert_eq!(f.core.game_exe(id).unwrap().as_deref(), Some(game));
}

#[test]
fn game_exe_and_candidates_prioritize_store_default_exe_for_epic_xbox_steam_and_fallback() {
    use crate::sys::registry::Hive;

    let dir = tempfile::tempdir().unwrap();
    let steam_root = dir.path().join("Steam");
    let epic_dir = dir.path().join("EpicManifests");
    std::fs::create_dir_all(steam_root.join("appcache")).unwrap();
    std::fs::create_dir_all(&epic_dir).unwrap();

    // Epic: LaunchExecutable menor que Launcher.exe e com UnityCrashHandler64.exe na pasta.
    let epic_install = dir.path().join("Games").join("Celeste");
    std::fs::create_dir_all(epic_install.join("Bin")).unwrap();
    let epic_exe = epic_install.join("Bin").join("Celeste.exe");
    std::fs::write(&epic_exe, b"sm").unwrap();
    std::fs::write(epic_install.join("BigLauncher.exe"), vec![0u8; 8192]).unwrap();
    std::fs::write(epic_install.join("UnityCrashHandler64.exe"), vec![0u8; 4096]).unwrap();
    std::fs::write(
        epic_dir.join("celeste.item"),
        format!(
            r#"{{"AppName":"Sugar","DisplayName":"Celeste","InstallLocation":{},"LaunchExecutable":"Bin/Celeste.exe"}}"#,
            serde_json::to_string(&epic_install.to_string_lossy()).unwrap()
        ),
    )
    .unwrap();

    // Xbox: Executable Name em MicrosoftGame.config menor que Launcher.exe.
    let xbox_install = dir.path().join("XboxGames").join("Halo").join("Content");
    std::fs::create_dir_all(&xbox_install).unwrap();
    let xbox_exe = xbox_install.join("Halo.exe");
    std::fs::write(&xbox_exe, b"sm").unwrap();
    std::fs::write(xbox_install.join("BigLauncher.exe"), vec![0u8; 8192]).unwrap();
    std::fs::write(
        xbox_install.join(sources::xbox::GAME_CONFIG),
        r#"<Game configVersion="1"><ExecutableList><Executable Name="Halo.exe" Id="Game" /></ExecutableList></Game>"#,
    )
    .unwrap();

    // Steam: appinfo.vdf (v28) com config/launch/0 (config) e config/launch/1 (default).
    let steam_install = dir.path().join("SteamGames").join("Hades");
    std::fs::create_dir_all(steam_install.join("x64")).unwrap();
    let steam_exe = steam_install.join("x64").join("Hades.exe");
    std::fs::write(&steam_exe, b"sm").unwrap();
    std::fs::write(steam_install.join("BigLauncher.exe"), vec![0u8; 8192]).unwrap();
    std::fs::write(steam_install.join("Config.exe"), vec![0u8; 4096]).unwrap();
    let mut kv = Vec::new();
    let push_cstr = |buf: &mut Vec<u8>, s: &str| {
        buf.extend_from_slice(s.as_bytes());
        buf.push(0);
    };
    kv.push(0x00); push_cstr(&mut kv, "appinfo");
    kv.push(0x00); push_cstr(&mut kv, "config");
    kv.push(0x00); push_cstr(&mut kv, "launch");
    kv.push(0x00); push_cstr(&mut kv, "0");
    kv.push(0x01); push_cstr(&mut kv, "executable"); push_cstr(&mut kv, "Config.exe");
    kv.push(0x01); push_cstr(&mut kv, "type"); push_cstr(&mut kv, "config");
    kv.push(0x08);
    kv.push(0x00); push_cstr(&mut kv, "1");
    kv.push(0x01); push_cstr(&mut kv, "executable"); push_cstr(&mut kv, "x64/Hades.exe");
    kv.push(0x01); push_cstr(&mut kv, "type"); push_cstr(&mut kv, "default");
    kv.push(0x08);
    kv.push(0x08);
    kv.push(0x08);
    kv.push(0x08);
    kv.push(0x08);
    let mut appinfo = Vec::new();
    appinfo.extend_from_slice(&0x0756_4428u32.to_le_bytes());
    appinfo.extend_from_slice(&1u32.to_le_bytes());
    appinfo.extend_from_slice(&1145360u32.to_le_bytes());
    appinfo.extend_from_slice(&((60 + kv.len()) as u32).to_le_bytes());
    appinfo.extend(std::iter::repeat_n(0u8, 60));
    appinfo.extend_from_slice(&kv);
    appinfo.extend_from_slice(&0u32.to_le_bytes());
    std::fs::write(steam_root.join("appcache").join("appinfo.vdf"), appinfo).unwrap();

    // Fallback: jogo Steam sem entrada em appinfo.vdf cai na varredura da pasta (maior primeiro).
    let fb_install = dir.path().join("SteamGames").join("Fallback");
    std::fs::create_dir_all(&fb_install).unwrap();
    let fb_big = fb_install.join("Main.exe");
    let fb_small = fb_install.join("Tool.exe");
    std::fs::write(&fb_big, vec![0u8; 4096]).unwrap();
    std::fs::write(&fb_small, b"x").unwrap();

    let clock = Arc::new(FakeClock::new(1_000));
    let shell = Arc::new(RecordingShell::new());
    let procs = Arc::new(FakeProcesses::new());
    let mut deps = deps_with(&clock, shell, &procs, epic_dir);
    deps.registry = Arc::new(FakeRegistry::default().with(
        Hive::CurrentUser,
        r"Software\Valve\Steam",
        "SteamPath",
        &steam_root.to_string_lossy(),
    ));
    let core = Core::with_deps(paths(dir.path()), sink(), deps).unwrap();

    let add = |source: SourceId, sid: &str, install: &Path, uri: &str| -> i64 {
        Games::reconcile(
            &core.db,
            clock.as_ref(),
            source,
            &[ImportedGame {
                source,
                source_id: sid.into(),
                name: sid.into(),
                install_dir: install.to_path_buf(),
                launch: sources::LaunchSpec::Uri { uri: uri.into() },
            }],
        )
        .unwrap()
        .added[0]
    };

    let epic_id = add(SourceId::Epic, "Sugar", &epic_install, "com.epicgames.launcher://apps/Sugar");
    let xbox_id = add(SourceId::Xbox, "Halo_8wekyb3d8bbwe", &xbox_install, r"shell:AppsFolder\Halo!Game");
    let steam_id = add(SourceId::Steam, "1145360", &steam_install, "steam://rungameid/1145360");
    let fb_id = add(SourceId::Steam, "99999", &fb_install, "steam://rungameid/99999");

    assert_eq!(core.game_exe(epic_id).unwrap().as_deref(), Some(epic_exe.to_string_lossy().as_ref()));
    assert_eq!(core.prisma_exe_candidates(epic_id).unwrap(), vec![epic_exe.to_string_lossy().into_owned()]);

    assert_eq!(core.game_exe(xbox_id).unwrap().as_deref(), Some(xbox_exe.to_string_lossy().as_ref()));
    assert_eq!(core.prisma_exe_candidates(xbox_id).unwrap(), vec![xbox_exe.to_string_lossy().into_owned()]);

    assert_eq!(core.game_exe(steam_id).unwrap().as_deref(), Some(steam_exe.to_string_lossy().as_ref()));
    assert_eq!(core.prisma_exe_candidates(steam_id).unwrap(), vec![steam_exe.to_string_lossy().into_owned()]);

    assert_eq!(core.game_exe(fb_id).unwrap(), None);
    assert_eq!(
        core.prisma_exe_candidates(fb_id).unwrap(),
        vec![
            fb_big.to_string_lossy().into_owned(),
            fb_small.to_string_lossy().into_owned(),
        ]
    );
}

#[test]
fn check_override_accepts_user_score_0_to_100_and_refuses_101_and_minus_1() {
    for ok in ["0", "50", "100"] {
        check_override("user_score", Some(ok)).unwrap();
    }
    for bad in ["101", "-1", "x", "7.5"] {
        assert!(check_override("user_score", Some(bad)).is_err(), "{bad}");
    }
    check_override("terms.genres", Some("1")).unwrap();
    check_override("art.hidden.cover", Some("1")).unwrap();
    assert!(check_override("terms.evil", Some("1")).is_err());
    check_override("stats.playtime", Some(r#"{"secs":10,"since":5}"#)).unwrap();
    assert!(check_override("stats.playtime", Some("10")).is_err());
}

#[test]
fn check_override_refuses_release_date_outside_iso() {
    check_override("release_date", Some("2024-02-29")).unwrap();
    for bad in ["2023-02-29", "2024-13-01", "24-01-01", "2024/01/01", "2024-1-1"] {
        assert!(check_override("release_date", Some(bad)).is_err(), "{bad}");
    }
}

fn add_session(f: &Fixture, id: i64, start: i64, end: i64) {
    f.core
        .db
        .with(|c| {
            c.execute(
                "INSERT INTO play_sessions (game_id, started_at, last_seen_at, ended_at) VALUES (?1, ?2, ?3, ?3)",
                rusqlite::params![id, start, end],
            )?;
            c.execute("UPDATE games SET last_played = ?2 WHERE id = ?1", rusqlite::params![id, end])
        })
        .unwrap();
}

#[test]
fn edited_playtime_sums_only_sessions_after_t() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    add_session(&f, id, 100, 200);
    Games::set_override(&f.core.db, id, "stats.playtime", Some(r#"{"secs":144000,"since":500}"#)).unwrap();
    Games::set_override(&f.core.db, id, "stats.sessions", Some(r#"{"count":10,"since":500}"#)).unwrap();
    assert_eq!(f.core.game_detail(id).unwrap().game.playtime_secs, 144000, "sessão antes de T não conta");
    add_session(&f, id, 600, 660);
    let d = f.core.game_detail(id).unwrap();
    assert_eq!(d.game.playtime_secs, 144060);
    assert_eq!(d.session_count, 11);
    let e = f.core.game_edit(id).unwrap();
    assert_eq!(e.advanced.playtime_secs.source, Some(160));
    assert_eq!(e.advanced.playtime_secs.edited, Some(144060));
    assert_eq!(e.advanced.session_count.source, Some(2));
}

#[test]
fn edited_last_played_goes_away_when_a_newer_session_exists() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    add_session(&f, id, 100, 200);
    Games::set_override(&f.core.db, id, "stats.last_played", Some(r#"{"at":50,"since":500}"#)).unwrap();
    assert_eq!(f.core.game_detail(id).unwrap().game.last_played, Some(50));
    add_session(&f, id, 600, 700);
    assert_eq!(f.core.game_detail(id).unwrap().game.last_played, Some(700));
}

#[test]
fn reimport_does_not_change_edited_install_dir() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    Games::set_override(&f.core.db, id, "install_dir", Some("D:/Jogos/one")).unwrap();
    add_game_dir_again(&f, "1", "E:/Steam/one");
    let g = f.core.game_detail(id).unwrap().game;
    assert_eq!(g.install_dir, PathBuf::from("D:/Jogos/one"));
    let e = f.core.game_edit(id).unwrap();
    assert_eq!(e.install.install_dir.source.as_deref(), Some("E:/Steam/one"));
}

fn add_game_dir_again(f: &Fixture, sid: &str, install: &str) {
    let g = ImportedGame {
        source: SourceId::Steam,
        source_id: sid.into(),
        name: format!("Game {sid}"),
        install_dir: PathBuf::from(install),
        launch: sources::LaunchSpec::Uri { uri: format!("steam://rungameid/{sid}") },
    };
    Games::reconcile(&f.core.db, f.clock.as_ref(), SourceId::Steam, &[g]).unwrap();
}

#[test]
fn metadata_queue_does_not_overwrite_edited_description() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    Games::set_override(&f.core.db, id, "description", Some("<p>Minha</p>")).unwrap();
    MetadataStore::save_text(&f.core.db, id, "steam", &[(Field::Description, "Da loja".into())], 1).unwrap();
    assert_eq!(f.core.game_detail(id).unwrap().text[&Field::Description], "<p>Minha</p>");
    let e = f.core.game_edit(id).unwrap();
    assert_eq!(e.general.description.source.as_deref(), Some("Da loja"));
    assert_eq!(e.general.description.edited.as_deref(), Some("<p>Minha</p>"));
}

#[test]
fn terms_genres_marker_with_empty_list_shows_no_genres() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    MetadataStore::save_text(&f.core.db, id, "steam", &[(Field::Genres, "RPG, Ação".into())], 1).unwrap();
    Games::set_override(&f.core.db, id, "terms.genres", Some("1")).unwrap();
    assert!(!f.core.game_detail(id).unwrap().text.contains_key(&Field::Genres));
    let s = f.core.list_games().unwrap();
    assert!(s[0].genres.is_empty());
    let e = f.core.game_edit(id).unwrap();
    let g = &e.general.terms[&library::TermField::Genres];
    assert_eq!(g.source.as_deref(), Some(&["RPG".to_string(), "Ação".to_string()][..]));
    assert_eq!(g.edited.as_deref(), Some(&[][..]));
}

#[test]
fn installed_only_counts_with_the_override_present() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    f.core.db.with(|c| c.execute("UPDATE games SET installed = 0 WHERE id = ?1", [id])).unwrap();
    assert!(!f.core.game_detail(id).unwrap().game.installed);
    Games::set_override(&f.core.db, id, "installed", Some("1")).unwrap();
    assert!(f.core.game_detail(id).unwrap().game.installed);
    Games::set_override(&f.core.db, id, "installed", None).unwrap();
    assert!(!f.core.game_detail(id).unwrap().game.installed);
}

#[test]
fn sort_name_defaults_to_name() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    assert_eq!(f.core.list_games().unwrap()[0].sort_name, "Game 1");
    Games::set_override(&f.core.db, id, "sort_name", Some("Um")).unwrap();
    assert_eq!(f.core.list_games().unwrap()[0].sort_name, "Um");
}

fn patch(json: serde_json::Value) -> edit::GameEditPatch {
    serde_json::from_value(json).unwrap()
}

#[test]
fn empty_patch_changes_nothing() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    f.core.save_game_edit(id, patch(serde_json::json!({}))).unwrap();
    assert_eq!(Games::modified_at(&f.core.db, id).unwrap(), None);
}

#[test]
fn null_reverts_the_edit_and_stamps_modified_at() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    f.core.save_game_edit(id, patch(serde_json::json!({ "name": "Outro", "userScore": 80 }))).unwrap();
    assert_eq!(f.core.game_detail(id).unwrap().game.name, "Outro");
    assert_eq!(Games::modified_at(&f.core.db, id).unwrap(), Some(1_000));
    f.core.save_game_edit(id, patch(serde_json::json!({ "name": null }))).unwrap();
    assert_eq!(f.core.game_detail(id).unwrap().game.name, "Game 1");
    let e = f.core.game_edit(id).unwrap();
    assert_eq!(e.general.user_score.edited, Some(80));
}

#[test]
fn invalid_link_writes_nothing() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    let r = f.core.save_game_edit(
        id,
        patch(serde_json::json!({ "name": "Outro", "links": [{ "name": "x", "url": "ftp://a" }] })),
    );
    match r {
        Err(CoreError::Invalid { field, .. }) => assert_eq!(field, "links"),
        other => panic!("{other:?}"),
    }
    assert_eq!(f.core.game_detail(id).unwrap().game.name, "Game 1");
    assert_eq!(Games::modified_at(&f.core.db, id).unwrap(), None);
    let r = f.core.save_game_edit(id, patch(serde_json::json!({ "criticScore": 101 })));
    assert_eq!(code(r), "invalid_field");
}

#[test]
fn favorite_hidden_and_terms_write_their_places() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    f.core
        .save_game_edit(
            id,
            patch(serde_json::json!({
                "favorite": true, "hidden": true,
                "terms": { "genres": ["RPG"], "completion": ["Jogando"] },
                "tags": ["a", "b"]
            })),
        )
        .unwrap();
    let g = f.core.game_detail(id).unwrap().game;
    assert!(g.favorite && g.hidden);
    let e = f.core.game_edit(id).unwrap();
    let genres = &e.general.terms[&library::TermField::Genres];
    assert_eq!(genres.edited.as_deref(), Some(&["RPG".to_string()][..]));
    assert!(f.core.list_terms(library::TermField::Completion).unwrap().contains(&"Jogando".to_string()));
    let r = f.core.save_game_edit(id, patch(serde_json::json!({ "terms": { "completion": ["A", "B"] } })));
    assert_eq!(code(r), "invalid_field");
}

/// PNG de 40x40 metade vermelha, metade azul.
fn colorful_png(dir: &Path) -> PathBuf {
    let img = image::RgbImage::from_fn(40, 40, |x, _| {
        if x < 20 { image::Rgb([220, 30, 30]) } else { image::Rgb([30, 30, 220]) }
    });
    let p = dir.join("capa.png");
    img.save(&p).unwrap();
    p
}

fn store_art(f: &Fixture, id: i64, provider: &str, name: &str) {
    let stored = media::StoredMedia {
        path: PathBuf::from(name),
        thumb_path: None,
        hash: name.into(),
        palette: None,
    };
    MediaStore::save(&f.core.db, id, ArtKind::Cover, provider, &stored).unwrap();
}

#[test]
fn user_art_beats_pref_art() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    store_art(&f, id, "steam_local", "loja.png");
    store_art(&f, id, "steamgriddb", "sgdb.png");
    Games::set_override(&f.core.db, id, "pref.art", Some("steamgriddb")).unwrap();
    f.core.set_art_file(id, ArtKind::Cover, &colorful_png(f.dir.path())).unwrap();
    let best = MediaStore::best(&f.core.db, id, ArtKind::Cover).unwrap().unwrap();
    assert!(best.path.starts_with(f.dir.path()));
    assert!(best.thumb_path.is_some());
    assert_eq!(f.core.game_edit(id).unwrap().media.user, vec![ArtKind::Cover]);
}

#[test]
fn remove_art_without_user_art_hides_the_store_art() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    store_art(&f, id, "steam_local", "loja.png");
    f.core.remove_art(id, ArtKind::Cover).unwrap();
    assert!(MediaStore::best(&f.core.db, id, ArtKind::Cover).unwrap().is_none());
    assert!(MediaStore::list_thumbs(&f.core.db).unwrap().get(&id).is_none_or(|t| t.0.is_none()));
    Games::set_override(&f.core.db, id, "art.hidden.cover", None).unwrap();
    assert!(MediaStore::best(&f.core.db, id, ArtKind::Cover).unwrap().is_some());
}

#[test]
fn remove_art_with_user_art_returns_to_the_store_art() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    store_art(&f, id, "steam_local", "loja.png");
    f.core.set_art_file(id, ArtKind::Cover, &colorful_png(f.dir.path())).unwrap();
    f.core.remove_art(id, ArtKind::Cover).unwrap();
    let best = MediaStore::best(&f.core.db, id, ArtKind::Cover).unwrap().unwrap();
    assert_eq!(best.path, PathBuf::from("loja.png"));
}

#[test]
fn set_art_file_recalculates_the_palette() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    assert!(MediaStore::palette_of(&f.core.db, id).unwrap().is_none());
    f.core.set_art_file(id, ArtKind::Cover, &colorful_png(f.dir.path())).unwrap();
    assert!(MediaStore::palette_of(&f.core.db, id).unwrap().is_some());
    assert_eq!(f.core.art_info(&colorful_png(f.dir.path())).unwrap(), (40, 40));
    let txt = f.dir.path().join("x.png");
    std::fs::write(&txt, "não é imagem").unwrap();
    assert_eq!(code(f.core.set_art_file(id, ArtKind::Cover, &txt)), "invalid_argument");
}

#[test]
fn preview_checks_only_empty_fields_not_edited() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    f.core
        .save_game_edit(id, patch(serde_json::json!({ "description": "minha" })))
        .unwrap();
    let e = f.core.game_edit(id).unwrap();
    let fetched = crate::metadata::Fetched {
        text: vec![
            (Field::Description, "da loja".into()),
            (Field::ReleaseDate, "18 Apr, 2011".into()),
            (Field::CriticScore, "95".into()),
            (Field::CriticSource, "metacritic".into()),
            (Field::Genres, "RPG, Ação".into()),
        ],
        ..Default::default()
    };
    let rows = edit::preview_rows(&e, edit::MetadataSource::Steam, fetched);
    let row = |k: &str| rows.iter().find(|r| r.field == k).unwrap();
    assert!(!row("description").checked);
    assert_eq!(row("description").current.as_deref(), Some("minha"));
    assert!(row("releaseDate").checked);
    assert_eq!(row("releaseDate").incoming, "2011-04-18");
    assert!(row("criticScore").checked);
    assert!(row("terms.genres").checked);
    assert!(rows.iter().all(|r| r.field != "criticSource"));
}

/// O nome vem marcado mesmo com o nome editado à mão (baixar é escolha explícita) e, salvo como a
/// tela o manda, troca a edição; igual ao que já vale, a linha nem aparece.
#[test]
fn preview_offers_the_source_name_even_over_a_hand_edit() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    f.core.save_game_edit(id, patch(serde_json::json!({ "name": "Meu nome" }))).unwrap();
    let title = |t: &str| crate::metadata::Fetched { text: vec![(Field::Name, t.into())], ..Default::default() };
    let rows = edit::preview_rows(&f.core.game_edit(id).unwrap(), edit::MetadataSource::Igdb, title("Título da fonte"));
    assert_eq!(rows.len(), 1);
    assert!(rows[0].checked && rows[0].field == "name");
    assert_eq!(rows[0].current.as_deref(), Some("Meu nome"));
    f.core.save_game_edit(id, patch(serde_json::json!({ "name": rows[0].incoming }))).unwrap();
    assert_eq!(f.core.game(id).unwrap().name, "Título da fonte");
    assert!(edit::preview_rows(&f.core.game_edit(id).unwrap(), edit::MetadataSource::Igdb, title("Título da fonte")).is_empty());
}

#[test]
fn preview_fits_single_value_terms_so_the_save_is_accepted() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    f.core
        .save_game_edit(id, patch(serde_json::json!({ "terms": { "platform": ["PS1"] } })))
        .unwrap();
    let e = f.core.game_edit(id).unwrap();
    let fetched = crate::metadata::Fetched {
        text: vec![
            (Field::Platforms, "Saturn, PC, PS1, PS3, PSP".into()),
            (Field::Series, "Suikoden, Outra".into()),
            (Field::AgeRating, "ESRB E; PEGI 3".into()),
            (Field::Genres, "RPG, Aventura".into()),
        ],
        ..Default::default()
    };
    let rows = edit::preview_rows(&e, edit::MetadataSource::Igdb, fetched);
    let incoming = |k: &str| rows.iter().find(|r| r.field == k).unwrap().incoming.as_str();
    // O próprio jogo, mesmo que a fonte o liste fora de ordem; sem ele, o primeiro.
    assert_eq!(incoming("terms.platform"), "PS1");
    assert_eq!(incoming("terms.series"), "Suikoden");
    assert_eq!(incoming("terms.age_rating"), "ESRB E");
    assert_eq!(incoming("terms.genres"), "RPG, Aventura");
    // Aplicadas como a tela as manda, o salvamento passa.
    let one = |k: &str| incoming(k).split(',').map(|s| s.trim().to_string()).collect::<Vec<_>>();
    f.core
        .save_game_edit(
            id,
            patch(serde_json::json!({ "terms": {
                "platform": one("terms.platform"), "series": one("terms.series"),
                "age_rating": one("terms.age_rating"), "genres": one("terms.genres") } })),
        )
        .unwrap();
    assert_eq!(f.core.game_edit(id).unwrap().general.terms[&library::TermField::Platform].edited, Some(vec!["PS1".to_string()]));
}

#[test]
fn single_value_term_with_several_values_names_the_field() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    let err = f
        .core
        .save_game_edit(id, patch(serde_json::json!({ "terms": { "platform": ["PS1", "PC"] } })))
        .unwrap_err();
    assert!(matches!(err, CoreError::Invalid { ref field, .. } if field == "terms.platform"));
}

fn exe_action(name: &str, path: &str, tracking: &str) -> serde_json::Value {
    serde_json::json!({ "name": name, "isPlay": true, "kind": "file", "tracking": tracking, "path": path })
}

#[test]
fn without_include_integration_the_store_action_leaves_the_list() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    assert_eq!(f.core.play_actions(id).unwrap().len(), 1);
    f.core
        .save_game_edit(id, patch(serde_json::json!({
            "includeIntegration": false,
            "actions": [exe_action("Mod", "D:/Mods/run.exe", "process")]
        })))
        .unwrap();
    let list = f.core.play_actions(id).unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(list[0].name, "Mod");
    assert!(list[0].is_default);
}

#[test]
fn actions_last_becomes_the_default_and_tracks_by_process() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    f.core
        .save_game_edit(id, patch(serde_json::json!({
            "actions": [exe_action("Mod", "D:/Mods/run.exe", "process")]
        })))
        .unwrap();
    let list = f.core.play_actions(id).unwrap();
    assert_eq!(list[0].action, edit::ActionRef::Integration);
    assert!(list[0].is_default);
    let mod_ref = list[1].action;
    f.core.launch_game(id, Some(mod_ref), None).unwrap();
    assert!(matches!(f.shell.calls().last(), Some(ShellCall::Spawn { exe, .. }) if exe == &PathBuf::from("D:/Mods/run.exe")));
    let list = f.core.play_actions(id).unwrap();
    assert!(list[1].is_default && !list[0].is_default);
    // Rastreio por processo: acha o exe fora da pasta de instalação.
    f.procs.set(vec![(9, PathBuf::from("E:/outra/run.exe"))]);
    f.clock.advance(2);
    f.core.tick();
    assert!(f.events.lock().unwrap().contains(&CoreEvent::SessionStarted { game_id: id }));
    // Sem ação: abre a padrão (a última usada).
    f.core.launch_game(id, None, None).unwrap();
    assert_eq!(f.shell.calls().iter().filter(|c| matches!(c, ShellCall::Spawn { .. })).count(), 2);
}

/// Espera o registro ter `entry` (os scripts sem espera rodam numa thread).
fn wait_for(log: &Arc<Mutex<Vec<String>>>, entry: &str) {
    for _ in 0..200 {
        if log.lock().unwrap().iter().any(|e| e == entry) {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
    panic!("{entry} never ran: {:?}", log.lock().unwrap());
}

fn scripted_game(f: &Fixture, scripts: serde_json::Value) -> i64 {
    let id = add_game(f, "620", "C:/Steam/common/Portal 2");
    f.core.set_setting("scripts.global.pre", "gpre").unwrap();
    f.core
        .save_game_edit(id, patch(serde_json::json!({
            "scripts": scripts,
            "companions": [
                { "path": "C:/Tools/a.exe", "closeOnExit": true },
                { "path": "C:/Tools/b.exe", "closeOnExit": false }
            ]
        })))
        .unwrap();
    id
}

#[test]
fn launch_order_is_global_pre_game_pre_companions_action_post_start() {
    let f = fixture();
    let id = scripted_game(&f, serde_json::json!({
        "pre": { "body": "jpre", "runGlobal": true },
        "post_start": { "body": "jpost", "runGlobal": true }
    }));
    f.core.launch_game(id, None, None).unwrap();
    assert_eq!(
        f.log.lock().unwrap()[..4],
        ["script:pre:gpre", "script:pre:jpre", "spawn:C:/Tools/a.exe", "spawn:C:/Tools/b.exe"]
    );
    assert_eq!(f.shell.calls(), vec![ShellCall::Uri("steam://rungameid/620".into())]);
    wait_for(&f.log, "script:post_start:jpost");
}

#[test]
fn failing_pre_script_cancels_the_launch_with_its_output() {
    let f = fixture();
    let id = scripted_game(&f, serde_json::json!({ "pre": { "body": "fail", "runGlobal": true } }));
    match f.core.launch_game(id, None, None) {
        Err(CoreError::Script(run)) => assert_eq!(run.output, "deu ruim"),
        other => panic!("{other:?}"),
    }
    assert!(f.shell.calls().is_empty());
    assert!(!f.log.lock().unwrap().iter().any(|e| e.starts_with("spawn:")));
}

#[test]
fn pre_script_past_sixty_seconds_cancels() {
    let f = fixture();
    let id = scripted_game(&f, serde_json::json!({ "pre": { "body": "slow", "runGlobal": false } }));
    assert_eq!(code(f.core.launch_game(id, None, None)), "script_failed");
    assert!(f.shell.calls().is_empty());
}

#[test]
fn unchecked_run_global_skips_the_global_script() {
    let f = fixture();
    let id = scripted_game(&f, serde_json::json!({ "pre": { "body": "jpre", "runGlobal": false } }));
    f.core.launch_game(id, None, None).unwrap();
    let log = f.log.lock().unwrap();
    assert!(log.contains(&"script:pre:jpre".to_string()));
    assert!(!log.contains(&"script:pre:gpre".to_string()));
}

#[test]
fn session_end_runs_post_exit_and_closes_only_marked_companions() {
    let f = fixture();
    let id = scripted_game(&f, serde_json::json!({ "post_exit": { "body": "jexit", "runGlobal": true } }));
    f.core.launch_game(id, None, None).unwrap();
    let a = (101, PathBuf::from(r"C:\Tools\a.exe"));
    let b = (102, PathBuf::from(r"C:\Tools\b.exe"));
    f.procs.set(vec![(7, PathBuf::from("C:/Steam/common/Portal 2/portal2.exe")), a.clone(), b.clone()]);
    f.clock.advance(2);
    f.core.tick();
    f.procs.set(vec![a, b]);
    f.clock.advance(6);
    f.core.tick();
    wait_for(&f.log, "script:post_exit:jexit");
    let log = f.log.lock().unwrap();
    assert!(log.contains(&"kill:101".to_string()), "{log:?}");
    assert!(!log.contains(&"kill:102".to_string()), "{log:?}");
}

#[test]
fn recovery_closes_same_exe_companions_and_spares_reused_pids() {
    let f = fixture();
    let id = add_game(&f, "1", "C:/G/one");
    f.core
        .db
        .with(|c| {
            library::CompanionRuns::add(c, id, 201, "C:/Tools/a.exe", 1)?;
            library::CompanionRuns::add(c, id, 202, "C:/Tools/b.exe", 1)
        })
        .unwrap();
    f.procs.set(vec![
        (201, PathBuf::from(r"C:\Tools\a.exe")),
        (202, PathBuf::from(r"C:\Outro\programa.exe")),
    ]);
    let log: Arc<Mutex<Vec<String>>> = Default::default();
    let core = core_with_log(f.dir.path(), sink(), &f.clock, f.shell.clone(), &f.procs, &log);
    assert_eq!(*log.lock().unwrap(), ["kill:201"]);
    assert!(core.db.with(|c| library::CompanionRuns::all(c)).unwrap().is_empty());
}

#[test]
fn open_manual_opens_the_saved_manual() {
    let f = fixture();
    let id = add_game(&f, "620", "C:/Steam/common/Portal 2");
    assert_eq!(code(f.core.open_manual(id)), "not_found");
    f.core.set_override(id, "manual", Some("C:/Jogos/manual.pdf")).unwrap();
    f.core.open_manual(id).unwrap();
    assert_eq!(f.shell.calls(), vec![ShellCall::Uri("C:/Jogos/manual.pdf".into())]);
}

/// Recomp do RecompLauncher numa pasta temporária com `recomp.json`.
fn add_recomp(f: &Fixture, sid: &str, mark: &str) -> (i64, PathBuf) {
    let dir = f.dir.path().join(format!("recomp-{}", sid.replace(':', "-")));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("recomp.json"), mark).unwrap();
    let launcher = f.dir.path().join("rl").join("recomplauncher.exe");
    let g = ImportedGame {
        source: SourceId::Recomp,
        source_id: sid.into(),
        name: "Wyrmbreath IV".into(),
        install_dir: dir.clone(),
        launch: sources::LaunchSpec::Exe {
            path: launcher.clone(),
            args: vec!["--play".into(), "x".into()],
            workdir: None,
        },
    };
    let id = Games::reconcile(&f.core.db, f.clock.as_ref(), SourceId::Recomp, &[g]).unwrap().added[0];
    (id, launcher)
}

#[test]
fn recomp_version_comes_from_the_source_and_the_edit_wins() {
    let f = fixture();
    let data = f.dir.path().join("appdata").join("com.recomplauncher.app");
    std::fs::create_dir_all(&data).unwrap();
    std::fs::write(data.join("library.json"), r#"{"installed": {"bof4": {"version": "1.2.0"}}}"#).unwrap();
    let (id, _) = add_recomp(&f, "recomplauncher:bof4", "{}");
    let v = f.core.game_edit(id).unwrap().advanced.version;
    assert_eq!(v.source.as_deref(), Some("1.2.0"));
    assert_eq!(v.edited, None);
    f.core.set_override(id, "version", Some("2.0")).unwrap();
    assert_eq!(f.core.game_edit(id).unwrap().advanced.version.edited.as_deref(), Some("2.0"));
}

#[test]
fn recomp_manual_follows_the_language_and_falls_back_to_english() {
    let f = fixture();
    let mark = r#"{"platform": "PS1", "manual": {"en": "https://m/en", "pt-BR": "https://m/pt"}}"#;
    let (id, _) = add_recomp(&f, "own:WyrmbreathIV", mark);
    f.core.set_setting("lang", "pt-BR").unwrap();
    f.core.open_manual(id).unwrap();
    f.core.set_setting("lang", "fr").unwrap();
    f.core.open_manual(id).unwrap();
    f.core.set_override(id, "manual", Some("C:/meu.pdf")).unwrap();
    f.core.open_manual(id).unwrap();
    assert_eq!(
        f.shell.calls(),
        vec![
            ShellCall::Uri("https://m/pt".into()),
            ShellCall::Uri("https://m/en".into()),
            ShellCall::Uri("C:/meu.pdf".into()),
        ]
    );
    let (bare, _) = add_recomp(&f, "own:SemManual", "{}");
    assert_eq!(code(f.core.open_manual(bare)), "not_found");
}

#[test]
fn recomp_detail_says_what_the_page_can_open() {
    let f = fixture();
    let (id, _) = add_recomp(&f, "own:WyrmbreathIV", r#"{"manual": "https://m"}"#);
    let r = f.core.game_detail(id).unwrap().recomp.unwrap();
    assert!(r.manual && r.launcher);
    let (q, _) = add_recomp(&f, "quiver:abc", "{}");
    let r = f.core.game_detail(q).unwrap().recomp.unwrap();
    assert!(!r.manual && !r.launcher);
    let steam = add_game(&f, "620", "C:/Steam/common/Portal 2");
    assert!(f.core.game_detail(steam).unwrap().recomp.is_none());
}

#[test]
fn open_recomp_launcher_opens_it_without_play() {
    let f = fixture();
    let (id, launcher) = add_recomp(&f, "recomplauncher:bof4", "{}");
    f.core.open_recomp_launcher(id).unwrap();
    assert_eq!(
        f.shell.calls(),
        vec![ShellCall::Spawn {
            exe: launcher.clone(),
            args: vec![],
            workdir: launcher.parent().map(Path::to_path_buf),
        }]
    );
    let (q, _) = add_recomp(&f, "quiver:abc", "{}");
    assert_eq!(code(f.core.open_recomp_launcher(q)), "not_found");
    let steam = add_game(&f, "620", "C:/Steam/common/Portal 2");
    assert_eq!(code(f.core.open_recomp_launcher(steam)), "not_found");
}

#[test]
fn recomp_source_searches_by_the_original_name() {
    let f = fixture();
    let (id, _) = add_recomp(&f, "own:WyrmbreathIV", r#"{"platform": "PS1", "original": "Breath of Fire IV"}"#);
    let game = Games::get(&f.core.db, id).unwrap().unwrap();
    assert_eq!(platform::search_game(&game).name, "Breath of Fire IV");
    assert_eq!(platform::recomp_mark(&game.install_dir).unwrap().platform.as_deref(), Some("PS1"));
}

/// Fonte que demora 200 ms por jogo: mostra se a atualização roda jogos ao mesmo tempo.
struct SlowAchievements;

#[async_trait::async_trait]
impl AchievementSource for SlowAchievements {
    fn name(&self) -> &'static str {
        "slow"
    }
    fn handles(&self, _: &Game) -> bool {
        true
    }
    async fn fetch(&self, game: &Game, _: &str) -> Result<Option<AchievementSet>, ProviderError> {
        tokio::time::sleep(std::time::Duration::from_millis(200)).await;
        if game.source_id == "bad" {
            return Err(ProviderError::Network("down".into()));
        }
        Ok(Some(ach_set("A", None)))
    }
}

#[tokio::test(start_paused = true)]
async fn refresh_runs_games_in_parallel_and_reports_progress() {
    let mut f = fixture();
    for i in 0..7 {
        add_game(&f, &i.to_string(), &format!("C:/G/{i}"));
    }
    add_game(&f, "bad", "C:/G/bad");
    f.core.set_achievement_sources(vec![Arc::new(SlowAchievements)]);

    let start = tokio::time::Instant::now();
    assert_eq!(f.core.refresh_achievements(None).await, 7);
    let took = start.elapsed();
    assert!(
        took < std::time::Duration::from_millis(800),
        "8 jogos de 200 ms em sequência levariam 1,6 s; levou {took:?}"
    );

    let events = f.events.lock().unwrap();
    let progress: Vec<(u32, u32)> = events
        .iter()
        .filter_map(|e| match e {
            CoreEvent::AchievementsProgress { done, total } => Some((*done, *total)),
            _ => None,
        })
        .collect();
    assert_eq!(progress.first(), Some(&(0, 8)));
    assert_eq!(progress.last(), Some(&(8, 8)), "o progresso chega ao total mesmo com falha");
    assert_eq!(progress.len(), 9);
    assert!(matches!(
        events.last(),
        Some(CoreEvent::AchievementsFinished { updated: 7, failed: 1 })
    ));
}

#[test]
fn rom_folder_imports_and_plays_through_the_default_profile() {
    use crate::emulators::{self, presets, Emulators, RomFolder, RomFolders, ScanMode};
    let f = fixture();
    let roms = f.dir.path().join("roms");
    std::fs::create_dir_all(roms.join("snes")).unwrap();
    std::fs::write(roms.join("snes").join("Chrono Trigger (USA).sfc"), b"").unwrap();
    let ra_dir = f.dir.path().join("RetroArch");
    std::fs::create_dir_all(ra_dir.join("cores")).unwrap();
    std::fs::write(ra_dir.join("cores").join("snes9x_libretro.dll"), b"").unwrap();
    let ra = presets::build(presets::RETROARCH, &ra_dir.join("retroarch.exe")).unwrap();
    Emulators::save(&f.core.db, &ra).unwrap();
    let folder = RomFolder { id: None, path: roms.to_string_lossy().into_owned(), platform: None, profile_id: None, scan: ScanMode::Manual, last_scan: None };
    let fid = RomFolders::save(&f.core.db, &folder).unwrap();

    f.core.import_library();
    assert!(Games::by_source(&f.core.db, SourceId::Emulator).unwrap().is_empty(), "pasta manual espera o pedido");
    f.core.scan_roms(Some(vec![fid])).unwrap();
    let games = Games::by_source(&f.core.db, SourceId::Emulator).unwrap();
    assert_eq!(games.len(), 1);
    assert_eq!(games[0].name, "Chrono Trigger");

    // Outra varredura sem essa pasta mantém o jogo.
    f.core.import_library();
    assert!(Games::by_source(&f.core.db, SourceId::Emulator).unwrap()[0].installed);

    f.core.launch_game(games[0].id, None, None).unwrap();
    match f.shell.calls().last() {
        Some(ShellCall::Spawn { exe, args, workdir }) => {
            assert_eq!(exe, &ra_dir.join("retroarch.exe"));
            assert!(args[1].ends_with(r"cores\snes9x_libretro.dll"), "{args:?}");
            assert!(args.last().unwrap().ends_with("Chrono Trigger (USA).sfc"));
            assert_eq!(workdir.as_deref(), Some(ra_dir.as_path()));
        }
        other => panic!("{other:?}"),
    }

    // Sem perfil ativo para a plataforma: erro próprio, nada abre.
    let mut all = Emulators::list(&f.core.db).unwrap();
    all[0].profiles.iter_mut().for_each(|p| p.enabled = false);
    Emulators::save(&f.core.db, &all[0]).unwrap();
    emulators::set_default_profile(&f.core.db, "SNES", None).unwrap();
    let before = f.shell.calls().len();
    assert_eq!(code(f.core.launch_game(games[0].id, None, None)), "no_emulator");
    assert_eq!(f.shell.calls().len(), before);
}

#[test]
fn multi_disc_game_is_one_entry_and_opens_through_a_generated_m3u() {
    use crate::emulators::{presets, Emulators, RomFolder, RomFolders, ScanMode};
    let f = fixture();
    let psx = f.dir.path().join("roms").join("psx");
    std::fs::create_dir_all(&psx).unwrap();
    for d in [1, 2] {
        std::fs::write(psx.join(format!("FF7 (USA) (Disc {d}).chd")), b"").unwrap();
    }
    let duck = presets::build("duckstation", &f.dir.path().join("duckstation-qt-x64.exe")).unwrap();
    Emulators::save(&f.core.db, &duck).unwrap();
    let folder = RomFolder { id: None, path: psx.to_string_lossy().into_owned(), platform: Some("PS1".into()), profile_id: None, scan: ScanMode::Manual, last_scan: None };
    let fid = RomFolders::save(&f.core.db, &folder).unwrap();

    f.core.scan_roms(Some(vec![fid])).unwrap();
    let games = Games::by_source(&f.core.db, SourceId::Emulator).unwrap();
    assert_eq!(games.len(), 1);
    assert_eq!(games[0].name, "FF7");

    f.core.launch_game(games[0].id, None, None).unwrap();
    match f.shell.calls().last() {
        Some(ShellCall::Spawn { args, .. }) => {
            let m3u = PathBuf::from(args.last().unwrap());
            assert!(m3u.starts_with(f.dir.path().join("m3u")), "{m3u:?}");
            let text = std::fs::read_to_string(&m3u).unwrap();
            assert_eq!(text.lines().count(), 2, "{text}");
            assert!(text.lines().next().unwrap().ends_with("FF7 (USA) (Disc 1).chd"));
        }
        other => panic!("{other:?}"),
    }

    // O .m3u que o emulador abriu, linha a linha (só o nome do arquivo).
    let opened = |f: &Fixture| match f.shell.calls().last() {
        Some(ShellCall::Spawn { args, .. }) => std::fs::read_to_string(args.last().unwrap())
            .unwrap()
            .lines()
            .map(|l| PathBuf::from(l).file_name().unwrap().to_string_lossy().into_owned())
            .collect::<Vec<_>>(),
        other => panic!("{other:?}"),
    };
    // Escolhido o disco 2: o .m3u começa nele e o disco 1 vem depois.
    let id = games[0].id;
    f.core.launch_game(id, None, Some(1)).unwrap();
    assert_eq!(opened(&f), ["FF7 (USA) (Disc 2).chd", "FF7 (USA) (Disc 1).chd"]);

    // Editar jogo › Ações: um disco a mais, gravado como a tela manda (a ação da loja com a lista nova).
    let disc3 = psx.join("FF7 (USA) (Disc 3).chd");
    std::fs::write(&disc3, b"").unwrap();
    let mut discs: Vec<PathBuf> = (1..=2).map(|d| psx.join(format!("FF7 (USA) (Disc {d}).chd"))).collect();
    discs.push(disc3.clone());
    f.core
        .save_game_edit(id, patch(serde_json::json!({
            "launch": { "kind": "emulator", "rom": discs[0], "profile": null, "platform": "PS1", "discs": discs },
        })))
        .unwrap();
    match &f.core.game(id).unwrap().launch {
        sources::LaunchSpec::Emulator { discs: saved, .. } => assert_eq!(saved, &discs),
        other => panic!("{other:?}"),
    }
    f.core.launch_game(id, None, Some(2)).unwrap();
    assert_eq!(opened(&f), ["FF7 (USA) (Disc 3).chd", "FF7 (USA) (Disc 1).chd", "FF7 (USA) (Disc 2).chd"]);

    // Só a ação que abre os discos pergunta o disco: um arquivo (o manual) não, nem quando vira a padrão.
    assert!(f.core.launch_uses_discs(id, None).unwrap());
    f.core
        .save_game_edit(id, patch(serde_json::json!({ "actions": [exe_action("Manual", "D:/ff7.pdf", "none")] })))
        .unwrap();
    let manual = f.core.play_actions(id).unwrap()[1].action;
    assert!(!f.core.launch_uses_discs(id, Some(manual)).unwrap());
    assert!(f.core.launch_uses_discs(id, Some(edit::ActionRef::Integration)).unwrap());
    f.core.launch_game(id, Some(manual), None).unwrap();
    assert!(!f.core.launch_uses_discs(id, None).unwrap(), "a última usada é a padrão");
}

#[test]
fn ra_mode_reads_the_config_of_the_emulator_that_opens_the_game() {
    use crate::emulators::{presets, Emulators, RomFolder, RomFolders, ScanMode};
    use crate::emulators::cheevos::RaMode;
    let f = fixture();
    let roms = f.dir.path().join("roms");
    std::fs::create_dir_all(roms.join("snes")).unwrap();
    std::fs::write(roms.join("snes").join("Chrono Trigger (USA).sfc"), b"").unwrap();
    let ra_dir = f.dir.path().join("RetroArch");
    std::fs::create_dir_all(ra_dir.join("cores")).unwrap();
    std::fs::write(ra_dir.join("cores").join("snes9x_libretro.dll"), b"").unwrap();
    let ra = presets::build(presets::RETROARCH, &ra_dir.join("retroarch.exe")).unwrap();
    Emulators::save(&f.core.db, &ra).unwrap();
    let folder = RomFolder { id: None, path: roms.to_string_lossy().into_owned(), platform: None, profile_id: None, scan: ScanMode::Manual, last_scan: None };
    let fid = RomFolders::save(&f.core.db, &folder).unwrap();
    f.core.scan_roms(Some(vec![fid])).unwrap();
    let id = Games::by_source(&f.core.db, SourceId::Emulator).unwrap()[0].id;

    // O retroarch.cfg ao lado do exe vale antes das pastas do usuário.
    std::fs::write(ra_dir.join("retroarch.cfg"), "cheevos_enable = \"true\"
cheevos_hardcore_mode_enable = \"false\"
").unwrap();
    assert_eq!(f.core.ra_mode(id).unwrap(), Some(RaMode::Softcore));
    // Jogo que não abre por emulador: não sei.
    let other = add_game(&f, "77", "C:/G/x");
    assert_eq!(f.core.ra_mode(other).unwrap(), None);
}

#[test]
fn emulator_icon_comes_from_the_exe_and_is_kept() {
    let f = fixture();
    let exe = f.dir.path().join("Dolphin.exe");
    assert_eq!(f.core.emulator_icon(&exe.to_string_lossy()).unwrap(), None, "sem exe, sem ícone");
    std::fs::write(&exe, b"MZ").unwrap();
    let icon = f.core.emulator_icon(&exe.to_string_lossy()).unwrap().unwrap();
    assert!(icon.starts_with(f.dir.path().join("media").join("emulators")));
    assert_eq!(f.core.emulator_icon(&exe.to_string_lossy().to_uppercase()).unwrap(), Some(icon));
}

#[test]
fn custom_emulator_gets_a_blank_profile_and_defaults_round_trip() {
    let f = fixture();
    let dolphin = f.core.emulator_from_exe(r"C:\Emus\Dolphin.exe");
    assert_eq!(dolphin.preset.as_deref(), Some("dolphin"));
    let mut custom = f.core.emulator_from_exe(r"C:\Emus\MeuEmu.exe");
    assert_eq!((custom.name.as_str(), custom.preset.as_deref()), ("MeuEmu", None));
    assert_eq!(custom.profiles[0].args, "\"{rom}\"");
    custom.profiles[0].platforms = vec!["SNES".into()];
    let id = f.core.save_emulator(&custom).unwrap();
    let profile = f.core.list_emulators().unwrap().into_iter().find(|e| e.id == Some(id)).unwrap().profiles[0].id;
    f.core.set_emulator_default("Super Nintendo", profile).unwrap();
    assert_eq!(f.core.emulator_defaults().unwrap().get("SNES").copied(), profile);
    f.core.set_emulator_default("SNES", None).unwrap();
    assert!(f.core.emulator_defaults().unwrap().is_empty());
}

/// O rastreio escolhido na ação Emulador vale; o padrão é a pasta do emulador.
#[test]
fn emulator_action_tracking_is_honored() {
    use library::{Action, ActionKind, Tracking};
    let spec = sources::LaunchSpec::Exe { path: PathBuf::from("C:/Emu/duck.exe"), args: vec![], workdir: None };
    let emu = launch::Track::Folder(PathBuf::from("C:/Emu"));
    let action = |tracking, workdir: &str| Action {
        id: Some(1),
        name: "Emu".into(),
        is_play: true,
        kind: ActionKind::Emulator,
        tracking,
        path: String::new(),
        args: String::new(),
        workdir: workdir.into(),
        profile_id: None,
    };
    let track = |a: Option<&Action>| super::emulator_track(a, &spec, emu.clone());
    assert_eq!(track(None), emu);
    assert_eq!(track(Some(&action(Tracking::Default, ""))), emu);
    assert_eq!(track(Some(&action(Tracking::None, ""))), launch::Track::None);
    assert_eq!(track(Some(&action(Tracking::Process, ""))), launch::Track::ExeName("duck.exe".into()));
    assert_eq!(track(Some(&action(Tracking::Folder, "D:/Jogos"))), launch::Track::Folder(PathBuf::from("D:/Jogos")));
}

#[test]
fn steam_restart_turns_its_overlay_off_and_waits_to_restore() {
    let c = cap_fixture();
    let id = add_game(&c.f, "10", "C:/G/ten");
    let cfg = c.steam.join("userdata").join("10").join("config");
    std::fs::create_dir_all(&cfg).unwrap();
    let vdf = "\"UserLocalConfigStore\"\n{\n\t\"Software\"\n\t{\n\t\t\"Valve\"\n\t\t{\n\t\t\t\"Steam\"\n\t\t\t{\n\t\t\t\t\"apps\"\n\t\t\t\t{\n\t\t\t\t\t\"10\"\n\t\t\t\t\t{\n\t\t\t\t\t\t\"LastPlayed\"\t\t\"1\"\n\t\t\t\t\t}\n\t\t\t\t}\n\t\t\t}\n\t\t}\n\t}\n}\n";
    std::fs::write(cfg.join("localconfig.vdf"), vdf).unwrap();

    // Steam fechada: desliga e abre a Steam (sem -shutdown).
    c.f.core.steam_restart_overlay_off(id).unwrap();
    let text = std::fs::read_to_string(cfg.join("localconfig.vdf")).unwrap();
    assert!(text.contains("\"OverlayAppEnable\"\t\t\"0\""));
    let calls = c.f.shell.calls();
    assert!(matches!(&calls[..], [ShellCall::Spawn { exe, args, .. }] if exe.ends_with("steam.exe") && args.is_empty()));

    // Enquanto a Steam não volta, a devolução espera; com ela de volta e depois fechada, devolve.
    c.f.core.tick();
    assert!(std::fs::read_to_string(cfg.join("localconfig.vdf")).unwrap().contains("\"0\""));
    c.f.procs.set(vec![(1, PathBuf::from(r"C:\Steam\steam.exe"))]);
    c.f.core.tick();
    c.f.procs.set(vec![]);
    c.f.core.tick();
    assert_eq!(std::fs::read_to_string(cfg.join("localconfig.vdf")).unwrap(), vdf);
}

#[test]
fn steam_restart_refuses_other_stores() {
    let f = fixture();
    let exe = f.dir.path().join("x.exe");
    std::fs::write(&exe, b"x").unwrap();
    let id = f.core.add_manual_game(&exe, None).unwrap();
    assert_eq!(code(f.core.steam_restart_overlay_off(id)), "invalid_argument");
    assert!(f.shell.calls().is_empty());
}

#[test]
fn overlay_everywhere_turns_steam_off_for_good_and_back() {
    let c = cap_fixture();
    let cfg = c.steam.join("userdata").join("10").join("config");
    std::fs::create_dir_all(&cfg).unwrap();
    let vdf = "\"UserLocalConfigStore\"\n{\n\t\"system\"\n\t{\n\t\t\"EnableGameOverlay\"\t\t\"1\"\n\t}\n}\n";
    let file = cfg.join("localconfig.vdf");
    std::fs::write(&file, vdf).unwrap();
    let id = add_game(&c.f, "10", "C:/G/ten");
    assert_eq!(c.f.core.store_overlays().steam, Some(false));

    // Steam aberta: a opção vale para o overlay do Prisma, o arquivo espera a Steam fechar.
    c.f.procs.set(vec![(1, PathBuf::from(r"C:\Steam\steam.exe"))]);
    c.f.core.set_overlay_everywhere(true).unwrap();
    assert!(c.f.core.overlay_on(id));
    assert_eq!(std::fs::read_to_string(&file).unwrap(), vdf);
    c.f.procs.set(vec![]);
    c.f.core.tick();
    assert_eq!(c.f.core.store_overlays().steam, Some(true));
    // Ao contrário da sessão de jogo, não volta sozinho com a Steam fechada.
    c.f.core.tick();
    assert_eq!(c.f.core.store_overlays().steam, Some(true));
    // Religado na Steam (ou outra conta) com o launcher aberto: desliga de novo quando ela fecha.
    c.f.procs.set(vec![(1, PathBuf::from(r"C:\Steam\steam.exe"))]);
    c.f.core.tick();
    std::fs::write(&file, vdf).unwrap();
    c.f.procs.set(vec![]);
    c.f.core.tick();
    assert_eq!(c.f.core.store_overlays().steam, Some(true));

    c.f.core.set_overlay_everywhere(false).unwrap();
    assert!(!c.f.core.overlay_on(id));
    assert_eq!(std::fs::read_to_string(&file).unwrap(), vdf);
}

#[test]
fn gamebar_off_and_back_keeps_the_first_saved_values() {
    let f = fixture();
    assert!(!f.core.gamebar_off());
    f.core.set_gamebar_off(true).unwrap();
    assert!(f.core.gamebar_off());
    // Ligar de novo não troca o guardado (o de agora já é o "desligado").
    f.core.set_gamebar_off(true).unwrap();
    f.core.set_gamebar_off(false).unwrap();
    assert!(!f.core.gamebar_off());
    // Desligar sem nada guardado não mexe.
    f.core.set_gamebar_off(false).unwrap();
}

// --- Lojas (jogos comprados e não instalados) ---

mod stores_core {
    use std::collections::HashSet;

    use super::*;
    use crate::library::{Settings, StoreLinks};
    use crate::stores::{Owned, OwnedGame, Store, StoreError, StoreStatus};

    struct FakeStore {
        source: SourceId,
        connected: bool,
        result: Result<Owned, StoreError>,
        asked: Mutex<Vec<HashSet<String>>>,
    }

    fn fake(source: SourceId, result: Result<Owned, StoreError>) -> Arc<FakeStore> {
        Arc::new(FakeStore { source, connected: true, result, asked: Mutex::new(vec![]) })
    }

    fn owned(ids: &[(&str, &str)]) -> Result<Owned, StoreError> {
        Ok(Owned {
            games: ids.iter().map(|(i, n)| OwnedGame { source_id: i.to_string(), name: n.to_string() }).collect(),
            links: ids.iter().map(|(i, _)| (i.to_string(), "game".to_string())).collect(),
            incomplete: None,
        })
    }

    #[async_trait::async_trait]
    impl Store for FakeStore {
        fn source(&self) -> SourceId {
            self.source
        }
        fn status(&self) -> StoreStatus {
            StoreStatus { store: self.source, connected: self.connected, account: None, login: true }
        }
        async fn owned(&self, known: &HashSet<String>) -> Result<Owned, StoreError> {
            self.asked.lock().unwrap().push(known.clone());
            self.result.clone()
        }
    }

    fn events_of(f: &Fixture) -> Vec<CoreEvent> {
        f.events.lock().unwrap().clone()
    }

    #[tokio::test]
    async fn adds_owned_games_not_installed_and_emits_library_changed() {
        let mut f = fixture();
        let store = fake(SourceId::Epic, owned(&[("Sugar", "Sugar Game")]));
        f.core.set_stores(vec![store]);
        assert_eq!(f.core.refresh_stores().await, 1);
        let g = f.core.list_games().unwrap().into_iter().map(|s| s.game).find(|g| g.name == "Sugar Game").unwrap();
        assert!(!g.installed);
        let ev = events_of(&f);
        assert!(ev.contains(&CoreEvent::StoresStarted));
        assert!(ev.contains(&CoreEvent::StoresFinished { added: 1 }));
        assert!(ev.contains(&CoreEvent::LibraryChanged));
        // Segunda rodada: nada novo, sem LibraryChanged novo, e a loja recebe o que já se sabe.
        f.events.lock().unwrap().clear();
        assert_eq!(f.core.refresh_stores().await, 0);
        assert!(!events_of(&f).contains(&CoreEvent::LibraryChanged));
    }

    #[tokio::test]
    async fn an_unreadable_removed_list_does_not_mark_owned_games_as_seen() {
        let mut f = fixture();
        let store = fake(SourceId::Gog, owned(&[("1207", "Gwent")]));
        f.core.set_stores(vec![store.clone()]);
        Settings::set(&f.core.db, "library.removed", "{v2").unwrap();
        assert_eq!(f.core.refresh_stores().await, 0);
        assert!(store.asked.lock().unwrap().is_empty());
        assert!(StoreLinks::get(&f.core.db, SourceId::Gog, "1207").unwrap().is_none());
        // Lida de novo (a versão nova voltou), o jogo entra.
        Settings::set(&f.core.db, "library.removed", "[]").unwrap();
        assert_eq!(f.core.refresh_stores().await, 1);
    }

    #[tokio::test]
    async fn one_store_failing_does_not_stop_the_others() {
        let mut f = fixture();
        let bad = fake(SourceId::Epic, Err(StoreError::SessionExpired));
        let good = fake(SourceId::Gog, owned(&[("1207", "Gwent")]));
        f.core.set_stores(vec![bad, good]);
        assert_eq!(f.core.refresh_stores().await, 1);
        let ev = events_of(&f);
        assert!(ev.contains(&CoreEvent::StoreFailed { store: SourceId::Epic, code: "session_expired".into() }));
        assert!(ev.contains(&CoreEvent::StoresFinished { added: 1 }));
    }

    #[tokio::test]
    async fn a_store_that_stops_midway_keeps_what_came_and_reports_the_failure() {
        let mut f = fixture();
        let partial = owned(&[("1207", "Gwent")]).map(|o| Owned { incomplete: Some(StoreError::RateLimited), ..o });
        let store = fake(SourceId::Gog, partial);
        f.core.set_stores(vec![store.clone()]);
        assert_eq!(f.core.refresh_stores().await, 1);
        let ev = events_of(&f);
        assert!(ev.contains(&CoreEvent::StoreFailed { store: SourceId::Gog, code: "rate_limited".into() }));
        assert!(ev.contains(&CoreEvent::StoresFinished { added: 1 }));
        assert!(ev.contains(&CoreEvent::LibraryChanged));
        // Rodada incompleta não conta como atualização feita: a automática tenta de novo ao abrir.
        assert!(Settings::get(&f.core.db, "stores.last_run").unwrap().is_none());
        // O que já veio fica classificado: a próxima rodada não pergunta de novo.
        f.core.refresh_stores().await;
        assert!(store.asked.lock().unwrap()[1].contains("1207"));
    }

    #[tokio::test]
    async fn no_connected_store_means_no_events() {
        let mut f = fixture();
        let off = Arc::new(FakeStore {
            source: SourceId::Gog,
            connected: false,
            result: owned(&[]),
            asked: Mutex::new(vec![]),
        });
        f.core.set_stores(vec![off]);
        assert_eq!(f.core.refresh_stores().await, 0);
        assert!(events_of(&f).is_empty());
    }

    #[tokio::test]
    async fn links_are_saved_and_known_to_the_next_round() {
        let mut f = fixture();
        let store = fake(SourceId::Gog, owned(&[("1207", "Gwent")]));
        f.core.set_stores(vec![store.clone()]);
        f.core.refresh_stores().await;
        f.core.refresh_stores().await;
        assert_eq!(StoreLinks::get(&f.core.db, SourceId::Gog, "1207").unwrap().as_deref(), Some("game"));
        let asked = store.asked.lock().unwrap();
        assert!(asked[0].is_empty());
        assert!(asked[1].contains("1207"));
    }

    #[tokio::test]
    async fn automatic_refresh_waits_six_hours_after_a_success() {
        let mut f = fixture();
        let store = fake(SourceId::Epic, owned(&[("a", "A")]));
        f.core.set_stores(vec![store.clone()]);
        assert_eq!(f.core.refresh_stores_if_due().await, 1);
        f.clock.advance(3600);
        f.core.refresh_stores_if_due().await;
        assert_eq!(store.asked.lock().unwrap().len(), 1);
        f.clock.advance(6 * 3600);
        f.core.refresh_stores_if_due().await;
        assert_eq!(store.asked.lock().unwrap().len(), 2);
    }

    #[tokio::test]
    async fn stores_due_now_skips_the_six_hour_wait() {
        let mut f = fixture();
        let store = fake(SourceId::Epic, owned(&[("a", "A")]));
        f.core.set_stores(vec![store.clone()]);
        f.core.refresh_stores_if_due().await;
        f.core.stores_due_now();
        f.core.refresh_stores_if_due().await;
        assert_eq!(store.asked.lock().unwrap().len(), 2);
    }

    #[tokio::test]
    async fn failed_round_does_not_postpone_the_next_one() {
        let mut f = fixture();
        let store = fake(SourceId::Epic, Err(StoreError::Network("x".into())));
        f.core.set_stores(vec![store.clone()]);
        f.core.refresh_stores_if_due().await;
        f.core.refresh_stores_if_due().await;
        assert_eq!(store.asked.lock().unwrap().len(), 2);
    }

    #[test]
    fn install_opens_the_store_page_only_for_not_installed_games() {
        let f = fixture();
        let id = f
            .core
            .db
            .with(|c| {
                c.execute(
                    "INSERT INTO games (source, source_id, name, install_dir, launch, added_at, installed)
                     VALUES ('epic', 'Sugar', 'S', '', '{\"kind\":\"uri\",\"uri\":\"x\"}', 1, 0)",
                    [],
                )?;
                Ok(c.last_insert_rowid())
            })
            .unwrap();
        f.core.install_game(id).unwrap();
        assert_eq!(
            f.shell.calls(),
            vec![ShellCall::Uri("com.epicgames.launcher://apps/Sugar?action=install".into())]
        );
        f.core.db.with(|c| c.execute("UPDATE games SET installed = 1", [])).unwrap();
        assert_eq!(code(f.core.install_game(id)), "invalid_argument");
        let manual = f
            .core
            .db
            .with(|c| {
                c.execute(
                    "INSERT INTO games (source, source_id, name, install_dir, launch, added_at, installed)
                     VALUES ('manual', '1', 'M', '', '{\"kind\":\"uri\",\"uri\":\"x\"}', 1, 0)",
                    [],
                )?;
                Ok(c.last_insert_rowid())
            })
            .unwrap();
        assert_eq!(code(f.core.install_game(manual)), "invalid_argument");
    }

    fn names(f: &Fixture) -> Vec<String> {
        let mut v: Vec<String> = f.core.list_games().unwrap().into_iter().map(|s| s.game.name).collect();
        v.sort();
        v
    }

    fn row(f: &Fixture, source: &str, sid: &str, name: &str, installed: bool) -> i64 {
        f.core
            .db
            .with(|c| {
                c.execute(
                    "INSERT INTO games (source, source_id, name, install_dir, launch, added_at, installed)
                     VALUES (?1, ?2, ?3, '', '{\"kind\":\"uri\",\"uri\":\"x\"}', 1, ?4)",
                    rusqlite::params![source, sid, name, installed],
                )?;
                Ok(c.last_insert_rowid())
            })
            .unwrap()
    }

    #[tokio::test]
    async fn only_installed_hides_owned_games_keeps_the_rows_and_all_brings_them_back() {
        let mut f = fixture();
        let store = fake(SourceId::Epic, owned(&[("Sugar", "Sugar Game")]));
        f.core.set_stores(vec![store.clone()]);
        row(&f, "epic", "Inst", "Instalado", true);
        row(&f, "steam", "7", "Steam Owned", false);
        f.core.refresh_stores().await;
        assert_eq!(names(&f), ["Instalado", "Steam Owned", "Sugar Game"]);

        f.events.lock().unwrap().clear();
        f.core.set_setting("stores.scope.epic", "installed").unwrap();
        assert!(events_of(&f).contains(&CoreEvent::LibraryChanged));
        // Epic só instalados: o comprado some; a Steam (padrão: todos) e o instalado ficam.
        assert_eq!(names(&f), ["Instalado", "Steam Owned"]);
        assert_eq!(Games::list(&f.core.db).unwrap().len(), 3, "nada foi apagado");
        // Com "só instalados" a loja nem é consultada.
        f.core.refresh_stores().await;
        assert_eq!(store.asked.lock().unwrap().len(), 1);

        // A contagem da coleção segue o que a biblioteca mostra.
        let col = Organize::create_collection(&f.core.db, "C").unwrap();
        for g in Games::list(&f.core.db).unwrap() {
            Organize::add_to_collection(&f.core.db, col, g.id).unwrap();
        }
        assert_eq!(f.core.list_collections().unwrap()[0].game_count, 2);
        f.core.set_setting("stores.scope.epic", "all").unwrap();
        assert_eq!(f.core.list_collections().unwrap()[0].game_count, 3);
        assert_eq!(names(&f), ["Instalado", "Steam Owned", "Sugar Game"]);
        f.core.set_setting("stores.scope.steam", "installed").unwrap();
        assert_eq!(names(&f), ["Instalado", "Sugar Game"]);
    }

    #[test]
    fn a_joined_entry_stays_while_any_of_its_stores_shows() {
        let f = fixture();
        let steam = row(&f, "steam", "1", "Hades", false);
        let gog = row(&f, "gog", "2", "Hades", false);
        Entries::auto_group(&f.core.db).unwrap();
        let col = Organize::create_collection(&f.core.db, "C").unwrap();
        Organize::add_to_collection(&f.core.db, col, steam).unwrap();
        let count = || f.core.list_collections().unwrap()[0].game_count;
        for s in ["steam", "gog"] {
            f.core.set_setting(&format!("stores.scope.{s}"), "installed").unwrap();
        }
        assert!(names(&f).is_empty(), "nenhuma loja instalada: a entrada some");
        assert_eq!(count(), 0);
        // A GOG instalada mantém a entrada, mesmo com a principal (Steam) escondida.
        f.core.db.with(|c| c.execute("UPDATE games SET installed = 1 WHERE id = ?1", [gog])).unwrap();
        assert_eq!(names(&f), ["Hades"]);
        assert_eq!(count(), 1, "a coleção conta a entrada que aparece");
        f.core.db.with(|c| c.execute("UPDATE games SET installed = 0 WHERE id = ?1", [gog])).unwrap();
        // Uma loja em "todos" também mantém.
        f.core.set_setting("stores.scope.gog", "all").unwrap();
        assert_eq!(names(&f), ["Hades"]);
    }
}

// ---- Plano 18: PCGamingWiki e HDR do Prisma ----

async fn pcgw_server(api: &str) -> wiremock::MockServer {
    use serde_json::json;
    use wiremock::matchers::{method, path, query_param};
    use wiremock::{Mock, MockServer, ResponseTemplate};
    let server = MockServer::start().await;
    // O ID da Steam leva à página pelo redirecionamento do wiki.
    Mock::given(method("GET"))
        .and(path("/api/appid.php"))
        .and(query_param("appid", "620"))
        .respond_with(ResponseTemplate::new(302).insert_header("Location", format!("{}/wiki/Portal_2", server.uri())))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/wiki/Portal_2"))
        .respond_with(ResponseTemplate::new(200).set_body_string("<html></html>"))
        .mount(&server)
        .await;
    let wikitext = format!("{{{{API\n|direct3d versions = {api}\n}}}}\n{{{{Video\n|hdr = false\n}}}}");
    Mock::given(method("GET"))
        .and(query_param("action", "parse"))
        .and(query_param("page", "Portal 2"))
        .respond_with(ResponseTemplate::new(200).set_body_json(
            json!({"parse": {"title": "Portal 2", "wikitext": {"*": wikitext}, "sections": []}}),
        ))
        .mount(&server)
        .await;
    server
}

fn pcgw_changes(f: &Fixture) -> usize {
    f.events.lock().unwrap().iter().filter(|e| matches!(e, CoreEvent::PcgwChanged { .. })).count()
}

#[tokio::test]
async fn pcgw_refresh_stores_emits_respects_ttl_and_fills_dx9() {
    let server = pcgw_server("9").await;
    let mut f = fixture();
    f.core.set_pcgw_base(&server.uri());
    let id = add_game(&f, "620", "C:/Steam/common/Portal 2");
    assert_eq!(f.core.game_pcgw(id).unwrap().state, None);

    assert!(f.core.refresh_pcgw(id, false).await);
    let v = f.core.game_pcgw(id).unwrap();
    assert_eq!(v.state, Some(PcgwState::Ok));
    assert!(v.eligible && v.url.ends_with("/wiki/Portal_2"), "{}", v.url);
    assert_eq!(v.data.unwrap().api, ["dx9"]);
    assert_eq!(pcgw_changes(&f), 1);
    assert_eq!(f.core.graphics_api(id).unwrap().as_deref(), Some("dx9"));

    // Dentro do prazo não pergunta de novo; forçar também espera 1 minuto.
    assert!(!f.core.refresh_pcgw(id, false).await);
    f.clock.advance(30);
    assert!(!f.core.refresh_pcgw(id, true).await);
    f.clock.advance(31);
    assert!(f.core.refresh_pcgw(id, true).await);
    assert_eq!(pcgw_changes(&f), 2);
    // Passou a validade (7 dias): pergunta sem forçar.
    f.clock.advance(7 * 86_400 + 1);
    assert!(f.core.refresh_pcgw(id, false).await);
    // Dado gravado por uma versão sem as pastas: busca de novo na hora, mesmo dentro do prazo.
    f.core.db.with(|c| c.execute("UPDATE pcgw SET data = '{\"api\":[]}'", [])).unwrap();
    assert!(f.core.refresh_pcgw(id, false).await);
    assert!(f.core.game_pcgw(id).unwrap().data.is_some());
}

#[test]
fn open_pcgw_path_opens_only_stored_folders_that_exist() {
    use crate::library::{GamePath, Pcgw, PcgwData};
    let f = fixture();
    let id = add_game(&f, "620", "C:/Steam/common/Portal 2");
    let tmp = tempfile::tempdir().unwrap();
    let here = |p: &str| GamePath { system: "Windows".into(), path: p.into() };
    let data = PcgwData {
        config: vec![here(&tmp.path().to_string_lossy()), here(r"HKEY_CURRENT_USER\Software\X")],
        saves: vec![here(&tmp.path().join("nope").to_string_lossy())],
        ..PcgwData::default()
    };
    // Sem dado guardado não há o que abrir.
    assert_eq!(code(f.core.open_pcgw_path(id, PcgwPathKind::Config, 0)), "not_found");
    Pcgw::put_ok(&f.core.db, id, "Portal_2", &data, f.clock.now()).unwrap();

    f.core.open_pcgw_path(id, PcgwPathKind::Config, 0).unwrap();
    assert_eq!(f.shell.calls(), vec![ShellCall::Uri(tmp.path().to_string_lossy().into_owned())]);
    // Chave do registro, pasta que não existe e índice fora da lista: nada abre.
    assert_eq!(code(f.core.open_pcgw_path(id, PcgwPathKind::Config, 1)), "not_found");
    assert_eq!(code(f.core.open_pcgw_path(id, PcgwPathKind::Saves, 0)), "not_found");
    assert_eq!(code(f.core.open_pcgw_path(id, PcgwPathKind::Saves, 9)), "not_found");
    assert_eq!(f.shell.calls().len(), 1);
}

#[tokio::test]
async fn pcgw_newer_direct3d_does_not_mark_dx9() {
    let server = pcgw_server("9, 11").await;
    let mut f = fixture();
    f.core.set_pcgw_base(&server.uri());
    let id = add_game(&f, "620", "C:/Steam/common/Portal 2");
    assert!(f.core.refresh_pcgw(id, false).await);
    assert_eq!(f.core.graphics_api(id).unwrap(), None);
}

#[tokio::test]
async fn pcgw_blocked_keeps_last_good_data_and_ineligible_games_are_skipped() {
    let server = pcgw_server("11").await;
    let mut f = fixture();
    f.core.set_pcgw_base(&server.uri());
    let id = add_game(&f, "620", "C:/Steam/common/Portal 2");
    assert!(f.core.refresh_pcgw(id, false).await);

    server.reset().await;
    wiremock::Mock::given(wiremock::matchers::method("GET"))
        .respond_with(wiremock::ResponseTemplate::new(403).set_body_string("Just a moment..."))
        .mount(&server)
        .await;
    f.clock.advance(7 * 86_400 + 1);
    assert!(f.core.refresh_pcgw(id, false).await);
    let v = f.core.game_pcgw(id).unwrap();
    assert_eq!(v.state, Some(PcgwState::Blocked));
    assert_eq!(v.data.unwrap().api, ["dx11"], "o último dado bom continua");

    // Emulador e recomp não têm página no wiki: nem consulta.
    let g = ImportedGame {
        source: SourceId::Emulator,
        source_id: "e1".into(),
        name: "Rom".into(),
        install_dir: PathBuf::from("C:/Roms"),
        launch: sources::LaunchSpec::Uri { uri: "x://rom".into() },
    };
    let eid = Games::reconcile(&f.core.db, f.clock.as_ref(), SourceId::Emulator, &[g]).unwrap().added[0];
    assert!(!f.core.refresh_pcgw(eid, true).await);
    assert!(!f.core.game_pcgw(eid).unwrap().eligible);
}

/// Buscador falso do PCGamingWiki (no app é a janela WebView2).
struct FakePcgw(fn() -> Result<serde_json::Value, crate::metadata::PcgwError>);

#[async_trait::async_trait]
impl crate::metadata::PcgwFetch for FakePcgw {
    async fn get_json(&self, _url: &str) -> Result<serde_json::Value, crate::metadata::PcgwError> {
        (self.0)()
    }
    async fn final_url(&self, _url: &str) -> Result<String, crate::metadata::PcgwError> {
        (self.0)().map(|_| String::new())
    }
}

#[tokio::test]
async fn pcgw_verify_is_stored_and_asked_again_right_after() {
    use crate::metadata::PcgwError;
    let mut f = fixture();
    f.core.set_pcgw_fetch(Arc::new(FakePcgw(|| Err(PcgwError::Verify))));
    let id = add_game(&f, "620", "C:/Steam/common/Portal 2");
    assert!(f.core.refresh_pcgw(id, false).await);
    assert_eq!(f.core.game_pcgw(id).unwrap().state, Some(PcgwState::Verify));

    // A pessoa passou pela verificação: o "forçar" logo em seguida pergunta, sem esperar 1 minuto.
    // A página respondeu 403: barrado.
    f.core.set_pcgw_fetch(Arc::new(FakePcgw(|| crate::metadata::pcgw_page_reply(Some((403, "Just a moment...".into()))).map(Into::into))));
    assert!(f.core.refresh_pcgw(id, true).await);
    assert_eq!(f.core.game_pcgw(id).unwrap().state, Some(PcgwState::Blocked));
    assert!(!f.core.refresh_pcgw(id, true).await, "fora do Verify o minuto vale");
}

#[tokio::test]
async fn pcgw_page_timeout_is_blocked() {
    let mut f = fixture();
    f.core.set_pcgw_fetch(Arc::new(FakePcgw(|| crate::metadata::pcgw_page_reply(None).map(Into::into))));
    let id = add_game(&f, "620", "C:/Steam/common/Portal 2");
    assert!(f.core.refresh_pcgw(id, false).await);
    assert_eq!(f.core.game_pcgw(id).unwrap().state, Some(PcgwState::Blocked));
}

/// Prisma falso pelo pipe: responde `launch.hdr` e guarda o que recebeu.
fn fake_prisma(
    tag: &str,
    answer: prisma_link::Reply,
) -> (String, std::sync::mpsc::Receiver<prisma_link::Request>) {
    let name = format!(r"\\.\pipe\prisma-link-test-hdr-{tag}-{}", std::process::id());
    let (tx, rx) = std::sync::mpsc::channel();
    let n = name.clone();
    std::thread::spawn(move || {
        let info = prisma_link::ServerInfo { app_version: "1.11.2".into(), caps: vec!["launch.hdr".into()] };
        let tx = Mutex::new(tx);
        let _ = prisma_link::serve(&n, info, move |req| {
            let _ = tx.lock().unwrap().send(req.clone());
            Some(answer.clone())
        });
    });
    (name, rx)
}

fn core_with_prisma(pipe: String) -> (Fixture, PathBuf) {
    use std::time::{Duration, Instant};
    let dir = tempfile::tempdir().unwrap();
    let clock = Arc::new(FakeClock::new(1_000));
    let shell = Arc::new(RecordingShell::new());
    let procs = Arc::new(FakeProcesses::new());
    let events = Arc::new(Mutex::new(Vec::new()));
    let e = events.clone();
    let sink: EventSink = Arc::new(move |ev| e.lock().unwrap().push(ev));
    let mut deps = deps_with(&clock, shell.clone(), &procs, dir.path().join("epic"));
    deps.prisma_pipe = Some(pipe);
    let core = Core::with_deps(paths(dir.path()), sink, deps).unwrap();
    let start = Instant::now();
    while !events.lock().unwrap().iter().any(|ev| matches!(ev, CoreEvent::PrismaChanged { status } if status.connected)) {
        assert!(start.elapsed() < Duration::from_secs(5), "o Prisma não conectou");
        std::thread::sleep(Duration::from_millis(10));
    }
    let game_dir = dir.path().join("Jogo");
    std::fs::create_dir_all(&game_dir).unwrap();
    let exe = game_dir.join("jogo.exe");
    std::fs::write(&exe, b"x").unwrap();
    let f = Fixture { dir, core, clock, shell, procs, events, log: Default::default() };
    (f, exe)
}

#[test]
fn launch_by_prisma_hdr_skips_the_shell_and_still_tracks_the_session() {
    let (pipe, rx) = fake_prisma("ok", prisma_link::Reply::Done);
    let (f, exe) = core_with_prisma(pipe);
    let id = f.core.add_manual_game(&exe, None).unwrap();

    f.core.launch_game(id, None, None).unwrap();
    // O Prisma recebeu o pedido com o exe do jogo e o launcher não abriu nada por conta própria.
    match rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap() {
        prisma_link::Request::LaunchGame { exe: got, args, working_dir: None } => {
            assert_eq!(PathBuf::from(got), exe);
            assert!(args.is_empty());
        }
        other => panic!("pedido inesperado: {other:?}"),
    }
    assert!(f.shell.calls().is_empty(), "{:?}", f.shell.calls());
    assert_eq!(f.core.game_detail(id).unwrap().overrides.get("hdr.prisma").map(String::as_str), Some("1"));
    assert!(f.core.has_active_session());

    // O processo aparece (quem o abriu não importa): vira sessão, entra em running_games e o tempo fecha.
    f.procs.set(vec![(7, exe.clone())]);
    f.clock.advance(2);
    f.core.tick();
    assert!(f.events.lock().unwrap().contains(&CoreEvent::SessionStarted { game_id: id }));
    assert_eq!(f.core.running_games(), vec![(id, 7)]);
    f.clock.advance(120);
    f.core.tick();
    f.procs.set(vec![]);
    f.clock.advance(6);
    f.core.tick();
    assert!(f.core.running_games().is_empty());
    let detail = f.core.game_detail(id).unwrap();
    assert_eq!((detail.sessions.len(), detail.sessions[0].seconds), (1, 120));
}

#[test]
fn prisma_refusing_hdr_falls_back_to_the_shell_without_the_marker() {
    let (pipe, _rx) = fake_prisma(
        "no",
        prisma_link::Reply::Failed { code: "not_supported".into(), reason: "outro HDR".into() },
    );
    let (f, exe) = core_with_prisma(pipe);
    let id = f.core.add_manual_game(&exe, None).unwrap();
    // Uma marca antiga de um lançamento pelo Prisma não pode ficar.
    Games::set_override(&f.core.db, id, "hdr.prisma", Some("1")).unwrap();
    f.core.launch_game(id, None, None).unwrap();
    assert_eq!(f.shell.calls().len(), 1, "o launcher abre como sempre");
    assert!(!f.core.game_detail(id).unwrap().overrides.contains_key("hdr.prisma"));
}

#[test]
fn same_game_in_two_stores_lists_as_one_entry_with_summed_time_and_sessions() {
    let f = fixture();
    let steam = add_game(&f, "1", "C:/G/one");
    let gog_game = ImportedGame {
        source: SourceId::Gog,
        source_id: "9".into(),
        name: "Game 1".into(),
        install_dir: PathBuf::from("C:/GOG/one"),
        launch: sources::LaunchSpec::Uri { uri: "goggalaxy://openGameView/9".into() },
    };
    let gog = Games::reconcile(&f.core.db, f.clock.as_ref(), SourceId::Gog, &[gog_game]).unwrap().added[0];
    library::Entries::auto_group(&f.core.db).unwrap();
    let now = f.clock.now();
    for (id, at) in [(steam, now - 500), (gog, now - 100)] {
        let s = Sessions::open(&f.core.db, id, at).unwrap();
        Sessions::close(&f.core.db, s, at + 40).unwrap();
    }

    let list = f.core.list_games().unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!((list[0].id, list[0].playtime_secs, list[0].last_played), (steam, 80, Some(now - 60)));
    let stores: Vec<_> = list[0].stores.iter().map(|s| (s.id, s.source)).collect();
    assert_eq!(stores, [(steam, SourceId::Steam), (gog, SourceId::Gog)]);

    let d = f.core.game_detail(steam).unwrap();
    assert_eq!((d.session_count, d.sessions.len(), d.sessions[0].started_at), (2, 2, now - 100));

    f.core.set_default_store(steam, Some(gog)).unwrap();
    assert_eq!(f.core.list_games().unwrap()[0].store_default, Some(gog));
    assert_eq!(code(f.core.set_default_store(steam, Some(999))), "invalid_argument");
    f.core.separate_game(gog).unwrap();
    assert_eq!(f.core.list_games().unwrap().len(), 2);
}

#[test]
fn game_menu_opens_only_folders_that_exist_and_uninstalls_by_store() {
    let f = fixture();
    let install = f.dir.path().join("game");
    std::fs::create_dir_all(install.join("saves")).unwrap();
    // Uma importação só: outra chamada de `reconcile` daria o 620 como desinstalado.
    let game = |sid: &str, dir: PathBuf| ImportedGame {
        source: SourceId::Steam,
        source_id: sid.into(),
        name: format!("Game {sid}"),
        install_dir: dir,
        launch: sources::LaunchSpec::Uri { uri: format!("steam://rungameid/{sid}") },
    };
    let both = [game("620", install.clone()), game("9", f.dir.path().join("nada"))];
    let added = Games::reconcile(&f.core.db, f.clock.as_ref(), SourceId::Steam, &both).unwrap().added;
    let (id, gone) = (added[0], added[1]);

    let info = f.core.game_menu_info(id).unwrap();
    assert_eq!(info.folders, vec![GameFolder::Install, GameFolder::Saves]);
    assert_eq!(info.uninstall, vec![id]);
    assert!(f.core.game_menu_info(gone).unwrap().folders.is_empty());

    f.core.open_game_folder(id, GameFolder::Saves).unwrap();
    assert_eq!(code(f.core.open_game_folder(id, GameFolder::Captures)), "not_found");
    f.core.uninstall_game(id).unwrap();
    assert_eq!(
        f.shell.calls(),
        vec![
            ShellCall::Uri(install.join("saves").to_string_lossy().into_owned()),
            ShellCall::Uri("steam://uninstall/620".into()),
        ]
    );
}

#[test]
fn desktop_shortcut_opens_the_game_through_the_launcher() {
    let f = fixture();
    let id = add_game(&f, "620", "C:/x");
    let desk = f.dir.path().join("desk");
    std::fs::create_dir_all(&desk).unwrap();
    let path = f.core.create_desktop_shortcut(id, &desk, Path::new("C:/p.exe")).unwrap();
    assert_eq!(path, desk.join("Game 620.url"));
    let text = std::fs::read_to_string(&path).unwrap();
    assert!(text.contains(&format!("URL={}", game_menu::play_link(id))));

    // De novo: refaz o mesmo arquivo. O atalho da Steam com o mesmo nome fica intacto.
    assert_eq!(f.core.create_desktop_shortcut(id, &desk, Path::new("C:/p.exe")).unwrap(), path);
    std::fs::write(&path, "[InternetShortcut]
URL=steam://rungameid/620
").unwrap();
    let other = f.core.create_desktop_shortcut(id, &desk, Path::new("C:/p.exe")).unwrap();
    assert_eq!(other, desk.join("Game 620 (2).url"));
    assert!(std::fs::read_to_string(&path).unwrap().contains("steam://"));
}

#[test]
fn removed_game_leaves_the_library_and_its_art() {
    let f = fixture();
    let id = add_game(&f, "620", "C:/x");
    let art = f.core.media.dir(id);
    std::fs::create_dir_all(&art).unwrap();
    f.core.remove_game(id).unwrap();
    assert!(Games::get(&f.core.db, id).unwrap().is_none());
    assert!(!art.exists());
    assert_eq!(code(f.core.remove_game(id)), "not_found");
}

#[test]
fn requeue_games_metadata_only_touches_the_chosen_games() {
    let f = fixture();
    let a = add_game(&f, "1", "C:/a");
    let b = add_game(&f, "2", "C:/b");
    for id in [a, b] {
        Games::set_metadata_state(&f.core.db, id, MetadataState::Done).unwrap();
    }
    assert_eq!(f.core.requeue_games_metadata(&[a, 999]).unwrap(), 1);
    assert_eq!(f.core.game(a).unwrap().metadata_state, MetadataState::Pending);
    assert_eq!(f.core.game(b).unwrap().metadata_state, MetadataState::Done);
}

/// Prisma novo: avisa das opções mudadas lá (`watch`) e já grava as capturas na pasta do jogo.
#[cfg(windows)]
#[test]
fn prisma_watch_and_game_dirs() {
    use std::time::{Duration, Instant};
    let name = format!(r"\\.\pipe\prisma-link-test-watch-{}", std::process::id());
    let (etx, erx) = std::sync::mpsc::channel();
    let n = name.clone();
    std::thread::spawn(move || {
        let caps = vec!["watch".into(), "capture.game_dirs".into()];
        let info = prisma_link::ServerInfo { app_version: "1.12.0".into(), caps };
        let _ = prisma_link::serve_events(&n, info, &erx, |_| None, || {});
    });
    let (f, _) = core_with_prisma(name);
    let id = add_game(&f, "1", "C:/G/one");
    let other = add_game(&f, "2", "C:/G/two");
    f.core.set_setting(&launch::exe_key(id), r"C:\G\one\Jogo.EXE").unwrap();
    f.core.set_setting(&launch::exe_key(other), r"C:\G\two\outro.exe").unwrap();

    // O `Watch` pode chegar depois do primeiro aviso (o Prisma joga fora os de antes): manda até passar.
    let start = Instant::now();
    let changed = || -> Vec<i64> {
        let ev = f.events.lock().unwrap();
        assert!(!ev.iter().any(|e| matches!(e, CoreEvent::PrismaExeOptionsChanged { .. })));
        ev.iter()
            .filter_map(|e| match e {
                CoreEvent::PrismaOptionsChanged { game_id } => Some(*game_id),
                _ => None,
            })
            .collect()
    };
    while changed().is_empty() {
        assert!(start.elapsed() < Duration::from_secs(5), "o aviso não chegou");
        let _ = etx.send(prisma_link::Reply::OptionsChanged { exe: "jogo.exe".into() });
        std::thread::sleep(Duration::from_millis(50));
    }
    assert!(changed().iter().all(|g| *g == id));

    // `exe: ""` vem quando a gravação muda no Prisma; notifica as telas sem filtrar por exe.
    let _ = etx.send(prisma_link::Reply::OptionsChanged { exe: String::new() });
    let start = Instant::now();
    while !changed().contains(&0) {
        assert!(start.elapsed() < Duration::from_secs(5), "o aviso global não chegou");
        std::thread::sleep(Duration::from_millis(20));
    }

    // Com `capture.game_dirs` o launcher não move nada.
    let shots = f.dir.path().join("prisma");
    std::fs::create_dir_all(&shots).unwrap();
    let dirs = serde_json::json!({ "shots": shots, "replays": shots }).to_string();
    f.core.set_setting("prisma.capture_dirs", &dirs).unwrap();
    session(&f, id, 500, 900);
    let loose = put(&shots, "Prisma_shot.png", 600, b"x");
    assert_eq!(f.core.organize_captures(id), 0);
    assert!(loose.is_file());
}

#[test]
fn save_path_expands_pcgw_placeholders_and_stops_at_unknown_ones() {
    let var = |k: &str| match k {
        "APPDATA" => Some(r"C:\Users\Ana\AppData\Roaming".to_owned()),
        "USERNAME" => Some("Ana".to_owned()),
        _ => None,
    };
    assert_eq!(
        super::expand_save_path(r"%APPDATA%\Hades II\<user-id>\save", "", var),
        PathBuf::from(r"C:\Users\Ana\AppData\Roaming\Hades II\")
    );
    assert_eq!(super::expand_save_path(r"<path-to-game>\save", r"D:\Jogos\X", var), PathBuf::from(r"D:\Jogos\X\save"));
    assert_eq!(super::expand_save_path(r"C:\<username>\%NADA%\x", "", var), PathBuf::from(r"C:\Ana\%NADA%\x"));
    assert_eq!(
        super::command_exe(r#""C:\Program Files\Prisma\Prisma.exe" "%1""#),
        Some(PathBuf::from(r"C:\Program Files\Prisma\Prisma.exe"))
    );
    assert_eq!(super::command_exe(r"C:\Prisma\Prisma.exe %1"), Some(PathBuf::from(r"C:\Prisma\Prisma.exe")));
}

/// Jogos instalados das lojas alimentam `cap::GAMES` na conexão e após alterações, e `controllers` funciona sem exe.
#[cfg(windows)]
#[test]
fn store_games_feed_prisma_and_controllers_toggle_without_game_id() {
    use std::time::{Duration, Instant};
    let name = format!(r"\\.\pipe\prisma-link-test-games-{}", std::process::id());
    let (tx, rx) = std::sync::mpsc::channel();
    let n = name.clone();
    std::thread::spawn(move || {
        let info = prisma_link::ServerInfo {
            app_version: "2.0.0".into(),
            caps: vec![
                prisma_link::cap::GAMES.into(),
                prisma_link::cap::CONTROLLERS.into(),
                prisma_link::cap::CONTROLLERS_MAPPING.into(),
            ],
        };
        let _ = prisma_link::serve(&n, info, move |req| {
            let reply = match &req {
                prisma_link::Request::Controllers => prisma_link::Reply::Controllers {
                    pads: vec![prisma_link::Controller {
                        name: "Xbox".into(),
                        link: "usb".into(),
                        battery: Some(100),
                        charging: false,
                        wired: true,
                        rate_hz: Some(250),
                        p99_us: None,
                    }],
                },
                prisma_link::Request::PadProfiles => prisma_link::Reply::PadProfiles {
                    profiles: vec!["Base".into()],
                    active: "Base".into(),
                    mapping: true,
                    stopped: false,
                    bridge: true,
                },
                prisma_link::Request::PadMap { on } => prisma_link::Reply::Toggled {
                    on: on.unwrap_or(true),
                },
                _ => prisma_link::Reply::Done,
            };
            let _ = tx.send(req);
            Some(reply)
        });
    });

    let (f, _) = core_with_prisma(name);
    // Na conexão inicial veio um lote vazio (`first: true`).
    let first = rx.recv_timeout(Duration::from_secs(3)).unwrap();
    assert_eq!(first, prisma_link::Request::Games { games: vec![], first: true });

    // Adiciona jogo da Steam e marca exe + tamanho: mudança na biblioteca reenvia.
    let id = add_game(&f, "777", r"D:\Steam\Hades");
    f.core.set_override(id, "install_size", Some("123456")).unwrap();
    f.core.set_setting(&launch::exe_key(id), r"D:\Steam\Hades\Hades.exe").unwrap();
    f.core.import_library();

    let start = Instant::now();
    let mut got = None;
    while start.elapsed() < Duration::from_secs(3) {
        if let Ok(prisma_link::Request::Games { games, first: true }) = rx.recv_timeout(Duration::from_millis(100))
            && games.iter().any(|g| g.exe == r"D:\Steam\Hades\Hades.exe" && g.store == "Steam" && g.size == 123456)
        {
            got = Some(games);
            break;
        }
    }
    assert!(got.is_some(), "jogo da loja não foi enviado após import_library");

    let ctrl = f.core.prisma_controllers().unwrap();
    assert_eq!(ctrl.pads.len(), 1);
    assert_eq!(ctrl.pads[0].rate_hz, Some(250));
    let pad = ctrl.pad.unwrap();
    assert!(pad.mapping && pad.bridge);
    assert_eq!(f.core.prisma_set(0, prisma::PrismaSet::PadMap(Some(false))).unwrap().on, Some(false));
}

#[cfg(windows)]
#[test]
fn grouped_hidden_entry_and_tracker_exe_sync_prisma_games() {
    use std::time::{Duration, Instant};
    let name = format!(r"\\.\pipe\prisma-link-test-sync-rules-{}", std::process::id());
    let (tx, rx) = std::sync::mpsc::channel();
    let n = name.clone();
    std::thread::spawn(move || {
        let info = prisma_link::ServerInfo {
            app_version: "2.0.0".into(),
            caps: vec![prisma_link::cap::GAMES.into()],
        };
        let _ = prisma_link::serve(&n, info, move |req| {
            let _ = tx.send(req);
            Some(prisma_link::Reply::Done)
        });
    });

    let (f, _) = core_with_prisma(name);
    assert_eq!(
        rx.recv_timeout(Duration::from_secs(3)).unwrap(),
        prisma_link::Request::Games { games: vec![], first: true }
    );

    let games_in = [("10", r"D:\Steam\DuoA"), ("20", r"D:\Steam\DuoB"), ("30", r"D:\Steam\Solo")].map(|(sid, dir)| {
        ImportedGame {
            source: SourceId::Steam,
            source_id: sid.into(),
            name: format!("Game {sid}"),
            install_dir: PathBuf::from(dir),
            launch: sources::LaunchSpec::Uri {
                uri: format!("steam://rungameid/{sid}"),
            },
        }
    });
    let added = Games::reconcile(&f.core.db, f.clock.as_ref(), SourceId::Steam, &games_in).unwrap().added;
    let (a, b, c) = (added[0], added[1], added[2]);
    f.core.set_setting(&launch::exe_key(b), r"D:\Steam\DuoB\Duo.exe").unwrap();
    f.core.set_setting(&launch::exe_key(c), r"D:\Steam\Solo\Solo.exe").unwrap();

    // Entrada agrupada e oculta esconde todas as lojas do grupo na lista enviada ao Prisma.
    f.core.set_hidden(a, true).unwrap();
    f.core.join_games(a, b).unwrap();
    let wait_for = |pred: &dyn Fn(&[prisma_link::StoreGame]) -> bool| {
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(3) {
            if let Ok(prisma_link::Request::Games { games, first: true }) =
                rx.recv_timeout(Duration::from_millis(100))
                && pred(&games)
            {
                return true;
            }
        }
        false
    };
    assert!(wait_for(&|gs| {
        gs.iter().any(|g| g.exe.ends_with("Solo.exe")) && !gs.iter().any(|g| g.exe.ends_with("Duo.exe"))
    }));

    // Separar tira da entrada oculta; o exe descoberto pelo Tracker em seguida também sincroniza.
    f.core.separate_game(b).unwrap();
    assert!(wait_for(&|gs| {
        gs.iter().any(|g| g.exe.ends_with("Duo.exe")) && gs.iter().any(|g| g.exe.ends_with("Solo.exe"))
    }));

    f.core.set_hidden(a, false).unwrap();
    f.core.launch_game(a, None, None).unwrap();
    f.procs.set(vec![(42, PathBuf::from(r"D:\Steam\DuoA\DuoA.exe"))]);
    f.core.tick();
    assert!(wait_for(&|gs| gs.iter().any(|g| g.exe == r"D:\Steam\DuoA\DuoA.exe")));
}

#[cfg(windows)]
#[test]
fn exe_index_notifies_all_matching_games_and_invalidates_on_changes() {
    use std::time::{Duration, Instant};
    let name = format!(r"\\.\pipe\prisma-link-test-exe-idx-{}", std::process::id());
    let (etx, erx) = std::sync::mpsc::channel();
    let n = name.clone();
    std::thread::spawn(move || {
        let info = prisma_link::ServerInfo {
            app_version: "1.12.0".into(),
            caps: vec!["watch".into()],
        };
        let _ = prisma_link::serve_events(&n, info, &erx, |_| None, || {});
    });
    let (f, _) = core_with_prisma(name);
    let g1 = add_game(&f, "101", "C:/G/one");
    let g2 = add_game(&f, "102", "C:/G/two");
    let g3_dir = f.dir.path().join("manual_exe");
    std::fs::create_dir_all(&g3_dir).unwrap();
    let exe3 = g3_dir.join("shared.exe");
    std::fs::write(&exe3, b"exe").unwrap();
    f.core.set_setting(&launch::exe_key(g1), r"C:\G\one\SHARED.EXE").unwrap();
    f.core.set_override(
        g2,
        "launch",
        Some(&serde_json::to_string(&sources::LaunchSpec::Exe {
            path: PathBuf::from(r"D:\Alt\shared.exe"),
            args: vec![],
            workdir: None,
        }).unwrap()),
    ).unwrap();
    let g3 = f.core.add_manual_game(&exe3, Some("Manual".into())).unwrap();

    let wait_ids = |want: Vec<i64>| {
        let start = Instant::now();
        loop {
            let got: std::collections::BTreeSet<i64> = f
                .events
                .lock()
                .unwrap()
                .iter()
                .filter_map(|e| match e {
                    CoreEvent::PrismaOptionsChanged { game_id } if *game_id > 0 => Some(*game_id),
                    _ => None,
                })
                .collect();
            if want.iter().all(|id| got.contains(id)) {
                return got;
            }
            assert!(start.elapsed() < Duration::from_secs(5), "faltaram jogos no exe_index: got={got:?}");
            let _ = etx.send(prisma_link::Reply::OptionsChanged { exe: "shared.exe".into() });
            std::thread::sleep(Duration::from_millis(40));
        }
    };
    let got = wait_ids(vec![g1, g2, g3]);
    assert_eq!(got, [g1, g2, g3].into_iter().collect());

    // Limpa eventos e muda o exe do g1: o índice deve invalidar e notificar só g2 e g3.
    f.events.lock().unwrap().clear();
    f.core.set_setting(&launch::exe_key(g1), r"C:\G\one\other.exe").unwrap();
    let start = Instant::now();
    loop {
        let _ = etx.send(prisma_link::Reply::OptionsChanged { exe: "shared.exe".into() });
        std::thread::sleep(Duration::from_millis(40));
        let got: Vec<i64> = f
            .events
            .lock()
            .unwrap()
            .iter()
            .filter_map(|e| match e {
                CoreEvent::PrismaOptionsChanged { game_id } if *game_id > 0 => Some(*game_id),
                _ => None,
            })
            .collect();
        if got.contains(&g2) && got.contains(&g3) {
            assert!(!got.contains(&g1), "g1 não deveria mais aparecer para shared.exe");
            break;
        }
        assert!(start.elapsed() < Duration::from_secs(5), "mudança no exe_key não invalidou o índice");
    }
}

#[cfg(windows)]
#[test]
fn saves_orchestration_covers_secondary_steam_conflict_cold_launch_grouped_outside_and_races() {
    use prisma_link::{Reply, Request, SaveSlot, SaveState, SaveTarget, cap};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::time::{Duration, Instant};

    let name = format!(r"\\.\pipe\prisma-link-test-saves-core-{}", std::process::id());
    let (tx, rx) = std::sync::mpsc::channel();
    let conflict_mode = Arc::new(AtomicBool::new(true));
    let fail_restore = Arc::new(AtomicBool::new(false));
    let cm = conflict_mode.clone();
    let fr = fail_restore.clone();
    let n = name.clone();
    std::thread::spawn(move || {
        let info = prisma_link::ServerInfo {
            app_version: "2.4.0".into(),
            caps: vec![cap::SAVES.into(), cap::SAVES_GAMES.into(), cap::POWER_PLAN.into()],
        };
        let _ = prisma_link::serve(&n, info, move |req| {
            let _ = tx.send(req.clone());
            match req {
                Request::SetPowerPlan { .. } => Some(Reply::Done),
                Request::SaveConfig { target, on, pc, steam_mode, .. } => {
                    let job = if on == Some(true) || steam_mode.is_some() { 1 } else { 0 };
                    let _ = target;
                    Some(Reply::SaveConfig {
                        pc: pc.unwrap_or_else(|| "PC-MAIN".into()),
                        keep_default: 10,
                        on: on.unwrap_or(true),
                        keep: None,
                        steam_mode_default: prisma_link::SteamMode::Together,
                        steam_mode: None,
                        steam_cloud_off: false,
                        job,
                        steam_back: vec![],
                    })
                }
                Request::SaveStatus { job: 1 } => Some(Reply::SaveJob {
                    job: 1,
                    state: SaveState::Done {
                        slot: None,
                        files: 0,
                        states: 0,
                        path: None,
                        state_from: None,
                        steam_back: vec![],
                        slots: None,
                        games: None,
                        emulators: None,
                    },
                }),
                Request::SaveSync { .. } => {
                    let state = if cm.load(Ordering::Relaxed) {
                        SaveState::Ask {
                            local_changed: 300,
                            slot: SaveSlot {
                                name: "nb.zip".into(),
                                taken_at: 200,
                                pc: "NOTEBOOK".into(),
                                size: 42,
                                ..Default::default()
                            },
                        }
                    } else {
                        SaveState::Done {
                            slot: Some(SaveSlot {
                                name: "nb2.zip".into(),
                                taken_at: 400,
                                pc: "NOTEBOOK".into(),
                                size: 50,
                                ..Default::default()
                            }),
                            files: 1,
                            states: 0,
                            path: None,
                            state_from: None,
                            steam_back: vec![],
                            slots: None,
                            games: None,
                            emulators: None,
                        }
                    };
                    Some(Reply::SaveJob { job: 2, state })
                }
                Request::SaveRestore { .. } => Some(Reply::SaveJob {
                    job: 3,
                    state: if fr.load(Ordering::Relaxed) {
                        SaveState::Failed {
                            code: "drive".into(),
                            reason: "sem rede".into(),
                        }
                    } else {
                        SaveState::Done {
                            slot: Some(SaveSlot {
                                name: "before.zip".into(),
                                taken_at: 450,
                                pc: "PC-MAIN".into(),
                                size: 10,
                                before_restore: true,
                                ..Default::default()
                            }),
                            files: 1,
                            states: 0,
                            path: None,
                            state_from: None,
                            steam_back: vec![],
                            slots: None,
                            games: None,
                            emulators: None,
                        }
                    },
                }),
                Request::SaveSlots { .. } => Some(Reply::SaveSlots { slots: vec![] }),
                Request::SaveGames => Some(Reply::SaveGames { games: vec![], emulators: vec![] }),
                Request::SaveBackup { .. } => Some(Reply::SaveJob {
                    job: 4,
                    state: SaveState::Done {
                        slot: Some(SaveSlot {
                            name: "after.zip".into(),
                            taken_at: 500,
                            pc: "PC-MAIN".into(),
                            size: 88,
                            ..Default::default()
                        }),
                        files: 1,
                        states: 0,
                        path: None,
                        state_from: None,
                        steam_back: vec![],
                        slots: None,
                        games: None,
                        emulators: None,
                    },
                }),
                _ => None,
            }
        });
    });

    let (f, exe_path) = core_with_prisma(name);
    let game_dir = exe_path.parent().unwrap().to_path_buf();
    // Entrada agrupada: GOG principal (com install_dir real) + Steam secundária (steam_appid 1245620).
    let gog = Games::reconcile(
        &f.core.db,
        f.clock.as_ref(),
        SourceId::Gog,
        &[ImportedGame {
            source: SourceId::Gog,
            source_id: "gog-9".into(),
            name: "Grouped Save Game".into(),
            install_dir: game_dir.clone(),
            launch: sources::LaunchSpec::Exe { path: exe_path.clone(), args: vec![], workdir: None },
        }],
    ).unwrap().added[0];
    let steam = add_game(&f, "1245620", "");
    f.core.join_games(gog, steam).unwrap();

    // 1) enable passa steam_appid da loja secundária Steam e resolve install_dir da principal.
    f.core.saves().enable(crate::saves::EnableSaveInput {
        name: "Grouped Save Game".into(),
        game_id: Some(gog),
        source: "GOG".into(),
        save_path: Some(r"%APPDATA%\Grouped".into()),
    }).unwrap();
    let cfg_req = std::iter::from_fn(|| rx.try_recv().ok())
        .find(|r| matches!(r, Request::SaveConfig { target: Some(SaveTarget::Game(_)), on: Some(true), .. }))
        .expect("deveria ter enviado SaveConfig");
    match cfg_req {
        Request::SaveConfig { target: Some(SaveTarget::Game(sg)), .. } => {
            assert_eq!(sg.steam_appid, 1245620);
            assert_eq!(sg.install_dir, game_dir.to_string_lossy());
        }
        other => panic!("unexpected req: {other:?}"),
    }

    // 2) Atalho a frio (`Core::launch_game`) bate em SaveSync -> conflito (`save_conflict`), e restore com erro aborta.
    assert_eq!(code(f.core.launch_game(gog, None, None)), "save_conflict");
    assert!(f.shell.calls().is_empty());

    fail_restore.store(true, Ordering::Relaxed);
    let err = f.core.launch_game_with_saves(
        gog,
        None,
        None,
        Some(crate::saves::SaveKeep::Remote {
            game: "Grouped Save Game".into(),
            slot: "nb.zip".into(),
        }),
    );
    assert_eq!(code(err), "save_failed");
    assert!(f.shell.calls().is_empty());

    // 3) Sync baixou do outro PC -> launch_game_with_saves lança e agenda backup ao fechar via Tracker.
    conflict_mode.store(false, Ordering::Relaxed);
    let out = f.core.launch_game_with_saves(gog, None, None, None).unwrap();
    match out {
        crate::saves::LaunchOutcome::Launched(notices) => {
            assert_eq!(notices.downloaded_from.as_deref(), Some("NOTEBOOK"));
        }
        other => panic!("esperava Launched: {other:?}"),
    }
    assert_eq!(f.shell.calls().len(), 1);
    while rx.try_recv().is_ok() {}

    // Processo abre e depois fecha -> Tracker + after_sessions dispara SaveBackup em segundo plano.
    f.procs.set(vec![(55, exe_path.clone())]);
    f.core.tick();
    f.procs.set(vec![]);
    f.clock.advance(launch::END_GRACE_SECS + 1);
    f.core.tick();

    let start = Instant::now();
    loop {
        let got_backup = rx.try_iter().any(|r| matches!(r, Request::SaveBackup { .. }));
        if got_backup {
            break;
        }
        assert!(start.elapsed() < Duration::from_secs(5), "backup ao fechar não rodou no núcleo");
        std::thread::sleep(Duration::from_millis(20));
    }

    // 4) openedOutside numa loja secundária (`steam`) agrupada encontra o backup da entrada e mantém `steam_appid`.
    while rx.try_recv().is_ok() {}
    f.core.saves().run_close_backup(steam, None);
    let grouped_backup = rx.recv_timeout(Duration::from_secs(2)).expect("backup openedOutside agrupado");
    match grouped_backup {
        Request::SaveBackup { target: SaveTarget::Game(sg) } => {
            assert_eq!(sg.name, "Grouped Save Game");
            assert_eq!(sg.steam_appid, 1245620);
        }
        other => panic!("esperava SaveBackup com steam_appid: {other:?}"),
    }

    // 5) Concorrência em `saves.launcher`: atualizações simultâneas não se sobrescrevem.
    let core_ref = &f.core;
    std::thread::scope(|s| {
        for idx in 0..6 {
            s.spawn(move || {
                let _ = core_ref.saves().set_emulator(
                    &format!("emu_{idx}"),
                    crate::saves::SetEmulatorPatch {
                        saves: Some(false),
                        states: None,
                        dir: None,
                    },
                );
                let _ = core_ref.saves().enable(crate::saves::EnableSaveInput {
                    name: format!("Concurrent {idx}"),
                    game_id: None,
                    source: "PC".into(),
                    save_path: None,
                });
            });
        }
    });
    let ov = f.core.saves().overview().unwrap();
    for idx in 0..6 {
        assert!(ov.games.iter().any(|g| g.name == format!("Concurrent {idx}")), "corrida apagou Concurrent {idx}");
    }

    // 6) Opção global no prisma_set (PowerPlan) emite PrismaOptionsChanged { game_id: 0 } mesmo com game_id > 0.
    f.events.lock().unwrap().clear();
    f.core.prisma_set(gog, crate::prisma::PrismaSet::PowerPlan("Balanced".into())).unwrap();
    assert!(
        f.events.lock().unwrap().iter().any(|ev| matches!(ev, CoreEvent::PrismaOptionsChanged { game_id: 0 })),
        "mudança global deveria emitir game_id: 0",
    );

    // 7) Backup ligado sem game_id (DriveDetail) em entrada agrupada onde principal está vazia usa install_dir/steam_appid da secundária e em SaveKeep::Remote.
    let epic_main = Games::reconcile(
        &f.core.db,
        f.clock.as_ref(),
        SourceId::Epic,
        &[ImportedGame {
            source: SourceId::Epic,
            source_id: "ep-1".into(),
            name: "Drive Linked Grouped".into(),
            install_dir: PathBuf::new(),
            launch: sources::LaunchSpec::Uri { uri: "com.epicgames.launcher://x".into() },
        }],
    ).unwrap().added[0];
    let gog_sub = Games::reconcile(
        &f.core.db,
        f.clock.as_ref(),
        SourceId::Gog,
        &[ImportedGame {
            source: SourceId::Gog,
            source_id: "gog-drive".into(),
            name: "Drive Linked Grouped".into(),
            install_dir: game_dir.clone(),
            launch: sources::LaunchSpec::Exe { path: exe_path.clone(), args: vec![], workdir: None },
        }],
    ).unwrap().added[0];
    let steam_sub = Games::reconcile(
        &f.core.db,
        f.clock.as_ref(),
        SourceId::Steam,
        &[ImportedGame {
            source: SourceId::Steam,
            source_id: "998877".into(),
            name: "Drive Linked Grouped".into(),
            install_dir: PathBuf::new(),
            launch: sources::LaunchSpec::Uri { uri: "steam://run/998877".into() },
        }],
    ).unwrap().added[0];
    f.core.join_games(epic_main, gog_sub).unwrap();
    f.core.join_games(epic_main, steam_sub).unwrap();
    f.core.saves().enable(crate::saves::EnableSaveInput {
        name: "Drive Linked Grouped".into(),
        game_id: None,
        source: "Epic".into(),
        save_path: Some(r"<path-to-game>\save".into()),
    }).unwrap();
    while rx.try_recv().is_ok() {}
    fail_restore.store(false, Ordering::Relaxed);
    f.core.launch_game_with_saves(
        gog_sub,
        None,
        None,
        Some(crate::saves::SaveKeep::Remote {
            game: "Drive Linked Grouped".into(),
            slot: "nb.zip".into(),
        }),
    ).unwrap();
    let restore_req = std::iter::from_fn(|| rx.try_recv().ok())
        .find(|r| matches!(r, Request::SaveRestore { .. }))
        .expect("deveria enviar SaveRestore com target completo");
    match restore_req {
        Request::SaveRestore { game: sg, .. } => {
            assert_eq!(sg.install_dir, game_dir.to_string_lossy());
            assert_eq!(sg.steam_appid, 998877);
        }
        other => panic!("unexpected req: {other:?}"),
    }
}

#[cfg(windows)]
#[test]
fn dolphin_emu_backup_and_sync_stage_only_gc_and_safe_wii_title() {
    use prisma_link::{Reply, Request, SaveState, SaveTarget, cap};

    let name = format!(r"\\.\pipe\prisma-link-test-dolphin-{}", std::process::id());
    let (tx, rx) = std::sync::mpsc::channel::<Vec<String>>();
    let n = name.clone();
    std::thread::spawn(move || {
        let info = prisma_link::ServerInfo {
            app_version: "2.4.0".into(),
            caps: vec![cap::SAVES.into(), cap::SAVES_GAMES.into()],
        };
        let _ = prisma_link::serve(&n, info, move |req| match req {
            Request::SaveConfig { pc, .. } => Some(Reply::SaveConfig {
                pc: pc.unwrap_or_else(|| "PC-MAIN".into()),
                keep_default: 10,
                on: true,
                keep: None,
                steam_mode_default: prisma_link::SteamMode::Together,
                steam_mode: None,
                steam_cloud_off: false,
                job: 1,
                steam_back: vec![],
            }),
            Request::SaveStatus { job: 1 } => Some(Reply::SaveJob {
                job: 1,
                state: SaveState::Done {
                    slot: None,
                    files: 0,
                    states: 0,
                    path: None,
                    state_from: None,
                    steam_back: vec![],
                    slots: None,
                    games: None,
                    emulators: None,
                },
            }),
            Request::SaveBackup { target: SaveTarget::Emulator(emu) } => {
                assert!(!Path::new(&emu.saves).join("Config").exists(), "Config vazou para staging");
                assert!(!Path::new(&emu.saves).join("Cache").exists(), "Cache vazou para staging");
                let files: Vec<String> = crate::emulators::saves::collect_dolphin_saves(Path::new(&emu.saves))
                    .into_iter()
                    .map(|p| p.to_string_lossy().replace('/', "\\"))
                    .collect();
                let _ = tx.send(files);
                Some(Reply::SaveJob {
                    job: 2,
                    state: SaveState::Done {
                        slot: None,
                        files: 2,
                        states: 0,
                        path: None,
                        state_from: None,
                        steam_back: vec![],
                        slots: None,
                        games: None,
                        emulators: None,
                    },
                })
            }
            Request::SaveSync { target: SaveTarget::Emulator(emu) } => {
                // Simula um arquivo Wii novo baixado do Drive e um caminho proibido (que não deve sair para o disco).
                let stage = Path::new(&emu.saves);
                let ok_dst = stage.join(r"Wii\title\00010000\524d4745\data\remote.bin");
                std::fs::create_dir_all(ok_dst.parent().unwrap()).unwrap();
                std::fs::write(&ok_dst, b"from-drive").unwrap();
                let bad_dst = stage.join(r"Wii\title\00000001\00000002\data\evil.bin");
                std::fs::create_dir_all(bad_dst.parent().unwrap()).unwrap();
                std::fs::write(&bad_dst, b"blocked").unwrap();
                Some(Reply::SaveJob {
                    job: 3,
                    state: SaveState::Done {
                        slot: None,
                        files: 1,
                        states: 0,
                        path: None,
                        state_from: None,
                        steam_back: vec![],
                        slots: None,
                        games: None,
                        emulators: None,
                    },
                })
            }
            _ => None,
        });
    });

    let (f, _) = core_with_prisma(name);
    let emu_dir = f.dir.path().join("DolphinEmu");
    let user = emu_dir.join("User");
    std::fs::create_dir_all(&emu_dir).unwrap();
    std::fs::write(emu_dir.join("Dolphin.exe"), b"").unwrap();
    std::fs::write(emu_dir.join("portable.txt"), "").unwrap();
    for rel in [
        r"GC\MemoryCardA.USA.raw",
        r"Wii\title\00010000\524d4745\data\banner.bin",
        r"Wii\title\00000001\00000002\data\sys.bin",
        r"Wii\title\00010001\48415858\content\00000000.app",
        r"Cache\shader.bin",
        r"StateSaves\RMGE01.s01",
    ] {
        let p = user.join(rel);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(&p, b"data").unwrap();
    }
    let dolphin = crate::emulators::presets::build("dolphin", &emu_dir.join("Dolphin.exe")).unwrap();
    crate::emulators::Emulators::save(&f.core.db, &dolphin).unwrap();

    f.core
        .saves()
        .set_emulator(
            "dolphin",
            crate::saves::SetEmulatorPatch {
                saves: Some(true),
                states: Some(false),
                dir: None,
            },
        )
        .unwrap();
    f.core.saves().backup_emulator("dolphin").unwrap();
    let staged = rx.recv_timeout(std::time::Duration::from_secs(2)).unwrap();
    assert_eq!(
        staged,
        [
            r"GC\MemoryCardA.USA.raw",
            r"Wii\title\00010000\524d4745\data\banner.bin",
        ]
    );

    f.core.saves().sync_emulator("dolphin").unwrap();
    assert_eq!(
        std::fs::read(user.join(r"Wii\title\00010000\524d4745\data\remote.bin")).unwrap(),
        b"from-drive"
    );
    assert!(!user.join(r"Wii\title\00000001\00000002\data\evil.bin").exists());

    // Pasta User nova (só Config/Cache, sem GC nem Wii ainda) ainda passa pelo filtro de staging.
    std::fs::remove_dir_all(&user).unwrap();
    for rel in [r"Config\Dolphin.ini", r"Cache\shader.bin"] {
        let p = user.join(rel);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(&p, b"cfg").unwrap();
    }
    f.core.saves().backup_emulator("dolphin").unwrap();
    assert!(rx.recv_timeout(std::time::Duration::from_secs(2)).unwrap().is_empty());
    f.core.saves().sync_emulator("dolphin").unwrap();
    assert_eq!(
        std::fs::read(user.join(r"Wii\title\00010000\524d4745\data\remote.bin")).unwrap(),
        b"from-drive"
    );
    assert!(!user.join(r"Wii\title\00000001\00000002\data\evil.bin").exists());
}

#[test]
fn idle_tick_skips_process_scan_and_active_tick_scans_once() {
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct CountingProcs(AtomicUsize, Mutex<Vec<(u32, PathBuf)>>);
    impl ProcessLister for CountingProcs {
        fn running(&self) -> Vec<(u32, PathBuf)> {
            self.0.fetch_add(1, Ordering::SeqCst);
            self.1.lock().unwrap().clone()
        }
    }

    let dir = tempfile::tempdir().unwrap();
    let clock = Arc::new(FakeClock::new(1_000));
    let shell = Arc::new(RecordingShell::new());
    let procs = Arc::new(CountingProcs(
        AtomicUsize::new(0),
        Mutex::new(vec![(42, PathBuf::from(r"C:\Steam\steam.exe"))]),
    ));
    let mut deps = deps_with(&clock, shell, &Arc::new(FakeProcesses::new()), dir.path().join("epic"));
    deps.processes = procs.clone();
    let core = Core::with_deps(paths(dir.path()), Arc::new(|_| {}), deps).unwrap();

    // Ocioso (mesmo com Steam aberta): nenhuma varredura de processos.
    core.tick();
    core.tick();
    assert_eq!(procs.0.load(Ordering::SeqCst), 0);

    // Overlay global ligado + jogo vigiado: uma única varredura por tique (nunca 3).
    core.set_overlay_everywhere(true).unwrap();
    procs.0.store(0, Ordering::SeqCst);
    let exe = dir.path().join("jogo.exe");
    std::fs::write(&exe, b"MZ").unwrap();
    let id = core.add_manual_game(&exe, None).unwrap();
    core.launch_game(id, None, None).unwrap();
    core.tick();
    assert_eq!(procs.0.load(Ordering::SeqCst), 1);
}

#[test]
fn prisma_files_validates_args_and_requires_prisma() {
    let f = fixture();
    assert_eq!(code(f.core.prisma_files_add(vec![])), "invalid_argument");
    assert_eq!(
        code(f.core.prisma_files_add(vec!["ok.zip".into(), "  ".into()])),
        "invalid_argument"
    );
    assert_eq!(
        code(f.core.prisma_files_download(" ".into(), 1, None)),
        "invalid_argument"
    );
    assert_eq!(
        code(f.core.prisma_files_download("peer".into(), 1, Some("bad\npath".into()))),
        "invalid_argument"
    );
    assert_eq!(code(f.core.prisma_files_status()), "prisma_unavailable");
    assert_eq!(code(f.core.prisma_files_set_active(true)), "prisma_unavailable");
    assert_eq!(
        code(f.core.prisma_files_add(vec![r"C:\a.zip".into()])),
        "prisma_unavailable"
    );
    assert_eq!(code(f.core.prisma_files_remove(1)), "prisma_unavailable");
    assert_eq!(
        code(f.core.prisma_files_download("peer".into(), 1, None)),
        "prisma_unavailable"
    );
    assert_eq!(code(f.core.prisma_files_cancel(1)), "prisma_unavailable");
}

