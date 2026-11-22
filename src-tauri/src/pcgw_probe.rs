//! Fase 0 do plano `docs/superpowers/plans/2026-11-22-pcgw-webview.md`, só na build de depuração: abre a API do
//! PCGamingWiki numa janela WebView2 escondida e testa os dois jeitos de trazer a resposta de volta ao Rust
//! (comando liberado ao site por uma capacidade `remote` e `ExecuteScript`). Nunca clica nem resolve a
//! verificação: se ela aparecer, `pcgw_probe_show` mostra a janela e quem clica é a pessoa.

use std::sync::Mutex;
use std::time::Duration;

use serde_json::{Value, json};
use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Wry};
use tokio::sync::oneshot;

const LABEL: &str = "pcgw";
const SITE: &str = "https://www.pcgamingwiki.com/";
const API: &str = "https://www.pcgamingwiki.com/w/api.php?action=query&meta=siteinfo&format=json";
const CHALLENGE: &str = "Just a moment...";

/// Caminho `ExecuteScript`: o resultado do script volta direto; XHR síncrono porque uma Promise não seria esperada.
const SCRIPT_SYNC: &str = r#"(() => {
  const r = { title: document.title, body: (document.body ? document.body.innerText : '').slice(0, 200) };
  r.tauri = typeof window.__TAURI_INTERNALS__;
  try {
    const x = new XMLHttpRequest();
    x.open('GET', '/w/api.php?action=query&meta=siteinfo&format=json', false);
    x.send();
    r.status = x.status;
    r.api = x.responseText.slice(0, 200);
  } catch (e) { r.error = String(e); }
  return r;
})()"#;

/// Caminho `remote`: `fetch` na mesma origem e a resposta pelo único comando liberado ao site.
const SCRIPT_REMOTE: &str = r#"(async () => {
  const r = { title: document.title, body: (document.body ? document.body.innerText : '').slice(0, 200) };
  try {
    const f = await fetch('/w/api.php?action=query&meta=siteinfo&format=json');
    r.status = f.status;
    r.api = (await f.text()).slice(0, 200);
  } catch (e) { r.error = String(e); }
  await window.__TAURI_INTERNALS__.invoke('plugin:pcgw|reply', { body: JSON.stringify(r) });
})()"#;

#[derive(Default)]
struct Probe {
    title: Mutex<String>,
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

/// A janela `pcgw` na API, escondida; criada uma vez e reaproveitada sem recarregar: o mesmo título não gera
/// evento de novo, e depois do clique o próprio Cloudflare recarrega a página.
fn window(app: &AppHandle) -> Result<WebviewWindow, String> {
    if let Some(w) = app.get_webview_window(LABEL) {
        return Ok(w);
    }
    *app.state::<Probe>().title.lock().unwrap() = String::new();
    let url = API.parse().map_err(|e| format!("{e}"))?;
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(url))
        .title("Verificação do PCGamingWiki")
        .inner_size(480.0, 640.0)
        .center()
        .visible(false)
        .on_document_title_changed(|w, t| *w.state::<Probe>().title.lock().unwrap() = t)
        .build()
        .map_err(|e| e.to_string())
}

fn has_clearance(w: &WebviewWindow) -> bool {
    let Ok(url) = SITE.parse() else { return false };
    w.cookies_for_url(url).is_ok_and(|c| c.iter().any(|c| c.name() == "cf_clearance"))
}

async fn wait(rx: oneshot::Receiver<String>) -> Value {
    match tokio::time::timeout(Duration::from_secs(10), rx).await {
        Ok(Ok(s)) => serde_json::from_str(&s).unwrap_or(Value::String(s)),
        _ => Value::String("sem resposta em 10 s".into()),
    }
}

/// `await __TAURI_INTERNALS__.invoke('pcgw_probe')` no console da janela principal.
#[tauri::command]
pub async fn pcgw_probe(app: AppHandle) -> Result<Value, String> {
    // Antes de navegar, pela principal (mesmo perfil): o cookie veio de uma abertura anterior?
    let before = app.get_webview_window(crate::tray::MAIN_WINDOW).is_some_and(|w| has_clearance(&w));
    let win = window(&app)?;
    let probe = app.state::<Probe>();
    let mut secs = 0.0;
    // Título vazio: a página ainda nem carregou.
    while secs < 20.0 {
        let t = probe.title.lock().unwrap().clone();
        if !t.is_empty() && t != CHALLENGE {
            break;
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
        secs += 0.5;
    }
    let title = probe.title.lock().unwrap().clone();

    let (tx, rx) = oneshot::channel();
    let tx = Mutex::new(Some(tx));
    win.eval_with_callback(SCRIPT_SYNC, move |s| {
        if let Some(tx) = tx.lock().unwrap().take() {
            let _ = tx.send(s);
        }
    })
    .map_err(|e| e.to_string())?;
    let execute_script = wait(rx).await;

    let (tx, rx) = oneshot::channel();
    *probe.reply.lock().unwrap() = Some(tx);
    win.eval(SCRIPT_REMOTE).map_err(|e| e.to_string())?;
    let remote = wait(rx).await;

    Ok(json!({
        "title": title,
        "passed": !title.is_empty() && title != CHALLENGE,
        "seconds": secs,
        "cf_clearance_before": before,
        "cf_clearance": has_clearance(&win),
        "execute_script": execute_script,
        "remote": remote,
    }))
}

/// Mostra a janela para a pessoa clicar na caixa, quando o Cloudflare pedir.
#[tauri::command]
pub async fn pcgw_probe_show(app: AppHandle) -> Result<(), String> {
    let win = match app.get_webview_window(LABEL) {
        Some(w) => w,
        None => window(&app)?,
    };
    win.center().map_err(|e| e.to_string())?;
    win.show().map_err(|e| e.to_string())?;
    win.set_focus().map_err(|e| e.to_string())
}
