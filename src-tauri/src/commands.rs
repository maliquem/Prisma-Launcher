use std::path::{Path, PathBuf};

use launcher_core::GameSummary;
use launcher_core::achievements::AchievementsView;
use launcher_core::emulators::roms::RomPreview;
use launcher_core::emulators::{Emulator, RomFolder};
use launcher_core::captures::Capture;
use launcher_core::library::{Collection, SmartList};
use launcher_core::metadata::{ArtCandidate, ArtKind, Candidate};
use launcher_core::prisma::{
    ControllersState, PrismaOptions, PrismaSet, PrismaSetReply, PrismaStatus,
};
use launcher_core::game_menu::{GameFolder, GameMenuInfo, PcgwPathKind};
use launcher_core::library::SessionRow;
use launcher_core::{CoreError, GameDetail, Page, SessionEvents};
use serde::Serialize;
use tauri::{AppHandle, State};

use crate::error::CommandError;
use crate::state::AppState;
use crate::tray;
use crate::window::{self, CloseAction, OnClose};

type CmdResult<T> = Result<T, CommandError>;

#[tauri::command]
pub async fn list_games(state: State<'_, AppState>) -> CmdResult<Vec<GameSummary>> {
    Ok(state.core.list_games()?)
}

#[tauri::command]
pub async fn get_game(state: State<'_, AppState>, id: i64) -> CmdResult<GameDetail> {
    Ok(state.core.game_detail(id)?)
}

#[tauri::command]
pub async fn get_game_pcgw(state: State<'_, AppState>, id: i64) -> CmdResult<launcher_core::PcgwView> {
    Ok(state.core.game_pcgw(id)?)
}

/// Pergunta ao PCGamingWiki (o prazo da resposta guardada vale, salvo `force`) e avisa por `pcgwChanged`.
/// Espera a consulta acabar para o botão "Tentar de novo" saber quando parar.
#[tauri::command]
pub async fn refresh_game_pcgw(state: State<'_, AppState>, id: i64, force: bool) -> CmdResult<bool> {
    Ok(state.core.refresh_pcgw(id, force).await)
}

/// Devolve na hora; importa as fontes e depois busca metadados em segundo plano,
/// avisando pelo evento `core-event` (`refreshStarted` ... `refreshFinished`).
/// Se já houver uma atualização em curso, devolve `Ok` sem fazer nada nem emitir eventos
/// novos: a interface acompanha a atualização que já está rodando.
#[tauri::command]
pub async fn refresh_library(app: AppHandle, state: State<'_, AppState>) -> CmdResult<()> {
    crate::state::spawn_refresh(
        &app,
        state.core.clone(),
        &state.refreshing,
        &state.achievements_refreshing,
    );
    Ok(())
}

/// O que está rodando em segundo plano agora. A interface lê uma vez ao abrir, depois de
/// começar a ouvir `core-event`, porque a atualização de abertura começa antes da janela.
#[tauri::command]
pub async fn library_activity(
    state: State<'_, AppState>,
) -> CmdResult<crate::state::LibraryActivity> {
    Ok(crate::state::library_activity(
        &state.refreshing,
        &state.achievements_refreshing,
    ))
}

#[tauri::command]
pub async fn get_achievements(state: State<'_, AppState>, id: i64) -> CmdResult<AchievementsView> {
    let core = state.core.clone();
    let view = tauri::async_runtime::spawn_blocking(move || core.achievements(id))
        .await
        .map_err(join_err)??;
    if view.items.iter().any(|a| a.icon_path.is_none() || a.icon_locked_path.is_none()) {
        let core = state.core.clone();
        tauri::async_runtime::spawn(async move {
            core.download_missing_achievement_icons(id).await;
        });
    }
    Ok(view)
}

/// Se o emulador do jogo conta as conquistas do RA como hardcore (nulo: não sei).
#[tauri::command]
pub async fn ra_mode(
    state: State<'_, AppState>,
    id: i64,
) -> CmdResult<Option<launcher_core::emulators::cheevos::RaMode>> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.ra_mode(id)).await.map_err(join_err)?.map_err(Into::into)
}

#[tauri::command]
pub async fn achievement_highlights(
    state: State<'_, AppState>,
    limit: usize,
) -> CmdResult<launcher_core::achievements::AchievementHighlights> {
    let core = state.core.clone();
    let highlights = tauri::async_runtime::spawn_blocking(move || core.achievement_highlights(limit))
        .await
        .map_err(join_err)??;
    let mut game_ids: Vec<i64> = highlights
        .recent
        .iter()
        .chain(&highlights.rarest)
        .filter(|h| h.achievement.icon_path.is_none() || h.achievement.icon_locked_path.is_none())
        .map(|h| h.game_id)
        .collect();
    game_ids.sort_unstable();
    game_ids.dedup();
    if !game_ids.is_empty() {
        let core = state.core.clone();
        tauri::async_runtime::spawn(async move {
            for gid in game_ids {
                core.download_missing_achievement_icons(gid).await;
            }
        });
    }
    Ok(highlights)
}

/// Testa o login do RetroAchievements (Configurações > Chaves).
#[tauri::command]
pub async fn ra_status(
    state: State<'_, AppState>,
) -> CmdResult<launcher_core::achievements::retroachievements::RaStatus> {
    Ok(state.core.ra_status().await?)
}

/// Qual jogo do RetroAchievements é este e como foi achado.
#[tauri::command]
pub async fn ra_match(
    state: State<'_, AppState>,
    id: i64,
) -> CmdResult<launcher_core::achievements::retroachievements::RaMatch> {
    Ok(state.core.ra_match(id).await?)
}

/// Jogos do mesmo sistema que parecem com o texto (vazio: o título do jogo).
#[tauri::command]
pub async fn ra_search(
    state: State<'_, AppState>,
    id: i64,
    text: String,
) -> CmdResult<Vec<launcher_core::achievements::retroachievements::RaGameView>> {
    Ok(state.core.ra_search(id, &text).await?)
}

/// Fixa o jogo do RetroAchievements (`0` = sem conquistas) ou volta ao automático (`null`).
#[tauri::command]
pub async fn ra_set_game(state: State<'_, AppState>, id: i64, ra_id: Option<u64>) -> CmdResult<()> {
    Ok(state.core.ra_set_game(id, ra_id).await?)
}

/// "Abrir com o Windows" e "abrir escondido na bandeja", lidos do valor em `Run`.
#[tauri::command]
pub fn get_autostart() -> launcher_core::sys::autostart::AutostartState {
    #[cfg(windows)]
    {
        launcher_core::sys::autostart::state(&launcher_core::sys::autostart::WinAutostart)
    }
    #[cfg(not(windows))]
    {
        Default::default()
    }
}

#[tauri::command]
pub fn set_autostart(enabled: bool, minimized: bool) -> CmdResult<()> {
    #[cfg(windows)]
    {
        use launcher_core::sys::autostart::{AutostartState, WinAutostart, apply};
        let exe = std::env::current_exe().map_err(launcher_core::CoreError::Io)?;
        apply(&WinAutostart, &exe, AutostartState { enabled, minimized })
            .map_err(launcher_core::CoreError::Io)?;
    }
    #[cfg(not(windows))]
    let _ = (enabled, minimized);
    Ok(())
}

