//! How Long to Beat (Plano 17): duração estimada e envio das sessões de jogo.
//!
//! O site não tem API oficial; as chamadas abaixo são as que o próprio site faz (conferidas em 2026-11-21, ver
//! `docs/superpowers/specs/2026-11-21-plano-17-hltb-design.md`). Todo campo obrigatório é validado: o que não
//! bate vira `ProviderError::Parse`, que o resto do módulo trata como "o site mudou".

mod glue;
mod store;
mod work;

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::metadata::{Http, ProviderError};

pub use glue::HltbStatus;
pub use store::{Hltb, Pending, Queued};
pub use work::{Outcome, lookup, process_queue};
pub(crate) use store::backoff;
pub(crate) use work::{get_state, pick, put_state};

pub const BASE_URL: &str = "https://howlongtobeat.com";
/// Chave do cofre com o cookie de sessão (o login é feito pela pessoa, na janela do site).
pub const KEY_SESSION: &str = "hltb.session";

/// Tempos de um jogo, em segundos (0 = o site não tem o dado).
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Times {
    pub hltb_id: i64,
    pub name: String,
    pub main: i64,
    pub plus: i64,
    pub full: i64,
    pub all: i64,
    pub fetched_at: i64,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Hit {
    pub game_id: i64,
    pub game_name: String,
    #[serde(default)]
    pub game_alias: String,
    pub comp_main: i64,
    pub comp_plus: i64,
    pub comp_100: i64,
    pub comp_all: i64,
    #[serde(default)]
    pub release_world: i32,
}

/// A conta do site, lida com o cookie (`GET /api/user`).
#[derive(Clone, Debug, PartialEq)]
pub struct User {
    pub id: i64,
    pub name: String,
    /// `set_customtab*` do perfil, repassados ao formulário como o site faz.
    labels: Value,
}

pub struct Client {
    http: Arc<Http>,
    base: String,
    /// `base` com a barra final, o `Referer` do site.
    base_slash: String,
}

impl Client {
    pub fn new(http: Arc<Http>, base: impl Into<String>) -> Client {
        let base = base.into().trim_end_matches('/').to_string();
        Client { http, base_slash: format!("{base}/"), base }
    }

    async fn token(&self) -> Result<String, ProviderError> {
        #[derive(Deserialize)]
        struct T {
            token: String,
        }
        let url = format!("{}/api/search/site/init?t={}", self.base, now_ms());
        let t: T = self.http.get_json(&url, &self.site_headers()).await?;
        Ok(t.token)
    }

    /// `Origin` e `Referer` do próprio site: sem eles o `init` devolve um token de impressão digital inválida
    /// (a busca responde 403) e a busca em si responde 404.
    fn site_headers(&self) -> [(&'static str, &str); 2] {
        [("Origin", self.base.as_str()), ("Referer", self.base_slash.as_str())]
    }

    /// Busca por nome. O token vence de tempos em tempos: um `403` pede outro e repete uma vez.
    pub async fn search(&self, name: &str) -> Result<Vec<Hit>, ProviderError> {
        #[derive(Deserialize)]
        struct R {
            data: Vec<Hit>,
        }
        let body = json!({
            "searchType": "games",
            "searchTerms": name.split_whitespace().collect::<Vec<_>>(),
            "searchPage": 1,
            "size": 20,
            "searchOptions": {
                "games": {
                    "userId": 0, "platform": "", "sortCategory": "popular", "rangeCategory": "main",
                    "rangeTime": {"min": null, "max": null},
                    "gameplay": {"perspective": "", "flow": "", "genre": "", "difficulty": ""},
                    "rangeYear": {"min": "", "max": ""}, "modifier": ""
                },
                "users": {"sortCategory": "postcount"},
                "lists": {"sortCategory": "follows"},
                "filter": "", "sort": 0, "randomizer": 0
            },
            "useCache": true
        })
        .to_string();
        let url = format!("{}/api/search/site", self.base);
        let mut retried = false;
        loop {
            let token = self.token().await?;
            let [origin, referer] = self.site_headers();
            let headers = [("Content-Type", "application/json"), ("x-auth-token", token.as_str()), origin, referer];
            match self.http.post_text::<R>(&url, &headers, body.clone()).await {
                Err(ProviderError::Http(403)) if !retried => retried = true,
                other => return other.map(|r| r.data),
            }
        }
    }

    /// Quem é a conta dona do cookie. `401` = a sessão venceu.
    pub async fn user(&self, cookie: &str) -> Result<User, ProviderError> {
        let v: Value = self
            .http
            .get_json(&format!("{}/api/user", self.base), &[("Cookie", cookie)])
            .await?;
        let u = v.pointer("/data/0").ok_or_else(|| parse("user: data[0] ausente"))?;
        let id = u.get("user_id").and_then(Value::as_i64).filter(|i| *i > 0);
        let name = u.get("user_name").and_then(Value::as_str).filter(|n| !n.is_empty());
        let (Some(id), Some(name)) = (id, name) else {
            // Sem login o site devolve 401; um corpo sem a conta é sessão sem usuário.
            return Err(ProviderError::Http(401));
        };
        let labels = json!({
            "custom": u.get("set_customtab"),
            "custom2": u.get("set_customtab2"),
            "custom3": u.get("set_customtab3"),
        });
        Ok(User { id, name: name.to_string(), labels })
    }

    /// O formulário de edição do jogo no perfil (`editData`), criando a entrada do jogo se ela não existe.
    pub async fn edit_form(&self, cookie: &str, user: &User, hltb_id: i64, name: &str) -> Result<Value, ProviderError> {
        let build = self.build_id().await?;
        let mut url = self.url(&["_next", "data", &build, "game", &hltb_id.to_string(), "edit"])?;
        url.path_segments_mut().map_err(|_| parse("endereço base inválido"))?.push(&format!("{}.json", user.name));
        url.query_pairs_mut().append_pair("gameId", &hltb_id.to_string()).append_pair("userName", &user.name);
        let h = [("Cookie", cookie)];
        let mut page: Value = self.http.get_json(url.as_str(), &h).await?;
        if page.pointer("/pageProps/editData").is_none_or(Value::is_null) {
            let add = json!({
                "game": {"game_id": hltb_id, "game_name": name},
                "quickAdd": {
                    "userId": user.id, "custom": user.labels["custom"], "custom2": user.labels["custom2"],
                    "custom3": user.labels["custom3"], "platform": "PC", "storefront": "", "type": "playing"
                }
            });
            let add_url = self.url(&["api", "game", &hltb_id.to_string(), "user", &user.id.to_string(), "actionAdd"])?;
            let r: Value = self.post(add_url.as_str(), cookie, &format!("/game/{hltb_id}"), add).await?;
            check(&r, "actionAdd")?;
            page = self.http.get_json(url.as_str(), &h).await?;
        }
        page.pointer("/pageProps/editData")
            .filter(|e| e.is_object())
            .cloned()
            .ok_or_else(|| parse("editData ausente"))
    }

    /// Grava `total` segundos como o tempo jogado ("progresso") do jogo, com o resto do formulário igual.
    pub async fn submit(
        &self,
        cookie: &str,
        user: &User,
        hltb_id: i64,
        edit: &Value,
        total: i64,
    ) -> Result<(), ProviderError> {
        let body = progress_body(edit, user, total)?;
        let url = self.url(&["api", "submit"])?;
        let r: Value = self.post(url.as_str(), cookie, &format!("/submit/edit/{hltb_id}"), body).await?;
        check(&r, "submit")
    }

    /// POST em JSON com os cabeçalhos que o próprio site manda (sem `Origin`/`Referer` ele pode recusar).
    async fn post(&self, url: &str, cookie: &str, referer_path: &str, body: Value) -> Result<Value, ProviderError> {
        let referer = format!("{}{referer_path}", self.base);
        let h = [
            ("Cookie", cookie),
            ("Content-Type", "application/json"),
            ("Origin", self.base.as_str()),
            ("Referer", referer.as_str()),
        ];
        self.http.post_text(url, &h, body.to_string()).await
    }

    /// `base` mais os segmentos, cada um escapado (o nome da conta vem do site).
    fn url(&self, segments: &[&str]) -> Result<reqwest::Url, ProviderError> {
        let mut url = reqwest::Url::parse(&self.base).map_err(|e| parse(e.to_string()))?;
        url.path_segments_mut().map_err(|_| parse("endereço base inválido"))?.pop_if_empty().extend(segments);
        Ok(url)
    }

    /// O identificador da versão do site, necessário para o endereço `/_next/data/…`.
    async fn build_id(&self) -> Result<String, ProviderError> {
        let html = self.http.get_bytes(&format!("{}/", self.base)).await?;
        let html = String::from_utf8_lossy(&html);
        const KEY: &str = "\"buildId\":\"";
        let from = html.find(KEY).ok_or_else(|| parse("buildId ausente"))? + KEY.len();
        let id: String = html[from..].chars().take_while(|c| *c != '"').collect();
        if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
            return Err(parse("buildId inválido"));
        }
        Ok(id)
    }
}

/// O tempo jogado que o perfil tem agora, em segundos.
pub fn progress_secs(edit: &Value) -> Result<i64, ProviderError> {
    let before = edit.pointer("/general/progress").ok_or_else(|| parse("general.progress ausente"))?;
    let part = |k: &str| match before.get(k) {
        Some(Value::Number(n)) => n.as_i64().unwrap_or(0),
        Some(Value::String(s)) => s.trim().parse().unwrap_or(0),
        _ => 0,
    };
    Ok(part("hours") * 3600 + part("minutes") * 60 + part("seconds"))
}

/// O formulário de edição devolvido ao site com `general.progress` = `total` segundos.
fn progress_body(edit: &Value, user: &User, total: i64) -> Result<Value, ProviderError> {
    let before = edit.pointer("/general/progress").ok_or_else(|| parse("general.progress ausente"))?.clone();
    let total = total.max(0);
    let mut body = edit.clone();
    body["general"]["progress"] = json!({"hours": total / 3600, "minutes": total % 3600 / 60, "seconds": total % 60});
    body["general"]["progressBefore"] = before;
    body["userId"] = json!(user.id);
    body["customLabels"] = user.labels.clone();
    Ok(body)
}

/// Resposta de escrita do site: sucesso é JSON sem `error`/`errors`.
fn check(r: &Value, what: &str) -> Result<(), ProviderError> {
    for k in ["error", "errors"] {
        match r.get(k) {
            Some(Value::Null) | None => {}
            Some(Value::Array(a)) if a.is_empty() => {}
            Some(e) => return Err(parse(format!("{what}: {e}"))),
        }
    }
    Ok(())
}

/// Cabeçalhos `Cookie` a tentar, do menor para o maior: só os da sessão (`keep`), depois todos. O cofre do
/// Windows guarda até ~1280 caracteres e o site junta cookies de anúncio que não servem para nada aqui.
pub fn cookie_candidates(cookies: &[(String, String)], keep: impl Fn(&str) -> bool) -> Vec<String> {
    let join = |it: &mut dyn Iterator<Item = &(String, String)>| {
        it.map(|(k, v)| format!("{k}={v}")).collect::<Vec<_>>().join("; ")
    };
    let small = join(&mut cookies.iter().filter(|(k, _)| keep(k)));
    let all = join(&mut cookies.iter());
    let mut out = Vec::new();
    if !small.is_empty() {
        out.push(small);
    }
    if !all.is_empty() && !out.contains(&all) {
        out.push(all);
    }
    out
}

fn parse(msg: impl Into<String>) -> ProviderError {
    ProviderError::Parse(msg.into())
}

fn now_ms() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis())
}

#[cfg(test)]
mod tests;
