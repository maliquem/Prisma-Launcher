//! Conquistas da Steam: schema e desbloqueios dos arquivos de `appcache\stats`, raridade pela
//! API pública e, sem schema local, a Steam Web API com a chave do usuário.
//! Formato dos arquivos: `docs/research/2026-11-11-steam-conquistas-locais.md`.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use async_trait::async_trait;
use serde::Deserialize;

use super::kv_bin::{self, Kv};
use super::{AchievementDef, AchievementSet, AchievementSource, AchievementStore};
use crate::clock::Clock;
use crate::library::{Db, Game, Games};
use crate::metadata::{Http, ProviderError};
use crate::sources::SourceId;
use crate::sources::steam::{STEAMID64_BASE, active_account};
use crate::sys::credentials::{Credentials, KEY_STEAM_WEB_API};

pub const STEAM_API_BASE_URL: &str = "https://api.steampowered.com";

/// Ícones do schema local: o nome do arquivo já traz `.jpg`.
const ICON_CDN: &str = "https://cdn.akamai.steamstatic.com/steamcommunity/public/images/apps";

const FALLBACK_LANGUAGE: &str = "english";

/// Edição do jogo com a hora (unix) da última raridade buscada.
const RARITY_AT_KEY: &str = "ach.rarity_at.steam";
/// A raridade global muda devagar: mais nova que isto, vale a gravada.
const RARITY_MAX_AGE_SECS: i64 = 7 * 24 * 3600;

/// Idioma da configuração `lang` → nome do idioma na Steam; desconhecido vira inglês.
fn steam_language(lang: &str) -> &'static str {
    match lang {
        "pt-BR" => "brazilian",
        "es" => "latam",
        "ru" => "russian",
        "zh-CN" => "schinese",
        _ => FALLBACK_LANGUAGE,
    }
}

pub struct SteamAchievements {
    root: Option<PathBuf>,
    http: Arc<Http>,
    credentials: Arc<dyn Credentials>,
    api_base: String,
    /// Onde a raridade gravada e a hora dela são lidas; sem isto, busca sempre.
    rarity_cache: Option<(Arc<Db>, Arc<dyn Clock>)>,
}

impl SteamAchievements {
    pub fn new(
        root: Option<PathBuf>,
        http: Arc<Http>,
        credentials: Arc<dyn Credentials>,
        api_base: impl Into<String>,
    ) -> Self {
        Self {
            root,
            http,
            credentials,
            api_base: api_base.into(),
            rarity_cache: None,
        }
    }

    /// Reaproveita a raridade gravada há menos de 7 dias em vez de pedir de novo a cada atualização.
    pub fn with_rarity_cache(mut self, db: Arc<Db>, clock: Arc<dyn Clock>) -> Self {
        self.rarity_cache = Some((db, clock));
        self
    }

    /// Copia a raridade gravada se ela tem menos de 7 dias e cobre todas as conquistas de `set`.
    fn reuse_rarity(&self, game_id: i64, set: &mut AchievementSet) -> bool {
        let Some((db, clock)) = &self.rarity_cache else {
            return false;
        };
        let fresh = Games::overrides(db, game_id)
            .ok()
            .and_then(|o| o.get(RARITY_AT_KEY)?.parse::<i64>().ok())
            .is_some_and(|at| (0..RARITY_MAX_AGE_SECS).contains(&(clock.now() - at)));
        if !fresh {
            return false;
        }
        let Ok(stored) = AchievementStore::rarities(db, game_id, "steam") else {
            return false;
        };
        if !set.defs.iter().all(|d| stored.contains_key(&d.api_name)) {
            return false;
        }
        for def in &mut set.defs {
            def.rarity = stored[&def.api_name];
        }
        true
    }

    fn stats_dir(&self) -> Option<PathBuf> {
        self.root.as_ref().map(|r| r.join("appcache").join("stats"))
    }

    /// Arquivo do usuário: o da conta ativa; sem conta conhecida, o mais recente do app.
    fn user_file(&self, dir: &Path, appid: u32) -> Option<PathBuf> {
        let account = self.root.as_deref().and_then(active_account);
        match account {
            Some(account) => Some(dir.join(format!("UserGameStats_{account}_{appid}.bin"))),
            None => newest_user_file(dir, appid),
        }
    }

