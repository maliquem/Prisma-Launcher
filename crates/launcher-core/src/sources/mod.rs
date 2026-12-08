//! Fontes de jogos: tipos compartilhados da importação.

use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};

/// Resolve o executável relativo (ou absoluto dentro de `install_dir`) declarado por uma loja,
/// descartando traversal (`..`), UNC/drive-relative, arquivos não-`.exe` e ajudantes (`is_helper`).
pub(crate) fn resolve_install_exe(install_dir: &Path, raw: &str) -> Option<PathBuf> {
    let raw = raw.trim();
    if raw.is_empty() || install_dir.as_os_str().is_empty() {
        return None;
    }
    let normalized = raw.replace('/', "\\");
    let raw_path = Path::new(&normalized);
    if raw_path.components().any(|c| matches!(c, Component::ParentDir)) {
        return None;
    }
    let path = if raw_path.is_absolute() {
        if normalized.starts_with(r"\\") {
            return None;
        }
        let base = install_dir.to_string_lossy().replace('/', "\\");
        let base_trim = base.trim_end_matches('\\');
        if normalized.len() <= base_trim.len()
            || !normalized[..base_trim.len()].eq_ignore_ascii_case(base_trim)
            || !normalized.as_bytes().get(base_trim.len()).is_some_and(|&b| b == b'\\')
        {
            return None;
        }
        PathBuf::from(normalized)
    } else {
        let mut out = install_dir.to_path_buf();
        let mut pushed = false;
        for c in raw_path.components() {
            match c {
                Component::CurDir => {}
                Component::Normal(seg) => {
                    out.push(seg);
                    pushed = true;
                }
                // Rejeita Prefix (ex.: `C:evil.exe`), RootDir e ParentDir.
                _ => return None,
            }
        }
        if !pushed {
            return None;
        }
        out
    };
    let is_exe = path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("exe"));
    if !is_exe || crate::launch::is_helper(&path) {
        return None;
    }
    Some(path)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SourceId {
    Steam,
    Epic,
    Gog,
    Xbox,
    Manual,
    Emulator,
    /// Recomps: os da autora (registro + `recomp.json`), os do RecompLauncher e os do Quiver.
    Recomp,
}

