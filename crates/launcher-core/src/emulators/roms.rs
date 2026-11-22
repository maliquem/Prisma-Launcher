//! Varredura das pastas de ROMs: um jogo por ROM, com a plataforma da pasta (ou da subpasta).

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use super::{presets, Emulator, RomFolder};
use crate::platform::alias;
use crate::sources::{ImportedGame, LaunchSpec, Source, SourceError, SourceId};

/// As extensões aceitas por plataforma (chave em minúsculas): as dos perfis ativos; plataforma sem
/// perfil usa a tabela pronta.
pub fn accepted(emus: &[Emulator], platforms: &[String]) -> HashMap<String, Vec<String>> {
    let mut out: HashMap<String, Vec<String>> = HashMap::new();
    for p in platforms {
        let mut exts: Vec<String> = emus
            .iter()
            .flat_map(|e| &e.profiles)
            .filter(|x| x.enabled && x.platforms.iter().any(|q| q.eq_ignore_ascii_case(p)))
            .flat_map(|x| x.extensions.iter().map(|e| e.trim_start_matches('.').to_lowercase()))
            .collect();
        if exts.is_empty() {
            exts = presets::extensions_for(p).into_iter().map(String::from).collect();
        }
        exts.sort();
        exts.dedup();
        out.insert(p.to_lowercase(), exts);
    }
    out
}

/// As plataformas de cada pasta: a fixa, ou o nome de cada subpasta.
pub fn platforms_of(f: &RomFolder) -> Vec<(PathBuf, String)> {
    match f.platform.as_deref().filter(|p| !p.trim().is_empty()) {
        Some(p) => vec![(PathBuf::from(&f.path), alias(p))],
        None => std::fs::read_dir(&f.path)
            .into_iter()
            .flatten()
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.is_dir())
            .filter_map(|p| {
                let name = p.file_name()?.to_string_lossy().into_owned();
                Some((p, alias(&name)))
            })
            .collect(),
    }
}

/// "Chrono Trigger (USA) [!]" → "Chrono Trigger".
pub fn clean_name(stem: &str) -> String {
    let mut s = stem.trim().to_string();
    loop {
        let t = s.trim_end();
        let cut = match t.chars().last() {
            Some(')') => t.rfind('('),
            Some(']') => t.rfind('['),
            _ => None,
        };
        match cut {
            Some(i) if i > 0 => s = t[..i].to_string(),
            _ => return t.to_string(),
        }
    }
}

fn ext(p: &Path) -> String {
    p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default()
}

fn lower(p: &Path) -> String {
    p.to_string_lossy().to_lowercase()
}

/// Chave para comparar caminhos: minúsculas e `/` virando `\` (`Disc 1/disc.cue` no `.m3u`).
fn key(p: &Path) -> String {
    lower(p).replace('/', "\\")
}

/// Junta em `out` os arquivos citados por `.cue` (FILE "x.bin") e `.m3u` (um disco por linha) da pasta.
fn referenced(dir: &Path, files: &[PathBuf], out: &mut HashSet<String>) {
    for f in files {
        let e = ext(f);
        if e != "cue" && e != "m3u" {
            continue;
        }
        let Ok(text) = std::fs::read_to_string(f) else { continue };
        for line in text.lines().map(str::trim) {
            let name = if e == "cue" {
                let Some(rest) = line.strip_prefix("FILE ").or_else(|| line.strip_prefix("file ")) else {
                    continue;
                };
                match rest.trim().strip_prefix('"') {
                    Some(q) => q.split('"').next().unwrap_or(""),
                    None => rest.split_whitespace().next().unwrap_or(""),
                }
            } else if line.starts_with('#') {
                continue;
            } else {
                line
            };
            if !name.is_empty() {
                out.insert(key(&dir.join(name)));
            }
        }
    }
}

fn walk(dir: &Path, exts: &[String], out: &mut Vec<PathBuf>) {
    walk_once(dir, exts, out, &mut HashSet::new(), &mut HashSet::new());
}

