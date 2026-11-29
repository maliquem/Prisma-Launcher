//! Emuladores (Plano 12): cadastro com perfis, padrão por plataforma, pastas de ROMs e a troca da ROM
//! pelo exe do emulador na hora de jogar.

pub mod cheevos;
pub mod find;
pub mod presets;
pub mod roms;
pub mod saves;

use std::path::{Path, PathBuf};

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::library::{Db, DbError, Settings};
use crate::sources::LaunchSpec;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: Option<i64>,
    pub name: String,
    pub platforms: Vec<String>,
    #[serde(default)]
    pub args: String,
    pub extensions: Vec<String>,
    #[serde(default)]
    pub workdir: String,
    pub enabled: bool,
    #[serde(default)]
    pub preset_key: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Emulator {
    pub id: Option<i64>,
    pub name: String,
    #[serde(default)]
    pub preset: Option<String>,
    pub exe: String,
    pub profiles: Vec<Profile>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScanMode {
    Startup,
    Daily,
    Manual,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RomFolder {
    pub id: Option<i64>,
    pub path: String,
    /// Vazio: a plataforma vem do nome de cada subpasta.
    pub platform: Option<String>,
    /// Vazio: o padrão da plataforma.
    pub profile_id: Option<i64>,
    pub scan: ScanMode,
    #[serde(default)]
    pub last_scan: Option<i64>,
}

fn json_list(v: &[String]) -> String {
    serde_json::to_string(v).unwrap_or_else(|_| "[]".into())
}

fn parse_list(s: String) -> Vec<String> {
    serde_json::from_str(&s).unwrap_or_default()
}

fn scan_str(m: ScanMode) -> &'static str {
    match m {
        ScanMode::Startup => "startup",
        ScanMode::Daily => "daily",
        ScanMode::Manual => "manual",
    }
}

fn scan_parse(s: &str) -> ScanMode {
    match s {
        "daily" => ScanMode::Daily,
        "manual" => ScanMode::Manual,
        _ => ScanMode::Startup,
    }
}

pub struct Emulators;

impl Emulators {
    pub fn list(db: &Db) -> Result<Vec<Emulator>, DbError> {
        db.with(|c| {
            let mut emus: Vec<Emulator> = c
                .prepare("SELECT id, name, preset, exe FROM emulators ORDER BY name COLLATE NOCASE")?
                .query_map([], |r| {
                    Ok(Emulator { id: r.get(0)?, name: r.get(1)?, preset: r.get(2)?, exe: r.get(3)?, profiles: vec![] })
                })?
                .collect::<rusqlite::Result<_>>()?;
            for e in &mut emus {
                e.profiles = profiles(c, e.id.unwrap_or_default())?;
            }
            Ok(emus)
        })
    }

    /// Grava o emulador e troca a lista de perfis; perfil com `id` desse emulador mantém o id.
    pub fn save(db: &Db, e: &Emulator) -> Result<i64, DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            let id = match e.id {
                Some(id) => {
                    tx.execute(
                        "UPDATE emulators SET name = ?2, preset = ?3, exe = ?4 WHERE id = ?1",
                        params![id, e.name, e.preset, e.exe],
                    )?;
                    id
                }
                None => {
                    tx.execute(
                        "INSERT INTO emulators (name, preset, exe) VALUES (?1, ?2, ?3)",
                        params![e.name, e.preset, e.exe],
                    )?;
                    tx.last_insert_rowid()
                }
            };
            let existing: Vec<i64> = tx
                .prepare("SELECT id FROM emulator_profiles WHERE emulator_id = ?1")?
                .query_map([id], |r| r.get(0))?
                .collect::<rusqlite::Result<_>>()?;
            let keep: Vec<i64> = e.profiles.iter().filter_map(|p| p.id).collect();
            for old in existing.iter().filter(|x| !keep.contains(x)) {
                tx.execute("DELETE FROM emulator_profiles WHERE id = ?1", [old])?;
            }
            for p in &e.profiles {
                tx.execute(
                    "INSERT INTO emulator_profiles (id, emulator_id, name, platforms, args, extensions, workdir, enabled, preset_key)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
                     ON CONFLICT(id) DO UPDATE SET name = excluded.name, platforms = excluded.platforms,
                       args = excluded.args, extensions = excluded.extensions, workdir = excluded.workdir,
                       enabled = excluded.enabled, preset_key = excluded.preset_key",
                    params![
                        p.id.filter(|x| existing.contains(x)),
                        id,
                        p.name,
                        json_list(&p.platforms),
                        p.args,
                        json_list(&p.extensions),
                        p.workdir,
                        p.enabled,
                        p.preset_key
                    ],
                )?;
            }
            tx.commit()?;
            Ok(id)
        })
    }

    pub fn delete(db: &Db, id: i64) -> Result<(), DbError> {
        db.with(|c| c.execute("DELETE FROM emulators WHERE id = ?1", [id]).map(|_| ()))
    }
}

