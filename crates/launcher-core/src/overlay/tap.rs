//! Toque no Guia: apertar e soltar em menos de 400 ms (o mesmo tempo do "segurar" do radial do
//! Prisma). Segurar fica para o Prisma e para a tela cheia.

use std::time::{Duration, Instant};

pub const TAP_MAX: Duration = Duration::from_millis(400);

#[derive(Default)]
pub struct TapDetector {
    down_at: Option<Instant>,
}

impl TapDetector {
    /// Recebe cada mudança do Guia; verdadeiro quando a soltura fecha um toque.
    pub fn feed(&mut self, held: bool, now: Instant) -> bool {
        if held {
            self.down_at = Some(now);
            return false;
        }
        self.down_at
            .take()
            .is_some_and(|t| now.saturating_duration_since(t) < TAP_MAX)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tap_short_press_only() {
        let t0 = Instant::now();
        let mut d = TapDetector::default();
        assert!(!d.feed(true, t0));
        assert!(d.feed(false, t0 + Duration::from_millis(150)));
        // Segurar não conta.
        assert!(!d.feed(true, t0 + Duration::from_secs(1)));
        assert!(!d.feed(false, t0 + Duration::from_millis(1400)));
        // Soltar sem ter apertado não conta.
        assert!(!d.feed(false, t0 + Duration::from_secs(2)));
    }
}
