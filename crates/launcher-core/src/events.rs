use std::sync::Arc;

use serde::Serialize;

use crate::prisma::PrismaStatus;
use crate::sources::SourceId;

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum CoreEvent {
    /// Uma atualização da biblioteca (importação e depois metadados) começou.
    RefreshStarted,
    /// A atualização terminou (com ou sem falhas de fonte, que têm eventos próprios).
    RefreshFinished,
    ImportStarted {
        source: SourceId,
    },
    ImportFinished {
        source: SourceId,
        count: usize,
    },
    ImportFailed {
        source: SourceId,
        code: String,
    },
    LibraryChanged,
    MetadataUpdated {
        game_id: i64,
    },
    NeedsConfirmation {
        game_id: i64,
    },
    /// A fila de metadados mudou de jogo: a lista de feitos, atual e próximos mudou.
    MetadataQueueChanged,
    SessionStarted {
        game_id: i64,
    },
    SessionEnded {
        game_id: i64,
        seconds: i64,
    },
    /// Uma sessão ganhou ou fechou um trecho ausente, ou foi posta, editada ou apagada à mão.
    SessionChanged {
        game_id: i64,
    },
    LaunchTimedOut {
        game_id: i64,
    },
    /// A conexão com o Prisma abriu, caiu ou mudou de capacidades.
    PrismaChanged {
        status: PrismaStatus,
    },
    /// Uma opção do Prisma para o jogo mudou daqui (ou o exe dele): as outras telas releem.
    PrismaOptionsChanged {
        game_id: i64,
    },
    /// Aviso do Prisma (`watch`): uma opção do exe (só o nome do arquivo) mudou lá. Só entre a ponte
    /// e o `Core`, que o troca por `PrismaOptionsChanged` de cada jogo com esse exe.
    PrismaExeOptionsChanged {
        exe: String,
    },
    /// Aviso do Prisma (`watch`): lista de arquivos P2P, pares ou transferências mudou.
    PrismaFilesChanged,
    /// As conquistas (ou os ícones) de um jogo mudaram.
    AchievementsUpdated {
        game_id: i64,
    },
    /// Atualização de conquistas em andamento: `done` de `total` jogos terminados.
    AchievementsProgress {
        done: u32,
        total: u32,
    },
    /// Fim da atualização de conquistas: jogos que mudaram e jogos em que alguma fonte falhou.
    AchievementsFinished {
        updated: u32,
        failed: u32,
    },
    /// Capturas de um jogo ganharam arquivo ou miniatura.
    CapturesUpdated {
        game_id: i64,
    },
    /// A atualização dos jogos comprados nas lojas começou.
    StoresStarted,
    /// Terminou: `added` jogos novos na biblioteca (falhas têm `StoreFailed`).
    StoresFinished {
        added: usize,
    },
    /// Uma loja não atualizou (`code` em `StoreError::code`).
    StoreFailed {
        store: SourceId,
        code: String,
    },
    /// A consulta ao PCGamingWiki de um jogo terminou (com dado novo, página inexistente ou falha).
    PcgwChanged {
        game_id: i64,
    },
    /// Download do Prisma na boas-vindas: `got` de `total` bytes (`total` 0 = desconhecido).
    PrismaDownloadProgress {
        got: u64,
        total: u64,
    },
    /// Estado de `saves.launcher` mudou fora de uma mutação da própria tela (sync ao abrir, backup ao fechar).
    SavesChanged,
    /// Backup automático ao fechar o jogo falhou.
    SavesBackupFailed {
        code: String,
        reason: String,
    },
}

pub type EventSink = Arc<dyn Fn(CoreEvent) + Send + Sync>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn core_event_serializes_tagged() {
        let e = CoreEvent::ImportFinished {
            source: SourceId::Steam,
            count: 3,
        };
        assert_eq!(
            serde_json::to_string(&e).unwrap(),
            r#"{"type":"importFinished","source":"steam","count":3}"#
        );
    }

    #[test]
    fn refresh_events_serialize_as_bare_tags() {
        assert_eq!(
            serde_json::to_string(&CoreEvent::RefreshStarted).unwrap(),
            r#"{"type":"refreshStarted"}"#
        );
        assert_eq!(
            serde_json::to_string(&CoreEvent::RefreshFinished).unwrap(),
            r#"{"type":"refreshFinished"}"#
        );
    }

    #[test]
    fn metadata_queue_changed_is_a_bare_tag() {
        assert_eq!(
            serde_json::to_string(&CoreEvent::MetadataQueueChanged).unwrap(),
            r#"{"type":"metadataQueueChanged"}"#
        );
    }

    #[test]
    fn prisma_files_changed_is_a_bare_tag() {
        assert_eq!(
            serde_json::to_string(&CoreEvent::PrismaFilesChanged).unwrap(),
            r#"{"type":"prismaFilesChanged"}"#
        );
    }

    #[test]
    fn achievements_updated_serializes_camel_case() {
        assert_eq!(
            serde_json::to_string(&CoreEvent::AchievementsUpdated { game_id: 4 }).unwrap(),
            r#"{"type":"achievementsUpdated","gameId":4}"#
        );
    }

    #[test]
    fn pcgw_changed_serializes_camel_case() {
        assert_eq!(
            serde_json::to_string(&CoreEvent::PcgwChanged { game_id: 4 }).unwrap(),
            r#"{"type":"pcgwChanged","gameId":4}"#
        );
    }

    #[test]
    fn captures_updated_serializes_camel_case() {
        assert_eq!(
            serde_json::to_string(&CoreEvent::CapturesUpdated { game_id: 4 }).unwrap(),
            r#"{"type":"capturesUpdated","gameId":4}"#
        );
    }

    #[test]
    fn core_event_fields_are_camel_case() {
        let e = CoreEvent::SessionEnded {
            game_id: 7,
            seconds: 60,
        };
        assert_eq!(
            serde_json::to_string(&e).unwrap(),
            r#"{"type":"sessionEnded","gameId":7,"seconds":60}"#
        );
    }
}
