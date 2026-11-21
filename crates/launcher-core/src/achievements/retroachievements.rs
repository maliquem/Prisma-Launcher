//! RetroAchievements: acha o jogo (pelo hash da ROM ou do disco e, principalmente, pelo título) na lista
//! de jogos do console e lê as conquistas e o progresso do usuário. Os sistemas aceitos vêm do próprio
//! site (`API_GetConsoleIDs`); as listas ficam em cache no disco.

use std::borrow::Cow;
use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::SystemTime;

use async_trait::async_trait;
use md5::{Digest, Md5};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use tokio::sync::Mutex;

use super::disc::{disc_hash, DiscKind};
use super::{AchievementDef, AchievementSet, AchievementSource};
use crate::clock::Clock;
use crate::emulators::roms::clean_name;
use crate::library::{Db, Game, Games};
use crate::metadata::{normalize, score, Http, ProviderError};
use crate::platform;
use crate::sources::{LaunchSpec, SourceId};
use crate::sys::credentials::{Credentials, KEY_RA_KEY, KEY_RA_USER};

pub const RA_API_BASE_URL: &str = "https://retroachievements.org/API";
const MEDIA: &str = "https://media.retroachievements.org";
/// Quanto tempo uma lista do site vale antes de pedir de novo.
const CACHE_TTL_SECS: i64 = 7 * 86_400;
/// Quanto tempo uma lista lida fica na memória antes de olhar o disco (e, vencido, o site) de novo.
const MEMO_SECS: i64 = 3_600;
/// ROM de cartucho maior que isto (disco de GameCube, PSP…) não é lida para o hash.
const ROM_MAX_BYTES: u64 = 64 * 1024 * 1024;
const SEARCH_MAX: usize = 30;
/// Chave de `game_overrides`: o id do jogo no RA que ela escolheu; `0` é "sem conquistas".
pub const OVERRIDE_KEY: &str = "ra.game";

/// O hash do RetroAchievements: MD5 do conteúdo, sem os cabeçalhos que o RA ignora e com o N64 na
/// ordem z64.
pub fn rom_hash(platform: &str, bytes: &[u8]) -> String {
    let body: &[u8] = match platform {
        "NES" if bytes.starts_with(b"NES\x1a") => &bytes[16.min(bytes.len())..],
        "SNES" if bytes.len() % 1024 == 512 => &bytes[512..],
        "Atari 7800" if bytes.get(1..10) == Some(b"ATARI7800") => &bytes[128.min(bytes.len())..],
        "Lynx" if bytes.starts_with(b"LYNX\0") => &bytes[64.min(bytes.len())..],
        _ => bytes,
    };
    // Só o N64 fora da ordem z64 precisa de cópia; o resto é o hash direto do que foi lido.
    let mut data = Cow::Borrowed(body);
    if platform == "N64" {
        match body.get(..4) {
            // v64: pares de bytes trocados.
            Some([0x37, 0x80, 0x40, 0x12]) => data.to_mut().chunks_exact_mut(2).for_each(|c| c.swap(0, 1)),
            // n64: palavras de 32 bits invertidas.
            Some([0x40, 0x12, 0x37, 0x80]) => data.to_mut().chunks_exact_mut(4).for_each(|c| c.reverse()),
            _ => {}
        }
    }
    format!("{:x}", Md5::digest(&*data))
}

/// "2023-04-05 06:07:08" (UTC) → unix.
pub(crate) fn unix(s: &str) -> Option<i64> {
    let (d, t) = s.trim().split_once(' ')?;
    let mut d = d.split('-').map(|x| x.parse::<i64>());
    let (y, m, day) = (d.next()?.ok()?, d.next()?.ok()?, d.next()?.ok()?);
    let mut t = t.split(':').map(|x| x.parse::<i64>());
    let (h, mi, sec) = (t.next()?.ok()?, t.next()?.ok()?, t.next().and_then(Result::ok).unwrap_or(0));
    // Dias desde 1970-01-01 (algoritmo de Howard Hinnant).
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    Some(days * 86_400 + h * 3600 + mi * 60 + sec)
}

