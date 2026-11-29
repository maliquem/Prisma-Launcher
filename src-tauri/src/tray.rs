use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use launcher_core::Core;
use tauri::menu::{CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::image::Image;
use tauri::{AppHandle, Emitter, Manager, Wry};

use crate::state::AppState;

pub(crate) const MAIN_WINDOW: &str = "main";
const TRAY_ID: &str = "main";

/// Mostra a janela e a traz à frente. Ela deixa de estar na bandeja por causa do lançamento.
pub fn show_main(app: &AppHandle) {
    clear_return_mark(app);
    if let Some(w) = app.get_webview_window(MAIN_WINDOW) {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

pub fn hide_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(MAIN_WINDOW) {
        let _ = w.hide();
    }
}

/// Esconde ao abrir um jogo e marca que a janela volta quando a sessão acabar.
/// Jogo aberto com a janela já escondida (menu da bandeja, atalho): ela não volta sozinha.
pub fn hide_for_launch(app: &AppHandle) {
    let visible = app.get_webview_window(MAIN_WINDOW).is_some_and(|w| w.is_visible().unwrap_or(true));
    if !visible {
        return;
    }
    hide_main(app);
    if let Some(state) = app.try_state::<AppState>() {
        state.return_mark.set_by_launch();
    }
}

/// Esconde por escolha da usuária (o X ou o diálogo): no fim do jogo a janela não volta sozinha.
pub fn hide_by_user(app: &AppHandle) {
    clear_return_mark(app);
    hide_main(app);
}

fn clear_return_mark(app: &AppHandle) {
    if let Some(state) = app.try_state::<AppState>() {
        state.return_mark.clear();
    }
}

/// Um jogo da biblioteca, no que o submenu dos recentes precisa.
struct Played {
    id: i64,
    name: String,
    installed: bool,
    hidden: bool,
    last_played: Option<i64>,
}

/// O menu como dados: dá para testar e comparar sem janela.
#[derive(Debug, PartialEq)]
enum Node {
    Item { id: String, label: String },
    Check { id: String, label: String, checked: bool },
    /// Sem itens, aparece apagado.
    Sub { label: String, items: Vec<Node> },
    Separator,
}

/// `social`: o status gravado, ou `None` com o Social desligado (o submenu some).
fn menu_nodes(portuguese: bool, mut games: Vec<Played>, social: Option<&str>) -> Vec<Node> {
    let text = |pt: &str, en: &str| if portuguese { pt } else { en }.to_string();
    let item = |id: &str, pt: &str, en: &str| Node::Item { id: id.into(), label: text(pt, en) };
    // A mesma regra dos recentes da interface: instalados, não ocultos e já jogados.
    games.retain(|g| g.installed && !g.hidden && g.last_played.is_some());
    games.sort_by_key(|g| std::cmp::Reverse(g.last_played));
    let recent = games
        .into_iter()
        .take(5)
        // No menu do Windows um `&` sozinho vira sublinhado.
        .map(|g| Node::Item { id: format!("play:{}", g.id), label: g.name.replace('&', "&&") })
        .collect();
    let mut nodes = vec![
        item("open", "Abrir", "Open"),
        item("fullscreen", "Tela cheia", "Full screen"),
        Node::Sub { label: text("Jogos recentes", "Recent games"), items: recent },
    ];
    if let Some(saved) = social {
        let current = if ["away", "busy", "invisible"].contains(&saved) { saved } else { "online" };
        let items = [
            ("online", "Online", "Online"),
            ("away", "Ausente", "Away"),
            ("busy", "Ocupado", "Busy"),
            ("invisible", "Invisível", "Invisible"),
        ]
        .into_iter()
        // "Ocupado" só aparece quando é o atual, para o menu sempre marcar um.
        .filter(|(status, ..)| *status != "busy" || current == "busy")
        .map(|(status, pt, en)| Node::Check {
            id: format!("status:{status}"),
            label: text(pt, en),
            checked: status == current,
        })
        .collect();
        nodes.push(Node::Sub { label: text("Status no Social", "Social status"), items });
    }
    nodes.extend([
        item("settings", "Configurações", "Settings"),
        Node::Separator,
        item("quit", "Sair", "Quit"),
    ]);
    nodes
}

// shortcut: lê a biblioteca inteira a cada mudança e a cada hover no ícone; consulta própria se pesar.
fn read_nodes(core: &Core) -> Vec<Node> {
    let setting = |key: &str| core.get_setting(key).ok().flatten();
    let games = core
        .list_games()
        .inspect_err(|e| tracing::warn!("menu da bandeja: jogos: {e}"))
        .unwrap_or_default()
        .into_iter()
        .map(|s| Played {
            id: s.game.id,
            name: s.game.name,
            installed: s.game.installed,
            hidden: s.game.hidden,
            last_played: s.game.last_played,
        })
        .collect();
    let social = (setting("social.enabled").as_deref() == Some("1"))
        .then(|| setting("social.status").unwrap_or_default());
    menu_nodes(core.is_portuguese(), games, social.as_deref())
}

fn build_item(app: &AppHandle, node: &Node) -> tauri::Result<Box<dyn IsMenuItem<Wry>>> {
    Ok(match node {
        Node::Item { id, label } => Box::new(MenuItem::with_id(app, id, label, true, None::<&str>)?),
        Node::Check { id, label, checked } => {
            Box::new(CheckMenuItem::with_id(app, id, label, true, *checked, None::<&str>)?)
        }
        Node::Sub { label, items } => {
            let built = build_items(app, items)?;
            let refs: Vec<_> = built.iter().map(|i| i.as_ref()).collect();
            Box::new(Submenu::with_items(app, label, !refs.is_empty(), &refs)?)
        }
        Node::Separator => Box::new(PredefinedMenuItem::separator(app)?),
    })
}

fn build_items(app: &AppHandle, nodes: &[Node]) -> tauri::Result<Vec<Box<dyn IsMenuItem<Wry>>>> {
    nodes.iter().map(|n| build_item(app, n)).collect()
}

fn build_menu(app: &AppHandle, nodes: &[Node]) -> tauri::Result<Menu<Wry>> {
    let built = build_items(app, nodes)?;
    let refs: Vec<_> = built.iter().map(|i| i.as_ref()).collect();
    Menu::with_items(app, &refs)
}

/// Refaz o menu mesmo que nada tenha mudado: um clique num item marcável troca a marca sozinho.
static STALE: AtomicBool = AtomicBool::new(false);

/// Relê recentes, status e idioma e troca o menu se algo mudou. Roda fora da thread de quem
/// chama: pode vir do callback de eventos do núcleo, que não pode mexer na interface.
pub fn refresh(app: &AppHandle) {
    // Só threads de bloqueio pegam esta trava: `set_menu` espera a thread principal.
    static SHOWN: Mutex<Vec<Node>> = Mutex::new(Vec::new());
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let (Some(state), Some(tray)) = (app.try_state::<AppState>(), app.tray_by_id(TRAY_ID)) else {
            return;
        };
        let mut shown = SHOWN.lock().unwrap_or_else(|e| e.into_inner());
        let nodes = read_nodes(&state.core);
        if !STALE.swap(false, Ordering::SeqCst) && *shown == nodes {
            return;
        }
        match build_menu(&app, &nodes).and_then(|menu| tray.set_menu(Some(menu))) {
            Ok(()) => *shown = nodes,
            Err(e) => tracing::warn!("menu da bandeja: {e}"),
        }
    });
}