    /// `Ok(None)`: não há schema local legível. `Ok(Some(None))`: o schema não tem conquistas.
    /// Arquivo do usuário ausente = nada desbloqueado; ilegível ou corrompido = `Err`, para o
    /// Core manter os desbloqueios já salvos (Ruling R10).
    fn local(
        &self,
        appid: u32,
        language: &str,
    ) -> Result<Option<Option<AchievementSet>>, ProviderError> {
        let Some(dir) = self.stats_dir() else {
            return Ok(None);
        };
        // Schema ruim vale como ausente: cai na Web API (com chave) ou em "sem conquistas".
        let schema = match read_kv(&dir.join(format!("UserGameStatsSchema_{appid}.bin"))) {
            Ok(Some(kv)) => kv,
            Ok(None) => return Ok(None),
            // `read_kv` já avisou.
            Err(_) => return Ok(None),
        };
        let bits = schema_bits(&schema);
        if bits.is_empty() {
            return Ok(Some(None));
        }
        let user = match self.user_file(&dir, appid) {
            Some(p) => read_kv(&p)?,
            None => None,
        };
        let mut set = AchievementSet::default();
        for b in &bits {
            set.defs.push(local_def(appid, b, language));
            if let Some(at) = user.as_ref().and_then(|u| unlock_time(u, b)) {
                set.unlocked.push((b.api_name.clone(), at));
            }
        }
        Ok(Some(Some(set)))
    }

    async fn web_api(
        &self,
        key: &str,
        appid: u32,
        language: &str,
    ) -> Result<Option<AchievementSet>, ProviderError> {
        // Sem conta não há como saber o que está desbloqueado: erro, para o Core manter os
        // desbloqueios já salvos em vez de gravar tudo como bloqueado.
        let Some(account) = self.root.as_deref().and_then(active_account) else {
            return Err(ProviderError::Network("conta ativa da Steam desconhecida".into()));
        };
        let base = &self.api_base;
        let url = format!(
            "{base}/ISteamUserStats/GetSchemaForGame/v2/?key={key}&appid={appid}&l={language}"
        );
        let schema: SchemaResponse = self.http.get_json(&url, &[]).await?;
        let achievements = schema
            .game
            .and_then(|g| g.available_game_stats)
            .map(|s| s.achievements)
            .unwrap_or_default();
        if achievements.is_empty() {
            return Ok(None);
        }
        let defs: Vec<AchievementDef> = achievements
            .into_iter()
            .map(|a| AchievementDef {
                name: a.display_name.unwrap_or_else(|| a.name.clone()),
                api_name: a.name,
                description: a.description.unwrap_or_default(),
                hidden: a.hidden != 0,
                icon_url: a.icon.filter(|s| !s.is_empty()),
                icon_locked_url: a.icongray.filter(|s| !s.is_empty()),
                rarity: None,
            })
            .collect();

        let mut unlocked = Vec::new();
        {
            let steamid = STEAMID64_BASE + u64::from(account);
            let url = format!(
                "{base}/ISteamUserStats/GetPlayerAchievements/v1/?key={key}&steamid={steamid}&appid={appid}&l={language}"
            );
            let player: PlayerResponse = self.http.get_json(&url, &[]).await?;
            let mine = player
                .playerstats
                .and_then(|p| p.achievements)
                .unwrap_or_default();
            // Na ordem do schema, como os arquivos locais.
            for d in &defs {
                if let Some(p) = mine
                    .iter()
                    .find(|p| p.apiname == d.api_name && p.achieved != 0)
                {
                    unlocked.push((d.api_name.clone(), p.unlocktime));
                }
            }
        }
        Ok(Some(AchievementSet { defs, unlocked, ..Default::default() }))
    }

    /// Preenche `rarity` pela API pública. Qualquer falha só deixa a raridade vazia (e devolve `false`).
    async fn add_rarity(&self, appid: u32, set: &mut AchievementSet) -> bool {
        let url = format!(
            "{}/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/?gameid={appid}",
            self.api_base
        );
        let resp: RarityResponse = match self.http.get_json(&url, &[]).await {
            Ok(r) => r,
            Err(e) => {
                tracing::warn!(appid, error = %e, "raridade das conquistas indisponível");
                return false;
            }
        };
        let list = resp
            .achievementpercentages
            .map(|a| a.achievements)
            .unwrap_or_default();
        for def in &mut set.defs {
            def.rarity = list
                .iter()
                .find(|p| p.name == def.api_name)
                .and_then(|p| percent(&p.percent));
        }
        true
    }
}

