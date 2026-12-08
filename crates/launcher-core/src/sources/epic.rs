//! Importação da Epic: lê os `*.item` (JSON) da pasta de manifestos do Epic Games Launcher.

use std::fs;
use std::path::{Path, PathBuf};

use super::{ImportedGame, LaunchSpec, Source, SourceError, SourceId};

pub struct EpicSource {
    dir: PathBuf,
}

impl EpicSource {
    /// `%ProgramData%\Epic\EpicGamesLauncher\Data\Manifests`.
    pub fn new() -> Self {
        let program_data = std::env::var_os("ProgramData")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("C:\\ProgramData"));
        Self::with_dir(
            program_data
                .join("Epic")
                .join("EpicGamesLauncher")
                .join("Data")
                .join("Manifests"),
        )
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    /// Pasta de manifestos fixa, para testes.
    pub fn with_dir(dir: PathBuf) -> Self {
        Self { dir }
    }
}

impl Default for EpicSource {
    fn default() -> Self {
        Self::new()
    }
}

/// Lê um manifesto. `Ok(None)` = válido mas instalação incompleta.
fn read_item(path: &Path) -> Result<Option<ImportedGame>, String> {
    let text = fs::read_to_string(path).map_err(|e| e.to_string())?;
    let v: serde_json::Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    if v.get("bIsIncompleteInstall").and_then(|b| b.as_bool()) == Some(true) {
        return Ok(None);
    }
    let field = |name: &str| -> Result<String, String> {
        v.get(name)
            .and_then(|s| s.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .ok_or_else(|| format!("sem {name}"))
    };
    let app_name = field("AppName")?;
    // DLC/add-on: aponta para o jogo principal e não é um jogo à parte.
    if field("MainGameAppName").is_ok_and(|main| main != app_name) {
        return Ok(None);
    }
    let name = field("DisplayName")?;
    let install_dir = PathBuf::from(field("InstallLocation")?);
    Ok(Some(ImportedGame {
        source: SourceId::Epic,
        launch: LaunchSpec::Uri {
            uri: format!("com.epicgames.launcher://apps/{app_name}?action=launch&silent=true"),
        },
        source_id: app_name,
        name,
        install_dir,
    }))
}

impl Source for EpicSource {
    fn id(&self) -> SourceId {
        SourceId::Epic
    }

    fn scan(&self) -> Result<Vec<ImportedGame>, SourceError> {
        if !self.dir.is_dir() {
            return Err(SourceError::NotInstalled);
        }
        let mut files: Vec<PathBuf> = fs::read_dir(&self.dir)?
            .filter_map(Result::ok)
            .map(|e| e.path())
            .filter(|p| {
                p.extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| e.eq_ignore_ascii_case("item"))
            })
            .collect();
        files.sort();
        let mut games: Vec<ImportedGame> = Vec::new();
        for file in files {
            match read_item(&file) {
                Ok(Some(game)) => {
                    if !games.iter().any(|g| g.source_id == game.source_id) {
                        games.push(game);
                    }
                }
                Ok(None) => {}
                Err(msg) => {
                    tracing::warn!(file = %file.display(), %msg, "manifesto da Epic ignorado")
                }
            }
        }
        games.sort_by(|a, b| a.source_id.cmp(&b.source_id));
        Ok(games)
    }
}

/// Executável padrão do jogo segundo o manifesto `*.item` da Epic (`LaunchExecutable` + `InstallLocation`).
/// Devolve `Some` somente se o `.exe` resolvido existir no disco.
pub fn default_exe(manifests_dir: &Path, app_name: &str, install_dir: &Path) -> Option<PathBuf> {
    if app_name.trim().is_empty() || !manifests_dir.is_dir() {
        return None;
    }
    let mut files: Vec<PathBuf> = fs::read_dir(manifests_dir)
        .ok()?
        .filter_map(Result::ok)
        .map(|e| e.path())
        .filter(|p| {
            p.extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("item"))
        })
        .collect();
    files.sort();
    for file in files {
        let Ok(text) = fs::read_to_string(&file) else {
            continue;
        };
        let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) else {
            continue;
        };
        if v.get("bIsIncompleteInstall").and_then(|b| b.as_bool()) == Some(true) {
            continue;
        }
        let str_field = |k: &str| {
            v.get(k)
                .and_then(|s| s.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
        };
        if str_field("AppName") != Some(app_name) {
            continue;
        }
        let Some(launch_exe) = str_field("LaunchExecutable") else {
            continue;
        };
        let base = if !install_dir.as_os_str().is_empty() {
            install_dir.to_path_buf()
        } else if let Some(loc) = str_field("InstallLocation") {
            PathBuf::from(loc)
        } else {
            continue;
        };
        let Some(exe) = super::resolve_install_exe(&base, launch_exe) else {
            continue;
        };
        if exe.is_file() {
            return Some(exe);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_exe_resolves_launch_executable_and_checks_disk() {
        let tmp = tempfile::tempdir().unwrap();
        let manifests = tmp.path().join("Manifests");
        let install = tmp.path().join("Games").join("Celeste");
        fs::create_dir_all(&manifests).unwrap();
        fs::create_dir_all(install.join("Binaries")).unwrap();
        let exe = install.join("Binaries").join("Celeste.exe");
        fs::write(&exe, b"mz").unwrap();
        fs::write(
            manifests.join("a.item"),
            format!(
                r#"{{"AppName":"Sugar","DisplayName":"Celeste","InstallLocation":{},"LaunchExecutable":"Binaries/Celeste.exe"}}"#,
                serde_json::to_string(&install.to_string_lossy()).unwrap()
            ),
        )
        .unwrap();

        assert_eq!(default_exe(&manifests, "Sugar", &install), Some(exe.clone()));
        assert_eq!(default_exe(&manifests, "Sugar", Path::new("")), Some(exe));
        assert_eq!(default_exe(&manifests, "Unknown", &install), None);
    }

    #[test]
    fn default_exe_skips_missing_file_or_incomplete_install() {
        let tmp = tempfile::tempdir().unwrap();
        let manifests = tmp.path().join("Manifests");
        let install = tmp.path().join("Hades");
        fs::create_dir_all(&manifests).unwrap();
        fs::create_dir_all(&install).unwrap();
        fs::write(
            manifests.join("missing.item"),
            format!(
                r#"{{"AppName":"Kinglet","DisplayName":"Hades","InstallLocation":{},"LaunchExecutable":"Hades.exe"}}"#,
                serde_json::to_string(&install.to_string_lossy()).unwrap()
            ),
        )
        .unwrap();
        assert_eq!(default_exe(&manifests, "Kinglet", &install), None);

        let exe = install.join("Hades.exe");
        fs::write(&exe, b"mz").unwrap();
        fs::write(
            manifests.join("missing.item"),
            format!(
                r#"{{"bIsIncompleteInstall":true,"AppName":"Kinglet","DisplayName":"Hades","InstallLocation":{},"LaunchExecutable":"Hades.exe"}}"#,
                serde_json::to_string(&install.to_string_lossy()).unwrap()
            ),
        )
        .unwrap();
        assert_eq!(default_exe(&manifests, "Kinglet", &install), None);
    }
}
