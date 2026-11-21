//! Cofre de credenciais (chaves de API) atrás de uma trait.
//!
//! Chaves usadas: `steamgriddb.key`, `igdb.client_id`, `igdb.client_secret`, `steam.web_api_key`.
//! Nenhuma implementação registra valores de segredos.

use std::collections::HashMap;
use std::sync::Mutex;

pub const KEY_STEAMGRIDDB: &str = "steamgriddb.key";
pub const KEY_IGDB_CLIENT_ID: &str = "igdb.client_id";
pub const KEY_IGDB_CLIENT_SECRET: &str = "igdb.client_secret";
/// Chave opcional da Steam Web API (plano B das conquistas sem arquivos locais).
pub const KEY_STEAM_WEB_API: &str = "steam.web_api_key";
pub const KEY_RA_USER: &str = "retroachievements.user";
pub const KEY_RA_KEY: &str = "retroachievements.key";
/// Sessões das lojas (JSON pequeno com o refresh token; o access token fica na memória).
pub const KEY_EPIC_SESSION: &str = "epic.session";
pub const KEY_GOG_SESSION: &str = "gog.session";

pub trait Credentials: Send + Sync {
    fn get(&self, key: &str) -> Option<String>;
    fn set(&self, key: &str, value: &str) -> Result<(), String>;
    /// Apagar o que não existe não é erro.
    fn delete(&self, key: &str) -> Result<(), String>;
}

/// Cofre em memória, para testes.
#[derive(Default)]
pub struct MemoryCredentials(Mutex<HashMap<String, String>>);

impl Credentials for MemoryCredentials {
    fn get(&self, key: &str) -> Option<String> {
        self.0.lock().ok()?.get(key).cloned()
    }

    fn set(&self, key: &str, value: &str) -> Result<(), String> {
        self.0
            .lock()
            .map_err(|e| e.to_string())?
            .insert(key.to_string(), value.to_string());
        Ok(())
    }

    fn delete(&self, key: &str) -> Result<(), String> {
        self.0.lock().map_err(|e| e.to_string())?.remove(key);
        Ok(())
    }
}

/// Windows Credential Manager via `keyring` 4 (`keyring::Entry`, feature `v1`, que
/// escolhe o repositório nativo do Windows na primeira chamada de `Entry::new`).
#[cfg(windows)]
#[derive(Clone, Copy, Debug, Default)]
pub struct WinCredentials;

#[cfg(windows)]
const SERVICE: &str = "Prisma Launcher";

#[cfg(windows)]
impl WinCredentials {
    fn entry(key: &str) -> Result<keyring::Entry, String> {
        keyring::Entry::new(SERVICE, key).map_err(|e| e.to_string())
    }
}

#[cfg(windows)]
impl Credentials for WinCredentials {
    fn get(&self, key: &str) -> Option<String> {
        match Self::entry(key).ok()?.get_password() {
            Ok(v) => Some(v),
            Err(keyring::Error::NoEntry) => None,
            Err(e) => {
                tracing::warn!(key, error = %e, "falha ao ler credencial");
                None
            }
        }
    }

    fn set(&self, key: &str, value: &str) -> Result<(), String> {
        Self::entry(key)?
            .set_password(value)
            .map_err(|e| e.to_string())
    }

    fn delete(&self, key: &str) -> Result<(), String> {
        match Self::entry(key)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
}