fn profiles(c: &Connection, emulator_id: i64) -> rusqlite::Result<Vec<Profile>> {
    c.prepare(
        "SELECT id, name, platforms, args, extensions, workdir, enabled, preset_key FROM emulator_profiles
         WHERE emulator_id = ?1 ORDER BY id",
    )?
    .query_map([emulator_id], |r| {
        Ok(Profile {
            id: r.get(0)?,
            name: r.get(1)?,
            platforms: parse_list(r.get(2)?),
            args: r.get(3)?,
            extensions: parse_list(r.get(4)?),
            workdir: r.get(5)?,
            enabled: r.get(6)?,
            preset_key: r.get(7)?,
        })
    })?
    .collect()
}

pub struct RomFolders;

impl RomFolders {
    pub fn list(db: &Db) -> Result<Vec<RomFolder>, DbError> {
        db.with(|c| {
            c.prepare("SELECT id, path, platform, profile_id, scan, last_scan FROM rom_folders ORDER BY id")?
                .query_map([], |r| {
                    Ok(RomFolder {
                        id: r.get(0)?,
                        path: r.get(1)?,
                        platform: r.get(2)?,
                        profile_id: r.get(3)?,
                        scan: scan_parse(&r.get::<_, String>(4)?),
                        last_scan: r.get(5)?,
                    })
                })?
                .collect()
        })
    }

    pub fn save(db: &Db, f: &RomFolder) -> Result<i64, DbError> {
        let platform = f.platform.as_deref().map(str::trim).filter(|p| !p.is_empty()).map(crate::platform::alias);
        db.with(|c| {
            c.execute(
                "INSERT INTO rom_folders (id, path, platform, profile_id, scan) VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(id) DO UPDATE SET path = excluded.path, platform = excluded.platform,
                   profile_id = excluded.profile_id, scan = excluded.scan",
                params![f.id, f.path, platform, f.profile_id, scan_str(f.scan)],
            )?;
            Ok(f.id.unwrap_or_else(|| c.last_insert_rowid()))
        })
    }

    pub fn delete(db: &Db, id: i64) -> Result<(), DbError> {
        db.with(|c| c.execute("DELETE FROM rom_folders WHERE id = ?1", [id]).map(|_| ()))
    }

    pub fn mark_scanned(db: &Db, id: i64, at: i64) -> Result<(), DbError> {
        db.with(|c| c.execute("UPDATE rom_folders SET last_scan = ?2 WHERE id = ?1", params![id, at]).map(|_| ()))
    }

    /// As pastas a varrer agora: as "ao abrir" quando `startup`, e as diárias com mais de 24 h.
    pub fn due(db: &Db, now: i64, startup: bool) -> Result<Vec<RomFolder>, DbError> {
        Ok(Self::list(db)?
            .into_iter()
            .filter(|f| match f.scan {
                ScanMode::Startup => startup,
                ScanMode::Daily => f.last_scan.is_none_or(|t| now - t >= 24 * 3600),
                ScanMode::Manual => false,
            })
            .collect())
    }
}

pub fn default_key(platform: &str) -> String {
    format!("emulator.default.{platform}")
}

/// O perfil padrão gravado para a plataforma.
pub fn default_profile(db: &Db, platform: &str) -> Result<Option<i64>, DbError> {
    Ok(Settings::get(db, &default_key(platform))?.and_then(|v| v.parse().ok()))
}

pub fn set_default_profile(db: &Db, platform: &str, profile: Option<i64>) -> Result<(), DbError> {
    let key = default_key(platform);
    match profile {
        Some(id) => Settings::set(db, &key, &id.to_string()),
        None => db.with(|c| c.execute("DELETE FROM settings WHERE key = ?1", [&key]).map(|_| ())),
    }
}

