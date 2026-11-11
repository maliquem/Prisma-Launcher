use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Request {
    Hello {
        protocol: u32,
        app_version: String,
    },
    GameStarted {
        pid: u32,
        exe: String,
        name: String,
    },
    GameStopped {
        pid: u32,
    },
    OpenPage {
        page: Page,
    },
    ShareInvite,
    SaveReplay,
    CaptureDirs,
    #[serde(other)]
    Unknown,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Page {
    Meter,
    Share,
    GameProfile,
    #[serde(other)]
    Unknown,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Reply {
    Capabilities {
        protocol: u32,
        app_version: String,
        caps: Vec<String>,
    },
    ShareInviteCode {
        code: String,
        link: String,
    },
    ShareInviteFailed {
        reason: String,
    },
    CaptureDirs {
        shots: String,
        replays: String,
    },
    #[serde(other)]
    Unknown,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Capabilities {
    pub protocol: u32,
    pub app_version: String,
    pub caps: Vec<String>,
}

impl Capabilities {
    pub fn has(&self, cap: &str) -> bool {
        self.caps.iter().any(|c| c == cap)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn json_shape_is_stable() {
        assert_eq!(
            serde_json::to_string(&Request::OpenPage {
                page: Page::GameProfile
            })
            .unwrap(),
            r#"{"type":"open_page","page":"game_profile"}"#
        );
        assert_eq!(
            serde_json::to_string(&Request::Hello {
                protocol: 1,
                app_version: "0.1.0".into()
            })
            .unwrap(),
            r#"{"type":"hello","protocol":1,"app_version":"0.1.0"}"#
        );
    }

    #[test]
    fn unknown_type_reads_as_unknown() {
        let r: Request = serde_json::from_str(r#"{"type":"future_thing","x":1}"#).unwrap();
        assert_eq!(r, Request::Unknown);
        let r: Reply = serde_json::from_str(r#"{"type":"future_thing","x":1}"#).unwrap();
        assert_eq!(r, Reply::Unknown);
    }

    #[test]
    fn capture_dirs_round_trips() {
        let req = serde_json::to_string(&Request::CaptureDirs).unwrap();
        assert_eq!(req, r#"{"type":"capture_dirs"}"#);
        assert_eq!(
            serde_json::from_str::<Request>(&req).unwrap(),
            Request::CaptureDirs
        );
        let reply = Reply::CaptureDirs {
            shots: r"C:\V\Prisma".into(),
            replays: r"C:\V\Prisma".into(),
        };
        let json = serde_json::to_string(&reply).unwrap();
        assert_eq!(
            json,
            r#"{"type":"capture_dirs","shots":"C:\\V\\Prisma","replays":"C:\\V\\Prisma"}"#
        );
        assert_eq!(serde_json::from_str::<Reply>(&json).unwrap(), reply);
    }

    #[test]
    fn old_peer_reads_capture_dirs_as_unknown() {
        // Um par antigo não conhece `capture_dirs`: o `#[serde(other)]` o lê como Unknown.
        // Simulado com um tipo idêntico ao protocolo anterior.
        #[derive(Debug, PartialEq, Deserialize)]
        #[serde(tag = "type", rename_all = "snake_case")]
        enum OldRequest {
            SaveReplay,
            #[serde(other)]
            Unknown,
        }
        let r: OldRequest = serde_json::from_str(r#"{"type":"capture_dirs"}"#).unwrap();
        assert_eq!(r, OldRequest::Unknown);
    }

    #[test]
    fn unknown_page_reads_as_unknown() {
        let r: Request = serde_json::from_str(r#"{"type":"open_page","page":"stats"}"#).unwrap();
        assert_eq!(
            r,
            Request::OpenPage {
                page: Page::Unknown
            }
        );
    }

    #[test]
    fn extra_fields_are_ignored() {
        let r: Request =
            serde_json::from_str(r#"{"type":"game_stopped","pid":5,"extra":true}"#).unwrap();
        assert_eq!(r, Request::GameStopped { pid: 5 });
    }

    #[test]
    fn capabilities_has() {
        let c = Capabilities {
            protocol: 1,
            app_version: "x".into(),
            caps: vec!["page.meter".into(), "foo".into()],
        };
        assert!(c.has("page.meter"));
        assert!(!c.has("save_replay"));
    }
}