fn on_menu(app: &AppHandle, id: &str) {
    match id {
        "open" => show_main(app),
        "fullscreen" => {
            show_main(app);
            let _ = app.emit("enter-fullscreen", ());
        }
        "settings" => {
            show_main(app);
            let _ = app.emit("tray-settings", ());
        }
        "quit" => {
            crate::social::save_friends_if_open(app);
            app.exit(0)
        }
        _ => {
            // A interface abre o jogo pelo mesmo caminho do botão Jogar (loja, disco, erro).
            if let Some(game) = id.strip_prefix("play:").and_then(|v| v.parse::<i64>().ok()) {
                let _ = app.emit("tray-play", game);
            } else if let Some(status) = id.strip_prefix("status:") {
                STALE.store(true, Ordering::SeqCst);
                crate::social::set_status_from_tray(app, status);
            }
        }
    }
}

/// Ícone da bandeja e o menu do botão direito; clique esquerdo abre a janela. Nasce com o menu
/// sem dados; `refresh` o completa quando o estado do app existe.
pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let first = menu_nodes(launcher_core::sys::locale::is_portuguese(), Vec::new(), None);
    let menu = build_menu(app, &first)?;
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Prisma Launcher")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| on_menu(app, event.id.as_ref()))
        .on_tray_icon_event(|tray, event| match event {
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } => show_main(tray.app_handle()),
            // O mouse chega no ícone antes do clique: pega o que mudou sem aviso (ocultar, remover).
            TrayIconEvent::Enter { .. } => refresh(tray.app_handle()),
            _ => {}
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

/// Chave da paleta (src/data/theme.ts); cada cor da Gema troca o ícone da janela e da bandeja.
pub const PALETTE_KEY: &str = "ui.palette";

/// Ícone da paleta: a Gema daquela cor (src-tauri/icons/cores, de res/cores). Prisma, personalizada e
/// valor desconhecido ficam com o do executável (a Gema de seis cores). As paletas antigas seguem
/// `LEGACY_PALETTES` de theme.ts.
fn palette_icon(palette: &str) -> Option<Image<'static>> {
    Some(match palette {
        "vermelho" => tauri::include_image!("icons/cores/vermelho.png"),
        "laranja" => tauri::include_image!("icons/cores/laranja.png"),
        "amarelo" => tauri::include_image!("icons/cores/amarelo.png"),
        "verde" | "floresta" => tauri::include_image!("icons/cores/verde.png"),
        "azul" | "lagoa" => tauri::include_image!("icons/cores/azul.png"),
        "roxo" | "violeta" => tauri::include_image!("icons/cores/roxo.png"),
        _ => return None,
    })
}

