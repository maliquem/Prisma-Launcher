use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

use crate::clock::Clock;
use crate::events::{CoreEvent, EventSink};
use crate::library::{Db, Game, Sessions, Settings};
use crate::sys::input::InputProbe;
use crate::sys::processes::ProcessLister;

pub const POLL_SECS: u64 = 2;
pub const START_TIMEOUT_SECS: i64 = 180;
pub const END_GRACE_SECS: i64 = 5;
pub const HEARTBEAT_SECS: i64 = 60;

/// Aviso de início e fim de um jogo, para quem quiser acompanhar o processo (a ponte
/// com o Prisma).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum GameSignal {
    Started {
        pid: u32,
        exe: PathBuf,
        name: String,
    },
    Stopped {
        pid: u32,
    },
}

pub type GameSignalSink = Arc<dyn Fn(GameSignal) + Send + Sync>;

/// Configuração com o último exe visto do jogo: o Prisma guarda as opções por exe, e jogos
/// abertos por URI (Steam) só mostram o exe quando rodam.
pub fn exe_key(game_id: i64) -> String {
    format!("game.{game_id}.exe")
}

fn remember_exe(db: &Db, game_id: i64, exe: &Path) -> bool {
    let key = exe_key(game_id);
    let next = exe.to_string_lossy();
    if Settings::get(db, &key).ok().flatten().as_deref() == Some(next.as_ref()) {
        return false;
    }
    if let Err(e) = Settings::set(db, &key, &next) {
        tracing::warn!("saving exe of game {game_id}: {e}");
        return false;
    }
    true
}

/// O que fazer com o trecho ausente da sessão neste tick.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AfkAction {
    Keep,
    /// Abre um trecho começando neste instante (a última entrada).
    Open(i64),
    /// Fecha o trecho aberto neste instante (a hora em que a pessoa mexeu).
    Close(i64),
}

/// A regra do ausente: parada há `limit` segundos ou mais abre o trecho na última entrada; trecho aberto e
/// entrada recente fecha na hora da entrada.
pub fn afk_step(open: bool, idle: i64, limit: i64, now: i64) -> AfkAction {
    match (open, idle >= limit) {
        (false, true) => AfkAction::Open(now - idle),
        (true, false) => AfkAction::Close(now - idle),
        _ => AfkAction::Keep,
    }
}

/// As configurações `sessions.*` do ausente: o limite em segundos (`None` = desligado) e se o jogo fora da
/// frente conta como sem entrada.
fn afk_settings(db: &Db) -> (Option<i64>, bool) {
    let get = |k: &str| Settings::get(db, k).ok().flatten();
    let on = get("sessions.afk").as_deref() != Some("off");
    let minutes = get("sessions.afk_minutes").and_then(|v| v.parse::<i64>().ok()).filter(|m| *m > 0).unwrap_or(10);
    (on.then_some(minutes * 60), get("sessions.afk_background").as_deref() == Some("on"))
}

enum State {
    Waiting {
        since: i64,
    },
    Running {
        session_id: i64,
        started_at: i64,
        last_seen: i64,
        last_touch: i64,
        pid: u32,
        /// Há trecho ausente aberto.
        afk_open: bool,
        /// Último tick com o jogo na frente (só conta com `sessions.afk_background`).
        last_front: i64,
    },
}

/// Como achar o processo do jogo: pela pasta (o padrão), pelo nome do `.exe` ou não acompanhar.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Track {
    Folder(PathBuf),
    ExeName(String),
    None,
}

impl Track {
    /// Dá para achar o processo assim? Pasta ampla demais, nome vazio e `None` não dão.
    pub fn usable(&self) -> bool {
        match self {
            Track::Folder(dir) => trackable(dir),
            Track::ExeName(name) => !name.trim().is_empty(),
            Track::None => false,
        }
    }

    /// Pasta rasa demais para rastrear (`D:\Hades`, `C:\RetroArch-Win64`): vale o nome do exe aberto.
    pub fn or_exe_name(self, exe: Option<&Path>) -> Track {
        match exe.and_then(Path::file_name) {
            Some(f) if matches!(self, Track::Folder(_)) && !self.usable() => Track::ExeName(f.to_string_lossy().into_owned()),
            _ => self,
        }
    }

