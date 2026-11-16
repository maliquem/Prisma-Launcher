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

/// Ausente: não mexe. `null`: volta ao original. Valor: grava.
fn double<'de, D, T>(d: D) -> Result<Option<Option<T>>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::<T>::deserialize(d).map(Some)
}

/// O que a tela manda ao Salvar: só os campos mudados. Listas vêm inteiras.
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GameEditPatch {
    #[serde(default, deserialize_with = "double")]
    pub name: Option<Option<String>>,
    #[serde(default, deserialize_with = "double")]
    pub sort_name: Option<Option<String>>,
    #[serde(default, deserialize_with = "double")]
    pub release_date: Option<Option<String>>,
    #[serde(default, deserialize_with = "double")]
    pub description: Option<Option<String>>,
    #[serde(default, deserialize_with = "double")]
    pub version: Option<Option<String>>,
    #[serde(default, deserialize_with = "double")]
    pub notes: Option<Option<String>>,
    #[serde(default, deserialize_with = "double")]
    pub manual: Option<Option<String>>,
    #[serde(default, deserialize_with = "double")]
    pub user_score: Option<Option<i64>>,
    #[serde(default, deserialize_with = "double")]
    pub critic_score: Option<Option<i64>>,
    #[serde(default, deserialize_with = "double")]
    pub community_score: Option<Option<i64>>,
    /// Por campo: `null` volta à fonte; lista (mesmo vazia) é a edição.
    #[serde(default)]
    pub terms: Option<HashMap<TermField, Option<Vec<String>>>>,
    #[serde(default)]
    pub tags: Option<Vec<String>>,
    #[serde(default)]
    pub collections: Option<Vec<i64>>,
    #[serde(default)]
    pub hidden: Option<bool>,
    #[serde(default)]
    pub favorite: Option<bool>,
    #[serde(default)]
    pub hdr: Option<bool>,
    #[serde(default, deserialize_with = "double")]
    pub playtime_secs: Option<Option<i64>>,
    #[serde(default, deserialize_with = "double")]
    pub session_count: Option<Option<i64>>,
    #[serde(default, deserialize_with = "double")]
    pub last_played: Option<Option<i64>>,
    #[serde(default, deserialize_with = "double")]
    pub added_at: Option<Option<i64>>,
    #[serde(default, deserialize_with = "double")]
    pub install_dir: Option<Option<String>>,
    /// `Some(None)` desmarca "Substituir estado de instalação".
    #[serde(default, deserialize_with = "double")]
    pub installed: Option<Option<bool>>,
    #[serde(default, deserialize_with = "double")]
    pub install_size: Option<Option<u64>>,
    #[serde(default, deserialize_with = "double")]
    pub launch: Option<Option<LaunchSpec>>,
    #[serde(default, deserialize_with = "double")]
    pub pref_text: Option<Option<String>>,
    #[serde(default, deserialize_with = "double")]
    pub pref_art: Option<Option<String>>,
    #[serde(default)]
    pub include_integration: Option<bool>,
    #[serde(default)]
    pub links: Option<Vec<Link>>,
    #[serde(default)]
    pub actions: Option<Vec<Action>>,
    #[serde(default)]
    pub companions: Option<Vec<Companion>>,
    #[serde(default)]
    pub scripts: Option<HashMap<crate::library::Stage, Script>>,
}

/// Erro de validação de um campo da tela; `field` é o nome em camelCase do patch.
pub fn invalid(field: &str, message: impl Into<String>) -> crate::CoreError {
    crate::CoreError::Invalid { field: field.to_string(), message: message.into() }
}

fn is_http(url: &str) -> bool {
    let url = url.trim();
    (url.starts_with("http://") || url.starts_with("https://")) && url.len() > "https://".len()
}

impl GameEditPatch {
    /// Confere o que não depende do banco: URLs, caminhos, datas e notas.
    pub fn validate(&self) -> Result<(), crate::CoreError> {
        for (field, v) in [
            ("userScore", self.user_score),
            ("criticScore", self.critic_score),
            ("communityScore", self.community_score),
        ] {
            if let Some(Some(n)) = v
                && !(0..=100).contains(&n)
            {
                return Err(invalid(field, "0..=100"));
            }
        }
        if let Some(Some(d)) = &self.release_date
            && parse_iso_date(d).is_none()
        {
            return Err(invalid("releaseDate", "AAAA-MM-DD"));
        }
        for (field, v) in [("playtimeSecs", self.playtime_secs), ("sessionCount", self.session_count)] {
            if let Some(Some(n)) = v
                && n < 0
            {
                return Err(invalid(field, ">= 0"));
            }
        }
        if let Some(Some(n)) = &self.name
            && n.trim().is_empty()
        {
            return Err(invalid("name", "empty"));
        }
        for l in self.links.iter().flatten() {
            if !is_http(&l.url) || l.name.trim().is_empty() {
                return Err(invalid("links", format!("invalid link {}", l.url)));
            }
        }
        for a in self.actions.iter().flatten() {
            let bad_url = a.kind == crate::library::ActionKind::Url && !a.path.contains("://");
            if a.path.trim().is_empty() || a.name.trim().is_empty() || bad_url {
                return Err(invalid("actions", "empty path or name"));
            }
        }
        if self.companions.iter().flatten().any(|c| c.path.trim().is_empty()) {
            return Err(invalid("companions", "empty path"));
        }
        for (f, names) in self.terms.iter().flatten() {
            if f.single() && names.as_ref().is_some_and(|n| n.len() > 1) {
                return Err(invalid("terms", format!("{} takes one value", f.as_str())));
            }
        }
        Ok(())
    }
}
