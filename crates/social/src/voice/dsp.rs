//! Processamento antes de codificar (cancelamento de eco AEC3 e supressão de ruído via `sonora` em Rust puro).

use std::collections::VecDeque;
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::{Arc, Mutex};

use sonora::config::{EchoCanceller, HighPassFilter, NoiseSuppression, NoiseSuppressionLevel};
use sonora::{AudioProcessing, Config, StreamConfig};

/// Blocos de 10 ms a 48 kHz mono (tamanho exigido pelo pipeline WebRTC).
const CHUNK: usize = 480;
/// Cap de atraso da fila de referência (~250 ms) quando a captura ainda não abriu ou está lenta.
const MAX_RENDER_SAMPLES: usize = CHUNK * 25;

const BIT_NS: u8 = 1 << 0;
const BIT_AEC: u8 = 1 << 1;

pub trait Dsp: Send {
    /// Limpa o quadro do microfone no lugar.
    fn capture(&mut self, frame: &mut [f32]);
    /// O que vai tocar na saída (a referência do cancelamento de eco).
    fn render(&mut self, frame: &[f32]);
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DspConfig {
    pub ns: bool,
    pub aec: bool,
}

impl Default for DspConfig {
    fn default() -> Self {
        Self { ns: true, aec: true }
    }
}

impl DspConfig {
    pub fn bits(self) -> u8 {
        u8::from(self.ns) * BIT_NS | u8::from(self.aec) * BIT_AEC
    }

    pub fn from_bits(bits: u8) -> Self {
        Self { ns: bits & BIT_NS != 0, aec: bits & BIT_AEC != 0 }
    }

    fn to_sonora(self) -> Config {
        Config {
            high_pass_filter: (self.ns || self.aec).then(HighPassFilter::default),
            echo_canceller: self.aec.then(EchoCanceller::default),
            noise_suppression: self.ns.then(|| NoiseSuppression {
                level: NoiseSuppressionLevel::Moderate,
                analyze_linear_aec_output_when_available: self.aec,
            }),
            ..Default::default()
        }
    }
}

pub struct NoDsp;

impl Dsp for NoDsp {
    fn capture(&mut self, _frame: &mut [f32]) {}
    fn render(&mut self, _frame: &[f32]) {}
}

struct RenderQueue {
    samples: Mutex<VecDeque<f32>>,
    bits: Arc<AtomicU8>,
}

/// Referência de reprodução compartilhada entre a thread de saída e a de captura.
#[derive(Clone)]
pub struct RenderDsp(Arc<RenderQueue>);

impl RenderDsp {
    pub fn render(&self, frame: &[f32]) {
        if frame.is_empty() || (self.0.bits.load(Ordering::Relaxed) & BIT_AEC == 0) {
            return;
        }
        let mut q = self.0.samples.lock().unwrap_or_else(|e| e.into_inner());
        let drop_n = (q.len() + frame.len()).saturating_sub(MAX_RENDER_SAMPLES).min(q.len());
        if drop_n > 0 {
            q.drain(..drop_n);
        }
        if frame.len() >= MAX_RENDER_SAMPLES {
            q.extend(&frame[frame.len() - MAX_RENDER_SAMPLES..]);
        } else {
            q.extend(frame);
        }
    }
}

/// Pipeline WebRTC (AEC3 + NS) compartilhando `bits` para ligar/desligar opções durante a chamada.
pub struct VoiceDsp {
    apm: AudioProcessing,
    applied: u8,
    bits: Arc<AtomicU8>,
    queue: Arc<RenderQueue>,
    cap_out: [f32; CHUNK],
    ren_in: [f32; CHUNK],
    ren_out: [f32; CHUNK],
    frame_out: [f32; super::FRAME],
}

impl VoiceDsp {
    pub fn new(cfg: DspConfig) -> Self {
        let bits = Arc::new(AtomicU8::new(cfg.bits()));
        Self::pair(bits).0
    }

