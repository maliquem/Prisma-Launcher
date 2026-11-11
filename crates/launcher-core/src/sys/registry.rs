//! Leitura do registro do Windows atrás de uma trait, com implementação falsa para testes.

use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Hive {
    CurrentUser,
    LocalMachine,
}

pub trait RegistryReader: Send + Sync {
    fn string(&self, hive: Hive, key: &str, value: &str) -> Option<String>;
    fn subkeys(&self, hive: Hive, key: &str) -> Vec<String>;
}

/// Leitor real (somente leitura). Em `LocalMachine` tenta a vista de 64 bits e depois
/// a de 32 bits (`WOW6432Node`), que é onde as chaves da GOG ficam.
#[cfg(windows)]
#[derive(Clone, Copy, Debug, Default)]
pub struct WinRegistry;

#[cfg(windows)]
impl WinRegistry {
    fn open(hive: Hive, key: &str) -> Option<winreg::RegKey> {
        use winreg::RegKey;
        use winreg::enums::{
            HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY,
        };
        match hive {
            Hive::CurrentUser => RegKey::predef(HKEY_CURRENT_USER)
                .open_subkey_with_flags(key, KEY_READ)
                .ok(),
            Hive::LocalMachine => {
                let root = RegKey::predef(HKEY_LOCAL_MACHINE);
                root.open_subkey_with_flags(key, KEY_READ | KEY_WOW64_64KEY)
                    .or_else(|_| root.open_subkey_with_flags(key, KEY_READ | KEY_WOW64_32KEY))
                    .ok()
            }
        }
    }
}

#[cfg(windows)]
impl RegistryReader for WinRegistry {
    fn string(&self, hive: Hive, key: &str, value: &str) -> Option<String> {
        use winreg::RegKey;
        use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY};
        if hive == Hive::LocalMachine {
            // O valor pode existir só em uma das vistas, mesmo com a chave nas duas.
            let root = RegKey::predef(HKEY_LOCAL_MACHINE);
            for view in [KEY_WOW64_64KEY, KEY_WOW64_32KEY] {
                if let Ok(k) = root.open_subkey_with_flags(key, KEY_READ | view) {
                    if let Ok(v) = k.get_value::<String, _>(value) {
                        return Some(v);
                    }
                }
            }
            return None;
        }
        Self::open(hive, key)?.get_value::<String, _>(value).ok()
    }

    fn subkeys(&self, hive: Hive, key: &str) -> Vec<String> {
        Self::open(hive, key)
            .map(|k| k.enum_keys().filter_map(Result::ok).collect())
            .unwrap_or_default()
    }
}

/// Registro falso em memória. Chaves e nomes de valor não diferenciam maiúsculas.
#[derive(Clone, Debug, Default)]
pub struct FakeRegistry {
    // (hive, chave em minúsculas) -> (chave original, valores em minúsculas -> dado)
    keys: BTreeMap<(u8, String), (String, BTreeMap<String, String>)>,
}

fn hive_tag(h: Hive) -> u8 {
    match h {
        Hive::CurrentUser => 0,
        Hive::LocalMachine => 1,
    }
}

fn norm(key: &str) -> String {
    key.trim_matches('\\').to_lowercase()
}

impl FakeRegistry {
    pub fn with(mut self, hive: Hive, key: &str, value: &str, data: &str) -> Self {
        let original = key.trim_matches('\\').to_string();
        let entry = self
            .keys
            .entry((hive_tag(hive), norm(key)))
            .or_insert_with(|| (original, BTreeMap::new()));
        entry.1.insert(value.to_lowercase(), data.to_string());
        self
    }
}

impl RegistryReader for FakeRegistry {
    fn string(&self, hive: Hive, key: &str, value: &str) -> Option<String> {
        self.keys
            .get(&(hive_tag(hive), norm(key)))?
            .1
            .get(&value.to_lowercase())
            .cloned()
    }

    fn subkeys(&self, hive: Hive, key: &str) -> Vec<String> {
        let prefix = format!("{}\\", norm(key));
        let mut out: Vec<String> = Vec::new();
        for ((h, lower), (original, _)) in &self.keys {
            if *h != hive_tag(hive) || !lower.starts_with(&prefix) {
                continue;
            }
            // `original` tem o mesmo comprimento em bytes de `lower` só em ASCII; usa a
            // contagem de caracteres para fatiar o original com segurança.
            let skip = prefix.chars().count();
            let rest: String = original.chars().skip(skip).collect();
            let child = rest.split('\\').next().unwrap_or("").to_string();
            if !child.is_empty() && !out.iter().any(|c| c.eq_ignore_ascii_case(&child)) {
                out.push(child);
            }
        }
        out.sort();
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fake_registry_lists_subkeys_and_values() {
        let reg = FakeRegistry::default().with(
            Hive::LocalMachine,
            "SOFTWARE\\GOG.com\\Games\\123",
            "gameName",
            "Witcher",
        );
        assert_eq!(
            reg.subkeys(Hive::LocalMachine, "SOFTWARE\\GOG.com\\Games"),
            vec!["123".to_string()]
        );
        assert_eq!(
            reg.string(
                Hive::LocalMachine,
                "SOFTWARE\\GOG.com\\Games\\123",
                "gameName"
            ),
            Some("Witcher".to_string())
        );
        assert_eq!(
            reg.string(
                Hive::LocalMachine,
                "SOFTWARE\\GOG.com\\Games\\123",
                "missing"
            ),
            None
        );
        assert_eq!(
            reg.string(
                Hive::CurrentUser,
                "SOFTWARE\\GOG.com\\Games\\123",
                "gameName"
            ),
            None
        );
    }

    #[test]
    fn fake_registry_is_case_insensitive_and_lists_immediate_children_sorted() {
        let reg = FakeRegistry::default()
            .with(
                Hive::LocalMachine,
                "Software\\GOG.com\\Games\\b2\\Sub",
                "x",
                "1",
            )
            .with(
                Hive::LocalMachine,
                "Software\\GOG.com\\Games\\A1",
                "GameName",
                "A",
            )
            .with(Hive::LocalMachine, "Software\\GOG.com\\Games\\b2", "k", "v");
        assert_eq!(
            reg.subkeys(Hive::LocalMachine, "SOFTWARE\\gog.com\\GAMES"),
            vec!["A1".to_string(), "b2".to_string()]
        );
        assert_eq!(
            reg.string(
                Hive::LocalMachine,
                "SOFTWARE\\GOG.COM\\games\\a1",
                "gamename"
            ),
            Some("A".to_string())
        );
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "conferência manual: lê o registro real"]
    fn win_registry_reads_steam_path() {
        let v = WinRegistry.string(Hive::CurrentUser, "Software\\Valve\\Steam", "SteamPath");
        println!("HKCU\\Software\\Valve\\Steam\\SteamPath = {v:?}");
    }
}
