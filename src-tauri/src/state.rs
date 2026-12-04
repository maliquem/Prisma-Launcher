use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use launcher_core::Core;
use launcher_core::events::CoreEvent;
use launcher_core::launch::POLL_SECS;
use launcher_core::paths::Paths;
use launcher_core::storage;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tracing_appender::non_blocking::WorkerGuard;

/// Pasta do launcher dentro de `%APPDATA%` e `%LOCALAPPDATA%`.
const APP_DIR: &str = "Prisma Launcher";

/// Estado compartilhado pelos comandos.
pub struct AppState {
    pub core: Arc<Core>,
    /// Há uma atualização da biblioteca em andamento?
    pub refreshing: Arc<AtomicBool>,
    /// Há uma busca de conquistas de todos os jogos em andamento?
    pub achievements_refreshing: Arc<AtomicBool>,
    /// Foi o lançamento de um jogo que mandou a janela para a bandeja?
    pub return_mark: Arc<ReturnMark>,
    /// O app abriu com `--fullscreen`? O frontend lê e zera uma vez (`start_fullscreen`).
    pub start_fullscreen: AtomicBool,
    /// A parte social (Plano 10), ligada ou não.
    pub social: Arc<crate::social::SocialHub>,
    /// Pasta dos registros, para o relatório de bug.
    pub logs: std::path::PathBuf,
    /// Mantém o log em arquivo vivo até o fim do programa.
    pub _log_guard: Option<WorkerGuard>,
}

/// `--fullscreen` em qualquer posição da linha de comando pede a tela cheia (modo TV).
pub fn wants_fullscreen(args: &[String]) -> bool {
    args.iter().any(|a| a == "--fullscreen")
}

/// Aberto pelo Windows com "abrir escondido": a janela fica na bandeja.
pub fn wants_minimized(args: &[String]) -> bool {
    args.iter()
        .any(|a| a == launcher_core::sys::autostart::MINIMIZED_ARG)
}

/// Onde os dados estão nesta abertura, decidido uma vez só (a mudança pedida roda aqui).
static STORAGE: OnceLock<Storage> = OnceLock::new();

pub struct Storage {
    pub resolved: storage::Resolved,
    /// Onde os dados ficam no modo instalado (`%APPDATA%` e `%LOCALAPPDATA%`).
    pub installed: storage::Layout,
    pub exe: PathBuf,
}

impl Storage {
    pub fn exe_dir(&self) -> &Path {
        self.exe.parent().unwrap_or(Path::new("."))
    }
}

/// Os dados do modo instalado: `%APPDATA%\Prisma Launcher` (banco) e `%LOCALAPPDATA%\Prisma Launcher`.
fn installed_layout(app: &AppHandle) -> tauri::Result<storage::Layout> {
    Ok(storage::Layout {
        roaming: app.path().data_dir()?.join(APP_DIR),
        local: app.path().local_data_dir()?.join(APP_DIR),
    })
}

pub fn storage(app: &AppHandle) -> Result<&'static Storage, Box<dyn std::error::Error>> {
    if let Some(s) = STORAGE.get() {
        return Ok(s);
    }
    let exe = std::env::current_exe()?;
    let installed = installed_layout(app)?;
    let resolved = storage::resolve(exe.parent().unwrap_or(Path::new(".")), &installed);
    Ok(STORAGE.get_or_init(|| Storage { resolved, installed, exe }))
}

/// Raiz dos dados locais: `%LOCALAPPDATA%\Prisma Launcher`, ou `data` ao lado do exe no modo portátil.
pub fn local_dir(app: &AppHandle) -> Result<PathBuf, Box<dyn std::error::Error>> {
    Ok(storage(app)?.resolved.layout.local.clone())
}

/// Banco em `roaming`, logs em `local`, mídia onde foi escolhida (`storage`).
pub fn resolve_paths(app: &AppHandle) -> Result<Paths, Box<dyn std::error::Error>> {
    let r = &storage(app)?.resolved;
    Ok(prepare_paths(&r.layout, r.media.clone())?)
}

/// Cria as pastas e devolve os caminhos. A de logs porque o núcleo exige que ela exista
/// antes de `init_logging`; a de mídia porque o escopo do protocolo `asset:` só vale para pasta
/// que já está no disco: o Tauri compara o caminho canônico (`\\?\C:\...`) e só chega a essa
/// forma canonicalizando a pasta de verdade.
fn prepare_paths(layout: &storage::Layout, media: PathBuf) -> std::io::Result<Paths> {
    let logs = layout.local.join("logs");
    std::fs::create_dir_all(&layout.roaming)?;
    std::fs::create_dir_all(&logs)?;
    std::fs::create_dir_all(&media)?;
    Ok(Paths {
        db: layout.db(),
        media,
        logs,
        data: layout.local.clone(),
    })
}

