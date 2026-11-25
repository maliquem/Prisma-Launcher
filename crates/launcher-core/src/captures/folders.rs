//! Pasta por jogo das capturas: `{pasta}/{jogo}/Fotos|Screenshots` e `…/Vídeos|Videos`.

use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::sync::LazyLock;

use super::scan::{self, FileEntry};

/// `[fotos, vídeos]` em pt-BR e em inglês, tirados dos arquivos de idioma da interface.
static NAMES: LazyLock<[[String; 2]; 2]> = LazyLock::new(|| {
    [
        include_str!("../../../../src/data/i18n/pt-BR.json"),
        include_str!("../../../../src/data/i18n/en.json"),
    ]
    .map(|json| {
        // Arquivo embutido na compilação; o teste `subfolder_names_per_language` o confere.
        let mut dict: HashMap<String, String> = serde_json::from_str(json).expect("i18n json");
        ["captures.folderPhotos", "captures.folderVideos"]
            .map(|key| dict.remove(key).expect("capture folder name"))
    })
});

/// Nomes das subpastas `[fotos, vídeos]` no idioma do launcher.
pub fn subfolders(portuguese: bool) -> &'static [String; 2] {
    &NAMES[usize::from(!portuguese)]
}

/// O nome do jogo como nome de pasta válido no Windows.
pub fn safe_name(name: &str) -> String {
    let cleaned: String = name
        .replace(':', " -")
        .chars()
        .map(|c| if c.is_control() || "<>\"/\\|?*".contains(c) { ' ' } else { c })
        .collect();
    let joined = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    // 100 letras deixam folga para a pasta escolhida, a subpasta e o arquivo (limite de caminho).
    let short: String = joined.chars().take(100).collect();
    let short = short.trim_end_matches(['.', ' ']);
    if short.is_empty() {
        return "_".into();
    }
    // `CON`, `NUL.txt`, `COM1`… são dispositivos do Windows, com ou sem extensão.
    let stem = short.split('.').next().unwrap_or_default().trim_end().to_uppercase();
    let port = stem
        .strip_prefix("COM")
        .or_else(|| stem.strip_prefix("LPT"))
        .is_some_and(|n| n.chars().count() == 1 && "0123456789¹²³".contains(n));
    if port || ["CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$"].contains(&stem.as_str()) {
        format!("_{short}")
    } else {
        short.to_string()
    }
}

/// Capturas soltas em `dir` e as das pastas por jogo, com os nomes de todos os idiomas.
pub fn list(dir: &Path) -> Vec<FileEntry> {
    let mut out = scan::list_dir(dir);
    let Ok(entries) = fs::read_dir(dir) else {
        return out;
    };
    for entry in entries.filter_map(Result::ok) {
        // `is_symlink` cobre a pasta de um jogo levada para outro disco por junção.
        if entry.file_type().is_ok_and(|t| t.is_dir() || t.is_symlink()) {
            let game = entry.path();
            for sub in NAMES.iter().flatten() {
                out.extend(scan::list_dir(&game.join(sub)));
            }
        }
    }
    out
}

/// Move uma captura que o Prisma gravou (`Prisma_….ext`) para a pasta do jogo, dentro da pasta
/// onde ela está. Outros arquivos ficam onde estão e nada é sobrescrito. `true` se moveu.
pub fn file_away(file: &Path, game_folder: &str, portuguese: bool) -> bool {
    let (Some(dir), Some(name)) = (file.parent(), file.file_name()) else {
        return false;
    };
    if !name.to_string_lossy().starts_with("Prisma_") || !scan::is_accepted(file) {
        return false;
    }
    let [photos, videos] = subfolders(portuguese);
    let sub = if scan::is_video(file) { videos } else { photos };
    let target_dir = dir.join(game_folder).join(sub);
    let target = target_dir.join(name);
    // `rename` do Windows substitui o destino: conferir antes.
    if target.exists() {
        return false;
    }
    match fs::create_dir_all(&target_dir).and_then(|()| fs::rename(file, &target)) {
        Ok(()) => true,
        Err(e) => {
            tracing::warn!(file = %file.display(), error = %e, "captura não foi para a pasta do jogo");
            false
        }
    }
}
