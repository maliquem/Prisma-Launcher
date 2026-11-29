//! Se as conquistas do RetroAchievements do emulador contam como hardcore, lido da config dele (Plano 19).
//! Só lê; nunca grava. Emulador sem leitor, ou config não achada: `None` ("não sei").

use std::path::{Path, PathBuf};

use serde::Serialize;

use super::{presets, Emulator};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum RaMode {
    Hardcore,
    Softcore,
    /// Conquistas desligadas no emulador.
    Off,
}

/// Pastas do usuário onde os emuladores guardam a config quando não são portáteis.
#[derive(Clone, Debug, Default)]
pub struct Dirs {
    pub documents: Option<PathBuf>,
    pub app_data: Option<PathBuf>,
    /// `%LOCALAPPDATA%` (o bsnes guarda a config ali).
    pub local_app_data: Option<PathBuf>,
}

impl Dirs {
    /// As pastas do usuário atual (Documentos pelo Windows, as outras pelo ambiente).
    pub fn from_env() -> Self {
        #[cfg(windows)]
        let documents = crate::sys::thumbs::documents_folder();
        #[cfg(not(windows))]
        let documents = None;
        Dirs {
            documents,
            app_data: std::env::var_os("APPDATA").map(PathBuf::from),
            local_app_data: std::env::var_os("LOCALAPPDATA").map(PathBuf::from),
        }
    }
}

/// Texto de `key` em arquivo INI ou `.cfg` do RetroArch (`chave = "valor"`, sem as aspas); `section` vazio: fora
/// de seção.
pub(super) fn text_value(text: &str, section: &str, key: &str) -> Option<String> {
    let mut current = "";
    for line in text.lines().map(str::trim) {
        if let Some(name) = line.strip_prefix('[').and_then(|l| l.strip_suffix(']')) {
            current = name.trim();
        } else if let Some((k, v)) = line.split_once('=') {
            if current.eq_ignore_ascii_case(section) && k.trim().eq_ignore_ascii_case(key) {
                return Some(v.trim().trim_matches('"').to_string());
            }
        }
    }
    None
}

fn value(text: &str, section: &str, key: &str) -> Option<bool> {
    match text_value(text, section, key)?.to_ascii_lowercase().as_str() {
        "true" | "1" => Some(true),
        "false" | "0" => Some(false),
        _ => None,
    }
}

/// `enabled`/`hardcore` ausentes valem o padrão do emulador.
fn mode(text: &str, section: &str, enabled: &str, hardcore: &str, hardcore_default: bool) -> RaMode {
    if !value(text, section, enabled).unwrap_or(false) {
        RaMode::Off
    } else if value(text, section, hardcore).unwrap_or(hardcore_default) {
        RaMode::Hardcore
    } else {
        RaMode::Softcore
    }
}

pub(super) fn first_text(files: &[PathBuf]) -> Option<String> {
    files.iter().find_map(|f| std::fs::read_to_string(f).ok())
}

