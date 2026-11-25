//! Barra de Jogo do Windows desligada pelo launcher, só no HKCU e com volta: a gravação em segundo
//! plano, o botão do controle e o atalho Win+G (este só depois de sair e entrar no Windows, porque
//! o Explorer lê `DisabledHotkeys` ao abrir). Os valores de antes ficam guardados por quem chama.

use std::collections::HashMap;
use std::io;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RegValue {
    Dword(u32),
    Str(String),
}

/// Valores em `HKCU`. `set(.., None)` apaga o valor.
pub trait UserRegistry: Send + Sync {
    fn get(&self, key: &str, name: &str) -> Option<RegValue>;
    fn set(&self, key: &str, name: &str, value: Option<&RegValue>) -> io::Result<()>;
}

const GAMEDVR: &str = r"Software\Microsoft\Windows\CurrentVersion\GameDVR";
const CONFIG_STORE: &str = r"System\GameConfigStore";
const GAMEBAR: &str = r"Software\Microsoft\GameBar";
const HOTKEYS: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced";

/// Os valores que desligam: gravação, Game DVR, botão do controle e a letra G dos atalhos Win+.
const DWORDS: [(&str, &str); 3] =
    [(GAMEDVR, "AppCaptureEnabled"), (CONFIG_STORE, "GameDVR_Enabled"), (GAMEBAR, "UseNexusForGameBarEnabled")];
const HOTKEY_NAME: &str = "DisabledHotkeys";

/// Valor de antes de cada lugar mexido (`None`: não existia).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Saved(pub Vec<(String, String, Option<RegValue>)>);

fn has_g(v: Option<&RegValue>) -> bool {
    matches!(v, Some(RegValue::Str(s)) if s.contains(['G', 'g']))
}

/// Desligada: todos os valores no "desligado".
pub fn is_off(reg: &dyn UserRegistry) -> bool {
    DWORDS.iter().all(|(k, n)| reg.get(k, n) == Some(RegValue::Dword(0))) && has_g(reg.get(HOTKEYS, HOTKEY_NAME).as_ref())
}

/// Desliga e devolve o que havia antes, para `restore`. Lugar que falhou fica como estava e não
/// entra na lista (a volta não regrava o que não mudou).
pub fn disable(reg: &dyn UserRegistry) -> io::Result<Saved> {
    let mut saved = Vec::new();
    let mut fail = None;
    for (k, n) in DWORDS {
        let before = reg.get(k, n);
        if before == Some(RegValue::Dword(0)) {
            continue;
        }
        match reg.set(k, n, Some(&RegValue::Dword(0))) {
            Ok(()) => saved.push((k.to_string(), n.to_string(), before)),
            Err(e) => fail = Some(e),
        }
    }
    let before = reg.get(HOTKEYS, HOTKEY_NAME);
    if !has_g(before.as_ref()) {
        let keys = match &before {
            Some(RegValue::Str(s)) => format!("{s}G"),
            _ => "G".into(),
        };
        match reg.set(HOTKEYS, HOTKEY_NAME, Some(&RegValue::Str(keys))) {
            Ok(()) => saved.push((HOTKEYS.to_string(), HOTKEY_NAME.to_string(), before)),
            Err(e) => fail = Some(e),
        }
    }
    // Falhou no meio: o que mudou volta, para não ficar meio desligada sem nada anotado.
    if let Some(e) = fail {
        let _ = restore(reg, &Saved(saved));
        return Err(e);
    }
    Ok(Saved(saved))
}

/// Põe de volta os valores de antes.
pub fn restore(reg: &dyn UserRegistry, saved: &Saved) -> io::Result<()> {
    saved.0.iter().try_for_each(|(k, n, v)| reg.set(k, n, v.as_ref()))
}

/// Para testes.
#[derive(Default)]
pub struct MemoryRegistry(pub Mutex<HashMap<(String, String), RegValue>>);

impl UserRegistry for MemoryRegistry {
    fn get(&self, key: &str, name: &str) -> Option<RegValue> {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).get(&(key.into(), name.into())).cloned()
    }
    fn set(&self, key: &str, name: &str, value: Option<&RegValue>) -> io::Result<()> {
        let mut m = self.0.lock().unwrap_or_else(|e| e.into_inner());
        match value {
            Some(v) => m.insert((key.into(), name.into()), v.clone()),
            None => m.remove(&(key.into(), name.into())),
        };
        Ok(())
    }
}

#[cfg(windows)]
pub struct WinUserRegistry;

#[cfg(windows)]
impl UserRegistry for WinUserRegistry {
    fn get(&self, key: &str, name: &str) -> Option<RegValue> {
        use winreg::enums::{HKEY_CURRENT_USER, KEY_READ};
        use winreg::RegKey;
        let k = RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags(key, KEY_READ).ok()?;
        k.get_value::<u32, _>(name)
            .map(RegValue::Dword)
            .or_else(|_| k.get_value::<String, _>(name).map(RegValue::Str))
            .ok()
    }

    fn set(&self, key: &str, name: &str, value: Option<&RegValue>) -> io::Result<()> {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;
        let (k, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey(key)?;
        match value {
            Some(RegValue::Dword(d)) => k.set_value(name, d),
            Some(RegValue::Str(s)) => k.set_value(name, s),
            None => match k.delete_value(name) {
                Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(()),
                r => r,
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn off_and_back_to_exactly_what_was_there() {
        let reg = MemoryRegistry::default();
        reg.set(GAMEDVR, "AppCaptureEnabled", Some(&RegValue::Dword(1))).unwrap();
        reg.set(GAMEBAR, "UseNexusForGameBarEnabled", Some(&RegValue::Dword(0))).unwrap();
        reg.set(HOTKEYS, HOTKEY_NAME, Some(&RegValue::Str("Q".into()))).unwrap();
        let before = reg.0.lock().unwrap().clone();
        assert!(!is_off(&reg));

        let saved = disable(&reg).unwrap();
        assert!(is_off(&reg));
        assert_eq!(reg.get(HOTKEYS, HOTKEY_NAME), Some(RegValue::Str("QG".into())));
        // O que já estava desligado não entra na lista.
        assert!(!saved.0.iter().any(|(_, n, _)| n == "UseNexusForGameBarEnabled"));
        // A lista vai para o banco como JSON e volta igual.
        let saved: Saved = serde_json::from_str(&serde_json::to_string(&saved).unwrap()).unwrap();

        restore(&reg, &saved).unwrap();
        assert_eq!(*reg.0.lock().unwrap(), before);
        assert!(!is_off(&reg));
    }

    #[test]
    fn nothing_before_means_deleted_on_the_way_back() {
        let reg = MemoryRegistry::default();
        let saved = disable(&reg).unwrap();
        assert_eq!(saved.0.len(), 4);
        assert!(is_off(&reg));
        restore(&reg, &saved).unwrap();
        assert!(reg.0.lock().unwrap().is_empty());
    }
}
