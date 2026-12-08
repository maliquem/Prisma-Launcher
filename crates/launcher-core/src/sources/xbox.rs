//! Importação do app Xbox / Microsoft Store: os pacotes registrados para o usuário no registro
//! (`AppModel\Repository\Packages`). Jogo é o pacote cuja pasta tem `MicrosoftGame.config` (GDK,
//! Game Pass para PC, inclusive em `XboxGames` de outro disco) ou `xboxservices.config` (UWP com
//! Xbox Live). Abre por `shell:AppsFolder\<família>!<app>`, como o menu Iniciar.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use super::{ImportedGame, LaunchSpec, Source, SourceError, SourceId};
use crate::sys::registry::{Hive, RegistryReader};

pub const PACKAGES_KEY: &str = r"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages";
pub const GAME_CONFIG: &str = "MicrosoftGame.config";
const XBL_CONFIG: &str = "xboxservices.config";
const MANIFEST: &str = "AppxManifest.xml";

/// Resolve um nome indireto (`@{pacote?ms-resource://...}`) no nome que o Windows mostra.
pub type Resolver = fn(&str) -> Option<String>;

/// O app Xbox (`Microsoft.GamingApp`) está registrado para este usuário.
pub fn xbox_app_installed(reg: &dyn RegistryReader) -> bool {
    reg.subkeys(Hive::CurrentUser, PACKAGES_KEY)
        .iter()
        .any(|p| p.to_ascii_lowercase().starts_with("microsoft.gamingapp_"))
}

/// `Nome_Versão_Arq_Recurso_Editor` → (`Nome`, `Nome_Editor`). O nome do pacote não tem `_`.
fn family(full_name: &str) -> Option<(&str, String)> {
    let parts: Vec<&str> = full_name.split('_').collect();
    (parts.len() == 5 && !parts[0].is_empty() && !parts[4].is_empty())
        .then(|| (parts[0], format!("{}_{}", parts[0], parts[4])))
}

/// A pasta do pacote de uma família (a primeira versão registrada que existe no disco).
pub fn package_root(reg: &dyn RegistryReader, family_name: &str) -> Option<PathBuf> {
    reg.subkeys(Hive::CurrentUser, PACKAGES_KEY)
        .iter()
        .filter(|full| family(full).is_some_and(|(_, f)| f.eq_ignore_ascii_case(family_name)))
        .filter_map(|full| root_of(reg, full))
        .find(|root| is_game_dir(root))
}

fn root_of(reg: &dyn RegistryReader, full_name: &str) -> Option<PathBuf> {
    reg.string(
        Hive::CurrentUser,
        &format!(r"{PACKAGES_KEY}\{full_name}"),
        "PackageRootFolder",
    )
    .map(|s| s.trim().to_string())
    .filter(|s| !s.is_empty())
    .map(PathBuf::from)
}

fn is_game_dir(root: &Path) -> bool {
    root.join(GAME_CONFIG).is_file() || root.join(XBL_CONFIG).is_file()
}

/// Executável padrão do jogo Xbox/GDK: `Executable Name` em `MicrosoftGame.config` ou,
/// como fallback, `Application Executable` em `AppxManifest.xml`, resolvido contra `install_dir`.
pub fn default_exe(install_dir: &Path) -> Option<PathBuf> {
    if install_dir.as_os_str().is_empty() {
        return None;
    }
    for (file, tag, attr_name) in [
        (GAME_CONFIG, "Executable", "Name"),
        (MANIFEST, "Application", "Executable"),
    ] {
        let Ok(xml) = std::fs::read_to_string(install_dir.join(file)) else {
            continue;
        };
        if let Some(raw) = attr(&xml, tag, attr_name)
            && let Some(exe) = super::resolve_install_exe(install_dir, &raw)
            && exe.is_file()
        {
            return Some(exe);
        }
    }
    None
}

/// Valor do atributo `name` no primeiro elemento `<tag ...>` do XML.
// shortcut: busca de texto, sem parser de XML; só aspas duplas e as cinco entidades padrão.
// Basta para os arquivos gerados pelas ferramentas da Microsoft; trocar por um parser se aparecer
// um arquivo escrito à mão que não leia.
pub fn attr(xml: &str, tag: &str, name: &str) -> Option<String> {
    let open = format!("<{tag}");
    let mut rest = xml;
    while let Some(i) = rest.find(&open) {
        let after = &rest[i + open.len()..];
        if after.starts_with(char::is_whitespace) {
            let element = &after[..after.find('>')?];
            let key = format!("{name}=\"");
            let mut s = element;
            while let Some(j) = s.find(&key) {
                let value = &s[j + key.len()..];
                if s[..j].ends_with(char::is_whitespace) {
                    let v = &value[..value.find('"')?];
                    return Some(
                        v.replace("&quot;", "\"")
                            .replace("&apos;", "'")
                            .replace("&lt;", "<")
                            .replace("&gt;", ">")
                            .replace("&amp;", "&"),
                    );
                }
                s = value;
            }
            return None;
        }
        rest = after;
    }
    None
}

