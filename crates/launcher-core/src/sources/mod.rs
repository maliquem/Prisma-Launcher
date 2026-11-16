//! Fontes de jogos: tipos compartilhados da importação.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SourceId {
    Steam,
    Epic,
    Gog,
    Manual,
}

impl SourceId {
    /// Nome em minúsculas, igual ao do serde; é o valor gravado no banco.
    pub fn as_str(self) -> &'static str {
        match self {
            SourceId::Steam => "steam",
            SourceId::Epic => "epic",
            SourceId::Gog => "gog",
            SourceId::Manual => "manual",
        }
    }

    /// Nome da loja para mostrar ("Steam", "GOG").
    pub fn display_name(self) -> &'static str {
        match self {
            SourceId::Steam => "Steam",
            SourceId::Epic => "Epic",
            SourceId::Gog => "GOG",
            SourceId::Manual => "Manual",
        }
    }

    pub fn parse(s: &str) -> Option<SourceId> {
        match s {
            "steam" => Some(SourceId::Steam),
            "epic" => Some(SourceId::Epic),
            "gog" => Some(SourceId::Gog),
            "manual" => Some(SourceId::Manual),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum LaunchSpec {
    Uri {
        uri: String,
    },
    Exe {
        path: PathBuf,
        args: Vec<String>,
        workdir: Option<PathBuf>,
    },
}

#[derive(Clone, Debug, PartialEq)]
pub struct ImportedGame {
    pub source: SourceId,
    pub source_id: String,
    pub name: String,
    pub install_dir: PathBuf,
    pub launch: LaunchSpec,
}

pub trait Source: Send + Sync {
    fn id(&self) -> SourceId;
    fn scan(&self) -> Result<Vec<ImportedGame>, SourceError>;
}

#[derive(Debug, thiserror::Error)]
pub enum SourceError {
    #[error("not installed")]
    NotInstalled,
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
    #[error("parse {file}: {msg}")]
    Parse { file: PathBuf, msg: String },
}

pub mod epic;
pub mod gog;
pub mod import;
pub mod manual;
pub mod steam;
pub mod vdf;
