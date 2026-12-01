//! Abrir jogos e contar o tempo de jogo.

mod command;
pub mod companions;
pub mod scripts;
mod tracker;

pub use command::start;
pub use tracker::{
    CloseBackup, END_GRACE_SECS, EndedSession, GameSignal, GameSignalSink, HEARTBEAT_SECS,
    POLL_SECS, START_TIMEOUT_SECS, Track, Tracker, belongs_to, exe_key, is_helper, trackable,
};