/// Baixa, confere e abre o Prisma (boas-vindas). O progresso vai pelo evento do core.
#[tauri::command]
pub async fn download_prisma(
    state: State<'_, AppState>,
) -> CmdResult<launcher_core::prisma_download::DownloadOutcome> {
    Ok(state.core.download_prisma().await)
}

/// Lojas instaladas neste PC (boas-vindas). Lê registro e pastas: fora da thread da janela.
#[tauri::command]
pub async fn detect_stores(
    state: State<'_, AppState>,
) -> CmdResult<launcher_core::sources::StoreScan> {
    let core = state.core.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || core.detect_stores())
        .await
        .unwrap_or_default())
}

/// Devolve na hora; busca as conquistas (de um jogo ou de todos) em segundo plano e avisa
/// pelo evento `achievementsUpdated`. Sem `id` busca todos; com uma passada em curso, a de
/// todos roda logo depois dela.
#[tauri::command]
pub async fn refresh_achievements(state: State<'_, AppState>, id: Option<i64>) -> CmdResult<()> {
    let core = state.core.clone();
    match id {
        Some(id) => {
            tauri::async_runtime::spawn(async move {
                core.refresh_achievements(Some(id)).await;
            });
        }
        None => {
            core.want_all_achievements();
            crate::state::spawn_achievements(core, &state.achievements_refreshing);
        }
    }
    Ok(())
}

/// Capturas do jogo. Pergunta ao Prisma pelas pastas (até 5 s), então roda fora da thread da
/// interface.
#[tauri::command]
pub async fn get_captures(state: State<'_, AppState>, id: i64) -> CmdResult<Vec<Capture>> {
    let core = state.core.clone();
    Ok(
        tauri::async_runtime::spawn_blocking(move || core.captures(id))
            .await
            .map_err(join_error)??,
    )
}

/// Devolve na hora; baixa as capturas oficiais e faz as miniaturas em segundo plano e avisa
/// pelo evento `capturesUpdated`. O trabalho todo roda numa thread de bloqueio porque listar as
/// capturas do jogador pode esperar até 5 s pela ponte do Prisma.
#[tauri::command]
pub async fn prepare_captures(state: State<'_, AppState>, id: i64) -> CmdResult<()> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        tauri::async_runtime::block_on(core.prepare_captures(id));
    });
    Ok(())
}

/// Abre uma captura listada por `get_captures` no programa padrão.
#[tauri::command]
pub async fn open_capture(state: State<'_, AppState>, id: i64, path: String) -> CmdResult<()> {
    let core = state.core.clone();
    let path = capture_path(path);
    tauri::async_runtime::spawn_blocking(move || core.open_capture(id, &path))
        .await
        .map_err(join_error)??;
    Ok(())
}

/// Imagem de até 1920 px de largura de uma captura listada por `get_captures` (cache de mídia).
/// Roda fora da thread da interface: o `Thumbnailer` do Windows pode demorar com vídeos.
#[tauri::command]
pub async fn capture_preview(
    state: State<'_, AppState>,
    id: i64,
    path: String,
) -> CmdResult<String> {
    let core = state.core.clone();
    let path = capture_path(path);
    let made = tauri::async_runtime::spawn_blocking(move || core.capture_preview(id, &path))
        .await
        .map_err(join_error)??;
    Ok(made.to_string_lossy().into_owned())
}

fn capture_path(path: String) -> PathBuf {
    PathBuf::from(path)
}

fn join_error(e: tauri::Error) -> CoreError {
    CoreError::Io(std::io::Error::other(e.to_string()))
}

/// Jogos com `launch_game` em andamento (script "antes" + início do exe).
static LAUNCHING: std::sync::Mutex<std::collections::BTreeSet<i64>> = std::sync::Mutex::new(std::collections::BTreeSet::new());
/// Conflito/avisos/erro pendentes de um atalho a frio antes da WebView subir.
static PENDING_CONFLICT: std::sync::Mutex<Option<launcher_core::saves::SaveConflict>> = std::sync::Mutex::new(None);
static PENDING_NOTICES: std::sync::Mutex<Option<launcher_core::saves::LaunchSaveNotices>> = std::sync::Mutex::new(None);
static PENDING_ERROR: std::sync::Mutex<Option<crate::error::CommandError>> = std::sync::Mutex::new(None);

#[tauri::command]
pub async fn launch_game(
    app: AppHandle,
    state: State<'_, AppState>,
    id: i64,
    action: Option<launcher_core::edit::ActionRef>,
    disc: Option<usize>,
    save_keep: Option<launcher_core::saves::SaveKeep>,
) -> CmdResult<launcher_core::saves::LaunchOutcome> {
    use tauri::Emitter;
    // Duplo clique: o mesmo jogo não roda o script nem o exe duas vezes.
    if state.core.running_games().iter().any(|g| g.0 == id)
        || !LAUNCHING.lock().unwrap_or_else(|e| e.into_inner()).insert(id)
    {
        return Ok(launcher_core::saves::LaunchOutcome::Launched(Default::default()));
    }
    // Os scripts "antes de iniciar" e o sync de saves podem levar tempo: fora da thread principal.
    let core = state.core.clone();
    let done = tauri::async_runtime::spawn_blocking(move || {
        core.launch_game_with_saves(id, action, disc, save_keep)
    })
    .await;
    LAUNCHING.lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
    let outcome = match done.map_err(join_error).and_then(|r| r) {
        Ok(o) => o,
        Err(e) => {
            // Pedido de fora da janela (bandeja, atalho): ela volta para o erro aparecer.
            tray::show_main(&app);
            return Err(e.into());
        }
    };
    if matches!(outcome, launcher_core::saves::LaunchOutcome::Conflict(_)) {
        tray::show_main(&app);
        return Ok(outcome);
    }
    // Padrão "true": só um valor explícito diferente mantém a janela aberta.
    let on_launch = state.core.get_setting("tray.on_launch").ok().flatten();
    if on_launch.as_deref().unwrap_or("true") == "true" {
        tray::hide_for_launch(&app);
    }
    let _ = app.emit("launch-done", ());
    Ok(outcome)
}

#[tauri::command]
pub fn take_launch_conflict() -> Option<launcher_core::saves::SaveConflict> {
    PENDING_CONFLICT.lock().unwrap_or_else(|e| e.into_inner()).take()
}

#[tauri::command]
pub fn take_launch_notices() -> Option<launcher_core::saves::LaunchSaveNotices> {
    PENDING_NOTICES.lock().unwrap_or_else(|e| e.into_inner()).take()
}

#[tauri::command]
pub fn take_launch_error() -> Option<crate::error::CommandError> {
    PENDING_ERROR.lock().unwrap_or_else(|e| e.into_inner()).take()
}

/// Cancela o "Calcular" em andamento; o novo pedido zera a marca.
static MEASURE_CANCEL: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Tamanho da pasta de instalação, numa thread. `None` se foi cancelado ou a pasta não abre.
#[tauri::command]
pub async fn measure_install_size(path: String) -> CmdResult<Option<u64>> {
    use std::sync::atomic::Ordering;
    MEASURE_CANCEL.store(false, Ordering::Relaxed);
    Ok(tauri::async_runtime::spawn_blocking(move || {
        launcher_core::sys::size::dir_size(Path::new(&path), &MEASURE_CANCEL)
    })
    .await
    .map_err(join_error)?)
}