    fn matches(&self, exe: &Path) -> bool {
        match self {
            // O ajudante que o jogo abre junto (Unity) não é o jogo: o exe dele iria para o Prisma.
            Track::Folder(dir) => belongs_to(exe, dir) && !is_helper(exe),
            Track::ExeName(name) => exe
                .file_name()
                .is_some_and(|f| f.to_string_lossy().eq_ignore_ascii_case(name)),
            Track::None => false,
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct CloseBackup {
    pub game: Option<String>,
    pub emu: Option<String>,
}

impl CloseBackup {
    pub fn is_empty(&self) -> bool {
        self.game.is_none() && self.emu.is_none()
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EndedSession {
    pub game_id: i64,
    pub ran: bool,
    pub backup: Option<CloseBackup>,
}

struct Watched {
    game_id: i64,
    name: String,
    track: Track,
    state: State,
    backup: Option<CloseBackup>,
}

/// Acompanha jogos abertos e grava as sessões. `tick` faz uma verificação.
pub struct Tracker {
    db: Arc<Db>,
    procs: Arc<dyn ProcessLister>,
    clock: Arc<dyn Clock>,
    sink: EventSink,
    signals: GameSignalSink,
    input: Arc<dyn InputProbe>,
    watched: Vec<Watched>,
    /// Jogos que saíram do acompanhamento desde o último `take_ended`.
    ended: Vec<EndedSession>,
    exe_updated: bool,
}

/// O exe pertence à pasta se estiver dentro dela, comparando por componentes
/// de caminho e sem diferenciar maiúsculas (`Hades II` não pertence a `Hades`).
pub fn belongs_to(exe: &Path, install_dir: &Path) -> bool {
    let lower = |p: &Path| PathBuf::from(p.to_string_lossy().to_lowercase());
    lower(exe).starts_with(lower(install_dir))
}

/// Instalador ou utilitário da pasta do jogo (`UnityCrashHandler64.exe`), não o jogo.
pub fn is_helper(exe: &Path) -> bool {
    exe.file_name()
        .is_some_and(|f| crate::sources::manual::is_ignored(&f.to_string_lossy()))
}

/// Só pastas absolutas com ao menos dois níveis depois da raiz (`C:\Jogos\Hades`) são
/// acompanhadas: `C:\` ou um caminho vazio casariam com qualquer processo.
pub fn trackable(install_dir: &Path) -> bool {
    install_dir.is_absolute()
        && install_dir
            .components()
            .filter(|c| matches!(c, Component::Normal(_)))
            .count()
            >= 2
}

impl Tracker {
    pub fn new(
        db: Arc<Db>,
        procs: Arc<dyn ProcessLister>,
        clock: Arc<dyn Clock>,
        sink: EventSink,
        signals: GameSignalSink,
        input: Arc<dyn InputProbe>,
    ) -> Self {
        Self {
            db,
            procs,
            clock,
            sink,
            signals,
            input,
            watched: Vec::new(),
            ended: Vec::new(),
            exe_updated: false,
        }
    }

    /// Passa a acompanhar o jogo. Devolve `false` (e não acompanha) com `Track::None`, nome
    /// vazio ou pasta ampla demais para identificar o processo; `true` se o jogo está sendo
    /// acompanhado (inclusive se já estava).
    pub fn watch(&mut self, game: &Game, track: Track) -> bool {
        self.watch_with_backup(game, track, None)
    }

    pub fn watch_with_backup(
        &mut self,
        game: &Game,
        track: Track,
        backup: Option<CloseBackup>,
    ) -> bool {
        if !track.usable() {
            tracing::warn!(game = game.id, ?track, "processo sem rastreio; o tempo de jogo não será contado");
            return false;
        }
        if let Some(existing) = self.watched.iter_mut().find(|w| w.game_id == game.id) {
            if backup.is_some() {
                existing.backup = backup;
            }
            return true;
        }
        self.watched.push(Watched {
            game_id: game.id,
            name: game.name.clone(),
            track,
            state: State::Waiting {
                since: self.clock.now(),
            },
            backup,
        });
        true
    }

    /// Há algum jogo sendo acompanhado, esperando abrir ou já em sessão?
    pub fn is_watching(&self) -> bool {
        !self.watched.is_empty()
    }

    /// Jogos em sessão agora: `(id, pid)`.
    pub fn running(&self) -> Vec<(i64, u32)> {
        self.watched
            .iter()
            .filter_map(|w| match w.state {
                State::Running { pid, .. } => Some((w.game_id, pid)),
                State::Waiting { .. } => None,
            })
            .collect()
    }

    /// Há algum jogo com sessão em andamento?
    pub fn is_active(&self) -> bool {
        self.watched
            .iter()
            .any(|w| matches!(w.state, State::Running { .. }))
    }

    /// Para de acompanhar tudo, fechando as sessões em andamento no último instante em
    /// que o processo foi visto (o launcher está saindo). Aberturas ainda esperando o
    /// processo são descartadas sem evento.
    pub fn close_all(&mut self) {
        for mut w in self.watched.drain(..) {
            let ran = matches!(w.state, State::Running { .. });
            let backup = if ran { w.backup.take() } else { None };
            self.ended.push(EndedSession { game_id: w.game_id, ran, backup });
            if let State::Running {
                session_id,
                started_at,
                last_seen,
                pid,
                ..
            } = w.state
            {
                if let Err(e) = Sessions::close(&self.db, session_id, last_seen) {
                    tracing::warn!("closing session {session_id} on exit: {e}");
                }
                (self.sink)(CoreEvent::SessionEnded {
                    game_id: w.game_id,
                    seconds: last_seen - started_at,
                });
                (self.signals)(GameSignal::Stopped { pid });
            }
        }
    }

    pub fn has_watched(&self) -> bool {
        !self.watched.is_empty()
    }

    pub fn tick(&mut self) {
        if self.watched.is_empty() {
            return;
        }
        let running = self.procs.running();
        self.tick_with(&running);
    }

    pub fn tick_with(&mut self, running: &[(u32, PathBuf)]) {
        let now = self.clock.now();
        let db = self.db.clone();
        let sink = self.sink.clone();
        let signals = self.signals.clone();
        let mut ended = Vec::new();
        let mut exe_updated = false;
        // Configurações e entrada só com sessão aberta: sem jogo rodando o tick não lê nada disso.
        let (afk_limit, background, idle, front) = if self.is_active() {
            let (limit, background) = afk_settings(&db);
            let front = if background { self.input.foreground_pid() } else { None };
            (limit, background, self.input.idle_secs(), front)
        } else {
            (None, false, 0, None)
        };
        self.watched.retain_mut(|w| {
            let matched = running
                .iter()
                .find(|(_, exe)| w.track.matches(exe));
            let present = matched.is_some();
            match &mut w.state {
                State::Waiting { since } => {
                    if let Some((pid, exe)) = matched {
                        match Sessions::open(&db, w.game_id, now) {
                            Ok(session_id) => {
                                w.state = State::Running {
                                    session_id,
                                    started_at: now,
                                    last_seen: now,
                                    last_touch: now,
                                    pid: *pid,
                                    afk_open: false,
                                    last_front: now,
                                };
                                sink(CoreEvent::SessionStarted { game_id: w.game_id });
                                if remember_exe(&db, w.game_id, exe) {
                                    exe_updated = true;
                                }
                                signals(GameSignal::Started {
                                    pid: *pid,
                                    exe: exe.clone(),
                                    name: w.name.clone(),
                                });
                            }
                            Err(e) => tracing::warn!("opening session for game {}: {e}", w.game_id),
                        }
                        true
                    } else if now - *since >= START_TIMEOUT_SECS {
                        sink(CoreEvent::LaunchTimedOut { game_id: w.game_id });
                        ended.push(EndedSession { game_id: w.game_id, ran: false, backup: None });
                        false
                    } else {
                        true
                    }
                }
                State::Running {
                    session_id,
                    started_at,
                    last_seen,
                    last_touch,
                    pid,
                    afk_open,
                    last_front,
                } => {
                    if present {
                        // O processo avisado saiu mas outro da mesma pasta segue (o lançador
                        // do jogo passou a vez ao exe de verdade): o aviso passa a seguir o vivo.
                        let alive = running
                            .iter()
                            .any(|(p, exe)| *p == *pid && w.track.matches(exe));
                        if let (false, Some((new_pid, new_exe))) = (alive, matched) {
                            signals(GameSignal::Stopped { pid: *pid });
                            *pid = *new_pid;
                            if remember_exe(&db, w.game_id, new_exe) {
                                exe_updated = true;
                            }
                            signals(GameSignal::Started {
                                pid: *new_pid,
                                exe: new_exe.clone(),
                                name: w.name.clone(),
                            });
                        }
                        *last_seen = now;
                        // Fora da frente conta como parado desde a última vez em que o jogo esteve nela.
                        let in_front = front
                            .is_some_and(|f| running.iter().any(|(p, exe)| *p == f && w.track.matches(exe)));
                        if !background || in_front {
                            *last_front = now;
                        }
                        let step = match afk_limit {
                            Some(limit) => afk_step(*afk_open, idle.max(now - *last_front), limit, now),
                            // Desligado no meio de um trecho: ele fecha agora.
                            None => afk_step(*afk_open, 0, 1, now),
                        };
                        let applied = match step {
                            AfkAction::Keep => None,
                            AfkAction::Open(at) => Some(Sessions::afk_open(&db, *session_id, at.max(*started_at))),
                            AfkAction::Close(at) => Some(Sessions::afk_close(&db, *session_id, at)),
                        };
                        match applied {
                            Some(Ok(())) => {
                                *afk_open = matches!(step, AfkAction::Open(_));
                                sink(CoreEvent::SessionChanged { game_id: w.game_id });
                            }
                            Some(Err(e)) => tracing::warn!("afk in session {session_id}: {e}"),
                            None => {}
                        }
                        if now - *last_touch >= HEARTBEAT_SECS {
                            match Sessions::touch(&db, *session_id, now) {
                                Ok(()) => *last_touch = now,
                                Err(e) => tracing::warn!("touching session {session_id}: {e}"),
                            }
                        }
                        true
                    } else if now - *last_seen >= END_GRACE_SECS {
                        if let Err(e) = Sessions::close(&db, *session_id, *last_seen) {
                            tracing::warn!("closing session {session_id}: {e}");
                        }
                        sink(CoreEvent::SessionEnded {
                            game_id: w.game_id,
                            seconds: *last_seen - *started_at,
                        });
                        signals(GameSignal::Stopped { pid: *pid });
                        ended.push(EndedSession { game_id: w.game_id, ran: true, backup: w.backup.take() });
                        false
                    } else {
                        true
                    }
                }
            }
        });
        self.ended.extend(ended);
        if exe_updated {
            self.exe_updated = true;
        }
    }

    /// Os jogos que pararam de ser acompanhados desde a última chamada.
    pub fn take_ended(&mut self) -> Vec<EndedSession> {
        std::mem::take(&mut self.ended)
    }

    /// Algum `game.<id>.exe` mudou desde a última chamada (alimenta `cap::GAMES`).
    pub fn take_exe_updated(&mut self) -> bool {
        std::mem::take(&mut self.exe_updated)
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;
    use crate::clock::FakeClock;
    use crate::library::Games;
    use crate::sources::{ImportedGame, LaunchSpec, SourceId};
    use crate::sys::input::FakeInput;
    use crate::sys::processes::FakeProcesses;

    struct Fixture {
        db: Arc<Db>,
        clock: Arc<FakeClock>,
        procs: Arc<FakeProcesses>,
        events: Arc<Mutex<Vec<CoreEvent>>>,
        signals: Arc<Mutex<Vec<GameSignal>>>,
        tracker: Tracker,
        game: Game,
        input: Arc<FakeInput>,
    }

    const HADES_EXE: &str = r"C:\Games\Hades\x64\Hades.exe";

    fn fixture(start: i64) -> Fixture {
        let db = Arc::new(Db::open_in_memory().unwrap());
        let clock = Arc::new(FakeClock::new(start));
        let procs = Arc::new(FakeProcesses::new());
        let events = Arc::new(Mutex::new(Vec::new()));
        let ev = events.clone();
        let sink: EventSink = Arc::new(move |e| ev.lock().unwrap().push(e));
        let signals = Arc::new(Mutex::new(Vec::new()));
        let sg = signals.clone();
        let signal_sink: GameSignalSink = Arc::new(move |s| sg.lock().unwrap().push(s));
        let imported = ImportedGame {
            source: SourceId::Manual,
            source_id: "hades".into(),
            name: "Hades".into(),
            install_dir: PathBuf::from(r"C:\Games\Hades"),
            launch: LaunchSpec::Uri { uri: "x://".into() },
        };
        let id = Games::reconcile(&db, clock.as_ref(), SourceId::Manual, &[imported])
            .unwrap()
            .added[0];
        let game = Games::get(&db, id).unwrap().unwrap();
        let input = Arc::new(FakeInput::default());
        let mut tracker = Tracker::new(db.clone(), procs.clone(), clock.clone(), sink, signal_sink, input.clone());
        tracker.watch(&game, Track::Folder(game.install_dir.clone()));
        Fixture {
            db,
            clock,
            procs,
            events,
            signals,
            tracker,
            game,
            input,
        }
    }

    impl Fixture {
        /// Avança o relógio de 2 em 2 s até `t`, chamando `tick` a cada passo.
        fn run_to(&mut self, t: i64) {
            while self.clock.now() < t {
                self.clock.advance(2);
                self.tracker.tick();
            }
        }
        fn game_running(&self, on: bool) {
            self.procs.set(if on {
                vec![(1, PathBuf::from(HADES_EXE))]
            } else {
                vec![]
            });
        }
        fn session(&self) -> (i64, i64, Option<i64>) {
            self.db
                .with(|c| {
                    c.query_row(
                        "SELECT started_at, last_seen_at, ended_at FROM play_sessions",
                        [],
                        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                    )
                })
                .unwrap()
        }
    }

    #[test]
    fn belongs_to_uses_path_components() {
        let dir = Path::new(r"C:\Games\Hades");
        assert!(!belongs_to(Path::new(r"C:\Games\Hades II\Hades2.exe"), dir));
        assert!(belongs_to(Path::new(r"c:\games\HADES\x64\Hades.exe"), dir));
    }

    #[test]
    fn folder_track_skips_the_unity_crash_handler() {
        let t = Track::Folder(PathBuf::from(r"K:\Jogos\Castlevania"));
        assert!(t.matches(Path::new(r"K:\Jogos\Castlevania\Castlevania.exe")));
        assert!(!t.matches(Path::new(r"K:\Jogos\Castlevania\UnityCrashHandler64.exe")));
    }

    #[test]
    fn broad_or_empty_install_dirs_are_not_tracked() {
        let f = fixture(8);
        for dir in [r"C:\", "", r"C:\Games", r"Games\Hades", r"\\?\C:\"] {
            let mut tracker = Tracker::new(
                f.db.clone(),
                f.procs.clone(),
                f.clock.clone(),
                Arc::new(|_| {}),
                Arc::new(|_| {}),
                f.input.clone(),
            );
            assert!(
                !tracker.watch(&f.game, Track::Folder(PathBuf::from(dir))),
                "{dir:?} must not be tracked"
            );
            assert!(!tracker.is_watching(), "{dir:?}");
        }
        assert!(trackable(Path::new(r"C:\Games\Hades")));
        assert!(trackable(Path::new(
            r"D:\SteamLibrary\steamapps\common\Hades"
        )));
    }

    #[test]
    fn exe_name_finds_the_process_in_any_folder() {
        let f = fixture(8);
        let mut t = Tracker::new(f.db.clone(), f.procs.clone(), f.clock.clone(), Arc::new(|_| {}), Arc::new(|_| {}), f.input.clone());
        assert!(t.watch(&f.game, Track::ExeName("hades.EXE".into())));
        f.procs.set(vec![(7, PathBuf::from(r"D:\Outro\Lugar\Hades.exe"))]);
        f.clock.advance(2);
        t.tick();
        assert!(t.is_active());
    }

    #[test]
    fn shallow_folder_falls_back_to_exe_name() {
        let exe = Path::new(r"D:\Hades\Hades.exe");
        let shallow = Track::Folder(PathBuf::from(r"D:\Hades"));
        assert_eq!(shallow.or_exe_name(Some(exe)), Track::ExeName("Hades.exe".into()));
        let deep = Track::Folder(PathBuf::from(r"D:\Jogos\Hades"));
        assert_eq!(deep.clone().or_exe_name(Some(exe)), deep);
        assert_eq!(Track::None.or_exe_name(Some(exe)), Track::None);
        assert_eq!(Track::Folder(PathBuf::from(r"D:\Hades")).or_exe_name(None), Track::Folder(PathBuf::from(r"D:\Hades")));
    }

    #[test]
    fn ended_games_are_reported_once() {
        let mut f = fixture(8);
        f.game_running(true);
        f.run_to(20);
        f.game_running(false);
        f.run_to(30);
        assert_eq!(f.tracker.take_ended(), [EndedSession { game_id: f.game.id, ran: true, backup: None }]);
        assert!(f.tracker.take_ended().is_empty());
    }

    #[test]
    fn track_none_opens_no_session() {
        let f = fixture(8);
        let mut t = Tracker::new(f.db.clone(), f.procs.clone(), f.clock.clone(), Arc::new(|_| {}), Arc::new(|_| {}), f.input.clone());
        assert!(!t.watch(&f.game, Track::None));
        assert!(!t.watch(&f.game, Track::ExeName(" ".into())));
        assert!(!t.is_watching());
    }

    #[test]
    fn is_watching_covers_waiting_and_running() {
        let mut f = fixture(8);
        assert!(f.tracker.is_watching());
        assert!(!f.tracker.is_active(), "waiting is not active");
        f.run_to(8 + START_TIMEOUT_SECS + 2);
        assert!(!f.tracker.is_watching(), "gave up waiting");
        let mut f = fixture(8);
        f.game_running(true);
        f.run_to(20);
        assert!(f.tracker.is_watching() && f.tracker.is_active());
    }

    #[test]
    fn session_starts_and_ends() {
        let mut f = fixture(8);
        f.game_running(true);
        f.run_to(130);
        assert!(f.tracker.is_active());
        f.game_running(false);
        f.run_to(136);
        assert!(!f.tracker.is_active());
        assert_eq!(f.session(), (10, 130, Some(130)));
        assert_eq!(
            *f.events.lock().unwrap(),
            vec![
                CoreEvent::SessionStarted { game_id: f.game.id },
                CoreEvent::SessionEnded {
                    game_id: f.game.id,
                    seconds: 120
                },
            ]
        );
        assert_eq!(
            Games::get(&f.db, f.game.id).unwrap().unwrap().last_played,
            Some(130)
        );
    }

    #[test]
    fn process_returning_within_grace_continues_session() {
        let mut f = fixture(8);
        f.game_running(true);
        f.run_to(20);
        f.game_running(false);
        f.run_to(24);
        f.game_running(true);
        f.run_to(40);
        assert!(f.tracker.is_active());
        assert_eq!(f.events.lock().unwrap().len(), 1);
    }

    #[test]
    fn heartbeat_every_minute() {
        let mut f = fixture(8);
        f.game_running(true);
        f.run_to(10 + 61);
        let (_, last_seen, ended) = f.session();
        assert!(last_seen >= 70, "last_seen_at was {last_seen}");
        assert_eq!(ended, None);
    }

    #[test]
    fn close_all_ends_sessions_at_last_seen() {
        let mut f = fixture(8);
        f.game_running(true);
        f.run_to(70);
        f.clock.advance(30); // o launcher sai entre duas verificações
        f.tracker.close_all();
        assert!(!f.tracker.is_watching());
        assert_eq!(f.session(), (10, 70, Some(70)));
        assert_eq!(
            f.events.lock().unwrap().last(),
            Some(&CoreEvent::SessionEnded {
                game_id: f.game.id,
                seconds: 60
            })
        );
        assert_eq!(
            Games::get(&f.db, f.game.id).unwrap().unwrap().last_played,
            Some(70)
        );
    }

    #[test]
    fn close_all_drops_launches_still_waiting() {
        let mut f = fixture(8);
        f.tracker.close_all();
        assert!(!f.tracker.is_watching());
        assert!(f.events.lock().unwrap().is_empty());
    }

    #[test]
    fn start_timeout() {
        let mut f = fixture(0);
        f.run_to(181);
        assert_eq!(
            *f.events.lock().unwrap(),
            vec![CoreEvent::LaunchTimedOut { game_id: f.game.id }]
        );
        let n: i64 =
            f.db.with(|c| c.query_row("SELECT COUNT(*) FROM play_sessions", [], |r| r.get(0)))
                .unwrap();
        assert_eq!(n, 0);
        assert!(!f.tracker.is_active());
    }

    #[test]
    fn recover_closes_dangling_session() {
        let f = fixture(10000);
        f.db.with(|c| {
            c.execute(
                "INSERT INTO play_sessions (game_id, started_at, last_seen_at) VALUES (?1, 0, 300)",
                [f.game.id],
            )
        })
        .unwrap();
        assert_eq!(Sessions::recover(&f.db).unwrap(), 1);
        assert_eq!(f.session(), (0, 300, Some(300)));
        let g = Games::get(&f.db, f.game.id).unwrap().unwrap();
        assert_eq!(g.playtime_secs, 300);
        assert_eq!(g.last_played, Some(300));
        assert_eq!(Sessions::recover(&f.db).unwrap(), 0);
    }

    fn started_4242() -> GameSignal {
        GameSignal::Started {
            pid: 4242,
            exe: PathBuf::from(HADES_EXE),
            name: "Hades".into(),
        }
    }

    #[test]
    fn start_signal_carries_pid_exe_and_name() {
        let mut f = fixture(8);
        f.procs.set(vec![(4242, PathBuf::from(HADES_EXE))]);
        f.run_to(20);
        assert_eq!(*f.signals.lock().unwrap(), vec![started_4242()]);
        // O exe fica guardado para as opções do Prisma por jogo.
        assert_eq!(
            Settings::get(&f.db, &exe_key(f.game.id)).unwrap().as_deref(),
            Some(HADES_EXE)
        );
    }

    #[test]
    fn stop_signal_uses_started_pid() {
        let mut f = fixture(8);
        f.procs.set(vec![(4242, PathBuf::from(HADES_EXE))]);
        f.run_to(20);
        f.procs.set(vec![]);
        f.run_to(30);
        assert_eq!(
            *f.signals.lock().unwrap(),
            vec![started_4242(), GameSignal::Stopped { pid: 4242 }]
        );
    }

    #[test]
    fn close_all_sends_stop() {
        let mut f = fixture(8);
        f.procs.set(vec![(4242, PathBuf::from(HADES_EXE))]);
        f.run_to(20);
        f.tracker.close_all();
        assert_eq!(
            f.signals.lock().unwrap().last(),
            Some(&GameSignal::Stopped { pid: 4242 })
        );
    }

    #[test]
    fn signals_follow_the_live_process() {
        let mut f = fixture(8);
        // O lançador do próprio jogo abre, passa a vez ao exe de verdade e sai.
        f.procs
            .set(vec![(1, PathBuf::from(r"C:\Games\Hades\launcher.exe"))]);
        f.run_to(20);
        f.procs.set(vec![
            (1, PathBuf::from(r"C:\Games\Hades\launcher.exe")),
            (2, PathBuf::from(r"C:\Games\Hades\game.exe")),
        ]);
        f.run_to(24);
        f.procs
            .set(vec![(2, PathBuf::from(r"C:\Games\Hades\game.exe"))]);
        f.run_to(40);
        assert_eq!(
            *f.signals.lock().unwrap(),
            vec![
                GameSignal::Started {
                    pid: 1,
                    exe: PathBuf::from(r"C:\Games\Hades\launcher.exe"),
                    name: "Hades".into(),
                },
                GameSignal::Stopped { pid: 1 },
                GameSignal::Started {
                    pid: 2,
                    exe: PathBuf::from(r"C:\Games\Hades\game.exe"),
                    name: "Hades".into(),
                },
            ]
        );
        assert!(f.tracker.is_active());
        assert_eq!(
            *f.events.lock().unwrap(),
            vec![CoreEvent::SessionStarted { game_id: f.game.id }],
            "uma sessão só"
        );
        let n: i64 =
            f.db.with(|c| c.query_row("SELECT COUNT(*) FROM play_sessions", [], |r| r.get(0)))
                .unwrap();
        assert_eq!(n, 1);
    }

    #[test]
    fn timeout_sends_nothing() {
        let mut f = fixture(0);
        f.run_to(181);
        assert!(f.signals.lock().unwrap().is_empty());
    }

    #[test]
    fn afk_step_rule() {
        assert_eq!(afk_step(false, 599, 600, 1000), AfkAction::Keep, "abaixo do limite não abre");
        assert_eq!(afk_step(false, 600, 600, 1000), AfkAction::Open(400), "abre na última entrada");
        assert_eq!(afk_step(true, 900, 600, 1000), AfkAction::Keep);
        assert_eq!(afk_step(true, 3, 600, 1000), AfkAction::Close(997), "fecha na hora em que mexeu");
        assert_eq!(afk_step(false, 3, 600, 1000), AfkAction::Keep);
    }

    impl Fixture {
        fn afk(&self) -> (i64, Vec<(i64, Option<i64>)>) {
            let row = &Sessions::list(&self.db, 0, i64::MAX, None).unwrap()[0];
            (row.afk_secs, row.afk.clone())
        }
        fn idle(&self, secs: i64) {
            self.input.idle.store(secs, std::sync::atomic::Ordering::SeqCst);
        }
    }

    #[test]
    fn afk_opens_closes_and_ends_with_the_session() {
        let mut f = fixture(0);
        f.game_running(true);
        f.run_to(2); // sessão começa em 2
        f.run_to(1000);
        f.idle(700);
        f.run_to(1002);
        assert_eq!(f.afk(), (0, vec![(302, None)]), "abre em agora - parado");
        f.idle(10);
        f.run_to(1500);
        assert_eq!(f.afk(), (692, vec![(302, Some(994))]), "fecha em agora - parado");
        f.idle(0);
        f.run_to(1800);
        f.idle(600);
        f.run_to(1802);
        f.game_running(false);
        f.run_to(1810);
        let (secs, afk) = f.afk();
        assert_eq!(afk[1], (1202, Some(1802)), "fecha no fim da sessão");
        assert_eq!(secs, 692 + 600);
        assert!(f.events.lock().unwrap().contains(&CoreEvent::SessionChanged { game_id: f.game.id }));
    }

    #[test]
    fn afk_off_closes_the_open_stretch() {
        let mut f = fixture(0);
        f.game_running(true);
        f.idle(700);
        f.run_to(1000);
        assert_eq!(f.afk().1.len(), 1);
        Settings::set(&f.db, "sessions.afk", "off").unwrap();
        f.run_to(1002);
        assert_eq!(f.afk().1, vec![(2, Some(1002))]);
        f.run_to(2000);
        assert_eq!(f.afk().1.len(), 1, "desligado não abre");
    }

    #[test]
    fn afk_limit_comes_from_settings() {
        let mut f = fixture(0);
        Settings::set(&f.db, "sessions.afk_minutes", "15").unwrap();
        f.game_running(true);
        f.idle(700);
        f.run_to(1000);
        assert!(f.afk().1.is_empty(), "700 s não passa de 15 min");
        f.idle(900);
        f.run_to(1002);
        assert_eq!(f.afk().1, vec![(102, None)]);
    }

    #[test]
    fn game_out_of_front_counts_as_idle_with_background_on() {
        let mut f = fixture(0);
        f.game_running(true);
        f.run_to(100);
        assert!(f.afk().1.is_empty(), "sem a opção, a frente não importa");
        Settings::set(&f.db, "sessions.afk_background", "on").unwrap();
        *f.input.front.lock().unwrap() = Some(1);
        f.run_to(200);
        *f.input.front.lock().unwrap() = Some(99);
        f.run_to(800);
        assert_eq!(f.afk().1, vec![(200, None)], "fora da frente desde 200");
        *f.input.front.lock().unwrap() = Some(1);
        f.run_to(802);
        assert_eq!(f.afk(), (602, vec![(200, Some(802))]));
    }
}
