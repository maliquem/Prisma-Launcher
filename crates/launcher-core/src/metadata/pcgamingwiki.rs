//! PCGamingWiki (Plano 18): acha a página do jogo e lê os campos técnicos e a lista de seções (só títulos e
//! âncoras, nunca o texto). O wiki é um MediaWiki com tabelas Cargo.
//!
//! O site fica atrás de um desafio do Cloudflare. No app as consultas passam por [`PcgwFetch`], que o `src-tauri`
//! faz por dentro de uma janela WebView2 (o Cloudflare a trata como navegador); o 403/503 vira `Blocked` e a
//! verificação que precisa da pessoa vira `Verify`.
//! Os nomes dos campos Cargo vêm da documentação, não de uma resposta real; ficam todos em [`FIELDS`].

use std::sync::Arc;

use async_trait::async_trait;
use serde_json::Value;

use super::{Http, ProviderError, normalize};
use crate::library::{Game, Groups, Item, PcgwData, Tri};
use crate::sources::SourceId;

pub const DEFAULT_BASE_URL: &str = "https://www.pcgamingwiki.com";

/// Máximo de itens por grupo; o resto fica no link da página inteira.
pub const MAX_ITEMS: usize = 40;

/// Tabela Cargo e os campos lidos dela. O primeiro grupo é a API gráfica.
const FIELDS: &[(&str, &str)] = &[
    ("API", "Direct3D_versions,OpenGL_versions,Vulkan_versions"),
    ("Video", "Windowed,Borderless_fullscreen_windowed,Ultra_widescreen,HDR,High_frame_rate"),
    ("Input", "Controller_support,Full_controller_support"),
];

#[derive(Debug, thiserror::Error)]
pub enum PcgwError {
    /// Cloudflare (403/503): o site recusou o programa.
    #[error("blocked")]
    Blocked,
    /// O Cloudflare pediu a verificação, que só a pessoa faz.
    #[error("verify")]
    Verify,
    #[error("{0}")]
    Failed(String),
}

