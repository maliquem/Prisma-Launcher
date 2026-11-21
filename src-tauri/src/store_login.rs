//! Login da Epic e da GOG numa janela do Prisma: a página da loja abre aqui, a pessoa digita a senha lá (o
//! Prisma nunca vê), e o código que a loja devolve no fim é capturado na navegação e trocado pela sessão.

use std::sync::mpsc;
use std::sync::{Arc, Mutex};

use launcher_core::sources::SourceId;
use launcher_core::stores::{StoreStatus, epic, gog};
use serde_json::json;
use tauri::{AppHandle, State, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent};

use crate::error::CommandError;
use crate::state::AppState;

const LABEL: &str = "store-login";
/// Endereço falso que o script da Epic usa para entregar o código: nunca chega à rede (a navegação é cancelada).
const EPIC_HANDOFF_HOST: &str = "prisma.invalid";

/// No fim do login a Epic mostra `{"authorizationCode":"..."}` numa página sem interface; o script lê e navega.
const EPIC_SCRIPT: &str = r#"
document.addEventListener("DOMContentLoaded", function () {
  if (!location.href.startsWith("https://www.epicgames.com/id/api/redirect")) return;
  try {
    var code = JSON.parse(document.body.innerText).authorizationCode;
    if (code) location.href = "https://prisma.invalid/epic?code=" + encodeURIComponent(code);
  } catch (e) {}
});
"#;

/// O código de login que esta navegação carrega, se carregar.
fn code_from(store: SourceId, url: &Url) -> Option<String> {
    let host = url.host_str()?;
    let wanted = match store {
        SourceId::Gog => host == "embed.gog.com" && url.path() == "/on_login_success",
        SourceId::Epic => host == EPIC_HANDOFF_HOST,
        _ => false,
    };
    if !wanted {
        return None;
    }
    url.query_pairs().find(|(k, _)| k == "code").map(|(_, v)| v.into_owned()).filter(|c| !c.is_empty())
}

fn err(code: &str, message: impl ToString) -> CommandError {
    CommandError { code: code.into(), params: json!({ "message": message.to_string() }) }
}

/// Abre a janela de login e espera. `None` = a pessoa fechou a janela sem entrar.
#[tauri::command]
pub async fn store_login(
    app: AppHandle,
    state: State<'_, AppState>,
    store: SourceId,
) -> Result<Option<StoreStatus>, CommandError> {
    let (url, script) = match store {
        SourceId::Gog => (gog::login_url(), None),
        SourceId::Epic => (epic::login_url(), Some(EPIC_SCRIPT)),
        _ => return Err(err("invalid_argument", "store has no login window")),
    };
    let url: Url = url.parse().map_err(|e| err("io", e))?;
    let (tx, rx) = mpsc::channel::<String>();
    // Quem gasta o remetente primeiro (código ou janela fechada) decide; o outro não faz nada.
    let slot = Arc::new(Mutex::new(Some(tx)));

    let nav_slot = slot.clone();
    let mut builder = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::External(url))
        .title(match store {
            SourceId::Gog => "GOG",
            _ => "Epic Games",
        })
        .inner_size(520.0, 760.0)
        .center()
        // Sem cookies guardados: cada login começa limpo, e "Sair" não deixa a conta aberta na janela.
        .incognito(true)
        .on_navigation(move |u| match code_from(store, u) {
            Some(code) => {
                if let Some(tx) = nav_slot.lock().ok().and_then(|mut s| s.take()) {
                    let _ = tx.send(code);
                }
                false
            }
            None => true,
        });
    if let Some(js) = script {
        builder = builder.initialization_script(js);
    }
    let win = builder.build().map_err(|e| err("io", e))?;
    let close_slot = slot;
    win.on_window_event(move |ev| {
        if matches!(ev, WindowEvent::Destroyed) {
            // Solta o remetente: a espera abaixo termina sem código.
            let _ = close_slot.lock().map(|mut s| s.take());
        }
    });

    let code = tauri::async_runtime::spawn_blocking(move || rx.recv().ok())
        .await
        .map_err(|e| err("io", e))?;
    let _ = win.close();
    let Some(code) = code else { return Ok(None) };

    let status = state.core.store_login(store, &code).await?;
    // Primeira rodada com a conta nova; os jogos aparecem sozinhos (eventos `stores*` e `libraryChanged`).
    let core = state.core.clone();
    tauri::async_runtime::spawn(async move {
        if core.refresh_stores().await > 0 {
            core.process_metadata().await;
        }
    });
    Ok(Some(status))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(s: &str) -> Url {
        s.parse().unwrap()
    }

    #[test]
    fn gog_code_comes_from_the_login_success_page_only() {
        let ok = url("https://embed.gog.com/on_login_success?origin=client&code=ABC123");
        assert_eq!(code_from(SourceId::Gog, &ok).as_deref(), Some("ABC123"));
        assert_eq!(code_from(SourceId::Gog, &url("https://embed.gog.com/on_login_success?origin=client")), None);
        assert_eq!(code_from(SourceId::Gog, &url("https://evil.test/on_login_success?code=X")), None);
        assert_eq!(code_from(SourceId::Gog, &url("https://auth.gog.com/login?code=X")), None);
        assert_eq!(code_from(SourceId::Epic, &ok), None);
    }

    #[test]
    fn epic_code_comes_from_the_handoff_address_only() {
        assert_eq!(code_from(SourceId::Epic, &url("https://prisma.invalid/epic?code=a%2Bb")).as_deref(), Some("a+b"));
        assert_eq!(code_from(SourceId::Epic, &url("https://prisma.invalid/epic?code=")), None);
        assert_eq!(code_from(SourceId::Epic, &url("https://www.epicgames.com/epic?code=X")), None);
        assert_eq!(code_from(SourceId::Steam, &url("https://prisma.invalid/epic?code=X")), None);
    }
}