#[tauri::command]
pub fn cancel_measure_install_size() {
    MEASURE_CANCEL.store(true, std::sync::atomic::Ordering::Relaxed);
}

/// Roda o script da tela de edição agora e devolve o código e a saída.
#[tauri::command]
pub async fn test_script(
    state: State<'_, AppState>,
    id: i64,
    stage: launcher_core::library::Stage,
    body: String,
) -> CmdResult<launcher_core::launch::scripts::ScriptRun> {
    let core = state.core.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || core.test_script(id, stage, &body))
        .await
        .map_err(join_error)??)
}

/// As ações do menu Jogar, com a padrão marcada.
#[tauri::command]
pub fn list_play_actions(
    state: State<'_, AppState>,
    id: i64,
) -> CmdResult<Vec<launcher_core::edit::PlayAction>> {
    Ok(state.core.play_actions(id)?)
}

/// Se o Jogar por esta ação (sem ela, a padrão) abre os discos do jogo: só então se pergunta o disco.
#[tauri::command]
pub fn launch_uses_discs(
    state: State<'_, AppState>,
    id: i64,
    action: Option<launcher_core::edit::ActionRef>,
) -> CmdResult<bool> {
    Ok(state.core.launch_uses_discs(id, action)?)
}

/// Grava `window.on_close` quando a usuária pediu para lembrar a escolha do diálogo.
fn remember_close(state: &AppState, remember: bool, choice: OnClose) -> CmdResult<()> {
    if remember {
        state
            .core
            .set_setting(window::ON_CLOSE_KEY, choice.as_str())?;
    }
    Ok(())
}

/// "Fechar o launcher" no diálogo do X. Se um jogo abriu nesse meio-tempo, vai para a bandeja
/// em vez de sair, como o X faria.
#[tauri::command]
pub async fn quit_launcher(
    app: AppHandle,
    state: State<'_, AppState>,
    remember: bool,
) -> CmdResult<()> {
    remember_close(&state, remember, OnClose::Quit)?;
    window::apply(
        &app,
        window::close_action(OnClose::Quit, state.core.has_active_session()),
    );
    Ok(())
}

/// "Ir para a bandeja" no diálogo do X.
#[tauri::command]
pub async fn hide_to_tray(
    app: AppHandle,
    state: State<'_, AppState>,
    remember: bool,
) -> CmdResult<()> {
    remember_close(&state, remember, OnClose::Tray)?;
    window::apply(&app, CloseAction::Hide);
    Ok(())
}

/// Atualiza o menu da bandeja após troca de tela cheia no frontend.
#[tauri::command]
pub async fn tray_refresh(app: AppHandle) {
    tray::refresh(&app);
}

/// Mudança nos jogos que o núcleo não avisa por evento: o menu da bandeja relê os recentes (aberto
/// pelo teclado, o mouse não passa pelo ícone).
fn tray_after(app: &AppHandle, done: Result<(), CoreError>) -> CmdResult<()> {
    done?;
    tray::refresh(app);
    Ok(())
}

#[tauri::command]
pub async fn set_favorite(app: AppHandle, state: State<'_, AppState>, id: i64, on: bool) -> CmdResult<()> {
    tray_after(&app, state.core.set_favorite(id, on))
}

#[tauri::command]
pub async fn set_hidden(app: AppHandle, state: State<'_, AppState>, id: i64, on: bool) -> CmdResult<()> {
    tray_after(&app, state.core.set_hidden(id, on))
}

#[tauri::command]
pub async fn join_games(app: AppHandle, state: State<'_, AppState>, into: i64, other: i64) -> CmdResult<()> {
    tray_after(&app, state.core.join_games(into, other))
}

#[tauri::command]
pub async fn separate_game(app: AppHandle, state: State<'_, AppState>, id: i64) -> CmdResult<()> {
    tray_after(&app, state.core.separate_game(id))
}

#[tauri::command]
pub async fn set_store_off(app: AppHandle, state: State<'_, AppState>, id: i64, off: bool) -> CmdResult<()> {
    tray_after(&app, state.core.set_store_off(id, off))
}

#[tauri::command]
pub async fn set_default_store(state: State<'_, AppState>, entry: i64, store: Option<i64>) -> CmdResult<()> {
    Ok(state.core.set_default_store(entry, store)?)
}

#[tauri::command]
pub async fn set_override(
    state: State<'_, AppState>,
    id: i64,
    key: String,
    value: Option<String>,
) -> CmdResult<()> {
    Ok(state.core.set_override(id, &key, value.as_deref())?)
}

#[tauri::command]
pub async fn get_game_edit(
    state: State<'_, AppState>,
    id: i64,
) -> CmdResult<launcher_core::edit::GameEdit> {
    Ok(state.core.game_edit(id)?)
}

#[tauri::command]
pub async fn save_game_edit(
    app: AppHandle,
    state: State<'_, AppState>,
    id: i64,
    patch: launcher_core::edit::GameEditPatch,
) -> CmdResult<()> {
    tray_after(&app, state.core.save_game_edit(id, patch))
}

#[tauri::command]
pub async fn list_terms(
    state: State<'_, AppState>,
    field: launcher_core::library::TermField,
) -> CmdResult<Vec<String>> {
    Ok(state.core.list_terms(field)?)
}

const MAX_ART_FILE: u64 = 64 * 1024 * 1024;

/// Arte do usuário a partir de um arquivo; decodifica a imagem fora da thread da interface.
#[tauri::command]
pub async fn set_art_file(
    state: State<'_, AppState>,
    id: i64,
    kind: ArtKind,
    path: String,
) -> CmdResult<()> {
    // O núcleo lê o arquivo inteiro antes de ver se é imagem: um caminho para um arquivo enorme não passa daqui.
    if std::fs::metadata(&path).map_err(CoreError::Io)?.len() > MAX_ART_FILE {
        return Err(CoreError::InvalidArgument("image too large".into()).into());
    }
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.set_art_file(id, kind, Path::new(&path)))
        .await
        .map_err(join_error)??;
    Ok(())
}

#[tauri::command]
pub async fn set_art_url(
    state: State<'_, AppState>,
    id: i64,
    kind: ArtKind,
    url: String,
) -> CmdResult<()> {
    Ok(state.core.set_art_url(id, kind, &url).await?)
}

#[tauri::command]
pub async fn remove_art(state: State<'_, AppState>, id: i64, kind: ArtKind) -> CmdResult<()> {
    Ok(state.core.remove_art(id, kind)?)
}

#[tauri::command]
pub async fn search_art(
    state: State<'_, AppState>,
    id: i64,
    kind: ArtKind,
) -> CmdResult<Vec<ArtCandidate>> {
    Ok(state.core.search_art(id, kind).await?)
}