/// A config do emulador do perfil: a pasta do exe (modo portátil) e a pasta padrão de cada um.
/// Fontes: docs do RetroArch (`retroarch.cfg` ao lado do exe ou em `%APPDATA%\RetroArch`), README do
/// DuckStation (`portable.txt` ao lado do exe; senão `Documentos\DuckStation`) e docs do PCSX2
/// (`portable.ini` ao lado do exe; senão `Documentos\PCSX2`).
pub fn ra_mode(emu: &Emulator, dirs: &Dirs) -> Option<RaMode> {
    let exe_dir = Path::new(emu.exe.trim()).parent()?;
    let under = |base: &Option<PathBuf>, rest: &str| base.as_ref().map(|b| b.join(rest));
    match emu.preset.as_deref()? {
        presets::RETROARCH => {
            let files: Vec<_> =
                [Some(exe_dir.join("retroarch.cfg")), under(&dirs.app_data, r"RetroArch\retroarch.cfg")].into_iter().flatten().collect();
            // O padrão do hardcore no RetroArch é ligado.
            first_text(&files).map(|t| mode(&t, "", "cheevos_enable", "cheevos_hardcore_mode_enable", true))
        }
        "duckstation" => {
            let portable = exe_dir.join("portable.txt").is_file().then(|| exe_dir.join("settings.ini"));
            let files: Vec<_> = [portable, under(&dirs.documents, r"DuckStation\settings.ini")].into_iter().flatten().collect();
            first_text(&files).map(|t| mode(&t, "Cheevos", "Enabled", "ChallengeMode", false))
        }
        "pcsx2" => {
            let portable = exe_dir.join("portable.ini").is_file().then(|| exe_dir.join(r"inis\PCSX2.ini"));
            let files: Vec<_> = [portable, under(&dirs.documents, r"PCSX2\inis\PCSX2.ini")].into_iter().flatten().collect();
            first_text(&files).map(|t| mode(&t, "Achievements", "Enabled", "ChallengeMode", false))
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn emu(preset: &str, exe: &Path) -> Emulator {
        Emulator { id: None, name: preset.into(), preset: Some(preset.into()), exe: exe.join("emu.exe").to_string_lossy().into_owned(), profiles: vec![] }
    }

    fn put(path: &Path, text: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    #[test]
    fn retroarch_cfg_quotes_and_defaults() {
        let tmp = tempfile::tempdir().unwrap();
        let e = emu(presets::RETROARCH, tmp.path());
        let none = Dirs::default();
        assert_eq!(ra_mode(&e, &none), None, "sem arquivo: não sei");
        put(&tmp.path().join("retroarch.cfg"), "cheevos_enable = \"true\"\ncheevos_hardcore_mode_enable = \"false\"\n");
        assert_eq!(ra_mode(&e, &none), Some(RaMode::Softcore));
        put(&tmp.path().join("retroarch.cfg"), "cheevos_enable = \"true\"\ncheevos_hardcore_mode_enable = \"true\"\n");
        assert_eq!(ra_mode(&e, &none), Some(RaMode::Hardcore));
        put(&tmp.path().join("retroarch.cfg"), "cheevos_enable = \"true\"\n");
        assert_eq!(ra_mode(&e, &none), Some(RaMode::Hardcore), "padrão do hardcore é ligado");
        put(&tmp.path().join("retroarch.cfg"), "cheevos_enable = \"false\"\ncheevos_hardcore_mode_enable = \"true\"\n");
        assert_eq!(ra_mode(&e, &none), Some(RaMode::Off));
    }

    #[test]
    fn retroarch_falls_back_to_appdata() {
        let tmp = tempfile::tempdir().unwrap();
        let (exe, app) = (tmp.path().join("exe"), tmp.path().join("appdata"));
        put(&app.join(r"RetroArch\retroarch.cfg"), "cheevos_enable = \"true\"\ncheevos_hardcore_mode_enable = \"false\"\n");
        let dirs = Dirs { app_data: Some(app), ..Default::default() };
        assert_eq!(ra_mode(&emu(presets::RETROARCH, &exe), &dirs), Some(RaMode::Softcore));
    }

    #[test]
    fn duckstation_needs_portable_marker_else_documents() {
        let tmp = tempfile::tempdir().unwrap();
        let (exe, docs) = (tmp.path().join("exe"), tmp.path().join("docs"));
        let e = emu("duckstation", &exe);
        let dirs = Dirs { documents: Some(docs.clone()), ..Default::default() };
        put(&exe.join("settings.ini"), "[Cheevos]\nEnabled = true\nChallengeMode = true\n");
        assert_eq!(ra_mode(&e, &dirs), None, "settings.ini ao lado do exe sem portable.txt não vale");
        put(&docs.join(r"DuckStation\settings.ini"), "[Main]\nChallengeMode = true\n[Cheevos]\nEnabled = true\nChallengeMode = false\n");
        assert_eq!(ra_mode(&e, &dirs), Some(RaMode::Softcore), "só vale a seção [Cheevos]");
        put(&exe.join("portable.txt"), "");
        assert_eq!(ra_mode(&e, &dirs), Some(RaMode::Hardcore));
    }

    #[test]
    fn pcsx2_portable_and_off() {
        let tmp = tempfile::tempdir().unwrap();
        let (exe, docs) = (tmp.path().join("exe"), tmp.path().join("docs"));
        let e = emu("pcsx2", &exe);
        let dirs = Dirs { documents: Some(docs.clone()), ..Default::default() };
        put(&docs.join(r"PCSX2\inis\PCSX2.ini"), "[Achievements]\nEnabled = false\nChallengeMode = true\n");
        assert_eq!(ra_mode(&e, &dirs), Some(RaMode::Off));
        put(&exe.join("portable.ini"), "");
        put(&exe.join(r"inis\PCSX2.ini"), "[Achievements]\r\nEnabled = true\r\nChallengeMode = true\r\n");
        assert_eq!(ra_mode(&e, &dirs), Some(RaMode::Hardcore));
    }

    #[test]
    fn other_emulators_are_unknown() {
        let tmp = tempfile::tempdir().unwrap();
        put(&tmp.path().join("settings.ini"), "[Cheevos]\nEnabled = true\n");
        assert_eq!(ra_mode(&emu("dolphin", tmp.path()), &Dirs::default()), None);
        let mut custom = emu("dolphin", tmp.path());
        custom.preset = None;
        assert_eq!(ra_mode(&custom, &Dirs::default()), None);
    }
}
