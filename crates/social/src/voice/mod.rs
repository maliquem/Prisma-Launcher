//! Voz em malha: captura, Opus, jitter e mistura. Sem cancelamento de eco nesta versão (ver `dsp`).

/// 48 kHz mono, quadros de 20 ms.
pub const RATE: u32 = 48_000;
pub const FRAME: usize = 960;

pub mod call;
pub mod codec;
pub mod device;
pub mod dsp;
pub mod jitter;
pub mod level;
pub mod session;
pub use device::VoiceError;

#[cfg(test)]
mod smoke {
    use super::*;

    #[test]
    fn opus_encodes_and_decodes_silence() {
        let mut enc = opus::Encoder::new(RATE, opus::Channels::Mono, opus::Application::Voip).unwrap();
        let mut dec = opus::Decoder::new(RATE, opus::Channels::Mono).unwrap();
        let pkt = enc.encode_vec_float(&[0.0; FRAME], 400).unwrap();
        let mut out = [1.0f32; FRAME];
        assert_eq!(dec.decode_float(&pkt, &mut out, false).unwrap(), FRAME);
        assert!(out.iter().all(|s| s.abs() < 1e-3));
    }
}