impl SourceId {
    /// Nome em minúsculas, igual ao do serde; é o valor gravado no banco.
    pub fn as_str(self) -> &'static str {
        match self {
            SourceId::Steam => "steam",
            SourceId::Epic => "epic",
            SourceId::Gog => "gog",
            SourceId::Xbox => "xbox",
            SourceId::Manual => "manual",
            SourceId::Emulator => "emulator",
            SourceId::Recomp => "recomp",
        }
    }

    /// Nome da loja para mostrar ("Steam", "GOG").
    pub fn display_name(self) -> &'static str {
        match self {
            SourceId::Steam => "Steam",
            SourceId::Epic => "Epic",
            SourceId::Gog => "GOG",
            SourceId::Xbox => "Xbox",
            SourceId::Manual => "Manual",
            SourceId::Emulator => "Emuladores",
            SourceId::Recomp => "Recomps",
        }
    }

    pub fn parse(s: &str) -> Option<SourceId> {
        match s {
            "steam" => Some(SourceId::Steam),
            "epic" => Some(SourceId::Epic),
            "gog" => Some(SourceId::Gog),
            "xbox" => Some(SourceId::Xbox),
            "manual" => Some(SourceId::Manual),
            "emulator" => Some(SourceId::Emulator),
            "recomp" => Some(SourceId::Recomp),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum LaunchSpec {
    Uri {
        uri: String,
    },
    Exe {
        path: PathBuf,
        args: Vec<String>,
        workdir: Option<PathBuf>,
    },
    /// ROM aberta por um perfil de emulador, resolvida em `Exe` na hora de jogar. `profile` vazio usa o
    /// padrão da plataforma; `platform` é a da pasta de ROMs.
    Emulator {
        rom: PathBuf,
        #[serde(default)]
        profile: Option<i64>,
        platform: String,
        /// Jogo de vários discos: todos, na ordem (`rom` é o primeiro). Vazio: um disco só (ou um `.m3u`).
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        discs: Vec<PathBuf>,
    },
}

#[derive(Clone, Debug, PartialEq)]
pub struct ImportedGame {
    pub source: SourceId,
    pub source_id: String,
    pub name: String,
    pub install_dir: PathBuf,
    pub launch: LaunchSpec,
}

pub trait Source: Send + Sync {
    fn id(&self) -> SourceId;
    fn scan(&self) -> Result<Vec<ImportedGame>, SourceError>;
}

#[derive(Debug, thiserror::Error)]
pub enum SourceError {
    #[error("not installed")]
    NotInstalled,
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
    #[error("parse {file}: {msg}")]
    Parse { file: PathBuf, msg: String },
}

/// Lojas achadas neste PC, para a boas-vindas.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoreScan {
    pub steam: Option<SteamFound>,
    pub epic: bool,
    pub gog: bool,
    /// O app Xbox está registrado para este usuário.
    pub xbox: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamFound {
    pub accounts: Vec<SteamAccount>,
    /// A conta que `active_account` escolhe (a da importação).
    pub active: Option<u32>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamAccount {
    pub id: u32,
    pub name: String,
}

/// Steam pela raiz no registro e `loginusers.vdf`; Epic pela pasta de manifestos; GOG e Xbox pelo registro.
pub fn detect_stores(reg: &dyn crate::sys::registry::RegistryReader, epic_dir: &std::path::Path) -> StoreScan {
    let steam = steam::steam_root(reg).filter(|r| r.is_dir()).map(|root| SteamFound {
        accounts: steam::steam_accounts(&root),
        active: steam::active_account(&root),
    });
    StoreScan {
        steam,
        epic: epic_dir.is_dir(),
        gog: gog::galaxy_installed(reg),
        xbox: xbox::xbox_app_installed(reg),
    }
}

pub mod clients;
pub mod epic;
pub mod gog;
pub mod import;
pub mod manual;
pub mod recomp;
pub mod steam;
pub mod vdf;
pub mod xbox;

pub use clients::{ClientLaunch, StoreClient, detect_clients};

#[cfg(test)]
mod detect_tests {
    use super::*;
    use crate::sys::registry::{FakeRegistry, Hive};

    #[test]
    fn nothing_installed() {
        let dir = tempfile::tempdir().unwrap();
        let scan = detect_stores(&FakeRegistry::default(), &dir.path().join("sem-epic"));
        assert_eq!(scan, StoreScan::default());
    }

    #[test]
    fn steam_with_two_accounts_epic_and_gog() {
        let dir = tempfile::tempdir().unwrap();
        let steam = dir.path().join("Steam");
        std::fs::create_dir_all(steam.join("config")).unwrap();
        std::fs::write(
            steam.join("config").join("loginusers.vdf"),
            r#""users"
{
    "76561197960265738"
    {
        "AccountName"   "ana_login"
        "PersonaName"   "Ana"
        "MostRecent"    "0"
        "Timestamp"     "100"
    }
    "76561197960265748"
    {
        "AccountName"   "bia"
        "MostRecent"    "1"
        "Timestamp"     "50"
    }
}
"#,
        )
        .unwrap();
        let epic = dir.path().join("Manifests");
        std::fs::create_dir_all(&epic).unwrap();
        let reg = FakeRegistry::default()
            .with(Hive::CurrentUser, r"Software\Valve\Steam", "SteamPath", &steam.to_string_lossy().replace('\\', "/"))
            .with(Hive::LocalMachine, r"SOFTWARE\GOG.com\GalaxyClient\paths", "client", r"C:\GOG Galaxy")
            .with(
                Hive::CurrentUser,
                &format!(r"{}\Microsoft.GamingApp_1.0.0.0_x64__8wekyb3d8bbwe", xbox::PACKAGES_KEY),
                "PackageRootFolder",
                r"C:\Program Files\WindowsApps\Xbox",
            );

        let scan = detect_stores(&reg, &epic);

        let found = scan.steam.expect("Steam achada");
        assert_eq!(
            found.accounts,
            vec![
                SteamAccount { id: 10, name: "Ana".into() },
                SteamAccount { id: 20, name: "bia".into() },
            ]
        );
        assert_eq!(found.active, Some(20));
        assert!(scan.epic);
        assert!(scan.gog);
        assert!(scan.xbox);
    }

    #[test]
    fn steam_key_pointing_to_missing_folder_is_not_steam() {
        let dir = tempfile::tempdir().unwrap();
        let reg = FakeRegistry::default().with(
            Hive::CurrentUser,
            r"Software\Valve\Steam",
            "SteamPath",
            &dir.path().join("nada").to_string_lossy(),
        );
        assert_eq!(detect_stores(&reg, dir.path()).steam, None);
    }

    #[test]
    fn resolve_install_exe_rejects_traversal_unc_and_drive_relative() {
        let dir = Path::new(r"C:\Games\Celeste");
        assert_eq!(
            resolve_install_exe(dir, r"Binaries\Celeste.exe"),
            Some(PathBuf::from(r"C:\Games\Celeste\Binaries\Celeste.exe"))
        );
        assert_eq!(
            resolve_install_exe(dir, r"C:\Games\Celeste\Celeste.exe"),
            Some(PathBuf::from(r"C:\Games\Celeste\Celeste.exe"))
        );
        assert_eq!(resolve_install_exe(dir, r"..\evil.exe"), None);
        assert_eq!(resolve_install_exe(dir, r"C:\Games\Celeste\..\..\Windows\System32\cmd.exe"), None);
        assert_eq!(resolve_install_exe(dir, r"\\host\share\a.exe"), None);
        assert_eq!(resolve_install_exe(dir, r"C:evil.exe"), None);
        assert_eq!(resolve_install_exe(dir, r"C:\Other\evil.exe"), None);
    }
}
