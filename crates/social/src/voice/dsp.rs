//! Processamento antes de codificar (eco, ruído, ganho). O `webrtc-audio-processing` não compila com o MSVC
//! (Task 1 do Plano 10B), então só existe o `NoDsp`: a interface pede fone de ouvido.

pub trait Dsp: Send {
    /// Limpa o quadro do microfone no lugar.
    fn capture(&mut self, frame: &mut [f32]);
    /// O que vai tocar na saída (a referência do cancelamento de eco).
    fn render(&mut self, frame: &[f32]);
}

pub struct NoDsp;

impl Dsp for NoDsp {
    fn capture(&mut self, _frame: &mut [f32]) {}
    fn render(&mut self, _frame: &[f32]) {}
}

/// Sem cancelamento de eco compilado: a tela de voz mostra "Use fone de ouvido".
pub fn has_echo_cancel() -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_dsp_is_passthrough() {
        let mut f = [0.3f32; 960];
        let mut d = NoDsp;
        d.render(&[0.9; 960]);
        d.capture(&mut f);
        assert_eq!(f, [0.3; 960]);
        assert!(!has_echo_cancel());
    }
}
