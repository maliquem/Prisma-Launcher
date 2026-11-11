use std::sync::Arc;

use serde::Serialize;

use crate::sources::SourceId;

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum CoreEvent {
    ImportStarted { source: SourceId },
    ImportFinished { source: SourceId, count: usize },
    ImportFailed { source: SourceId, code: String },
    LibraryChanged,
    MetadataUpdated { game_id: i64 },
    NeedsConfirmation { game_id: i64 },
    SessionStarted { game_id: i64 },
    SessionEnded { game_id: i64, seconds: i64 },
    LaunchTimedOut { game_id: i64 },
}

pub type EventSink = Arc<dyn Fn(CoreEvent) + Send + Sync>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn core_event_serializes_tagged() {
        let e = CoreEvent::ImportFinished { source: SourceId::Steam, count: 3 };
        assert_eq!(
            serde_json::to_string(&e).unwrap(),
            r#"{"type":"importFinished","source":"steam","count":3}"#
        );
    }

    #[test]
    fn core_event_fields_are_camel_case() {
        let e = CoreEvent::SessionEnded { game_id: 7, seconds: 60 };
        assert_eq!(
            serde_json::to_string(&e).unwrap(),
            r#"{"type":"sessionEnded","gameId":7,"seconds":60}"#
        );
    }
}
