//! Jogos adicionados à mão: criação da entrada, varredura de pasta e reconciliação.

use std::fs;
use std::path::{Path, PathBuf};

use super::{ImportedGame, LaunchSpec, Source, SourceError, SourceId};
use crate::library::Game;

const MAX_DEPTH: usize = 3;
const IGNORED_PREFIXES: [&str; 5] = [
    "unins",
    "vc_redist",
    "dxsetup",
    "unitycrashhandler",
    "crashreport",
];

/// Entrada para um exe escolhido pelo usuário. Não verifica se o arquivo existe.
pub fn manual_entry(exe: &Path, name: Option<String>) -> ImportedGame {
    let hash = blake3::hash(exe.to_string_lossy().to_lowercase().as_bytes()).to_hex();
    let dir = exe.parent().map(Path::to_path_buf).unwrap_or_default();
    let name = name.unwrap_or_else(|| {
        exe.file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default()
    });
    ImportedGame {
        source: SourceId::Manual,
        source_id: hash[..16].to_string(),
        name,
        install_dir: dir.clone(),
        launch: LaunchSpec::Exe {
            path: exe.to_path_buf(),
            args: vec![],
            workdir: Some(dir),
        },
    }
}

/// Instalador ou utilitário que roda junto do jogo (`UnityCrashHandler64.exe`, `unins000.exe`), não o jogo.
pub(crate) fn is_ignored(file_name: &str) -> bool {
    let n = file_name.to_lowercase();
    n.contains("setup") || IGNORED_PREFIXES.iter().any(|p| n.starts_with(p))
}

/// `.exe` até a profundidade 3 (a raiz é a 1), sem instaladores e utilitários. Ordenado.
pub fn scan_folder(root: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    walk(root, 1, &mut out);
    out.sort();
    out
}

fn walk(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if kind.is_dir() {
            if depth < MAX_DEPTH {
                walk(&path, depth + 1, out);
            }
        } else if kind.is_file() {
            let is_exe = path
                .extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("exe"));
            let ignored = path
                .file_name()
                .is_some_and(|n| is_ignored(&n.to_string_lossy()));
            if is_exe && !ignored {
                out.push(path);
            }
        }
    }
}

/// Reemite os jogos manuais já conhecidos cujo exe ainda existe.
pub struct ManualSource {
    existing: Vec<Game>,
}

impl ManualSource {
    pub fn new(existing: Vec<Game>) -> Self {
        Self { existing }
    }
}

impl Source for ManualSource {
    fn id(&self) -> SourceId {
        SourceId::Manual
    }

    fn scan(&self) -> Result<Vec<ImportedGame>, SourceError> {
        Ok(self
            .existing
            .iter()
            .filter(|g| match &g.launch {
                LaunchSpec::Exe { path, .. } => path.is_file(),
                _ => true,
            })
            .map(|g| ImportedGame {
                source: g.source,
                source_id: g.source_id.clone(),
                name: g.name.clone(),
                install_dir: g.install_dir.clone(),
                launch: g.launch.clone(),
            })
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::library::{Game, MetadataState};
    use std::fs;

    fn touch(p: &std::path::Path) {
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, b"").unwrap();
    }

    fn game(g: ImportedGame) -> Game {
        Game {
            id: 1,
            source: g.source,
            source_id: g.source_id,
            sort_name: g.name.clone(),
            name: g.name,
            install_dir: g.install_dir,
            launch: g.launch,
            installed: true,
            hidden: false,
            favorite: false,
            added_at: 0,
            last_played: None,
            metadata_state: MetadataState::Pending,
            playtime_secs: 0,
            tags: vec![],
            collections: vec![],
            group_id: None,
            store_off: false,
            store_default: None,
            stores: vec![],
        }
    }

    #[test]
    fn manual_entry_is_stable() {
        let a = manual_entry(Path::new(r"C:\Games\Hades\Hades.exe"), None);
        let b = manual_entry(Path::new(r"c:\games\HADES\hades.EXE"), None);
        assert_eq!(a.source_id, b.source_id);
        assert_eq!(a.source_id.len(), 16);
        assert_eq!(a.name, "Hades");
        assert_eq!(a.source, SourceId::Manual);
        let c = manual_entry(Path::new(r"C:\Games\Hades\Hades.exe"), Some("Meu".into()));
        assert_eq!(c.name, "Meu");
    }

    #[test]
    fn scan_folder_filters_installers() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        for f in [
            "game.exe",
            "bin/game2.exe",
            "unins000.exe",
            "Setup.exe",
            "a/b/c/d/deep.exe",
            "a/b/c/x.exe",
            "a/b/ok.exe",
            "notes.txt",
        ] {
            touch(&r.join(f));
        }
        let got = scan_folder(r);
        assert_eq!(
            got,
            vec![
                r.join("a/b/ok.exe"),
                r.join("bin/game2.exe"),
                r.join("game.exe")
            ]
        );
    }

    #[test]
    fn manual_source_drops_missing_exe() {
        let d = tempfile::tempdir().unwrap();
        let ok = d.path().join("ok.exe");
        touch(&ok);
        let gone = d.path().join("gone.exe");
        let uri = ImportedGame {
            source: SourceId::Manual,
            source_id: "u".into(),
            name: "U".into(),
            install_dir: d.path().into(),
            launch: LaunchSpec::Uri {
                uri: "x://y".into(),
            },
        };
        let games = vec![
            game(manual_entry(&ok, None)),
            game(manual_entry(&gone, None)),
            game(uri.clone()),
        ];
        let src = ManualSource::new(games);
        assert_eq!(src.id(), SourceId::Manual);
        let out = src.scan().unwrap();
        assert_eq!(out, vec![manual_entry(&ok, None), uri]);
    }
}