/// Verifica os jogos abertos a cada `POLL_SECS` numa thread própria.
pub fn spawn_tracker_loop(core: Arc<Core>) {
    let spawned = std::thread::Builder::new()
        .name("tracker".into())
        .spawn(move || {
            loop {
                std::thread::sleep(Duration::from_secs(POLL_SECS));
                // Um pânico numa verificação não pode parar a contagem do tempo de jogo.
                if catch_unwind(AssertUnwindSafe(|| core.tick())).is_err() {
                    tracing::error!("tracker tick panicked");
                }
            }
        });
    if let Err(e) = spawned {
        tracing::error!("could not start tracker thread: {e}");
    }
}

/// Renova a cópia de segurança do banco de hora em hora: o launcher vive dias na bandeja, e um
/// desligamento do PC nunca chega à cópia da saída.
pub fn spawn_hourly_db_copy(core: Arc<Core>) {
    let spawned = std::thread::Builder::new().name("copia-banco".into()).spawn(move || {
        // Cópia inicial fora do caminho crítico da abertura da janela.
        std::thread::sleep(Duration::from_secs(2));
        core.save_db_copy();
        loop {
            std::thread::sleep(Duration::from_secs(3600));
            core.save_db_copy();
        }
    });
    if let Err(e) = spawned {
        tracing::error!("could not start db copy thread: {e}");
    }
}

/// A boas-vindas já terminou? Antes disso nada pesado roda (varredura, lojas, metadados).
pub fn welcome_done(core: &Core) -> bool {
    core.get_setting("welcome.done").ok().flatten().as_deref() == Some("true")
}

/// De hora em hora: se alguma pasta de ROMs diária está na hora, varre só essas pastas e busca
/// os metadados dos jogos novos (sem reimportar as lojas).
pub fn spawn_rom_schedule(core: Arc<Core>) {
    let spawned = std::thread::Builder::new().name("roms".into()).spawn(move || loop {
        std::thread::sleep(Duration::from_secs(3600));
        if !welcome_done(&core) || !core.roms_due() {
            continue;
        }
        match core.scan_roms(None) {
            Ok(()) => {
                tauri::async_runtime::block_on(core.process_metadata());
            }
            Err(e) => tracing::warn!("rom schedule failed: {e}"),
        }
    });
    if let Err(e) = spawned {
        tracing::error!("could not start rom schedule thread: {e}");
    }
}

/// Repassa um evento do núcleo para a interface (`core-event`).
pub fn emit_core_event(app: &AppHandle, event: CoreEvent) {
    if let Err(e) = app.emit("core-event", event) {
        tracing::warn!("emitting core-event failed: {e}");
    }
}

/// A janela volta ao fim do jogo? Só se foi o lançamento que a mandou para a bandeja e nenhum
/// outro jogo segue acompanhado (esperando abrir ou em sessão). Se a usuária escondeu ou mostrou
/// a janela por outro caminho depois disso, a marca já foi apagada e nada é forçado.
pub fn should_return(hidden_by_launch: bool, still_watching: bool) -> bool {
    hidden_by_launch && !still_watching
}

/// Marca "a janela está na bandeja por causa do lançamento". Liga ao esconder no lançamento;
/// apaga quando a janela aparece ou some por qualquer outro caminho.
#[derive(Debug, Default)]
pub struct ReturnMark(AtomicBool);

impl ReturnMark {
    pub fn set_by_launch(&self) {
        self.0.store(true, Ordering::SeqCst);
    }

    pub fn clear(&self) {
        self.0.store(false, Ordering::SeqCst);
    }

    pub fn is_set(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }

    /// No fim de uma sessão: `true` se a janela deve voltar, consumindo a marca. Com outro jogo
    /// ainda acompanhado, a marca fica para o fim dele.
    pub fn take_on_session_end(&self, still_watching: bool) -> bool {
        should_return(self.is_set(), still_watching) && self.0.swap(false, Ordering::SeqCst)
    }
}

/// Decide fora do callback de eventos se a janela volta no fim de uma sessão: o callback roda
/// com o acompanhamento travado, e saber se outro jogo segue aberto precisa dessa trava.
pub fn spawn_return_on_session_end(app: AppHandle, core: Arc<Core>, mark: Arc<ReturnMark>) {
    tauri::async_runtime::spawn_blocking(move || {
        if mark.take_on_session_end(core.has_active_session()) {
            crate::tray::show_main(&app);
        }
    });
}