/// Texto que não é referência a recurso (`ms-resource:`) nem vazio.
fn literal(s: Option<String>) -> Option<String> {
    s.map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty() && !s.starts_with("ms-resource:") && !s.starts_with("@{"))
}

/// O nome do registro, resolvido quando é uma referência a recurso.
fn registry_name(raw: &str, full_name: &str, package: &str, resolve: Resolver) -> Option<String> {
    let raw = raw.trim();
    let indirect = if raw.starts_with("@{") {
        raw.to_string()
    } else if let Some(key) = raw.strip_prefix("ms-resource:") {
        let uri = if key.starts_with("//") {
            format!("ms-resource:{key}")
        } else if key.contains('/') {
            format!("ms-resource://{package}/{key}")
        } else {
            format!("ms-resource://{package}/Resources/{key}")
        };
        format!("@{{{full_name}?{uri}}}")
    } else {
        return literal(Some(raw.to_string()));
    };
    literal(resolve(&indirect))
}

pub struct XboxSource {
    registry: Arc<dyn RegistryReader>,
    resolve: Resolver,
}

impl XboxSource {
    pub fn new(registry: Arc<dyn RegistryReader>) -> Self {
        Self::with_resolver(registry, load_indirect)
    }

    pub fn with_resolver(registry: Arc<dyn RegistryReader>, resolve: Resolver) -> Self {
        Self { registry, resolve }
    }

    fn read_package(&self, full_name: &str) -> Option<ImportedGame> {
        let (package, family_name) = family(full_name)?;
        let root = root_of(self.registry.as_ref(), full_name)?;
        if !is_game_dir(&root) {
            return None;
        }
        let read = |file: &str| std::fs::read_to_string(root.join(file)).unwrap_or_default();
        let config = read(GAME_CONFIG);
        let key = format!(r"{PACKAGES_KEY}\{full_name}");
        // As subchaves do pacote são os ids dos apps dele; no GDK o do jogo é o `Executable Id`.
        let apps = self.registry.subkeys(Hive::CurrentUser, &key);
        let exec_id = attr(&config, "Executable", "Id");
        let app = match exec_id.as_ref().filter(|id| apps.contains(id)) {
            Some(id) => id.clone(),
            None => match apps
                .first()
                .cloned()
                .or_else(|| attr(&read(MANIFEST), "Application", "Id"))
            {
                Some(id) => id,
                None => {
                    tracing::warn!(package = full_name, "pacote do Xbox sem app ignorado");
                    return None;
                }
            },
        };
        let name = self
            .registry
            .string(Hive::CurrentUser, &key, "DisplayName")
            .and_then(|raw| registry_name(&raw, full_name, package, self.resolve))
            .or_else(|| literal(attr(&config, "ShellVisuals", "DefaultDisplayName")))
            .unwrap_or_else(|| package.to_string());
        Some(ImportedGame {
            source: SourceId::Xbox,
            launch: LaunchSpec::Uri {
                uri: format!(r"shell:AppsFolder\{family_name}!{app}"),
            },
            source_id: family_name,
            name,
            install_dir: root,
        })
    }
}

impl Source for XboxSource {
    fn id(&self) -> SourceId {
        SourceId::Xbox
    }

    fn scan(&self) -> Result<Vec<ImportedGame>, SourceError> {
        let packages = self.registry.subkeys(Hive::CurrentUser, PACKAGES_KEY);
        if packages.is_empty() {
            return Err(SourceError::NotInstalled);
        }
        let mut games: Vec<ImportedGame> = Vec::new();
        for full in packages {
            if let Some(game) = self.read_package(&full)
                && !games.iter().any(|g| g.source_id == game.source_id)
            {
                games.push(game);
            }
        }
        games.sort_by(|a, b| a.source_id.cmp(&b.source_id));
        Ok(games)
    }
}

/// `SHLoadIndirectString`: o mesmo texto que o menu Iniciar mostra, no idioma do Windows.
#[cfg(windows)]
fn load_indirect(source: &str) -> Option<String> {
    use windows::Win32::UI::Shell::SHLoadIndirectString;
    use windows::core::HSTRING;
    let mut buf = [0u16; 512];
    // SAFETY: a entrada é uma string terminada em nulo e o buffer vive durante a chamada.
    unsafe { SHLoadIndirectString(&HSTRING::from(source), &mut buf, None) }.ok()?;
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    Some(String::from_utf16_lossy(&buf[..len]))
}