fn yes() -> bool {
    true
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct ApiConsole {
    #[serde(rename = "ID")]
    id: u32,
    #[serde(default)]
    name: String,
    #[serde(default = "yes")]
    is_game_system: bool,
    #[serde(default = "yes")]
    active: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct ApiGame {
    #[serde(rename = "ID")]
    id: u64,
    #[serde(default)]
    title: String,
    #[serde(default)]
    image_icon: String,
    #[serde(default)]
    num_achievements: u32,
    #[serde(default)]
    points: u32,
    #[serde(default)]
    hashes: Vec<String>,
}

/// Um sistema do site.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RaConsole {
    pub id: u32,
    pub name: String,
}

/// Um jogo da lista do console, como fica no cache.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RaGame {
    pub id: u64,
    pub title: String,
    /// Caminho do ícone no site ("/Images/085573.png").
    pub icon: String,
    pub achievements: u32,
    pub points: u32,
    pub hashes: Vec<String>,
}

/// O jogo do RA como a tela mostra.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RaGameView {
    pub id: u64,
    pub title: String,
    pub icon_url: Option<String>,
    pub achievements: u32,
    pub points: u32,
}

impl From<&RaGame> for RaGameView {
    fn from(g: &RaGame) -> Self {
        RaGameView {
            id: g.id,
            title: g.title.clone(),
            icon_url: (!g.icon.is_empty()).then(|| format!("{MEDIA}{}", g.icon)),
            achievements: g.achievements,
            points: g.points,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum MatchState {
    /// Sem login, jogo que não é de emulador/recomp, ou plataforma que o RA não aceita.
    Off,
    Matched,
    /// Mais de um título igual; ela escolhe.
    Ambiguous,
    /// Nenhum título igual.
    #[serde(rename = "none")]
    Unmatched,
    /// Ela escolheu "sem conquistas".
    Excluded,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum MatchMethod {
    Manual,
    Mark,
    Hash,
    Title,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RaMatch {
    pub state: MatchState,
    pub console: Option<String>,
    pub method: Option<MatchMethod>,
    pub game: Option<RaGameView>,
    pub candidates: Vec<RaGameView>,
}

impl RaMatch {
    fn state(state: MatchState, console: Option<&str>) -> Self {
        RaMatch { state, console: console.map(String::from), method: None, game: None, candidates: Vec::new() }
    }
}

/// Resultado do teste do login.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RaStatus {
    pub user: String,
    pub points: u64,
    pub consoles: usize,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Profile {
    #[serde(default)]
    user: Option<String>,
    #[serde(default)]
    total_points: Option<u64>,
    #[serde(default)]
    total_softcore_points: Option<u64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Progress {
    #[serde(default)]
    achievements: HashMap<String, RaAchievement>,
    #[serde(default)]
    num_distinct_players: Option<u64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct RaAchievement {
    #[serde(rename = "ID")]
    id: u64,
    #[serde(default)]
    title: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    badge_name: String,
    #[serde(default)]
    num_awarded: Option<u64>,
    #[serde(default)]
    date_earned: Option<String>,
    #[serde(default)]
    date_earned_hardcore: Option<String>,
    #[serde(default)]
    display_order: i64,
}

#[derive(Serialize, Deserialize)]
struct Cached<T> {
    fetched_at: i64,
    items: Vec<T>,
}

/// (tamanho, data de modificação): o hash guardado vale enquanto o arquivo não muda.
type Stamp = (u64, Option<SystemTime>);

/// Listas já lidas, com a hora (unix) da leitura, e os hashes de arquivo já feitos.
#[derive(Default)]
struct Memo {
    consoles: Option<(i64, Arc<Vec<RaConsole>>)>,
    games: HashMap<u32, (i64, Arc<Vec<RaGame>>)>,
    hashes: HashMap<(PathBuf, String), (Stamp, Option<String>)>,
}

/// Nome de sistema do RA → o nome curto que o launcher usa; o que não está aqui casa pelo apelido comum
/// (`platform::alias`) ou pelo próprio nome.
fn console_alias(ra_name: &str) -> String {
    const TABLE: &[(&str, &str)] = &[
        ("snes/super famicom", "SNES"),
        ("nes/famicom", "NES"),
        ("nintendo ds", "DS"),
        ("nintendo 3ds", "3DS"),
        ("atari lynx", "Lynx"),
        ("atari jaguar", "Jaguar"),
        ("pc engine/turbografx-16", "PC Engine"),
        ("game boy advance", "GBA"),
        ("game boy color", "GBC"),
        ("nintendo gamecube", "GameCube"),
        ("genesis/mega drive", "Mega Drive"),
        ("playstation portable", "PSP"),
        ("3do interactive multiplayer", "3DO"),
    ];
    let low = ra_name.trim().to_lowercase();
    match TABLE.iter().find(|(k, _)| *k == low) {
        Some((_, v)) => (*v).to_string(),
        None => platform::alias(ra_name),
    }
}

/// O sistema do RA de uma plataforma do launcher. O RA não tem Neo Geo à parte: os jogos estão em Arcade.
fn console_for<'a>(consoles: &'a [RaConsole], platform: &str) -> Option<&'a RaConsole> {
    let want = if platform.eq_ignore_ascii_case("Neo Geo") { "Arcade" } else { platform };
    consoles.iter().find(|c| console_alias(&c.name).eq_ignore_ascii_case(want))
}

/// Chave para comparar títulos: sem etiquetas `~Hack~`, sem `(USA)`/`[!]` no fim, sem pontuação e sem "The".
fn title_key(title: &str) -> String {
    let mut t = title.trim();
    while let Some(rest) = t.strip_prefix('~') {
        match rest.find('~') {
            Some(i) => t = rest[i + 1..].trim_start(),
            None => break,
        }
    }
    let n = normalize(&clean_name(t));
    n.strip_prefix("the ").map(String::from).unwrap_or(n)
}

/// Hack, demo, homebrew, protótipo, subconjunto: só entram no casamento se não há o jogo normal.
fn is_variant(title: &str) -> bool {
    title.trim_start().starts_with('~') || title.contains("[Subset")
}

/// Os jogos da lista com o mesmo título; os normais antes dos hacks e subconjuntos.
fn title_candidates<'a>(list: &'a [RaGame], title: &str) -> Vec<&'a RaGame> {
    let key = title_key(title);
    if key.is_empty() {
        return Vec::new();
    }
    let same: Vec<&RaGame> = list.iter().filter(|g| title_key(&g.title) == key).collect();
    let plain: Vec<&RaGame> = same.iter().copied().filter(|g| !is_variant(&g.title)).collect();
    if plain.is_empty() { same } else { plain }
}

fn disc_kind(platform: &str) -> Option<DiscKind> {
    match platform {
        "PS1" => Some(DiscKind::Ps1),
        "PS2" => Some(DiscKind::Ps2),
        _ => None,
    }
}

/// O hash do arquivo do jogo, se esse sistema e esse formato têm hash que o RA aceita.
fn file_hash(rom: &Path, platform: &str) -> Option<String> {
    let ext = rom.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    if let Some(kind) = disc_kind(platform) {
        return disc_hash(rom, kind);
    }
    // O RA faz o hash do DS por partes: o MD5 do arquivo nunca bate. Arquivos compactados não são abertos.
    if platform == "DS" || matches!(ext.as_str(), "zip" | "7z" | "cue" | "chd" | "iso" | "m3u") {
        return None;
    }
    let mut f = std::fs::File::open(rom).ok()?;
    if f.metadata().ok()?.len() > ROM_MAX_BYTES {
        return None;
    }
    let mut bytes = Vec::new();
    f.read_to_end(&mut bytes).ok()?;
    Some(rom_hash(platform, &bytes))
}

pub struct RetroAchievements {
    http: Arc<Http>,
    credentials: Arc<dyn Credentials>,
    api_base: String,
    db: Arc<Db>,
    clock: Arc<dyn Clock>,
    /// Onde as listas do site ficam guardadas; `None` não grava em disco (testes).
    cache_dir: Option<PathBuf>,
    memo: Mutex<Memo>,
}

impl RetroAchievements {
    pub fn new(
        http: Arc<Http>,
        credentials: Arc<dyn Credentials>,
        api_base: impl Into<String>,
        db: Arc<Db>,
        clock: Arc<dyn Clock>,
        cache_dir: Option<PathBuf>,
    ) -> Self {
        Self { http, credentials, api_base: api_base.into(), db, clock, cache_dir, memo: Mutex::new(Memo::default()) }
    }

    fn auth(&self) -> Result<(String, String), ProviderError> {
        let get = |k| self.credentials.get(k).map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
        match (get(KEY_RA_USER), get(KEY_RA_KEY)) {
            (Some(u), Some(k)) => Ok((u, k)),
            _ => Err(ProviderError::NoCredentials),
        }
    }

    fn url(&self, endpoint: &str, params: &[(&str, &str)]) -> Result<String, ProviderError> {
        reqwest::Url::parse_with_params(&format!("{}/{endpoint}", self.api_base), params)
            .map(String::from)
            .map_err(|e| ProviderError::Parse(e.to_string()))
    }

    /// Lê a lista do cache em disco, do site ou (se o site falha) do cache vencido.
    async fn load_list<R, T>(
        &self,
        file: &str,
        url: &str,
        convert: impl Fn(R) -> Option<T>,
    ) -> Result<Arc<Vec<T>>, ProviderError>
    where
        R: DeserializeOwned,
        T: Serialize + DeserializeOwned,
    {
        let path = self.cache_dir.as_ref().map(|d| d.join(file));
        let disk: Option<Cached<T>> = path
            .as_ref()
            .and_then(|p| std::fs::read(p).ok())
            .and_then(|b| serde_json::from_slice(&b).ok());
        let now = self.clock.now();
        let disk = match disk {
            Some(c) if (0..CACHE_TTL_SECS).contains(&(now - c.fetched_at)) => return Ok(Arc::new(c.items)),
            other => other,
        };
        match self.http.get_json::<Vec<R>>(url, &[]).await {
            Ok(rows) => {
                let items: Vec<T> = rows.into_iter().filter_map(convert).collect();
                if let Some(p) = &path {
                    let cached = Cached { fetched_at: now, items };
                    let written = p.parent().map(std::fs::create_dir_all).transpose().and_then(|_| {
                        std::fs::write(p, serde_json::to_vec(&cached).unwrap_or_default())
                    });
                    if let Err(e) = written {
                        tracing::warn!(file, error = %e, "RA: não gravou o cache");
                    }
                    return Ok(Arc::new(cached.items));
                }
                Ok(Arc::new(items))
            }
            Err(e) => match disk {
                Some(c) => {
                    tracing::warn!(file, error = %e, "RA: site fora, usando a lista guardada");
                    Ok(Arc::new(c.items))
                }
                None => Err(e),
            },
        }
    }

    async fn consoles(&self, key: &str) -> Result<Arc<Vec<RaConsole>>, ProviderError> {
        let mut memo = self.memo.lock().await;
        let now = self.clock.now();
        if let Some((_, c)) = memo.consoles.as_ref().filter(|(t, _)| now - t < MEMO_SECS) {
            return Ok(c.clone());
        }
        let url = self.url("API_GetConsoleIDs.php", &[("y", key), ("a", "1"), ("g", "1")])?;
        let list = self
            .load_list("consoles.json", &url, |c: ApiConsole| {
                (c.active && c.is_game_system).then_some(RaConsole { id: c.id, name: c.name })
            })
            .await?;
        memo.consoles = Some((now, list.clone()));
        Ok(list)
    }

    async fn games(&self, console: u32, key: &str) -> Result<Arc<Vec<RaGame>>, ProviderError> {
        let mut memo = self.memo.lock().await;
        let now = self.clock.now();
        if let Some((_, g)) = memo.games.get(&console).filter(|(t, _)| now - t < MEMO_SECS) {
            return Ok(g.clone());
        }
        let url = self.url("API_GetGameList.php", &[("i", &console.to_string()), ("h", "1"), ("f", "1"), ("y", key)])?;
        let list = self
            .load_list(&format!("games_{console}.json"), &url, |g: ApiGame| {
                Some(RaGame {
                    id: g.id,
                    title: g.title,
                    icon: g.image_icon,
                    achievements: g.num_achievements,
                    points: g.points,
                    hashes: g.hashes.into_iter().map(|h| h.to_lowercase()).collect(),
                })
            })
            .await?;
        memo.games.insert(console, (now, list.clone()));
        Ok(list)
    }

    /// Jogos de emulador e recomps; um jogo manual só se tem a marca do recomp ou parece um.
    fn eligible(game: &Game) -> bool {
        match game.source {
            SourceId::Emulator | SourceId::Recomp => true,
            SourceId::Manual => {
                platform::looks_like_recomp(game) || platform::recomp_mark(&game.install_dir).is_some()
            }
            _ => false,
        }
    }

    /// O sistema do RA em que o jogo está, pela plataforma dele.
    fn console_of<'a>(&self, game: &Game, consoles: &'a [RaConsole]) -> Option<(&'a RaConsole, String)> {
        let platforms = platform::platforms_of(&self.db, game).ok()?;
        platforms.into_iter().find_map(|p| console_for(consoles, &p).map(|c| (c, p)))
    }

    /// O hash do arquivo, refeito só quando o arquivo muda (a ROM tem até 64 MB e a página pede a cada minuto).
    async fn hash_of(&self, rom: &Path, plat: &str) -> Option<String> {
        let meta = std::fs::metadata(rom).ok()?;
        let stamp: Stamp = (meta.len(), meta.modified().ok());
        let key = (rom.to_path_buf(), plat.to_string());
        if let Some((s, h)) = self.memo.lock().await.hashes.get(&key) {
            if *s == stamp {
                return h.clone();
            }
        }
        let (r, p) = key.clone();
        // Ler e fazer o hash de dezenas de MB fora das threads do tokio.
        let hash = tokio::task::spawn_blocking(move || file_hash(&r, &p)).await.ok().flatten();
        self.memo.lock().await.hashes.insert(key, (stamp, hash.clone()));
        hash
    }

    /// Descobre o jogo do RA: escolha dela, marca do recomp, hash e título, nessa ordem.
    pub async fn find(&self, game: &Game) -> Result<RaMatch, ProviderError> {
        if !Self::eligible(game) {
            return Ok(RaMatch::state(MatchState::Off, None));
        }
        let (_, key) = self.auth()?;
        let chosen = Games::overrides(&self.db, game.id)
            .ok()
            .and_then(|o| o.get(OVERRIDE_KEY).and_then(|v| v.trim().parse::<u64>().ok()));
        if chosen == Some(0) {
            return Ok(RaMatch::state(MatchState::Excluded, None));
        }
        let consoles = self.consoles(&key).await?;
        let Some((console, plat)) = self.console_of(game, &consoles) else {
            return Ok(match chosen {
                Some(id) => RaMatch { method: Some(MatchMethod::Manual), game: Some(bare(id)), ..RaMatch::state(MatchState::Matched, None) },
                None => RaMatch::state(MatchState::Off, None),
            });
        };
        let list = self.games(console.id, &key).await?;
        let found = |g: &RaGame, method| RaMatch {
            method: Some(method),
            game: Some(g.into()),
            ..RaMatch::state(MatchState::Matched, Some(&console.name))
        };
        let by_id = |id: u64| list.iter().find(|g| g.id == id);
        let by_id_or_bare = |id: u64, method| match by_id(id) {
            Some(g) => found(g, method),
            None => RaMatch { method: Some(method), game: Some(bare(id)), ..RaMatch::state(MatchState::Matched, Some(&console.name)) },
        };
        if let Some(id) = chosen {
            return Ok(by_id_or_bare(id, MatchMethod::Manual));
        }
        if let Some(id) = platform::recomp_mark(&game.install_dir).and_then(|m| m.retroachievements) {
            return Ok(by_id_or_bare(id, MatchMethod::Mark));
        }
        if let LaunchSpec::Emulator { rom, .. } = &game.launch {
            if let Some(g) = self.hash_of(rom, &plat).await.and_then(|h| list.iter().find(|g| g.hashes.contains(&h))) {
                return Ok(found(g, MatchMethod::Hash));
            }
        }
        let title = platform::search_game(game).name.clone();
        let mut cands = title_candidates(&list, &title);
        Ok(match cands.len() {
            0 => RaMatch::state(MatchState::Unmatched, Some(&console.name)),
            1 => found(cands[0], MatchMethod::Title),
            _ => {
                cands.sort_by_key(|g| g.id);
                RaMatch {
                    candidates: cands.into_iter().map(Into::into).collect(),
                    ..RaMatch::state(MatchState::Ambiguous, Some(&console.name))
                }
            }
        })
    }

    /// Jogos do sistema do jogo que parecem com `text` (ou com o próprio título, se `text` vem vazio).
    pub async fn search(&self, game: &Game, text: &str) -> Result<Vec<RaGameView>, ProviderError> {
        let (_, key) = self.auth()?;
        let consoles = self.consoles(&key).await?;
        let Some((console, _)) = self.console_of(game, &consoles) else { return Ok(Vec::new()) };
        let list = self.games(console.id, &key).await?;
        let query = if text.trim().is_empty() { platform::search_game(game).name.clone() } else { text.to_string() };
        let words: Vec<String> = normalize(&query).split(' ').map(String::from).collect();
        let mut hits: Vec<(f32, &RaGame)> = list
            .iter()
            .map(|g| (score(&g.title, &query) - if is_variant(&g.title) { 0.05 } else { 0.0 }, g))
            .filter(|(s, g)| {
                let n = normalize(&g.title);
                (!text.trim().is_empty() && words.iter().all(|w| n.contains(w.as_str()))) || *s >= 0.8
            })
            .collect();
        hits.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.1.title.cmp(&b.1.title)));
        Ok(hits.into_iter().take(SEARCH_MAX).map(|(_, g)| g.into()).collect())
    }