#[async_trait]
impl AchievementSource for SteamAchievements {
    fn name(&self) -> &'static str {
        "steam"
    }

    fn handles(&self, game: &Game) -> bool {
        game.source == SourceId::Steam
    }

    async fn fetch(
        &self,
        game: &Game,
        lang: &str,
    ) -> Result<Option<AchievementSet>, ProviderError> {
        let Ok(appid) = game.source_id.trim().parse::<u32>() else {
            tracing::warn!(source_id = %game.source_id, "appid da Steam inválido");
            return Ok(None);
        };
        let language = steam_language(lang);
        let set = match self.local(appid, language)? {
            Some(set) => set,
            None => match self.credentials.get(KEY_STEAM_WEB_API) {
                Some(key) if !key.trim().is_empty() => {
                    self.web_api(key.trim(), appid, language).await?
                }
                _ => None,
            },
        };
        let Some(mut set) = set else {
            return Ok(None);
        };
        if !self.reuse_rarity(game.id, &mut set)
            && self.add_rarity(appid, &mut set).await
            && let Some((db, clock)) = &self.rarity_cache
            && let Err(e) = Games::set_override(db, game.id, RARITY_AT_KEY, Some(&clock.now().to_string()))
        {
            tracing::warn!(game = game.id, error = %e, "falha ao gravar a hora da raridade");
        }
        Ok(Some(set))
    }
}

// --- Arquivos locais ---

/// Lê e interpreta um arquivo binário. Ausente: `Ok(None)`; não lido: `Network`; corrompido:
/// `Parse`.
fn read_kv(path: &Path) -> Result<Option<Kv>, ProviderError> {
    let bytes = match fs::read(path) {
        Ok(b) => b,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => {
            tracing::warn!(file = %path.display(), error = %e, "arquivo de conquistas não lido");
            return Err(ProviderError::Network(format!("{}: {e}", path.display())));
        }
    };
    match kv_bin::parse(&bytes) {
        Ok(kv) => Ok(Some(kv)),
        Err(e) => {
            tracing::warn!(file = %path.display(), error = %e, "arquivo de conquistas ilegível");
            Err(ProviderError::Parse(format!("{}: {e}", path.display())))
        }
    }
}

/// `UserGameStats_{conta}_{appid}.bin` com a data de modificação mais recente.
fn newest_user_file(dir: &Path, appid: u32) -> Option<PathBuf> {
    let suffix = format!("_{appid}.bin");
    fs::read_dir(dir)
        .ok()?
        .filter_map(Result::ok)
        .filter(|e| {
            let name = e.file_name();
            let Some(name) = name.to_str() else {
                return false;
            };
            name.strip_prefix("UserGameStats_")
                .and_then(|rest| rest.strip_suffix(&suffix))
                .is_some_and(|id| !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit()))
        })
        .filter_map(|e| {
            let modified = e.metadata().and_then(|m| m.modified()).ok()?;
            Some((modified, e.path()))
        })
        .max_by_key(|(modified, _)| *modified)
        .map(|(_, path)| path)
}

/// Uma conquista do schema: estatística e bit onde mora.
struct SchemaBit<'a> {
    stat: &'a str,
    bit: u32,
    api_name: String,
    node: &'a Kv,
}

/// Número em int ou em texto.
fn kv_number(kv: &Kv) -> Option<i64> {
    kv.as_i64().or_else(|| kv.as_str()?.trim().parse().ok())
}

/// Filhos de um mapa cujas chaves são números, em ordem numérica.
fn numbered(map: &Kv) -> Vec<(u32, &str, &Kv)> {
    let mut out: Vec<(u32, &str, &Kv)> = map
        .entries()
        .iter()
        .filter_map(|(k, v)| Some((k.trim().parse().ok()?, k.as_str(), v)))
        .collect();
    out.sort_by_key(|e| e.0);
    out
}

/// Todas as conquistas do schema, por estatística e bit. Estatística de conquistas é a que tem
/// filho `bits`, qualquer que seja o `type`.
fn schema_bits(schema: &Kv) -> Vec<SchemaBit<'_>> {
    // A raiz tem uma chave só, o appid.
    let Some(stats) = schema.entries().iter().find_map(|(_, v)| v.get("stats")) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for (_, stat, node) in numbered(stats) {
        let Some(bits) = node.get("bits") else {
            continue;
        };
        for (bit, _, b) in numbered(bits) {
            let Some(api_name) = b.get("name").and_then(Kv::as_str).filter(|s| !s.is_empty())
            else {
                continue;
            };
            out.push(SchemaBit {
                stat,
                bit,
                api_name: api_name.to_string(),
                node: b,
            });
        }
    }
    out
}

/// Texto localizado: string simples, ou mapa de idiomas (idioma pedido, `english`, a primeira
/// chave que não seja `token`).
fn localized(kv: Option<&Kv>, language: &str) -> Option<String> {
    match kv? {
        Kv::Str(s) => Some(s.clone()),
        map @ Kv::Map(entries) => map
            .get(language)
            .or_else(|| map.get(FALLBACK_LANGUAGE))
            .and_then(Kv::as_str)
            .or_else(|| {
                entries
                    .iter()
                    .filter(|(k, _)| !k.eq_ignore_ascii_case("token"))
                    .find_map(|(_, v)| v.as_str())
            })
            .map(str::to_string),
        _ => None,
    }
}

