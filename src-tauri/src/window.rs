//! Fechar a janela principal: a decisão (pura, testável sem janela) e os efeitos.

use tauri::{AppHandle, Emitter, Manager};

use crate::state::AppState;
use crate::tray;

/// Configuração do X da janela: `ask` (padrão), `tray` ou `quit`.
pub const ON_CLOSE_KEY: &str = "window.on_close";

/// Evento para a interface abrir o diálogo "fechar ou ir para a bandeja".
pub const CLOSE_REQUESTED_EVENT: &str = "close-requested";

/// Valor de `window.on_close`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OnClose {
    Ask,
    Tray,
    Quit,
}

impl OnClose {
    /// Ausente ou desconhecido vale `Ask`.
    pub fn parse(value: Option<&str>) -> OnClose {
        match value {
            Some("tray") => OnClose::Tray,
            Some("quit") => OnClose::Quit,
            _ => OnClose::Ask,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            OnClose::Ask => "ask",
            OnClose::Tray => "tray",
            OnClose::Quit => "quit",
        }
    }
}

/// O que fazer com um pedido de fechar a janela.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CloseAction {
    /// Esconde a janela; o launcher fica na bandeja.
    Hide,
    /// Pergunta à usuária (diálogo da interface).
    Ask,
    /// Sai do launcher.
    Quit,
}

/// Com um jogo acompanhado (esperando abrir ou em sessão), fechar sempre vai para a bandeja,
/// porque a contagem do tempo de jogo precisa do launcher vivo (spec §6). Fora disso vale a
/// configuração.
pub fn close_action(setting: OnClose, in_session: bool) -> CloseAction {
    if in_session {
        return CloseAction::Hide;
    }
    match setting {
        OnClose::Ask => CloseAction::Ask,
        OnClose::Tray => CloseAction::Hide,
        OnClose::Quit => CloseAction::Quit,
    }
}

/// Lê a configuração e o estado das sessões. Sem o estado (antes do setup), `None`: deixa fechar.
pub fn decide(app: &AppHandle) -> Option<CloseAction> {
    let state = app.try_state::<AppState>()?;
    let setting = state.core.get_setting(ON_CLOSE_KEY).ok().flatten();
    Some(close_action(
        OnClose::parse(setting.as_deref()),
        state.core.has_active_session(),
    ))
}

/// Executa a decisão. `Ask` avisa a interface, que abre o diálogo.
pub fn apply(app: &AppHandle, action: CloseAction) {
    match action {
        CloseAction::Hide => tray::hide_by_user(app),
        CloseAction::Ask => {
            // Minimizada, a janela esconderia o diálogo e o X pareceria não responder.
            tray::show_main(app);
            if let Err(e) = app.emit(CLOSE_REQUESTED_EVENT, ()) {
                tracing::warn!("emitting {CLOSE_REQUESTED_EVENT} failed: {e}");
            }
        }
        CloseAction::Quit => {
            crate::social::save_friends_if_open(app);
            app.exit(0)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_defaults_to_ask() {
        assert_eq!(OnClose::parse(None), OnClose::Ask);
        assert_eq!(OnClose::parse(Some("")), OnClose::Ask);
        assert_eq!(OnClose::parse(Some("ask")), OnClose::Ask);
        assert_eq!(OnClose::parse(Some("talvez")), OnClose::Ask);
        assert_eq!(OnClose::parse(Some("tray")), OnClose::Tray);
        assert_eq!(OnClose::parse(Some("quit")), OnClose::Quit);
    }

    #[test]
    fn values_round_trip() {
        for v in [OnClose::Ask, OnClose::Tray, OnClose::Quit] {
            assert_eq!(OnClose::parse(Some(v.as_str())), v);
        }
    }

    #[test]
    fn outside_a_session_the_setting_decides() {
        assert_eq!(close_action(OnClose::Ask, false), CloseAction::Ask);
        assert_eq!(close_action(OnClose::Tray, false), CloseAction::Hide);
        assert_eq!(close_action(OnClose::Quit, false), CloseAction::Quit);
    }

    #[test]
    fn during_a_session_always_goes_to_the_tray() {
        for v in [OnClose::Ask, OnClose::Tray, OnClose::Quit] {
            assert_eq!(close_action(v, true), CloseAction::Hide);
        }
    }
}
