//! Backloggd (Plano 17): registra "jogando" e "jogado" na conta da pessoa.
//!
//! O site não tem API; as chamadas abaixo são as que o próprio site faz (lidas no JS público em 2026-11-21, ver
//! `docs/superpowers/specs/2026-11-21-plano-17-backloggd-design.md`). O tempo jogado fica de fora. Toda escrita
//! lê o estado antes ("jogando" é liga/desliga no site) e confere depois; o que não bate vira
//! `ProviderError::Parse`, tratado como "o site mudou".

mod glue;
mod store;
mod work;

use std::sync::Arc;

use reqwest::Method;
use serde::Deserialize;
use serde_json::Value;

use crate::metadata::{Http, ProviderError};

pub use glue::BackloggdStatus;
pub use store::{Action, Backloggd, Item};
pub use work::{Outcome, process_queue};

pub const BASE_URL: &str = "https://www.backloggd.com";
/// Chave do cofre com o cookie de sessão (o login é feito pela pessoa, na janela do site).
pub const KEY_SESSION: &str = "backloggd.session";
/// Os `status_id` do site, na ordem do menu: Jogado, Zerado, Aposentado, Na estante, Abandonado.
pub const STATUSES: [i64; 5] = [5, 0, 3, 4, 2];

/// A página do jogo, lida com o cookie: o id interno do Backloggd, o nome e o token CSRF das escritas.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Page {
    pub game_id: i64,
    pub name: String,
    csrf: String,
}

/// O que a conta já registrou do jogo (`/api/user/games/logs`). Jogo sem registro nenhum não vem na resposta.
/// Sem `serde(default)` nos campos: um campo que some da resposta é "o site mudou", nunca "falso" (escrever
/// "jogando" com o estado errado desligaria o que estava ligado).
#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Eq)]
pub struct Log {
    pub is_play: bool,
    pub is_playing: bool,
}

pub struct Client {
    http: Arc<Http>,
    base: String,
}

impl Client {
    pub fn new(http: Arc<Http>, base: impl Into<String>) -> Client {
        Client { http, base: base.into().trim_end_matches('/').to_string() }
    }

    /// O cookie ainda vale. O site manda quem já entrou para fora da página de entrar.
    pub async fn signed_in(&self, cookie: &str) -> Result<(), ProviderError> {
        self.get(cookie, &["users", "sign_in"]).await.map(|_| ())
    }

