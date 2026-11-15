use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use launcher_core::sources::steam::{SteamSource, steam_root};
use launcher_core::sources::{LaunchSpec, Source, SourceError, SourceId};
use launcher_core::sys::registry::{FakeRegistry, Hive};

fn copy_dir(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for e in fs::read_dir(from).unwrap() {
        let e = e.unwrap();
        let dest = to.join(e.file_name());
        if e.file_type().unwrap().is_dir() {
            copy_dir(&e.path(), &dest);
        } else {
            fs::copy(e.path(), dest).unwrap();
        }
    }
}

/// Copia o fixture para um tempdir e reescreve `libraryfolders.vdf` com o caminho real
/// da segunda biblioteca. Devolve (tempdir, raiz da Steam, segunda biblioteca).
fn setup() -> (tempfile::TempDir, PathBuf, PathBuf) {
    let tmp = tempfile::tempdir().unwrap();
    let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/steam");
    let root = tmp.path().join("Steam");
    copy_dir(&fixture.join("steamapps"), &root.join("steamapps"));
    let lib2 = tmp.path().join("lib2_jogos_ção");
    copy_dir(&fixture.join("lib2_jogos_ção"), &lib2);
    let vdf_path = root.join("steamapps/libraryfolders.vdf");
    let vdf = fs::read_to_string(&vdf_path).unwrap();
    let escaped = lib2.to_string_lossy().replace('\\', "\\\\");
    // A primeira biblioteca aponta para um caminho inexistente dentro do tempdir, nunca
    // para uma pasta real da máquina.
    let lib0 = tmp.path().join("biblioteca_inexistente");
    let escaped0 = lib0.to_string_lossy().replace('\\', "\\\\");
    let vdf = vdf.replace("PLACEHOLDER_LIB0", &escaped0);
    fs::write(&vdf_path, vdf.replace("PLACEHOLDER_LIB2", &escaped)).unwrap();
    (tmp, root, lib2)
}

fn ids(games: &[launcher_core::sources::ImportedGame]) -> Vec<String> {
    let mut v: Vec<String> = games.iter().map(|g| g.source_id.clone()).collect();
    v.sort();
    v
}

#[test]
fn steam_lists_games_from_all_libraries() {
    let (_tmp, root, lib2) = setup();
    let games = SteamSource::with_root(root).scan().unwrap();
    assert_eq!(ids(&games), vec!["1145360", "620"]);
    let hades = games.iter().find(|g| g.source_id == "1145360").unwrap();
    assert!(hades.install_dir.starts_with(&lib2));
    assert_eq!(hades.install_dir, lib2.join("steamapps/common/Hades"));
    assert_eq!(hades.name, "Hades");
    assert_eq!(hades.source, SourceId::Steam);
}

#[test]
fn steam_skips_redistributables() {
    let (_tmp, root, _) = setup();
    let games = SteamSource::with_root(root).scan().unwrap();
    assert!(!ids(&games).contains(&"228980".to_string()));
}

#[test]
fn steam_launch_is_rungameid() {
    let (_tmp, root, _) = setup();
    let games = SteamSource::with_root(root).scan().unwrap();
    let portal = games.iter().find(|g| g.source_id == "620").unwrap();
    assert_eq!(
        portal.launch,
        LaunchSpec::Uri {
            uri: "steam://rungameid/620".to_string()
        }
    );
}

#[test]
fn steam_missing_root_is_not_installed() {
    let tmp = tempfile::tempdir().unwrap();
    let err = SteamSource::with_root(tmp.path().join("nao_existe"))
        .scan()
        .unwrap_err();
    assert!(matches!(err, SourceError::NotInstalled));

    let reg = FakeRegistry::default();
    let err = SteamSource::new(Arc::new(reg)).scan().unwrap_err();
    assert!(matches!(err, SourceError::NotInstalled));
}

#[test]
fn steam_skips_broken_manifest() {
    let (_tmp, root, _) = setup();
    fs::write(
        root.join("steamapps/appmanifest_9.acf"),
        "\"AppState\" { lixo ]]] \"",
    )
    .unwrap();
    let games = SteamSource::with_root(root).scan().unwrap();
    assert_eq!(ids(&games), vec!["1145360", "620"]);
}

#[test]
fn steam_skips_not_installed_manifest() {
    let (_tmp, root, _) = setup();
    fs::write(
        root.join("steamapps/appmanifest_7.acf"),
        "\"AppState\"\n{\n\"appid\" \"7\"\n\"name\" \"Baixando\"\n\"StateFlags\" \"1026\"\n\"installdir\" \"Baixando\"\n}\n",
    )
    .unwrap();
    let games = SteamSource::with_root(root).scan().unwrap();
    assert_eq!(ids(&games), vec!["1145360", "620"]);
}

#[test]
fn steam_root_reads_registry_and_normalizes_slashes() {
    let reg = FakeRegistry::default().with(
        Hive::CurrentUser,
        "Software\\Valve\\Steam",
        "SteamPath",
        "c:/program files (x86)/steam",
    );
    let root = steam_root(&reg).unwrap();
    assert_eq!(root, PathBuf::from("c:\\program files (x86)\\steam"));
    assert_eq!(steam_root(&FakeRegistry::default()), None);
}

#[test]
fn steam_includes_root_even_if_vdf_omits_it() {
    let (_tmp, root, lib2) = setup();
    let vdf_path = root.join("steamapps/libraryfolders.vdf");
    let escaped = lib2.to_string_lossy().replace('\\', "\\\\");
    // só a segunda biblioteca, com caixa diferente para exercitar o dedupe
    fs::write(
        &vdf_path,
        format!("\"libraryfolders\"\n{{\n\"1\"\n{{\n\"path\" \"{}\"\n}}\n\"2\"\n{{\n\"path\" \"{}\"\n}}\n}}\n",
            escaped, escaped.to_uppercase()),
    )
    .unwrap();
    let games = SteamSource::with_root(root).scan().unwrap();
    assert_eq!(ids(&games), vec!["1145360", "620"]);
}

#[test]
fn steam_skips_manifest_with_empty_installdir() {
    let (_tmp, root, _) = setup();
    fs::write(
        root.join("steamapps/appmanifest_8.acf"),
        "\"AppState\"\n{\n\"appid\" \"8\"\n\"name\" \"Sem pasta\"\n\"StateFlags\" \"4\"\n\"installdir\" \"  \"\n}\n",
    )
    .unwrap();
    let games = SteamSource::with_root(root).scan().unwrap();
    assert_eq!(ids(&games), vec!["1145360", "620"]);
}

#[test]
fn play_stats_reads_localconfig_minutes_and_skips_bogus_dates() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().join("userdata").join("42").join("config");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join("localconfig.vdf"),
        r#""UserLocalConfigStore"
{
	"Software"
	{
		"valve"
		{
			"Steam"
			{
				"apps"
				{
					"70"
					{
						"LastPlayed"		"1732725787"
						"playTime"		"1062"
					}
					"240"
					{
						"LastPlayed"		"86400"
						"playTime"		"7"
					}
					"999"
					{
						"cloud"		"x"
					}
				}
			}
		}
	}
}
"#,
    )
    .unwrap();
    let stats = launcher_core::sources::steam::play_stats(tmp.path(), 42);
    assert_eq!(stats.len(), 2);
    assert_eq!(stats["70"], (Some(1_732_725_787), 1062 * 60));
    assert_eq!(stats["240"], (None, 7 * 60));
    assert!(launcher_core::sources::steam::play_stats(tmp.path(), 7).is_empty());
}
