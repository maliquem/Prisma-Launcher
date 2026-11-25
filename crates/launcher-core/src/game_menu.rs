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

/// Qual lista de caminhos do PCGamingWiki: `Config` ou `Saves` (o índice vem da lista guardada).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PcgwPathKind {
    Config,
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

/// De onde vêm as variáveis dos caminhos do PCGamingWiki (`<path-to-game>`, `<Steam-folder>`, `<user-id>`, `%APPDATA%`).
pub(crate) struct PathVars<'a> {
    pub env: &'a dyn Fn(&str) -> Option<String>,
    pub game: Option<&'a Path>,
    pub steam: Option<&'a Path>,
    /// Contas da Steam (32 bits): o wiki chama de `<user-id>` ora o id de 32 bits, ora o SteamID64.
    pub accounts: &'a [u32],
}

fn expand_env(s: &str, env: &dyn Fn(&str) -> Option<String>) -> Option<String> {
    let mut out = String::new();
    let mut rest = s;
    while let Some(i) = rest.find('%') {
        let (head, tail) = rest.split_at(i);
        let (name, after) = tail[1..].split_once('%')?;
        out.push_str(head);
        out.push_str(env(name).filter(|v| !v.is_empty())?.as_str());
        rest = after;
    }
    out.push_str(rest);
    Some(out)
}

/// A pasta que o Explorer abre para o caminho `path` do wiki: a primeira candidata que existe (cada conta da
/// Steam gera duas, pelo id de 32 bits e pelo SteamID64). Arquivo vira a pasta dele; `*` corta o caminho ali.
/// Variável sem valor, chave do registro, caminho relativo, de rede ou com `..` não abrem nada.
pub(crate) fn pcgw_folder(path: &str, v: &PathVars) -> Option<PathBuf> {
    let ids: Vec<String> = if path.contains("<user-id>") {
        v.accounts
            .iter()
            .flat_map(|a| [a.to_string(), (crate::sources::steam::STEAMID64_BASE + u64::from(*a)).to_string()])
            .collect()
    } else {
        vec![String::new()]
    };
    ids.iter().find_map(|id| {
        let mut s = path.replace("<user-id>", id);
        if s.contains("<path-to-game>") {
            s = s.replace("<path-to-game>", &v.game?.to_string_lossy());
        }
        if s.contains("<Steam-folder>") {
            s = s.replace("<Steam-folder>", &v.steam?.to_string_lossy());
        }
        let s = expand_env(&s, v.env)?;
        if s.contains(['<', '>']) || s.starts_with("\\\\") || s.starts_with("HKEY") {
            return None;
        }
        let mut dir = PathBuf::new();
        for part in s.split(['\\', '/']).filter(|p| !p.is_empty()) {
            if part == ".." {
                return None;
            }
            if part.contains(['*', '?']) {
                break;
            }
            dir.push(if dir.as_os_str().is_empty() && part.ends_with(':') { format!("{part}\\") } else { part.to_string() });
        }
        if !dir.is_absolute() {
            return None;
        }
        if dir.is_file() {
            dir.pop();
        }
        dir.is_dir().then_some(dir)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pcgw_folder_resolves_variables_and_refuses_the_rest() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        let (appdata, game, steam) = (root.join("AppData"), root.join("Game"), root.join("Steam"));
        for d in [
            appdata.join("EldenRing").join("76561197960265729"),
            game.join("saves"),
            steam.join("userdata").join("7").join("remote"),
            appdata.join("Plain"),
        ] {
            std::fs::create_dir_all(d).unwrap();
        }
        std::fs::write(appdata.join("Plain").join("cfg.ini"), "").unwrap();
        let env = |n: &str| (n == "APPDATA").then(|| appdata.to_string_lossy().into_owned());
        let v = PathVars { env: &env, game: Some(&game), steam: Some(&steam), accounts: &[1, 7] };
        let f = |p: &str| pcgw_folder(p, &v);
        // `<user-id>` é o SteamID64 num jogo e o id de 32 bits no `userdata`: vale o que existe.
        assert_eq!(f(r"%APPDATA%\EldenRing\<user-id>"), Some(appdata.join("EldenRing").join("76561197960265729")));
        assert_eq!(f(r"<Steam-folder>\userdata\<user-id>\remote"), Some(steam.join("userdata").join("7").join("remote")));
        assert_eq!(f(r"<path-to-game>\saves"), Some(game.join("saves")));
        // Arquivo vira a pasta dele; `*` corta o caminho ali.
        assert_eq!(f(r"%APPDATA%\Plain\cfg.ini"), Some(appdata.join("Plain")));
        assert_eq!(f(r"%APPDATA%\Plain\*.sav"), Some(appdata.join("Plain")));
        // Não existe, variável sem valor, registro, rede, relativo e `..` não abrem nada.
        assert_eq!(f(r"%APPDATA%\Missing"), None);
        assert_eq!(f(r"%LOCALAPPDATA%\X"), None);
        assert_eq!(f(r"<username>\X"), None);
        assert_eq!(f(r"HKEY_CURRENT_USER\Software\X"), None);
        assert_eq!(f(r"\\server\share"), None);
        assert_eq!(f(r"Plain"), None);
        assert_eq!(f(r"%APPDATA%\Plain\..\.."), None);
        let none = PathVars { env: &env, game: None, steam: None, accounts: &[] };
        assert_eq!(pcgw_folder(r"<path-to-game>\saves", &none), None);
        assert_eq!(pcgw_folder(r"<Steam-folder>\userdata\<user-id>", &none), None);
    }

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
