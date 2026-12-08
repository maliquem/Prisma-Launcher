//! Recomps: os da autora (entrada de Aplicativos instalados com `recomp.json` na pasta), os do
//! RecompLauncher (`library.json`) e os do Quiver Launcher (`installs.json`). Só lê; nunca escreve.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::SystemTime;

use serde_json::Value;

use super::gog::split_args;
use super::{ImportedGame, LaunchSpec, Source, SourceError, SourceId};
use crate::sys::registry::{Hive, RegistryReader};

const UNINSTALL: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";
const RL_DATA: &str = "com.recomplauncher.app";
const QUIVER_DATA: &str = "com.quiverlauncher.app";

pub struct RecompSource {
    registry: Arc<dyn RegistryReader>,
    /// `%APPDATA%`, onde ficam as pastas de dados do RecompLauncher e do Quiver.
    app_data: PathBuf,
    /// Controla se os jogos instalados pelo RecompLauncher entram no scan (`sources.import_recomp_launcher`).
    import_rl: Arc<AtomicBool>,
}

/// Caminho limpo: sem aspas e sem barras repetidas (o RecompLauncher grava `"K:\\Pasta"`).
fn clean_path(s: &str) -> PathBuf {
    Path::new(s.trim().trim_matches('"')).components().collect()
}

fn read_json(path: &Path) -> Option<Value> {
    serde_json::from_slice(&std::fs::read(path).ok()?).ok()
}

fn text(v: &Value) -> Option<&str> {
    v.as_str().map(str::trim).filter(|s| !s.is_empty())
}

impl RecompSource {
    pub fn new(registry: Arc<dyn RegistryReader>, app_data: PathBuf) -> Self {
        Self {
            registry,
            app_data,
            import_rl: Arc::new(AtomicBool::new(true)),
        }
    }

    pub fn set_import_recomp_launcher(&self, on: bool) {
        self.import_rl.store(on, Ordering::Relaxed);
    }

    pub fn import_recomp_launcher(&self) -> bool {
        self.import_rl.load(Ordering::Relaxed)
    }

    fn uninstall_value(&self, sub: &str, name: &str) -> Option<String> {
        self.registry
            .string(Hive::CurrentUser, &format!("{UNINSTALL}\\{sub}"), name)
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    }

    /// Os recomps da autora: o launcher grava a entrada e o pacote traz `recomp.json`.
    fn own(&self) -> Vec<ImportedGame> {
        let mut out = Vec::new();
        for sub in self.registry.subkeys(Hive::CurrentUser, UNINSTALL) {
            let get = |n: &str| self.uninstall_value(&sub, n);
            let Some(dir) = get("InstallLocation").map(|d| clean_path(&d)) else { continue };
            if !dir.join("recomp.json").is_file() {
                continue;
            }
            // `"<pasta>\Jogo_Launcher.exe" --uninstall`: o primeiro termo é o launcher.
            let launcher = get("UninstallString")
                .and_then(|u| split_args(&u).into_iter().next())
                .filter(|exe| exe.to_lowercase().ends_with(".exe"));
            let (Some(launcher), Some(name)) = (launcher, get("DisplayName")) else {
                tracing::warn!(key = %sub, "recomp sem launcher ou nome ignorado");
                continue;
            };
            out.push(ImportedGame {
                source: SourceId::Recomp,
                source_id: format!("own:{sub}"),
                name,
                install_dir: dir.clone(),
                launch: LaunchSpec::Exe {
                    path: clean_path(&launcher),
                    args: vec!["--play".into()],
                    workdir: Some(dir),
                },
            });
        }
        out
    }

    fn rl_library(&self) -> Option<Value> {
        read_json(&self.app_data.join(RL_DATA).join("library.json"))
    }

    /// Os jogos do RecompLauncher, abertos por ele (`--play <id>`, como os atalhos dele).
    fn recomp_launcher(&self) -> Vec<ImportedGame> {
        let Some(dir) = self.uninstall_value("RecompLauncher", "InstallLocation") else {
            return Vec::new();
        };
        let bin = self
            .uninstall_value("RecompLauncher", "MainBinaryName")
            .unwrap_or_else(|| "recomplauncher.exe".into());
        let exe = clean_path(&dir).join(bin);
        let Some(lib) = self.rl_library() else { return Vec::new() };
        let Some(installed) = lib["installed"].as_object() else { return Vec::new() };
        installed
            .iter()
            .filter_map(|(id, e)| {
                Some(ImportedGame {
                    source: SourceId::Recomp,
                    source_id: format!("recomplauncher:{id}"),
                    name: text(&e["name"])?.to_string(),
                    install_dir: clean_path(text(&e["path"])?),
                    launch: LaunchSpec::Exe {
                        path: exe.clone(),
                        args: vec!["--play".into(), id.clone()],
                        workdir: None,
                    },
                })
            })
            .collect()
    }

