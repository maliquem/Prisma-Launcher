//! PCGamingWiki (Plano 18): acha a página do jogo e lê os campos técnicos e a lista de seções (só títulos e
//! âncoras, nunca o texto). O wiki é um MediaWiki; a consulta Cargo pede permissão que visitante não tem, então os
//! dados vêm do texto-fonte da página (os parâmetros das predefinições `{{API}}`, `{{Video}}` e `{{Input}}`).
//!
//! O site fica atrás de um desafio do Cloudflare. No app as consultas passam por [`PcgwFetch`], que o `src-tauri`
//! faz por dentro de uma janela WebView2 (o Cloudflare a trata como navegador); o 403/503 vira `Blocked` e a
//! verificação que precisa da pessoa vira `Verify`.

use std::sync::Arc;

use async_trait::async_trait;
use serde_json::Value;

use super::{Http, ProviderError, normalize};
use crate::library::{GamePath, Game, Groups, Item, Link, PcgwData, Tri};
use crate::sources::SourceId;

pub const DEFAULT_BASE_URL: &str = "https://www.pcgamingwiki.com";

/// Máximo de itens por grupo; o resto fica no link da página inteira.
pub const MAX_ITEMS: usize = 40;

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

/// Quem faz os GET no wiki.
#[async_trait]
pub trait PcgwFetch: Send + Sync {
    /// GET em `/w/api.php`, resposta em JSON.
    async fn get_json(&self, url: &str) -> Result<Value, PcgwError>;
    /// Endereço final depois dos redirecionamentos (`/api/appid.php` leva à página do jogo).
    async fn final_url(&self, url: &str) -> Result<String, PcgwError>;
}

#[async_trait]
impl PcgwFetch for Http {
    async fn get_json(&self, url: &str) -> Result<Value, PcgwError> {
        Ok(Http::get_json(self, url, &[]).await?)
    }
    async fn final_url(&self, url: &str) -> Result<String, PcgwError> {
        Ok(self.page(reqwest::Method::GET, url, &[], None).await?.0)
    }
}

