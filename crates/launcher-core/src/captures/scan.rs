//! Listagem das pastas de captura e ligação dos arquivos às sessões de jogo.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use crate::sys::registry::{Hive, RegistryReader};

/// Folga, em segundos, antes do início e depois do fim de uma sessão.
pub(crate) const SLACK_SECS: i64 = 60;
const IMAGE_EXTS: [&str; 5] = ["png", "jpg", "jpeg", "jxr", "webp"];
pub(crate) const VIDEO_EXT: &str = "mp4";

/// Um arquivo de captura do jogador: só o caminho e os metadados, nunca o conteúdo.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FileEntry {
    pub path: PathBuf,
    /// Data de modificação, em segundos desde 1970.
    pub modified: i64,
    pub size: u64,
}

/// A extensão é de vídeo?
pub(crate) fn is_video(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case(VIDEO_EXT))
}

/// A extensão é de captura (imagem ou vídeo aceitos)?
pub(crate) fn is_accepted(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    is_video(path) || IMAGE_EXTS.iter().any(|e| ext.eq_ignore_ascii_case(e))
}

/// Arquivos com extensão aceita, sem subpastas; pasta ausente = vazio.
/// Só lê os metadados do diretório, sem abrir os arquivos.
pub fn list_dir(dir: &Path) -> Vec<FileEntry> {
    let Ok(rd) = fs::read_dir(dir) else {
        return Vec::new();
    };
    rd.filter_map(Result::ok)
        .filter_map(|e| {
            let path = e.path();
            if !is_accepted(&path) {
                return None;
            }
            let meta = e.metadata().ok()?;
            if !meta.is_file() {
                return None;
            }
            let modified = match meta.modified().ok()?.duration_since(UNIX_EPOCH) {
                Ok(d) => d.as_secs() as i64,
                Err(e) => -(e.duration().as_secs() as i64),
            };
            Some(FileEntry {
                path,
                modified,
                size: meta.len(),
            })
        })
        .collect()
}

/// `{steam_root}\userdata\{account}\760\remote\{appid}\screenshots`
pub fn steam_dir(root: &Path, account: u32, appid: &str) -> PathBuf {
    root.join("userdata")
        .join(account.to_string())
        .join("760")
        .join("remote")
        .join(appid)
        .join("screenshots")
}

/// Pasta de capturas do Xbox Game Bar.
///
/// Pesquisa feita nesta máquina (Windows 11): a chave
/// `HKCU\Software\Microsoft\Windows\CurrentVersion\GameDVR` existe, mas NÃO tem o valor
/// `AppCaptureFolder`; ele só aparece quando o jogador troca a pasta padrão, então é a primeira
/// fonte (se existir e não estiver vazio). Sem ele, o Game Bar grava em `Captures` dentro da
/// pasta Vídeos do usuário (aqui `C:\Users\<usuário>\Videos\Captures`, que existe). A pasta Vídeos
/// vem de fora (`videos`). Atenção: valores REG_EXPAND_SZ (como `My Video` em `User Shell
/// Folders`, `%USERPROFILE%\Videos`) saem de `RegistryReader::string` SEM expandir; por isso o
/// valor lido aqui passa por `expand_vars` antes de virar caminho.
pub fn game_bar_dir(reg: &dyn RegistryReader, videos: Option<&Path>) -> Option<PathBuf> {
    const KEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\GameDVR";
    if let Some(v) = reg.string(Hive::CurrentUser, KEY, "AppCaptureFolder") {
        let v = v.trim();
        if !v.is_empty() {
            return Some(PathBuf::from(expand_vars(v, &|n| std::env::var(n).ok())));
        }
    }
    videos.map(|v| v.join("Captures"))
}

/// Expande `%NOME%` com `lookup`; nomes desconhecidos e `%` soltos ficam como estão.
pub(crate) fn expand_vars(s: &str, lookup: &dyn Fn(&str) -> Option<String>) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(i) = rest.find('%') {
        out.push_str(&rest[..i]);
        let after = &rest[i + 1..];
        match after
            .find('%')
            .and_then(|j| Some((j, lookup(&after[..j])?)))
        {
            Some((j, v)) => {
                out.push_str(&v);
                rest = &after[j + 1..];
            }
            None => {
                out.push('%');
                rest = after;
            }
        }
    }
    out.push_str(rest);
    out
}

/// Entradas dentro de [start-60, end+60] de alguma janela.
pub fn within_sessions(files: Vec<FileEntry>, windows: &[(i64, i64)]) -> Vec<FileEntry> {
    files
        .into_iter()
        .filter(|f| {
            windows
                .iter()
                .any(|&(s, e)| f.modified >= s - SLACK_SECS && f.modified <= e + SLACK_SECS)
        })
        .collect()
}