fn icon(appid: u32, display: Option<&Kv>, key: &str) -> Option<String> {
    let file = display?.get(key)?.as_str()?.trim();
    (!file.is_empty()).then(|| format!("{ICON_CDN}/{appid}/{file}"))
}

fn local_def(appid: u32, b: &SchemaBit<'_>, language: &str) -> AchievementDef {
    let display = b.node.get("display");
    AchievementDef {
        api_name: b.api_name.clone(),
        name: localized(display.and_then(|d| d.get("name")), language)
            .unwrap_or_else(|| b.api_name.clone()),
        description: localized(display.and_then(|d| d.get("desc")), language).unwrap_or_default(),
        hidden: display
            .and_then(|d| d.get("hidden"))
            .and_then(kv_number)
            .is_some_and(|h| h != 0),
        icon_url: icon(appid, display, "icon"),
        icon_locked_url: icon(appid, display, "icon_gray"),
        rarity: None,
    }
}

/// Hora do desbloqueio, se o bit está ligado na máscara `data` da estatística (hora 0 se falta).
fn unlock_time(user: &Kv, b: &SchemaBit<'_>) -> Option<i64> {
    let stat = user.path(&["cache", b.stat])?;
    // Máscara gravada como int32: com o bit 31 ligado vem negativa.
    let mask = stat.get("data").and_then(kv_number)? as u32;
    let set = 1u32.checked_shl(b.bit).is_some_and(|m| mask & m != 0);
    if !set {
        return None;
    }
    let time = stat
        .get("AchievementTimes")
        .map(numbered)
        .and_then(|times| times.into_iter().find(|t| t.0 == b.bit))
        .and_then(|t| kv_number(t.2))
        .unwrap_or(0);
    Some(time)
}

// --- Respostas da Web API ---

#[derive(Deserialize)]
struct SchemaResponse {
    game: Option<SchemaGame>,
}

#[derive(Deserialize)]
struct SchemaGame {
    #[serde(rename = "availableGameStats")]
    available_game_stats: Option<SchemaStats>,
}

#[derive(Deserialize)]
struct SchemaStats {
    #[serde(default)]
    achievements: Vec<SchemaAchievement>,
}

#[derive(Deserialize)]
struct SchemaAchievement {
    name: String,
    #[serde(rename = "displayName")]
    display_name: Option<String>,
    description: Option<String>,
    #[serde(default)]
    hidden: i64,
    icon: Option<String>,
    icongray: Option<String>,
}

#[derive(Deserialize)]
struct PlayerResponse {
    playerstats: Option<PlayerStats>,
}

#[derive(Deserialize)]
struct PlayerStats {
    achievements: Option<Vec<PlayerAchievement>>,
}

#[derive(Deserialize)]
struct PlayerAchievement {
    apiname: String,
    #[serde(default)]
    achieved: i64,
    #[serde(default)]
    unlocktime: i64,
}

#[derive(Deserialize)]
struct RarityResponse {
    achievementpercentages: Option<RarityList>,
}

#[derive(Deserialize)]
struct RarityList {
    #[serde(default)]
    achievements: Vec<RarityEntry>,
}

#[derive(Deserialize)]
struct RarityEntry {
    name: String,
    /// Número ou texto, conforme a versão da API.
    percent: serde_json::Value,
}

/// Porcentagem válida (0–100); NaN, fora da faixa ou ilegível vira `None`.
fn percent(v: &serde_json::Value) -> Option<f32> {
    let p = match v {
        serde_json::Value::Number(n) => n.as_f64()?,
        serde_json::Value::String(s) => s.trim().parse().ok()?,
        _ => return None,
    };
    (0.0..=100.0).contains(&p).then_some(p as f32)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn languages_map_to_steam_names() {
        assert_eq!(steam_language("en"), "english");
        assert_eq!(steam_language("pt-BR"), "brazilian");
        assert_eq!(steam_language("es"), "latam");
        assert_eq!(steam_language("ru"), "russian");
        assert_eq!(steam_language("zh-CN"), "schinese");
        assert_eq!(steam_language("fr"), "english");
    }

    #[test]
    fn percent_rejects_nan_and_out_of_range() {
        use serde_json::json;
        assert_eq!(percent(&json!(12.5)), Some(12.5));
        assert_eq!(percent(&json!("0")), Some(0.0));
        assert_eq!(percent(&json!("NaN")), None);
        assert_eq!(percent(&json!(100.01)), None);
        assert_eq!(percent(&json!(-0.5)), None);
        assert_eq!(percent(&json!(null)), None);
    }
}
