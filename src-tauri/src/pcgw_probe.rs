//! Fase 0 do plano `docs/superpowers/plans/2026-11-22-pcgw-webview.md`, só na build de depuração: abre a API do
//! PCGamingWiki numa janela WebView2 escondida e testa os dois jeitos de trazer a resposta de volta ao Rust
//! (`ExecuteScript` e comando liberado ao site por uma capacidade `remote`). Nunca clica nem resolve a
//! verificação: se ela aparecer, `pcgw_probe_show` mostra a janela e quem clica é a pessoa.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Wry};
use tokio::sync::oneshot;

const LABEL: &str = "pcgw";
const SITE: &str = "https://www.pcgamingwiki.com/";
const API: &str = "https://www.pcgamingwiki.com/w/api.php?action=query&meta=siteinfo&format=json";
const DEADLINE: Duration = Duration::from_secs(20);

/// Caminho `ExecuteScript`, chamado a cada segundo. O `ExecuteScript` não espera Promise: o script devolve o estado
/// da página e o resultado do `fetch` anterior (guardado em `window.__pcgw`) e dispara o próximo quando o
/// anterior terminou. "Passou" é a API responder 200 com JSON; o título vem traduzido e não serve.
const SCRIPT_POLL: &str = r#"(() => {
  const prev = window.__pcgw;
  const r = {
    title: document.title,
    body: (document.body ? document.body.innerText : '').slice(0, 200),
    challenge: !!(window._cf_chl_opt || document.querySelector('#challenge-form')),
    turnstile: !!(window.turnstile || document.querySelector('iframe[src*="challenges.cloudflare.com"]')),
    tauri: typeof window.__TAURI_INTERNALS__,
    fetch: prev && prev.done ? prev : null,
  };
  // Durante o desafio, nada de fetch: só somaria 403 no meio da verificação.
  if ((!prev || prev.done) && !r.challenge) {
    window.__pcgw = { done: false };
    fetch('/w/api.php?action=query&meta=siteinfo&format=json')
      .then(async f => {
        const text = await f.text();
        let json = false;
        try { JSON.parse(text); json = true; } catch (_) {}
        window.__pcgw = { done: true, status: f.status, json, api: text.slice(0, 200) };
      })
      .catch(e => { window.__pcgw = { done: true, error: String(e) }; });
  }
  return r;
})()"#;

/// Caminho `remote`: `fetch` na mesma origem e a resposta pelo único comando liberado ao site.
const SCRIPT_REMOTE: &str = r#"(async () => {
  const r = { title: document.title };
  try {
    const f = await fetch('/w/api.php?action=query&meta=siteinfo&format=json');
    r.status = f.status;
    r.api = (await f.text()).slice(0, 200);
  } catch (e) { r.error = String(e); }
  await window.__TAURI_INTERNALS__.invoke('plugin:pcgw|reply', { body: JSON.stringify(r) });
})()"#;

#[derive(Default)]
struct Probe {
    reply: Mutex<Option<oneshot::Sender<String>>>,
}

/// O único comando que o site alcança (capacidade `capabilities/pcgw.json`).
#[tauri::command]
fn reply(body: String, probe: tauri::State<'_, Probe>) {
    if let Some(tx) = probe.reply.lock().unwrap().take() {
        let _ = tx.send(body);
    }
}

pub fn plugin() -> TauriPlugin<Wry> {
    tauri::plugin::Builder::new("pcgw")
        .invoke_handler(tauri::generate_handler![reply])
        .setup(|app, _| {
            app.manage(Probe::default());
            Ok(())
        })
        .build()
}

/// A janela `pcgw` na API, escondida; criada uma vez e reaproveitada sem recarregar (depois do clique, o próprio
/// Cloudflare recarrega a página).
fn window(app: &AppHandle) -> Result<WebviewWindow, String> {
    if let Some(w) = app.get_webview_window(LABEL) {
        return Ok(w);
    }
    let url = API.parse().map_err(|e| format!("{e}"))?;
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(url))
        .title("Verificação do PCGamingWiki")
        .inner_size(480.0, 640.0)
        .center()
        .visible(false)
        .build()
        .map_err(|e| e.to_string())
}

fn has_clearance(w: &WebviewWindow) -> bool {
    let Ok(url) = SITE.parse() else { return false };
    w.cookies_for_url(url).is_ok_and(|c| c.iter().any(|c| c.name() == "cf_clearance"))
}

async fn wait(rx: oneshot::Receiver<String>, secs: u64) -> Option<String> {
    tokio::time::timeout(Duration::from_secs(secs), rx).await.ok()?.ok()
}

/// Uma rodada do `SCRIPT_POLL`. `None`: a página estava trocando (o `ExecuteScript` devolve vazio) ou não respondeu.
async fn poll(win: &WebviewWindow) -> Option<Value> {
    let (tx, rx) = oneshot::channel();
    let tx = Mutex::new(Some(tx));
    win.eval_with_callback(SCRIPT_POLL, move |s| {
        if let Some(tx) = tx.lock().unwrap().take() {
            let _ = tx.send(s);
        }
    })
    .ok()?;
    serde_json::from_str(&wait(rx, 5).await?).ok()
}

/// `await __TAURI_INTERNALS__.invoke('pcgw_probe')` no console da janela principal.
#[tauri::command]
pub async fn pcgw_probe(app: AppHandle) -> Result<Value, String> {
    // Antes de abrir a janela, pela principal (mesmo perfil): o cookie veio de uma abertura anterior?
    let before = app.get_webview_window(crate::tray::MAIN_WINDOW).is_some_and(|w| has_clearance(&w));
    let win = window(&app)?;
    let start = Instant::now();
    let (mut last, mut passed_at) = (Value::Null, None);
    let (mut challenge, mut turnstile) = (false, false);
    while start.elapsed() < DEADLINE {
        tokio::time::sleep(Duration::from_secs(1)).await;
        let Some(r) = poll(&win).await else { continue };
        challenge |= r["challenge"] == true;
        turnstile |= r["turnstile"] == true;
        let ok = r["fetch"]["status"] == 200 && r["fetch"]["json"] == true;
        last = r;
        if ok {
            passed_at = Some(start.elapsed().as_secs_f32());
            break;
        }
    }

    let (tx, rx) = oneshot::channel();
    *app.state::<Probe>().reply.lock().unwrap() = Some(tx);
    win.eval(SCRIPT_REMOTE).map_err(|e| e.to_string())?;
    let remote = match wait(rx, 10).await {
        Some(s) => serde_json::from_str(&s).unwrap_or(Value::String(s)),
        None => Value::String("sem resposta em 10 s".into()),
    };

    Ok(json!({
        "passed": passed_at.is_some(),
        "seconds_to_200": passed_at,
        "challenge_seen": challenge,
        "turnstile_seen": turnstile,
        "cf_clearance_before": before,
        "cf_clearance": has_clearance(&win),
        "execute_script": last,
        "remote": remote,
    }))
}

/// Mostra a janela para a pessoa clicar na caixa, quando o Cloudflare pedir.
#[tauri::command]
pub async fn pcgw_probe_show(app: AppHandle) -> Result<(), String> {
    let win = window(&app)?;
    win.center().map_err(|e| e.to_string())?;
    win.show().map_err(|e| e.to_string())?;
    win.set_focus().map_err(|e| e.to_string())
}
