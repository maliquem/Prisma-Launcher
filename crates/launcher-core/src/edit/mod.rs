//! Tela "Editar jogo" (Plano 7): o que ela lê e o que ela grava.

use serde::{Deserialize, Serialize};

/// Tempo editado: `secs` mais as sessões que começaram depois de `since`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct EditedPlaytime {
    pub secs: i64,
    pub since: i64,
}

/// Partidas editadas: `count` mais as sessões que começaram depois de `since`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct EditedSessions {
    pub count: i64,
    pub since: i64,
}

/// `AAAA-MM-DD` com mês e dia possíveis.
pub fn parse_iso_date(s: &str) -> Option<(i32, u32, u32)> {
    let b = s.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return None;
    }
    let y: i32 = s[..4].parse().ok()?;
    let m: u32 = s[5..7].parse().ok()?;
    let d: u32 = s[8..].parse().ok()?;
    let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    let max = match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return None,
    };
    (1..=max).contains(&d).then_some((y, m, d))
}
