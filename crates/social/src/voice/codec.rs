//! Opus a 48 kHz mono em quadros de 20 ms, e o pacote da rede: `seq: u16 BE | payload Opus`.

use super::{FRAME, RATE, VoiceError};

pub struct Encoder(opus::Encoder);

impl Encoder {
    pub fn new(bitrate: i32) -> Result<Self, VoiceError> {
        let err = |e: opus::Error| VoiceError::Codec(e.to_string());
        let mut e = opus::Encoder::new(RATE, opus::Channels::Mono, opus::Application::Voip).map_err(err)?;
        e.set_bitrate(opus::Bitrate::Bits(bitrate)).map_err(err)?;
        e.set_inband_fec(true).map_err(err)?;
        Ok(Self(e))
    }
    /// Um quadro vira um pacote; se o Opus recusar, sai vazio (o outro lado trata como perda).
    pub fn encode(&mut self, frame: &[f32; FRAME]) -> Vec<u8> {
        self.0.encode_vec_float(frame, 1275).unwrap_or_else(|e| {
            tracing::warn!("opus encode: {e}");
            Vec::new()
        })
    }
}

pub struct Decoder(opus::Decoder);

impl Decoder {
    pub fn new() -> Result<Self, VoiceError> {
        opus::Decoder::new(RATE, opus::Channels::Mono).map(Self).map_err(|e| VoiceError::Codec(e.to_string()))
    }
    /// `None` (ou pacote vazio) usa o PLC do Opus para cobrir a falha.
    pub fn decode(&mut self, packet: Option<&[u8]>) -> [f32; FRAME] {
        let mut out = [0.0; FRAME];
        if self.0.decode_float(packet.unwrap_or(&[]), &mut out, false).is_err() {
            out = [0.0; FRAME];
        }
        out
    }
}

pub fn pack(seq: u16, payload: &[u8]) -> Vec<u8> {
    let mut v = Vec::with_capacity(payload.len() + 2);
    v.extend_from_slice(&seq.to_be_bytes());
    v.extend_from_slice(payload);
    v
}

pub fn unpack(data: &[u8]) -> Option<(u16, &[u8])> {
    (data.len() >= 2).then(|| (u16::from_be_bytes([data[0], data[1]]), &data[2..]))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codec_roundtrip_energy() {
        let mut enc = Encoder::new(32_000).unwrap();
        let mut dec = Decoder::new().unwrap();
        let mut rms = 0.0;
        for k in 0..10 {
            let mut f = [0.0; FRAME];
            for (i, s) in f.iter_mut().enumerate() {
                let t = (k * FRAME + i) as f32 / RATE as f32;
                *s = 0.5 * (2.0 * std::f32::consts::PI * 440.0 * t).sin();
            }
            let out = dec.decode(Some(&enc.encode(&f)));
            rms = (out.iter().map(|s| s * s).sum::<f32>() / FRAME as f32).sqrt();
        }
        // Seno de amplitude 0,5 tem RMS ~0,35.
        assert!(rms > 0.25 && rms < 0.45, "{rms}");
    }

    #[test]
    fn packet_roundtrip() {
        let p = pack(0xBEEF, &[1, 2, 3]);
        assert_eq!(unpack(&p), Some((0xBEEF, &[1u8, 2, 3][..])));
        assert_eq!(unpack(&[7]), None);
    }
}
