use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use launcher_core::sources::epic::EpicSource;
use launcher_core::sources::gog::GogSource;
use launcher_core::sources::{LaunchSpec, Source, SourceError, SourceId};
use launcher_core::sys::registry::{FakeRegistry, Hive};

fn manifests(files: &[&str]) -> (tempfile::TempDir, PathBuf) {
    let tmp = tempfile::tempdir().unwrap();
    let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/epic/Manifests");
    let dir = tmp.path().join("Manifests");
    fs::create_dir_all(&dir).unwrap();
    for f in files {
        fs::copy(fixture.join(f), dir.join(f)).unwrap();
    }
    (tmp, dir)
}

#[test]
fn epic_reads_manifests() {
    let (_tmp, dir) = manifests(&["a.item", "b.item"]);
    let games = EpicSource::with_dir(dir).scan().unwrap();
    assert_eq!(games.len(), 2);
    // Ordenado por source_id: Kinglet antes de Sugar.
    let first = &games[0];
    assert_eq!(first.source, SourceId::Epic);
    assert_eq!(first.source_id, "Kinglet");
    assert_eq!(first.name, "Hades");
    assert_eq!(first.install_dir, PathBuf::from("D:\\Jogos\\Hades"));
    assert_eq!(
        first.launch,
        LaunchSpec::Uri {
            uri: "com.epicgames.launcher://apps/Kinglet?action=launch&silent=true".into()
        }
    );
    assert_eq!(games[1].source_id, "Sugar");
}

#[test]
fn epic_skips_incomplete_and_broken() {
    let (_tmp, dir) = manifests(&["a.item", "broken.item", "dlc.item", "incomplete.item", "nofields.item"]);
    let games = EpicSource::with_dir(dir).scan().unwrap();
    assert_eq!(games.len(), 1);
    assert_eq!(games[0].source_id, "Sugar");
}

#[test]
fn epic_missing_dir_is_not_installed() {
    let tmp = tempfile::tempdir().unwrap();
    let err = EpicSource::with_dir(tmp.path().join("nada"))
        .scan()
        .unwrap_err();
    assert!(matches!(err, SourceError::NotInstalled));
}

const GAMES: &str = "SOFTWARE\\GOG.com\\Games";

#[test]
fn gog_reads_registry() {
    let k = format!("{GAMES}\\1207658924");
    let reg = FakeRegistry::default()
        .with(Hive::LocalMachine, &k, "gameID", "1207658924")
        .with(Hive::LocalMachine, &k, "gameName", "Witcher")
        .with(Hive::LocalMachine, &k, "path", "C:\\GOG\\Witcher")
        .with(Hive::LocalMachine, &k, "exe", "C:\\GOG\\Witcher\\w.exe")
        .with(
            Hive::LocalMachine,
            &k,
            "launchParam",
            "-skipintro \"C:\\x y\"",
        )
        .with(
            Hive::LocalMachine,
            &k,
            "workingDir",
            "C:\\GOG\\Witcher\\bin",
        );
    let games = GogSource::new(Arc::new(reg)).scan().unwrap();
    assert_eq!(games.len(), 1);
    let g = &games[0];
    assert_eq!(g.source, SourceId::Gog);
    assert_eq!(g.source_id, "1207658924");
    assert_eq!(g.name, "Witcher");
    assert_eq!(g.install_dir, PathBuf::from("C:\\GOG\\Witcher"));
    assert_eq!(
        g.launch,
        LaunchSpec::Exe {
            path: PathBuf::from("C:\\GOG\\Witcher\\w.exe"),
            args: vec!["-skipintro".into(), "C:\\x y".into()],
            workdir: Some(PathBuf::from("C:\\GOG\\Witcher\\bin")),
        }
    );
}

#[test]
fn gog_empty_workdir_is_none_and_missing_exe_is_skipped() {
    let a = format!("{GAMES}\\1");
    let b = format!("{GAMES}\\2");
    let reg = FakeRegistry::default()
        .with(Hive::LocalMachine, &a, "gameID", "1")
        .with(Hive::LocalMachine, &a, "gameName", "A")
        .with(Hive::LocalMachine, &a, "path", "C:\\A")
        .with(Hive::LocalMachine, &a, "exe", "C:\\A\\a.exe")
        .with(Hive::LocalMachine, &a, "workingDir", "")
        .with(Hive::LocalMachine, &b, "gameID", "2")
        .with(Hive::LocalMachine, &b, "gameName", "B")
        .with(Hive::LocalMachine, &b, "path", "C:\\B");
    let games = GogSource::new(Arc::new(reg)).scan().unwrap();
    assert_eq!(games.len(), 1);
    assert_eq!(
        games[0].launch,
        LaunchSpec::Exe {
            path: PathBuf::from("C:\\A\\a.exe"),
            args: vec![],
            workdir: None
        }
    );
}

#[test]
fn gog_without_games_is_not_installed() {
    let err = GogSource::new(Arc::new(FakeRegistry::default()))
        .scan()
        .unwrap_err();
    assert!(matches!(err, SourceError::NotInstalled));
}
