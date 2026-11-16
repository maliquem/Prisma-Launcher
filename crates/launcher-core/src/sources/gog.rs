//! Importação da GOG Galaxy: lê as subchaves de `SOFTWARE\GOG.com\Games` no registro.

use std::path::PathBuf;
use std::sync::Arc;

use super::{ImportedGame, LaunchSpec, Source, SourceError, SourceId};
use crate::sys::registry::{Hive, RegistryReader};

const GAMES_KEY: &str = "SOFTWARE\\GOG.com\\Games";

/// A GOG Galaxy está instalada: há jogos dela no registro ou a chave do cliente existe.
pub fn galaxy_installed(reg: &dyn RegistryReader) -> bool {
    !reg.subkeys(Hive::LocalMachine, GAMES_KEY).is_empty()
        || reg
            .string(Hive::LocalMachine, r"SOFTWARE\GOG.com\GalaxyClient\paths", "client")
            .is_some()
}

pub struct GogSource {
    registry: Arc<dyn RegistryReader>,
}

impl GogSource {
    pub fn new(registry: Arc<dyn RegistryReader>) -> Self {
        Self { registry }
    }

    fn read_game(&self, subkey: &str) -> Option<ImportedGame> {
        let key = format!("{GAMES_KEY}\\{subkey}");
        let get = |name: &str| {
            self.registry
                .string(Hive::LocalMachine, &key, name)
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        };
        let Some(exe) = get("exe") else {
            tracing::warn!(key = %key, "jogo da GOG sem exe ignorado");
            return None;
        };
        let source_id = get("gameID").unwrap_or_else(|| subkey.to_string());
        let name = get("gameName")?;
        let install_dir = PathBuf::from(get("path")?);
        let args = get("launchParam")
            .map(|p| split_args(&p))
            .unwrap_or_default();
        Some(ImportedGame {
            source: SourceId::Gog,
            source_id,
            name,
            install_dir,
            launch: LaunchSpec::Exe {
                path: PathBuf::from(exe),
                args,
                workdir: get("workingDir").map(PathBuf::from),
            },
        })
    }
}

/// Divide argumentos: espaços separam, aspas duplas agrupam e são removidas.
pub fn split_args(s: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    let mut has_token = false;
    for c in s.chars() {
        match c {
            '"' => {
                in_quotes = !in_quotes;
                has_token = true;
            }
            c if c.is_whitespace() && !in_quotes => {
                if has_token {
                    out.push(std::mem::take(&mut cur));
                    has_token = false;
                }
            }
            c => {
                cur.push(c);
                has_token = true;
            }
        }
    }
    if has_token {
        out.push(cur);
    }
    out
}

impl Source for GogSource {
    fn id(&self) -> SourceId {
        SourceId::Gog
    }

    fn scan(&self) -> Result<Vec<ImportedGame>, SourceError> {
        let subkeys = self.registry.subkeys(Hive::LocalMachine, GAMES_KEY);
        if subkeys.is_empty() {
            return Err(SourceError::NotInstalled);
        }
        let mut games: Vec<ImportedGame> = Vec::new();
        for sub in subkeys {
            if let Some(game) = self.read_game(&sub)
                && !games.iter().any(|g| g.source_id == game.source_id)
            {
                games.push(game);
            }
        }
        games.sort_by(|a, b| a.source_id.cmp(&b.source_id));
        Ok(games)
    }
}

#[cfg(test)]
mod tests {
    use super::split_args;

    #[test]
    fn splits_on_whitespace_and_groups_quotes() {
        assert_eq!(split_args(""), Vec::<String>::new());
        assert_eq!(split_args("   "), Vec::<String>::new());
        assert_eq!(split_args("-a  -b"), vec!["-a", "-b"]);
        assert_eq!(
            split_args("-skipintro \"C:\\x y\""),
            vec!["-skipintro", "C:\\x y"]
        );
        assert_eq!(split_args("\"\" x"), vec!["", "x"]);
        assert_eq!(split_args("a\"b c\"d"), vec!["ab cd"]);
        assert_eq!(split_args("\"aberta sem fim"), vec!["aberta sem fim"]);
    }
}
