//! RetroAchievements: acha o jogo pelo hash da ROM e lê as conquistas e o progresso do usuário.
//! Sistemas de disco (PS1, Saturn…) ficam para depois: o hash deles lê trilhas específicas do CD.

use std::collections::HashMap;
use std::io::Read;
use std::path::Path;
use std::sync::Arc;

use async_trait::async_trait;
use md5::{Digest, Md5};
use serde::Deserialize;
use tokio::sync::Mutex;

use super::{AchievementDef, AchievementSet, AchievementSource};
use crate::library::Game;
use crate::metadata::{Http, ProviderError};
use crate::sources::{LaunchSpec, SourceId};
use crate::sys::credentials::{Credentials, KEY_RA_KEY, KEY_RA_USER};

pub const RA_API_BASE_URL: &str = "https://retroachievements.org/API";
const MEDIA: &str = "https://media.retroachievements.org/Badge";

/// Id do console no RetroAchievements, pelo nome curto da plataforma. Só cartuchos.
pub fn console_id(platform: &str) -> Option<u32> {
    Some(match platform {
        "Mega Drive" => 1,
        "N64" => 2,
        "SNES" => 3,
        "Game Boy" => 4,
        "GBA" => 5,
        "GBC" => 6,
        "NES" => 7,
        "PC Engine" => 8,
        "32X" => 10,
        "Master System" => 11,
        "Lynx" => 13,
        "Neo Geo Pocket" => 14,
        "Game Gear" => 15,
        "Jaguar" => 17,
        // DS (18) fica de fora: o RA faz o hash do DS por partes, o MD5 do arquivo nunca bate.
        "Atari 2600" => 25,
        "Virtual Boy" => 28,
        "MSX" => 29,
        "ColecoVision" => 44,
        "Intellivision" => 45,
        "Atari 7800" => 51,
        "WonderSwan" => 53,
        _ => return None,
    })
}

