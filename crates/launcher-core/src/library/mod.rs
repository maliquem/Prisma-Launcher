//! Biblioteca SQLite: conexão, migrações e configurações.

mod db;
mod migrations;
mod settings;

pub use db::{Db, DbError};
pub use migrations::SCHEMA_VERSION;
pub use settings::Settings;

#[cfg(test)]
mod tests;
