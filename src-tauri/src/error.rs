use launcher_core::CoreError;
use serde::Serialize;
use serde_json::{Value, json};

/// Erro dos comandos Tauri: `{ "code": string, "params": object }`.
/// Códigos: `db`, `not_found`, `io`, `launch_failed`, `invalid_argument`, `credentials`.
#[derive(Debug, Serialize)]
pub struct CommandError {
    pub code: String,
    pub params: Value,
}

impl From<CoreError> for CommandError {
    fn from(e: CoreError) -> CommandError {
        let params = match &e {
            CoreError::NotFound { id } => json!({ "id": id }),
            other => json!({ "message": other.to_string() }),
        };
        CommandError { code: e.code().to_string(), params }
    }
}

#[cfg(test)]
mod tests {
    use launcher_core::library::DbError;

    use super::*;

    #[test]
    fn db_error_maps_to_code() {
        let e = CoreError::Db(DbError::TooNew { found: 9, supported: 1 });
        let v = serde_json::to_value(CommandError::from(e)).unwrap();
        assert_eq!(v["code"], "db");
        assert!(v["params"]["message"].is_string());
    }

    #[test]
    fn not_found_has_id_param() {
        let v = serde_json::to_value(CommandError::from(CoreError::NotFound { id: 7 })).unwrap();
        assert_eq!(v, serde_json::json!({"code": "not_found", "params": {"id": 7}}));
    }
}
