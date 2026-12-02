//! Clientes das lojas instalados no PC (Steam, GOG Galaxy, Epic, Xbox, EA, Ubisoft, Battle.net),
//! usados pelo menu da bandeja (Plano 20).

use std::path::{Path, PathBuf};

use crate::command_exe;
use crate::sys::registry::{Hive, RegistryReader};

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ClientLaunch {
    Exe(PathBuf),
    Uri(String),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct StoreClient {
    pub id: &'static str,
    pub name: &'static str,
    pub launch: ClientLaunch,
}

fn existing_file(p: PathBuf) -> Option<PathBuf> {
    p.is_file().then_some(p)
}

fn command_client(reg: &dyn RegistryReader, key: &str) -> Option<PathBuf> {
    reg.string(Hive::LocalMachine, key, "")
        .or_else(|| reg.string(Hive::CurrentUser, key, ""))
        .and_then(|cmd| command_exe(&cmd))
        .and_then(existing_file)
}

fn steam_exe(reg: &dyn RegistryReader) -> Option<PathBuf> {
    super::steam::steam_root(reg)
        .map(|r| r.join("steam.exe"))
        .and_then(existing_file)
}

fn gog_exe(reg: &dyn RegistryReader) -> Option<PathBuf> {
    reg.string(Hive::LocalMachine, r"SOFTWARE\GOG.com\GalaxyClient\paths", "client")
        .map(|d| PathBuf::from(d.trim()).join("GalaxyClient.exe"))
        .and_then(existing_file)
}

fn epic_exe(reg: &dyn RegistryReader, epic_dir: &Path) -> Option<PathBuf> {
    if let Some(p) = command_client(reg, r"SOFTWARE\Classes\com.epicgames.launcher\shell\open\command") {
        return Some(p);
    }
    if let Some(d) = reg.string(Hive::LocalMachine, r"SOFTWARE\Epic Games\EpicGamesLauncher", "AppDataPath")
        && let Some(p) = existing_file(PathBuf::from(d.trim()).join("EpicGamesLauncher.exe"))
    {
        return Some(p);
    }
    if !epic_dir.is_dir() {
        return None;
    }
    for env in ["ProgramFiles(x86)", "ProgramFiles"] {
        let Some(base) = std::env::var_os(env).map(PathBuf::from) else { continue };
        for arch in ["Win32", "Win64"] {
            let candidate = base
                .join("Epic Games")
                .join("Launcher")
                .join("Portal")
                .join("Binaries")
                .join(arch)
                .join("EpicGamesLauncher.exe");
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

fn xbox_uri(reg: &dyn RegistryReader) -> Option<String> {
    if !super::xbox::xbox_app_installed(reg) {
        return None;
    }
    for full in reg.subkeys(Hive::CurrentUser, super::xbox::PACKAGES_KEY) {
        if !full.to_ascii_lowercase().starts_with("microsoft.gamingapp_") {
            continue;
        }
        let parts: Vec<&str> = full.split('_').collect();
        if parts.len() != 5 {
            continue;
        }
        let family = format!("{}_{}", parts[0], parts[4]);
        let key = format!(r"{}\{}", super::xbox::PACKAGES_KEY, full);
        if let Some(root) = reg.string(Hive::CurrentUser, &key, "PackageRootFolder")
            && let Ok(xml) = std::fs::read_to_string(Path::new(root.trim()).join("AppxManifest.xml"))
            && let Some(app_id) = super::xbox::attr(&xml, "Application", "Id")
        {
            return Some(format!(r"shell:AppsFolder\{family}!{app_id}"));
        }
        return Some(format!(r"shell:AppsFolder\{family}!Microsoft.Xbox.App"));
    }
    Some("xbox://".into())
}

fn ea_exe(reg: &dyn RegistryReader) -> Option<PathBuf> {
    for hive in [Hive::LocalMachine, Hive::CurrentUser] {
        if let Some(p) = reg
            .string(hive, r"SOFTWARE\Electronic Arts\EA Desktop", "LauncherAppPath")
            .map(|s| PathBuf::from(s.trim()))
            .and_then(existing_file)
        {
            return Some(p);
        }
        if let Some(d) = reg.string(hive, r"SOFTWARE\Electronic Arts\EA Desktop", "InstallLocation")
            && let Some(p) = existing_file(PathBuf::from(d.trim()).join("EADesktop.exe"))
                .or_else(|| existing_file(PathBuf::from(d.trim()).join("EA Desktop").join("EADesktop.exe")))
        {
            return Some(p);
        }
    }
    command_client(reg, r"SOFTWARE\Classes\origin2\shell\open\command")
        .or_else(|| command_client(reg, r"SOFTWARE\Classes\eadp\shell\open\command"))
}

fn ubisoft_exe(reg: &dyn RegistryReader) -> Option<PathBuf> {
    if let Some(d) = reg.string(Hive::LocalMachine, r"SOFTWARE\Ubisoft\Launcher", "InstallDir") {
        let dir = PathBuf::from(d.trim());
        if let Some(p) = existing_file(dir.join("UbisoftConnect.exe"))
            .or_else(|| existing_file(dir.join("upc.exe")))
        {
            return Some(p);
        }
    }
    command_client(reg, r"SOFTWARE\Classes\uplay\shell\open\command")
}

fn battlenet_exe(reg: &dyn RegistryReader) -> Option<PathBuf> {
    for key in [
        r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Battle.net",
        r"SOFTWARE\Blizzard Entertainment\Battle.net\Capabilities",
    ] {
        if let Some(d) = reg.string(Hive::LocalMachine, key, "InstallLocation") {
            let dir = PathBuf::from(d.trim());
            if let Some(p) = existing_file(dir.join("Battle.net Launcher.exe"))
                .or_else(|| existing_file(dir.join("Battle.net.exe")))
            {
                return Some(p);
            }
        }
    }
    command_client(reg, r"SOFTWARE\Classes\battlenet\shell\open\command")
}

/// Detecta os clientes de loja presentes neste PC, na ordem do menu.
pub fn detect_clients(reg: &dyn RegistryReader, epic_dir: &Path) -> Vec<StoreClient> {
    let mut out = Vec::new();
    let add_exe = |out: &mut Vec<StoreClient>, id: &'static str, name: &'static str, exe: Option<PathBuf>| {
        if let Some(p) = exe {
            out.push(StoreClient { id, name, launch: ClientLaunch::Exe(p) });
        }
    };
    add_exe(&mut out, "steam", "Steam", steam_exe(reg));
    add_exe(&mut out, "gog", "GOG Galaxy", gog_exe(reg));
    add_exe(&mut out, "epic", "Epic Games", epic_exe(reg, epic_dir));
    if let Some(uri) = xbox_uri(reg) {
        out.push(StoreClient { id: "xbox", name: "Xbox", launch: ClientLaunch::Uri(uri) });
    }
    add_exe(&mut out, "ea", "EA App", ea_exe(reg));
    add_exe(&mut out, "ubisoft", "Ubisoft Connect", ubisoft_exe(reg));
    add_exe(&mut out, "battlenet", "Battle.net", battlenet_exe(reg));
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sys::registry::FakeRegistry;

    #[test]
    fn detects_only_installed_clients_with_existing_exes() {
        let dir = tempfile::tempdir().unwrap();
        let steam_dir = dir.path().join("Steam");
        let gog_dir = dir.path().join("GOG");
        let epic_exe = dir.path().join("Epic").join("EpicGamesLauncher.exe");
        let ea_exe = dir.path().join("EA").join("EADesktop.exe");
        let ubi_dir = dir.path().join("Ubisoft");
        let bnet_dir = dir.path().join("BattleNet");
        for d in [&steam_dir, &gog_dir, epic_exe.parent().unwrap(), ea_exe.parent().unwrap(), &ubi_dir, &bnet_dir] {
            std::fs::create_dir_all(d).unwrap();
        }
        std::fs::write(steam_dir.join("steam.exe"), b"").unwrap();
        std::fs::write(gog_dir.join("GalaxyClient.exe"), b"").unwrap();
        std::fs::write(&epic_exe, b"").unwrap();
        std::fs::write(&ea_exe, b"").unwrap();
        std::fs::write(ubi_dir.join("UbisoftConnect.exe"), b"").unwrap();
        std::fs::write(bnet_dir.join("Battle.net Launcher.exe"), b"").unwrap();

        let xbox_root = dir.path().join("XboxApp");
        std::fs::create_dir_all(&xbox_root).unwrap();
        std::fs::write(
            xbox_root.join("AppxManifest.xml"),
            r#"<Package><Applications><Application Id="Microsoft.Xbox.App" /></Applications></Package>"#,
        )
        .unwrap();

        assert!(detect_clients(&FakeRegistry::default(), &dir.path().join("missing-epic")).is_empty());

        let reg = FakeRegistry::default()
            .with(Hive::CurrentUser, r"Software\Valve\Steam", "SteamPath", &steam_dir.to_string_lossy())
            .with(Hive::LocalMachine, r"SOFTWARE\GOG.com\GalaxyClient\paths", "client", &gog_dir.to_string_lossy())
            .with(
                Hive::LocalMachine,
                r"SOFTWARE\Classes\com.epicgames.launcher\shell\open\command",
                "",
                &format!("\"{}\" \"%1\"", epic_exe.display()),
            )
            .with(
                Hive::CurrentUser,
                &format!(r"{}\Microsoft.GamingApp_2501.1001.1.0_x64__8wekyb3d8bbwe", super::super::xbox::PACKAGES_KEY),
                "PackageRootFolder",
                &xbox_root.to_string_lossy(),
            )
            .with(Hive::LocalMachine, r"SOFTWARE\Electronic Arts\EA Desktop", "LauncherAppPath", &ea_exe.to_string_lossy())
            .with(Hive::LocalMachine, r"SOFTWARE\Ubisoft\Launcher", "InstallDir", &ubi_dir.to_string_lossy())
            .with(
                Hive::LocalMachine,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Battle.net",
                "InstallLocation",
                &bnet_dir.to_string_lossy(),
            );

        let clients = detect_clients(&reg, &dir.path().join("missing-epic"));
        let ids: Vec<_> = clients.iter().map(|c| (c.id, c.name)).collect();
        assert_eq!(
            ids,
            [
                ("steam", "Steam"),
                ("gog", "GOG Galaxy"),
                ("epic", "Epic Games"),
                ("xbox", "Xbox"),
                ("ea", "EA App"),
                ("ubisoft", "Ubisoft Connect"),
                ("battlenet", "Battle.net"),
            ]
        );
        assert_eq!(
            clients[3].launch,
            ClientLaunch::Uri(r"shell:AppsFolder\Microsoft.GamingApp_8wekyb3d8bbwe!Microsoft.Xbox.App".into())
        );
    }
}
