//! Emuladores prontos: exe, argumentos e extensões (perfis do Playnite e `.info` do libretro).
//! Plataformas usam os nomes curtos de `platform::alias`.

use std::path::Path;

use super::{Emulator, Profile};

pub struct Standalone {
    pub key: &'static str,
    pub name: &'static str,
    /// Nomes do exe; `*` vale qualquer trecho.
    pub exes: &'static [&'static str],
    pub platforms: &'static [&'static str],
    pub args: &'static str,
    pub extensions: &'static [&'static str],
}

pub struct Core {
    /// Nome da dll sem `_libretro.dll`.
    pub dll: &'static str,
    pub name: &'static str,
    pub platforms: &'static [&'static str],
    pub extensions: &'static [&'static str],
}

pub const RETROARCH: &str = "retroarch";
pub const RETROARCH_EXES: &[&str] = &["retroarch.exe"];

macro_rules! s {
    ($key:expr, $name:expr, [$($exe:expr),*], [$($p:expr),*], $args:expr, [$($e:expr),*]) => {
        Standalone { key: $key, name: $name, exes: &[$($exe),*], platforms: &[$($p),*], args: $args, extensions: &[$($e),*] }
    };
}

pub const STANDALONES: &[Standalone] = &[
    s!("duckstation", "DuckStation", ["duckstation-qt*.exe"], ["PS1"], r#"-batch -fullscreen "{rom}""#,
        ["bin", "img", "exe", "chd", "psexe", "m3u", "cue", "pbp", "iso"]),
    s!("pcsx2", "PCSX2", ["pcsx2-qt*.exe"], ["PS2"], r#"-fullscreen -slowboot -- "{rom}""#,
        ["iso", "bin", "mdf", "nrg", "img", "gz", "cso", "chd", "m3u"]),
    s!("ppsspp", "PPSSPP", ["PPSSPPWindows64.exe", "PPSSPPWindows.exe"], ["PSP"],
        r#""{rom}" --pause-menu-exit --fullscreen"#, ["iso", "cso", "pbp", "chd"]),
    s!("dolphin", "Dolphin", ["Dolphin.exe"], ["GameCube", "Wii"], r#"--exec="{rom}" --batch"#,
        ["elf", "dol", "gcm", "tgc", "ciso", "gcz", "iso", "wad", "dff", "rvz", "wbfs", "wia"]),
    s!("cemu", "Cemu", ["cemu*.exe"], ["Wii U"], r#"-g "{rom}" -f"#, ["wud", "wux", "rpx", "wua"]),
    s!("ryujinx", "Ryujinx", ["Ryujinx*.exe"], ["Switch"], r#"--fullscreen "{rom}""#, ["xci", "nsp"]),
    s!("eden", "Eden", ["eden.exe"], ["Switch"], r#"-f -g "{rom}""#, ["nso", "nro", "nca", "xci", "nsp"]),
    s!("azahar", "Azahar", ["azahar.exe"], ["3DS"], r#""{rom}""#, ["3ds", "3dsx", "cci", "zcci", "cxi", "elf", "cia"]),
    s!("melonds", "melonDS", ["melonDS.exe"], ["DS"], r#""{rom}" -f"#, ["nds", "zip"]),
    s!("mgba", "mGBA", ["mGBA.exe"], ["Game Boy", "GBC", "GBA"], r#"-f "{rom}""#,
        ["gb", "gbc", "cgb", "sgb", "gba", "agb", "zip", "7z"]),
    s!("simple64", "simple64", ["simple64-gui.exe"], ["N64"], r#"--nogui "{rom}""#, ["n64", "v64", "z64", "zip", "7z"]),
    s!("snes9x", "Snes9x", ["snes9x*.exe"], ["SNES"], r#""{rom}" -fullscreen"#, ["sfc", "smc", "zip", "gz", "jma"]),
    s!("bsnes", "bsnes", ["bsnes.exe"], ["SNES"], r#"--fullscreen "{rom}""#, ["sfc", "smc", "zip", "7z"]),
    s!("mesen", "Mesen", ["Mesen.exe"], ["NES"], r#"/fullscreen "{rom}""#, ["nes", "unf", "fds", "zip", "7z"]),
    s!("flycast", "Flycast", ["flycast.exe"], ["Dreamcast"], r#""{rom}""#, ["gdi", "cdi", "chd", "cue", "zip", "7z"]),
    s!("xemu", "xemu", ["xemu.exe"], ["Xbox"], r#"-dvd_path "{rom}" -full-screen"#, ["iso", "xiso"]),
    s!("xenia", "Xenia", ["xenia*.exe"], ["Xbox 360"], r#""{rom}""#, ["iso", "xex"]),
];

macro_rules! c {
    ($dll:expr, $name:expr, [$($p:expr),*], [$($e:expr),*]) => {
        Core { dll: $dll, name: $name, platforms: &[$($p),*], extensions: &[$($e),*] }
    };
}

/// Na ordem de preferência: o primeiro core de uma plataforma é o recomendado.
pub const CORES: &[Core] = &[
    c!("mesen", "Mesen", ["NES"], ["nes", "fds", "unf", "unif"]),
    c!("nestopia", "Nestopia", ["NES"], ["nes", "fds", "unf", "unif"]),
    c!("snes9x", "Snes9x", ["SNES"], ["smc", "sfc", "swc", "fig", "bs", "st"]),
    c!("bsnes_mercury_accuracy", "bsnes-mercury Accuracy", ["SNES"], ["sfc", "smc", "bml", "st", "bs"]),
    c!("gambatte", "Gambatte", ["Game Boy", "GBC"], ["gb", "gbc", "dmg"]),
    c!("sameboy", "SameBoy", ["Game Boy", "GBC"], ["gb", "gbc"]),
    c!("mgba", "mGBA", ["GBA"], ["gba"]),
    c!("mupen64plus_next", "Mupen64Plus-Next", ["N64"], ["n64", "v64", "z64", "ndd", "u1"]),
    c!("melonds", "melonDS", ["DS"], ["nds", "ids", "dsi"]),
    c!("desmume", "DeSmuME", ["DS"], ["nds", "ids"]),
    c!("citra", "Citra", ["3DS"], ["3ds", "3dsx", "cci", "cxi", "app"]),
    c!("dolphin", "Dolphin", ["GameCube", "Wii"], ["gcm", "iso", "wbfs", "ciso", "gcz", "dol", "rvz", "wia"]),
    c!("genesis_plus_gx", "Genesis Plus GX", ["Mega Drive", "Master System", "Game Gear", "Sega CD"],
        ["mdx", "md", "smd", "gen", "bin", "cue", "iso", "sms", "gg", "sg", "chd", "m3u"]),
    c!("picodrive", "PicoDrive", ["32X", "Mega Drive", "Sega CD"], ["32x", "bin", "gen", "smd", "md", "cue", "iso", "chd", "m3u"]),
    c!("mednafen_saturn", "Beetle Saturn", ["Saturn"], ["ccd", "chd", "cue", "toc", "m3u"]),
    c!("yabasanshiro", "YabaSanshiro", ["Saturn"], ["bin", "ccd", "chd", "cue", "iso", "mds"]),
    c!("flycast", "Flycast", ["Dreamcast"], ["chd", "cdi", "gdi", "cue", "m3u"]),
    c!("pcsx_rearmed", "PCSX ReARMed", ["PS1"], ["bin", "cue", "img", "mdf", "pbp", "toc", "m3u", "ccd", "chd", "iso"]),
    c!("mednafen_psx", "Beetle PSX", ["PS1"], ["cue", "toc", "m3u", "ccd", "pbp", "chd"]),
    c!("lrps2", "LRPS2", ["PS2"], ["iso", "ciso", "cue", "chd", "cso", "mdf", "nrg", "img", "m3u", "gz"]),
    c!("ppsspp", "PPSSPP", ["PSP"], ["iso", "cso", "pbp", "chd"]),
    c!("mednafen_pce_fast", "Beetle PCE FAST", ["PC Engine"], ["pce", "cue", "ccd", "chd", "toc", "m3u"]),
    c!("fbneo", "FinalBurn Neo", ["Arcade", "Neo Geo"], ["zip", "7z"]),
    c!("mame2003_plus", "MAME 2003-Plus", ["Arcade"], ["zip"]),
    c!("neocd", "NeoCD", ["Neo Geo CD"], ["cue", "chd"]),
    c!("mednafen_ngp", "Beetle NeoPop", ["Neo Geo Pocket"], ["ngp", "ngc", "ngpc", "npc"]),
    c!("stella", "Stella", ["Atari 2600"], ["a26", "bin"]),
    c!("prosystem", "ProSystem", ["Atari 7800"], ["a78", "bin"]),
    c!("handy", "Handy", ["Lynx"], ["lnx", "lyx", "o"]),
    c!("virtualjaguar", "Virtual Jaguar", ["Jaguar"], ["j64", "jag", "rom", "abs", "cof", "bin", "prg"]),
    c!("mednafen_wswan", "Beetle WonderSwan", ["WonderSwan"], ["ws", "wsc", "pc2"]),
    c!("mednafen_vb", "Beetle VB", ["Virtual Boy"], ["vb", "vboy", "bin"]),
    c!("bluemsx", "blueMSX", ["MSX"], ["rom", "ri", "mx1", "mx2", "dsk", "cas", "m3u"]),
    c!("gearcoleco", "Gearcoleco", ["ColecoVision"], ["col", "cv", "bin", "rom"]),
    c!("freeintv", "FreeIntv", ["Intellivision"], ["int", "bin", "rom"]),
];

/// `*` casa qualquer trecho; sem diferença de maiúsculas.
pub fn matches(pattern: &str, name: &str) -> bool {
    fn go(p: &[u8], n: &[u8]) -> bool {
        match p.split_first() {
            None => n.is_empty(),
            Some((b'*', rest)) => (0..=n.len()).any(|i| go(rest, &n[i..])),
            Some((c, rest)) => n.first().is_some_and(|x| x == c) && go(rest, &n[1..]),
        }
    }
    go(pattern.to_lowercase().as_bytes(), name.to_lowercase().as_bytes())
}

/// O preset cujo exe tem esse nome de arquivo.
pub fn by_exe(file_name: &str) -> Option<&'static str> {
    if RETROARCH_EXES.iter().any(|p| matches(p, file_name)) {
        return Some(RETROARCH);
    }
    STANDALONES.iter().find(|s| s.exes.iter().any(|p| matches(p, file_name))).map(|s| s.key)
}

fn strings(v: &[&str]) -> Vec<String> {
    v.iter().map(|s| s.to_string()).collect()
}

/// O emulador pronto para esse exe: RetroArch ganha um perfil por core, ativo se a dll estiver em `cores\`.
pub fn build(key: &str, exe: &Path) -> Option<Emulator> {
    let dir = exe.parent().unwrap_or(Path::new(""));
    let profiles = if key == RETROARCH {
        CORES
            .iter()
            .map(|c| Profile {
                id: None,
                name: format!("{} ({})", c.name, c.platforms.join(", ")),
                platforms: strings(c.platforms),
                args: format!(r#"-L "{{emuDir}}\cores\{}_libretro.dll" -f "{{rom}}""#, c.dll),
                extensions: strings(c.extensions),
                workdir: String::new(),
                enabled: dir.join("cores").join(format!("{}_libretro.dll", c.dll)).is_file(),
                preset_key: Some(c.dll.to_string()),
            })
            .collect()
    } else {
        let s = STANDALONES.iter().find(|s| s.key == key)?;
        vec![Profile {
            id: None,
            name: s.name.to_string(),
            platforms: strings(s.platforms),
            args: s.args.to_string(),
            extensions: strings(s.extensions),
            workdir: String::new(),
            enabled: true,
            preset_key: Some(s.key.to_string()),
        }]
    };
    let name = if key == RETROARCH { "RetroArch" } else { STANDALONES.iter().find(|s| s.key == key)?.name };
    Some(Emulator {
        id: None,
        name: name.to_string(),
        preset: Some(key.to_string()),
        exe: exe.to_string_lossy().into_owned(),
        profiles,
    })
}

/// Todas as plataformas que as entradas prontas conhecem, em ordem alfabética.
pub fn platforms() -> Vec<&'static str> {
    let mut out: Vec<&'static str> =
        STANDALONES.iter().flat_map(|s| s.platforms).chain(CORES.iter().flat_map(|c| c.platforms)).copied().collect();
    out.sort_unstable_by_key(|p| p.to_lowercase());
    out.dedup();
    out
}

/// As extensões que alguma entrada pronta aceita para a plataforma (pasta sem emulador cadastrado ainda).
pub fn extensions_for(platform: &str) -> Vec<&'static str> {
    let mut out: Vec<&'static str> = Vec::new();
    let all = STANDALONES
        .iter()
        .map(|s| (s.platforms, s.extensions))
        .chain(CORES.iter().map(|c| (c.platforms, c.extensions)));
    for (ps, es) in all {
        if ps.iter().any(|p| p.eq_ignore_ascii_case(platform)) {
            for e in es {
                if !out.contains(e) {
                    out.push(e);
                }
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exe_patterns() {
        assert!(matches("duckstation-qt*.exe", "DuckStation-QT-x64-ReleaseLTCG.exe"));
        assert!(!matches("cemu*.exe", "xcemu.exe"));
        assert_eq!(by_exe("RetroArch.exe"), Some(RETROARCH));
        assert_eq!(by_exe("Ryujinx.Ava.exe"), Some("ryujinx"));
        assert_eq!(by_exe("notepad.exe"), None);
    }

    #[test]
    fn retroarch_profiles_per_core_enabled_by_dll() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::create_dir(tmp.path().join("cores")).unwrap();
        std::fs::write(tmp.path().join("cores").join("snes9x_libretro.dll"), b"").unwrap();
        let emu = build(RETROARCH, &tmp.path().join("retroarch.exe")).unwrap();
        assert_eq!(emu.profiles.len(), CORES.len());
        let on: Vec<_> = emu.profiles.iter().filter(|p| p.enabled).map(|p| p.name.as_str()).collect();
        assert_eq!(on, ["Snes9x (SNES)"]);
        assert!(emu.profiles[2].args.contains(r"\cores\snes9x_libretro.dll"));
    }

    #[test]
    fn platform_names_are_canonical() {
        let all = STANDALONES.iter().flat_map(|s| s.platforms).chain(CORES.iter().flat_map(|c| c.platforms));
        for p in all {
            assert_eq!(crate::platform::alias(p), *p, "{p}");
            assert_eq!(crate::platform::alias(&p.to_lowercase()), *p, "{p} em minúsculas");
        }
        assert!(extensions_for("snes").contains(&"sfc"));
    }
}
