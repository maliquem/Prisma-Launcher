//! Tela "Editar jogo" (Plano 7): o que ela lê e o que ela grava.

use serde::{Deserialize, Serialize};

/// Tempo editado: `secs` mais as sessões que começaram depois de `since`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct EditedPlaytime {
    pub secs: i64,
    pub since: i64,
}

/// Partidas editadas: `count` mais as sessões que começaram depois de `since`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct EditedSessions {
    pub count: i64,
    pub since: i64,
}

/// Última partida editada: vale `at` até haver sessão começada depois de `since`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct EditedLastPlayed {
    pub at: i64,
    pub since: i64,
}

/// `AAAA-MM-DD` com mês e dia possíveis.
pub fn parse_iso_date(s: &str) -> Option<(i32, u32, u32)> {
    let b = s.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return None;
    }
    let y: i32 = s[..4].parse().ok()?;
    let m: u32 = s[5..7].parse().ok()?;
    let d: u32 = s[8..].parse().ok()?;
    let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    let max = match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return None,
    };
    (1..=max).contains(&d).then_some((y, m, d))
}

use std::collections::HashMap;

use crate::library::{Action, Companion, Link, Script, TermField};
use crate::metadata::ArtKind;
use crate::sources::{LaunchSpec, SourceId};
use crate::ArtFile;

/// Um campo da tela: o valor da fonte e, se houver, o editado (que vence).
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FieldValue<T> {
    pub source: Option<T>,
    pub edited: Option<T>,
}

impl<T> FieldValue<T> {
    pub fn new(source: Option<T>, edited: Option<T>) -> FieldValue<T> {
        FieldValue { source, edited }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameEdit {
    pub general: General,
    pub advanced: Advanced,
    pub media: Media,
    pub links: Vec<Link>,
    pub install: Install,
    pub actions: Actions,
    pub scripts: Scripts,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct General {
    pub name: FieldValue<String>,
    pub sort_name: FieldValue<String>,
    pub release_date: FieldValue<String>,
    pub description: FieldValue<String>,
    pub terms: HashMap<TermField, FieldValue<Vec<String>>>,
    pub user_score: FieldValue<i64>,
    pub critic_score: FieldValue<i64>,
    /// `metacritic` ou `igdb`.
    pub critic_source: Option<String>,
    pub community_score: FieldValue<i64>,
    pub tags: Vec<String>,
    pub collections: Vec<i64>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Advanced {
    pub last_played: FieldValue<i64>,
    pub playtime_secs: FieldValue<i64>,
    pub session_count: FieldValue<i64>,
    pub version: FieldValue<String>,
    pub manual: FieldValue<String>,
    pub notes: FieldValue<String>,
    pub added_at: FieldValue<i64>,
    pub modified_at: Option<i64>,
    pub hidden: bool,
    pub favorite: bool,
    pub hdr: bool,
    pub id: i64,
    pub source: SourceId,
    pub source_id: String,
    pub pref_text: Option<String>,
    pub pref_art: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Media {
    pub art: HashMap<ArtKind, ArtFile>,
    /// Tipos com arte do usuário (provedor `user`).
    pub user: Vec<ArtKind>,
    /// Tipos com a arte da loja escondida (`art.hidden.<tipo>`).
    pub hidden: Vec<ArtKind>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Install {
    pub install_dir: FieldValue<String>,
    pub installed: FieldValue<bool>,
    pub install_size: Option<u64>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Actions {
    pub include_integration: bool,
    /// A ação da loja: o lançamento importado e o editado (override `launch`).
    pub integration: FieldValue<LaunchSpec>,
    pub list: Vec<Action>,
    pub companions: Vec<Companion>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Scripts {
    pub pre: Script,
    pub post_start: Script,
    pub post_exit: Script,
}