/// Põe na bandeja e em todas as janelas abertas o ícone da paleta.
pub fn apply_palette_icon(app: &AppHandle, palette: &str) {
    let Some(icon) = palette_icon(palette).or_else(|| app.default_window_icon().cloned()) else {
        return;
    };
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_icon(Some(icon.clone()));
    }
    for w in app.webview_windows().values() {
        let _ = w.set_icon(icon.clone());
    }
}

/// O mesmo com a paleta gravada no núcleo; para janelas que nascem depois (amigos, login de site).
pub fn apply_saved_palette_icon(app: &AppHandle) {
    let palette = app.try_state::<AppState>().and_then(|s| s.core.get_setting(PALETTE_KEY).ok().flatten());
    apply_palette_icon(app, palette.as_deref().unwrap_or_default());
}

#[cfg(test)]
mod menu_tests {
    use super::*;

    fn game(id: i64, name: &str, last_played: Option<i64>) -> Played {
        Played { id, name: name.into(), installed: true, hidden: false, last_played }
    }

    fn sub<'a>(nodes: &'a [Node], name: &str) -> Option<&'a [Node]> {
        nodes.iter().find_map(|n| match n {
            Node::Sub { label, items } if label == name => Some(items.as_slice()),
            _ => None,
        })
    }

    fn ids(nodes: &[Node]) -> Vec<&str> {
        nodes
            .iter()
            .filter_map(|n| match n {
                Node::Item { id, .. } | Node::Check { id, .. } => Some(id.as_str()),
                _ => None,
            })
            .collect()
    }

    fn checked(nodes: &[Node]) -> Vec<&str> {
        nodes
            .iter()
            .filter_map(|n| match n {
                Node::Check { id, checked: true, .. } => Some(id.as_str()),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn recent_games_are_the_last_five_playable_ones() {
        let mut games: Vec<_> = (1..=7).map(|i| game(i, "Jogo", Some(i * 10))).collect();
        games[6].hidden = true;
        games[5].installed = false;
        games.push(game(8, "Nunca jogado", None));
        games.push(game(9, "Ratchet & Clank", Some(1000)));
        let nodes = menu_nodes(true, games, None);
        let recent = sub(&nodes, "Jogos recentes").unwrap();
        assert_eq!(ids(recent), ["play:9", "play:5", "play:4", "play:3", "play:2"]);
        assert!(matches!(&recent[0], Node::Item { label, .. } if label == "Ratchet && Clank"));
        let empty = menu_nodes(false, Vec::new(), None);
        assert_eq!(sub(&empty, "Recent games"), Some(&[] as &[Node]));
    }

    #[test]
    fn status_marks_the_current_one() {
        let nodes = menu_nodes(true, Vec::new(), Some("away"));
        let status = sub(&nodes, "Status no Social").unwrap();
        assert_eq!(ids(status), ["status:online", "status:away", "status:invisible"]);
        assert_eq!(checked(status), ["status:away"]);
        // Nunca escolhido: online. "Ocupado" entra só quando é o atual.
        let unset = menu_nodes(false, Vec::new(), Some(""));
        assert_eq!(checked(sub(&unset, "Social status").unwrap()), ["status:online"]);
        let busy = menu_nodes(false, Vec::new(), Some("busy"));
        assert_eq!(checked(sub(&busy, "Social status").unwrap()), ["status:busy"]);
    }

    #[test]
    fn social_off_hides_the_status() {
        let nodes = menu_nodes(true, Vec::new(), None);
        assert!(sub(&nodes, "Status no Social").is_none());
        assert_eq!(ids(&nodes), ["open", "fullscreen", "settings", "quit"]);
    }
}

#[cfg(test)]
mod palette_tests {
    use super::palette_icon;

    #[test]
    fn cada_cor_tem_icone_e_as_antigas_seguem_theme_ts() {
        for p in ["vermelho", "laranja", "amarelo", "verde", "azul", "roxo"] {
            assert!(palette_icon(p).is_some(), "{p}");
        }
        for (old, new) in [("violeta", "roxo"), ("lagoa", "azul"), ("floresta", "verde")] {
            assert_eq!(palette_icon(old).map(|i| i.rgba().to_vec()), palette_icon(new).map(|i| i.rgba().to_vec()));
        }
        for p in ["prisma", "custom", "", "nada"] {
            assert!(palette_icon(p).is_none(), "{p}");
        }
    }
}
