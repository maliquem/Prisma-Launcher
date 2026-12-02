//! Pastas de save e de save state de cada emulador (o que o backup de saves manda ao Prisma como
//! `SaveEmulator`), a versão do exe e os arquivos que estão nelas. Só lê.

use std::path::{Path, PathBuf};

use serde::Serialize;

use super::cheevos::{first_text, text_value, Dirs};
use super::{presets, Emulator};

/// O backup de saves de um emulador neste PC.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmuSaveDirs {
    /// Pasta dos saves (memory cards, `.srm`); `None`: o Launcher não sabe onde fica.
    pub saves: Option<String>,
    pub states: Option<String>,
    /// Versão do exe (`2.0.3`); vazio se o exe não tem.
    pub version: String,
    pub files: Vec<EmuSaveFile>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EmuSaveFile {
    pub name: String,
    /// `save` ou `state`.
    pub kind: &'static str,
    /// Segundos Unix.
    pub changed_at: u64,
}

/// Até quantos arquivos de cada pasta a tela lista.
const MAX_FILES: usize = 200;
const MAX_WALK_DEPTH: usize = 12;
const MAX_DOLPHIN_FILES: usize = 4096;

fn check_reparse(path: &Path) -> Result<bool, std::io::Error> {
    let meta = std::fs::symlink_metadata(path)?;
    if meta.file_type().is_symlink() {
        return Ok(true);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;
        if meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
            return Ok(true);
        }
    }
    Ok(false)
}

/// `true` se o caminho é link simbólico, junção ou não pode ser lido com segurança.
pub fn is_reparse_or_symlink(path: &Path) -> bool {
    check_reparse(path).unwrap_or(true)
}

/// Como `is_reparse_or_symlink`, tratando caminho inexistente (`NotFound`) como seguro para criação.
pub fn is_existing_reparse_or_symlink(path: &Path) -> bool {
    match check_reparse(path) {
        Ok(b) => b,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => false,
        Err(_) => true,
    }
}

/// Pasta `User` do Dolphin (contém `GC`, `Wii` ou subpastas padrão como `Config`/`Cache`/`Load`/`StateSaves`).
pub fn is_dolphin_user_dir(dir: &Path) -> bool {
    ["GC", "Wii", "Config", "Cache", "Load", "StateSaves"]
        .iter()
        .any(|sub| dir.join(sub).is_dir())
}

/// Filtro seguro para saves do Dolphin relativos à pasta `User`: inclui apenas `GC\...` e
/// `Wii\title\...`, excluindo títulos de sistema (`00000001`), binários (`content`), caches,
/// `StateSaves`, arquivos temporários e caminhos não normalizados.
pub fn is_dolphin_save_rel(rel: &Path) -> bool {
    use std::path::Component;
    let mut parts: Vec<String> = Vec::new();
    for c in rel.components() {
        let Component::Normal(s) = c else { return false };
        parts.push(s.to_string_lossy().to_ascii_lowercase());
    }
    if parts.len() < 2 {
        return false;
    }
    let name = parts.last().map(String::as_str).unwrap_or("");
    if matches!(name, "thumbs.db" | ".ds_store" | "desktop.ini" | "title.tmd" | "title.cert")
        || name.ends_with(".tmp")
        || name.ends_with(".part")
        || name.ends_with(".prisma-baixando")
    {
        return false;
    }
    match parts[0].as_str() {
        "gc" => true,
        "wii" => {
            parts.len() >= 5
                && parts[1] == "title"
                && parts[2] != "00000001"
                && parts[4] != "content"
                && parts[4] != "tmp"
        }
        _ => false,
    }
}

