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
    if best.confidence >= APPLY_MIN && runner_up.is_none_or(|s| s < RUNNER_UP_MAX) {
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

    #[test]
    fn score_equal_after_normalizing_is_one() {
        assert_eq!(score("Hades™", "hades"), 1.0);
        assert!(score("Hades", "Hades II") < 1.0);
    }
}