    fn quiver_data(&self) -> PathBuf {
        self.app_data.join(QUIVER_DATA)
    }

    /// Os jogos do Quiver, abertos direto: ele não aceita abrir um jogo por linha de comando.
    fn quiver(&self) -> Vec<ImportedGame> {
        let data = self.quiver_data();
        let Some(installs) = read_json(&data.join("installs.json")) else { return Vec::new() };
        let Some(installs) = installs.as_object() else { return Vec::new() };
        let apps = read_json(&data.join("apps-folder.json"))
            .and_then(|v| text(&v["path"]).map(PathBuf::from))
            .filter(|p| p.is_absolute())
            .unwrap_or_else(|| data.join("apps"));
        let library = read_json(&data.join("library.json")).unwrap_or_default();
        let catalog = read_json(&data.join("catalog.json")).unwrap_or_default();
        let own_name = |id: &str| {
            library.as_array()?.iter().find(|i| i["id"] == id).and_then(|i| {
                text(&i["overrides"]["name"])
                    .or_else(|| text(&i["custom"]["name"]))
                    .or_else(|| text(&i["local"]["name"]))
            })
        };
        installs
            .iter()
            .filter_map(|(id, i)| {
                let folder = text(&i["folder"]);
                let dir = text(&i["dir"])
                    .map(PathBuf::from)
                    .or_else(|| folder.map(|f| apps.join(f)))?;
                let exe = text(&i["program"])
                    .or_else(|| i["executables"].as_array()?.iter().find_map(text))
                    .map(|p| dir.join(p))?; // `join` com caminho absoluto fica com ele
                let name = own_name(id)
                    .or_else(|| text(&catalog[id.as_str()]["name"]))
                    .or(folder)?
                    .to_string();
                Some(ImportedGame {
                    source: SourceId::Recomp,
                    source_id: format!("quiver:{id}"),
                    name,
                    install_dir: dir,
                    launch: LaunchSpec::Exe {
                        workdir: exe.parent().map(Path::to_path_buf),
                        path: exe,
                        args: Vec::new(),
                    },
                })
            })
            .collect()
    }

    /// A versão instalada, lida na hora (muda com o Update do launcher de cada um).
    pub fn version(&self, source_id: &str) -> Option<String> {
        let (kind, id) = source_id.split_once(':')?;
        let v = match kind {
            "own" => return self.uninstall_value(id, "DisplayVersion"),
            "recomplauncher" => self.rl_library()?["installed"][id]["version"].clone(),
            "quiver" => read_json(&self.quiver_data().join("installs.json"))?[id]["version"].clone(),
            _ => return None,
        };
        text(&v).map(str::to_string)
    }
}

impl Source for RecompSource {
    fn id(&self) -> SourceId {
        SourceId::Recomp
    }

    /// Nunca `NotInstalled`: lista vazia deixa a conciliação marcar como ausentes os desinstalados.
    fn scan(&self) -> Result<Vec<ImportedGame>, SourceError> {
        let mut games = self.own();
        if self.import_rl.load(Ordering::Relaxed) {
            games.extend(self.recomp_launcher());
        }
        games.extend(self.quiver());
        Ok(games)
    }
}

/// Resolve o nome real do jogo (e não o nome do projeto recomp) no catálogo do RecompLauncher
/// (`%APPDATA%\com.recomplauncher.app\cache\pc-catalog.json`) a partir do `id` em `recomplauncher:<id>`.
pub fn recomp_launcher_game_name_in(app_data: &Path, rl_id: &str) -> Option<String> {
    if rl_id.trim().is_empty() {
        return None;
    }
    let path = app_data.join(RL_DATA).join("cache").join("pc-catalog.json");
    let mtime = std::fs::metadata(&path).ok().and_then(|m| m.modified().ok());
    type CacheEntry = (PathBuf, Option<SystemTime>, HashMap<String, String>);
    static CACHE: Mutex<Option<CacheEntry>> = Mutex::new(None);
    let mut g = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    let hit = g.as_ref().is_some_and(|(p, t, _)| *p == path && *t == mtime);
    if !hit {
        let mut map = HashMap::new();
        if let Some(root) = read_json(&path) {
            if let Some(apps) = root["apps"].as_array() {
                for app in apps {
                    let Some(id) = text(&app["id"]) else { continue };
                    let game = text(&app["game"]).or_else(|| text(&app["about"]["name"]));
                    if let Some(name) = game {
                        map.insert(id.to_string(), name.to_string());
                    }
                }
            }
        }
        *g = Some((path, mtime, map));
    }
    g.as_ref().and_then(|(_, _, m)| m.get(rl_id).cloned())
}

