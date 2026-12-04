use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Instant, SystemTime};

use launcher_core::Core;
use tauri::image::Image;
use tauri::menu::{CheckMenuItem, IconMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};

use crate::state::AppState;

pub(crate) const MAIN_WINDOW: &str = "main";
const TRAY_ID: &str = "main";
const MENU_ICON_PX: u32 = 32;
const MAX_RECENT: usize = 10;
const MAX_FAVORITES: usize = 20;
const MENU_ICON_CACHE_MAX: usize = 32;
const HOVER_THROTTLE_MS: u64 = 5_000;

type IconKey = (PathBuf, Option<SystemTime>, u64);
type IconRgba = (Vec<u8>, u32, u32);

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

/// Um jogo da biblioteca, no que o menu da bandeja precisa (recentes e favoritos).
struct Played {
    id: i64,
    name: String,
    installed: bool,
    hidden: bool,
    favorite: bool,
    last_played: Option<i64>,
    icon: Option<PathBuf>,
}

/// Um cliente de loja detectado neste PC para o submenu `Lojas`.
struct StoreItem {
    id: String,
    label: String,
}

/// O menu como dados: dá para testar e comparar sem janela.
#[derive(Debug, PartialEq)]
enum Node {
    /// Item de jogo recente com suporte a ícone (`IconMenuItem`).
    Icon { id: String, label: String, icon: Option<PathBuf> },
    Item { id: String, label: String },
    Check { id: String, label: String, checked: bool },
    /// Sem itens, aparece apagado.
    Sub { label: String, items: Vec<Node> },
    Separator,
}

/// No menu do Windows um `&` sozinho vira sublinhado.
fn escape_amp(s: &str) -> String {
    s.replace('&', "&&")
}

/// `social`: o status gravado, ou `None` com o Social desligado (o submenu some).
fn menu_nodes(
    portuguese: bool,
    fullscreen: bool,
    mut games: Vec<Played>,
    stores: Vec<StoreItem>,
    social: Option<&str>,
) -> Vec<Node> {
    let text = |pt: &str, en: &str| if portuguese { pt } else { en }.to_string();
    let item = |id: &str, pt: &str, en: &str| Node::Item { id: id.into(), label: text(pt, en) };

    let mut favs: Vec<_> = games.iter().filter(|g| !g.hidden && g.favorite).collect();
    favs.sort_by(|a, b| {
        a.name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
            .then_with(|| a.name.cmp(&b.name))
            .then_with(|| a.id.cmp(&b.id))
    });
    let favorites: Vec<Node> = favs
        .into_iter()
        .take(MAX_FAVORITES)
        .map(|g| Node::Item { id: format!("play:{}", g.id), label: escape_amp(&g.name) })
        .collect();

    // Recentes: instalados, não ocultos e já jogados, até 10 do mais recente ao mais antigo.
    games.retain(|g| g.installed && !g.hidden && g.last_played.is_some());
    games.sort_by_key(|g| std::cmp::Reverse(g.last_played));
    let mut nodes: Vec<Node> = games
        .into_iter()
        .take(MAX_RECENT)
        .map(|g| Node::Icon { id: format!("play:{}", g.id), label: escape_amp(&g.name), icon: g.icon })
        .collect();

    nodes.push(Node::Sub { label: text("Favoritos", "Favorites"), items: favorites });
    nodes.push(Node::Separator);
    nodes.push(item("open", "Abrir", "Open"));
    nodes.push(if fullscreen {
        item("fullscreen", "Sair da tela cheia", "Exit full screen")
    } else {
        item("fullscreen", "Tela cheia", "Full screen")
    });
    let store_items = stores
        .into_iter()
        .map(|s| Node::Item { id: format!("store:{}", s.id), label: escape_amp(&s.label) })
        .collect();
    nodes.push(Node::Sub { label: text("Lojas", "Stores"), items: store_items });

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

fn is_fullscreen(app: &AppHandle) -> bool {
    app.get_webview_window(MAIN_WINDOW)
        .and_then(|w| w.is_fullscreen().ok())
        .unwrap_or(false)
}

// shortcut: lê a biblioteca inteira a cada mudança e a cada hover no ícone; consulta própria se pesar.
fn read_nodes(app: &AppHandle, core: &Core) -> Vec<Node> {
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
            favorite: s.game.favorite,
            last_played: s.game.last_played,
            icon: s.icon_thumb,
        })
        .collect();
    let stores = core
        .store_clients()
        .into_iter()
        .map(|c| StoreItem { id: c.id.into(), label: c.name.into() })
        .collect();
    let social = (setting("social.enabled").as_deref() == Some("1"))
        .then(|| setting("social.status").unwrap_or_default());
    menu_nodes(core.is_portuguese(), is_fullscreen(app), games, stores, social.as_deref())
}