/// O que as fontes trariam para cada campo, sem gravar. `picks`: fonte → candidato escolhido.
#[tauri::command]
pub async fn fetch_metadata_preview(
    state: State<'_, AppState>,
    id: i64,
    sources: Vec<launcher_core::edit::MetadataSource>,
    picks: std::collections::HashMap<launcher_core::edit::MetadataSource, String>,
) -> CmdResult<launcher_core::edit::MetadataPreview> {
    Ok(state.core.fetch_metadata_preview(id, &sources, &picks).await?)
}

/// `[largura, altura]` de uma imagem do disco.
#[tauri::command]
pub async fn art_info(state: State<'_, AppState>, path: String) -> CmdResult<(u32, u32)> {
    Ok(state.core.art_info(Path::new(&path))?)
}

#[tauri::command]
pub async fn open_manual(state: State<'_, AppState>, id: i64) -> CmdResult<()> {
    Ok(state.core.open_manual(id)?)
}

#[tauri::command]
pub async fn open_recomp_launcher(state: State<'_, AppState>, id: i64) -> CmdResult<()> {
    Ok(state.core.open_recomp_launcher(id)?)
}

#[tauri::command]
pub async fn open_media_folder(state: State<'_, AppState>, id: i64) -> CmdResult<()> {
    Ok(state.core.open_media_folder(id)?)
}

/// O que o menu de botão direito do jogo pergunta ao abrir. Capturas olham pastas: numa thread.
#[tauri::command]
pub async fn game_menu_info(state: State<'_, AppState>, id: i64) -> CmdResult<GameMenuInfo> {
    let core = state.core.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || core.game_menu_info(id)).await.map_err(join_error)??)
}

#[tauri::command]
pub async fn open_pcgw_path(state: State<'_, AppState>, id: i64, kind: PcgwPathKind, index: usize) -> CmdResult<()> {
    let core = state.core.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || core.open_pcgw_path(id, kind, index)).await.map_err(join_error)??)
}

#[tauri::command]
pub async fn open_game_folder(state: State<'_, AppState>, id: i64, kind: GameFolder) -> CmdResult<()> {
    let core = state.core.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || core.open_game_folder(id, kind)).await.map_err(join_error)??)
}

#[tauri::command]
pub async fn uninstall_game(state: State<'_, AppState>, id: i64) -> CmdResult<()> {
    Ok(state.core.uninstall_game(id)?)
}

#[tauri::command]
pub async fn remove_game(app: AppHandle, state: State<'_, AppState>, id: i64) -> CmdResult<()> {
    tray_after(&app, state.core.remove_game(id))
}

#[tauri::command]
pub async fn ignore_game(app: AppHandle, state: State<'_, AppState>, id: i64) -> CmdResult<()> {
    tray_after(&app, state.core.ignore_game(id))
}

#[tauri::command]
pub async fn ignored_games(state: State<'_, AppState>) -> CmdResult<Vec<launcher_core::library::Ignored>> {
    Ok(state.core.ignored_games()?)
}

#[tauri::command]
pub async fn unignore_game(state: State<'_, AppState>, source: String, source_id: String) -> CmdResult<()> {
    Ok(state.core.unignore_game(&source, &source_id)?)
}

/// Atalho na área de trabalho do usuário, com o ícone do launcher.
#[tauri::command]
pub async fn create_desktop_shortcut(app: AppHandle, state: State<'_, AppState>, id: i64) -> CmdResult<()> {
    use tauri::Manager;
    let desktop = app.path().desktop_dir().map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))?;
    let exe = std::env::current_exe().map_err(CoreError::Io)?;
    state.core.create_desktop_shortcut(id, &desktop, &exe)?;
    Ok(())
}

/// `prisma-launcher://play/<id>` (o atalho da área de trabalho): abre o jogo como o Jogar. Com a interface no ar
/// (`ui`), vai pelo caminho da bandeja (`tray-play`); a frio, sincroniza saves, abre e agenda o backup no núcleo.
pub fn play_link(app: &AppHandle, url: &str, ui: bool) {
    use launcher_core::saves::LaunchOutcome;
    use tauri::{Emitter, Manager};
    let Some(id) = launcher_core::game_menu::parse_play_link(url) else { return };
    if ui {
        let _ = app.emit("tray-play", id);
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        match launch_game(app.clone(), app.state::<AppState>(), id, None, None, None).await {
            Ok(LaunchOutcome::Conflict(conflict)) => {
                *PENDING_CONFLICT.lock().unwrap_or_else(|e| e.into_inner()) = Some(conflict);
                let _ = app.emit("launch-conflict", ());
            }
            Ok(LaunchOutcome::Launched(notices)) => {
                if notices.downloaded_from.is_some()
                    || notices.emu_state.is_some()
                    || !notices.warnings.is_empty()
                {
                    *PENDING_NOTICES.lock().unwrap_or_else(|e| e.into_inner()) = Some(notices);
                    let _ = app.emit("launch-notices", ());
                }
            }
            Err(e) => {
                tracing::warn!(id, "atalho não abriu o jogo: {e:?}");
                *PENDING_ERROR.lock().unwrap_or_else(|e| e.into_inner()) = Some(e);
                let _ = app.emit("launch-error", ());
            }
        }
    });
}

#[tauri::command]
pub async fn add_manual_game(
    state: State<'_, AppState>,
    exe: String,
    name: Option<String>,
) -> CmdResult<i64> {
    Ok(state.core.add_manual_game(&PathBuf::from(exe), name)?)
}

#[tauri::command]
pub async fn scan_folder(state: State<'_, AppState>, path: String) -> CmdResult<Vec<String>> {
    let core = state.core.clone();
    let found =
        tauri::async_runtime::spawn_blocking(move || core.scan_folder(&PathBuf::from(path)))
            .await
            .map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))??;
    Ok(found
        .into_iter()
        .map(|p| p.to_string_lossy().into_owned())
        .collect())
}

#[tauri::command]
pub async fn metadata_candidates(
    state: State<'_, AppState>,
    id: i64,
    query: Option<String>,
) -> CmdResult<Vec<Candidate>> {
    Ok(state.core.metadata_candidates(id, query.as_deref()).await?)
}

/// A resposta da Análise manual: guarda o candidato e roda a fila, que baixa texto e arte pelas preferências.
#[tauri::command]
pub async fn metadata_confirm(
    state: State<'_, AppState>,
    id: i64,
    provider: String,
    provider_id: String,
    name: String,
    year: Option<i32>,
) -> CmdResult<()> {
    state.core.confirm_candidate(id, &provider, &provider_id, &name, year)?;
    spawn_metadata_run(state.core.clone());
    Ok(())
}

#[tauri::command]
pub async fn choose_candidate(
    state: State<'_, AppState>,
    id: i64,
    provider: String,
    provider_id: String,
) -> CmdResult<()> {
    Ok(state
        .core
        .choose_candidate(id, &provider, &provider_id)
        .await?)
}

/// Estado das lojas (Steam, Epic, GOG) para as Configurações.
#[tauri::command]
pub async fn store_status(state: State<'_, AppState>) -> CmdResult<Vec<launcher_core::stores::StoreStatus>> {
    Ok(state.core.store_status())
}

#[tauri::command]
pub async fn store_logout(state: State<'_, AppState>, store: launcher_core::sources::SourceId) -> CmdResult<()> {
    state.core.store_logout(store);
    Ok(())
}

