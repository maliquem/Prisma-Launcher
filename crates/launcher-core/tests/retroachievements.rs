use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use launcher_core::achievements::retroachievements::{
    rom_hash, MatchMethod, MatchState, RetroAchievements, OVERRIDE_KEY,
};
use launcher_core::achievements::AchievementSource;
use launcher_core::clock::FakeClock;
use launcher_core::library::{Db, Game, Games};
use launcher_core::metadata::Http;
use launcher_core::sources::{ImportedGame, LaunchSpec, SourceId};
use launcher_core::sys::credentials::{Credentials, MemoryCredentials, KEY_RA_KEY, KEY_RA_USER};
use wiremock::matchers::{method, path, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

const CONSOLES: &str = include_str!("fixtures/ra/consoles.json");
const GAMES_PS1: &str = include_str!("fixtures/ra/games_12.json");
const GAMES_GB: &str = include_str!("fixtures/ra/games_4.json");
const PROFILE: &str = include_str!("fixtures/ra/profile.json");
const PROGRESS: &str = include_str!("fixtures/ra/progress_100.json");

struct Env {
    db: Arc<Db>,
    clock: Arc<FakeClock>,
    server: MockServer,
    cache: Option<PathBuf>,
}

impl Env {
    async fn new() -> Env {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/API_GetConsoleIDs.php"))
            .respond_with(ResponseTemplate::new(200).set_body_string(CONSOLES))
            .mount(&server)
            .await;
        mock_games(&server, 12, GAMES_PS1).await;
        Env {
            db: Arc::new(Db::open_in_memory().unwrap()),
            clock: Arc::new(FakeClock::new(1_000_000)),
            server,
            cache: None,
        }
    }

    fn ra(&self, with_key: bool) -> RetroAchievements {
        let c = MemoryCredentials::default();
        if with_key {
            c.set(KEY_RA_USER, "ana").unwrap();
            c.set(KEY_RA_KEY, "k").unwrap();
        }
        RetroAchievements::new(
            Arc::new(Http::new(Duration::ZERO)),
            Arc::new(c),
            self.server.uri(),
            self.db.clone(),
            self.clock.clone(),
            self.cache.clone(),
        )
    }

    fn add(&self, source: SourceId, name: &str, dir: &Path, launch: LaunchSpec) -> Game {
        let g = ImportedGame {
            source,
            source_id: name.into(),
            name: name.into(),
            install_dir: dir.into(),
            launch,
        };
        Games::reconcile(&self.db, self.clock.as_ref(), source, &[g]).unwrap();
        Games::list(&self.db).unwrap().into_iter().find(|x| x.name == name).unwrap()
    }

    fn emu(&self, name: &str, rom: &Path, platform: &str) -> Game {
        let launch = LaunchSpec::Emulator { rom: rom.into(), profile: None, platform: platform.into(), discs: vec![] };
        self.add(SourceId::Emulator, name, rom.parent().unwrap(), launch)
    }
}

async fn mock_games(server: &MockServer, console: u32, body: &str) {
    Mock::given(method("GET"))
        .and(path("/API_GetGameList.php"))
        .and(query_param("i", console.to_string()))
        .respond_with(ResponseTemplate::new(200).set_body_string(body))
        .mount(server)
        .await;
}

async fn mock_progress(server: &MockServer, game: u64) {
    Mock::given(method("GET"))
        .and(path("/API_GetGameInfoAndUserProgress.php"))
        .and(query_param("g", game.to_string()))
        .and(query_param("u", "ana"))
        .respond_with(ResponseTemplate::new(200).set_body_string(PROGRESS))
        .mount(server)
        .await;
}

fn missing_rom(dir: &Path) -> PathBuf {
    dir.join("jogo.cue")
}

#[tokio::test]
async fn unique_title_matches_and_reads_progress() {
    let (env, tmp) = (Env::new().await, tempfile::tempdir().unwrap());
    mock_progress(&env.server, 100).await;
    let ra = env.ra(true);
    let g = env.emu("Breath of Fire IV (USA)", &missing_rom(tmp.path()), "PS1");
    assert!(ra.handles(&g));
    let m = ra.find(&g).await.unwrap();
    assert_eq!((m.state, m.method), (MatchState::Matched, Some(MatchMethod::Title)));
    assert_eq!(m.console.as_deref(), Some("PlayStation"));
    assert_eq!(
        m.game.as_ref().unwrap().icon_url.as_deref(),
        Some("https://media.retroachievements.org/Images/000100.png")
    );
    let set = ra.fetch(&g, "pt-BR").await.unwrap().unwrap();
    assert_eq!(set.defs.iter().map(|d| d.name.as_str()).collect::<Vec<_>>(), ["A", "B"]);
    assert_eq!(set.defs[0].rarity, Some(50.0));
    assert_eq!(
        set.defs[1].icon_locked_url.as_deref(),
        Some("https://media.retroachievements.org/Badge/222_lock.png")
    );
    assert_eq!(set.unlocked, [("1".to_string(), 86_400)]);
}

#[tokio::test]
async fn recomp_and_rom_land_on_the_same_game() {
    let (env, tmp) = (Env::new().await, tempfile::tempdir().unwrap());
    mock_progress(&env.server, 100).await;
    let ra = env.ra(true);
    let rom = env.emu("Breath of Fire IV", &missing_rom(tmp.path()), "PS1");
    // O recomp usa o nome do original da marca, não o do atalho.
    let dir = tmp.path().join("bof4recomp");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("recomp.json"), r#"{"platform": "PS1", "original": "Breath of Fire IV"}"#).unwrap();
    let exe = LaunchSpec::Exe { path: dir.join("bof4.exe"), args: vec![], workdir: None };
    let recomp = env.add(SourceId::Recomp, "BoF4 Recomp", &dir, exe);
    assert!(ra.handles(&recomp));
    let a = ra.fetch(&rom, "en").await.unwrap().unwrap();
    let b = ra.fetch(&recomp, "en").await.unwrap().unwrap();
    assert_eq!(a, b);
}

#[tokio::test]
async fn recomp_mark_id_beats_title() {
    let (env, tmp) = (Env::new().await, tempfile::tempdir().unwrap());
    let ra = env.ra(true);
    std::fs::write(tmp.path().join("recomp.json"), r#"{"platform": "PS1", "retroachievements": 300}"#).unwrap();
    let exe = LaunchSpec::Exe { path: tmp.path().join("x.exe"), args: vec![], workdir: None };
    let g = env.add(SourceId::Recomp, "Nada a ver", tmp.path(), exe);
    let m = ra.find(&g).await.unwrap();
    assert_eq!((m.method, m.game.unwrap().id), (Some(MatchMethod::Mark), 300));
}

#[tokio::test]
async fn same_title_twice_is_ambiguous_until_she_chooses() {
    let (env, tmp) = (Env::new().await, tempfile::tempdir().unwrap());
    let ra = env.ra(true);
    let g = env.emu("Crash Bandicoot", &missing_rom(tmp.path()), "PS1");
    let m = ra.find(&g).await.unwrap();
    assert_eq!(m.state, MatchState::Ambiguous);
    assert_eq!(m.candidates.iter().map(|c| c.id).collect::<Vec<_>>(), [200, 201]);
    assert!(ra.fetch(&g, "en").await.unwrap().is_none());

    Games::set_override(&env.db, g.id, OVERRIDE_KEY, Some("201")).unwrap();
    let m = ra.find(&g).await.unwrap();
    assert_eq!((m.state, m.method, m.game.unwrap().id), (MatchState::Matched, Some(MatchMethod::Manual), 201));
}

#[tokio::test]
async fn hacks_are_ignored_when_the_plain_game_exists() {
    let (env, tmp) = (Env::new().await, tempfile::tempdir().unwrap());
    let g = env.emu("Final Fantasy VII", &missing_rom(tmp.path()), "PS1");
    let m = env.ra(true).find(&g).await.unwrap();
    assert_eq!((m.state, m.game.unwrap().id), (MatchState::Matched, 300));
}

#[tokio::test]
async fn hash_beats_a_different_title() {
    let (env, tmp) = (Env::new().await, tempfile::tempdir().unwrap());
    let rom = tmp.path().join("zelda.gb");
    std::fs::write(&rom, b"cartucho").unwrap();
    let body = GAMES_GB.replace("__HASH__", &rom_hash("Game Boy", b"cartucho").to_uppercase());
    mock_games(&env.server, 4, &body).await;
    let g = env.emu("Titulo Que Nao Existe", &rom, "Game Boy");
    let m = env.ra(true).find(&g).await.unwrap();
    assert_eq!((m.method, m.game.unwrap().id), (Some(MatchMethod::Hash), 42));
}

#[tokio::test]
async fn changed_rom_is_hashed_again() {
    let (env, tmp) = (Env::new().await, tempfile::tempdir().unwrap());
    let rom = tmp.path().join("zelda.gb");
    std::fs::write(&rom, b"cartucho").unwrap();
    let body = GAMES_GB.replace("__HASH__", &rom_hash("Game Boy", b"cartucho").to_uppercase());
    mock_games(&env.server, 4, &body).await;
    let g = env.emu("Titulo Que Nao Existe", &rom, "Game Boy");
    let ra = env.ra(true);
    assert_eq!(ra.find(&g).await.unwrap().method, Some(MatchMethod::Hash));
    // Outro arquivo no mesmo lugar: o hash guardado não vale mais.
    std::fs::write(&rom, b"outro cartucho").unwrap();
    assert_eq!(ra.find(&g).await.unwrap().state, MatchState::Unmatched);
}

#[tokio::test]
async fn mega_drive_and_psp_use_the_site_names() {
    let (env, tmp) = (Env::new().await, tempfile::tempdir().unwrap());
    let one = r#"[{"ID": 500, "Title": "Sonic the Hedgehog", "NumAchievements": 20, "Points": 200, "Hashes": []}]"#;
    mock_games(&env.server, 1, one).await;
    mock_games(&env.server, 41, &one.replace("500", "501")).await;
    let ra = env.ra(true);
    let md = env.emu("Sonic the Hedgehog (USA, Europe)", &tmp.path().join("sonic.md"), "Mega Drive");
    let psp = env.emu("Sonic the Hedgehog", &tmp.path().join("sonic.iso"), "PSP");
    let m = ra.find(&md).await.unwrap();
    assert_eq!((m.state, m.console.as_deref(), m.game.unwrap().id), (MatchState::Matched, Some("Genesis/Mega Drive"), 500));
    assert_eq!(ra.find(&psp).await.unwrap().game.unwrap().id, 501);
}

#[tokio::test]
async fn no_achievements_choice_unknown_console_and_unmatched() {
    let (env, tmp) = (Env::new().await, tempfile::tempdir().unwrap());
    let ra = env.ra(true);
    let g = env.emu("Breath of Fire IV", &missing_rom(tmp.path()), "PS1");
    Games::set_override(&env.db, g.id, OVERRIDE_KEY, Some("0")).unwrap();
    assert_eq!(ra.find(&g).await.unwrap().state, MatchState::Excluded);
    assert!(ra.fetch(&g, "en").await.unwrap().is_none());

    // O RA não tem Switch.
    let switch = env.emu("Zelda TOTK", &tmp.path().join("a.nsp"), "Switch");
    assert_eq!(ra.find(&switch).await.unwrap().state, MatchState::Off);
    let none = env.emu("Jogo Que O RA Nao Tem", &missing_rom(tmp.path()), "PS1");
    assert_eq!(ra.find(&none).await.unwrap().state, MatchState::Unmatched);
}

#[tokio::test]
async fn without_login_the_source_stays_out_and_status_is_an_error() {
    let (env, tmp) = (Env::new().await, tempfile::tempdir().unwrap());
    let g = env.emu("Breath of Fire IV", &missing_rom(tmp.path()), "PS1");
    let ra = env.ra(false);
    assert!(!ra.handles(&g));
    assert!(ra.status().await.is_err());
    // Jogo de loja não é emulador nem recomp.
    let exe = LaunchSpec::Exe { path: tmp.path().join("s.exe"), args: vec![], workdir: None };
    let store = env.add(SourceId::Steam, "Steam Game", tmp.path(), exe);
    assert!(!env.ra(true).handles(&store));
}

#[tokio::test]
async fn status_reads_user_points_and_console_count() {
    let env = Env::new().await;
    Mock::given(method("GET"))
        .and(path("/API_GetUserProfile.php"))
        .and(query_param("u", "ana"))
        .respond_with(ResponseTemplate::new(200).set_body_string(PROFILE))
        .mount(&env.server)
        .await;
    let s = env.ra(true).status().await.unwrap();
    // Só sistemas de jogo ativos: "Events", "Hubs" e os 28 sem conquistas ficam de fora.
    assert_eq!((s.user.as_str(), s.points, s.consoles), ("ana", 12_340, 52));
}

#[tokio::test]
async fn search_finds_by_words_and_ranks_plain_titles_first() {
    let (env, tmp) = (Env::new().await, tempfile::tempdir().unwrap());
    let g = env.emu("Qualquer", &missing_rom(tmp.path()), "PS1");
    let ra = env.ra(true);
    let ids: Vec<u64> = ra.search(&g, "final fantasy").await.unwrap().iter().map(|x| x.id).collect();
    assert_eq!(ids[0], 300);
    assert_eq!(ids.len(), 3);
    assert!(ra.search(&g, "zzzz").await.unwrap().is_empty());
}

#[tokio::test]
async fn lists_are_cached_on_disk_and_stale_cache_survives_a_dead_site() {
    let (mut env, tmp) = (Env::new().await, tempfile::tempdir().unwrap());
    env.cache = Some(tmp.path().join("ra_cache"));
    let g = env.emu("Final Fantasy VII", &missing_rom(tmp.path()), "PS1");
    env.ra(true).find(&g).await.unwrap();
    // Outra execução do launcher: o site nem é chamado.
    env.server.reset().await;
    assert_eq!(env.ra(true).find(&g).await.unwrap().state, MatchState::Matched);
    // Oito dias depois o cache venceu, mas o site está fora: vale o guardado.
    env.clock.advance(8 * 86_400);
    Mock::given(method("GET")).respond_with(ResponseTemplate::new(500)).mount(&env.server).await;
    assert_eq!(env.ra(true).find(&g).await.unwrap().state, MatchState::Matched);
    // Sem cache nenhum e com o site fora, o erro aparece.
    env.cache = Some(tmp.path().join("outra"));
    assert!(env.ra(true).find(&g).await.is_err());
}
