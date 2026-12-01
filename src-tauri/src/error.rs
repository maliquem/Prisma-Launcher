use launcher_core::CoreError;
use launcher_core::library::DbError;
use launcher_core::prisma::PrismaError;
use serde::Serialize;
use serde_json::{Value, json};

/// Erro dos comandos Tauri: `{ "code": string, "params": object }`.
/// Códigos: `db`, `not_found`, `io`, `launch_failed`, `invalid_argument`, `credentials`,
/// `prisma_unavailable` (params `{}`), `prisma_failed` (params `{ reason }`), `prisma_no_game`, `prisma_no_exe`, `prisma_needs_admin`.
#[derive(Clone, Debug, Serialize)]
pub struct CommandError {
    pub code: String,
    pub params: Value,
}

impl From<CoreError> for CommandError {
    fn from(e: CoreError) -> CommandError {
        let params = match &e {
            CoreError::NotFound { id } => json!({ "id": id }),
            CoreError::Prisma(
                PrismaError::Unavailable
                | PrismaError::NoGame
                | PrismaError::NoExe
                | PrismaError::NeedsAdmin,
            ) => json!({}),
            CoreError::Prisma(PrismaError::Failed(reason)) => json!({ "reason": reason }),
            CoreError::Invalid { field, message } => json!({ "field": field, "message": message }),
            CoreError::NoEmulator { platform } => json!({ "platform": platform }),
            CoreError::Script(run) => json!({ "output": run.output, "code": run.code, "timedOut": run.timed_out }),
            CoreError::Save { code, reason } => json!({ "saveCode": code, "reason": reason }),
            CoreError::SaveConflict(c) => json!(c),
            other => json!({ "message": other.to_string() }),
        };
        CommandError {
            code: e.code().to_string(),
            params,
        }
    }
}

impl From<launcher_core::stores::StoreError> for CommandError {
    fn from(e: launcher_core::stores::StoreError) -> CommandError {
        CommandError { code: e.code().to_string(), params: json!({}) }
    }
}

/// Texto (português e inglês) da caixa de erro quando o núcleo não consegue abrir.
pub fn startup_error_text(e: &CoreError) -> String {
    match e {
        CoreError::Db(DbError::TooNew { .. }) => concat!(
            "O Prisma Launcher não pode abrir a biblioteca: banco criado por uma versão mais ",
            "nova do Prisma Launcher. Atualize o launcher; o banco não foi alterado.\n\n",
            "Prisma Launcher cannot open the library: the database was created by a newer ",
            "version of Prisma Launcher. Please update the launcher; the database was not changed."
        )
        .to_string(),
        CoreError::Db(DbError::InvalidVersion { .. }) => concat!(
            "O Prisma Launcher não pode abrir a biblioteca: o banco de dados é inválido ",
            "(versão do esquema inválida). Ele não foi alterado.\n\n",
            "Prisma Launcher cannot open the library: the database is invalid ",
            "(bad schema version). It was not changed."
        )
        .to_string(),
        other => format!(
            "O Prisma Launcher não conseguiu abrir: {other}\n\nPrisma Launcher could not start: {other}"
        ),
    }
}

/// Mostra o erro numa caixa de mensagem nativa (o launcher ainda não tem janela).
#[cfg(windows)]
pub fn show_startup_error(text: &str) {
    use windows::Win32::UI::WindowsAndMessaging::{MB_ICONERROR, MB_OK, MessageBoxW};
    use windows::core::HSTRING;
    let text = HSTRING::from(text);
    let title = HSTRING::from("Prisma Launcher");
    // SAFETY: as duas strings são terminadas em nulo e vivem durante a chamada.
    unsafe {
        MessageBoxW(None, &text, &title, MB_OK | MB_ICONERROR);
    }
}

#[cfg(not(windows))]
pub fn show_startup_error(text: &str) {
    eprintln!("{text}");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn startup_error_for_newer_database_is_specific() {
        let e = CoreError::Db(DbError::TooNew {
            found: 9,
            supported: 1,
        });
        let text = startup_error_text(&e);
        assert!(
            text.contains("banco criado por uma versão mais nova do Prisma Launcher"),
            "{text}"
        );
        assert!(text.contains("newer version of Prisma Launcher"), "{text}");
    }

    #[test]
    fn startup_error_for_invalid_version_and_others_names_the_cause() {
        let e = CoreError::Db(DbError::InvalidVersion { found: -1 });
        assert!(startup_error_text(&e).contains("inválido"));
        let e = CoreError::Io(std::io::Error::other("disco cheio"));
        let text = startup_error_text(&e);
        assert!(
            text.contains("não conseguiu abrir") && text.contains("disco cheio"),
            "{text}"
        );
    }

    #[test]
    fn db_error_maps_to_code() {
        let e = CoreError::Db(DbError::TooNew {
            found: 9,
            supported: 1,
        });
        let v = serde_json::to_value(CommandError::from(e)).unwrap();
        assert_eq!(v["code"], "db");
        assert!(v["params"]["message"].is_string());
    }

    #[test]
    fn not_found_has_id_param() {
        let v = serde_json::to_value(CommandError::from(CoreError::NotFound { id: 7 })).unwrap();
        assert_eq!(
            v,
            serde_json::json!({"code": "not_found", "params": {"id": 7}})
        );
    }

    #[test]
    fn prisma_unavailable_code() {
        let e = CoreError::Prisma(PrismaError::Unavailable);
        let v = serde_json::to_value(CommandError::from(e)).unwrap();
        assert_eq!(v, json!({"code": "prisma_unavailable", "params": {}}));
        let v = serde_json::to_value(CommandError::from(CoreError::NoEmulator { platform: "SNES".into() })).unwrap();
        assert_eq!(v, json!({"code": "no_emulator", "params": {"platform": "SNES"}}));
    }

    #[test]
    fn prisma_failed_code() {
        let e = CoreError::Prisma(PrismaError::Failed("sem rede".into()));
        let v = serde_json::to_value(CommandError::from(e)).unwrap();
        assert_eq!(
            v,
            json!({"code": "prisma_failed", "params": {"reason": "sem rede"}})
        );
    }
}
