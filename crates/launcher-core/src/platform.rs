//! Plataforma de cada jogo ("PS1", "PC"...), para filtrar a biblioteca (Plano 6, Parte C).
//!
//! Ordem: a edição manual (termo `platform`, Plano 7), a marca `recomp.json` do recomp, a plataforma do
//! primeiro lançamento no IGDB para um recomp sem marca, a lista do IGDB e, sem nada disso,
//! "PC" para Steam, GOG e Epic.

use std::collections::HashMap;
use std::path::Path;

use serde::Deserialize;

use crate::library::{Db, DbError, Game, TermField, Terms};
use crate::metadata::{Field, MetadataStore};
use crate::sources::SourceId;

/// Apelidos em minúsculas → o nome curto que a interface mostra.
const ALIASES: &[(&str, &str)] = &[
    ("pc", "PC"),
    ("win", "PC"),
    ("windows", "PC"),
    ("pc (microsoft windows)", "PC"),
    ("dos", "DOS"),
    ("mac", "Mac"),
    ("linux", "Linux"),
    ("ps", "PS1"),
    ("ps1", "PS1"),
    ("psx", "PS1"),
    ("playstation", "PS1"),
    ("ps2", "PS2"),
    ("playstation 2", "PS2"),
    ("ps3", "PS3"),
    ("ps4", "PS4"),
    ("ps5", "PS5"),
    ("psp", "PSP"),
    ("vita", "Vita"),
    ("nes", "NES"),
    ("famicom", "NES"),
    ("snes", "SNES"),
    ("super nintendo", "SNES"),
    ("sfam", "SNES"),
    ("n64", "N64"),
    ("nintendo 64", "N64"),
    ("ngc", "GameCube"),
    ("gc", "GameCube"),
    ("gamecube", "GameCube"),
    ("wii", "Wii"),
    ("wiiu", "Wii U"),
    ("wii u", "Wii U"),
    ("switch", "Switch"),
    ("gb", "Game Boy"),
    ("game boy", "Game Boy"),
    ("gbc", "GBC"),
    ("gba", "GBA"),
    ("nds", "DS"),
    ("ds", "DS"),
    ("3ds", "3DS"),
    ("genesis/megadrive", "Mega Drive"),
    ("genesis", "Mega Drive"),
    ("mega drive", "Mega Drive"),
    ("saturn", "Saturn"),
    ("sat", "Saturn"),
    ("dc", "Dreamcast"),
    ("dreamcast", "Dreamcast"),
    ("xbox", "Xbox"),
    ("x360", "Xbox 360"),
    ("xone", "Xbox One"),
    ("arcade", "Arcade"),
    ("xbox 360", "Xbox 360"),
    ("megadrive", "Mega Drive"),
    ("md", "Mega Drive"),
    ("sms", "Master System"),
    ("master system", "Master System"),
    ("gg", "Game Gear"),
    ("game gear", "Game Gear"),
    ("segacd", "Sega CD"),
    ("sega cd", "Sega CD"),
    ("megacd", "Sega CD"),
    ("32x", "32X"),
    ("pce", "PC Engine"),
    ("pc engine", "PC Engine"),
    ("tg16", "PC Engine"),
    ("turbografx-16", "PC Engine"),
    ("neogeo", "Neo Geo"),
    ("neo geo", "Neo Geo"),
    ("neocd", "Neo Geo CD"),
    ("neo geo cd", "Neo Geo CD"),
    ("ngp", "Neo Geo Pocket"),
    ("neo geo pocket", "Neo Geo Pocket"),
    ("2600", "Atari 2600"),
    ("atari 2600", "Atari 2600"),
    ("7800", "Atari 7800"),
    ("atari 7800", "Atari 7800"),
    ("lynx", "Lynx"),
    ("jaguar", "Jaguar"),
    ("ws", "WonderSwan"),
    ("wonderswan", "WonderSwan"),
    ("vb", "Virtual Boy"),
    ("virtual boy", "Virtual Boy"),
    ("msx", "MSX"),
    ("coleco", "ColecoVision"),
    ("colecovision", "ColecoVision"),
    ("intellivision", "Intellivision"),
    ("3do", "3DO"),
];

