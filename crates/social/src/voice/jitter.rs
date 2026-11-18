//! Buffer de jitter por pessoa: reordena, avisa perda (para o PLC) e não cresce sem limite.

use std::collections::HashMap;

pub struct JitterBuffer {
    target: usize,
    next: Option<u16>,
    slots: HashMap<u16, Vec<u8>>,
}

impl JitterBuffer {
    pub fn new(target_ms: u32) -> Self {
        Self { target: (target_ms / 20).max(1) as usize, next: None, slots: HashMap::new() }
    }

    pub fn push(&mut self, seq: u16, payload: Vec<u8>) {
        if let Some(n) = self.next
            && (seq.wrapping_sub(n) as i16) < 0
        {
            return; // chegou tarde: o quadro já tocou (ou virou PLC)
        }
        // Ninguém tirando ainda: descarta o mais velho em vez de guardar a chamada inteira. Apagar
        // tudo deixaria menos que `target` e a primeira tirada sairia muda.
        while self.next.is_none()
            && self.slots.len() >= self.target * 4
            && let Some(&old) = self.slots.keys().min_by_key(|&&k| k.wrapping_sub(seq) as i16)
        {
            self.slots.remove(&old);
        }
        self.slots.insert(seq, payload);
        // Mais de 4x o alvo atrasado: pula o mais velho para não acumular atraso.
        while let Some(n) = self.next
            && self.slots.len() > self.target * 4
        {
            self.slots.remove(&n);
            self.next = Some(n.wrapping_add(1));
        }
    }

    /// `Some(Some(p))` toca `p`; `Some(None)` = perdido, use o PLC; `None` = enchendo (ou a pessoa parou de mandar).
    pub fn pop(&mut self) -> Option<Option<Vec<u8>>> {
        let n = match self.next {
            Some(n) => n,
            None => {
                if self.slots.len() < self.target {
                    return None;
                }
                let anchor = *self.slots.keys().next()?;
                let first = *self.slots.keys().min_by_key(|&&k| k.wrapping_sub(anchor) as i16)?;
                self.next = Some(first);
                first
            }
        };
        if self.slots.is_empty() {
            self.next = None; // silêncio (mudo ou saiu): volta a encher em vez de inventar som
            return None;
        }
        self.next = Some(n.wrapping_add(1));
        Some(self.slots.remove(&n))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn drain(j: &mut JitterBuffer) -> Vec<Option<u8>> {
        std::iter::from_fn(|| j.pop()).map(|p| p.map(|v| v[0])).collect()
    }

    #[test]
    fn jitter_reorders() {
        let mut j = JitterBuffer::new(60);
        for s in [1u16, 3, 2] {
            j.push(s, vec![s as u8]);
        }
        assert_eq!(drain(&mut j), vec![Some(1), Some(2), Some(3)]);
    }

    #[test]
    fn jitter_reports_loss() {
        let mut j = JitterBuffer::new(40);
        j.push(1, vec![1]);
        j.push(3, vec![3]);
        assert_eq!(drain(&mut j), vec![Some(1), None, Some(3)]);
    }

    #[test]
    fn jitter_wraps_seq() {
        let mut j = JitterBuffer::new(40);
        j.push(0, vec![0]);
        j.push(65535, vec![9]);
        assert_eq!(drain(&mut j), vec![Some(9), Some(0)]);
    }

    #[test]
    fn jitter_waits_while_filling_and_drops_late() {
        let mut j = JitterBuffer::new(40);
        j.push(5, vec![5]);
        assert_eq!(j.pop(), None);
        j.push(6, vec![6]);
        assert_eq!(j.pop(), Some(Some(vec![5])));
        j.push(4, vec![4]); // tarde
        assert_eq!(drain(&mut j), vec![Some(6)]);
    }

    #[test]
    fn jitter_caps_latency() {
        let mut j = JitterBuffer::new(20);
        j.push(0, vec![0]);
        assert!(j.pop().is_some());
        for s in 1..=20u16 {
            j.push(s, vec![s as u8]);
        }
        assert!(j.slots.len() <= 4);
    }

    #[test]
    fn jitter_caps_without_pop() {
        let mut j = JitterBuffer::new(20);
        for s in 0..1000u16 {
            j.push(s, vec![0]);
        }
        assert!(j.slots.len() <= 4);
    }
}