    /// Testa o login: o perfil do usuário e quantos sistemas o site aceita.
    pub async fn status(&self) -> Result<RaStatus, ProviderError> {
        let (user, key) = self.auth()?;
        let p: Profile = self.http.get_json(&self.url("API_GetUserProfile.php", &[("u", &user), ("y", &key)])?, &[]).await?;
        let Some(name) = p.user.filter(|u| !u.is_empty()) else { return Err(ProviderError::Http(401)) };
        let points = p.total_points.filter(|n| *n > 0).or(p.total_softcore_points).unwrap_or(0);
        Ok(RaStatus { user: name, points, consoles: self.consoles(&key).await?.len() })
    }
}

/// Um jogo escolhido por id que não está na lista do console (a tela mostra só o número).
fn bare(id: u64) -> RaGameView {
    RaGameView { id, title: format!("#{id}"), icon_url: None, achievements: 0, points: 0 }
}

#[async_trait]
impl AchievementSource for RetroAchievements {
    fn name(&self) -> &'static str {
        "retroachievements"
    }

    fn handles(&self, game: &Game) -> bool {
        Self::eligible(game) && self.auth().is_ok()
    }

    async fn fetch(&self, game: &Game, _lang: &str) -> Result<Option<AchievementSet>, ProviderError> {
        let (user, key) = self.auth()?;
        let m = self.find(game).await?;
        let (MatchState::Matched, Some(found)) = (m.state, m.game) else { return Ok(None) };
        let url = self.url("API_GetGameInfoAndUserProgress.php", &[("g", &found.id.to_string()), ("u", &user), ("y", &key)])?;
        let p: Progress = self.http.get_json(&url, &[]).await?;
        if p.achievements.is_empty() {
            return Ok(None);
        }
        Ok(Some(to_set(p)))
    }
}

