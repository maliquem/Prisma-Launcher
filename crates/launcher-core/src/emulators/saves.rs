//! Pastas de save e de save state de cada emulador (o que o backup de saves manda ao Prisma como
//! `SaveEmulator`), a versão do exe e os arquivos que estão nelas. Só lê.

use std::path::{Path, PathBuf};

use serde::Serialize;

use super::cheevos::Dirs;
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

/// Onde cada emulador guarda saves e states: o modo portátil (marcador ao lado do exe) e a pasta padrão. Mesmas
/// fontes do `cheevos::ra_mode`, mais a doc do Dolphin (`portable.txt` → `User\`; senão `Documentos\Dolphin
/// Emulator`).
pub fn save_dirs(emu: &Emulator, dirs: &Dirs) -> (Option<PathBuf>, Option<PathBuf>) {
    let Some(exe_dir) = Path::new(emu.exe.trim()).parent() else { return (None, None) };
    let data = |marker: &str, sub: &str, default: &str| -> Option<PathBuf> {
        if exe_dir.join(marker).is_file() {
            Some(exe_dir.join(sub))
        } else {
            dirs.documents.as_ref().map(|d| d.join(default))
        }
    };
    let pair = |base: Option<PathBuf>, saves: &str, states: &str| match base {
        Some(b) => (Some(b.join(saves)), Some(b.join(states))),
        None => (None, None),
    };
    match emu.preset.as_deref() {
        // O padrão do RetroArch é `saves` e `states` ao lado do exe (`savefile_directory = ":\saves"`).
        Some(presets::RETROARCH) => pair(Some(exe_dir.to_path_buf()), "saves", "states"),
        Some("duckstation") => pair(data("portable.txt", "", "DuckStation"), "memcards", "savestates"),
        Some("pcsx2") => pair(data("portable.ini", "", "PCSX2"), "memcards", "sstates"),
        // shortcut: só os memory cards do GameCube (`GC`); os saves do Wii ficam em `Wii\title`, à mão por enquanto.
        Some("dolphin") => pair(data("portable.txt", "User", "Dolphin Emulator"), "GC", "StateSaves"),
        _ => (None, None),
    }
}

/// Os arquivos das duas pastas, os mais novos primeiro.
pub fn list_files(saves: Option<&Path>, states: Option<&Path>) -> Vec<EmuSaveFile> {
    let mut out = Vec::new();
    for (dir, kind) in [(saves, "save"), (states, "state")] {
        let Some(Ok(rd)) = dir.map(std::fs::read_dir) else { continue };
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
        out.extend(files);
    }
    out.sort_by(|a, b| b.changed_at.cmp(&a.changed_at));
    out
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
        let dirs = Dirs { documents: Some(docs.clone()), app_data: None };
        assert_eq!(
            save_dirs(&emu("duckstation", &exe), &dirs),
            (Some(docs.join(r"DuckStation\memcards")), Some(docs.join(r"DuckStation\savestates")))
        );
        std::fs::write(t.path().join("portable.txt"), "").unwrap();
        assert_eq!(save_dirs(&emu("duckstation", &exe), &dirs).0, Some(t.path().join("memcards")));
        assert_eq!(save_dirs(&emu("dolphin", &exe), &dirs).1, Some(t.path().join(r"User\StateSaves")));
        assert_eq!(save_dirs(&emu("retroarch", &exe), &dirs).1, Some(t.path().join("states")));
        assert_eq!(save_dirs(&emu("cemu", &exe), &dirs), (None, None));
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
}