/// `seen`: as pastas já visitadas (caminho real), para um atalho de pasta que volta para trás não virar laço.
/// `skip`: os citados por `.cue`/`.m3u` até aqui, que valem também para as subpastas.
fn walk_once(dir: &Path, exts: &[String], out: &mut Vec<PathBuf>, seen: &mut HashSet<PathBuf>, skip: &mut HashSet<String>) {
    if !seen.insert(std::fs::canonicalize(dir).unwrap_or_else(|_| dir.to_path_buf())) {
        return;
    }
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    let (mut files, mut dirs) = (Vec::new(), Vec::new());
    for p in rd.flatten().map(|e| e.path()) {
        if p.is_dir() {
            dirs.push(p);
        } else {
            files.push(p);
        }
    }
    referenced(dir, &files, skip);
    files.sort();
    out.extend(files.into_iter().filter(|f| exts.contains(&ext(f)) && !skip.contains(&key(f))));
    dirs.sort();
    for d in dirs {
        walk_once(&d, exts, out, seen, skip);
    }
}

/// O número do disco em "Disc 1", "Disk 2", "CD 3", "Disco 1", "Disc 1 of 2" (sem os parênteses).
fn disc_number(tag: &str) -> Option<u32> {
    let t = tag.trim().to_ascii_lowercase();
    let rest = ["disco", "disc", "disk", "cd"].iter().find_map(|p| t.strip_prefix(p))?;
    let rest = rest.trim_start_matches([' ', '_', '-']);
    let digits = rest.len() - rest.trim_start_matches(|c: char| c.is_ascii_digit()).len();
    let (n, after) = rest.split_at(digits);
    let after = after.trim();
    let of = after.strip_prefix("of").map(str::trim);
    (digits <= 2 && (after.is_empty() || of.is_some_and(|m| !m.is_empty() && m.bytes().all(|b| b.is_ascii_digit()))))
        .then(|| n.parse().ok())
        .flatten()
        .filter(|&n| n > 0)
}

/// Tira o marcador de disco do nome do arquivo: "FF7 (USA) (Disc 2)" → ("FF7 (USA)", 2). Vale o marcador
/// entre `()`/`[]` em qualquer lugar do nome, ou solto no fim ("Jogo - Disc 2", "Jogo Disc 2 of 3").
pub fn disc_of(stem: &str) -> Option<(String, u32)> {
    let tidy = |s: &str| {
        let s = s.split_whitespace().collect::<Vec<_>>().join(" ");
        s.trim_end_matches(['-', ' ']).to_string()
    };
    let mut from = 0;
    while let Some(i) = stem[from..].find(['(', '[']).map(|i| i + from) {
        let close = if stem[i..].starts_with('(') { ')' } else { ']' };
        let Some(len) = stem[i..].find(close) else { break };
        if let Some(n) = disc_number(&stem[i + 1..i + len]) {
            return Some((tidy(&format!("{}{}", &stem[..i], &stem[i + len + 1..])), n));
        }
        from = i + 1;
    }
    let low = stem.to_ascii_lowercase();
    let at = ["disco", "disc", "disk", "cd"].iter().filter_map(|w| low.rfind(&format!(" {w}"))).max()?;
    let n = disc_number(&stem[at + 1..])?;
    Some((tidy(&stem[..at]), n))
}

/// O `source_id` de uma ROM: o hash do caminho (o de um jogo de vários discos é o do disco 1).
pub fn rom_id(rom: &Path) -> String {
    blake3::hash(lower(rom).as_bytes()).to_hex().chars().take(16).collect()
}

/// Os jogos de uma pasta de ROMs. Os discos de um mesmo jogo (mesma pasta, mesmo nome fora o marcador de
/// disco, números diferentes) viram um jogo só, aberto pelo disco 1. Um `.m3u` já esconde os discos que lista.
pub fn scan(f: &RomFolder, accepted: &HashMap<String, Vec<String>>) -> Vec<ImportedGame> {
    let mut out = Vec::new();
    for (dir, platform) in platforms_of(f) {
        let Some(exts) = accepted.get(&platform.to_lowercase()).filter(|e| !e.is_empty()) else { continue };
        let mut roms = Vec::new();
        walk(&dir, exts, &mut roms);
        // chave (pasta + nome sem o disco) → posição em `games`; `discs` guarda (número, arquivo).
        let mut sets: HashMap<String, usize> = HashMap::new();
        let mut games: Vec<(String, Vec<(u32, PathBuf)>)> = Vec::new();
        for rom in roms {
            let stem = rom.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
            let Some((base, n)) = disc_of(&stem) else {
                games.push((clean_name(&stem), vec![(0, rom)]));
                continue;
            };
            let key = format!("{}|{}", rom.parent().map(lower).unwrap_or_default(), base.to_lowercase());
            match sets.get(&key) {
                Some(&i) if games[i].1.iter().all(|d| d.0 != n) => games[i].1.push((n, rom)),
                // Dois "Disc 1" do mesmo nome (revisões) não são um jogo de dois discos.
                Some(_) => games.push((clean_name(&base), vec![(n, rom)])),
                None => {
                    sets.insert(key, games.len());
                    games.push((clean_name(&base), vec![(n, rom)]));
                }
            }
        }
        for (name, mut discs) in games {
            discs.sort_by_key(|d| d.0);
            let rom = discs[0].1.clone();
            let discs = if discs.len() > 1 { discs.into_iter().map(|d| d.1).collect() } else { vec![] };
            out.push(ImportedGame {
                source: SourceId::Emulator,
                source_id: rom_id(&rom),
                name,
                install_dir: rom.parent().map(Path::to_path_buf).unwrap_or_default(),
                launch: LaunchSpec::Emulator { rom, profile: f.profile_id, platform: platform.clone(), discs },
            });
        }
    }
    out
}