/// Devolve na hora; a atualização das lojas roda em segundo plano e avisa por `core-event`
/// (`storesStarted`, `storesFinished`, `storeFailed`, `libraryChanged`).
#[tauri::command]
pub async fn refresh_stores(state: State<'_, AppState>) -> CmdResult<()> {
    crate::state::spawn_stores_refresh(state.core.clone(), &state.achievements_refreshing, false);
    Ok(())
}

/// Abre a página de instalar do jogo no app da loja.
#[tauri::command]
pub async fn install_game(state: State<'_, AppState>, id: i64) -> CmdResult<()> {
    Ok(state.core.install_game(id)?)
}

#[tauri::command]
pub async fn set_credential(
    state: State<'_, AppState>,
    key: String,
    value: String,
) -> CmdResult<()> {
    Ok(state.core.set_credential(&key, &value)?)
}

#[tauri::command]
pub async fn clear_credential(state: State<'_, AppState>, key: String) -> CmdResult<()> {
    Ok(state.core.clear_credential(&key)?)
}

/// Só diz se a chave existe; o valor nunca sai do cofre.
#[tauri::command]
pub async fn has_credential(state: State<'_, AppState>, key: String) -> CmdResult<bool> {
    Ok(state.core.has_credential(&key)?)
}

#[tauri::command]
pub async fn get_setting(state: State<'_, AppState>, key: String) -> CmdResult<Option<String>> {
    Ok(state.core.get_setting(&key)?)
}

#[tauri::command]
pub async fn set_setting(app: AppHandle, state: State<'_, AppState>, key: String, value: String) -> CmdResult<()> {
    state.core.set_setting(&key, &value)?;
    if key == "lang" {
        tray::refresh(&app);
    }
    if key == tray::PALETTE_KEY {
        tray::apply_palette_icon(&app, &value);
    }
    if key == launcher_core::overlay::GAMES_KEY || key == launcher_core::overlay::EVERYWHERE_KEY {
        state.core.prisma_guide_refresh();
        crate::overlay::update_shortcut(&app);
    } else if key == crate::overlay::SHORTCUT_KEY {
        crate::overlay::update_shortcut(&app);
    }
    // Alcance de volta a "todos": a fila busca já os jogos que tinham ficado de fora.
    // Na boas-vindas nada pesado roda antes do resumo; o fim dela já busca os metadados.
    if key == launcher_core::metadata::SCOPE_KEY && value != "installed" && crate::state::welcome_done(&state.core) {
        spawn_metadata_run(state.core.clone());
    }
    Ok(())
}

#[tauri::command]
pub async fn tag_game(state: State<'_, AppState>, id: i64, name: String) -> CmdResult<()> {
    Ok(state.core.tag_game(id, &name)?)
}

#[tauri::command]
pub async fn untag_game(state: State<'_, AppState>, id: i64, name: String) -> CmdResult<()> {
    Ok(state.core.untag_game(id, &name)?)
}

#[tauri::command]
pub async fn list_tags(state: State<'_, AppState>) -> CmdResult<Vec<String>> {
    Ok(state.core.list_tags()?)
}

#[tauri::command]
pub async fn list_smart_lists(state: State<'_, AppState>) -> CmdResult<Vec<SmartList>> {
    Ok(state.core.list_smart_lists()?)
}

#[tauri::command]
pub async fn save_smart_list(
    state: State<'_, AppState>,
    id: Option<i64>,
    name: String,
    rules: String,
    sort: String,
) -> CmdResult<i64> {
    Ok(state.core.save_smart_list(id, &name, &rules, &sort)?)
}

#[tauri::command]
pub async fn delete_smart_list(state: State<'_, AppState>, id: i64) -> CmdResult<()> {
    Ok(state.core.delete_smart_list(id)?)
}

#[tauri::command]
pub async fn list_collections(state: State<'_, AppState>) -> CmdResult<Vec<Collection>> {
    Ok(state.core.list_collections()?)
}

#[tauri::command]
pub async fn create_collection(state: State<'_, AppState>, name: String) -> CmdResult<i64> {
    Ok(state.core.create_collection(&name)?)
}

#[tauri::command]
pub async fn rename_collection(state: State<'_, AppState>, id: i64, name: String) -> CmdResult<()> {
    Ok(state.core.rename_collection(id, &name)?)
}

#[tauri::command]
pub async fn delete_collection(state: State<'_, AppState>, id: i64) -> CmdResult<()> {
    Ok(state.core.delete_collection(id)?)
}

#[tauri::command]
pub async fn add_to_collection(state: State<'_, AppState>, id: i64, game_id: i64) -> CmdResult<()> {
    Ok(state.core.add_to_collection(id, game_id)?)
}

#[tauri::command]
pub async fn remove_from_collection(
    state: State<'_, AppState>,
    id: i64,
    game_id: i64,
) -> CmdResult<()> {
    Ok(state.core.remove_from_collection(id, game_id)?)
}

/// Nome da página do Prisma vindo da interface.
fn parse_page(name: &str) -> Result<Page, CoreError> {
    match name {
        "meter" => Ok(Page::Meter),
        "share" => Ok(Page::Share),
        "game_profile" => Ok(Page::GameProfile),
        "energy" => Ok(Page::Energy),
        "fullscreen" => Ok(Page::Fullscreen),
        "sound" => Ok(Page::Sound),
        "hdr" => Ok(Page::Hdr),
        "nvidia" => Ok(Page::Nvidia),
        "capture" => Ok(Page::Capture),
        "controllers" => Ok(Page::Controllers),
        "backup" => Ok(Page::Backup),
        "shaders" => Ok(Page::Shaders),
        other => Err(CoreError::InvalidArgument(format!(
            "unknown prisma page: {other}"
        ))),
    }
}

#[tauri::command]
pub async fn prisma_status(state: State<'_, AppState>) -> CmdResult<PrismaStatus> {
    Ok(state.core.prisma_status())
}

#[tauri::command]
pub async fn prisma_reconnect(state: State<'_, AppState>) -> CmdResult<PrismaStatus> {
    let core = state.core.clone();
    Ok(
        tauri::async_runtime::spawn_blocking(move || core.prisma_reconnect())
            .await
            .map_err(join_error)?,
    )
}

#[tauri::command]
pub async fn prisma_open_page(state: State<'_, AppState>, page: String) -> CmdResult<()> {
    Ok(state.core.prisma_open_page(parse_page(&page)?)?)
}

#[derive(Debug, Serialize)]
pub struct PrismaInvite {
    pub code: String,
    pub link: String,
}

/// Pode esperar até 30 s pelo Prisma, por isso roda fora do executor async.
#[tauri::command]
pub async fn prisma_share_invite(state: State<'_, AppState>) -> CmdResult<PrismaInvite> {
    let core = state.core.clone();
    let (code, link) = tauri::async_runtime::spawn_blocking(move || core.prisma_share_invite())
        .await
        .map_err(|e| CoreError::Io(std::io::Error::other(e.to_string())))??;
    Ok(PrismaInvite { code, link })
}

