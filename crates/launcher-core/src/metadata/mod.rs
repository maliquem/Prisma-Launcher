//! Metadados: interface dos provedores, correspondência por nome e armazenamento.

mod http;
mod igdb;
mod matching;
mod order;
mod pcgamingwiki;
mod queue;
mod steam_local;
mod steamgriddb;
mod store_gog;
mod store_steam;
mod xbox_local;

use std::collections::HashMap;

use async_trait::async_trait;
use rusqlite::params;
use serde::{Deserialize, Serialize};

use crate::library::{Db, DbError, Game, Games};

pub use http::{Http, form_encode};
pub use igdb::{DEFAULT_API_URL as IGDB_API_URL, DEFAULT_TOKEN_URL as IGDB_TOKEN_URL, Igdb, ProxyUrl};
pub use matching::{Decision, decide, decide_cross, normalize, score};
pub use order::{ART_KEY as ORDER_ART_KEY, OrderKind, SourceOrder, SourceOrders, TEXT_KEY as ORDER_TEXT_KEY};
pub use pcgamingwiki::{
    DEFAULT_BASE_URL as PCGW_BASE_URL, Found as PcgwFound, PcgwClient, PcgwError, PcgwFetch, eligible as pcgw_eligible,
    page_reply as pcgw_page_reply,
};
pub use queue::{MetadataQueue, QueueEntry, QueueError, QueueResult, QueueSnapshot, SCOPE_KEY, ScopeCounts, scope_counts};
pub use steam_local::SteamLocalArt;
pub use steamgriddb::{ArtCandidate, DEFAULT_BASE_URL as STEAMGRIDDB_BASE_URL, SteamGridDb};
pub use store_gog::{DEFAULT_BASE_URL as GOG_BASE_URL, GogStore};
pub use store_steam::{DEFAULT_BASE_URL as STEAM_STORE_BASE_URL, SteamStore, community_score};
pub use xbox_local::XboxLocalArt;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Field {
    /// Título da fonte: o nome do jogo no launcher (a edição à mão vale mais).
    Name,
    Description,
    Genres,
    ReleaseDate,
    Developer,
    Publisher,
    /// Plataformas, a do primeiro lançamento na frente ("PS1, PC").
    Platforms,
    /// Nota da crítica (0 a 100) e de onde veio (`metacritic` ou `igdb`).
    CriticScore,
    CriticSource,
    /// % de avaliações positivas na Steam (0 a 100).
    CommunityScore,
    Series,
    AgeRating,
    /// Recursos ("Conquistas", "Nuvem"), separados por vírgula.
    Features,
    /// Links em JSON: `[{"name": ..., "url": ...}]`.
    Links,
}

