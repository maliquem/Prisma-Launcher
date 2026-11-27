//! Biblioteca SQLite: conexão, migrações, jogos, organização e configurações.

mod db;
mod edit;
mod entries;
mod games;
mod ignored;
mod migrations;
mod organize;
mod pcgw;
mod sessions;
mod settings;
mod smart_lists;

pub use db::{Db, DbError};
pub use edit::{
    Action, ActionKind, Actions, Companion, CompanionRun, CompanionRuns, Companions, Link, Links, Script,
    Scripts, Stage, TermField, Terms, Tracking,
};
pub use entries::Entries;
pub use ignored::{IGNORED_KEY, Ignored};

pub use games::{AUTO_METADATA_KEY, Flag, Game, Games, MetadataState, ReconcileReport, StoreLinks, StoreRef};
pub use migrations::SCHEMA_VERSION;
pub use organize::{Collection, Organize};
pub use pcgw::{GamePath, Groups, Item, Pcgw, PcgwData, PcgwRow, PcgwState, Tri};
pub use sessions::{SessionError, SessionInfo, SessionRow, Sessions};
pub use settings::Settings;
pub use smart_lists::{SmartList, SmartLists};

#[cfg(test)]
mod tests;