/// Uma ROM achada pela prévia da pasta (antes de cadastrar).
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RomPreview {
    pub file: String,
    pub name: String,
    pub platform: String,
}

pub fn preview(f: &RomFolder, accepted: &HashMap<String, Vec<String>>) -> Vec<RomPreview> {
    scan(f, accepted)
        .into_iter()
        .filter_map(|g| match g.launch {
            LaunchSpec::Emulator { rom, platform, .. } => Some(RomPreview {
                file: rom.file_name()?.to_string_lossy().into_owned(),
                name: g.name,
                platform,
            }),
            _ => None,
        })
        .collect()
}

/// A fonte "Emuladores": varre as pastas pedidas e repete os jogos já conhecidos das outras, para a
/// conciliação não dar como removidos os jogos de uma pasta que não foi varrida agora.
pub struct EmulatorSource {
    pub scan: Vec<RomFolder>,
    pub accepted: HashMap<String, Vec<String>>,
    pub kept: Vec<ImportedGame>,
}

impl Source for EmulatorSource {
    fn id(&self) -> SourceId {
        SourceId::Emulator
    }

    fn scan(&self) -> Result<Vec<ImportedGame>, SourceError> {
        let mut out = self.kept.clone();
        for f in &self.scan {
            out.extend(scan(f, &self.accepted));
        }
        let mut seen = HashSet::new();
        out.retain(|g| seen.insert(g.source_id.clone()));
        Ok(out)
    }
}

