//! Protocolo e enquadramento da ponte Prisma Launcher <-> Prisma.

mod frame;
mod proto;

#[cfg(windows)]
mod client;
#[cfg(windows)]
mod pipe;
#[cfg(windows)]
mod server;

pub use frame::{read_frame, write_frame};
pub use proto::{Capabilities, Page, Reply, Request};

#[cfg(windows)]
pub use client::{CONNECT_TIMEOUT, Client};
#[cfg(windows)]
pub use pipe::{current_user_sid, default_pipe_name, pipe_name};
#[cfg(windows)]
pub use server::{ServerInfo, serve};

pub const PROTOCOL: u32 = 1;
pub const MAX_FRAME: u32 = 65_536;

pub mod cap {
    pub const GAME_EVENTS: &str = "game_events";
    pub const PAGE_METER: &str = "page.meter";
    pub const PAGE_SHARE: &str = "page.share";
    pub const PAGE_GAME_PROFILE: &str = "page.game_profile";
    pub const SHARE_INVITE: &str = "share_invite";
    pub const SAVE_REPLAY: &str = "save_replay";
    pub const CAPTURE_DIRS: &str = "capture_dirs";
}