/// Trabalho que um evento do núcleo pede além de ser repassado à interface.
#[derive(Debug, PartialEq, Eq)]
pub enum FollowUp {
    /// Buscar de novo as conquistas deste jogo.
    Achievements(i64),
}

/// Decide, sem efeito colateral, o que um evento pede em segundo plano.
pub fn follow_up(ev: &CoreEvent) -> Option<FollowUp> {
    match ev {
        CoreEvent::SessionEnded { game_id, .. } => Some(FollowUp::Achievements(*game_id)),
        _ => None,
    }
}

/// Executa o trabalho pedido por `follow_up` fora do callback de eventos, que não pode bloquear.
pub fn spawn_follow_up(core: Arc<Core>, work: FollowUp) {
    tauri::async_runtime::spawn(async move {
        match work {
            FollowUp::Achievements(id) => {
                core.refresh_achievements(Some(id)).await;
            }
        }
    });
}

/// Trabalho em segundo plano em curso, lido pela interface ao abrir. Os eventos da
/// atualização de abertura saem antes de a janela ouvir; este retrato cobre esse intervalo.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryActivity {
    /// Atualização da biblioteca (importação, metadados e paletas) em andamento.
    pub refreshing: bool,
    /// Busca de conquistas de todos os jogos em andamento.
    pub achievements_refreshing: bool,
}

/// Lê as marcas de atividade sem mexer nelas.
pub fn library_activity(
    refreshing: &AtomicBool,
    achievements_refreshing: &AtomicBool,
) -> LibraryActivity {
    LibraryActivity {
        refreshing: refreshing.load(Ordering::SeqCst),
        achievements_refreshing: achievements_refreshing.load(Ordering::SeqCst),
    }
}

/// Marca de "atualizando"; solta a marca ao sair de escopo, mesmo se a tarefa falhar.
pub struct RefreshGuard(Arc<AtomicBool>);

impl RefreshGuard {
    /// `None` se já houver uma atualização em andamento.
    pub fn try_start(flag: &Arc<AtomicBool>) -> Option<RefreshGuard> {
        if flag.swap(true, Ordering::SeqCst) {
            None
        } else {
            Some(RefreshGuard(flag.clone()))
        }
    }
}

