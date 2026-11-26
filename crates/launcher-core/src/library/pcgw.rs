//! O que o PCGamingWiki informa de cada jogo (Plano 18): só fatos, títulos de seção e âncoras, nunca o texto.

use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};

use super::db::{Db, DbError};

/// Valor de um campo do wiki. Vazio ou fora da lista é `Unknown`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Tri {
    True,
    False,
    Limited,
    Hackable,
    #[default]
    Unknown,
}

impl Tri {
    pub fn parse(s: &str) -> Tri {
        match s.trim().to_ascii_lowercase().as_str() {
            "true" => Tri::True,
            "false" => Tri::False,
            "limited" => Tri::Limited,
            "hackable" => Tri::Hackable,
            _ => Tri::Unknown,
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Item {
    pub title: String,
    pub anchor: String,
}

/// Melhorias = "Essential improvements"; correções = "Issues fixed"; problemas = "Issues unresolved";
/// ajustes = filhas de "Video", "Input" e "Audio".
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Groups {
    pub improvements: Vec<Item>,
    pub fixed: Vec<Item>,
    pub issues: Vec<Item>,
    pub tweaks: Vec<Item>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PcgwData {
    /// `dx9`, `dx10`, `dx11`, `dx12`, `vulkan`, `opengl`.
    pub api: Vec<String>,
    pub windowed: Tri,
    pub borderless: Tri,
    pub ultrawide: Tri,
    pub hdr: Tri,
    /// `True` = FPS livre; `Limited` = limitado.
    pub fps: Tri,
    /// `True` = controle completo; `Limited` = parcial.
    pub controller: Tri,
    pub groups: Groups,
    /// Arquivos de configuração e saves no Windows e nas lojas; sem `serde(default)`: o dado gravado antes delas não
    /// lê e a próxima abertura busca de novo.
    pub config: Vec<GamePath>,
    pub saves: Vec<GamePath>,
    /// Os links do quadro do wiki (site oficial, Steam, Wikipedia…). Sem `serde(default)` pelo mesmo motivo: o
    /// gravado antes deles busca de novo e ganha os links.
    pub links: Vec<super::Link>,
}

/// Um caminho do wiki, com as variáveis escritas como no site (`%APPDATA%`, `<path-to-game>`, `<user-id>`).
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct GamePath {
    /// `Windows`, `Steam`, `GOG.com`, `Microsoft Store`…
    pub system: String,
    pub path: String,
}

impl PcgwData {
    /// DX9 só se a única versão do Direct3D listada é a 9 (um jogo que também roda em 11 não é DX9).
    pub fn is_dx9_only(&self) -> bool {
        self.api.iter().any(|a| a == "dx9") && !self.api.iter().any(|a| a.starts_with("dx") && a != "dx9")
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PcgwState {
    Ok,
    NotFound,
    /// O Cloudflare (403/503) barrou o pedido.
    Blocked,
    /// O Cloudflare pediu a verificação, que só a pessoa faz (botão Verificar).
    Verify,
    Error,
}

impl PcgwState {
    fn as_str(self) -> &'static str {
        match self {
            PcgwState::Ok => "ok",
            PcgwState::NotFound => "not_found",
            PcgwState::Blocked => "blocked",
            PcgwState::Verify => "verify",
            PcgwState::Error => "error",
        }
    }

    fn parse(s: &str) -> PcgwState {
        match s {
            "ok" => PcgwState::Ok,
            "not_found" => PcgwState::NotFound,
            "blocked" => PcgwState::Blocked,
            "verify" => PcgwState::Verify,
            _ => PcgwState::Error,
        }
    }

    /// Quanto tempo vale a resposta (segundos) antes de perguntar de novo.
    pub fn ttl_secs(self) -> i64 {
        match self {
            PcgwState::Ok => 7 * 86_400,
            PcgwState::NotFound => 3 * 86_400,
            PcgwState::Blocked => 86_400,
            // Sem prazo: abrir a seção de novo já pergunta outra vez.
            PcgwState::Verify => 0,
            PcgwState::Error => 6 * 3_600,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct PcgwRow {
    pub game_id: i64,
    /// O da última tentativa.
    pub state: PcgwState,
    pub page: String,
    /// O último bom, mesmo se a última tentativa falhou.
    pub data: Option<PcgwData>,
    pub fetched_at: i64,
    pub retry_at: i64,
}

pub struct Pcgw;

impl Pcgw {
    pub fn get(db: &Db, game_id: i64) -> Result<Option<PcgwRow>, DbError> {
        db.with(|c| {
            c.query_row(
                "SELECT state, page, data, fetched_at, retry_at FROM pcgw WHERE game_id = ?1",
                [game_id],
                |r| {
                    let data: String = r.get(2)?;
                    Ok(PcgwRow {
                        game_id,
                        state: PcgwState::parse(&r.get::<_, String>(0)?),
                        page: r.get(1)?,
                        // Dado ilegível (versão futura) some e a próxima busca o refaz.
                        data: serde_json::from_str(&data).ok(),
                        fetched_at: r.get(3)?,
                        retry_at: r.get(4)?,
                    })
                },
            )
            .optional()
        })
    }

    /// Resposta nova: troca tudo.
    pub fn put_ok(db: &Db, game_id: i64, page: &str, data: &PcgwData, now: i64) -> Result<(), DbError> {
        let json = serde_json::to_string(data).unwrap_or_default();
        db.with(|c| {
            c.execute(
                "INSERT OR REPLACE INTO pcgw (game_id, state, page, data, fetched_at, retry_at)
                 VALUES (?1, 'ok', ?2, ?3, ?4, ?5)",
                params![game_id, page, json, now, now + PcgwState::Ok.ttl_secs()],
            )
            .map(|_| ())
        })
    }

    /// Página inexistente ou falha: guarda o estado e o próximo prazo, mantendo o último dado bom.
    pub fn put_failure(db: &Db, game_id: i64, state: PcgwState, now: i64) -> Result<(), DbError> {
        db.with(|c| {
            c.execute(
                "INSERT INTO pcgw (game_id, state, retry_at) VALUES (?1, ?2, ?3)
                 ON CONFLICT(game_id) DO UPDATE SET state = ?2, retry_at = ?3",
                params![game_id, state.as_str(), now + state.ttl_secs()],
            )
            .map(|_| ())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db_with_game() -> Db {
        let db = Db::open_in_memory().unwrap();
        db.with(|c| {
            c.execute(
                "INSERT INTO games (id, source, source_id, name, install_dir, launch, added_at)
                 VALUES (1, 'steam', '620', 'Portal 2', '', '{}', 0)",
                [],
            )
        })
        .unwrap();
        db
    }

    #[test]
    fn ok_then_failure_keeps_last_good_data() {
        let db = db_with_game();
        assert_eq!(Pcgw::get(&db, 1).unwrap(), None);
        let data = PcgwData { api: vec!["dx9".into()], hdr: Tri::False, ..Default::default() };
        Pcgw::put_ok(&db, 1, "Portal 2", &data, 100).unwrap();
        let row = Pcgw::get(&db, 1).unwrap().unwrap();
        assert_eq!((row.state, row.page.as_str(), row.retry_at), (PcgwState::Ok, "Portal 2", 100 + 7 * 86_400));
        assert_eq!(row.data, Some(data.clone()));

        Pcgw::put_failure(&db, 1, PcgwState::Blocked, 200).unwrap();
        let row = Pcgw::get(&db, 1).unwrap().unwrap();
        assert_eq!((row.state, row.retry_at, row.fetched_at), (PcgwState::Blocked, 200 + 86_400, 100));
        assert_eq!((row.page.as_str(), row.data), ("Portal 2", Some(data)));
    }

    #[test]
    fn failure_without_data_and_unreadable_data() {
        let db = db_with_game();
        Pcgw::put_failure(&db, 1, PcgwState::NotFound, 5).unwrap();
        let row = Pcgw::get(&db, 1).unwrap().unwrap();
        assert_eq!((row.state, row.data, row.retry_at), (PcgwState::NotFound, None, 5 + 3 * 86_400));
        db.with(|c| c.execute("UPDATE pcgw SET data = '{\"api\":3}'", [])).unwrap();
        assert_eq!(Pcgw::get(&db, 1).unwrap().unwrap().data, None);
    }

    #[test]
    fn verify_is_stored_and_read_without_ttl() {
        let db = db_with_game();
        Pcgw::put_failure(&db, 1, PcgwState::Verify, 7).unwrap();
        let row = Pcgw::get(&db, 1).unwrap().unwrap();
        assert_eq!((row.state, row.retry_at), (PcgwState::Verify, 7));
        assert_eq!(serde_json::to_string(&row.state).unwrap(), "\"verify\"");
    }

    #[test]
    fn dx9_only_means_no_newer_direct3d() {
        let mk = |a: &[&str]| PcgwData { api: a.iter().map(|s| s.to_string()).collect(), ..Default::default() };
        assert!(mk(&["dx9"]).is_dx9_only());
        assert!(mk(&["dx9", "opengl"]).is_dx9_only());
        assert!(!mk(&["dx9", "dx11"]).is_dx9_only());
        assert!(!mk(&["dx11"]).is_dx9_only());
        assert!(!mk(&[]).is_dx9_only());
    }

    #[test]
    fn tri_parse() {
        assert_eq!(Tri::parse("true"), Tri::True);
        assert_eq!(Tri::parse(" Hackable "), Tri::Hackable);
        assert_eq!(Tri::parse("n/a"), Tri::Unknown);
        assert_eq!(Tri::parse(""), Tri::Unknown);
    }
}
