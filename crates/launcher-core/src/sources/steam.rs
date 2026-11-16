//! Importação da Steam: lê `libraryfolders.vdf` e os `appmanifest_*.acf` de cada biblioteca.
//! Também acha a conta ativa em `loginusers.vdf` e o tempo de jogo em `localconfig.vdf`.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use keyvalues_parser::Obj;

use super::vdf::{child_objs, child_strs, parse_root, str_value};
use super::{ImportedGame, LaunchSpec, Source, SourceError, SourceId};
use crate::sys::registry::{Hive, RegistryReader};

/// Itens da Steam que têm manifesto mas não são jogos (Steamworks Common Redistributables).
const IGNORED_APPIDS: [u32; 1] = [228980];

/// Bit de `StateFlags` que marca o app como instalado.
const STATE_FULLY_INSTALLED: u32 = 4;

/// Raiz da Steam segundo o registro do usuário (`SteamPath`, gravado com barras normais).
pub fn steam_root(reg: &dyn RegistryReader) -> Option<PathBuf> {
    let raw = reg.string(Hive::CurrentUser, "Software\\Valve\\Steam", "SteamPath")?;
    let raw = raw.trim();
    if raw.is_empty() {
        return None;
    }
    Some(PathBuf::from(raw.replace('/', "\\")))
}

/// SteamID64 da conta de id 0; o id de 32 bits é a diferença.
pub const STEAMID64_BASE: u64 = 76_561_197_960_265_728;

/// Conta ativa (id de 32 bits) segundo `config\loginusers.vdf`: a marcada com `MostRecent "1"`;
/// sem ela, a de maior `Timestamp`. `None` se o arquivo falta, é ilegível ou não tem conta
/// marcada nem com `Timestamp`.
pub fn active_account(root: &Path) -> Option<u32> {
    let users = login_users(root);
    users
        .iter()
        .find(|u| u.1)
        // Sem `Timestamp` a conta não conta (R6). `max_by_key` devolve o último dos empates;
        // `rev` faz valer o primeiro do arquivo.
        .map(|u| u.0)
        .or_else(|| {
            users
                .iter()
                .rev()
                .filter_map(|u| Some((u.0, u.2?)))
                .max_by_key(|u| u.1)
                .map(|u| u.0)
        })
}

/// Contas de `config\loginusers.vdf`: (id de 32 bits, MostRecent, Timestamp, nome). Vazio se o
/// arquivo falta ou é ilegível.
fn login_users(root: &Path) -> Vec<(u32, bool, Option<i64>, String)> {
    let file = root.join("config").join("loginusers.vdf");
    let Ok(text) = fs::read_to_string(&file) else {
        return Vec::new();
    };
    let obj = match parse_root(&text) {
        Ok(obj) => obj,
        Err(msg) => {
            tracing::warn!(file = %file.display(), %msg, "loginusers.vdf ilegível");
            return Vec::new();
        }
    };
    child_objs(&obj)
        .filter_map(|(key, user)| {
            let id64: u64 = key.trim().parse().ok()?;
            let account = u32::try_from(id64.checked_sub(STEAMID64_BASE)?).ok()?;
            let most_recent = str_value(user, "MostRecent").is_some_and(|v| v.trim() == "1");
            let timestamp = str_value(user, "Timestamp").and_then(|v| v.trim().parse().ok());
            let name = str_value(user, "PersonaName")
                .or_else(|| str_value(user, "AccountName"))
                .unwrap_or_default()
                .to_string();
            Some((account, most_recent, timestamp, name))
        })
        .collect()
}

/// Contas que já entraram na Steam deste PC (boas-vindas).
pub fn steam_accounts(root: &Path) -> Vec<super::SteamAccount> {
    login_users(root)
        .into_iter()
        .map(|(id, _, _, name)| super::SteamAccount { id, name })
        .collect()
}

/// Datas antes disso são marcas da Steam (ex.: `86400`), não a última vez de verdade.
const MIN_LAST_PLAYED: i64 = 946_684_800; // 2000-01-01

/// Filho objeto pela chave, ignorando maiúsculas (a Steam escreve `valve` e `Valve`).
fn child<'a>(obj: &'a Obj<'a>, key: &str) -> Option<&'a Obj<'a>> {
    child_objs(obj)
        .find(|(k, _)| k.eq_ignore_ascii_case(key))
        .map(|(_, v)| v)
}

/// Última vez e tempo de jogo (segundos) por appid, de
/// `userdata/{conta}/config/localconfig.vdf` (`Software/Valve/Steam/apps`). Vazio se o
/// arquivo falta ou é ilegível.
pub fn play_stats(root: &Path, account: u32) -> HashMap<String, (Option<i64>, i64)> {
    let file = root
        .join("userdata")
        .join(account.to_string())
        .join("config")
        .join("localconfig.vdf");
    let Ok(text) = fs::read_to_string(&file) else {
        return HashMap::new();
    };
    let obj = match parse_root(&text) {
        Ok(obj) => obj,
        Err(msg) => {
            tracing::warn!(file = %file.display(), %msg, "localconfig.vdf ilegível");
            return HashMap::new();
        }
    };
    let Some(apps) = child(&obj, "Software")
        .and_then(|o| child(o, "Valve"))
        .and_then(|o| child(o, "Steam"))
        .and_then(|o| child(o, "apps"))
    else {
        return HashMap::new();
    };
    child_objs(apps)
        .filter_map(|(appid, app)| {
            appid.parse::<u32>().ok()?;
            let last = str_value(app, "LastPlayed")
                .and_then(|v| v.trim().parse::<i64>().ok())
                .filter(|t| *t >= MIN_LAST_PLAYED);
            let minutes = str_value(app, "Playtime")
                .and_then(|v| v.trim().parse::<i64>().ok())
                .unwrap_or(0)
                .max(0);
            (last.is_some() || minutes > 0).then(|| (appid.to_string(), (last, minutes * 60)))
        })
        .collect()
}

