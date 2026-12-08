//! Importação da Steam: lê `libraryfolders.vdf` e os `appmanifest_*.acf` de cada biblioteca.
//! Também acha a conta ativa em `loginusers.vdf` e o tempo de jogo em `localconfig.vdf`.

use std::collections::HashMap;
use std::fs;
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use keyvalues_parser::Obj;

use super::vdf::{child_objs, child_strs, parse_root, str_value};
use super::{ImportedGame, LaunchSpec, Source, SourceError, SourceId};
use crate::achievements::kv_bin::{self, Kv};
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

const APPINFO_V27: u32 = 0x0756_4427;
const APPINFO_V28: u32 = 0x0756_4428;
const APPINFO_V29: u32 = 0x0756_4429;
/// Limite defensivo para o bloco de um único app ou tabela de strings no `appinfo.vdf`.
const MAX_APP_ENTRY_BYTES: usize = 32 * 1024 * 1024;
const MAX_STRING_TABLE_BYTES: usize = 64 * 1024 * 1024;

fn read_u32_le<R: Read>(r: &mut R) -> Option<u32> {
    let mut buf = [0u8; 4];
    r.read_exact(&mut buf).ok()?;
    Some(u32::from_le_bytes(buf))
}

fn read_i64_le<R: Read>(r: &mut R) -> Option<i64> {
    let mut buf = [0u8; 8];
    r.read_exact(&mut buf).ok()?;
    Some(i64::from_le_bytes(buf))
}

fn read_string_table<R: Read + Seek>(r: &mut R, offset: i64) -> Option<Vec<String>> {
    let offset = u64::try_from(offset).ok()?;
    let end = r.seek(SeekFrom::End(0)).ok()?;
    if offset >= end || end - offset > MAX_STRING_TABLE_BYTES as u64 {
        return None;
    }
    r.seek(SeekFrom::Start(offset)).ok()?;
    let mut raw = Vec::new();
    r.read_to_end(&mut raw).ok()?;
    if raw.len() < 4 {
        return None;
    }
    const MAX_STRING_TABLE_ENTRIES: usize = 1_000_000;
    let count = u32::from_le_bytes(raw[..4].try_into().ok()?) as usize;
    if count > MAX_STRING_TABLE_ENTRIES || count > raw.len() - 4 {
        return None;
    }
    let mut pos = 4usize;
    let mut out = Vec::with_capacity(count.min(65_536));
    for _ in 0..count {
        let nul = raw[pos..].iter().position(|&b| b == 0)?;
        out.push(String::from_utf8_lossy(&raw[pos..pos + nul]).into_owned());
        pos += nul + 1;
    }
    Some(out)
}

fn read_appinfo_kv<R: Read + Seek>(r: &mut R, target_appid: u32) -> Option<Kv> {
    let magic = read_u32_le(r)?;
    let _universe = read_u32_le(r)?;
    let (meta_len, string_table_offset) = match magic {
        APPINFO_V27 => (40usize, None),
        APPINFO_V28 => (60usize, None),
        APPINFO_V29 => (60usize, Some(read_i64_le(r)?)),
        _ => return None,
    };
    loop {
        let appid = read_u32_le(r)?;
        if appid == 0 {
            return None;
        }
        let size = read_u32_le(r)? as usize;
        if appid != target_appid {
            r.seek(SeekFrom::Current(size as i64)).ok()?;
            continue;
        }
        if size <= meta_len || size > MAX_APP_ENTRY_BYTES {
            return None;
        }
        let mut entry = vec![0u8; size];
        r.read_exact(&mut entry).ok()?;
        let kv_bytes = &entry[meta_len..];
        let strings = match string_table_offset {
            Some(off) => Some(read_string_table(r, off)?),
            None => None,
        };
        return kv_bin::parse_with_strings(kv_bytes, strings.as_deref()).ok();
    }
}

fn is_non_game_launch_type(ty: &str) -> bool {
    matches!(
        ty.to_ascii_lowercase().as_str(),
        "config"
            | "editor"
            | "tool"
            | "manual"
            | "server"
            | "sdk"
            | "vr"
            | "openvr"
            | "openxr"
            | "othervr"
            | "uninstaller"
    )
}

