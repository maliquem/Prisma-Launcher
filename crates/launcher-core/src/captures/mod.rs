//! Capturas do jogador (Steam, Xbox Game Bar, Prisma) e capturas oficiais, juntas numa lista só.
//! O launcher guarda só o caminho dos arquivos do jogador; nada é copiado.

pub mod mp4;
pub mod scan;

use std::path::PathBuf;

use serde::Serialize;

use crate::media::OfficialShot;
use scan::FileEntry;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CaptureOrigin {
    Official,
    Steam,
    GameBar,
    Prisma,
    /// Pasta que a pessoa escolheu (`captures.extra_dir`).
    Folder,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CaptureKind {
    Image,
    Video,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Capture {
    pub origin: CaptureOrigin,
    pub kind: CaptureKind,
    pub path: Option<PathBuf>,
    pub url: Option<String>,
    pub thumb_path: Option<PathBuf>,
    /// Data de modificação do arquivo do jogador; `None` nas oficiais.
    pub taken_at: Option<i64>,
    /// Preenchida depois pela fachada (`mp4::duration_secs`); `merge` a deixa vazia.
    pub duration_secs: Option<u32>,
}

/// Junta as origens: do jogador primeiro (mais recente → mais antiga), depois oficiais por
/// (provider, ord).
pub fn merge(
    mut player: Vec<(CaptureOrigin, FileEntry)>,
    mut official: Vec<OfficialShot>,
) -> Vec<Capture> {
    player.sort_by(|a, b| {
        b.1.modified
            .cmp(&a.1.modified)
            .then_with(|| a.1.path.cmp(&b.1.path))
    });
    official.sort_by(|a, b| (&a.provider, a.ord).cmp(&(&b.provider, b.ord)));
    let mine = player.into_iter().map(|(origin, f)| {
        let is_video = f
            .path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case(scan::VIDEO_EXT));
        Capture {
            origin,
            kind: if is_video {
                CaptureKind::Video
            } else {
                CaptureKind::Image
            },
            path: Some(f.path),
            url: None,
            thumb_path: None,
            taken_at: Some(f.modified),
            duration_secs: None,
        }
    });
    let theirs = official.into_iter().map(|s| Capture {
        origin: CaptureOrigin::Official,
        kind: CaptureKind::Image,
        path: s.path,
        url: Some(s.url),
        thumb_path: s.thumb_path,
        taken_at: None,
        duration_secs: None,
    });
    mine.chain(theirs).collect()
}

#[cfg(test)]
mod tests;
