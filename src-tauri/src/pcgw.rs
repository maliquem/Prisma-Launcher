//! PCGamingWiki pelo WebView2: a janela `pcgw`, escondida, abre a API do wiki (o WebView2 passa sozinho pelo
//! desafio do Cloudflare, ~2 s) e cada consulta é um `fetch` na mesma origem, lido de volta pelo `ExecuteScript`
//! (`eval_with_callback`). A janela não tem capacidade nenhuma: o site não alcança comando do app.
//! Quando o Cloudflare pede um clique, a consulta vira `Verify` e só o botão Verificar (`pcgw_verify`) mostra a
//! janela; quem clica é a pessoa.

use std::sync::Arc;
use std::sync::Mutex as StdMutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use async_trait::async_trait;
use launcher_core::metadata::{PcgwError, PcgwFetch, pcgw_page_reply};
use serde_json::Value;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tokio::sync::{Mutex, oneshot};

use crate::state::AppState;

const LABEL: &str = "pcgw";
const SITE: &str = "https://www.pcgamingwiki.com/";
const HOST: &str = "www.pcgamingwiki.com";
/// Página leve onde a janela fica parada: a API em JSON.
const HOME: &str = "https://www.pcgamingwiki.com/w/api.php?action=query&meta=siteinfo&format=json";
/// Prazo de cada consulta, contando o desafio da primeira de cada abertura.
const DEADLINE: Duration = Duration::from_secs(20);
/// Uma consulta por segundo.
const PACE: Duration = Duration::from_secs(1);
/// Sem uso por 5 minutos, a janela fecha.
const IDLE: Duration = Duration::from_secs(300);
/// Quanto tempo a pessoa tem para passar pela verificação.
const VERIFY_LIMIT: Duration = Duration::from_secs(300);

/// Estado da página: `json` quando a API está na tela (passou); `challenge` quando o Cloudflare está verificando.
/// Com `URL`, `ID` e `FINAL` substituídos, também dispara o `fetch` quando a API está na tela e nenhum deste `ID`
/// existe; devolve o resultado dele quando acaba (com `FINAL`, o endereço final no lugar do texto).
const SCRIPT: &str = r#"(() => {
  const r = {
    host: location.host,
    json: document.readyState === 'complete' && document.contentType.includes('json'),
    challenge: !!(window._cf_chl_opt || document.querySelector('#challenge-form')),
    reply: null,
  };
  const id = ID;
  if (id === null) return r;
  // Um lugar por consulta: a resposta atrasada de uma consulta vencida não pisa na seguinte.
  const all = (window.__pcgw = window.__pcgw || {});
  const slot = all[id];
  if (slot) {
    if (slot.done) { r.reply = slot; delete all[id]; }
  } else if (r.json) {
    all[id] = { done: false };
    fetch(URL, { credentials: 'same-origin' })
      .then(async f => { all[id] = { done: true, status: f.status, body: FINAL ? f.url : await f.text() }; })
      .catch(e => { all[id] = { done: true, status: 0, body: String(e) }; });
  }
  return r;
})()"#;

/// O buscador do núcleo (`Core::set_pcgw_fetch`): uma consulta por vez, uma por segundo.
pub struct WebviewFetch {
    app: AppHandle,
    /// Fim da última consulta; o lock é a fila.
    last: Mutex<Option<Instant>>,
    /// Conta as consultas (no começo de cada uma); quem fecha a janela parada confere se nenhuma veio depois.
    generation: Arc<AtomicU64>,
}

impl WebviewFetch {
    pub fn new(app: AppHandle) -> Self {
        Self { app, last: Mutex::new(None), generation: Arc::new(AtomicU64::new(0)) }
    }

    /// Uma consulta na fila: o texto da resposta (ou o endereço final, com `final_url`).
    async fn request(&self, url: &str, final_url: bool) -> Result<String, PcgwError> {
        let mut last = self.last.lock().await;
        if let Some(wait) = last.and_then(|t| PACE.checked_sub(t.elapsed())) {
            tokio::time::sleep(wait).await;
        }
        let id = self.generation.fetch_add(1, Ordering::Relaxed) + 1;
        let result = self.run(url, id, final_url).await;
        *last = Some(Instant::now());
        self.close_when_idle(id);
        result
    }