fn pick_launch_exe(root: &Kv, install_dir: &Path) -> Option<PathBuf> {
    let launch = root
        .path(&["appinfo", "config", "launch"])
        .or_else(|| root.path(&["config", "launch"]))?;
    let mut best: Option<((u8, u8, u8, u32, usize), PathBuf)> = None;
    for (idx, (key, entry)) in launch.entries().iter().enumerate() {
        let Some(raw_exe) = entry.get("executable").and_then(Kv::as_str) else {
            continue;
        };
        let cfg = entry.get("config");
        if let Some(oslist) = cfg.and_then(|c| c.get("oslist")).and_then(Kv::as_str) {
            let oslist = oslist.trim();
            if !oslist.is_empty() && !oslist.to_ascii_lowercase().contains("windows") {
                continue;
            }
        }
        let ty = entry
            .get("type")
            .and_then(Kv::as_str)
            .map(str::trim)
            .unwrap_or("");
        if !ty.is_empty() && is_non_game_launch_type(ty) {
            continue;
        }
        let Some(exe) = super::resolve_install_exe(install_dir, raw_exe) else {
            continue;
        };
        if !exe.is_file() {
            continue;
        }
        let type_rank = if ty.is_empty()
            || ty.eq_ignore_ascii_case("default")
            || ty.eq_ignore_ascii_case("none")
        {
            0
        } else {
            1
        };
        let gated_rank = u8::from(
            cfg.and_then(|c| c.get("betakey").or_else(|| c.get("ownsdlc")))
                .and_then(Kv::as_str)
                .is_some_and(|s| !s.trim().is_empty()),
        );
        let arch_rank = match cfg.and_then(|c| c.get("osarch")).and_then(Kv::as_str) {
            Some(a) if a.trim() == "32" => 1,
            _ => 0,
        };
        let order = key.trim().parse::<u32>().unwrap_or(u32::MAX);
        let rank = (type_rank, gated_rank, arch_rank, order, idx);
        if best.as_ref().is_none_or(|(b, _)| rank < *b) {
            best = Some((rank, exe));
        }
    }
    best.map(|(_, p)| p)
}

