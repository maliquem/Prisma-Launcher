//! Biblioteca SQLite: conexão, migrações, jogos, organização e configurações.

mod db;
mod games;
mod migrations;
mod organize;
mod sessions;
mod settings;

pub use db::{Db, DbError};
pub use games::{Flag, Game, Games, MetadataState, ReconcileReport};
pub use migrations::SCHEMA_VERSION;
pub use organize::{Collection, Organize};
pub use sessions::{SessionInfo, Sessions};
pub use settings::Settings;

#[cfg(test)]
mod tests;