impl Drop for RefreshGuard {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

/// Importa as fontes, busca metadados e paletas numa tarefa em segundo plano, entre os
/// eventos `refreshStarted` e `refreshFinished`; depois dispara a passada de conquistas
/// (`Core::refresh_due_achievements`) como tarefa à parte, para ela não prender a marca de
/// "atualizando". Se já houver uma atualização em curso, não faz nada nem emite eventos e devolve
/// `false`.
pub fn spawn_refresh(
    app: &AppHandle,
    core: Arc<Core>,
    refreshing: &Arc<AtomicBool>,
    achievements_refreshing: &Arc<AtomicBool>,
) -> bool {
    let Some(guard) = RefreshGuard::try_start(refreshing) else {
        return false;
    };
    let app = app.clone();
    let achievements_refreshing = achievements_refreshing.clone();
    tauri::async_runtime::spawn(async move {
        emit_core_event(&app, CoreEvent::RefreshStarted);
        let importer = core.clone();
        let imported = match tauri::async_runtime::spawn_blocking(move || importer.import_library())
            .await
        {
            Ok(()) => {
                core.process_metadata().await;
                // Completa a arte que faltou, perguntando cada provedor uma vez por tipo.
                let artes = core.backfill_art().await;
                if artes > 0 {
                    tracing::info!("artes completadas: {artes}");
                }
                let palettes = core.clone();
                if let Err(e) =
                    tauri::async_runtime::spawn_blocking(move || palettes.backfill_palettes()).await
                {
                    tracing::error!("palette task failed: {e}");
                }
                true
            }
            Err(e) => {
                tracing::error!("import task failed: {e}");
                false
            }
        };
        // Solta a marca antes do aviso, para que a interface possa pedir outra logo em seguida.
        drop(guard);
        emit_core_event(&app, CoreEvent::RefreshFinished);
        if imported {
            // Jogos comprados nas lojas (de 6 em 6 h) antes das conquistas, para os novos entrarem na busca.
            let stores = core.clone();
            if tauri::async_runtime::spawn(async move {
                if stores.refresh_stores_if_due().await > 0 {
                    stores.process_metadata().await;
                }
            })
            .await
            .is_err()
            {
                tracing::error!("stores task failed");
            }
            spawn_achievements(core, &achievements_refreshing);
        }
    });
    true
}

/// Atualiza as lojas em segundo plano (botão e fim do login): metadados dos jogos novos e, se entrou jogo
/// ou a conta acabou de entrar (`after_login`), as conquistas, para aparecerem já agora e não só na
/// próxima abertura do app.
pub fn spawn_stores_refresh(core: Arc<Core>, achievements_refreshing: &Arc<AtomicBool>, after_login: bool) {
    // Login feito na boas-vindas: as lojas vêm junto da varredura, ao sair do resumo (mesmo dentro das 6 h).
    if !welcome_done(&core) {
        core.stores_due_now();
        return;
    }
    let achievements_refreshing = achievements_refreshing.clone();
    tauri::async_runtime::spawn(async move {
        let added = core.refresh_stores().await;
        if added > 0 {
            core.process_metadata().await;
        }
        // Conta nova: busca todos. Só jogo novo: a passada de fundo já o inclui.
        if after_login {
            core.want_all_achievements();
        }
        if added > 0 || after_login {
            spawn_achievements(core, &achievements_refreshing);
        }
    });
}

/// Passada de conquistas numa tarefa própria. Duas nunca se sobrepõem: com uma em andamento, o
/// pedido devolve `false`; se era de buscar todos (`want_all_achievements`), roda logo em seguida.
pub fn spawn_achievements(core: Arc<Core>, achievements_refreshing: &Arc<AtomicBool>) -> bool {
    let Some(guard) = RefreshGuard::try_start(achievements_refreshing) else {
        tracing::debug!("achievements refresh already running; request skipped");
        return false;
    };
    let flag = achievements_refreshing.clone();
    tauri::async_runtime::spawn(async move {
        let pass = || {
            let core = core.clone();
            async move {
                core.refresh_due_achievements().await;
            }
        };
        repeat_while_wanted(&flag, guard, pass, || core.wants_all_achievements()).await;
    });
    true
}

/// Roda `pass` e repete enquanto `wanted` pedir. A marca é solta antes de olhar o pedido: quem
/// pedir depois disso começa a própria tarefa.
async fn repeat_while_wanted<F: std::future::Future<Output = ()>>(
    flag: &Arc<AtomicBool>,
    mut guard: RefreshGuard,
    pass: impl Fn() -> F,
    wanted: impl Fn() -> bool,
) {
    loop {
        pass().await;
        drop(guard);
        if !wanted() {
            break;
        }
        let Some(next) = RefreshGuard::try_start(flag) else { break };
        guard = next;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wants_fullscreen_reads_the_flag_anywhere() {
        let a = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert!(wants_fullscreen(&a(&["prisma.exe", "--fullscreen"])));
        assert!(wants_fullscreen(&a(&["prisma.exe", "--fullscreen", "x"])));
        assert!(!wants_fullscreen(&a(&["prisma.exe"])));
    }

    #[test]
    fn wants_minimized_reads_the_flag_anywhere() {
        let a = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert!(wants_minimized(&a(&["prisma.exe", "--minimized"])));
        assert!(!wants_minimized(&a(&["prisma.exe", "--fullscreen"])));
    }

    /// A janela nasce escondida (`visible: false`) e o `setup` a mostra, a não ser com
    /// `--minimized`; sem isso ela pisca na tela antes de ir para a bandeja.
    #[test]
    fn main_window_starts_hidden() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(conf["app"]["windows"][0]["visible"], serde_json::json!(false));
    }

    /// A janela abre no meio da tela, não onde o Windows a puser (junto do mouse). Não guardamos a
    /// posição da última vez, então centrar sempre vale.
    #[test]
    fn main_window_opens_centered() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(conf["app"]["windows"][0]["center"], serde_json::json!(true));
    }