    pub fn pair(bits: Arc<AtomicU8>) -> (Self, RenderDsp) {
        let initial = bits.load(Ordering::Relaxed);
        let stream = StreamConfig::new(super::RATE, 1);
        let apm = AudioProcessing::builder()
            .config(DspConfig::from_bits(initial).to_sonora())
            .capture_config(stream)
            .render_config(stream)
            .build();
        let queue = Arc::new(RenderQueue {
            samples: Mutex::new(VecDeque::with_capacity(MAX_RENDER_SAMPLES)),
            bits: bits.clone(),
        });
        let cap = Self {
            apm,
            applied: initial,
            bits,
            queue: queue.clone(),
            cap_out: [0.0; CHUNK],
            ren_in: [0.0; CHUNK],
            ren_out: [0.0; CHUNK],
            frame_out: [0.0; super::FRAME],
        };
        (cap, RenderDsp(queue))
    }

    fn run_capture(&mut self, frame: &[f32]) -> bool {
        let want = self.sync_config();
        if want == 0 || frame.len() != super::FRAME {
            return false;
        }
        let aec = want & BIT_AEC != 0;
        if aec {
            self.drain_render_surplus(frame.len());
        }
        for (in_sub, out_sub) in frame.chunks_exact(CHUNK).zip(self.frame_out.chunks_exact_mut(CHUNK)) {
            if aec && pop_chunk(&self.queue, &mut self.ren_in) {
                let _ = self.apm.process_render_f32(&[&self.ren_in], &mut [&mut self.ren_out]);
            }
            if aec {
                let _ = self.apm.set_stream_delay_ms(0);
            }
            let _ = self.apm.process_capture_f32(&[in_sub], &mut [&mut self.cap_out]);
            out_sub.copy_from_slice(&self.cap_out);
        }
        true
    }

    /// Processa um quadro imutável de `FRAME` amostras sem alocar e devolve o slice processado.
    pub fn process<'a>(&'a mut self, frame: &'a [f32]) -> &'a [f32] {
        if self.run_capture(frame) { &self.frame_out } else { frame }
    }

    fn sync_config(&mut self) -> u8 {
        let want = self.bits.load(Ordering::Relaxed);
        if want != self.applied {
            self.apm.apply_config(DspConfig::from_bits(want).to_sonora());
            self.applied = want;
            if want & BIT_AEC == 0 {
                self.queue.samples.lock().unwrap_or_else(|e| e.into_inner()).clear();
            }
        }
        want
    }

    fn drain_render_surplus(&mut self, keep_samples: usize) {
        loop {
            let pop = {
                let mut q = self.queue.samples.lock().unwrap_or_else(|e| e.into_inner());
                if q.len() <= keep_samples + CHUNK || q.len() < CHUNK {
                    false
                } else {
                    for dst in &mut self.ren_in {
                        *dst = q.pop_front().unwrap_or(0.0);
                    }
                    true
                }
            };
            if !pop {
                break;
            }
            let _ = self.apm.process_render_f32(&[&self.ren_in], &mut [&mut self.ren_out]);
        }
    }
}

fn pop_chunk(queue: &RenderQueue, ren_in: &mut [f32; CHUNK]) -> bool {
    let mut q = queue.samples.lock().unwrap_or_else(|e| e.into_inner());
    if q.len() < CHUNK {
        return false;
    }
    for dst in ren_in {
        *dst = q.pop_front().unwrap_or(0.0);
    }
    true
}

impl Dsp for VoiceDsp {
    fn render(&mut self, frame: &[f32]) {
        RenderDsp(self.queue.clone()).render(frame);
    }