#[tauri::command]
pub async fn prisma_save_replay(state: State<'_, AppState>) -> CmdResult<()> {
    Ok(state.core.prisma_save_replay()?)
}

#[tauri::command]
pub async fn saves_overview(state: State<'_, AppState>) -> CmdResult<launcher_core::saves::SavesOverview> {
    let core = state.core.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || core.saves().overview()).await.map_err(join_error)??)
}

#[tauri::command]
pub async fn saves_slots(state: State<'_, AppState>, game: String) -> CmdResult<Vec<launcher_core::saves::SaveSlot>> {
    let core = state.core.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || core.saves().slots(&game)).await.map_err(join_error)??)
}

#[tauri::command]
pub async fn saves_backup(state: State<'_, AppState>, game: String) -> CmdResult<Option<launcher_core::saves::SaveSlot>> {
    let core = state.core.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || core.saves().backup(&game)).await.map_err(join_error)??)
}

#[tauri::command]
pub async fn saves_restore(
    state: State<'_, AppState>,
    game: String,
    slot: String,
) -> CmdResult<launcher_core::saves::SaveRestoreOut> {
    let core = state.core.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || core.saves().restore(&game, &slot)).await.map_err(join_error)??)
}

#[tauri::command]
pub async fn saves_set_slot(
    state: State<'_, AppState>,
    game: String,
    slot: String,
    patch: launcher_core::saves::SetSlotPatch,
) -> CmdResult<()> {
    let core = state.core.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || core.saves().set_slot(&game, &slot, patch)).await.map_err(join_error)??)
}

#[tauri::command]
pub async fn saves_sync(state: State<'_, AppState>, game: String) -> CmdResult<launcher_core::saves::SaveSyncAnswer> {
    let core = state.core.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || core.saves().sync(&game)).await.map_err(join_error)??)
}

#[tauri::command]
pub async fn saves_download(state: State<'_, AppState>, game: String, slot: String, dest: String) -> CmdResult<String> {
    let core = state.core.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || core.saves().download(&game, &slot, &dest)).await.map_err(join_error)??)
}

#[tauri::command]
pub async fn saves_set_config(
    state: State<'_, AppState>,
    patch: launcher_core::saves::SetConfigPatch,
) -> CmdResult<Vec<String>> {
    let core = state.core.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || core.saves().set_config(patch)).await.map_err(join_error)??)
}

#[tauri::command]
pub async fn saves_enable(
    state: State<'_, AppState>,
    game: launcher_core::saves::EnableSaveInput,
) -> CmdResult<()> {
    let core = state.core.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || core.saves().enable(game)).await.map_err(join_error)??)
}

#[tauri::command]
pub async fn saves_set_game(
    state: State<'_, AppState>,
    game: String,
    patch: launcher_core::saves::SetGamePatch,
) -> CmdResult<Vec<String>> {
    let core = state.core.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || core.saves().set_game(&game, patch)).await.map_err(join_error)??)
}

#[tauri::command]
pub async fn saves_set_emulator(
    state: State<'_, AppState>,
    id: String,
    patch: launcher_core::saves::SetEmulatorPatch,
) -> CmdResult<()> {
    let core = state.core.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || core.saves().set_emulator(&id, patch)).await.map_err(join_error)??)
}

#[tauri::command]
pub async fn saves_backup_emulator(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    let core = state.core.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || core.saves().backup_emulator(&id)).await.map_err(join_error)??)
}

#[tauri::command]
pub async fn saves_sync_emulator(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    let core = state.core.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || core.saves().sync_emulator(&id)).await.map_err(join_error)??)
}

#[tauri::command]
pub async fn saves_open_prisma(state: State<'_, AppState>) -> CmdResult<()> {
    Ok(state.core.saves().open_prisma()?)
}

#[tauri::command]
pub async fn saves_open_folder(state: State<'_, AppState>, game: String) -> CmdResult<()> {
    Ok(state.core.saves().open_folder(&game)?)
}

/// Pergunta energia e perfis ao Prisma (até 10 s cada), por isso roda fora do executor async.
#[tauri::command]
pub async fn prisma_options(state: State<'_, AppState>, game_id: i64) -> CmdResult<PrismaOptions> {
    let core = state.core.clone();
    Ok(
        tauri::async_runtime::spawn_blocking(move || core.prisma_options(game_id))
            .await
            .map_err(join_error)??,
    )
}

/// Estado ao vivo dos controles no Prisma (`controllers`, `controllers.mapping`).
#[tauri::command]
pub async fn prisma_controllers(state: State<'_, AppState>) -> CmdResult<ControllersState> {
    let core = state.core.clone();
    Ok(
        tauri::async_runtime::spawn_blocking(move || core.prisma_controllers())
            .await
            .map_err(join_error)??,
    )
}

/// Uma mudança da barra do Prisma; o HDR pode levar uns segundos.
#[tauri::command]
pub async fn prisma_set(
    state: State<'_, AppState>,
    game_id: Option<i64>,
    change: PrismaSet,
) -> CmdResult<PrismaSetReply> {
    let cancel_invite = matches!(change, PrismaSet::InviteCancel);
    let core = state.core.clone();
    let res = tauri::async_runtime::spawn_blocking(move || core.prisma_set(game_id.unwrap_or(0), change))
        .await
        .map_err(join_error)??;
    if cancel_invite {
        state.social.cancel_invite();
    }
    Ok(res)
}

/// Tela cheia aberta ou fechada: segura ou devolve o perfil Base do controle no Prisma.
#[tauri::command]
pub async fn prisma_pad_base(state: State<'_, AppState>, on: bool) -> CmdResult<()> {
    let core = state.core.clone();
    Ok(
        tauri::async_runtime::spawn_blocking(move || core.prisma_pad_base(on))
            .await
            .map_err(join_error)??,
    )
}

/// Exes que podem ser o do jogo (lê a pasta de instalação).
#[tauri::command]
pub async fn prisma_exe_candidates(
    state: State<'_, AppState>,
    game_id: i64,
) -> CmdResult<Vec<String>> {
    let core = state.core.clone();
    Ok(
        tauri::async_runtime::spawn_blocking(move || core.prisma_exe_candidates(game_id))
            .await
            .map_err(join_error)??,
    )
}

#[tauri::command]
pub async fn prisma_set_exe(
    state: State<'_, AppState>,
    game_id: i64,
    exe: String,
) -> CmdResult<()> {
    let core = state.core.clone();
    Ok(
        tauri::async_runtime::spawn_blocking(move || core.prisma_set_exe(game_id, &exe))
            .await
            .map_err(join_error)??,
    )
}

#[tauri::command]
pub async fn prisma_learn_more(state: State<'_, AppState>) -> CmdResult<()> {
    Ok(state.core.prisma_learn_more()?)
}

#[tauri::command]
pub async fn prisma_files_status(
    state: State<'_, AppState>,
) -> CmdResult<launcher_core::prisma::PrismaFilesStatus> {
    let core = state.core.clone();
    Ok(
        tauri::async_runtime::spawn_blocking(move || core.prisma_files_status())
            .await
            .map_err(join_error)??,
    )
}