impl Field {
    pub fn as_str(self) -> &'static str {
        match self {
            Field::Name => "name",
            Field::Description => "description",
            Field::Genres => "genres",
            Field::ReleaseDate => "release_date",
            Field::Developer => "developer",
            Field::Publisher => "publisher",
            Field::Platforms => "platforms",
            Field::CriticScore => "critic_score",
            Field::CriticSource => "critic_source",
            Field::CommunityScore => "community_score",
            Field::Series => "series",
            Field::AgeRating => "age_rating",
            Field::Features => "features",
            Field::Links => "links",
        }
    }

    pub fn parse(s: &str) -> Option<Field> {
        Some(match s {
            "name" => Field::Name,
            "description" => Field::Description,
            "genres" => Field::Genres,
            "release_date" => Field::ReleaseDate,
            "developer" => Field::Developer,
            "publisher" => Field::Publisher,
            "platforms" => Field::Platforms,
            "critic_score" => Field::CriticScore,
            "critic_source" => Field::CriticSource,
            "community_score" => Field::CommunityScore,
            "series" => Field::Series,
            "age_rating" => Field::AgeRating,
            "features" => Field::Features,
            "links" => Field::Links,
            _ => return None,
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ArtKind {
    Cover,
    Background,
    Logo,
    Icon,
    /// Banner horizontal (SteamGridDB 460×215), para os cartões largos da tela cheia.
    Banner,
}

impl ArtKind {
    /// Todos os tipos, na ordem em que a fila tenta completar.
    pub const ALL: [ArtKind; 5] = [
        ArtKind::Cover,
        ArtKind::Background,
        ArtKind::Logo,
        ArtKind::Icon,
        ArtKind::Banner,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            ArtKind::Cover => "cover",
            ArtKind::Background => "background",
            ArtKind::Logo => "logo",
            ArtKind::Icon => "icon",
            ArtKind::Banner => "banner",
        }
    }

    pub fn parse(s: &str) -> Option<ArtKind> {
        Some(match s {
            "cover" => ArtKind::Cover,
            "background" => ArtKind::Background,
            "logo" => ArtKind::Logo,
            "icon" => ArtKind::Icon,
            "banner" => ArtKind::Banner,
            _ => return None,
        })
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Candidate {
    pub provider: &'static str,
    pub provider_id: String,
    pub name: String,
    pub year: Option<i32>,
    pub cover_url: Option<String>,
    pub confidence: f32,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Fetched {
    pub text: Vec<(Field, String)>,
    /// URL ou caminho local.
    pub art: Vec<(ArtKind, String)>,
    /// URLs de capturas oficiais, em ordem de exibição (no máximo [`MAX_SCREENSHOTS`]).
    pub screenshots: Vec<String>,
}

/// Quantas capturas oficiais cada provedor entrega no máximo.
pub const MAX_SCREENSHOTS: usize = 12;

#[derive(Debug, thiserror::Error)]
pub enum ProviderError {
    #[error("no credentials")]
    NoCredentials,
    #[error("rate limited")]
    RateLimited { retry_after: Option<u64> },
    #[error("http status {0}")]
    Http(u16),
    #[error("network: {0}")]
    Network(String),
    #[error("parse: {0}")]
    Parse(String),
}

#[async_trait]
pub trait MetadataProvider: Send + Sync {
    fn name(&self) -> &'static str;
    fn fields(&self) -> &'static [Field];
    fn art(&self) -> &'static [ArtKind];
    async fn find(&self, game: &Game) -> Result<Vec<Candidate>, ProviderError>;
    async fn fetch(&self, c: &Candidate) -> Result<Fetched, ProviderError>;
}

/// Campos de texto que a tela de edição sobrescreve.
const EDITABLE_TEXT: [Field; 5] = [
    Field::Description,
    Field::ReleaseDate,
    Field::Genres,
    Field::Developer,
    Field::Publisher,
];

pub struct MetadataStore;

impl MetadataStore {
    /// Apaga todo o texto baixado dos provedores (`metadata`). As edições do usuário ficam em
    /// `game_overrides` e `game_terms`, que não são tocados. Devolve quantas linhas saíram.
    pub fn clear_text(db: &Db) -> Result<usize, DbError> {
        db.with(|c| c.execute("DELETE FROM metadata", []))
    }

    pub fn save_text(
        db: &Db,
        game_id: i64,
        provider: &str,
        fields: &[(Field, String)],
        now: i64,
    ) -> Result<(), DbError> {
        db.with(|c| {
            let tx = c.unchecked_transaction()?;
            for (field, value) in fields {
                tx.execute(
                    "INSERT INTO metadata (game_id, field, provider, value, fetched_at)
                     VALUES (?1, ?2, ?3, ?4, ?5)
                     ON CONFLICT(game_id, field, provider)
                     DO UPDATE SET value = excluded.value, fetched_at = excluded.fetched_at",
                    params![game_id, field.as_str(), provider, value, now],
                )?;
            }
            tx.commit()
        })
    }

    /// O texto de cada campo com as edições aplicadas (descrição, data e as listas
    /// `terms.<campo>`). Um campo de lista editado e vazio some.
    pub fn text(db: &Db, game_id: i64) -> Result<HashMap<Field, String>, DbError> {
        let mut text = Self::source_text(db, game_id)?;
        for field in EDITABLE_TEXT {
            if let Some(edited) = Self::edited_values(db, field, Some(game_id))?.remove(&game_id) {
                match edited {
                    Some(v) => text.insert(field, v),
                    None => text.remove(&field),
                };
            }
        }
        Ok(text)
    }

    /// Valor editado de um campo de texto em cada jogo editado (ou só em `game_id`): `None` é
    /// lista editada vazia.
    pub fn edited_values(
        db: &Db,
        field: Field,
        game_id: Option<i64>,
    ) -> Result<HashMap<i64, Option<String>>, DbError> {
        let sql = match field {
            Field::Description | Field::ReleaseDate => {
                "SELECT o.game_id, o.value FROM game_overrides o WHERE o.key = ?1"
            }
            Field::Genres | Field::Developer | Field::Publisher => {
                "SELECT o.game_id, (SELECT group_concat(name, ', ') FROM (
                     SELECT t.name FROM game_terms gt JOIN terms t ON t.id = gt.term_id
                     WHERE gt.game_id = o.game_id AND gt.field = substr(?1, 7) ORDER BY gt.ord))
                 FROM game_overrides o WHERE o.key = ?1"
            }
            _ => return Ok(HashMap::new()),
        };
        let key = match field {
            Field::Description => "description",
            Field::ReleaseDate => "release_date",
            Field::Genres => "terms.genres",
            Field::Developer => "terms.developers",
            Field::Publisher => "terms.publishers",
            _ => unreachable!(),
        };
        let row = |r: &rusqlite::Row| Ok((r.get(0)?, r.get(1)?));
        db.with(|c| match game_id {
            // Um jogo só: a chave primária (game_id, key) evita varrer a tabela.
            Some(id) => c
                .prepare(&format!("{sql} AND o.game_id = ?2"))?
                .query_map(rusqlite::params![key, id], row)?
                .collect(),
            None => c.prepare(sql)?.query_map([key], row)?.collect(),
        })
    }

    /// O texto dos provedores, sem edição (o "valor da fonte" da tela de edição). Um valor por
    /// campo, do provedor preferido: o do override `pref.text`, depois a ordem global de texto
    /// (`metadata.order.text`) e por fim os demais em ordem alfabética.
    pub fn source_text(db: &Db, game_id: i64) -> Result<HashMap<Field, String>, DbError> {
        let preferred = Games::overrides(db, game_id)?.remove("pref.text");
        let order = SourceOrder::load(db, OrderKind::Text)?;
        let rows: Vec<(String, String, String)> = db.with(|c| {
            c.prepare("SELECT field, provider, value FROM metadata WHERE game_id = ?1")?
                .query_map([game_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
                .collect()
        })?;
        let mut best: HashMap<Field, (usize, String, String)> = HashMap::new();
        for (field, provider, value) in rows {
            let Some(field) = Field::parse(&field) else {
                continue;
            };
            let key = (field_rank(&order, field, preferred.as_deref(), &provider), provider);
            let better = best
                .get(&field)
                .is_none_or(|(r, p, _)| key < (*r, p.clone()));
            if better {
                best.insert(field, (key.0, key.1, value));
            }
        }
        Ok(best.into_iter().map(|(f, (_, _, v))| (f, v)).collect())
    }

    /// O valor de `field` de cada jogo, do provedor que `text` escolheria, com as edições
    /// aplicadas. Uma consulta para a biblioteca toda.
    pub fn values_by_game(db: &Db, field: Field) -> Result<HashMap<i64, String>, DbError> {
        let mut values = Self::source_values_by_game(db, field, None)?;
        for (id, edited) in Self::edited_values(db, field, None)? {
            match edited {
                Some(v) => values.insert(id, v),
                None => values.remove(&id),
            };
        }
        Ok(values)
    }

    /// O título da fonte de cada jogo (só de `game_id`, se vier), do provedor que `text` escolheria.
    /// A edição à mão do nome não entra aqui: quem lê o jogo a põe por cima.
    pub fn names(db: &Db, game_id: Option<i64>) -> Result<HashMap<i64, String>, DbError> {
        Self::source_values_by_game(db, Field::Name, game_id)
    }

    fn source_values_by_game(db: &Db, field: Field, game_id: Option<i64>) -> Result<HashMap<i64, String>, DbError> {
        let order = SourceOrder::load(db, OrderKind::Text)?;
        let rows: Vec<(i64, String, String, Option<String>)> = db.with(|c| {
            c.prepare(
                "SELECT m.game_id, m.provider, m.value, o.value FROM metadata m
                 LEFT JOIN game_overrides o ON o.game_id = m.game_id AND o.key = 'pref.text'
                 WHERE m.field = ?1 AND (?2 IS NULL OR m.game_id = ?2)",
            )?
            .query_map(params![field.as_str(), game_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))?
            .collect()
        })?;
        let mut best: HashMap<i64, ((usize, String), String)> = HashMap::new();
        for (id, provider, value, preferred) in rows {
            let key = (field_rank(&order, field, preferred.as_deref(), &provider), provider);
            if best.get(&id).is_none_or(|(k, _)| key < *k) {
                best.insert(id, (key, value));
            }
        }
        Ok(best.into_iter().map(|(id, (_, v))| (id, v)).collect())
    }

    /// Os gêneros de cada jogo, do provedor que `text` escolheria, separados por vírgula
    /// ou ponto e vírgula.
    pub fn genres_by_game(db: &Db) -> Result<HashMap<i64, Vec<String>>, DbError> {
        Ok(Self::values_by_game(db, Field::Genres)?
            .into_iter()
            .map(|(id, v)| {
                let list = v
                    .split([',', ';'])
                    .map(str::trim)
                    .filter(|g| !g.is_empty())
                    .map(String::from)
                    .collect();
                (id, list)
            })
            .collect())
    }
}

/// Como `text_rank`, mas a nota da crítica da Steam (Metacritic) vence a do IGDB, que é só
/// reserva.
fn field_rank(order: &SourceOrder, field: Field, preferred: Option<&str>, provider: &str) -> usize {
    let critic = matches!(field, Field::CriticScore | Field::CriticSource);
    if critic && provider == "steam" { 0 } else { text_rank(order, preferred, provider) + 1 }
}

/// Ordem dos provedores de texto: o preferido do jogo, depois a ordem global, depois o resto.
fn text_rank(order: &SourceOrder, preferred: Option<&str>, provider: &str) -> usize {
    if preferred == Some(provider) { 0 } else { order.rank(provider) + 1 }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clock::FakeClock;
    use crate::library::{Db, Games, Settings};
    use crate::sources::{ImportedGame, LaunchSpec, SourceId};

    fn db_with_game() -> (Db, i64) {
        let db = Db::open_in_memory().unwrap();
        let g = ImportedGame {
            source: SourceId::Steam,
            source_id: "1".into(),
            name: "Halo".into(),
            install_dir: "C:/Halo".into(),
            launch: LaunchSpec::Uri {
                uri: "steam://run/1".into(),
            },
        };
        Games::reconcile(&db, &FakeClock::new(1), SourceId::Steam, &[g]).unwrap();
        let id = Games::list(&db).unwrap()[0].id;
        (db, id)
    }

    fn desc(s: &str) -> Vec<(Field, String)> {
        vec![(Field::Description, s.to_string())]
    }

    #[test]
    fn text_prefers_igdb_then_store() {
        let (db, id) = db_with_game();
        MetadataStore::save_text(&db, id, "steam", &desc("da steam"), 10).unwrap();
        MetadataStore::save_text(&db, id, "igdb", &desc("do igdb"), 10).unwrap();
        assert_eq!(
            MetadataStore::text(&db, id).unwrap()[&Field::Description],
            "do igdb"
        );

        Games::set_override(&db, id, "pref.text", Some("steam")).unwrap();
        assert_eq!(
            MetadataStore::text(&db, id).unwrap()[&Field::Description],
            "da steam"
        );
    }

    /// A ordem global muda o vencedor; o preferido do jogo ainda vem antes; fonte desligada fica
    /// de reserva (o que já estava gravado não some).
    #[test]
    fn global_text_order_applies_to_every_reader() {
        let (db, id) = db_with_game();
        MetadataStore::save_text(&db, id, "steam", &desc("da steam"), 10).unwrap();
        MetadataStore::save_text(&db, id, "igdb", &desc("do igdb"), 10).unwrap();
        let get = |db: &Db| MetadataStore::text(db, id).unwrap()[&Field::Description].clone();
        let by_game = |db: &Db| MetadataStore::values_by_game(db, Field::Description).unwrap()[&id].clone();

        Settings::set(&db, ORDER_TEXT_KEY, "steam,igdb,gog").unwrap();
        assert_eq!((get(&db).as_str(), by_game(&db).as_str()), ("da steam", "da steam"));

        Settings::set(&db, ORDER_TEXT_KEY, "-igdb,steam,gog").unwrap();
        assert_eq!(get(&db), "da steam", "o IGDB desligado fica de reserva");
        Settings::set(&db, ORDER_TEXT_KEY, "-steam,igdb,gog").unwrap();
        assert_eq!(get(&db), "do igdb");
        Games::set_override(&db, id, "pref.text", Some("steam")).unwrap();
        assert_eq!(get(&db), "da steam", "o preferido do jogo vence");
    }

    #[test]
    fn genres_by_game_splits_and_follows_preference() {
        let (db, id) = db_with_game();
        let genres = |v: &str| vec![(Field::Genres, v.to_string())];
        MetadataStore::save_text(&db, id, "steam", &genres("Ação; RPG"), 10).unwrap();
        MetadataStore::save_text(&db, id, "igdb", &genres("Shooter, Adventure ,"), 10).unwrap();
        assert_eq!(
            MetadataStore::genres_by_game(&db).unwrap()[&id],
            ["Shooter", "Adventure"]
        );
        Games::set_override(&db, id, "pref.text", Some("steam")).unwrap();
        assert_eq!(MetadataStore::genres_by_game(&db).unwrap()[&id], ["Ação", "RPG"]);
    }

    #[test]
    fn text_falls_back_to_any_provider() {
        let (db, id) = db_with_game();
        MetadataStore::save_text(&db, id, "gog", &desc("da gog"), 10).unwrap();
        assert_eq!(
            MetadataStore::text(&db, id).unwrap()[&Field::Description],
            "da gog"
        );
    }

    #[test]
    fn critic_score_prefers_steam_over_igdb() {
        let (db, id) = db_with_game();
        let critic = |n: &str| vec![(Field::CriticScore, n.to_string())];
        MetadataStore::save_text(&db, id, "igdb", &critic("90"), 10).unwrap();
        MetadataStore::save_text(&db, id, "steam", &critic("95"), 10).unwrap();
        assert_eq!(MetadataStore::text(&db, id).unwrap()[&Field::CriticScore], "95");
        // A descrição continua com o IGDB na frente.
        MetadataStore::save_text(&db, id, "steam", &desc("da steam"), 10).unwrap();
        MetadataStore::save_text(&db, id, "igdb", &desc("do igdb"), 10).unwrap();
        assert_eq!(MetadataStore::text(&db, id).unwrap()[&Field::Description], "do igdb");
    }

    #[test]
    fn save_text_upserts() {
        let (db, id) = db_with_game();
        MetadataStore::save_text(&db, id, "igdb", &desc("velha"), 10).unwrap();
        MetadataStore::save_text(&db, id, "igdb", &desc("nova"), 20).unwrap();
        assert_eq!(
            MetadataStore::text(&db, id).unwrap()[&Field::Description],
            "nova"
        );
    }

    #[test]
    fn field_strings_are_snake_case() {
        assert_eq!(Field::ReleaseDate.as_str(), "release_date");
        assert_eq!(Field::parse("release_date"), Some(Field::ReleaseDate));
        assert_eq!(
            serde_json::to_string(&Field::ReleaseDate).unwrap(),
            "\"release_date\""
        );
    }
}
