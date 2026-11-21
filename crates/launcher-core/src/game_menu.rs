//! O que o menu de botão direito do jogo faz além do que já existia: pastas, atalho na área de trabalho e
//! desinstalar pela loja.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::library::Game;
use crate::sources::{LaunchSpec, SourceId};

/// Pasta que o menu abre. O caminho nunca vem da interface: o núcleo o acha pelo jogo.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GameFolder {
    Install,
    Captures,
    Saves,
}

/// O que o menu pergunta ao abrir: as pastas que existem e as lojas (linhas da entrada) que desinstalam.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameMenuInfo {
    pub folders: Vec<GameFolder>,
    pub uninstall: Vec<i64>,
}

/// Como desinstalar a linha: a página da loja ou o desinstalador do recomp da autora. `None` quando a loja
/// não tem como (Epic, Xbox, ROM, manual, RecompLauncher, Quiver) ou o jogo não está instalado.
pub(crate) enum Uninstall {
    Uri(String),
    Spawn(PathBuf),
}

pub(crate) fn uninstall_of(game: &Game) -> Option<Uninstall> {
    if !game.installed {
        return None;
    }
    match game.source {
        SourceId::Steam => Some(Uninstall::Uri(format!("steam://uninstall/{}", game.source_id))),
        SourceId::Gog => Some(Uninstall::Uri(format!("goggalaxy://openGameView/{}", game.source_id))),
        // `<pasta>\Jogo_Launcher.exe --uninstall`, o mesmo que o Windows chama.
        SourceId::Recomp if game.source_id.starts_with("own:") => match &game.launch {
            LaunchSpec::Exe { path, .. } => Some(Uninstall::Spawn(path.clone())),
            _ => None,
        },
        _ => None,
    }
}

/// `prisma-launcher://play/<id>`: o link que o atalho da área de trabalho abre.
pub fn play_link(id: i64) -> String {
    format!("prisma-launcher://play/{id}")
}

/// O id de um link de jogar; qualquer outro link é `None`.
pub fn parse_play_link(url: &str) -> Option<i64> {
    let rest = url.strip_prefix("prisma-launcher://play/")?;
    rest.trim_end_matches('/').parse().ok().filter(|id| *id > 0)
}

/// Nome de arquivo válido no Windows a partir do nome do jogo.
pub(crate) fn file_name(name: &str) -> String {
    let clean: String = name
        .chars()
        .map(|c| if c.is_control() || r#"<>:"/\|?*"#.contains(c) { ' ' } else { c })
        .collect();
    let clean = clean.split_whitespace().collect::<Vec<_>>().join(" ");
    let clean = clean.trim_end_matches(['.', ' ']);
    if clean.is_empty() { "Jogo".into() } else { clean.into() }
}

/// O conteúdo do `.url`: abre o link de jogar com o ícone do executável `icon`.
pub(crate) fn shortcut_text(id: i64, icon: &Path) -> String {
    format!(
        "[InternetShortcut]\r\nURL={}\r\nIconFile={}\r\nIconIndex=0\r\n",
        play_link(id),
        icon.display()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn play_link_round_trips_and_rejects_others() {
        assert_eq!(parse_play_link(&play_link(42)), Some(42));
        assert_eq!(parse_play_link("prisma-launcher://play/7/"), Some(7));
        assert_eq!(parse_play_link("prisma-launcher://play/0"), None);
        assert_eq!(parse_play_link("prisma-launcher://play/x"), None);
        assert_eq!(parse_play_link("prisma-launcher://friend/abc"), None);
    }

    #[test]
    fn file_name_drops_what_windows_refuses() {
        assert_eq!(file_name("Half-Life 2: Episode One"), "Half-Life 2 Episode One");
        assert_eq!(file_name("What?/Why*  "), "What Why");
        assert_eq!(file_name("Dots..."), "Dots");
        assert_eq!(file_name(":::"), "Jogo");
    }

    #[test]
    fn shortcut_points_at_the_play_link() {
        let t = shortcut_text(5, Path::new("C:/P/Prisma Launcher.exe"));
        assert!(t.contains("URL=prisma-launcher://play/5\r\n"));
        assert!(t.contains("IconFile=C:/P/Prisma Launcher.exe\r\n"));
    }
}