/// Conquistas do jogo e as do usuário; `DateEarnedHardcore` ausente com `DateEarned` presente: só softcore.
fn to_set(p: Progress) -> AchievementSet {
    let mut list: Vec<RaAchievement> = p.achievements.into_values().collect();
    list.sort_by_key(|a| (a.display_order, a.id));
    let players = p.num_distinct_players.filter(|n| *n > 0);
    let mut set = AchievementSet::default();
    for a in list {
        let api = a.id.to_string();
        let when = a.date_earned_hardcore.as_deref().or(a.date_earned.as_deref()).and_then(unix);
        if let Some(t) = when {
            set.unlocked.push((api.clone(), t));
            if a.date_earned_hardcore.is_none() {
                set.softcore.push(api.clone());
            }
        }
        set.defs.push(AchievementDef {
            api_name: api,
            name: a.title,
            description: a.description,
            hidden: false,
            icon_url: Some(format!("{MEDIA}/Badge/{}.png", a.badge_name)),
            icon_locked_url: Some(format!("{MEDIA}/Badge/{}_lock.png", a.badge_name)),
            rarity: match (a.num_awarded, players) {
                (Some(n), Some(total)) => Some((n as f32 / total as f32 * 100.0).min(100.0)),
                _ => None,
            },
        });
    }
    set
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hash_drops_headers_and_fixes_n64_order() {
        let body = b"abcdefgh";
        let plain = rom_hash("Game Boy", body);
        assert_eq!(plain, format!("{:x}", Md5::digest(body)));
        let mut nes = b"NES\x1a".to_vec();
        nes.extend([0u8; 12]);
        nes.extend(body);
        assert_eq!(rom_hash("NES", &nes), plain);
        let mut snes = vec![0u8; 512];
        snes.extend(vec![7u8; 1024]);
        assert_eq!(rom_hash("SNES", &snes), rom_hash("SNES", &vec![7u8; 1024]));
        let z64 = [0x80, 0x37, 0x12, 0x40, 1, 2, 3, 4];
        let v64 = [0x37, 0x80, 0x40, 0x12, 2, 1, 4, 3];
        let n64 = [0x40, 0x12, 0x37, 0x80, 4, 3, 2, 1];
        assert_eq!(rom_hash("N64", &v64), rom_hash("N64", &z64));
        assert_eq!(rom_hash("N64", &n64), rom_hash("N64", &z64));
    }

    #[test]
    fn earned_without_a_hardcore_date_is_softcore_only() {
        let p: Progress = serde_json::from_str(
            r#"{"NumDistinctPlayers":100,"Achievements":{
                "1":{"ID":1,"Title":"A","BadgeName":"1","DisplayOrder":1,"DateEarned":"2024-01-01 00:00:00","DateEarnedHardcore":"2024-01-02 00:00:00"},
                "2":{"ID":2,"Title":"B","BadgeName":"2","DisplayOrder":2,"DateEarned":"2024-01-03 00:00:00"},
                "3":{"ID":3,"Title":"C","BadgeName":"3","DisplayOrder":3}}}"#,
        )
        .unwrap();
        let set = to_set(p);
        assert_eq!(set.defs.len(), 3);
        assert_eq!(set.unlocked.iter().map(|(a, _)| a.as_str()).collect::<Vec<_>>(), ["1", "2"]);
        assert_eq!(set.unlocked[0].1, unix("2024-01-02 00:00:00").unwrap(), "o hardcore vale como data");
        assert_eq!(set.softcore, ["2"], "só a 2; a 3 nem foi desbloqueada");
    }

    #[test]
    fn dates_are_utc() {
        assert_eq!(unix("1970-01-01 00:00:00"), Some(0));
        assert_eq!(unix("2024-02-29 12:30:15"), Some(1_709_209_815));
        assert_eq!(unix("lixo"), None);
    }

    fn g(id: u64, title: &str) -> RaGame {
        RaGame { id, title: title.into(), icon: String::new(), achievements: 1, points: 1, hashes: vec![] }
    }

    #[test]
    fn titles_match_across_punctuation_regions_and_the() {
        assert_eq!(title_key("The Legend of Zelda: Link's Awakening"), title_key("Legend of Zelda - Link's Awakening (USA) [!]"));
        assert_eq!(title_key("~Hack~ Sonic 2 Delta"), title_key("Sonic 2 Delta"));
        assert_eq!(title_key("Resident Evil 2 [Subset - Leon]"), title_key("Resident Evil 2"));
        assert_ne!(title_key("Final Fantasy VII"), title_key("Final Fantasy VIII"));
    }

    #[test]
    fn plain_titles_beat_hacks_and_subsets() {
        let list = [g(1, "Sonic 2"), g(2, "~Hack~ Sonic 2"), g(3, "Sonic 2 [Subset - Bonus]"), g(4, "Sonic 3")];
        assert_eq!(title_candidates(&list, "Sonic 2").iter().map(|x| x.id).collect::<Vec<_>>(), [1]);
        let only_hack = [g(2, "~Hack~ Sonic 2")];
        assert_eq!(title_candidates(&only_hack, "Sonic 2").len(), 1);
        assert!(title_candidates(&list, "").is_empty());
    }

    #[test]
    fn ra_system_names_become_short_names() {
        assert_eq!(console_alias("PlayStation"), "PS1");
        assert_eq!(console_alias("SNES/Super Famicom"), "SNES");
        assert_eq!(console_alias("Game Boy Advance"), "GBA");
        assert_eq!(console_alias("Vectrex"), "Vectrex");
    }

    /// Toda plataforma que o launcher conhece acha o seu sistema na lista inteira do site (a de
    /// `API_GetConsoleIDs`); só ficam de fora as que o RA não tem.
    #[test]
    fn every_launcher_platform_has_an_ra_system() {
        let all: Vec<ApiConsole> =
            serde_json::from_str(include_str!("../../tests/fixtures/ra/consoles.json")).unwrap();
        let consoles: Vec<RaConsole> = all.into_iter().map(|c| RaConsole { id: c.id, name: c.name }).collect();
        const RA_HAS_NOT: &[&str] = &["Switch", "Xbox 360"];
        let missing: Vec<&str> = crate::emulators::presets::platforms()
            .into_iter()
            .filter(|p| !RA_HAS_NOT.contains(p) && console_for(&consoles, p).is_none())
            .collect();
        assert!(missing.is_empty(), "sem sistema no RA: {missing:?}");
        let id = |p| console_for(&consoles, p).map(|c| c.id);
        assert_eq!((id("Mega Drive"), id("PSP"), id("Neo Geo"), id("PS1")), (Some(1), Some(41), Some(27), Some(12)));
    }
}