    fn capture(&mut self, frame: &mut [f32]) {
        if self.run_capture(frame) {
            frame.copy_from_slice(&self.frame_out);
        }
    }
}

pub fn has_echo_cancel() -> bool {
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rms(s: &[f32]) -> f32 {
        (s.iter().map(|x| x * x).sum::<f32>() / s.len().max(1) as f32).sqrt()
    }

    #[test]
    fn no_dsp_is_passthrough() {
        let mut f = [0.3f32; 960];
        let mut d = NoDsp;
        d.render(&[0.9; 960]);
        d.capture(&mut f);
        assert_eq!(f, [0.3; 960]);
        assert!(has_echo_cancel());
    }

    #[test]
    fn voice_dsp_suppresses_stationary_noise() {
        let mut d = VoiceDsp::new(DspConfig { ns: true, aec: false });
        // Ruído branco sintético (~ -18 dBFS) deve ser atenuado após estabilizar o estimador do NS.
        let mut state: u64 = 0x1234_5678_9abc_def0;
        let mut next = || {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            ((state >> 40) as f32 / (1u64 << 23) as f32 - 1.0) * 0.15
        };
        let mut last_in_rms = 0.0;
        let mut last_out_rms = 0.0;
        for _ in 0..80 {
            let mut f = [0.0f32; 960];
            for s in &mut f {
                *s = next();
            }
            last_in_rms = rms(&f);
            d.capture(&mut f);
            last_out_rms = rms(&f);
        }
        assert!(last_out_rms < last_in_rms * 0.5, "in={last_in_rms}, out={last_out_rms}");
    }

    #[test]
    fn voice_dsp_cancels_render_echo() {
        let (mut cap, ren) = VoiceDsp::pair(Arc::new(AtomicU8::new(DspConfig { ns: false, aec: true }.bits())));
        let mut echo_rms = 0.0;
        let mut residual_rms = 0.0;
        // Sinal complexo estilo fala/jogo vazando para o microfone com atraso de 1 quadro (20 ms).
        let mut prev = [0.0f32; 960];
        for n in 0..150 {
            let mut far = [0.0f32; 960];
            for i in 0..960 {
                let t = (n * 960 + i) as f32 / 48_000.0;
                far[i] = 0.35 * (2.0 * std::f32::consts::PI * 300.0 * t).sin()
                    + 0.25 * (2.0 * std::f32::consts::PI * 750.0 * t).sin();
            }
            ren.render(&far);
            let mut mic = [0.0f32; 960];
            for i in 0..960 {
                mic[i] = prev[i] * 0.6;
            }
            prev = far;
            echo_rms = rms(&mic);
            cap.capture(&mut mic);
            residual_rms = rms(&mic);
        }
        assert!(residual_rms < echo_rms * 0.35, "echo={echo_rms}, residual={residual_rms}");
    }

    #[test]
    fn voice_dsp_toggles_passthrough_when_both_off() {
        let bits = Arc::new(AtomicU8::new(DspConfig { ns: false, aec: false }.bits()));
        let (mut cap, ren) = VoiceDsp::pair(bits);
        ren.render(&[0.5; 960]);
        let mut f = [0.25f32; 960];
        cap.capture(&mut f);
        assert_eq!(f, [0.25; 960]);
    }

    #[test]
    fn voice_dsp_preserves_speech_like_signal() {
        let mut d = VoiceDsp::new(DspConfig { ns: true, aec: true });
        let mut in_rms = 0.0;
        let mut out_rms = 0.0;
        for n in 0..50 {
            let mut f = [0.0f32; 960];
            for i in 0..960 {
                let t = (n * 960 + i) as f32 / 48_000.0;
                // Fala simulada: pitch varrendo + modulação silábica (WebRTC NS atenua tons estacionários).
                let pitch = 140.0 + 40.0 * (2.0 * std::f32::consts::PI * 1.5 * t).sin();
                let env = 0.55 + 0.45 * (2.0 * std::f32::consts::PI * 5.0 * t).sin();
                f[i] = env
                    * (0.35 * (2.0 * std::f32::consts::PI * pitch * t).sin()
                        + 0.25 * (2.0 * std::f32::consts::PI * pitch * 3.1 * t).sin());
            }
            in_rms = rms(&f);
            d.capture(&mut f);
            out_rms = rms(&f);
        }
        assert!(out_rms > in_rms * 0.4, "in={in_rms}, out={out_rms}");
    }
}
