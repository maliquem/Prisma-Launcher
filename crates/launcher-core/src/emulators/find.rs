//! Emuladores já instalados: o primeiro nível das pastas comuns e das pastas de ROMs.

use std::path::{Path, PathBuf};

use super::{presets, Emulator};

/// As pastas onde os emuladores costumam ficar, mais as de ROMs (portáteis ao lado das ROMs).
pub fn common_roots(rom_folders: &[String]) -> Vec<PathBuf> {
    let env = |k: &str| std::env::var_os(k).map(PathBuf::from);
    let mut out = vec![PathBuf::from(r"C:\RetroArch-Win64"), PathBuf::from(r"C:\Emulators"), PathBuf::from(r"C:\Emuladores")];
    out.extend(env("ProgramFiles"));
    out.extend(env("LOCALAPPDATA").map(|p| p.join("Programs")));
    out.extend(env("APPDATA").map(|p| p.join("RetroArch")));
    out.extend(env("ProgramFiles(x86)").map(|p| p.join(r"Steam\steamapps\common\RetroArch")));
    out.extend(rom_folders.iter().map(PathBuf::from));
    out
}

fn exes(dir: &Path) -> impl Iterator<Item = PathBuf> {
    std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("exe")))
}

/// Emuladores com preset achados na raiz ou numa subpasta dela; pula exe já cadastrado.
pub fn installed(roots: &[PathBuf], known_exes: &[String]) -> Vec<Emulator> {
    let mut seen: Vec<String> = known_exes.iter().map(|e| e.to_lowercase()).collect();
    let mut out = Vec::new();
    for root in roots {
        let subdirs = std::fs::read_dir(root).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_dir());
        for dir in std::iter::once(root.clone()).chain(subdirs) {
            for exe in exes(&dir) {
                let key = exe.to_string_lossy().to_lowercase();
                let Some(preset) = exe.file_name().and_then(|f| presets::by_exe(&f.to_string_lossy())) else { continue };
                if seen.contains(&key) {
                    continue;
                }
                seen.push(key);
                out.extend(presets::build(preset, &exe));
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_presets_one_level_deep_once() {
        let tmp = tempfile::tempdir().unwrap();
        let ra = tmp.path().join("RetroArch-Win64");
        let deep = tmp.path().join("a").join("b");
        std::fs::create_dir_all(&ra).unwrap();
        std::fs::create_dir_all(&deep).unwrap();
        std::fs::write(ra.join("retroarch.exe"), b"").unwrap();
        std::fs::write(tmp.path().join("Dolphin.exe"), b"").unwrap();
        std::fs::write(tmp.path().join("notepad.exe"), b"").unwrap();
        std::fs::write(deep.join("mGBA.exe"), b"").unwrap();
        let roots = vec![tmp.path().to_path_buf(), tmp.path().to_path_buf()];
        let mut names: Vec<_> = installed(&roots, &[]).into_iter().map(|e| e.name).collect();
        names.sort();
        assert_eq!(names, ["Dolphin", "RetroArch"]);
        let known = [tmp.path().join("Dolphin.exe").to_string_lossy().to_uppercase()];
        let names: Vec<_> = installed(&roots, &known).into_iter().map(|e| e.name).collect();
        assert_eq!(names, ["RetroArch"]);
    }
}
