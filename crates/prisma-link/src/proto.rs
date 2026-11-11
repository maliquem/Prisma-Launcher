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
