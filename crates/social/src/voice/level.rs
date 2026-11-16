//! Nível de voz para o anel: RMS em dB, de -60 a 0 dB mapeado para 0..1.

pub fn level(frame: &[f32]) -> f32 {
    if frame.is_empty() {
        return 0.0;
    }
    let rms = (frame.iter().map(|s| s * s).sum::<f32>() / frame.len() as f32).sqrt();
    if rms <= 0.0 {
        return 0.0;
    }
    ((20.0 * rms.log10() + 60.0) / 60.0).clamp(0.0, 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn level_silence_is_zero() {
        assert_eq!(level(&[0.0; 960]), 0.0);
        assert_eq!(level(&[0.0001; 960]), 0.0); // -80 dB
    }

    #[test]
    fn level_full_scale_is_one() {
        assert_eq!(level(&[1.0; 960]), 1.0);
        assert!((level(&[0.031_622_8; 960]) - 0.5).abs() < 0.01); // -30 dB
    }
}
