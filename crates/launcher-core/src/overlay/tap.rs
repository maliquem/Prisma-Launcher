//! Guia no overlay: segurar 1 s abre (o toque é do menu radial do Prisma); com o overlay aberto,
//! apertar de novo fecha na hora.

use std::time::Duration;

pub const HOLD: Duration = Duration::from_secs(1);

#[derive(Debug, PartialEq, Eq)]
pub enum Guide {
    None,
    /// Apertou com o overlay fechado: depois de `HOLD`, abre se `due` com este número.
    Arm(u64),
    /// Apertou com o overlay aberto: fecha.
    Close,
}

#[derive(Default)]
pub struct GuideHold {
    press: u64,
    held: bool,
}

impl GuideHold {
    /// Recebe cada mudança do Guia e se o overlay está aberto agora.
    pub fn feed(&mut self, held: bool, open: bool) -> Guide {
        if held == self.held {
            return Guide::None;
        }
        self.held = held;
        if !held {
            return Guide::None;
        }
        self.press += 1;
        if open { Guide::Close } else { Guide::Arm(self.press) }
    }

    /// A pressão `press` continua segurada (chame passado `HOLD`).
    pub fn due(&self, press: u64) -> bool {
        self.held && self.press == press
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hold_opens_tap_does_not_press_while_open_closes() {
        let mut g = GuideHold::default();
        // Toque: arma, mas solta antes do tempo.
        let Guide::Arm(tap) = g.feed(true, false) else { panic!() };
        assert_eq!(g.feed(false, false), Guide::None);
        assert!(!g.due(tap));
        // Segurou: a mesma pressão segue de pé quando o tempo passa.
        let Guide::Arm(hold) = g.feed(true, false) else { panic!() };
        assert_eq!(g.feed(true, false), Guide::None);
        assert!(g.due(hold));
        // Soltou e apertou de novo antes do fim do tempo da primeira: a primeira não vale mais.
        g.feed(false, false);
        let Guide::Arm(again) = g.feed(true, false) else { panic!() };
        assert!(!g.due(hold) && g.due(again));
        g.feed(false, true);
        // Overlay aberto: apertar fecha.
        assert_eq!(g.feed(true, true), Guide::Close);
    }
}