    async fn run(&self, url: &str, id: u64, final_url: bool) -> Result<String, PcgwError> {
        if !url.starts_with(SITE) {
            return Err(PcgwError::Failed(format!("fora do wiki: {url}")));
        }
        let win = window(&self.app).map_err(PcgwError::Failed)?;
        let script = SCRIPT
            .replace("ID", &id.to_string())
            .replace("FINAL", if final_url { "true" } else { "false" })
            .replace("URL", &serde_json::to_string(url).unwrap_or_default());
        let start = Instant::now();
        let (mut challenge, mut reloaded) = (false, false);
        while start.elapsed() < DEADLINE {
            let Some(s) = poll(&win, &script).await else {
                // Página trocando: o `ExecuteScript` devolve vazio.
                tokio::time::sleep(Duration::from_millis(300)).await;
                continue;
            };
            challenge = s["challenge"] == true;
            if s["host"] != HOST {
                navigate(&win);
            } else if let Some(reply) = s.get("reply").filter(|r| !r.is_null()) {
                let status = reply["status"].as_u64().unwrap_or(0) as u16;
                // O `cf_clearance` venceu com a janela aberta: recarrega uma vez para o desafio rodar de novo.
                if matches!(status, 403 | 503) && !reloaded {
                    reloaded = true;
                    navigate(&win);
                } else {
                    return pcgw_page_reply(Some((status, reply["body"].as_str().unwrap_or("").to_string())));
                }
            }
            tokio::time::sleep(Duration::from_millis(300)).await;
        }
        // O desafio não passou sozinho no prazo: precisa da pessoa.
        if challenge { Err(PcgwError::Verify) } else { pcgw_page_reply(None) }
    }

    /// Fecha a janela depois de `IDLE` sem consulta, se ninguém a estiver usando na tela.
    fn close_when_idle(&self, id: u64) {
        let (app, generation) = (self.app.clone(), self.generation.clone());
        tauri::async_runtime::spawn(async move {
            tokio::time::sleep(IDLE).await;
            if generation.load(Ordering::Relaxed) != id {
                return;
            }
            if let Some(w) = app.get_webview_window(LABEL)
                && !w.is_visible().unwrap_or(true)
            {
                let _ = w.close();
            }
        });
    }
}

#[async_trait]
impl PcgwFetch for WebviewFetch {
    async fn get_json(&self, url: &str) -> Result<Value, PcgwError> {
        let body = self.request(url, false).await?;
        serde_json::from_str(&body).map_err(|e| {
            PcgwError::Failed(format!("parse: {e}: {}", body.chars().take(200).collect::<String>()))
        })
    }

    async fn final_url(&self, url: &str) -> Result<String, PcgwError> {
        self.request(url, true).await
    }
}

/// A janela `pcgw`, escondida; criada na primeira consulta e reaproveitada.
fn window(app: &AppHandle) -> Result<WebviewWindow, String> {
    if let Some(w) = app.get_webview_window(LABEL) {
        return Ok(w);
    }
    let url = HOME.parse().map_err(|e| format!("{e}"))?;
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(url))
        .title("PCGamingWiki")
        .inner_size(480.0, 640.0)
        .center()
        .visible(false)
        .focused(false)
        .skip_taskbar(true)
        .build()
        .map_err(|e| e.to_string())
}

fn navigate(win: &WebviewWindow) {
    if let Ok(url) = HOME.parse() {
        let _ = win.navigate(url);
    }
}

/// Roda o script na página e devolve o resultado. `None`: a página estava trocando ou não respondeu em 5 s.
async fn poll(win: &WebviewWindow, script: &str) -> Option<Value> {
    let (tx, rx) = oneshot::channel();
    let tx = StdMutex::new(Some(tx));
    win.eval_with_callback(script, move |s| {
        if let Some(tx) = tx.lock().unwrap_or_else(|e| e.into_inner()).take() {
            let _ = tx.send(s);
        }
    })
    .ok()?;
    let s = tokio::time::timeout(Duration::from_secs(5), rx).await.ok()?.ok()?;
    serde_json::from_str(&s).ok().filter(|v: &Value| v.is_object())
}

/// O botão Verificar: mostra a janela para a pessoa passar pela verificação; quando a API aparece, esconde a
/// janela e consulta de novo. `false` se a pessoa fechou a janela ou o tempo acabou.
#[tauri::command]
pub async fn pcgw_verify(app: AppHandle, state: State<'_, AppState>, id: i64) -> Result<bool, ()> {
    let win = match window(&app) {
        Ok(w) => w,
        Err(e) => {
            tracing::warn!(error = %e, "PCGamingWiki: a janela de verificação não abriu");
            return Ok(false);
        }
    };
    let _ = win.center();
    let _ = win.show();
    let _ = win.set_focus();
    let script = SCRIPT.replace("ID", "null");
    let start = Instant::now();
    loop {
        tokio::time::sleep(Duration::from_secs(1)).await;
        // Fechou no X: desistiu.
        let Some(win) = app.get_webview_window(LABEL) else { return Ok(false) };
        if start.elapsed() > VERIFY_LIMIT {
            let _ = win.hide();
            return Ok(false);
        }
        let Some(s) = poll(&win, &script).await else { continue };
        if s["host"] != HOST {
            navigate(&win);
        } else if s["json"] == true {
            let _ = win.hide();
            break;
        }
    }
    Ok(state.core.refresh_pcgw(id, true).await)
}