#[tauri::command]
pub async fn prisma_files_set_active(state: State<'_, AppState>, on: bool) -> CmdResult<()> {
    let core = state.core.clone();
    Ok(
        tauri::async_runtime::spawn_blocking(move || core.prisma_files_set_active(on))
            .await
            .map_err(join_error)??,
    )
}

#[tauri::command]
pub async fn prisma_files_add(state: State<'_, AppState>, paths: Vec<String>) -> CmdResult<()> {
    let core = state.core.clone();
    Ok(
        tauri::async_runtime::spawn_blocking(move || core.prisma_files_add(paths))
            .await
            .map_err(join_error)??,
    )
}

#[tauri::command]
pub async fn prisma_files_remove(state: State<'_, AppState>, id: u64) -> CmdResult<()> {
    let core = state.core.clone();
    Ok(
        tauri::async_runtime::spawn_blocking(move || core.prisma_files_remove(id))
            .await
            .map_err(join_error)??,
    )
}

#[tauri::command]
pub async fn prisma_files_download(
    state: State<'_, AppState>,
    peer_id: String,
    share_id: u64,
    dest: Option<String>,
) -> CmdResult<u64> {
    let core = state.core.clone();
    Ok(
        tauri::async_runtime::spawn_blocking(move || {
            core.prisma_files_download(peer_id, share_id, dest)
        })
        .await
        .map_err(join_error)??,
    )
}

#[tauri::command]
pub async fn prisma_files_cancel(state: State<'_, AppState>, transfer_id: u64) -> CmdResult<()> {
    let core = state.core.clone();
    Ok(
        tauri::async_runtime::spawn_blocking(move || core.prisma_files_cancel(transfer_id))
            .await
            .map_err(join_error)??,
    )
}

/// Monta o relatório de bug: o endereço do GitHub com o texto, a máquina e o fim do registro, limpos de
/// nome de usuário, nome do PC e caminhos. A interface abre o endereço no navegador.
#[tauri::command]
pub fn bug_report(
    app: AppHandle,
    state: State<'_, AppState>,
    area: String,
    what: String,
    steps: String,
    photo: bool,
    lang: String,
) -> launcher_core::report::Ready {
    let version = app.package_info().version.to_string();
    let machine = format!(
        "Build: {}
Windows {}
Language: {lang}
",
        if cfg!(debug_assertions) { "debug" } else { "release" },
        std::env::consts::ARCH,
    );
    let report = launcher_core::report::Report { area, what, steps, photo, version };
    report.prepare(&machine, &launcher_core::report::log_tail(&state.logs))
}

/// Abriu com `--fullscreen`? Devolve uma vez e zera, para recarregar a página não repetir.
#[tauri::command]
pub fn start_fullscreen(state: State<'_, AppState>) -> bool {
    state
        .start_fullscreen
        .swap(false, std::sync::atomic::Ordering::Relaxed)
}

/// Sessões que começam em `from..=to` (de um jogo, ou de todos), da mais nova para a mais antiga.
#[tauri::command]
pub async fn sessions_list(
    state: State<'_, AppState>,
    from: i64,
    to: i64,
    game_id: Option<i64>,
) -> CmdResult<Vec<SessionRow>> {
    Ok(state.core.sessions_list(from, to, game_id)?)
}

/// Sessão posta à mão. Devolve o id dela.
#[tauri::command]
pub async fn session_add(
    state: State<'_, AppState>,
    game_id: i64,
    started_at: i64,
    ended_at: i64,
    note: Option<String>,
) -> CmdResult<i64> {
    Ok(state.core.session_add(game_id, started_at, ended_at, note.as_deref())?)
}

#[tauri::command]
pub async fn session_edit(
    state: State<'_, AppState>,
    id: i64,
    started_at: i64,
    ended_at: i64,
    note: Option<String>,
) -> CmdResult<()> {
    Ok(state.core.session_edit(id, started_at, ended_at, note.as_deref())?)
}

#[tauri::command]
pub async fn session_delete(state: State<'_, AppState>, id: i64) -> CmdResult<()> {
    Ok(state.core.session_delete(id)?)
}

/// Capturas e conquistas do jogo em `from..=to`, para a linha do tempo.
#[tauri::command]
pub async fn session_events(
    state: State<'_, AppState>,
    game_id: i64,
    from: i64,
    to: i64,
) -> CmdResult<SessionEvents> {
    let core = state.core.clone();
    Ok(
        tauri::async_runtime::spawn_blocking(move || core.session_events(game_id, from, to))
            .await
            .map_err(join_error)??,
    )
}

/// Grava o CSV exportado no `path` do diálogo de salvar ou, sem ele (TV), em
/// `Documentos\Prisma Launcher\<name>`. Devolve o caminho gravado.
#[tauri::command]
pub async fn save_csv(path: Option<String>, name: String, contents: String) -> CmdResult<String> {
    let target = csv_target(path, &name, launcher_core::sys::thumbs::documents_folder())?;
    std::fs::write(&target, contents).map_err(CoreError::Io)?;
    Ok(target.display().to_string())
}

/// Onde o CSV vai: o caminho escolhido (só `.csv`) ou `<docs>\Prisma Launcher\<name>`, com `name` um nome
/// de arquivo `.csv` sem pasta (vem do front, não pode escapar da pasta).
fn csv_target(path: Option<String>, name: &str, docs: Option<PathBuf>) -> Result<PathBuf, CoreError> {
    let is_csv = |p: &Path| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("csv"));
    let bad = |what: &str| CoreError::InvalidArgument(format!("{what} is not a .csv file"));
    if let Some(p) = path.map(PathBuf::from) {
        return if is_csv(&p) { Ok(p) } else { Err(bad("path")) };
    }
    if Path::new(name).file_name().is_none_or(|f| f != name) || !is_csv(Path::new(name)) {
        return Err(bad("name"));
    }
    let dir = docs
        .ok_or_else(|| CoreError::Io(std::io::Error::other("no Documents folder")))?
        .join("Prisma Launcher");
    std::fs::create_dir_all(&dir).map_err(CoreError::Io)?;
    Ok(dir.join(name))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn csv_goes_only_to_csv_files() {
        let base = std::env::temp_dir().join(format!("prisma-csv-{}", std::process::id()));
        let docs = || Some(base.clone());
        let chosen = base.join("x.CSV").display().to_string();
        assert_eq!(csv_target(Some(chosen.clone()), "y.csv", None).unwrap(), PathBuf::from(chosen));
        assert!(matches!(csv_target(Some("C:/a.exe".into()), "y.csv", docs()), Err(CoreError::InvalidArgument(_))));
        let tv = csv_target(None, "sessoes.csv", docs()).unwrap();
        assert_eq!(tv, base.join("Prisma Launcher").join("sessoes.csv"));
        assert!(tv.parent().unwrap().is_dir());
        for name in ["../x.csv", "a/b.csv", "C:x.csv", "x.txt", ""] {
            assert!(csv_target(None, name, docs()).is_err(), "{name}");
        }
        std::fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn page_name_parses() {
        assert!(matches!(parse_page("meter"), Ok(Page::Meter)));
        assert!(matches!(parse_page("share"), Ok(Page::Share)));
        assert!(matches!(parse_page("game_profile"), Ok(Page::GameProfile)));
        assert!(matches!(parse_page("energy"), Ok(Page::Energy)));
        assert!(matches!(parse_page("fullscreen"), Ok(Page::Fullscreen)));
        assert!(matches!(parse_page("sound"), Ok(Page::Sound)));
        assert!(matches!(parse_page("hdr"), Ok(Page::Hdr)));
        assert!(matches!(parse_page("nvidia"), Ok(Page::Nvidia)));
        assert!(matches!(parse_page("capture"), Ok(Page::Capture)));
        assert!(matches!(parse_page("controllers"), Ok(Page::Controllers)));
        assert!(matches!(parse_page("backup"), Ok(Page::Backup)));
        assert!(matches!(parse_page("shaders"), Ok(Page::Shaders)));
        let e = parse_page("x").unwrap_err();
        assert_eq!(e.code(), "invalid_argument");
    }

    #[test]
    fn capture_path_keeps_the_string_as_is() {
        let raw = r"C:\Videos\Prisma\clip 1.mp4".to_string();
        assert_eq!(capture_path(raw.clone()), PathBuf::from(raw));
    }
}