/// O nome curto de uma plataforma ("playstation" → "PS1"); sem apelido, o texto como veio.
pub fn alias(s: &str) -> String {
    let t = s.trim();
    let low = t.to_lowercase();
    ALIASES
        .iter()
        .find(|(k, _)| *k == low)
        .map(|(_, v)| (*v).to_string())
        .unwrap_or_else(|| t.to_string())
}

/// "PS1, pc; Mac" → ["PS1", "PC", "Mac"], sem vazios nem repetidos, na ordem.
pub fn split(v: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for p in v.split([',', ';']).map(alias) {
        if !p.is_empty() && !out.contains(&p) {
            out.push(p);
        }
    }
    out
}

/// A marca que os recomps gravam: `{"platform": "PS1", "original": "Breath of Fire IV",
/// "manual": {"en": "https://…", "pt-BR": "https://…"}}`. `manual` também pode ser um endereço só.
#[derive(Clone, Debug, Default, PartialEq, Eq, Deserialize)]
pub struct RecompMark {
    pub platform: Option<String>,
    /// Nome do jogo original, usado na busca de metadados.
    pub original: Option<String>,
    #[serde(default)]
    pub manual: Option<ManualLinks>,
    /// Id exato do jogo no RetroAchievements, para quando o título não basta.
    #[serde(default)]
    pub retroachievements: Option<u64>,
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(untagged)]
pub enum ManualLinks {
    One(String),
    ByLang(HashMap<String, String>),
}

impl RecompMark {
    /// O manual no idioma (`pt-BR`, depois `pt`), senão o inglês, senão qualquer um.
    pub fn manual_for(&self, lang: &str) -> Option<String> {
        let pick = match self.manual.as_ref()? {
            ManualLinks::One(url) => Some(url.clone()),
            ManualLinks::ByLang(m) => {
                let base = lang.split('-').next().unwrap_or(lang);
                [lang, base, "en"]
                    .iter()
                    .find_map(|l| m.get(*l))
                    .or_else(|| m.values().min())
                    .cloned()
            }
        };
        pick.map(|u| u.trim().to_string()).filter(|u| !u.is_empty())
    }
}

/// Fontes cujos jogos podem trazer `recomp.json`.
pub fn may_have_mark(source: SourceId) -> bool {
    matches!(source, SourceId::Manual | SourceId::Recomp)
}

/// Lê `recomp.json` na pasta do executável ou na de cima. Arquivo inválido conta como ausente.
pub fn recomp_mark(install_dir: &Path) -> Option<RecompMark> {
    if install_dir.as_os_str().is_empty() {
        return None;
    }
    [Some(install_dir), install_dir.parent()]
        .into_iter()
        .flatten()
        .find_map(|dir| {
            let text = std::fs::read_to_string(dir.join("recomp.json")).ok()?;
            serde_json::from_str(&text).ok()
        })
}

/// Remove sufixos comuns de projetos recomp ("Recomp", "Recompiled", "PC Port", "PC") para busca de metadados.
fn strip_recomp_suffix(name: &str) -> Option<String> {
    let trimmed = name.trim();
    const SUFFIXES: &[&str] = &[
        ": Recompiled",
        " - Recompiled",
        " Recompiled",
        ": Recomp",
        " - Recomp",
        " Recomp",
        " PC Port",
        " PC",
    ];
    let lower = trimmed.to_ascii_lowercase();
    for sfx in SUFFIXES {
        let sfx_low = sfx.to_ascii_lowercase();
        if lower.ends_with(&sfx_low) {
            let cut = trimmed[..trimmed.len() - sfx.len()].trim_end_matches([' ', '-', ':']).trim();
            if cut.chars().count() >= 3 {
                return Some(cut.to_string());
            }
        }
    }
    None
}

