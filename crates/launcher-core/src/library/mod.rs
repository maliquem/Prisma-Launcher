//! Biblioteca SQLite: conexão, migrações, jogos, organização e configurações.

mod db;
mod games;
mod migrations;
mod organize;
mod sessions;
mod settings;
mod smart_lists;

pub use db::{Db, DbError};
pub use games::{Flag, Game, Games, MetadataState, ReconcileReport};
pub use migrations::SCHEMA_VERSION;
pub use organize::{Collection, Organize};
pub use sessions::{SessionInfo, Sessions};
pub use settings::Settings;
pub use smart_lists::{SmartList, SmartLists};

#[cfg(test)]
mod tests;