/// O hash do RetroAchievements: MD5 do conteúdo, sem os cabeçalhos que o RA ignora e com o N64 na
/// ordem z64.
pub fn rom_hash(platform: &str, bytes: &[u8]) -> String {
    let mut data: Vec<u8> = match platform {
        "NES" if bytes.starts_with(b"NES\x1a") => bytes[16.min(bytes.len())..].to_vec(),
        "SNES" if bytes.len() % 1024 == 512 => bytes[512..].to_vec(),
        "Atari 7800" if bytes.get(1..10) == Some(b"ATARI7800") => bytes[128.min(bytes.len())..].to_vec(),
        "Lynx" if bytes.starts_with(b"LYNX\0") => bytes[64.min(bytes.len())..].to_vec(),
        _ => bytes.to_vec(),
    };
    if platform == "N64" {
        match data.get(..4) {
            // v64: pares de bytes trocados.
            Some([0x37, 0x80, 0x40, 0x12]) => data.chunks_exact_mut(2).for_each(|c| c.swap(0, 1)),
            // n64: palavras de 32 bits invertidas.
            Some([0x40, 0x12, 0x37, 0x80]) => data.chunks_exact_mut(4).for_each(|c| c.reverse()),
            _ => {}
        }
    }
    format!("{:x}", Md5::digest(&data))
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

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct ListedGame {
    #[serde(rename = "ID")]
    id: u64,
    #[serde(default)]
    hashes: Vec<String>,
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

pub struct RetroAchievements {
    http: Arc<Http>,
    credentials: Arc<dyn Credentials>,
    api_base: String,
    /// hash → id do jogo, por console; a lista vem uma vez por execução.
    lists: Mutex<HashMap<u32, HashMap<String, u64>>>,
}

impl RetroAchievements {
    pub fn new(http: Arc<Http>, credentials: Arc<dyn Credentials>, api_base: impl Into<String>) -> Self {
        Self { http, credentials, api_base: api_base.into(), lists: Mutex::new(HashMap::new()) }
    }

    fn auth(&self) -> Result<(String, String), ProviderError> {
        let get = |k| self.credentials.get(k).map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
        match (get(KEY_RA_USER), get(KEY_RA_KEY)) {
            (Some(u), Some(k)) => Ok((u, k)),
            _ => Err(ProviderError::NoCredentials),
        }
    }

    async fn game_id(&self, console: u32, hash: &str, key: &str) -> Result<Option<u64>, ProviderError> {
        let mut lists = self.lists.lock().await;
        if !lists.contains_key(&console) {
            let url = format!("{}/API_GetGameList.php?i={console}&h=1&y={key}", self.api_base);
            let rows: Vec<ListedGame> = self.http.get_json(&url, &[]).await?;
            let map = rows
                .into_iter()
                .flat_map(|g| g.hashes.into_iter().map(move |h| (h.to_lowercase(), g.id)))
                .collect();
            lists.insert(console, map);
        }
        Ok(lists[&console].get(hash).copied())
    }
}

/// A ROM e a plataforma de um jogo de emulador, se for cartucho que o RA conhece.
fn rom_of(game: &Game) -> Option<(&Path, &str, u32)> {
    match &game.launch {
        LaunchSpec::Emulator { rom, platform, .. } => console_id(platform).map(|c| (rom.as_path(), platform.as_str(), c)),
        _ => None,
    }
}

fn read_rom(rom: &Path) -> std::io::Result<Vec<u8>> {
    // shortcut: ROM dentro de .zip/.7z não é lida (dá Ok(None)); descompactar quando pedirem.
    let mut f = std::fs::File::open(rom)?;
    let mut out = Vec::new();
    f.read_to_end(&mut out)?;
    Ok(out)
}

#[async_trait]
impl AchievementSource for RetroAchievements {
    fn name(&self) -> &'static str {
        "retroachievements"
    }

    fn handles(&self, game: &Game) -> bool {
        game.source == SourceId::Emulator && rom_of(game).is_some()
    }

    async fn fetch(&self, game: &Game, _lang: &str) -> Result<Option<AchievementSet>, ProviderError> {
        let Some((rom, platform, console)) = rom_of(game) else { return Ok(None) };
        let (user, key) = self.auth()?;
        let ext = rom.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
        if ext == "zip" || ext == "7z" {
            return Ok(None);
        }
        // Ler e fazer o hash de dezenas de MB fora das threads do tokio.
        let (path, plat) = (rom.to_path_buf(), platform.to_string());
        let hash = match tokio::task::spawn_blocking(move || read_rom(&path).map(|b| rom_hash(&plat, &b))).await {
            Ok(Ok(h)) => h,
            Ok(Err(e)) => {
                tracing::warn!(rom = %rom.display(), error = %e, "RA: ROM ilegível");
                return Ok(None);
            }
            Err(e) => {
                tracing::warn!(rom = %rom.display(), error = %e, "RA: hash da ROM falhou");
                return Ok(None);
            }
        };
        let Some(id) = self.game_id(console, &hash, &key).await? else {
            return Ok(None);
        };
        let url = format!("{}/API_GetGameInfoAndUserProgress.php?g={id}&u={user}&y={key}", self.api_base);
        let p: Progress = self.http.get_json(&url, &[]).await?;
        if p.achievements.is_empty() {
            return Ok(None);
        }
        let mut list: Vec<RaAchievement> = p.achievements.into_values().collect();
        list.sort_by_key(|a| (a.display_order, a.id));
        let players = p.num_distinct_players.filter(|n| *n > 0);
        let mut set = AchievementSet::default();
        for a in list {
            let api = a.id.to_string();
            let when = a.date_earned_hardcore.as_deref().or(a.date_earned.as_deref()).and_then(unix);
            if let Some(t) = when {
                set.unlocked.push((api.clone(), t));
            }
            set.defs.push(AchievementDef {
                api_name: api,
                name: a.title,
                description: a.description,
                hidden: false,
                icon_url: Some(format!("{MEDIA}/{}.png", a.badge_name)),
                icon_locked_url: Some(format!("{MEDIA}/{}_lock.png", a.badge_name)),
                rarity: match (a.num_awarded, players) {
                    (Some(n), Some(total)) => Some((n as f32 / total as f32 * 100.0).min(100.0)),
                    _ => None,
                },
            });
        }
        Ok(Some(set))
    }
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
    fn dates_are_utc() {
        assert_eq!(unix("1970-01-01 00:00:00"), Some(0));
        assert_eq!(unix("2024-02-29 12:30:15"), Some(1_709_209_815));
        assert_eq!(unix("lixo"), None);
        assert_eq!(console_id("PS1"), None);
    }
}