    /// O escopo do protocolo `asset:` tem de usar uma variável que o Tauri conhece e apontar
    /// para a mesma pasta de mídia de `resolve_paths`; senão toda imagem do cache é bloqueada.
    #[test]
    fn asset_scope_covers_media_dir() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let scope = conf["app"]["security"]["assetProtocol"]["scope"]
            .as_array()
            .unwrap();
        let expected = format!(
            "{}/{APP_DIR}/media/**",
            tauri::path::BaseDirectory::LocalData.variable()
        );
        assert_eq!(scope, &[serde_json::Value::String(expected)]);
    }

    /// A pasta de mídia tem de existir já na subida: o escopo do protocolo `asset:` compara
    /// o caminho canônico, e o Tauri só monta esse padrão se a pasta estiver no disco quando
    /// o app sobe. Criada depois (na primeira imagem baixada), a sessão inteira fica sem arte.
    #[test]
    fn prepare_paths_creates_media_dir() {
        let base = std::env::temp_dir().join(format!("prisma-paths-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let layout = storage::Layout { roaming: base.join("roaming"), local: base.join("local") };
        let paths = prepare_paths(&layout, layout.default_media()).unwrap();
        assert!(paths.media.is_dir(), "pasta de mídia não foi criada");
        assert!(paths.logs.is_dir(), "pasta de logs não foi criada");
        assert!(paths.db.parent().unwrap().is_dir());
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn returns_only_when_the_launch_hid_the_window() {
        assert!(should_return(true, false));
        assert!(!should_return(false, false), "escondida à mão: não força");
        assert!(!should_return(true, true), "outro jogo segue acompanhado");
        assert!(!should_return(false, true));
    }

    #[test]
    fn return_mark_is_consumed_once() {
        let mark = ReturnMark::default();
        assert!(
            !mark.take_on_session_end(false),
            "sem lançamento, nada volta"
        );
        mark.set_by_launch();
        assert!(!mark.take_on_session_end(true), "espera o último jogo");
        assert!(mark.is_set());
        assert!(mark.take_on_session_end(false));
        assert!(!mark.is_set());
        assert!(!mark.take_on_session_end(false), "só uma vez");
    }

    #[test]
    fn manual_show_or_hide_clears_the_mark() {
        let mark = ReturnMark::default();
        mark.set_by_launch();
        mark.clear();
        assert!(!mark.take_on_session_end(false));
    }

    #[test]
    fn session_end_requests_achievement_refresh() {
        let ended = CoreEvent::SessionEnded {
            game_id: 7,
            seconds: 60,
        };
        assert!(matches!(follow_up(&ended), Some(FollowUp::Achievements(7))));
        assert!(follow_up(&CoreEvent::RefreshFinished).is_none());
    }

    #[test]
    fn achievements_pass_has_its_own_mark() {
        let library = Arc::new(AtomicBool::new(false));
        let achievements = Arc::new(AtomicBool::new(false));
        let _lib = RefreshGuard::try_start(&library).expect("library refresh starts");
        let first =
            RefreshGuard::try_start(&achievements).expect("achievements run beside the library");
        assert!(RefreshGuard::try_start(&achievements).is_none());
        drop(first);
        assert!(RefreshGuard::try_start(&achievements).is_some());
    }

    #[test]
    fn request_during_a_pass_runs_right_after() {
        let flag = Arc::new(AtomicBool::new(false));
        let guard = RefreshGuard::try_start(&flag).expect("pass starts");
        let passes = std::cell::Cell::new(0);
        tauri::async_runtime::block_on(repeat_while_wanted(
            &flag,
            guard,
            || {
                assert!(flag.load(Ordering::SeqCst), "a passada roda com a marca");
                passes.set(passes.get() + 1);
                async {}
            },
            || {
                // Com a marca presa aqui, um clique agora seria recusado e se perderia.
                assert!(!flag.load(Ordering::SeqCst), "marca solta ao olhar o pedido");
                passes.get() < 2
            },
        ));
        assert_eq!(passes.get(), 2);
        assert!(!flag.load(Ordering::SeqCst));
    }

    #[test]
    fn activity_reflects_running_marks() {
        let library = Arc::new(AtomicBool::new(false));
        let achievements = Arc::new(AtomicBool::new(false));
        assert_eq!(
            library_activity(&library, &achievements),
            LibraryActivity {
                refreshing: false,
                achievements_refreshing: false
            }
        );
        let guard = RefreshGuard::try_start(&library).expect("refresh starts");
        let snapshot = library_activity(&library, &achievements);
        assert!(snapshot.refreshing);
        assert!(!snapshot.achievements_refreshing);
        // Ler não toma a marca: outra atualização continua recusada.
        assert!(RefreshGuard::try_start(&library).is_none());
        drop(guard);
        assert!(!library_activity(&library, &achievements).refreshing);
        let _ach = RefreshGuard::try_start(&achievements).expect("achievements start");
        assert!(library_activity(&library, &achievements).achievements_refreshing);
    }

    #[test]
    fn activity_serializes_in_camel_case() {
        let json = serde_json::to_value(LibraryActivity {
            refreshing: true,
            achievements_refreshing: false,
        })
        .unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "refreshing": true, "achievementsRefreshing": false })
        );
    }

    #[test]
    fn only_one_refresh_at_a_time() {
        let flag = Arc::new(AtomicBool::new(false));
        let first = RefreshGuard::try_start(&flag).expect("first refresh starts");
        assert!(
            RefreshGuard::try_start(&flag).is_none(),
            "second is ignored while running"
        );
        drop(first);
        assert!(
            RefreshGuard::try_start(&flag).is_some(),
            "free again after the first ends"
        );
    }
}