/// Executável padrão de um jogo Steam segundo `appcache/appinfo.vdf` (`config/launch/*/executable`).
/// Prioriza Windows e launch padrão, descartando ferramentas/editores/config e checando se existe no disco.
pub fn default_exe(steam_root: &Path, appid: u32, install_dir: &Path) -> Option<PathBuf> {
    if install_dir.as_os_str().is_empty() {
        return None;
    }
    let path = steam_root.join("appcache").join("appinfo.vdf");
    let file = fs::File::open(path).ok()?;
    let mut reader = BufReader::new(file);
    let root = read_appinfo_kv(&mut reader, appid)?;
    pick_launch_exe(&root, install_dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    enum V<'a> {
        Map(Vec<(&'a str, V<'a>)>),
        Str(&'a str),
    }

    fn write_kv_inline(entries: &[(&str, V)], out: &mut Vec<u8>) {
        for (k, v) in entries {
            match v {
                V::Map(inner) => {
                    out.push(0x00);
                    out.extend_from_slice(k.as_bytes());
                    out.push(0);
                    write_kv_inline(inner, out);
                }
                V::Str(s) => {
                    out.push(0x01);
                    out.extend_from_slice(k.as_bytes());
                    out.push(0);
                    out.extend_from_slice(s.as_bytes());
                    out.push(0);
                }
            }
        }
        out.push(0x08);
    }

    fn intern(table: &mut Vec<String>, key: &str) -> u32 {
        if let Some(pos) = table.iter().position(|s| s == key) {
            return pos as u32;
        }
        table.push(key.to_string());
        (table.len() - 1) as u32
    }

    fn write_kv_v29(entries: &[(&str, V)], table: &mut Vec<String>, out: &mut Vec<u8>) {
        for (k, v) in entries {
            let idx = intern(table, k);
            match v {
                V::Map(inner) => {
                    out.push(0x00);
                    out.extend_from_slice(&idx.to_le_bytes());
                    write_kv_v29(inner, table, out);
                }
                V::Str(s) => {
                    out.push(0x01);
                    out.extend_from_slice(&idx.to_le_bytes());
                    out.extend_from_slice(s.as_bytes());
                    out.push(0);
                }
            }
        }
        out.push(0x08);
    }

    fn build_appinfo(magic: u32, apps: &[(u32, &[(&str, V)])]) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(&magic.to_le_bytes());
        out.extend_from_slice(&1u32.to_le_bytes());
        let st_offset_pos = if magic == APPINFO_V29 {
            let p = out.len();
            out.extend_from_slice(&0i64.to_le_bytes());
            Some(p)
        } else {
            None
        };
        let meta_len = if magic == APPINFO_V27 { 40 } else { 60 };
        let mut table = Vec::new();
        for (appid, entries) in apps {
            let mut kv = Vec::new();
            if magic == APPINFO_V29 {
                write_kv_v29(entries, &mut table, &mut kv);
            } else {
                write_kv_inline(entries, &mut kv);
            }
            let size = (meta_len + kv.len()) as u32;
            out.extend_from_slice(&appid.to_le_bytes());
            out.extend_from_slice(&size.to_le_bytes());
            out.extend(std::iter::repeat_n(0u8, meta_len));
            out.extend_from_slice(&kv);
        }
        out.extend_from_slice(&0u32.to_le_bytes());
        if let Some(pos) = st_offset_pos {
            let off = out.len() as i64;
            out[pos..pos + 8].copy_from_slice(&off.to_le_bytes());
            out.extend_from_slice(&(table.len() as u32).to_le_bytes());
            for s in &table {
                out.extend_from_slice(s.as_bytes());
                out.push(0);
            }
        }
        out
    }

    #[test]
    fn default_exe_reads_v28_and_v29_and_prefers_windows_default_game() {
        let tmp = tempfile::tempdir().unwrap();
        let steam = tmp.path().join("Steam");
        let install = tmp.path().join("Hades");
        fs::create_dir_all(steam.join("appcache")).unwrap();
        fs::create_dir_all(install.join("x64")).unwrap();
        let game_exe = install.join("x64").join("Hades.exe");
        let cfg_exe = install.join("Config.exe");
        let opt_exe = install.join("Alt.exe");
        fs::write(&game_exe, b"mz").unwrap();
        fs::write(&cfg_exe, b"mz").unwrap();
        fs::write(&opt_exe, b"mz").unwrap();

        let launch_tree = || {
            vec![(
                "appinfo",
                V::Map(vec![(
                    "config",
                    V::Map(vec![(
                        "launch",
                        V::Map(vec![
                            (
                                "0",
                                V::Map(vec![
                                    ("executable", V::Str("Hades.sh")),
                                    ("config", V::Map(vec![("oslist", V::Str("linux"))])),
                                ]),
                            ),
                            (
                                "1",
                                V::Map(vec![
                                    ("executable", V::Str("Config.exe")),
                                    ("type", V::Str("config")),
                                    ("config", V::Map(vec![("oslist", V::Str("windows"))])),
                                ]),
                            ),
                            (
                                "2",
                                V::Map(vec![
                                    ("executable", V::Str("Alt.exe")),
                                    ("type", V::Str("option1")),
                                    ("config", V::Map(vec![("oslist", V::Str("windows"))])),
                                ]),
                            ),
                            (
                                "3",
                                V::Map(vec![
                                    ("executable", V::Str("x64/Hades.exe")),
                                    ("type", V::Str("default")),
                                    ("config", V::Map(vec![("oslist", V::Str("windows"))])),
                                ]),
                            ),
                        ]),
                    )]),
                )]),
            )]
        };

        for magic in [APPINFO_V27, APPINFO_V28, APPINFO_V29] {
            let other = vec![("appinfo", V::Map(vec![]))];
            let target = launch_tree();
            let blob = build_appinfo(magic, &[(100, &other), (1145360, &target)]);
            fs::write(steam.join("appcache").join("appinfo.vdf"), blob).unwrap();
            assert_eq!(default_exe(&steam, 1145360, &install), Some(game_exe.clone()));
            assert_eq!(default_exe(&steam, 999999, &install), None);
        }
    }

    #[test]
    fn default_exe_handles_missing_or_corrupt_appinfo() {
        let tmp = tempfile::tempdir().unwrap();
        let steam = tmp.path().join("Steam");
        let install = tmp.path().join("Game");
        fs::create_dir_all(steam.join("appcache")).unwrap();
        fs::create_dir_all(&install).unwrap();
        assert_eq!(default_exe(&steam, 620, &install), None);

        fs::write(steam.join("appcache").join("appinfo.vdf"), b"not-vdf").unwrap();
        assert_eq!(default_exe(&steam, 620, &install), None);
    }
}