/// Resolve o nome real do jogo no catálogo do RecompLauncher usando `%APPDATA%`.
pub fn recomp_launcher_game_name(rl_id: &str) -> Option<String> {
    let app_data = std::env::var_os("APPDATA").map(PathBuf::from)?;
    recomp_launcher_game_name_in(&app_data, rl_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sys::registry::FakeRegistry;

    fn uninstall(reg: &mut FakeRegistry, sub: &str, values: &[(&str, &str)]) {
        for (k, v) in values {
            *reg = std::mem::take(reg).with(Hive::CurrentUser, &format!("{UNINSTALL}\\{sub}"), k, v);
        }
    }

    fn source(reg: FakeRegistry, app_data: &Path) -> RecompSource {
        RecompSource::new(Arc::new(reg), app_data.to_path_buf())
    }

    #[test]
    fn own_recomp_needs_the_mark_and_opens_its_launcher_with_play() {
        let tmp = tempfile::tempdir().unwrap();
        let game = tmp.path().join("Wyrmbreath IV");
        let plain = tmp.path().join("Outro App");
        std::fs::create_dir_all(&game).unwrap();
        std::fs::create_dir_all(&plain).unwrap();
        std::fs::write(game.join("recomp.json"), "{}").unwrap();
        let launcher = game.join("WyrmbreathIV_Launcher.exe");
        let mut reg = FakeRegistry::default();
        uninstall(&mut reg, "WyrmbreathIV", &[
            ("DisplayName", "Wyrmbreath IV"),
            ("DisplayVersion", "1.0.2"),
            ("InstallLocation", &game.to_string_lossy()),
            ("UninstallString", &format!("\"{}\" --uninstall", launcher.display())),
        ]);
        uninstall(&mut reg, "OutroApp", &[
            ("DisplayName", "Outro"),
            ("InstallLocation", &plain.to_string_lossy()),
            ("UninstallString", &format!("\"{}\"", plain.join("u.exe").display())),
        ]);
        let s = source(reg, tmp.path());
        let games = s.scan().unwrap();
        assert_eq!(games.len(), 1);
        let g = &games[0];
        assert_eq!((g.source, g.source_id.as_str(), g.name.as_str()), (SourceId::Recomp, "own:WyrmbreathIV", "Wyrmbreath IV"));
        assert_eq!(g.install_dir, game);
        assert_eq!(g.launch, LaunchSpec::Exe { path: launcher, args: vec!["--play".into()], workdir: Some(game.clone()) });
        assert_eq!(s.version("own:WyrmbreathIV").as_deref(), Some("1.0.2"));
    }

    #[test]
    fn recomp_launcher_toggle_skips_import_and_catalog_resolves_real_game_name() {
        let tmp = tempfile::tempdir().unwrap();
        let data = tmp.path().join(RL_DATA);
        let cache = data.join("cache");
        std::fs::create_dir_all(&cache).unwrap();
        std::fs::write(
            data.join("library.json"),
            r#"{"installed":{"wwhd":{"name":"Wind Waker HD Recomp","path":"K:\\Recomps\\wwhd"}}}"#,
        )
        .unwrap();
        std::fs::write(
            cache.join("pc-catalog.json"),
            r#"{"apps":[{"id":"wwhd","name":"Wind Waker HD Recomp","game":"The Legend of Zelda: The Wind Waker HD"}]}"#,
        )
        .unwrap();
        let mut reg = FakeRegistry::default();
        uninstall(&mut reg, "RecompLauncher", &[("InstallLocation", "C:\\RL")]);
        let s = source(reg, tmp.path());
        assert_eq!(s.scan().unwrap().len(), 1);
        s.set_import_recomp_launcher(false);
        assert!(s.scan().unwrap().is_empty());
        assert_eq!(
            recomp_launcher_game_name_in(tmp.path(), "wwhd").as_deref(),
            Some("The Legend of Zelda: The Wind Waker HD")
        );
    }

    #[test]
    fn own_recomp_without_launcher_is_skipped() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(tmp.path().join("recomp.json"), "{}").unwrap();
        let mut reg = FakeRegistry::default();
        uninstall(&mut reg, "X", &[("DisplayName", "X"), ("InstallLocation", &tmp.path().to_string_lossy())]);
        assert!(source(reg, tmp.path()).scan().unwrap().is_empty());
    }

    #[test]
    fn recomp_launcher_games_open_through_it() {
        let tmp = tempfile::tempdir().unwrap();
        let data = tmp.path().join(RL_DATA);
        std::fs::create_dir_all(&data).unwrap();
        std::fs::write(
            data.join("library.json"),
            r#"{"installed": {
                "zelda64recomp": {"name": "Zelda 64: Recompiled", "path": "K:\\Jogos\\Zelda64", "exe": "Zelda64Recompiled.exe", "version": "1.2.0"},
                "semnome": {"path": "K:\\Jogos\\X"}
            }, "settings": {}}"#,
        )
        .unwrap();
        let mut reg = FakeRegistry::default();
        uninstall(&mut reg, "RecompLauncher", &[
            ("InstallLocation", "\"K:\\\\RecompLauncher\""),
            ("MainBinaryName", "recomplauncher.exe"),
        ]);
        let s = source(reg, tmp.path());
        let games = s.scan().unwrap();
        assert_eq!(games.len(), 1);
        assert_eq!(games[0].source_id, "recomplauncher:zelda64recomp");
        assert_eq!(games[0].install_dir, PathBuf::from(r"K:\Jogos\Zelda64"));
        assert_eq!(
            games[0].launch,
            LaunchSpec::Exe {
                path: PathBuf::from(r"K:\RecompLauncher\recomplauncher.exe"),
                args: vec!["--play".into(), "zelda64recomp".into()],
                workdir: None,
            }
        );
        assert_eq!(s.version("recomplauncher:zelda64recomp").as_deref(), Some("1.2.0"));
        assert_eq!(s.version("recomplauncher:nada"), None);
    }

    #[test]
    fn recomp_launcher_list_without_the_launcher_is_ignored() {
        let tmp = tempfile::tempdir().unwrap();
        let data = tmp.path().join(RL_DATA);
        std::fs::create_dir_all(&data).unwrap();
        std::fs::write(data.join("library.json"), r#"{"installed": {"a": {"name": "A", "path": "K:\\A"}}}"#).unwrap();
        assert!(source(FakeRegistry::default(), tmp.path()).scan().unwrap().is_empty());
    }

    #[test]
    fn quiver_games_take_the_name_by_order_and_open_the_program() {
        let tmp = tempfile::tempdir().unwrap();
        let data = tmp.path().join(QUIVER_DATA);
        std::fs::create_dir_all(&data).unwrap();
        let apps = tmp.path().join("Apps");
        let own = tmp.path().join("Outro lugar");
        std::fs::write(data.join("apps-folder.json"), serde_json::json!({ "path": apps }).to_string()).unwrap();
        std::fs::write(
            data.join("installs.json"),
            serde_json::json!({
                "github:a/renomeado": { "version": "0.5", "folder": "Renomeado", "executables": ["bin/Jogo.exe"] },
                "github:a/catalogo": { "version": "2.0", "folder": "Catalogo", "dir": own, "executables": ["C.exe"] },
                "github:a/pasta": { "version": "1", "folder": "SoPasta", "executables": [], "program": "D:\\Jogos\\P.exe" },
                "github:a/semexe": { "version": "1", "folder": "SemExe", "executables": [] }
            })
            .to_string(),
        )
        .unwrap();
        std::fs::write(
            data.join("library.json"),
            r#"[{"id": "github:a/renomeado", "overrides": {"name": "Meu Nome"}}, {"id": "github:a/catalogo"}]"#,
        )
        .unwrap();
        std::fs::write(data.join("catalog.json"), r#"{"github:a/catalogo": {"name": "Do Catálogo"}, "github:a/renomeado": {"name": "Perde"}}"#).unwrap();
        let s = source(FakeRegistry::default(), tmp.path());
        let mut games = s.scan().unwrap();
        games.sort_by(|a, b| a.source_id.cmp(&b.source_id));
        let summary: Vec<_> = games.iter().map(|g| (g.source_id.as_str(), g.name.as_str())).collect();
        assert_eq!(
            summary,
            [("quiver:github:a/catalogo", "Do Catálogo"), ("quiver:github:a/pasta", "SoPasta"), ("quiver:github:a/renomeado", "Meu Nome")]
        );
        assert_eq!(games[0].install_dir, own);
        let LaunchSpec::Exe { path, args, workdir } = &games[2].launch else { panic!() };
        assert_eq!(path, &apps.join("Renomeado").join("bin/Jogo.exe"));
        assert!(args.is_empty());
        assert_eq!(workdir.as_deref(), path.parent());
        let LaunchSpec::Exe { path, .. } = &games[1].launch else { panic!() };
        assert_eq!(path, &PathBuf::from(r"D:\Jogos\P.exe"));
        assert_eq!(s.version("quiver:github:a/catalogo").as_deref(), Some("2.0"));
    }

    #[test]
    fn broken_or_missing_files_give_an_empty_list() {
        let tmp = tempfile::tempdir().unwrap();
        let q = tmp.path().join(QUIVER_DATA);
        std::fs::create_dir_all(&q).unwrap();
        std::fs::write(q.join("installs.json"), "{quebrado").unwrap();
        assert!(source(FakeRegistry::default(), tmp.path()).scan().unwrap().is_empty());
        assert_eq!(source(FakeRegistry::default(), tmp.path()).version("quiver:x"), None);
    }
}