/// Os padrões gravados: plataforma → perfil.
pub fn defaults(db: &Db) -> Result<std::collections::BTreeMap<String, i64>, DbError> {
    db.with(|c| {
        let mut st = c.prepare("SELECT key, value FROM settings WHERE key LIKE 'emulator.default.%'")?;
        let rows = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        Ok(rows
            .flatten()
            .filter_map(|(k, v)| Some((k.strip_prefix("emulator.default.")?.to_string(), v.parse().ok()?)))
            .collect())
    })
}

fn serves(p: &Profile, platform: &str) -> bool {
    p.enabled && p.platforms.iter().any(|x| x.eq_ignore_ascii_case(platform))
}

/// O perfil que abre a ROM: o pedido (ação ou pasta), senão o padrão da plataforma, senão o primeiro
/// ativo que serve (standalone antes do RetroArch, que vem na ordem de preferência dos cores).
pub fn pick<'a>(
    emus: &'a [Emulator],
    wanted: Option<i64>,
    default: Option<i64>,
    platform: &str,
) -> Option<(&'a Emulator, &'a Profile)> {
    let all = || emus.iter().flat_map(|e| e.profiles.iter().map(move |p| (e, p)));
    let by_id = |id: i64| all().find(|(_, p)| p.id == Some(id) && p.enabled);
    wanted
        .and_then(by_id)
        .or_else(|| default.and_then(by_id))
        .or_else(|| {
            all()
                .filter(|(e, p)| e.preset.as_deref() != Some(presets::RETROARCH) && serves(p, platform))
                .chain(all().filter(|(e, p)| e.preset.as_deref() == Some(presets::RETROARCH) && serves(p, platform)))
                .next()
        })
}

/// Troca as variáveis do perfil (as nossas e as do Playnite).
pub fn expand(text: &str, rom: &Path, emu_dir: &Path) -> String {
    let s = |p: Option<&std::ffi::OsStr>| p.map(|x| x.to_string_lossy().into_owned()).unwrap_or_default();
    let rom_dir = rom.parent().map(|p| p.to_string_lossy().into_owned()).unwrap_or_default();
    let pairs = [
        ("{rom}", rom.to_string_lossy().into_owned()),
        ("{ImagePath}", rom.to_string_lossy().into_owned()),
        ("{romDir}", rom_dir.clone()),
        ("{ImageDir}", rom_dir),
        ("{romName}", s(rom.file_name())),
        ("{ImageName}", s(rom.file_name())),
        ("{romNameNoExt}", s(rom.file_stem())),
        ("{ImageNameNoExt}", s(rom.file_stem())),
        ("{emuDir}", emu_dir.to_string_lossy().into_owned()),
        ("{EmulatorDir}", emu_dir.to_string_lossy().into_owned()),
    ];
    pairs.iter().fold(text.to_string(), |acc, (k, v)| acc.replace(k, v))
}

/// O arquivo que o emulador recebe: num jogo de vários discos, um `.m3u` com todos (gravado em `dir`, a pasta
/// de dados do launcher, nunca na das ROMs) se o perfil abre `.m3u`; senão, ou se não der para gravar, o disco
/// escolhido. `start` é o índice do disco escolhido: o `.m3u` começa nele e segue girado (N, N+1… 1… N-1), para
/// o emulador abrir esse disco sem perder a troca para os outros. Fora da lista, vale o disco 1.
pub fn playlist(p: &Profile, rom: &Path, discs: &[PathBuf], dir: &Path, start: usize) -> PathBuf {
    if discs.len() < 2 {
        return rom.to_path_buf();
    }
    let start = if start < discs.len() { start } else { 0 };
    let order: Vec<&PathBuf> = discs[start..].iter().chain(&discs[..start]).collect();
    if !p.extensions.iter().any(|e| e.trim_start_matches('.').eq_ignore_ascii_case("m3u")) {
        return order[0].clone();
    }
    let stem = rom.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let name = roms::disc_of(&stem).map_or(stem, |d| d.0);
    let file = dir.join(roms::rom_id(rom)).join(format!("{name}.m3u"));
    let text: String = order.iter().map(|d| format!("{}\n", d.display())).collect();
    let written = file.parent().map_or(Ok(()), std::fs::create_dir_all).and_then(|()| std::fs::write(&file, text));
    match written {
        Ok(()) => file,
        Err(e) => {
            tracing::warn!(error = %e, "não gravou o .m3u; abrindo o disco escolhido");
            order[0].clone()
        }
    }
}

