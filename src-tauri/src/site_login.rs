//! Janela de login de um site (How Long to Beat, Backloggd): a pessoa digita usuário e senha lá; o Prisma só
//! lê os cookies quando o site sai da página de login.

use std::future::Future;
use std::time::Duration;

use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};

/// A janela é fechada sozinha se ninguém entrar nesse tempo.
const TIMEOUT_SECS: u64 = 600;

pub struct Site<'a> {
    pub label: &'a str,
    pub title: &'a str,
    pub login_url: &'a str,
    /// Endereço cujos cookies valem para o site todo.
    pub site_url: &'a str,
    /// O site já mostra a pessoa como entrada (ex.: abriu a página da conta).
    pub ready: fn(&Url) -> bool,
}

/// Abre a janela e espera. `Ok(true)`: sessão guardada. `Ok(false)`: a pessoa fechou a janela, o tempo acabou
/// ou a janela já estava aberta (só ganha o foco). `Err`: o site mostrou a conta mas a sessão não foi aceita.
// Future dono dos dados (não `AsyncFn`): o comando do Tauri precisa de um future `Send` para qualquer tempo de vida.
pub async fn run<F, Fut>(app: &AppHandle, site: Site<'_>, save: F) -> Result<bool, String>
where
    F: Fn(Vec<(String, String)>) -> Fut,
    Fut: Future<Output = Result<(), String>> + Send,
{
    if let Some(w) = app.get_webview_window(site.label) {
        let _ = w.set_focus();
        return Ok(false);
    }
    let url = site.login_url.parse().map_err(|e| format!("{e}"))?;
    let cookies_url: Url = site.site_url.parse().map_err(|e| format!("{e}"))?;
    let win = WebviewWindowBuilder::new(app, site.label, WebviewUrl::External(url))
        .title(site.title)
        .inner_size(520.0, 760.0)
        .build()
        .map_err(|e| e.to_string())?;
    crate::tray::apply_saved_palette_icon(app);
    let mut last = String::new();
    // Cookies que já falharam: só tenta de novo quando mudam (a pessoa entrou de fato), sem fechar a janela
    // por contagem enquanto ela ainda navega pelo site.
    let mut failed: Option<Vec<(String, String)>> = None;
    for _ in 0..TIMEOUT_SECS / 2 {
        tokio::time::sleep(Duration::from_secs(2)).await;
        // Janela fechada pela pessoa: desistiu.
        let Ok(now) = win.url() else { return Ok(false) };
        // Só no próprio site: login pelo Google ou desafio de outro endereço ainda não é "entrou".
        if now.host_str() != cookies_url.host_str() || !(site.ready)(&now) {
            continue;
        }
        let Ok(cookies) = win.cookies_for_url(cookies_url.clone()) else { continue };
        let mut pairs: Vec<(String, String)> =
            cookies.iter().map(|c| (c.name().to_string(), c.value().to_string())).collect();
        pairs.sort();
        if failed.as_ref() == Some(&pairs) {
            continue;
        }
        match save(pairs.clone()).await {
            Ok(()) => {
                let _ = win.close();
                return Ok(true);
            }
            Err(e) => {
                tracing::warn!("{}: sessão do site não aceita: {e}", site.label);
                last = e;
                failed = Some(pairs);
            }
        }
    }
    let _ = win.close();
    if last.is_empty() { Ok(false) } else { Err(last) }
}
