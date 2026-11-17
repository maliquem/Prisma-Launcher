//! Overlay dentro do jogo (Plano 11): o que é do núcleo e dá para testar sem janela.

pub mod gfx;
pub mod steam_overlay;
pub mod tap;

use rusqlite::OptionalExtension;

use crate::library::{Db, DbError, Settings};

/// Chave em `settings`: lista JSON dos ids de jogos com o overlay ligado.
pub const GAMES_KEY: &str = "overlay_games";

pub fn is_on(db: &Db, game_id: i64) -> bool {
    Settings::get(db, GAMES_KEY)
        .ok()
        .flatten()
        .and_then(|v| serde_json::from_str::<Vec<i64>>(&v).ok())
        .is_some_and(|ids| ids.contains(&game_id))
}

pub fn graphics_api(db: &Db, game_id: i64) -> Result<Option<String>, DbError> {
    db.with(|c| {
        c.query_row("SELECT graphics_api FROM games WHERE id = ?1", [game_id], |r| r.get(0))
            .optional()
            .map(Option::flatten)
    })
}

pub fn set_graphics_api(db: &Db, game_id: i64, api: Option<&str>) -> Result<(), DbError> {
    db.with(|c| {
        c.execute("UPDATE games SET graphics_api = ?2 WHERE id = ?1", rusqlite::params![game_id, api])
            .map(|_| ())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn overlay_list_and_graphics_api() {
        let db = Db::open_in_memory().unwrap();
        assert!(!is_on(&db, 3));
        Settings::set(&db, GAMES_KEY, "[1,3]").unwrap();
        assert!(is_on(&db, 3));
        assert!(!is_on(&db, 2));
        db.with(|c| {
            c.execute(
                "INSERT INTO games (id, source, source_id, name, install_dir, launch, added_at)
                 VALUES (7, 'manual', 'x', 'X', '', '{}', 0)",
                [],
            )
        })
        .unwrap();
        assert_eq!(graphics_api(&db, 7).unwrap(), None);
        set_graphics_api(&db, 7, Some("dx9")).unwrap();
        assert_eq!(graphics_api(&db, 7).unwrap().as_deref(), Some("dx9"));
    }
}