impl From<ProviderError> for PcgwError {
    fn from(e: ProviderError) -> PcgwError {
        match e {
            ProviderError::Http(403 | 503) => PcgwError::Blocked,
            e => PcgwError::Failed(e.to_string()),
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Found {
    pub page: String,
    pub data: PcgwData,
}

/// Quem faz o GET em `/w/api.php` e devolve o JSON.
#[async_trait]
pub trait PcgwFetch: Send + Sync {
    async fn get_json(&self, url: &str) -> Result<Value, PcgwError>;
}

#[async_trait]
impl PcgwFetch for Http {
    async fn get_json(&self, url: &str) -> Result<Value, PcgwError> {
        Ok(Http::get_json(self, url, &[]).await?)
    }
}

/// O que a página do wiki devolveu a um `fetch` (status e texto); `None` = o prazo estourou.
pub fn page_reply(reply: Option<(u16, &str)>) -> Result<Value, PcgwError> {
    match reply {
        None | Some((403 | 503, _)) => Err(PcgwError::Blocked),
        Some((0, error)) => Err(PcgwError::Failed(error.to_string())),
        Some((status, _)) if status >= 400 => Err(ProviderError::Http(status).into()),
        Some((_, body)) => serde_json::from_str(body).map_err(|e| PcgwError::Failed(format!("parse: {e}"))),
    }
}

pub struct PcgwClient {
    fetch: Arc<dyn PcgwFetch>,
    base_url: String,
}

/// Fontes que têm página no PCGamingWiki: jogos de PC. Emulador e recomp não.
pub fn eligible(game: &Game) -> bool {
    matches!(game.source, SourceId::Steam | SourceId::Gog | SourceId::Epic | SourceId::Xbox | SourceId::Manual)
        && !matches!(game.launch, crate::sources::LaunchSpec::Emulator { .. })
}

impl PcgwClient {
    pub fn new(fetch: Arc<dyn PcgwFetch>, base_url: impl Into<String>) -> PcgwClient {
        PcgwClient { fetch, base_url: base_url.into().trim_end_matches('/').to_string() }
    }

    /// Endereço da página do jogo (a seção é acrescentada pela interface).
    pub fn page_url(&self, page: &str) -> String {
        let mut url = reqwest::Url::parse(&format!("{}/wiki/", self.base_url)).expect("base fixa");
        if let Ok(mut seg) = url.path_segments_mut() {
            seg.pop_if_empty().push(&page.replace(' ', "_"));
        }
        url.into()
    }

    /// Busca no wiki pelo nome, para quando não há página.
    pub fn search_url(&self, name: &str) -> String {
        reqwest::Url::parse_with_params(&format!("{}/w/index.php", self.base_url), [("search", name)])
            .expect("base fixa")
            .into()
    }

    /// `Ok(None)`: o wiki não tem a página.
    pub async fn lookup(&self, game: &Game) -> Result<Option<Found>, PcgwError> {
        let Some(page) = self.find_page(game).await? else {
            return Ok(None);
        };
        let mut data = PcgwData::default();
        for (table, fields) in FIELDS {
            let row = self.cargo(table, fields, &format!("_pageName=\"{}\"", escape(&page))).await?;
            let get = |k: &str| row.as_ref().and_then(|r| r.get(k)).map(String::as_str).unwrap_or("");
            match *table {
                "API" => data.api = api_list(get("Direct3D_versions"), get("OpenGL_versions"), get("Vulkan_versions")),
                "Video" => {
                    data.windowed = Tri::parse(get("Windowed"));
                    data.borderless = Tri::parse(get("Borderless_fullscreen_windowed"));
                    data.ultrawide = Tri::parse(get("Ultra_widescreen"));
                    data.hdr = Tri::parse(get("HDR"));
                    data.fps = Tri::parse(get("High_frame_rate"));
                }
                _ => {
                    data.controller = match (Tri::parse(get("Full_controller_support")), Tri::parse(get("Controller_support"))) {
                        (Tri::True, _) => Tri::True,
                        (_, Tri::True) => Tri::Limited,
                        (_, other) => other,
                    };
                }
            }
        }
        data.groups = self.sections(&page).await?;
        Ok(Some(Found { page, data }))
    }

    /// Por ID (Steam, GOG) e, se não achar, pelo nome exato (sem palpite).
    async fn find_page(&self, game: &Game) -> Result<Option<String>, PcgwError> {
        let by_id = match game.source {
            SourceId::Steam => Some(("Steam_AppID", &game.source_id)),
            SourceId::Gog => Some(("GOGcom_ID", &game.source_id)),
            _ => None,
        };
        if let Some((field, id)) = by_id.filter(|(_, id)| !id.is_empty() && id.chars().all(|c| c.is_ascii_digit())) {
            let row = self.cargo("Infobox_game", "_pageName=Page", &format!("{field} HOLDS \"{id}\"")).await?;
            if let Some(page) = row.and_then(|mut r| r.remove("Page")).filter(|p| !p.is_empty()) {
                return Ok(Some(page));
            }
        }
        let url = reqwest::Url::parse_with_params(
            &format!("{}/w/api.php", self.base_url),
            [("action", "opensearch"), ("format", "json"), ("namespace", "0"), ("limit", "10"), ("search", &game.name)],
        )
        .expect("base fixa");
        let v = self.fetch.get_json(url.as_str()).await?;
        let want = normalize(&game.name);
        Ok(v.get(1)
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .find(|t| normalize(t) == want)
            .map(str::to_string))
    }

    /// A primeira linha do resultado, com os valores como texto.
    async fn cargo(
        &self,
        tables: &str,
        fields: &str,
        cond: &str,
    ) -> Result<Option<std::collections::HashMap<String, String>>, PcgwError> {
        let url = reqwest::Url::parse_with_params(
            &format!("{}/w/api.php", self.base_url),
            [
                ("action", "cargoquery"),
                ("format", "json"),
                ("limit", "1"),
                ("tables", tables),
                ("fields", fields),
                ("where", cond),
            ],
        )
        .expect("base fixa");
        let v = self.fetch.get_json(url.as_str()).await?;
        if let Some(e) = v.get("error") {
            return Err(PcgwError::Failed(e.to_string()));
        }
        Ok(v.get("cargoquery")
            .and_then(Value::as_array)
            .and_then(|rows| rows.first())
            .and_then(|r| r.get("title"))
            .and_then(Value::as_object)
            .map(|o| {
                o.iter()
                    .map(|(k, v)| (k.replace(' ', "_"), v.as_str().unwrap_or("").to_string()))
                    .collect()
            }))
    }

    async fn sections(&self, page: &str) -> Result<Groups, PcgwError> {
        let url = reqwest::Url::parse_with_params(
            &format!("{}/w/api.php", self.base_url),
            [("action", "parse"), ("format", "json"), ("prop", "sections"), ("page", page)],
        )
        .expect("base fixa");
        let v = self.fetch.get_json(url.as_str()).await?;
        let list = v.pointer("/parse/sections").and_then(Value::as_array).cloned().unwrap_or_default();
        Ok(groups_of(&list))
    }
}

fn escape(s: &str) -> String {
    s.replace('\\', "\\\\").replace('"', "\\\"")
}

/// `dx9`... da lista de versões ("9, 11"), `vulkan` e `opengl` quando o campo tem algo além de "false".
fn api_list(d3d: &str, opengl: &str, vulkan: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for n in d3d.split(|c: char| !c.is_ascii_digit() && c != '.').filter(|s| !s.is_empty()) {
        let major = n.split('.').next().unwrap_or("");
        if matches!(major, "7" | "8" | "9" | "10" | "11" | "12") && !out.contains(&format!("dx{major}")) {
            out.push(format!("dx{major}"));
        }
    }
    let present = |s: &str| !matches!(s.trim().to_ascii_lowercase().as_str(), "" | "false" | "unknown" | "n/a");
    if present(vulkan) {
        out.push("vulkan".into());
    }
    if present(opengl) {
        out.push("opengl".into());
    }
    out
}

/// `<i>` e outras marcas nos títulos das seções.
fn strip_tags(s: &str) -> String {
    let mut out = String::new();
    let mut in_tag = false;
    for c in s.chars() {
        match c {
            '<' => in_tag = true,
            '>' => in_tag = false,
            c if !in_tag => out.push(c),
            _ => {}
        }
    }
    out.trim().to_string()
}

/// Seções do `action=parse`: as de nível 1 definem o grupo; as de nível 2 que vêm depois são os itens.
/// Um grupo de melhorias, correções ou problemas sem filhas vira um item só (a própria seção).
fn groups_of(sections: &[Value]) -> Groups {
    #[derive(Clone, Copy, PartialEq)]
    enum G {
        Improvements,
        Fixed,
        Issues,
        Tweaks,
    }
    let mut g = Groups::default();
    let mut current: Option<G> = None;
    let mut had_child = false;
    let mut top: Option<Item> = None;

    // Fecha a seção de cima: sem filhas, ela mesma vira o item.
    let close = |g: &mut Groups, cur: Option<G>, had: bool, top: &mut Option<Item>| {
        if let (Some(cur), false, Some(item)) = (cur, had, top.take()) {
            match cur {
                G::Improvements => g.improvements.push(item),
                G::Fixed => g.fixed.push(item),
                G::Issues => g.issues.push(item),
                G::Tweaks => {}
            }
        }
    };

    for s in sections {
        let line: String = strip_tags(s.get("line").and_then(Value::as_str).unwrap_or("")).chars().take(200).collect();
        let anchor = s.get("anchor").and_then(Value::as_str).unwrap_or("").to_string();
        let level = s.get("toclevel").and_then(Value::as_i64).unwrap_or(1);
        if line.is_empty() || anchor.is_empty() {
            continue;
        }
        if level <= 1 {
            close(&mut g, current, had_child, &mut top);
            current = match line.to_ascii_lowercase().as_str() {
                "essential improvements" => Some(G::Improvements),
                "issues fixed" => Some(G::Fixed),
                "issues unresolved" => Some(G::Issues),
                "video" | "input" | "audio" => Some(G::Tweaks),
                _ => None,
            };
            had_child = false;
            top = Some(Item { title: line, anchor });
        } else if let Some(cur) = current {
            had_child = true;
            let list = match cur {
                G::Improvements => &mut g.improvements,
                G::Fixed => &mut g.fixed,
                G::Issues => &mut g.issues,
                G::Tweaks => &mut g.tweaks,
            };
            if list.len() < MAX_ITEMS {
                list.push(Item { title: line, anchor });
            }
        }
    }
    close(&mut g, current, had_child, &mut top);
    g
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn api_versions() {
        assert_eq!(api_list("9, 11", "", "1.1"), ["dx9", "dx11", "vulkan"]);
        assert_eq!(api_list("9.0c", "false", ""), ["dx9"]);
        assert_eq!(api_list("", "3.3", "false"), ["opengl"]);
        assert_eq!(api_list("11 12 11", "", ""), ["dx11", "dx12"]);
        assert!(api_list("", "", "").is_empty());
    }

    #[test]
    fn sections_become_groups() {
        let s = |level: i64, line: &str, anchor: &str| json!({"toclevel": level, "line": line, "anchor": anchor});
        let list = vec![
            s(1, "Availability", "Availability"),
            s(1, "Essential improvements", "Essential_improvements"),
            s(2, "Skip intro videos", "Skip_intro_videos"),
            s(2, "<i>Patches</i>", "Patches"),
            s(1, "Issues fixed", "Issues_fixed"),
            s(1, "Issues unresolved", "Issues_unresolved"),
            s(2, "Crash on start", "Crash_on_start"),
            s(1, "Video", "Video"),
            s(2, "Widescreen resolution", "Widescreen_resolution"),
            s(1, "Input", "Input"),
            s(1, "Other information", "Other_information"),
            s(2, "API", "API"),
        ];
        let g = groups_of(&list);
        let titles = |v: &[Item]| v.iter().map(|i| i.title.clone()).collect::<Vec<_>>();
        assert_eq!(titles(&g.improvements), ["Skip intro videos", "Patches"]);
        // Sem filhas, a própria seção é o item.
        assert_eq!(titles(&g.fixed), ["Issues fixed"]);
        assert_eq!(titles(&g.issues), ["Crash on start"]);
        // Ajustes só contam as filhas: "Input" sem filhas não vira item.
        assert_eq!(titles(&g.tweaks), ["Widescreen resolution"]);
        assert_eq!(g.improvements[0].anchor, "Skip_intro_videos");
    }

    #[test]
    fn groups_are_capped() {
        let mut list = vec![json!({"toclevel": 1, "line": "Issues fixed", "anchor": "Issues_fixed"})];
        for i in 0..60 {
            list.push(json!({"toclevel": 2, "line": format!("Item {i}"), "anchor": format!("Item_{i}")}));
        }
        assert_eq!(groups_of(&list).fixed.len(), MAX_ITEMS);
    }

    #[test]
    fn page_reply_maps_block_timeout_and_json() {
        assert!(matches!(page_reply(None), Err(PcgwError::Blocked)), "prazo estourado");
        assert!(matches!(page_reply(Some((403, "Just a moment..."))), Err(PcgwError::Blocked)));
        assert!(matches!(page_reply(Some((503, ""))), Err(PcgwError::Blocked)));
        assert!(matches!(page_reply(Some((500, ""))), Err(PcgwError::Failed(_))));
        assert!(matches!(page_reply(Some((0, "TypeError"))), Err(PcgwError::Failed(_))), "erro de rede");
        assert!(matches!(page_reply(Some((200, "<html>"))), Err(PcgwError::Failed(_))));
        assert_eq!(page_reply(Some((200, r#"{"a":1}"#))).unwrap(), json!({"a": 1}));
    }

    #[test]
    fn urls() {
        let c = PcgwClient::new(Arc::new(Http::new(std::time::Duration::ZERO)), "https://wiki.test/");
        assert_eq!(c.page_url("Half-Life 2"), "https://wiki.test/wiki/Half-Life_2");
        assert_eq!(c.search_url("Doom & Co"), "https://wiki.test/w/index.php?search=Doom+%26+Co");
    }
}