/// Coleta caminhos relativos seguros de saves do Dolphin (`GC` e `Wii\title`) sob `root`, sem seguir
/// links simbólicos ou junções.
pub fn collect_dolphin_saves(root: &Path) -> Vec<PathBuf> {
    if !root.is_dir() || is_reparse_or_symlink(root) {
        return Vec::new();
    }
    let mut roots: Vec<(PathBuf, PathBuf, usize)> = Vec::new();
    let gc = root.join("GC");
    if gc.is_dir() && !is_reparse_or_symlink(&gc) {
        roots.push((gc, PathBuf::from("GC"), 1));
    }
    let wii = root.join("Wii");
    let title = wii.join("title");
    if wii.is_dir() && !is_reparse_or_symlink(&wii) && title.is_dir() && !is_reparse_or_symlink(&title) {
        roots.push((title, PathBuf::from("Wii").join("title"), 2));
    }
    let mut out = Vec::new();
    while let Some((dir, rel_dir, depth)) = roots.pop() {
        if depth > MAX_WALK_DEPTH || out.len() >= MAX_DOLPHIN_FILES {
            continue;
        }
        let Ok(rd) = std::fs::read_dir(&dir) else { continue };
        for e in rd.flatten() {
            if out.len() >= MAX_DOLPHIN_FILES {
                break;
            }
            let abs = e.path();
            if is_reparse_or_symlink(&abs) {
                continue;
            }
            let rel = rel_dir.join(e.file_name());
            let Ok(ft) = e.file_type() else { continue };
            if ft.is_dir() {
                if depth < MAX_WALK_DEPTH && !dolphin_skip_dir(&rel) {
                    roots.push((abs, rel, depth + 1));
                }
            } else if ft.is_file() && is_dolphin_save_rel(&rel) {
                out.push(rel);
            }
        }
    }
    out.sort();
    out
}

fn dolphin_skip_dir(rel: &Path) -> bool {
    let parts: Vec<String> = rel
        .components()
        .filter_map(|c| match c {
            std::path::Component::Normal(s) => Some(s.to_string_lossy().to_ascii_lowercase()),
            _ => None,
        })
        .collect();
    parts.first().is_some_and(|p| p == "wii")
        && parts.get(1).is_some_and(|p| p == "title")
        && (parts.get(2).is_some_and(|p| p == "00000001")
            || parts.get(4).is_some_and(|p| p == "content" || p == "tmp"))
}