fn load_menu_icon_with(
    cache: &mut HashMap<IconKey, IconRgba>,
    path: &Path,
) -> Option<IconRgba> {
    let meta = std::fs::metadata(path).ok();
    let key = (
        path.to_path_buf(),
        meta.as_ref().and_then(|m| m.modified().ok()),
        meta.as_ref().map_or(0, |m| m.len()),
    );
    if let Some(hit) = cache.get(&key) {
        return Some(hit.clone());
    }
    let decoded = launcher_core::media::icon_rgba(path, MENU_ICON_PX)?;
    if cache.len() >= MENU_ICON_CACHE_MAX {
        cache.clear();
    }
    cache.insert(key, decoded.clone());
    Some(decoded)
}

fn load_menu_icon(path: &Path) -> Option<Image<'static>> {
    static CACHE: OnceLock<Mutex<HashMap<IconKey, IconRgba>>> = OnceLock::new();
    let mut cache = CACHE.get_or_init(Default::default).lock().unwrap_or_else(|e| e.into_inner());
    let (rgba, w, h) = load_menu_icon_with(&mut cache, path)?;
    Some(Image::new_owned(rgba, w, h))
}

fn build_item(app: &AppHandle, node: &Node) -> tauri::Result<Box<dyn IsMenuItem<Wry>>> {
    Ok(match node {
        Node::Icon { id, label, icon } => {
            let img = icon.as_deref().and_then(load_menu_icon);
            Box::new(IconMenuItem::with_id(app, id, label, true, img, None::<&str>)?)
        }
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
static LAST_REFRESH_MS: AtomicU64 = AtomicU64::new(0);

fn now_ms() -> u64 {
    static START: OnceLock<Instant> = OnceLock::new();
    START.get_or_init(Instant::now).elapsed().as_millis() as u64
}

/// Relê recentes, favoritos, lojas, status e idioma e troca o menu se algo mudou. Roda fora da
/// thread de quem chama: pode vir do callback de eventos do núcleo, que não pode mexer na interface.
pub fn refresh(app: &AppHandle) {
    // Só threads de bloqueio pegam esta trava: `set_menu` espera a thread principal.
    static SHOWN: Mutex<Vec<Node>> = Mutex::new(Vec::new());
    LAST_REFRESH_MS.store(now_ms(), Ordering::Relaxed);
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let (Some(state), Some(tray)) = (app.try_state::<AppState>(), app.tray_by_id(TRAY_ID)) else {
            return;
        };
        let mut shown = SHOWN.lock().unwrap_or_else(|e| e.into_inner());
        let nodes = read_nodes(&app, &state.core);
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
            let exit = is_fullscreen(app);
            show_main(app);
            let _ = app.emit(if exit { "exit-fullscreen" } else { "enter-fullscreen" }, ());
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
            } else if let Some(store) = id.strip_prefix("store:") {
                let app = app.clone();
                let store = store.to_string();
                tauri::async_runtime::spawn_blocking(move || {
                    if let Some(s) = app.try_state::<AppState>()
                        && let Err(e) = s.core.open_store_client(&store)
                    {
                        tracing::warn!("menu da bandeja: loja {store}: {e}");
                    }
                });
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
    let first = menu_nodes(launcher_core::sys::locale::is_portuguese(), false, Vec::new(), Vec::new(), None);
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
            // O mouse chega no ícone antes do clique: evita reler `list_games` a cada entrada repetida.
            TrayIconEvent::Enter { .. } => {
                if STALE.load(Ordering::SeqCst) || now_ms().saturating_sub(LAST_REFRESH_MS.load(Ordering::Relaxed)) >= HOVER_THROTTLE_MS {
                    refresh(tray.app_handle());
                }
            }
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
        Played { id, name: name.into(), installed: true, hidden: false, favorite: false, last_played, icon: None }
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
                Node::Icon { id, .. } | Node::Item { id, .. } | Node::Check { id, .. } => Some(id.as_str()),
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
    fn recent_games_are_the_last_ten_playable_ones_with_icons() {
        let mut games: Vec<_> = (1..=12).map(|i| game(i, &format!("Jogo {i}"), Some(i * 10))).collect();
        games[11].hidden = true;
        games[10].installed = false;
        games.push(game(13, "Nunca jogado", None));
        let mut rc = game(14, "Ratchet & Clank", Some(1000));
        rc.icon = Some(PathBuf::from(r"C:\media\14\icon.png"));
        games.push(rc);
        let nodes = menu_nodes(true, false, games, Vec::new(), None);
        let recent_ids: Vec<_> = ids(&nodes).into_iter().filter(|id| id.starts_with("play:")).collect();
        assert_eq!(
            recent_ids,
            ["play:14", "play:10", "play:9", "play:8", "play:7", "play:6", "play:5", "play:4", "play:3", "play:2"]
        );
        assert!(matches!(
            &nodes[0],
            Node::Icon { label, icon: Some(p), .. }
            if label == "Ratchet && Clank" && p == &PathBuf::from(r"C:\media\14\icon.png")
        ));
    }

    #[test]
    fn favorites_are_alphabetical_capped_at_20_and_disabled_when_empty() {
        let mut games = Vec::new();
        for i in 0..23 {
            let mut g = game(i + 1, &format!("Game {:02}", 22 - i), None);
            g.favorite = true;
            games.push(g);
        }
        let mut hidden_fav = game(99, "AAA Oculto", None);
        hidden_fav.favorite = true;
        hidden_fav.hidden = true;
        games.push(hidden_fav);

        let nodes = menu_nodes(false, false, games, Vec::new(), None);
        let favs = sub(&nodes, "Favorites").unwrap();
        assert_eq!(favs.len(), 20);
        assert!(matches!(&favs[0], Node::Item { label, .. } if label == "Game 00"));
        assert!(matches!(&favs[19], Node::Item { label, .. } if label == "Game 19"));

        let empty = menu_nodes(true, false, Vec::new(), Vec::new(), None);
        assert_eq!(sub(&empty, "Favoritos"), Some(&[] as &[Node]));
    }

    #[test]
    fn stores_submenu_and_fullscreen_label_follow_state_and_lang() {
        let stores = vec![
            StoreItem { id: "steam".into(), label: "Steam".into() },
            StoreItem { id: "gog".into(), label: "GOG Galaxy".into() },
        ];
        let pt_win = menu_nodes(true, false, Vec::new(), stores, None);
        assert_eq!(ids(sub(&pt_win, "Lojas").unwrap()), ["store:steam", "store:gog"]);
        assert!(pt_win.iter().any(|n| matches!(n, Node::Item { id, label } if id == "fullscreen" && label == "Tela cheia")));

        let en_fs = menu_nodes(false, true, Vec::new(), Vec::new(), None);
        assert_eq!(sub(&en_fs, "Stores"), Some(&[] as &[Node]));
        assert!(en_fs.iter().any(|n| matches!(n, Node::Item { id, label } if id == "fullscreen" && label == "Exit full screen")));
    }

    #[test]
    fn status_marks_the_current_one_and_social_off_hides_it() {
        let nodes = menu_nodes(true, false, Vec::new(), Vec::new(), Some("away"));
        let status = sub(&nodes, "Status no Social").unwrap();
        assert_eq!(ids(status), ["status:online", "status:away", "status:invisible"]);
        assert_eq!(checked(status), ["status:away"]);
        let unset = menu_nodes(false, false, Vec::new(), Vec::new(), Some(""));
        assert_eq!(checked(sub(&unset, "Social status").unwrap()), ["status:online"]);
        let busy = menu_nodes(false, false, Vec::new(), Vec::new(), Some("busy"));
        assert_eq!(checked(sub(&busy, "Social status").unwrap()), ["status:busy"]);

        let off = menu_nodes(true, false, Vec::new(), Vec::new(), None);
        assert!(sub(&off, "Status no Social").is_none());
        assert_eq!(ids(&off), ["open", "fullscreen", "settings", "quit"]);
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

    #[test]
    fn cache_reaproveita_icone_e_limpa_ao_passar_do_teto() {
        let dir = std::env::temp_dir().join(format!("prisma-tray-cache-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let png = dir.join("icon.png");
        std::fs::write(&png, include_bytes!("../icons/32x32.png")).unwrap();

        let mut cache = std::collections::HashMap::new();
        let first = super::load_menu_icon_with(&mut cache, &png).unwrap();
        assert_eq!(cache.len(), 1);
        let second = super::load_menu_icon_with(&mut cache, &png).unwrap();
        assert_eq!(first, second);
        assert_eq!(cache.len(), 1);

        // Quando muda o tamanho do arquivo, gera nova entrada.
        std::fs::write(&png, include_bytes!("../icons/128x128.png")).unwrap();
        let updated = super::load_menu_icon_with(&mut cache, &png).unwrap();
        assert_ne!(first.0, updated.0);
        assert_eq!(cache.len(), 2);

        // Ao atingir MENU_ICON_CACHE_MAX (32), a próxima inserção limpa o cache anterior.
        for i in 0..super::MENU_ICON_CACHE_MAX {
            let p = dir.join(format!("extra_{i}.png"));
            std::fs::write(&p, include_bytes!("../icons/32x32.png")).unwrap();
            assert!(super::load_menu_icon_with(&mut cache, &p).is_some());
        }
        assert!(cache.len() <= super::MENU_ICON_CACHE_MAX);
        assert_eq!(cache.len(), 2);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