/// O que a página do wiki devolveu a um `fetch` (status e texto); `None` = o prazo estourou. Deu certo: o texto.
pub fn page_reply(reply: Option<(u16, String)>) -> Result<String, PcgwError> {
    match reply {
        None | Some((403 | 503, _)) => Err(PcgwError::Blocked),
        Some((0, error)) => Err(PcgwError::Failed(error)),
        Some((status, _)) if status >= 400 => Err(ProviderError::Http(status).into()),
        Some((_, body)) => Ok(body),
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
        // Um pedido só: texto-fonte (os dados) e seções (melhorias e problemas).
        let url = reqwest::Url::parse_with_params(
            &format!("{}/w/api.php", self.base_url),
            [("action", "parse"), ("format", "json"), ("prop", "wikitext|sections"), ("redirects", "1"), ("page", &page)],
        )
        .expect("base fixa");
        let v = self.fetch.get_json(url.as_str()).await?;
        if let Some(e) = v.get("error") {
            return if e["code"] == "missingtitle" { Ok(None) } else { Err(PcgwError::Failed(e.to_string())) };
        }
        let mut data = data_of(v.pointer("/parse/wikitext/*").and_then(Value::as_str).unwrap_or(""));
        let list = v.pointer("/parse/sections").and_then(Value::as_array).cloned().unwrap_or_default();
        data.groups = groups_of(&list);
        let page = v.pointer("/parse/title").and_then(Value::as_str).map_or(page, str::to_string);
        Ok(Some(Found { page, data }))
    }

    /// Por ID (Steam, GOG: o redirecionamento do próprio wiki) e, se não achar, pelo nome exato (sem palpite).
    async fn find_page(&self, game: &Game) -> Result<Option<String>, PcgwError> {
        let by_id = match game.source {
            SourceId::Steam => Some("appid.php?appid="),
            SourceId::Gog => Some("gog.php?page="),
            _ => None,
        };
        let id = &game.source_id;
        if let Some(path) = by_id.filter(|_| !id.is_empty() && id.chars().all(|c| c.is_ascii_digit())) {
            match self.fetch.final_url(&format!("{}/api/{path}{id}", self.base_url)).await {
                Ok(at) => {
                    if let Some(page) = self.title_of(&at) {
                        return Ok(Some(page));
                    }
                }
                Err(e @ (PcgwError::Blocked | PcgwError::Verify)) => return Err(e),
                // ID que o wiki não conhece: tenta pelo nome.
                Err(_) => {}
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

    /// O título de um endereço `…/wiki/Título` do wiki; outra página (busca, especial) não vale.
    fn title_of(&self, at: &str) -> Option<String> {
        let rest = at.strip_prefix(&format!("{}/wiki/", self.base_url))?;
        let raw = rest.split(['#', '?']).next()?.replace('+', "%2B");
        // Decodifica o %XX pelo leitor de query do `Url`.
        let url = reqwest::Url::parse(&format!("http://x/?t={raw}")).ok()?;
        let title = url.query_pairs().next()?.1.replace('_', " ");
        (!title.is_empty() && !title.starts_with("Special:")).then_some(title)
    }
}

/// Os parâmetros `|nome = valor` do texto-fonte (o primeiro de cada nome), sem notas nem referências.
fn params(wikitext: &str) -> std::collections::HashMap<String, String> {
    let mut out = std::collections::HashMap::new();
    for line in wikitext.lines() {
        let Some((k, v)) = line.trim().strip_prefix('|').and_then(|l| l.split_once('=')) else { continue };
        let v = v.split(['<', '{']).next().unwrap_or("").trim();
        out.entry(k.trim().to_ascii_lowercase()).or_insert_with(|| v.to_string());
    }
    out
}

/// Os dados técnicos (sem os grupos) a partir de `{{API}}`, `{{Video}}` e `{{Input}}`.
fn data_of(wikitext: &str) -> PcgwData {
    let p = params(wikitext);
    let get = |k: &str| p.get(k).map(String::as_str).unwrap_or("");
    PcgwData {
        api: api_list(get("direct3d versions"), get("opengl versions"), get("vulkan versions")),
        windowed: Tri::parse(get("windowed")),
        borderless: Tri::parse(get("borderless windowed")),
        ultrawide: Tri::parse(get("ultrawidescreen")),
        hdr: Tri::parse(get("hdr")),
        fps: Tri::parse(get("120 fps")),
        controller: match (Tri::parse(get("full controller")), Tri::parse(get("controller support"))) {
            (Tri::True, _) => Tri::True,
            (_, Tri::True) => Tri::Limited,
            (_, other) => other,
        },
        config: game_paths(wikitext, "config"),
        saves: game_paths(wikitext, "saves"),
        links: links_of(&p),
        ..Default::default()
    }
}

/// Os links do `{{Infobox game}}`, montados como o próprio wiki monta. Nome vazio: a interface usa o do site.
fn links_of(p: &std::collections::HashMap<String, String>) -> Vec<Link> {
    let get = |k: &str| p.get(k).map(|v| v.trim()).filter(|v| !v.is_empty());
    let digits = |k: &str| get(k).filter(|v| v.chars().all(|c| c.is_ascii_digit()));
    // Título de wiki no caminho: espaço vira `_` e o resto é codificado pelo `Url`.
    let wiki = |base: &str, k: &str| {
        let title = get(k)?;
        let mut url = reqwest::Url::parse(base).ok()?;
        url.path_segments_mut().ok()?.pop_if_empty().push(&title.replace(' ', "_"));
        Some(url.to_string())
    };
    let link = |name: &str, url: Option<String>| url.map(|url| Link { name: name.into(), url });
    [
        link("", get("official site").filter(|u| u.starts_with("http://") || u.starts_with("https://")).map(str::to_string)),
        link("", digits("steam appid").map(|id| format!("https://store.steampowered.com/app/{id}"))),
        link("", wiki("https://en.wikipedia.org/wiki/", "wikipedia")),
        link("StrategyWiki", wiki("https://strategywiki.org/wiki/", "strategywiki")),
        link("HowLongToBeat", digits("hltb").map(|id| format!("https://howlongtobeat.com/game/{id}"))),
        link("IGDB", wiki("https://www.igdb.com/games/", "igdb")),
        // O wiki dá o número do produto na GOG, não o endereço da loja; o GOG Database (como no wiki) abre por ele.
        link("GOG Database", digits("gogcom id").map(|id| format!("https://www.gogdb.org/product/{id}"))),
        link("Lutris", wiki("https://lutris.net/games/", "lutris")),
        // Número (o formato novo) ou o nome antigo do jogo, que o site redireciona.
        link("MobyGames", wiki("https://www.mobygames.com/game/", "mobygames")),
        link("WineHQ", digits("winehq").map(|id| format!("https://appdb.winehq.org/objectManager.php?sClass=application&iId={id}"))),
    ]
    .into_iter()
    .flatten()
    .collect()
}

/// Máximo de caminhos por tipo.
const MAX_PATHS: usize = 8;

/// `{{Game data/config|Sistema|caminho|…}}` (ou `saves`): os caminhos do Windows e das lojas; Linux e Mac não.
fn game_paths(wikitext: &str, kind: &str) -> Vec<GamePath> {
    let open = format!("{{{{Game data/{kind}|");
    let mut out = Vec::new();
    let mut rest = wikitext;
    while let Some(i) = rest.find(&open) {
        let body = &rest[i + open.len()..];
        let Some(end) = template_end(body) else { break };
        rest = &body[end..];
        let parts = split_top(&body[..end]);
        let Some((system, paths)) = parts.split_first() else { continue };
        let system = system.trim();
        let lower = system.to_ascii_lowercase();
        if ["linux", "os x", "mac"].iter().any(|s| lower.contains(s)) {
            continue;
        }
        for p in paths {
            let path = clean_path(p);
            if !path.is_empty() && out.len() < MAX_PATHS {
                out.push(GamePath { system: system.to_string(), path });
            }
        }
    }
    out
}

/// Onde fecha a predefinição que abriu logo antes de `s` (o índice do `}}`), contando as de dentro.
fn template_end(s: &str) -> Option<usize> {
    let b = s.as_bytes();
    let (mut depth, mut i) = (1, 0);
    while i + 1 < b.len() {
        match &b[i..i + 2] {
            b"{{" => (depth, i) = (depth + 1, i + 2),
            b"}}" if depth == 1 => return Some(i),
            b"}}" => (depth, i) = (depth - 1, i + 2),
            _ => i += 1,
        }
    }
    None
}

/// Separa por `|` fora de `{{…}}` e `[[…]]`.
fn split_top(s: &str) -> Vec<&str> {
    let b = s.as_bytes();
    let (mut depth, mut start, mut i, mut out) = (0i32, 0, 0, Vec::new());
    while i < b.len() {
        match b[i] {
            b'{' | b'[' if b.get(i + 1) == Some(&b[i]) => (depth, i) = (depth + 1, i + 2),
            b'}' | b']' if b.get(i + 1) == Some(&b[i]) => (depth, i) = (depth - 1, i + 2),
            b'|' if depth == 0 => {
                out.push(&s[start..i]);
                (start, i) = (i + 1, i + 1);
            }
            _ => i += 1,
        }
    }
    out.push(&s[start..]);
    out
}

/// O caminho como o site mostra: `{{p|appdata}}` vira `%APPDATA%`, sem referências, notas nem outras predefinições.
fn clean_path(raw: &str) -> String {
    let mut s = raw.to_string();
    // <ref>…</ref> e <ref … />
    while let Some(i) = s.find("<ref") {
        let tail = &s[i..];
        let end = match (tail.find("/>"), tail.find('>')) {
            (Some(a), Some(b)) if a + 1 == b => i + b + 1,
            _ => tail.find("</ref>").map_or(s.len(), |e| i + e + "</ref>".len()),
        };
        s.replace_range(i..end, "");
    }
    // As marcas saem antes: os marcadores `<path-to-game>` entram depois.
    let s = strip_tags(&s);
    let mut out = String::new();
    let mut rest = s.as_str();
    while let Some(i) = rest.find("{{") {
        out.push_str(&rest[..i]);
        let body = &rest[i + 2..];
        let Some(end) = template_end(body) else {
            rest = "";
            break;
        };
        let inner = &body[..end];
        if let Some(name) = inner.strip_prefix("p|").or_else(|| inner.strip_prefix("P|")) {
            out.push_str(&path_var(name));
        }
        rest = &body[end + 2..];
    }
    out.push_str(rest);
    out.trim().to_string()
}

/// `{{p|…}}` do wiki: variável de ambiente (`%APPDATA%`), chave do registro ou marcador (`<path-to-game>`).
fn path_var(name: &str) -> String {
    let (head, tail) = name.split_once('\\').unwrap_or((name, ""));
    let head = match head.trim().to_ascii_lowercase().as_str() {
        "game" => "<path-to-game>".to_string(),
        "uid" => "<user-id>".to_string(),
        "steam" => "<Steam-folder>".to_string(),
        "username" => "<username>".to_string(),
        "hkcu" => "HKEY_CURRENT_USER".to_string(),
        "hklm" => "HKEY_LOCAL_MACHINE".to_string(),
        "wow64" => "Wow6432Node".to_string(),
        v @ ("appdata" | "localappdata" | "userprofile" | "programdata" | "public" | "programfiles" | "windir"
        | "allusersprofile" | "temp") => format!("%{}%", v.to_ascii_uppercase()),
        v => format!("<{v}>"),
    };
    if tail.is_empty() { head } else { format!("{head}\\{tail}") }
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
    fn page_reply_maps_block_timeout_and_errors() {
        let r = |s: u16, b: &str| page_reply(Some((s, b.to_string())));
        assert!(matches!(page_reply(None), Err(PcgwError::Blocked)), "prazo estourado");
        assert!(matches!(r(403, "Just a moment..."), Err(PcgwError::Blocked)));
        assert!(matches!(r(503, ""), Err(PcgwError::Blocked)));
        assert!(matches!(r(500, ""), Err(PcgwError::Failed(_))));
        assert!(matches!(r(0, "TypeError"), Err(PcgwError::Failed(_))), "erro de rede");
        assert_eq!(r(200, "{}").unwrap(), "{}");
    }

    #[test]
    fn data_from_wikitext() {
        let text = "{{API\n|direct3d versions = 9, 11\n|direct3d notes = <ref>x</ref>\n|vulkan versions = \n}}\n\
                    {{Video\n|windowed = true\n|windowed notes = {{term|x}}\n|borderless windowed = hackable\n\
                    |ultrawidescreen   = limited<ref>y</ref>\n|hdr = false\n|120 fps = unknown\n}}\n\
                    {{Input\n|controller support = true\n|full controller = false\n}}";
        let d = data_of(text);
        assert_eq!(d.api, ["dx9", "dx11"]);
        assert_eq!(
            (d.windowed, d.borderless, d.ultrawide, d.hdr, d.fps, d.controller),
            (Tri::True, Tri::Hackable, Tri::Limited, Tri::False, Tri::Unknown, Tri::Limited)
        );
    }

    #[test]
    fn links_from_infobox() {
        let text = "{{Infobox game\n|steam appid  = 377840\n|steam appid side = \n|gogcom id    = 1207658\n\
                    |official site= https://www.jp.square-enix.com/ff9/\n|hltb         = 3398\n\
                    |igdb         = final-fantasy-ix\n|lutris       = final-fantasy-ix\n\
                    |mobygames    = final-fantasy-ix\n|strategywiki = Final Fantasy IX\n\
                    |wikipedia    = Final Fantasy IX\n|winehq       = \n}}";
        let urls: Vec<_> = data_of(text).links.into_iter().map(|l| (l.name, l.url)).collect();
        let l = |n: &str, u: &str| (n.to_string(), u.to_string());
        assert_eq!(
            urls,
            [
                l("", "https://www.jp.square-enix.com/ff9/"),
                l("", "https://store.steampowered.com/app/377840"),
                l("", "https://en.wikipedia.org/wiki/Final_Fantasy_IX"),
                l("StrategyWiki", "https://strategywiki.org/wiki/Final_Fantasy_IX"),
                l("HowLongToBeat", "https://howlongtobeat.com/game/3398"),
                l("IGDB", "https://www.igdb.com/games/final-fantasy-ix"),
                l("GOG Database", "https://www.gogdb.org/product/1207658"),
                l("Lutris", "https://lutris.net/games/final-fantasy-ix"),
                l("MobyGames", "https://www.mobygames.com/game/final-fantasy-ix"),
            ],
            "WineHQ vazio fica de fora"
        );
        let odd = data_of("|official site = javascript:alert(1)\n|wikipedia = Tom Clancy's Rainbow Six: Siege?\n");
        assert_eq!(odd.links.len(), 1, "só http(s) no site oficial");
        assert_eq!(odd.links[0].url, "https://en.wikipedia.org/wiki/Tom_Clancy's_Rainbow_Six:_Siege%3F");
    }

    #[test]
    fn paths_from_game_data() {
        let text = r#"{{Game data|
{{Game data/config|Windows|{{p|appdata}}\EldenRing\GraphicsConfig.xml}}
{{Game data/config|Linux|{{p|xdgconfighome}}/x}}
}}
{{Game data|
{{Game data/saves|Windows|{{p|appdata}}\EldenRing\{{p|uid}}\<ref>{{Refcheck|user=X}}</ref>}}
{{Game data/saves|Steam|{{p|steam}}\userdata\{{p|uid}}\1245620\|{{p|game}}\saves<ref name="a"/>}}
{{Game data/saves|Microsoft Store|}}
}}"#;
        let d = data_of(text);
        let w = |p: &str| GamePath { system: "Windows".into(), path: p.into() };
        let st = |p: &str| GamePath { system: "Steam".into(), path: p.into() };
        assert_eq!(d.config, [w(r"%APPDATA%\EldenRing\GraphicsConfig.xml")]);
        assert_eq!(
            d.saves,
            [
                w(r"%APPDATA%\EldenRing\<user-id>\"),
                st(r"<Steam-folder>\userdata\<user-id>\1245620\"),
                st(r"<path-to-game>\saves"),
            ]
        );
        assert_eq!(path_var(r"userprofile\Documents"), r"%USERPROFILE%\Documents");
        assert_eq!(path_var("hkcu"), "HKEY_CURRENT_USER");
        assert_eq!(path_var("ubisoftconnect"), "<ubisoftconnect>");
    }

    #[test]
    fn title_from_redirect() {
        let c = PcgwClient::new(Arc::new(Http::new(std::time::Duration::ZERO)), "https://wiki.test/");
        assert_eq!(c.title_of("https://wiki.test/wiki/Portal_2").as_deref(), Some("Portal 2"));
        assert_eq!(c.title_of("https://wiki.test/wiki/Tom_Clancy%27s_Rainbow_Six_Siege#x").as_deref(), Some("Tom Clancy's Rainbow Six Siege"));
        assert_eq!(c.title_of("https://wiki.test/wiki/Hitman+").as_deref(), Some("Hitman+"));
        assert_eq!(c.title_of("https://wiki.test/wiki/Special:Search?search=1"), None);
        assert_eq!(c.title_of("https://wiki.test/api/appid.php?appid=1"), None);
    }

    #[test]
    fn urls() {
        let c = PcgwClient::new(Arc::new(Http::new(std::time::Duration::ZERO)), "https://wiki.test/");
        assert_eq!(c.page_url("Half-Life 2"), "https://wiki.test/wiki/Half-Life_2");
        assert_eq!(c.search_url("Doom & Co"), "https://wiki.test/w/index.php?search=Doom+%26+Co");
    }
}
