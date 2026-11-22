//! Correspondência de nomes entre a biblioteca e os provedores.

use super::Candidate;

/// Minúsculas, sem `™ ® ©`, pontuação trocada por espaço e espaços juntados.
pub fn normalize(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .filter(|c| !matches!(c, '™' | '®' | '©'))
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect();
    cleaned
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn score(a: &str, b: &str) -> f32 {
    let (a, b) = (normalize(a), normalize(b));
    if a == b {
        1.0
    } else {
        strsim::jaro_winkler(&a, &b) as f32
    }
}

const APPLY_MIN: f32 = 0.95;
const RUNNER_UP_MAX: f32 = 0.90;
const CONFIRM_MIN: f32 = 0.60;
const CONFIRM_MAX: usize = 8;

#[derive(Clone, Debug, PartialEq)]
pub enum Decision {
    Apply(Candidate),
    Confirm(Vec<Candidate>),
    Nothing,
}

pub fn decide(mut cands: Vec<Candidate>) -> Decision {
    cands.sort_by(|a, b| b.confidence.total_cmp(&a.confidence));
    let Some(best) = cands.first() else {
        return Decision::Nothing;
    };
    let runner_up = cands.get(1).map(|c| c.confidence);
    // Só o nome igual chega a 1,0 (no IGDB, com a plataforma do jogo conhecida, também a plataforma):
    // um único exato vence mesmo com outro acima de 0,90; dois exatos (um remaster) seguem em dúvida.
    let single_exact = cands.iter().filter(|c| c.confidence >= 1.0).count() == 1;
    if single_exact || (best.confidence >= APPLY_MIN && runner_up.is_none_or(|s| s < RUNNER_UP_MAX)) {
        return Decision::Apply(cands.swap_remove(0));
    }
    cands.retain(|c| c.confidence >= CONFIRM_MIN);
    cands.truncate(CONFIRM_MAX);
    if cands.is_empty() {
        Decision::Nothing
    } else {
        Decision::Confirm(cands)
    }
}

/// Cruzamento com o IGDB (jogo de emulador): vale o candidato com o nome normalizado igual ao que o
/// IGDB achou; mais de um, o do mesmo ano. Sem nenhum, ou ainda empatado, a pessoa decide.
pub fn decide_cross(cands: Vec<Candidate>, name: &str, year: Option<i32>) -> Decision {
    let want = normalize(name);
    let mut same: Vec<Candidate> = cands.into_iter().filter(|c| normalize(&c.name) == want).collect();
    if same.len() > 1 {
        let by_year: Vec<usize> = (0..same.len()).filter(|&i| year.is_some() && same[i].year == year).collect();
        return match by_year[..] {
            [i] => Decision::Apply(same.swap_remove(i)),
            _ => Decision::Confirm(same),
        };
    }
    same.pop().map_or(Decision::Nothing, Decision::Apply)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::metadata::Candidate;

    fn cand(confidence: f32) -> Candidate {
        Candidate {
            provider: "igdb",
            provider_id: format!("{confidence}"),
            name: "x".into(),
            year: None,
            cover_url: None,
            confidence,
        }
    }

    #[test]
    fn normalize_strips_marks() {
        assert_eq!(
            normalize("Halo: The Master Chief Collection™"),
            "halo the master chief collection"
        );
    }

    #[test]
    fn decide_applies_clear_winner() {
        assert!(
            matches!(decide(vec![cand(0.70), cand(0.97)]), Decision::Apply(c) if c.confidence == 0.97)
        );
    }

    #[test]
    fn decide_asks_when_two_are_close() {
        match decide(vec![cand(0.93), cand(0.97)]) {
            Decision::Confirm(v) => {
                assert_eq!(
                    v.iter().map(|c| c.confidence).collect::<Vec<_>>(),
                    vec![0.97, 0.93]
                );
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn decide_nothing_below_threshold() {
        assert!(matches!(decide(vec![cand(0.4)]), Decision::Nothing));
        assert!(matches!(decide(vec![]), Decision::Nothing));
    }

    #[test]
    fn decide_single_exact_applies_and_confirm_is_capped() {
        assert!(matches!(decide(vec![cand(1.0)]), Decision::Apply(_)));
        let many: Vec<_> = (0..12).map(|i| cand(0.61 + i as f32 * 0.01)).collect();
        match decide(many) {
            Decision::Confirm(v) => assert_eq!(v.len(), 8),
            other => panic!("{other:?}"),
        }
    }

    fn named(id: &str, name: &str, year: Option<i32>, confidence: f32) -> Candidate {
        Candidate { provider_id: id.into(), name: name.into(), year, ..cand(confidence) }
    }

    /// Tales of the Abyss: o de PS2 (2005, exato) vence o de 3DS (2011, 0,9) sem perguntar.
    #[test]
    fn decide_applies_the_single_exact_over_a_close_runner_up() {
        let ps2 = named("ps2", "Tales of the Abyss", Some(2005), 1.0);
        let ds = named("3ds", "Tales of the Abyss", Some(2011), 0.9);
        assert!(matches!(decide(vec![ds, ps2]), Decision::Apply(c) if c.provider_id == "ps2"));
    }

    #[test]
    fn decide_two_exact_stay_in_doubt() {
        let a = named("a", "Tales of the Abyss", Some(2005), 1.0);
        let b = named("b", "Tales of the Abyss", Some(2006), 1.0);
        assert!(matches!(decide(vec![a, b]), Decision::Confirm(v) if v.len() == 2));
    }

    #[test]
    fn decide_cross_takes_the_same_name_and_breaks_ties_by_year() {
        let abyss = |id: &str, year| named(id, "Tales of the Abyss", year, 0.5);
        let other = named("x", "Tales of the Abyss 2", Some(2005), 0.9);
        let one = decide_cross(vec![other.clone(), abyss("a", Some(2011))], "Tales of the Abyss™", Some(2005));
        assert!(matches!(one, Decision::Apply(c) if c.provider_id == "a"));
        let two = decide_cross(vec![abyss("a", Some(2011)), abyss("b", Some(2005))], "Tales of the Abyss", Some(2005));
        assert!(matches!(two, Decision::Apply(c) if c.provider_id == "b"));
        let tie = decide_cross(vec![abyss("a", Some(2011)), abyss("b", Some(2011))], "Tales of the Abyss", Some(2005));
        assert!(matches!(tie, Decision::Confirm(v) if v.len() == 2));
        assert_eq!(decide_cross(vec![other], "Tales of the Abyss", Some(2005)), Decision::Nothing);
    }

    #[test]
    fn score_equal_after_normalizing_is_one() {
        assert_eq!(score("Hades™", "hades"), 1.0);
        assert!(score("Hades", "Hades II") < 1.0);
    }
}
