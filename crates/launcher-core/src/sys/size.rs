//! Tamanho de uma pasta de instalação ("Calcular" na aba Instalação).

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

/// Soma os arquivos de `dir` e das subpastas, sem seguir atalhos. `None` se `cancel` virar
/// verdadeiro no meio ou a pasta não puder ser lida.
pub fn dir_size(dir: &Path, cancel: &AtomicBool) -> Option<u64> {
    let mut total = 0u64;
    let mut stack = vec![dir.to_path_buf()];
    std::fs::read_dir(dir).ok()?;
    while let Some(d) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&d) else { continue };
        for e in entries.flatten() {
            if cancel.load(Ordering::Relaxed) {
                return None;
            }
            let Ok(ft) = e.file_type() else { continue };
            if ft.is_dir() {
                stack.push(e.path());
            } else if ft.is_file() {
                total += e.metadata().map(|m| m.len()).unwrap_or(0);
            }
        }
    }
    Some(total)
}

/// Espaço livre no disco de `path` (ou da primeira pasta acima dele que já existe).
#[cfg(windows)]
pub fn free_space(path: &Path) -> Option<u64> {
    use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    use windows::core::HSTRING;
    let dir = path.ancestors().find(|p| p.is_dir())?;
    let mut free = 0u64;
    // SAFETY: o ponteiro aponta para uma variável viva durante a chamada.
    unsafe { GetDiskFreeSpaceExW(&HSTRING::from(dir.as_os_str()), Some(&mut free), None, None) }.ok()?;
    Some(free)
}

#[cfg(not(windows))]
pub fn free_space(_path: &Path) -> Option<u64> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    fn free_space_of_a_missing_folder_uses_its_disk() {
        let dir = tempfile::tempdir().unwrap();
        assert!(free_space(&dir.path().join("ainda").join("não")).is_some_and(|n| n > 0));
    }

    #[test]
    fn sums_files_in_subfolders() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("a.bin"), [0u8; 10]).unwrap();
        std::fs::create_dir_all(dir.path().join("sub/deep")).unwrap();
        std::fs::write(dir.path().join("sub/b.bin"), [0u8; 20]).unwrap();
        std::fs::write(dir.path().join("sub/deep/c.bin"), [0u8; 5]).unwrap();
        assert_eq!(dir_size(dir.path(), &AtomicBool::new(false)), Some(35));
    }

    #[test]
    fn cancel_stops_and_missing_folder_is_none() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("a.bin"), [0u8; 10]).unwrap();
        assert_eq!(dir_size(dir.path(), &AtomicBool::new(true)), None);
        assert_eq!(dir_size(&dir.path().join("nada"), &AtomicBool::new(false)), None);
    }
}
