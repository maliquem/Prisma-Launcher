use iroh::{EndpointId, SecretKey};
use launcher_core::sys::credentials::Credentials;

use crate::SocialError;

const KEY: &str = "social.secret_key";

/// A chave iroh do launcher: a pública é o código permanente da pessoa.
pub struct Identity {
    pub secret: SecretKey,
}

impl Identity {
    /// Lê a chave do cofre ou cria uma. Chave estragada é erro: trocar em silêncio mudaria a
    /// identidade da pessoa para todos os amigos.
    pub fn load_or_create(creds: &dyn Credentials) -> Result<Identity, SocialError> {
        if let Some(hex) = creds.get(KEY) {
            let b: [u8; 32] = data_encoding::HEXLOWER_PERMISSIVE
                .decode(hex.trim().as_bytes())
                .ok()
                .and_then(|b| b.try_into().ok())
                .ok_or_else(|| SocialError::Credentials("chave social inválida".into()))?;
            return Ok(Identity { secret: SecretKey::from_bytes(&b) });
        }
        let secret = SecretKey::generate();
        creds.set(KEY, &data_encoding::HEXLOWER.encode(&secret.to_bytes())).map_err(SocialError::Credentials)?;
        Ok(Identity { secret })
    }

    pub fn id(&self) -> EndpointId {
        self.secret.public()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use launcher_core::sys::credentials::MemoryCredentials;

    #[test]
    fn load_or_create_reuses_saved_key() {
        let c = MemoryCredentials::default();
        let a = Identity::load_or_create(&c).unwrap();
        let b = Identity::load_or_create(&c).unwrap();
        assert_eq!(a.id(), b.id());
        assert!(c.get(KEY).is_some());
    }

    #[test]
    fn corrupt_key_is_error() {
        let c = MemoryCredentials::default();
        c.set(KEY, "xyz").unwrap();
        assert!(matches!(Identity::load_or_create(&c), Err(SocialError::Credentials(_))));
        assert_eq!(c.get(KEY).as_deref(), Some("xyz"));
    }
}