/// O jogo como a busca de metadados deve vê-lo: usa o nome real do jogo em vez do nome do recomp
/// (`recomp.json.original`, catálogo do RecompLauncher `pc-catalog.json`, ou limpeza de sufixo).
pub fn search_game(game: &Game) -> std::borrow::Cow<'_, Game> {
    use std::borrow::Cow;
    if !may_have_mark(game.source) {
        return Cow::Borrowed(game);
    }
    if let Some(name) = recomp_mark(&game.install_dir).and_then(|m| m.original) {
        let trimmed = name.trim();
        if !trimmed.is_empty() {
            return Cow::Owned(Game {
                name: trimmed.to_string(),
                ..game.clone()
            });
        }
    }
    if let Some(rl_id) = game.source_id.strip_prefix("recomplauncher:") {
        if let Some(real_name) = crate::sources::recomp::recomp_launcher_game_name(rl_id) {
            return Cow::Owned(Game {
                name: real_name,
                ..game.clone()
            });
        }
    }
    if looks_like_recomp(game) {
        if let Some(clean) = strip_recomp_suffix(&game.name) {
            return Cow::Owned(Game {
                name: clean,
                ..game.clone()
            });
        }
    }
    Cow::Borrowed(game)
}

/// Jogo da fonte Recomps, ou manual com "recomp" no nome ou na pasta, sem marca.
pub fn looks_like_recomp(game: &Game) -> bool {
    game.source == SourceId::Recomp
        || (game.source == SourceId::Manual
            && (game.name.to_lowercase().contains("recomp")
                || game
                    .install_dir
                    .to_string_lossy()
                    .to_lowercase()
                    .contains("recomp")))
}

/// A plataforma de um jogo, das fontes já lidas. `metadata` é a lista do IGDB, com o primeiro
/// lançamento na frente.
pub fn resolve(
    game: &Game,
    edited: Option<&str>,
    mark: Option<&RecompMark>,
    metadata: Option<&str>,
) -> Vec<String> {
    if let Some(v) = edited.map(split).filter(|v| !v.is_empty()) {
        return v;
    }
    if let Some(p) = mark.and_then(|m| m.platform.as_deref()).map(split).filter(|v| !v.is_empty()) {
        return p;
    }
    if let crate::sources::LaunchSpec::Emulator { platform, .. } = &game.launch {
        if !platform.is_empty() {
            return vec![alias(platform)];
        }
    }
    if let Some(list) = metadata.map(split).filter(|v| !v.is_empty()) {
        return if looks_like_recomp(game) {
            list.into_iter().take(1).collect()
        } else {
            list
        };
    }
    match game.source {
        SourceId::Steam | SourceId::Gog | SourceId::Epic | SourceId::Xbox => vec!["PC".to_string()],
        SourceId::Manual | SourceId::Emulator | SourceId::Recomp => Vec::new(),
    }
}

/// A plataforma de cada jogo, com duas consultas para a biblioteca toda.
// shortcut: lê o recomp.json dos jogos manuais a cada chamada; são poucos e o arquivo é
// pequeno. Se a lista ficar lenta com muitos manuais, guardar a marca ao importar.
pub fn platforms_by_game(db: &Db, games: &[Game]) -> Result<HashMap<i64, Vec<String>>, DbError> {
    let edited = db.with(|c| Terms::first_by_game(c, TermField::Platform))?;
    let metadata = MetadataStore::values_by_game(db, Field::Platforms)?;
    Ok(games
        .iter()
        .map(|g| {
            let mark = (may_have_mark(g.source) && !edited.contains_key(&g.id))
                .then(|| recomp_mark(&g.install_dir))
                .flatten();
            let list = resolve(
                g,
                edited.get(&g.id).map(String::as_str),
                mark.as_ref(),
                metadata.get(&g.id).map(String::as_str),
            );
            (g.id, list)
        })
        .collect())
}