/// A ROM está dentro de `folder`.
pub fn in_folder(rom: &Path, folder: &str) -> bool {
    let r = lower(rom).replace('/', "\\");
    let f = folder.to_lowercase().replace('/', "\\");
    let f = f.trim_end_matches('\\');
    r.strip_prefix(f).is_some_and(|rest| rest.starts_with('\\'))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::emulators::ScanMode;

    fn folder(path: &Path, platform: Option<&str>) -> RomFolder {
        RomFolder {
            id: Some(1),
            path: path.to_string_lossy().into_owned(),
            platform: platform.map(String::from),
            profile_id: Some(7),
            scan: ScanMode::Startup,
            last_scan: None,
        }
    }

    /// Um atalho de pasta (junction) que volta para a pasta de cima não vira laço.
    #[cfg(windows)]
    #[test]
    fn junction_back_to_parent_is_walked_once() {
        let tmp = tempfile::tempdir().unwrap();
        let sub = tmp.path().join("snes");
        std::fs::create_dir_all(&sub).unwrap();
        std::fs::write(sub.join("Mario.sfc"), b"").unwrap();
        let link = sub.join("volta");
        let made = std::process::Command::new("cmd")
            .args(["/C", "mklink", "/J"])
            .arg(&link)
            .arg(tmp.path())
            .output()
            .unwrap();
        assert!(made.status.success());
        let mut out = vec![];
        walk(tmp.path(), &["sfc".to_string()], &mut out);
        assert_eq!(out, vec![sub.join("Mario.sfc")]);
    }

    #[test]
    fn names_lose_region_tags() {
        assert_eq!(clean_name("Chrono Trigger (USA) [!]"), "Chrono Trigger");
        assert_eq!(clean_name("(Hack) Mario"), "(Hack) Mario");
        assert_eq!(clean_name("Final Fantasy VII (Disc 1)"), "Final Fantasy VII");
    }

    #[test]
    fn cue_and_m3u_hide_their_files_and_saves_are_skipped() {
        let tmp = tempfile::tempdir().unwrap();
        let ps1 = tmp.path().join("psx");
        let snes = tmp.path().join("snes").join("rpg");
        std::fs::create_dir_all(&ps1).unwrap();
        std::fs::create_dir_all(&snes).unwrap();
        for d in ["1", "2"] {
            std::fs::write(ps1.join(format!("FF7 (Disc {d}).cue")), format!("FILE \"FF7 (Disc {d}).bin\" BINARY\n")).unwrap();
            std::fs::write(ps1.join(format!("FF7 (Disc {d}).bin")), b"").unwrap();
        }
        std::fs::write(ps1.join("FF7.m3u"), "FF7 (Disc 1).cue\r\nFF7 (Disc 2).cue\r\n").unwrap();
        std::fs::write(ps1.join("Crash.chd"), b"").unwrap();
        // `.m3u` que aponta para discos em subpastas, com `/`.
        let disc = ps1.join("MGS").join("Disc 1");
        std::fs::create_dir_all(&disc).unwrap();
        std::fs::write(disc.join("MGS1.cue"), "FILE \"MGS1.bin\" BINARY\n").unwrap();
        std::fs::write(disc.join("MGS1.bin"), b"").unwrap();
        std::fs::write(ps1.join("MGS").join("MGS.m3u"), "Disc 1/MGS1.cue\n").unwrap();
        std::fs::write(snes.join("Chrono Trigger (USA).sfc"), b"").unwrap();
        std::fs::write(snes.join("Chrono Trigger (USA).srm"), b"").unwrap();
        std::fs::write(tmp.path().join("readme.txt"), b"").unwrap();

        let acc = accepted(&[], &["PS1".to_string(), "SNES".to_string()]);
        let f = folder(tmp.path(), None);
        let games = scan(&f, &acc);
        let mut names: Vec<_> = games.iter().map(|g| g.name.as_str()).collect();
        names.sort();
        assert_eq!(names, ["Chrono Trigger", "Crash", "FF7", "MGS"]);
        let ct = games.iter().find(|g| g.name == "Chrono Trigger").unwrap();
        match &ct.launch {
            LaunchSpec::Emulator { platform, profile, rom, .. } => {
                assert_eq!(platform, "SNES");
                assert_eq!(*profile, Some(7));
                assert!(in_folder(rom, &f.path));
            }
            other => panic!("{other:?}"),
        }
        assert_eq!(ct.source_id.len(), 16);

        // Pasta com plataforma fixa: as subpastas não mudam a plataforma.
        let fixed = scan(&folder(&tmp.path().join("snes"), Some("Super Nintendo")), &acc);
        assert_eq!(fixed.len(), 1);
    }

    #[test]
    fn disc_markers_in_the_usual_spellings() {
        let d = disc_of;
        assert_eq!(d("FF7 (USA) (Disc 2)"), Some(("FF7 (USA)".into(), 2)));
        assert_eq!(d("FF7 (Disc 1) (USA) (Rev 1)"), Some(("FF7 (USA) (Rev 1)".into(), 1)));
        assert_eq!(d("Jogo (Disk 3)"), Some(("Jogo".into(), 3)));
        assert_eq!(d("Jogo (CD 2)"), Some(("Jogo".into(), 2)));
        assert_eq!(d("Jogo (CD2)"), Some(("Jogo".into(), 2)));
        assert_eq!(d("Jogo (Disco 2)"), Some(("Jogo".into(), 2)));
        assert_eq!(d("Jogo (Disc 1 of 2)"), Some(("Jogo".into(), 1)));
        assert_eq!(d("Jogo [Disc 2]"), Some(("Jogo".into(), 2)));
        assert_eq!(d("Jogo - Disc 2"), Some(("Jogo".into(), 2)));
        assert_eq!(d("Jogo Disc 1 of 3"), Some(("Jogo".into(), 1)));
        assert_eq!(d("Jogo (DISC 2)"), Some(("Jogo".into(), 2)));
        for no in ["Jogo", "Jogo (USA)", "Disc World", "Jogo (Disc)", "Jogo (Disc 0)", "Jogo (Disc 123)", "Jogo (Disc 1 of )", "Discord Quest", "Jogo (Discovery)"] {
            assert_eq!(d(no), None, "{no}");
        }
    }

    fn touch(dir: &Path, names: &[&str]) {
        std::fs::create_dir_all(dir).unwrap();
        for n in names {
            std::fs::write(dir.join(n), b"").unwrap();
        }
    }

    fn file_of(g: &ImportedGame) -> (String, usize) {
        match &g.launch {
            LaunchSpec::Emulator { rom, discs, .. } => (rom.file_name().unwrap().to_string_lossy().into_owned(), discs.len()),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn discs_of_one_game_become_one_entry_opened_by_disc_one() {
        let tmp = tempfile::tempdir().unwrap();
        let ps1 = tmp.path().join("psx");
        touch(&ps1, &[
            "FF7 (USA) (Disc 3).chd", "FF7 (USA) (Disc 1).chd", "FF7 (USA) (Disc 2).chd",
            // Outra região do mesmo jogo, em .cue/.bin e sem .m3u.
            "FF7 (Europe) (Disc 1).bin", "FF7 (Europe) (Disc 2).bin",
            // Disco avulso, sem os outros: um jogo só, sem lista de discos.
            "Crash (Disc 2).chd",
            // Duas revisões do disco 1 não formam um jogo de dois discos.
            "Tekken (Disc 1) (Rev A).chd", "Tekken (Disc 1) (Rev B).chd",
        ]);
        // O mesmo nome em outra pasta é outro jogo.
        touch(&ps1.join("sub"), &["FF7 (USA) (Disc 2).chd"]);

        let games = scan(&folder(&ps1, Some("PS1")), &accepted(&[], &["PS1".to_string()]));
        let found: Vec<_> = games.iter().map(|g| (g.name.as_str(), file_of(g))).collect();
        assert_eq!(found.len(), 6, "{found:?}");
        assert!(found.contains(&("FF7", ("FF7 (USA) (Disc 1).chd".into(), 3))));
        assert!(found.contains(&("FF7", ("FF7 (Europe) (Disc 1).bin".into(), 2))));
        assert!(found.contains(&("FF7", ("FF7 (USA) (Disc 2).chd".into(), 0))));
        assert!(found.contains(&("Crash", ("Crash (Disc 2).chd".into(), 0))));
        assert_eq!(found.iter().filter(|g| g.0 == "Tekken").count(), 2);

        // O id é o do disco 1: é o que uma biblioteca de uma entrada por disco já tinha.
        let usa = games.iter().find(|g| file_of(g).1 == 3).unwrap();
        assert_eq!(usa.source_id, rom_id(&ps1.join("FF7 (USA) (Disc 1).chd")));
        let LaunchSpec::Emulator { discs, .. } = &usa.launch else { panic!() };
        let names: Vec<_> = discs.iter().map(|d| d.file_name().unwrap().to_string_lossy().into_owned()).collect();
        assert_eq!(names, ["FF7 (USA) (Disc 1).chd", "FF7 (USA) (Disc 2).chd", "FF7 (USA) (Disc 3).chd"]);
    }

    #[test]
    fn an_m3u_wins_and_its_discs_get_no_entry() {
        let tmp = tempfile::tempdir().unwrap();
        let ps1 = tmp.path().join("psx");
        touch(&ps1, &["FF7 (Disc 1).chd", "FF7 (Disc 2).chd"]);
        std::fs::write(ps1.join("FF7.m3u"), "FF7 (Disc 1).chd\nFF7 (Disc 2).chd\n").unwrap();
        let games = scan(&folder(&ps1, Some("PS1")), &accepted(&[], &["PS1".to_string()]));
        assert_eq!(games.len(), 1);
        assert_eq!(file_of(&games[0]), ("FF7.m3u".to_string(), 0));
    }

    #[test]
    fn profile_extensions_win_over_presets() {
        let mut e = presets::build("bsnes", Path::new("C:/b/bsnes.exe")).unwrap();
        e.profiles[0].extensions = vec![".SFC".into()];
        let acc = accepted(&[e], &["SNES".into(), "NES".into()]);
        assert_eq!(acc["snes"], ["sfc"]);
        assert!(acc["nes"].contains(&"nes".to_string()));
        assert!(!in_folder(Path::new(r"D:\ROMs2\a.sfc"), r"D:\ROMs"));
        assert!(in_folder(Path::new("D:/ROMs/snes/a.sfc"), r"D:\ROMs\"));
    }
}
