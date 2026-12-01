//! Parte social do launcher (Plano 10): amigos, presença, mensagens e voz, sobre o iroh.

pub mod code;
pub mod discovery;
pub mod identity;
pub mod link;
pub mod node;
pub mod proto;
pub mod route;
pub mod service;
pub mod store;
#[cfg(feature = "voz")]
pub mod voice;

#[cfg(test)]
mod tests;

pub use identity::Identity;
pub use service::{MAX_GROUP, Social, SocialConfig, SocialEvent};

#[derive(Debug, thiserror::Error)]
pub enum SocialError {
    #[error("cofre de credenciais: {0}")]
    Credentials(String),
    #[error(transparent)]
    Db(#[from] launcher_core::library::DbError),
    #[error("rede: {0}")]
    Net(String),
    #[error("não é amigo")]
    NotFriend,
    #[error("código ou link inválido")]
    BadCode,
    #[error("o convite venceu")]
    Expired,
    #[error("mensagem longa demais")]
    TooLong,
    #[error("grupo com o máximo de membros")]
    GroupFull,
    #[error("imagem inválida")]
    InvalidAvatar,
    #[error("conversa não encontrada")]
    NotFound,
    #[error("só quem criou o grupo pode convidar ou remover")]
    NotOwner,
    #[error("voz: {0}")]
    Voice(String),
}