/// A plataforma de um jogo só.
pub fn platforms_of(db: &Db, game: &Game) -> Result<Vec<String>, DbError> {
    Ok(platforms_by_game(db, std::slice::from_ref(game))?.remove(&game.id).unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clock::FakeClock;
    use crate::library::Games;
    use crate::sources::{ImportedGame, LaunchSpec};

    #[test]
    fn alias_shortens_and_keeps_unknown() {
        assert_eq!(alias(" PlayStation "), "PS1");
        assert_eq!(alias("pc (Microsoft Windows)"), "PC");
        assert_eq!(alias("Neo Geo"), "Neo Geo");
        assert_eq!(split("ps1, PC; psx ,"), ["PS1", "PC"]);
    }

    fn game(db: &Db, source: SourceId, name: &str, dir: &Path) -> Game {
        let imported = ImportedGame {
            source,
            source_id: name.to_string(),
            name: name.to_string(),
            install_dir: dir.to_path_buf(),
            launch: LaunchSpec::Exe {
                path: dir.join("game.exe"),
                args: vec![],
                workdir: None,
            },
        };
        let report = Games::reconcile(db, &FakeClock::new(0), source, &[imported]).unwrap();
        Games::get(db, report.added[0]).unwrap().unwrap()
    }

    #[test]
    fn recomp_mark_beside_or_above_the_exe() {
        let tmp = tempfile::tempdir().unwrap();
        let bin = tmp.path().join("bin");
        std::fs::create_dir(&bin).unwrap();
        assert_eq!(recomp_mark(&bin), None);
        std::fs::write(
            tmp.path().join("recomp.json"),
            r#"{"platform": "PS1", "original": "Breath of Fire IV"}"#,
        )
        .unwrap();
        let mark = recomp_mark(&bin).unwrap();
        let db = Db::open_in_memory().unwrap();
        let g = game(&db, SourceId::Manual, "BoF4 Recomp", &bin);
        assert_eq!(search_game(&g).name, "Breath of Fire IV");
        assert_eq!(mark.platform.as_deref(), Some("PS1"));
        assert_eq!(mark.original.as_deref(), Some("Breath of Fire IV"));
        std::fs::write(bin.join("recomp.json"), "não é json").unwrap();
        // O de baixo inválido não esconde o de cima.
        assert!(recomp_mark(&bin).is_some());
    }

    #[test]
    fn edit_wins_then_mark_then_first_release_then_pc() {
        let db = Db::open_in_memory().unwrap();
        let tmp = tempfile::tempdir().unwrap();
        let marked = tmp.path().join("marked");
        let plain = tmp.path().join("BoF Recomp");
        std::fs::create_dir_all(&marked).unwrap();
        std::fs::create_dir_all(&plain).unwrap();
        std::fs::write(marked.join("recomp.json"), r#"{"platform": "playstation"}"#).unwrap();

        let a = game(&db, SourceId::Manual, "Breath of Fire IV", &marked).id;
        let b = game(&db, SourceId::Manual, "Outro", &plain).id;
        let c = game(&db, SourceId::Steam, "Hades", tmp.path()).id;
        let d = game(&db, SourceId::Manual, "Solto", tmp.path()).id;
        let save = |id, v: &str| {
            MetadataStore::save_text(&db, id, "igdb", &[(Field::Platforms, v.to_string())], 1)
                .unwrap()
        };
        save(a, "PC");
        save(b, "PS1, PC");
        let all = Games::list(&db).unwrap();
        let p = platforms_by_game(&db, &all).unwrap();
        assert_eq!(p[&a], ["PS1"]);
        assert_eq!(p[&b], ["PS1"]);
        assert_eq!(p[&c], ["PC"]);
        assert!(p[&d].is_empty());

        db.with(|c| Terms::set(c, a, TermField::Platform, &["ps2".to_string()])).unwrap();
        save(c, "PC, Switch");
        let p = platforms_by_game(&db, &Games::list(&db).unwrap()).unwrap();
        assert_eq!(p[&a], ["PS2"]);
        assert_eq!(p[&c], ["PC", "Switch"]);
    }

    #[test]
    fn rom_folder_platform_after_edit_before_igdb() {
        let db = Db::open_in_memory().unwrap();
        let rom = ImportedGame {
            source: SourceId::Emulator,
            source_id: "abc".into(),
            name: "Chrono Trigger".into(),
            install_dir: "C:/roms/snes".into(),
            launch: LaunchSpec::Emulator { rom: "C:/roms/snes/ct.sfc".into(), profile: None, platform: "snes".into(), discs: vec![] },
        };
        let id = Games::reconcile(&db, &FakeClock::new(0), SourceId::Emulator, &[rom]).unwrap().added[0];
        let g = Games::get(&db, id).unwrap().unwrap();
        assert_eq!(resolve(&g, None, None, Some("PC, Switch")), ["SNES"]);
        assert_eq!(resolve(&g, Some("Super Famicom"), None, None), ["Super Famicom"]);
    }
}