#[cfg(not(windows))]
fn load_indirect(_source: &str) -> Option<String> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sys::registry::FakeRegistry;

    const HALO: &str = "Microsoft.254428597CFE2_1.2.3.0_x64__8wekyb3d8bbwe";
    const FORZA: &str = "Microsoft.SunriseBaseGame_1.0.0.0_x64__8wekyb3d8bbwe";
    const CALC: &str = "Microsoft.WindowsCalculator_11.0.0.0_x64__8wekyb3d8bbwe";

    fn key(full: &str) -> String {
        format!(r"{PACKAGES_KEY}\{full}")
    }

    fn package(
        reg: FakeRegistry,
        full: &str,
        root: &Path,
        name: &str,
        apps: &[&str],
    ) -> FakeRegistry {
        let mut reg = reg
            .with(
                Hive::CurrentUser,
                &key(full),
                "PackageRootFolder",
                &root.to_string_lossy(),
            )
            .with(Hive::CurrentUser, &key(full), "DisplayName", name);
        for app in apps {
            reg = reg.with(
                Hive::CurrentUser,
                &format!(r"{}\{app}", key(full)),
                "x",
                "1",
            );
        }
        reg
    }

    fn resolver(s: &str) -> Option<String> {
        (s == "@{Microsoft.SunriseBaseGame_1.0.0.0_x64__8wekyb3d8bbwe?ms-resource://Microsoft.SunriseBaseGame/Resources/AppName}")
            .then(|| "Forza Horizon 3".to_string())
    }

    #[test]
    fn imports_only_games_with_their_launch_uri() {
        let dir = tempfile::tempdir().unwrap();
        // Jogo do Game Pass em outro disco: a pasta do pacote é a `Content` dentro de `XboxGames`.
        let halo = dir
            .path()
            .join("XboxGames")
            .join("Halo Infinite")
            .join("Content");
        std::fs::create_dir_all(&halo).unwrap();
        std::fs::write(
            halo.join(GAME_CONFIG),
            r#"<Game configVersion="1"><ExecutableList><Executable Name="HaloInfinite.exe" Id="Game" /></ExecutableList>
               <ShellVisuals DefaultDisplayName="Halo Infinite" Square480x480Logo="Logo480.png" /></Game>"#,
        )
        .unwrap();
        let forza = dir.path().join("WindowsApps").join(FORZA);
        std::fs::create_dir_all(&forza).unwrap();
        std::fs::write(forza.join(XBL_CONFIG), "{}").unwrap();
        let calc = dir.path().join("WindowsApps").join(CALC);
        std::fs::create_dir_all(&calc).unwrap();
        let reg = package(
            FakeRegistry::default(),
            HALO,
            &halo,
            "Halo Infinite",
            &["Game", "Launcher"],
        );
        let reg = package(reg, FORZA, &forza, "ms-resource:AppName", &["App"]);
        let reg = package(reg, CALC, &calc, "Calculadora", &["App"]);

        let games = XboxSource::with_resolver(Arc::new(reg), resolver)
            .scan()
            .unwrap();

        assert_eq!(
            games,
            vec![
                ImportedGame {
                    source: SourceId::Xbox,
                    source_id: "Microsoft.254428597CFE2_8wekyb3d8bbwe".into(),
                    name: "Halo Infinite".into(),
                    install_dir: halo,
                    launch: LaunchSpec::Uri {
                        uri: r"shell:AppsFolder\Microsoft.254428597CFE2_8wekyb3d8bbwe!Game".into()
                    },
                },
                ImportedGame {
                    source: SourceId::Xbox,
                    source_id: "Microsoft.SunriseBaseGame_8wekyb3d8bbwe".into(),
                    name: "Forza Horizon 3".into(),
                    install_dir: forza,
                    launch: LaunchSpec::Uri {
                        uri: r"shell:AppsFolder\Microsoft.SunriseBaseGame_8wekyb3d8bbwe!App".into()
                    },
                },
            ]
        );
    }

    #[test]
    fn unresolved_name_falls_back_to_config_then_package() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join(GAME_CONFIG),
            r#"<ShellVisuals DefaultDisplayName="Hellblade &amp; Senua" />"#,
        )
        .unwrap();
        let reg = package(
            FakeRegistry::default(),
            HALO,
            dir.path(),
            "ms-resource:Nome",
            &["Game"],
        );
        let source = XboxSource::with_resolver(Arc::new(reg.clone()), |_| None);
        assert_eq!(source.scan().unwrap()[0].name, "Hellblade & Senua");

        std::fs::write(dir.path().join(GAME_CONFIG), "<Game />").unwrap();
        let source = XboxSource::with_resolver(Arc::new(reg), |_| None);
        assert_eq!(source.scan().unwrap()[0].name, "Microsoft.254428597CFE2");
    }

    #[test]
    fn app_id_comes_from_the_manifest_when_registry_has_none() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(XBL_CONFIG), "{}").unwrap();
        std::fs::write(
            dir.path().join(MANIFEST),
            r#"<Package><Applications><Application Id="Forza" Executable="f.exe"></Application></Applications></Package>"#,
        )
        .unwrap();
        let reg = package(FakeRegistry::default(), FORZA, dir.path(), "Forza", &[]);
        let games = XboxSource::with_resolver(Arc::new(reg), |_| None)
            .scan()
            .unwrap();
        assert_eq!(
            games[0].launch,
            LaunchSpec::Uri {
                uri: r"shell:AppsFolder\Microsoft.SunriseBaseGame_8wekyb3d8bbwe!Forza".into()
            }
        );
    }

    #[test]
    fn package_without_app_or_bad_name_is_skipped_and_empty_registry_is_not_installed() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(GAME_CONFIG), "<Game />").unwrap();
        let reg = package(FakeRegistry::default(), HALO, dir.path(), "DLC", &[]);
        let reg = package(reg, "SemPartes", dir.path(), "x", &["App"]);
        assert!(
            XboxSource::with_resolver(Arc::new(reg), |_| None)
                .scan()
                .unwrap()
                .is_empty()
        );
        assert!(matches!(
            XboxSource::with_resolver(Arc::new(FakeRegistry::default()), |_| None).scan(),
            Err(SourceError::NotInstalled)
        ));
    }

    #[test]
    fn attr_reads_only_whole_names_of_the_right_element() {
        let xml = r#"<Applications><Application xId="no" Id="App"/><ShellVisuals Square150x150Logo="a.png" Logo="b.png"/>"#;
        assert_eq!(attr(xml, "Application", "Id").as_deref(), Some("App"));
        assert_eq!(attr(xml, "ShellVisuals", "Logo").as_deref(), Some("b.png"));
        assert_eq!(attr(xml, "ShellVisuals", "Nada"), None);
        assert_eq!(attr(xml, "Outro", "Id"), None);
    }

    #[test]
    fn finds_the_root_of_a_family_and_the_xbox_app() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(GAME_CONFIG), "<Game />").unwrap();
        let reg = package(FakeRegistry::default(), HALO, dir.path(), "Halo", &["Game"]);
        assert_eq!(
            package_root(&reg, "microsoft.254428597cfe2_8wekyb3d8bbwe").as_deref(),
            Some(dir.path())
        );
        assert_eq!(package_root(&reg, "Outro_8wekyb3d8bbwe"), None);
        assert!(!xbox_app_installed(&reg));
        let reg = package(
            reg,
            "Microsoft.GamingApp_1.0.0.0_x64__8wekyb3d8bbwe",
            dir.path(),
            "Xbox",
            &[],
        );
        assert!(xbox_app_installed(&reg));
    }

    #[test]
    fn default_exe_reads_game_config_then_appx_manifest() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join("Bin")).unwrap();
        let gdk_exe = root.join("Bin").join("HaloInfinite.exe");
        let uwp_exe = root.join("Forza.exe");
        std::fs::write(&gdk_exe, b"mz").unwrap();
        std::fs::write(&uwp_exe, b"mz").unwrap();

        std::fs::write(
            root.join(GAME_CONFIG),
            r#"<Game configVersion="1"><ExecutableList><Executable Name="Bin\HaloInfinite.exe" Id="Game" /></ExecutableList></Game>"#,
        )
        .unwrap();
        std::fs::write(
            root.join(MANIFEST),
            r#"<Package><Applications><Application Id="App" Executable="Forza.exe"></Application></Applications></Package>"#,
        )
        .unwrap();
        // MicrosoftGame.config tem prioridade sobre AppxManifest.xml.
        assert_eq!(default_exe(root), Some(gdk_exe));

        // Sem o arquivo do MicrosoftGame.config no disco, cai no AppxManifest.xml.
        std::fs::write(
            root.join(GAME_CONFIG),
            r#"<Game configVersion="1"><ExecutableList><Executable Name="Missing.exe" Id="Game" /></ExecutableList></Game>"#,
        )
        .unwrap();
        assert_eq!(default_exe(root), Some(uwp_exe));

        // Sem arquivo existente, None.
        std::fs::remove_file(root.join("Forza.exe")).unwrap();
        assert_eq!(default_exe(root), None);
    }
}