/// O comando do emulador para a ROM; `extra` vai depois dos argumentos do perfil.
pub fn command(emu: &Emulator, p: &Profile, rom: &Path, extra: &str) -> LaunchSpec {
    let exe = PathBuf::from(emu.exe.trim());
    let dir = exe.parent().map(Path::to_path_buf).unwrap_or_default();
    let mut args = crate::sources::gog::split_args(&expand(&p.args, rom, &dir));
    args.extend(crate::sources::gog::split_args(&expand(extra, rom, &dir)));
    let workdir = Some(p.workdir.trim()).filter(|w| !w.is_empty()).map(|w| PathBuf::from(expand(w, rom, &dir)));
    LaunchSpec::Exe { path: exe, args, workdir: workdir.or(Some(dir)) }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn emu(db: &Db, preset: &str, exe: &str) -> Emulator {
        let mut e = presets::build(preset, Path::new(exe)).unwrap();
        e.id = Some(Emulators::save(db, &e).unwrap());
        Emulators::list(db).unwrap().into_iter().find(|x| x.id == e.id).unwrap()
    }

    #[test]
    fn save_keeps_profile_ids_and_deletes_dropped() {
        let db = Db::open_in_memory().unwrap();
        let mut e = emu(&db, "dolphin", "C:/Dolphin/Dolphin.exe");
        let pid = e.profiles[0].id.unwrap();
        e.profiles[0].args = "--batch \"{rom}\"".into();
        Emulators::save(&db, &e).unwrap();
        let back = &Emulators::list(&db).unwrap()[0];
        assert_eq!(back.profiles[0].id, Some(pid));
        assert_eq!(back.profiles[0].platforms, ["GameCube", "Wii"]);
        e.profiles.clear();
        Emulators::save(&db, &e).unwrap();
        assert!(Emulators::list(&db).unwrap()[0].profiles.is_empty());
        Emulators::delete(&db, e.id.unwrap()).unwrap();
        assert!(Emulators::list(&db).unwrap().is_empty());
    }

    #[test]
    fn pick_wanted_then_default_then_standalone_then_core() {
        let db = Db::open_in_memory().unwrap();
        let tmp = tempfile::tempdir().unwrap();
        std::fs::create_dir(tmp.path().join("cores")).unwrap();
        std::fs::write(tmp.path().join("cores/snes9x_libretro.dll"), b"").unwrap();
        let ra = emu(&db, presets::RETROARCH, &tmp.path().join("retroarch.exe").to_string_lossy());
        let ra_snes = ra.profiles.iter().find(|p| p.enabled).unwrap().id;
        let all = Emulators::list(&db).unwrap();
        assert_eq!(pick(&all, None, None, "SNES").unwrap().1.id, ra_snes);
        assert!(pick(&all, None, None, "NES").is_none(), "core sem dll fica desligado");

        let bsnes = emu(&db, "bsnes", "C:/bsnes/bsnes.exe").profiles[0].id;
        let all = Emulators::list(&db).unwrap();
        assert_eq!(pick(&all, None, None, "snes").unwrap().1.id, bsnes);
        set_default_profile(&db, "SNES", ra_snes).unwrap();
        let d = default_profile(&db, "SNES").unwrap();
        assert_eq!(pick(&all, None, d, "SNES").unwrap().1.id, ra_snes);
        assert_eq!(pick(&all, bsnes, d, "SNES").unwrap().1.id, bsnes);
        set_default_profile(&db, "SNES", None).unwrap();
        assert_eq!(default_profile(&db, "SNES").unwrap(), None);
    }

    #[test]
    fn command_expands_variables_and_splits_args() {
        let e = presets::build(presets::RETROARCH, Path::new(r"C:\RA\retroarch.exe")).unwrap();
        let p = e.profiles.iter().find(|p| p.preset_key.as_deref() == Some("snes9x")).unwrap();
        let rom = Path::new(r"D:\ROMs\SNES\Chrono Trigger (USA).sfc");
        match command(&e, p, rom, "--verbose") {
            LaunchSpec::Exe { path, args, workdir } => {
                assert_eq!(path, PathBuf::from(r"C:\RA\retroarch.exe"));
                assert_eq!(
                    args,
                    ["-L", r"C:\RA\cores\snes9x_libretro.dll", "-f", r"D:\ROMs\SNES\Chrono Trigger (USA).sfc", "--verbose"]
                );
                assert_eq!(workdir, Some(PathBuf::from(r"C:\RA")));
            }
            other => panic!("{other:?}"),
        }
        assert_eq!(expand("{romNameNoExt}|{ImageDir}", rom, Path::new("x")), r"Chrono Trigger (USA)|D:\ROMs\SNES");
    }

    #[test]
    fn playlist_goes_to_the_data_dir_only_for_profiles_that_open_m3u() {
        let tmp = tempfile::tempdir().unwrap();
        let (roms, data) = (tmp.path().join("roms"), tmp.path().join("data"));
        std::fs::create_dir_all(&roms).unwrap();
        let discs: Vec<PathBuf> = (1..=2).map(|n| roms.join(format!("FF7 (Disc {n}).chd"))).collect();
        let duck = presets::build("duckstation", Path::new("C:/d/duckstation-qt-x64.exe")).unwrap();
        let ppsspp = presets::build("ppsspp", Path::new("C:/p/PPSSPPWindows64.exe")).unwrap();

        let m3u = playlist(&duck.profiles[0], &discs[0], &discs, &data, 0);
        assert!(m3u.starts_with(&data) && m3u.file_name().unwrap() == "FF7.m3u", "{m3u:?}");
        let text = std::fs::read_to_string(&m3u).unwrap();
        assert_eq!(text.lines().collect::<Vec<_>>(), discs.iter().map(|d| d.display().to_string()).collect::<Vec<_>>());
        assert_eq!(std::fs::read_dir(&roms).unwrap().count(), 0, "nada na pasta das ROMs");
        assert_eq!(playlist(&duck.profiles[0], &discs[0], &discs, &data, 0), m3u, "o mesmo jogo, o mesmo arquivo");

        // Sem suporte a .m3u, ou um disco só: abre o disco 1.
        assert_eq!(playlist(&ppsspp.profiles[0], &discs[0], &discs, &data, 0), discs[0]);
        assert_eq!(playlist(&duck.profiles[0], &discs[0], &[], &data, 0), discs[0]);
        // Não deu para gravar (a "pasta" é um arquivo): disco 1.
        let blocked = tmp.path().join("arquivo");
        std::fs::write(&blocked, b"").unwrap();
        assert_eq!(playlist(&duck.profiles[0], &discs[0], &discs, &blocked, 0), discs[0]);

        // Começar no disco 3: o .m3u gira (3, 1, 2) no mesmo arquivo; sem .m3u, abre o disco 3.
        let three: Vec<PathBuf> = (1..=3).map(|n| roms.join(format!("FF7 (Disc {n}).chd"))).collect();
        let m3u = playlist(&duck.profiles[0], &three[0], &three, &data, 2);
        let text = std::fs::read_to_string(&m3u).unwrap();
        assert_eq!(text.lines().collect::<Vec<_>>(), [2, 0, 1].map(|i| three[i].display().to_string()));
        assert_eq!(m3u, playlist(&duck.profiles[0], &three[0], &three, &data, 0), "o mesmo arquivo para qualquer disco");
        assert_eq!(playlist(&ppsspp.profiles[0], &three[0], &three, &data, 2), three[2]);
        assert_eq!(playlist(&duck.profiles[0], &three[0], &three, &blocked, 1), three[1], "não gravou: o disco escolhido");
        assert_eq!(playlist(&ppsspp.profiles[0], &three[0], &three, &data, 9), three[0], "fora da lista: disco 1");
    }

    #[test]
    fn folders_due_by_mode() {
        let db = Db::open_in_memory().unwrap();
        let mk = |path: &str, scan| RomFolder { id: None, path: path.into(), platform: Some("snes".into()), profile_id: None, scan, last_scan: None };
        let a = RomFolders::save(&db, &mk("A", ScanMode::Startup)).unwrap();
        let b = RomFolders::save(&db, &mk("B", ScanMode::Daily)).unwrap();
        RomFolders::save(&db, &mk("C", ScanMode::Manual)).unwrap();
        assert_eq!(RomFolders::list(&db).unwrap()[0].platform.as_deref(), Some("SNES"));
        let ids = |v: Vec<RomFolder>| v.into_iter().filter_map(|f| f.id).collect::<Vec<_>>();
        assert_eq!(ids(RomFolders::due(&db, 100_000, true).unwrap()), [a, b]);
        RomFolders::mark_scanned(&db, b, 100_000).unwrap();
        assert_eq!(ids(RomFolders::due(&db, 100_000 + 3600, false).unwrap()), Vec::<i64>::new());
        assert_eq!(ids(RomFolders::due(&db, 100_000 + 24 * 3600, false).unwrap()), [b]);
    }
}