fn join_err(e: impl ToString) -> CoreError {
    CoreError::Io(std::io::Error::other(e.to_string()))
}

#[tauri::command]
pub async fn list_emulators(state: State<'_, AppState>) -> CmdResult<Vec<Emulator>> {
    Ok(state.core.list_emulators()?)
}

#[tauri::command]
pub async fn save_emulator(state: State<'_, AppState>, emulator: Emulator) -> CmdResult<i64> {
    Ok(state.core.save_emulator(&emulator)?)
}

#[tauri::command]
pub async fn delete_emulator(state: State<'_, AppState>, id: i64) -> CmdResult<()> {
    Ok(state.core.delete_emulator(id)?)
}

/// Varre as pastas comuns atrás de emuladores instalados (disco; fora da thread da interface).
#[tauri::command]
pub async fn find_emulators(state: State<'_, AppState>) -> CmdResult<Vec<Emulator>> {
    let core = state.core.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || core.find_emulators()).await.map_err(join_err)??)
}

#[tauri::command]
pub async fn emulator_from_exe(state: State<'_, AppState>, exe: String) -> CmdResult<Emulator> {
    Ok(state.core.emulator_from_exe(&exe))
}

/// O caminho do ícone do exe do emulador, ou nulo (a interface mostra as iniciais).
#[tauri::command]
pub async fn emulator_icon(state: State<'_, AppState>, exe: String) -> CmdResult<Option<String>> {
    // Só exe: o ícone vai para a pasta de mídia, que a página lê; outro arquivo viraria miniatura legível.
    if !exe.trim().to_ascii_lowercase().ends_with(".exe") {
        return Ok(None);
    }
    let core = state.core.clone();
    let icon = tauri::async_runtime::spawn_blocking(move || core.emulator_icon(&exe)).await.map_err(join_err)??;
    Ok(icon.map(|p| p.to_string_lossy().into_owned()))
}

#[tauri::command]
pub async fn emulator_defaults(state: State<'_, AppState>) -> CmdResult<std::collections::BTreeMap<String, i64>> {
    Ok(state.core.emulator_defaults()?)
}

#[tauri::command]
pub async fn set_emulator_default(state: State<'_, AppState>, platform: String, profile: Option<i64>) -> CmdResult<()> {
    Ok(state.core.set_emulator_default(&platform, profile)?)
}

#[tauri::command]
pub async fn list_rom_folders(state: State<'_, AppState>) -> CmdResult<Vec<RomFolder>> {
    Ok(state.core.list_rom_folders()?)
}

#[tauri::command]
pub async fn save_rom_folder(state: State<'_, AppState>, folder: RomFolder) -> CmdResult<i64> {
    Ok(state.core.save_rom_folder(&folder)?)
}

#[tauri::command]
pub async fn delete_rom_folder(state: State<'_, AppState>, id: i64) -> CmdResult<()> {
    Ok(state.core.delete_rom_folder(id)?)
}

/// Varre agora as pastas pedidas (sem `ids`, as que estão na hora). Os metadados dos jogos novos
/// vêm depois, em segundo plano: o diálogo não espera o IGDB.
#[tauri::command]
pub async fn scan_roms(state: State<'_, AppState>, ids: Option<Vec<i64>>) -> CmdResult<()> {
    let core = state.core.clone();
    let scanner = core.clone();
    tauri::async_runtime::spawn_blocking(move || scanner.scan_roms(ids)).await.map_err(join_err)??;
    tauri::async_runtime::spawn(async move {
        core.process_metadata().await;
    });
    Ok(())
}

/// O que a fila de metadados fez, está fazendo e vai fazer (popover do contador da barra).
#[tauri::command]
pub async fn metadata_queue(state: State<'_, AppState>) -> CmdResult<launcher_core::metadata::QueueSnapshot> {
    Ok(state.core.metadata_queue()?)
}

/// Busca os metadados e a arte que faltam, em segundo plano: a janela não espera os provedores.
fn spawn_metadata_run(core: std::sync::Arc<launcher_core::Core>) {
    tauri::async_runtime::spawn(async move {
        core.process_metadata().await;
        core.backfill_art().await;
        let palettes = core.clone();
        if let Err(e) = tauri::async_runtime::spawn_blocking(move || palettes.backfill_palettes()).await {
            tracing::error!("palette task failed: {e}");
        }
    });
}

/// Apaga os textos e as artes baixadas e busca tudo de novo. Devolve quantos jogos voltaram para a fila.
#[tauri::command]
pub async fn clear_metadata(state: State<'_, AppState>) -> CmdResult<usize> {
    let core = state.core.clone();
    let wiper = core.clone();
    let n = tauri::async_runtime::spawn_blocking(move || wiper.clear_metadata()).await.map_err(join_err)??;
    spawn_metadata_run(core);
    Ok(n)
}

/// Volta para a fila os jogos que ficaram sem metadados e roda a fila. Devolve quantos voltaram.
#[tauri::command]
pub async fn requeue_missing_metadata(state: State<'_, AppState>) -> CmdResult<usize> {
    let n = state.core.requeue_missing_metadata()?;
    if n > 0 {
        spawn_metadata_run(state.core.clone());
    }
    Ok(n)
}

/// Volta os jogos escolhidos para a fila de metadados e roda a fila.
#[tauri::command]
pub async fn requeue_games_metadata(state: State<'_, AppState>, ids: Vec<i64>) -> CmdResult<usize> {
    let n = state.core.requeue_games_metadata(&ids)?;
    if n > 0 {
        spawn_metadata_run(state.core.clone());
    }
    Ok(n)
}

#[tauri::command]
pub async fn emulator_platforms(state: State<'_, AppState>) -> CmdResult<Vec<String>> {
    Ok(state.core.emulator_platforms()?)
}

/// As ROMs que a pasta daria, sem cadastrar (disco; fora da thread da interface).
#[tauri::command]
pub async fn preview_roms(state: State<'_, AppState>, folder: RomFolder) -> CmdResult<Vec<RomPreview>> {
    let core = state.core.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || core.preview_roms(&folder)).await.map_err(join_err)??)
}