/// Onde cada emulador guarda saves e states: o modo portátil (marcador ao lado do exe), a pasta padrão e, quando
/// o emulador tem, a chave da config que muda a pasta (caminho relativo vale a partir da pasta de dados).
/// Fontes (pesquisa de 2026-11-29): código do PCSX2 (`Pcsx2Config.cpp`), wiki do Dolphin (User and Data Folders),
/// doc do PPSSPP (`installed.txt`), wiki do Azahar (`user`), `retroarch.cfg` do RetroArch; DuckStation, Cemu,
/// Ryujinx, Eden, Xenia, Mesen, Snes9x e Flycast por guias de terceiros e pelo padrão dos forks (yuzu, Citra).
/// mGBA (`config.c`, `SettingsView.cpp`), melonDS (`Config.cpp`) e bsnes (`settings.cpp`, `paths.cpp`) pelo código:
/// com a chave vazia (o padrão) guardam ao lado da ROM, sem uma pasta só, e a tela pede a pasta à mão.
/// shortcut: o simple64 fica sem pasta (sem fonte confirmada) e o xemu guarda dentro da imagem do HD (fora do
/// backup); conferir num PC com eles instalados se alguém pedir.
pub fn save_dirs(emu: &Emulator, dirs: &Dirs) -> (Option<PathBuf>, Option<PathBuf>) {
    let Some(exe_dir) = Path::new(emu.exe.trim()).parent() else { return (None, None) };
    let under = |base: &Option<PathBuf>, rest: &str| base.as_ref().map(|b| b.join(rest));
    // A pasta de dados: a do exe com o marcador (arquivo ou pasta), senão a padrão.
    let data = |marker: &str, sub: &str, default: Option<PathBuf>| -> Option<PathBuf> {
        if exe_dir.join(marker).exists() {
            Some(exe_dir.join(sub))
        } else {
            default
        }
    };
    // A pasta da chave da config (relativa à base) ou, sem ela, a padrão.
    let pick = |base: &Path, cfg: Option<&str>, section: &str, key: &str, default: &str| -> PathBuf {
        match cfg.and_then(|t| text_value(t, section, key)).filter(|v| !v.trim().is_empty()) {
            Some(v) => base.join(v.trim()),
            None => base.join(default),
        }
    };
    let both = |base: Option<PathBuf>, saves: &str, states: Option<&str>| match base {
        Some(b) => (Some(b.join(saves)), states.map(|s| b.join(s))),
        None => (None, None),
    };
    match emu.preset.as_deref() {
        Some(presets::RETROARCH) => {
            let base = if exe_dir.join("retroarch.cfg").is_file() {
                Some(exe_dir.to_path_buf())
            } else {
                under(&dirs.app_data, "RetroArch")
            };
            let cfg = base.as_ref().and_then(|b| first_text(&[b.join("retroarch.cfg")]));
            // Sem `retroarch.cfg`, o padrão do instalador (`:\saves`). `:\` é a pasta do exe; vazio ou `default`, ao
            // lado da ROM (sem uma pasta só).
            let dir = |key: &str, default: &str| -> Option<PathBuf> {
                let Some(t) = &cfg else { return Some(exe_dir.join(default)) };
                let v = text_value(t, "", key).unwrap_or_default();
                let v = v.trim();
                if v.is_empty() || v.eq_ignore_ascii_case("default") {
                    None
                } else if let Some(rest) = v.strip_prefix(r":\").or_else(|| v.strip_prefix(":/")) {
                    Some(exe_dir.join(rest))
                } else {
                    base.as_ref().map(|b| b.join(v))
                }
            };
            (dir("savefile_directory", "saves"), dir("savestate_directory", "states"))
        }
        Some("duckstation") => {
            let Some(base) = data("portable.txt", "", under(&dirs.documents, "DuckStation")) else { return (None, None) };
            let cfg = first_text(&[base.join("settings.ini")]);
            (
                Some(pick(&base, cfg.as_deref(), "MemoryCards", "Directory", "memcards")),
                Some(pick(&base, cfg.as_deref(), "Folders", "SaveStates", "savestates")),
            )
        }
        Some("pcsx2") => {
            // `portable.txt` com texto: o texto é a pasta de dados.
            let txt = std::fs::read_to_string(exe_dir.join("portable.txt")).ok().map(|t| t.trim().to_string());
            let base = match txt {
                Some(t) if !t.is_empty() => Some(exe_dir.join(t)),
                Some(_) => Some(exe_dir.to_path_buf()),
                None => data("portable.ini", "", under(&dirs.documents, "PCSX2")),
            };
            let Some(base) = base else { return (None, None) };
            let cfg = first_text(&[base.join(r"inis\PCSX2.ini")]);
            (
                Some(pick(&base, cfg.as_deref(), "Folders", "MemoryCards", "memcards")),
                Some(pick(&base, cfg.as_deref(), "Folders", "Savestates", "sstates")),
            )
        }
        // A pasta antiga (`Documentos`) continua valendo se existe; a nova é `%APPDATA%`.
        // Inclui `GC` e `Wii\title` via `User` com exclusões seguras em `is_dolphin_save_rel`.
        // shortcut: `UserConfigPath` do registro do Dolphin não é lido; apontar a pasta à mão se mudou.
        Some("dolphin") => {
            let old = under(&dirs.documents, "Dolphin Emulator").filter(|d| d.is_dir());
            let default = old.or_else(|| under(&dirs.app_data, "Dolphin Emulator"));
            let base = data("portable.txt", "User", default);
            let states = base.as_ref().map(|b| b.join("StateSaves"));
            (base, states)
        }
        // Sem `installed.txt` é portátil (`memstick` ao lado do exe); com ele, o caminho escrito ou `Documentos\PPSSPP`.
        Some("ppsspp") => {
            let base = match std::fs::read_to_string(exe_dir.join("installed.txt")).ok().map(|t| t.trim().to_string()) {
                None => Some(exe_dir.join("memstick")),
                Some(t) if !t.is_empty() => Some(PathBuf::from(t)),
                Some(_) => under(&dirs.documents, "PPSSPP"),
            };
            both(base, r"PSP\SAVEDATA", Some(r"PSP\PPSSPP_STATE"))
        }
        Some("azahar") => {
            let default = under(&dirs.app_data, "Azahar").filter(|d| d.is_dir()).or_else(|| under(&dirs.app_data, "Citra"));
            both(data("user", "user", default), "sdmc", Some("states"))
        }
        Some("cemu") => {
            let Some(base) = data("portable", "portable", under(&dirs.app_data, "Cemu")) else { return (None, None) };
            // O `mlc01` pode morar em outra pasta (`<mlc_path>` do `settings.xml`).
            let mlc = first_text(&[base.join("settings.xml")])
                .and_then(|t| Some(t.split_once("<mlc_path>")?.1.split_once("</mlc_path>")?.0.trim().to_string()))
                .filter(|p| !p.is_empty())
                .map(PathBuf::from)
                .unwrap_or_else(|| base.join("mlc01"));
            (Some(mlc.join(r"usr\save")), None)
        }
        Some("ryujinx") => both(data("portable", "portable", under(&dirs.app_data, "Ryujinx")), r"bis\user\save", None),
        Some("eden") => both(data("user", "user", under(&dirs.app_data, "eden")), r"nand\user\save", None),
        Some("xenia") => both(data("portable.txt", "", under(&dirs.documents, "Xenia")), "content", None),
        Some("mesen") => both(data("settings.json", "", under(&dirs.documents, "Mesen2")), "Saves", Some("SaveStates")),
        // Os dois guardam saves e states na mesma pasta ao lado do exe: o backup dos saves já leva os states.
        Some("snes9x") => (Some(exe_dir.join("Saves")), None),
        Some("flycast") => (Some(exe_dir.join("data")), None),
        // `config.ini` ao lado do exe com `portable.ini`, senão `%APPDATA%\mGBA`; o Qt grava em `[ports.qt]`.
        Some("mgba") => {
            let cfg = data("portable.ini", "", under(&dirs.app_data, "mGBA")).and_then(|b| first_text(&[b.join("config.ini")]));
            let key = |k: &str| cfg.as_deref().and_then(|t| text_value(t, "ports.qt", k).or_else(|| text_value(t, "", k)));
            (folder(exe_dir, key("savegamePath")), folder(exe_dir, key("savestatePath")))
        }
        // `melonDS.toml` (`[Instance0]`) ou o antigo `melonDS.ini` (fora de seção), ao lado do exe ou em `%APPDATA%`.
        Some("melonds") => {
            let cfg = std::iter::once(exe_dir.to_path_buf())
                .chain(under(&dirs.app_data, "melonDS"))
                .find_map(|b| first_text(&[b.join("melonDS.toml"), b.join("melonDS.ini")]));
            let key = |k: &str| cfg.as_deref().and_then(|t| text_value(t, "Instance0", k).or_else(|| text_value(t, "", k)));
            // O TOML escreve `\` como `\\`.
            let path = |k: &str| folder(exe_dir, key(k).map(|v| v.replace(r"\\", r"\")));
            (path("SaveFilePath"), path("SavestatePath"))
        }
        // `settings.bml` ao lado do exe, senão `%LOCALAPPDATA%\bsnes`; `Path/Saves` e `Path/States`.
        Some("bsnes") => {
            let files: Vec<PathBuf> =
                std::iter::once(exe_dir.join("settings.bml")).chain(under(&dirs.local_app_data, r"bsnes\settings.bml")).collect();
            let cfg = first_text(&files);
            let key = |k: &str| cfg.as_deref().and_then(|t| bml_value(t, "Path", k));
            (folder(exe_dir, key("Saves")), folder(exe_dir, key("States")))
        }
        _ => (None, None),
    }
}

/// A pasta de uma chave da config; vazia (ao lado da ROM) ou ausente: `None`. Relativa: a partir da pasta do exe.
fn folder(exe_dir: &Path, v: Option<String>) -> Option<PathBuf> {
    v.map(|v| v.trim().to_string()).filter(|v| !v.is_empty()).map(|v| exe_dir.join(v))
}

/// `Pai/filho` de um `.bml` do bsnes: `Pai` sem recuo, `  filho: valor` recuado embaixo dele.
fn bml_value(text: &str, parent: &str, key: &str) -> Option<String> {
    let mut inside = false;
    for line in text.lines() {
        if !line.starts_with([' ', '\t']) {
            inside = line.trim() == parent;
        } else if inside
            && let Some((k, v)) = line.trim().split_once(':')
            && k.trim() == key
        {
            return Some(v.trim().to_string());
        }
    }
    None
}

/// Os arquivos das duas pastas, os mais novos primeiro.
pub fn list_files(saves: Option<&Path>, states: Option<&Path>) -> Vec<EmuSaveFile> {
    list_files_for(None, saves, states)
}

/// Como `list_files`, aplicando regras específicas do preset (no Dolphin, coleta `GC` e
/// `Wii\title` com exclusões seguras quando `saves` aponta para a pasta `User`).
pub fn list_files_for(preset: Option<&str>, saves: Option<&Path>, states: Option<&Path>) -> Vec<EmuSaveFile> {
    let mut out = Vec::new();
    if preset == Some("dolphin")
        && let Some(root) = saves.filter(|p| is_dolphin_user_dir(p))
    {
        let mut files: Vec<_> = collect_dolphin_saves(root)
            .into_iter()
            .filter_map(|rel| {
                let meta = std::fs::symlink_metadata(root.join(&rel)).ok().filter(|m| m.is_file())?;
                let at = meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_secs();
                Some(EmuSaveFile { name: rel.to_string_lossy().into_owned(), kind: "save", changed_at: at })
            })
            .collect();
        files.sort_by(|a, b| b.changed_at.cmp(&a.changed_at).then_with(|| a.name.cmp(&b.name)));
        files.truncate(MAX_FILES);
        out.extend(files);
        if let Some(st) = states {
            out.extend(list_top_files(st, "state"));
        }
    } else {
        for (dir, kind) in [(saves, "save"), (states, "state")] {
            if let Some(d) = dir {
                out.extend(list_top_files(d, kind));
            }
        }
    }
    out.sort_by(|a, b| b.changed_at.cmp(&a.changed_at).then_with(|| a.name.cmp(&b.name)));
    out
}

fn list_top_files(dir: &Path, kind: &'static str) -> Vec<EmuSaveFile> {
    let Ok(rd) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut files: Vec<_> = rd
        .flatten()
        .filter_map(|e| {
            let meta = e.metadata().ok().filter(|m| m.is_file())?;
            let at = meta.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_secs();
            Some(EmuSaveFile { name: e.file_name().to_string_lossy().into_owned(), kind, changed_at: at })
        })
        .collect();
    files.sort_by(|a, b| b.changed_at.cmp(&a.changed_at));
    files.truncate(MAX_FILES);
    files
}

/// Versão do exe (`FileVersion` fixa do recurso), sem os `.0` do fim; `None` sem recurso de versão.
#[cfg(windows)]
pub fn exe_version(exe: &Path) -> Option<String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW, VS_FIXEDFILEINFO};
    use windows::core::PCWSTR;

    let wide: Vec<u16> = exe.as_os_str().encode_wide().chain(Some(0)).collect();
    let path = PCWSTR(wide.as_ptr());
    // SAFETY: `wide` termina em 0 e vive até o fim; o buffer tem o tamanho que o Windows pediu, e o ponteiro
    // devolvido pelo `VerQueryValueW` aponta para dentro dele, com `len` bytes.
    unsafe {
        let size = GetFileVersionInfoSizeW(path, None);
        if size == 0 {
            return None;
        }
        let mut buf = vec![0u8; size as usize];
        GetFileVersionInfoW(path, None, size, buf.as_mut_ptr().cast()).ok()?;
        let mut ptr = std::ptr::null_mut();
        let mut len = 0u32;
        let root: Vec<u16> = "\\".encode_utf16().chain(Some(0)).collect();
        if !VerQueryValueW(buf.as_ptr().cast(), PCWSTR(root.as_ptr()), &mut ptr, &mut len).as_bool()
            || (len as usize) < std::mem::size_of::<VS_FIXEDFILEINFO>()
        {
            return None;
        }
        let info = &*(ptr as *const VS_FIXEDFILEINFO);
        Some(version_text([
            info.dwFileVersionMS >> 16,
            info.dwFileVersionMS & 0xffff,
            info.dwFileVersionLS >> 16,
            info.dwFileVersionLS & 0xffff,
        ]))
    }
}

#[cfg(not(windows))]
pub fn exe_version(_exe: &Path) -> Option<String> {
    None
}

/// `2.0.3.0` → `2.0.3`; sempre deixa ao menos `a.b`.
fn version_text(parts: [u32; 4]) -> String {
    let mut n = 4;
    while n > 2 && parts[n - 1] == 0 {
        n -= 1;
    }
    parts[..n].iter().map(u32::to_string).collect::<Vec<_>>().join(".")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn emu(preset: &str, exe: &Path) -> Emulator {
        Emulator {
            id: None,
            name: preset.into(),
            preset: Some(preset.into()),
            exe: exe.to_string_lossy().into_owned(),
            profiles: vec![],
        }
    }

    #[test]
    fn portable_marker_else_documents() {
        let t = tempfile::tempdir().unwrap();
        let exe = t.path().join("duckstation.exe");
        let docs = t.path().join("Docs");
        let dirs = Dirs { documents: Some(docs.clone()), ..Default::default() };
        assert_eq!(
            save_dirs(&emu("duckstation", &exe), &dirs),
            (Some(docs.join(r"DuckStation\memcards")), Some(docs.join(r"DuckStation\savestates")))
        );
        std::fs::write(t.path().join("portable.txt"), "").unwrap();
        assert_eq!(save_dirs(&emu("duckstation", &exe), &dirs).0, Some(t.path().join("memcards")));
        assert_eq!(save_dirs(&emu("dolphin", &exe), &dirs).1, Some(t.path().join(r"User\StateSaves")));
        assert_eq!(save_dirs(&emu("retroarch", &exe), &dirs).1, Some(t.path().join("states")));
        assert_eq!(save_dirs(&emu("melonds", &exe), &dirs), (None, None));
    }

    #[test]
    fn config_keys_move_the_folders() {
        let t = tempfile::tempdir().unwrap();
        let exe = t.path().join("emu.exe");
        let dirs = Dirs::default();
        // RetroArch: `:\` é a pasta do exe; vazio fica ao lado da ROM (sem pasta).
        std::fs::write(t.path().join("retroarch.cfg"), "savefile_directory = \":\\meus\"\nsavestate_directory = \"\"\n").unwrap();
        assert_eq!(save_dirs(&emu("retroarch", &exe), &dirs), (Some(t.path().join("meus")), None));
        // PCSX2 portátil: `[Folders]` do `inis\PCSX2.ini`, relativo à pasta de dados.
        std::fs::write(t.path().join("portable.ini"), "").unwrap();
        std::fs::create_dir_all(t.path().join("inis")).unwrap();
        std::fs::write(t.path().join(r"inis\PCSX2.ini"), "[Folders]\nMemoryCards = cartoes\n").unwrap();
        assert_eq!(save_dirs(&emu("pcsx2", &exe), &dirs), (Some(t.path().join("cartoes")), Some(t.path().join("sstates"))));
        // DuckStation: `[MemoryCards] Directory` absoluto.
        std::fs::write(t.path().join("portable.txt"), "").unwrap();
        std::fs::write(t.path().join("settings.ini"), "[MemoryCards]\nDirectory = D:\\Cards\n").unwrap();
        assert_eq!(save_dirs(&emu("duckstation", &exe), &dirs).0, Some(PathBuf::from(r"D:\Cards")));
        // PPSSPP: sem `installed.txt` é portátil; com ele vazio, Documentos.
        let docs = Dirs { documents: Some(t.path().join("Docs")), ..Default::default() };
        assert_eq!(save_dirs(&emu("ppsspp", &exe), &docs).0, Some(t.path().join(r"memstick\PSP\SAVEDATA")));
        std::fs::write(t.path().join("installed.txt"), "").unwrap();
        assert_eq!(save_dirs(&emu("ppsspp", &exe), &docs).1, Some(t.path().join(r"Docs\PPSSPP\PSP\PPSSPP_STATE")));
        // Cemu: o `mlc_path` do `settings.xml` portátil.
        std::fs::create_dir_all(t.path().join("portable")).unwrap();
        std::fs::write(t.path().join(r"portable\settings.xml"), "<content><mlc_path>E:\\mlc</mlc_path></content>").unwrap();
        assert_eq!(save_dirs(&emu("cemu", &exe), &dirs), (Some(PathBuf::from(r"E:\mlc\usr\save")), None));
    }

    /// melonDS, mGBA e bsnes: a pasta só existe com a chave preenchida (vazia = ao lado da ROM).
    #[test]
    fn rom_side_emulators_need_the_key() {
        let t = tempfile::tempdir().unwrap();
        let exe = t.path().join("emu.exe");
        let app = t.path().join("Roaming");
        let local = t.path().join("Local");
        let dirs = Dirs { app_data: Some(app.clone()), local_app_data: Some(local.clone()), ..Default::default() };
        for p in ["melonds", "mgba", "bsnes", "simple64", "xemu"] {
            assert_eq!(save_dirs(&emu(p, &exe), &dirs), (None, None), "{p}");
        }
        // mGBA em `%APPDATA%`: `[ports.qt]`, com a de state vazia.
        std::fs::create_dir_all(app.join("mGBA")).unwrap();
        std::fs::write(app.join(r"mGBA\config.ini"), "[ports.qt]\nsavegamePath=D:\\GBA\\saves\nsavestatePath=\n").unwrap();
        assert_eq!(save_dirs(&emu("mgba", &exe), &dirs), (Some(PathBuf::from(r"D:\GBA\saves")), None));
        // Caminho relativo: a partir da pasta do exe.
        std::fs::write(app.join(r"mGBA\config.ini"), "[ports.qt]\nsavegamePath=saves\n").unwrap();
        assert_eq!(save_dirs(&emu("mgba", &exe), &dirs), (Some(t.path().join("saves")), None));
        // melonDS 1.x ao lado do exe: TOML com `\\`.
        std::fs::write(
            t.path().join("melonDS.toml"),
            "[Instance0]\nSaveFilePath = \"D:\\\\DS\\\\saves\"\nSavestatePath = \"D:\\\\DS\\\\states\"\n",
        )
        .unwrap();
        assert_eq!(
            save_dirs(&emu("melonds", &exe), &dirs),
            (Some(PathBuf::from(r"D:\DS\saves")), Some(PathBuf::from(r"D:\DS\states")))
        );
        // bsnes em `%LOCALAPPDATA%`: os filhos de `Path` (o `Saves` de outro pai não conta).
        std::fs::create_dir_all(local.join("bsnes")).unwrap();
        std::fs::write(
            local.join(r"bsnes\settings.bml"),
            "Video\n  Saves: X:/nao/\nPath\n  Games: C:/roms/\n  Saves: C:/SNES/saves/\n  States\n",
        )
        .unwrap();
        assert_eq!(save_dirs(&emu("bsnes", &exe), &dirs), (Some(PathBuf::from("C:/SNES/saves/")), None));
    }

    #[test]
    fn lists_both_folders_newest_first() {
        let t = tempfile::tempdir().unwrap();
        let (s, st) = (t.path().join("s"), t.path().join("st"));
        std::fs::create_dir_all(&s).unwrap();
        std::fs::create_dir_all(st.join("sub")).unwrap();
        std::fs::write(s.join("a.mcd"), "x").unwrap();
        std::fs::write(st.join("b.sav"), "y").unwrap();
        let files = list_files(Some(&s), Some(&st));
        let mut names: Vec<_> = files.iter().map(|f| (f.name.as_str(), f.kind)).collect();
        names.sort();
        assert_eq!(names, [("a.mcd", "save"), ("b.sav", "state")]);
        assert!(list_files(Some(&t.path().join("nada")), None).is_empty());
    }

    #[test]
    fn version_drops_trailing_zeros() {
        assert_eq!(version_text([2, 0, 3, 0]), "2.0.3");
        assert_eq!(version_text([1, 0, 0, 0]), "1.0");
        assert_eq!(version_text([1, 21, 0, 7]), "1.21.0.7");
    }

    #[test]
    fn dolphin_covers_gc_and_wii_title_with_safe_exclusions() {
        let t = tempfile::tempdir().unwrap();
        let exe = t.path().join("Dolphin.exe");
        let docs = t.path().join("Docs");
        let app = t.path().join("AppData");
        let old_user = docs.join("Dolphin Emulator");
        let new_user = app.join("Dolphin Emulator");
        std::fs::create_dir_all(&new_user).unwrap();
        let dirs = Dirs {
            documents: Some(docs.clone()),
            app_data: Some(app.clone()),
            ..Default::default()
        };
        assert_eq!(
            save_dirs(&emu("dolphin", &exe), &dirs),
            (Some(new_user.clone()), Some(new_user.join("StateSaves")))
        );
        std::fs::create_dir_all(&old_user).unwrap();
        assert_eq!(
            save_dirs(&emu("dolphin", &exe), &dirs),
            (Some(old_user.clone()), Some(old_user.join("StateSaves")))
        );

        std::fs::write(t.path().join("portable.txt"), "").unwrap();
        let user = t.path().join("User");
        assert_eq!(
            save_dirs(&emu("dolphin", &exe), &dirs),
            (Some(user.clone()), Some(user.join("StateSaves")))
        );

        let put = |rel: &str| {
            let p = user.join(rel);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(&p, b"save").unwrap();
        };
        // Incluídos: GC e Wii\title de jogos/canais de usuário.
        put(r"GC\MemoryCardA.USA.raw");
        put(r"GC\USA\Card A\01-GALE.gci");
        put(r"Wii\title\00010000\524d4745\data\banner.bin");
        put(r"Wii\title\00010002\48414341\data\RFL_DB.dat");
        // Excluídos seguros: sistema Wii, binários content, caches, StateSaves, sys/shared e temporários.
        put(r"Wii\title\00000001\00000002\data\setting.txt");
        put(r"Wii\title\00010001\48415858\content\00000000.app");
        put(r"Wii\title\00010001\48415858\content\title.tmd");
        put(r"Wii\title\00010000\524d4745\tmp\scratch.bin");
        put(r"Wii\title\00010000\524d4745\data\save.tmp");
        put(r"Wii\title\00010000\524d4745\data\Thumbs.db");
        put(r"Wii\sys\uid.sys");
        put(r"Wii\shared1\content.map");
        put(r"StateSaves\RMGE01.s01");
        put(r"Cache\shaders.cache");
        put(r"Load\Textures\RMGE01\tex.png");
        put(r"Config\Dolphin.ini");
        put(r"loose.txt");

        let collected: Vec<String> = collect_dolphin_saves(&user)
            .into_iter()
            .map(|p| p.to_string_lossy().replace('/', "\\"))
            .collect();
        assert_eq!(
            collected,
            [
                r"GC\MemoryCardA.USA.raw",
                r"GC\USA\Card A\01-GALE.gci",
                r"Wii\title\00010000\524d4745\data\banner.bin",
                r"Wii\title\00010002\48414341\data\RFL_DB.dat",
            ]
        );

        let listed = list_files_for(Some("dolphin"), Some(&user), Some(&user.join("StateSaves")));
        let mut save_names: Vec<_> = listed.iter().filter(|f| f.kind == "save").map(|f| f.name.as_str()).collect();
        save_names.sort();
        assert_eq!(
            save_names,
            [
                r"GC\MemoryCardA.USA.raw",
                r"GC\USA\Card A\01-GALE.gci",
                r"Wii\title\00010000\524d4745\data\banner.bin",
                r"Wii\title\00010002\48414341\data\RFL_DB.dat",
            ]
        );
        let state_names: Vec<_> = listed.iter().filter(|f| f.kind == "state").map(|f| f.name.as_str()).collect();
        assert_eq!(state_names, ["RMGE01.s01"]);

        assert!(!is_dolphin_save_rel(Path::new(r"..\outside.bin")));
        assert!(!is_dolphin_save_rel(Path::new(r"Wii\title\00000001\00000002\data\a")));

        // Pasta User recém-criada só com Config/Cache (sem GC nem Wii) ainda é reconhecida como User.
        let fresh = t.path().join("FreshUser");
        std::fs::create_dir_all(fresh.join("Config")).unwrap();
        std::fs::create_dir_all(fresh.join("Cache")).unwrap();
        std::fs::write(fresh.join("portable-note.txt"), b"x").unwrap();
        assert!(is_dolphin_user_dir(&fresh));
        assert!(list_files_for(Some("dolphin"), Some(&fresh), None).is_empty());
    }

    #[cfg(windows)]
    #[test]
    fn dolphin_skips_junction_inside_wii_title() {
        let t = tempfile::tempdir().unwrap();
        let user = t.path().join("User");
        let outside = t.path().join("outside");
        std::fs::create_dir_all(user.join(r"Wii\title\00010000\524d4745\data")).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(user.join(r"Wii\title\00010000\524d4745\data\ok.bin"), b"1").unwrap();
        std::fs::write(outside.join("secret.bin"), b"2").unwrap();
        let junc = user.join(r"Wii\title\00010000\linked");
        let linked = std::process::Command::new("cmd")
            .args(["/c", "mklink", "/J"])
            .arg(&junc)
            .arg(&outside)
            .output()
            .is_ok_and(|o| o.status.success());
        let got: Vec<String> = collect_dolphin_saves(&user)
            .into_iter()
            .map(|p| p.to_string_lossy().replace('/', "\\"))
            .collect();
        assert_eq!(got, [r"Wii\title\00010000\524d4745\data\ok.bin"]);
        if linked {
            let _ = std::fs::remove_dir(&junc);
        }
    }
}