    /// A página `/games/<slug>/`. `404`: o slug não existe no site.
    pub async fn game_page(&self, cookie: &str, slug: &str) -> Result<Page, ProviderError> {
        let html = self.get(cookie, &["games", slug, ""]).await?;
        let meta = tag_with(&html, r#"id="game-page-meta""#).ok_or_else(|| parse("game-page-meta ausente"))?;
        let game_id = attr(meta, "data-game-id")
            .and_then(|v| v.parse().ok())
            .filter(|i| *i > 0)
            .ok_or_else(|| parse("data-game-id ausente"))?;
        let name = attr(meta, "data-name").filter(|n| !n.is_empty()).ok_or_else(|| parse("data-name ausente"))?;
        let csrf = tag_with(&html, r#"name="csrf-token""#)
            .and_then(|t| attr(t, "content"))
            .filter(|c| !c.is_empty())
            .ok_or_else(|| parse("csrf-token ausente"))?;
        Ok(Page { game_id, name, csrf })
    }

    /// O registro atual do jogo na conta. Sempre lido antes de escrever.
    pub async fn logs(&self, cookie: &str, slug: &str, page: &Page) -> Result<Log, ProviderError> {
        let body = format!("ids%5B%5D={}", page.game_id);
        let text = self.write(Method::POST, &["api", "user", "games", "logs"], cookie, slug, page, body).await?;
        let v: Value = serde_json::from_str(&text).map_err(|e| parse(format!("logs: {e}")))?;
        let all = v.as_object().ok_or_else(|| parse("logs: resposta não é um objeto"))?;
        match all.get(&page.game_id.to_string()) {
            None | Some(Value::Null) => Ok(Log::default()),
            Some(one) => serde_json::from_value(one.clone()).map_err(|e| parse(format!("logs: {e}"))),
        }
    }

    /// `POST /log/` com `type` = `playing` (liga/desliga "Jogando") ou `play` (marca como jogado).
    pub async fn log(&self, cookie: &str, slug: &str, page: &Page, kind: &str) -> Result<(), ProviderError> {
        let body = format!("type={kind}&game_id={}", page.game_id);
        self.write(Method::POST, &["log", ""], cookie, slug, page, body).await.map(|_| ())
    }

    /// `PATCH /log/status/`: Jogado, Zerado, Aposentado, Na estante ou Abandonado ([`STATUSES`]).
    pub async fn set_status(&self, cookie: &str, slug: &str, page: &Page, status: i64) -> Result<(), ProviderError> {
        let body = format!("game_id={}&status_id={status}", page.game_id);
        self.write(Method::PATCH, &["log", "status", ""], cookie, slug, page, body).await.map(|_| ())
    }

    async fn get(&self, cookie: &str, segments: &[&str]) -> Result<String, ProviderError> {
        let url = self.url(segments)?;
        let (at, text) = self.http.page(Method::GET, url.as_str(), &[("Cookie", cookie)], None).await?;
        signed_out(&at)?;
        Ok(text)
    }

    /// Escrita como o site faz (jQuery): formulário, token CSRF, `Origin` e `Referer` da página do jogo.
    async fn write(
        &self,
        method: Method,
        segments: &[&str],
        cookie: &str,
        slug: &str,
        page: &Page,
        body: String,
    ) -> Result<String, ProviderError> {
        let url = self.url(segments)?;
        let referer = self.url(&["games", slug, ""])?;
        let h = [
            ("Cookie", cookie),
            ("X-CSRF-Token", page.csrf.as_str()),
            ("X-Requested-With", "XMLHttpRequest"),
            ("Content-Type", "application/x-www-form-urlencoded; charset=UTF-8"),
            ("Accept", "application/json, text/javascript, */*; q=0.01"),
            ("Origin", self.base.as_str()),
            ("Referer", referer.as_str()),
        ];
        let (at, text) = self.http.page(method, url.as_str(), &h, Some(body)).await?;
        signed_out(&at)?;
        Ok(text)
    }

    /// `base` mais os segmentos, cada um escapado (o slug vem do IGDB). `""` no fim deixa a barra final.
    fn url(&self, segments: &[&str]) -> Result<reqwest::Url, ProviderError> {
        let mut url = reqwest::Url::parse(&self.base).map_err(|e| parse(e.to_string()))?;
        url.path_segments_mut().map_err(|_| parse("endereço base inválido"))?.pop_if_empty().extend(segments);
        Ok(url)
    }
}

/// Sessão vencida: o site redireciona para a página de entrar.
fn signed_out(at: &str) -> Result<(), ProviderError> {
    let path = reqwest::Url::parse(at).map(|u| u.path().to_string()).unwrap_or_default();
    if path.starts_with("/users/sign_in") { Err(ProviderError::Http(401)) } else { Ok(()) }
}

/// A tag HTML (`<…>`) que contém `marker`.
fn tag_with<'a>(html: &'a str, marker: &str) -> Option<&'a str> {
    let at = html.find(marker)?;
    let start = html[..at].rfind('<')?;
    let end = at + html[at..].find('>')?;
    Some(&html[start..=end])
}

/// O valor de `name="…"` dentro de uma tag, com as entidades HTML comuns desfeitas.
fn attr(tag: &str, name: &str) -> Option<String> {
    let key = format!("{name}=\"");
    let mut i = 0;
    // Só o atributo inteiro: `data-name` não pode casar dentro de `meta-data-name`.
    let from = loop {
        let j = i + tag[i..].find(&key)?;
        if tag[..j].ends_with(char::is_whitespace) {
            break j + key.len();
        }
        i = j + 1;
    };
    let raw = &tag[from..from + tag[from..].find('"')?];
    Some(
        raw.replace("&quot;", "\"")
            .replace("&#39;", "'")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&amp;", "&"),
    )
}

fn parse(msg: impl Into<String>) -> ProviderError {
    ProviderError::Parse(msg.into())
}

#[cfg(test)]
mod tests;