enum Root {
    Registry(Arc<dyn RegistryReader>),
    Fixed(PathBuf),
}

pub struct SteamSource {
    root: Root,
}

impl SteamSource {
    pub fn new(registry: Arc<dyn RegistryReader>) -> Self {
        Self {
            root: Root::Registry(registry),
        }
    }

    /// Raiz fixa, para testes.
    pub fn with_root(root: PathBuf) -> Self {
        Self {
            root: Root::Fixed(root),
        }
    }

    fn resolve_root(&self) -> Option<PathBuf> {
        match &self.root {
            Root::Registry(reg) => steam_root(reg.as_ref()),
            Root::Fixed(p) => Some(p.clone()),
        }
    }
}

/// Bibliotecas: a própria raiz (mesmo que o arquivo a omita) mais cada `path` de
/// `libraryfolders.vdf`, sem repetir (comparação sem diferenciar maiúsculas).
fn libraries(root: &Path) -> Vec<PathBuf> {
    let mut libs = vec![root.to_path_buf()];
    let vdf_path = root.join("steamapps").join("libraryfolders.vdf");
    match fs::read_to_string(&vdf_path) {
        Ok(text) => match parse_root(&text) {
            Ok(obj) => {
                let mut paths: Vec<&str> = Vec::new();
                for (_, entry) in child_objs(&obj) {
                    if let Some(p) = str_value(entry, "path") {
                        paths.push(p);
                    }
                }
                // Formato antigo: "1" "D:\\Biblioteca"
                for (k, v) in child_strs(&obj) {
                    if k.chars().all(|c| c.is_ascii_digit()) {
                        paths.push(v);
                    }
                }
                for p in paths {
                    let p = PathBuf::from(p.trim());
                    if !p.as_os_str().is_empty() && !libs.iter().any(|l| same_path(l, &p)) {
                        libs.push(p);
                    }
                }
            }
            Err(msg) => {
                tracing::warn!(file = %vdf_path.display(), %msg, "libraryfolders.vdf ilegível")
            }
        },
        Err(e) => {
            tracing::warn!(file = %vdf_path.display(), error = %e, "libraryfolders.vdf não lido")
        }
    }
    libs
}

fn same_path(a: &Path, b: &Path) -> bool {
    let norm = |p: &Path| {
        p.to_string_lossy()
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_lowercase()
    };
    norm(a) == norm(b)
}

/// Lê um manifesto. `Ok(None)` = válido mas não é jogo instalado.
fn read_manifest(path: &Path, library: &Path) -> Result<Option<ImportedGame>, String> {
    let text = fs::read_to_string(path).map_err(|e| e.to_string())?;
    let obj = parse_root(&text)?;
    let appid = str_value(&obj, "appid")
        .ok_or("sem appid")?
        .trim()
        .to_string();
    let appid_num: u32 = appid
        .parse()
        .map_err(|_| format!("appid inválido: {appid}"))?;
    let name = str_value(&obj, "name").ok_or("sem name")?.to_string();
    let installdir = str_value(&obj, "installdir")
        .ok_or("sem installdir")?
        .trim();
    if installdir.is_empty() {
        // A pasta seria `steamapps\common` inteira e casaria com outros jogos.
        return Err("installdir vazio".into());
    }
    let flags: u32 = str_value(&obj, "StateFlags")
        .and_then(|s| s.trim().parse().ok())
        .ok_or("StateFlags ausente ou inválido")?;
    if flags & STATE_FULLY_INSTALLED == 0 || IGNORED_APPIDS.contains(&appid_num) {
        return Ok(None);
    }
    Ok(Some(ImportedGame {
        source: SourceId::Steam,
        launch: LaunchSpec::Uri {
            uri: format!("steam://rungameid/{appid}"),
        },
        source_id: appid,
        name,
        install_dir: library.join("steamapps").join("common").join(installdir),
    }))
}

impl Source for SteamSource {
    fn id(&self) -> SourceId {
        SourceId::Steam
    }

    fn scan(&self) -> Result<Vec<ImportedGame>, SourceError> {
        let root = self
            .resolve_root()
            .filter(|r| r.is_dir())
            .ok_or(SourceError::NotInstalled)?;
        let mut games: Vec<ImportedGame> = Vec::new();
        for lib in libraries(&root) {
            let steamapps = lib.join("steamapps");
            let Ok(entries) = fs::read_dir(&steamapps) else {
                tracing::warn!(library = %lib.display(), "biblioteca Steam inacessível");
                continue;
            };
            let mut files: Vec<PathBuf> = entries
                .filter_map(Result::ok)
                .map(|e| e.path())
                .filter(|p| {
                    p.file_name()
                        .and_then(|n| n.to_str())
                        .is_some_and(|n| n.starts_with("appmanifest_") && n.ends_with(".acf"))
                })
                .collect();
            files.sort();
            for file in files {
                match read_manifest(&file, &lib) {
                    Ok(Some(game)) => {
                        if !games.iter().any(|g| g.source_id == game.source_id) {
                            games.push(game);
                        }
                    }
                    Ok(None) => {}
                    Err(msg) => {
                        tracing::warn!(file = %file.display(), %msg, "manifesto da Steam ignorado")
                    }
                }
            }
        }
        Ok(games)
    }
}
