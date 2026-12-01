//! Captura e saída de áudio atrás de traits: `cpal` de verdade, `FakeIn`/`FakeOut` nos testes.
//! Tudo aqui fala 48 kHz mono em `f32`; o `cpal` reamostra e mistura canais na borda.

use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};

use super::{FRAME, RATE};

#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum VoiceError {
    #[error("dispositivo de áudio: {0}")]
    Device(String),
    #[error("codec: {0}")]
    Codec(String),
    #[error("chamada cheia")]
    Full,
    #[error("rede: {0}")]
    Net(String),
}

pub type OnFrame = Box<dyn FnMut(&[f32]) + Send>;
pub type Pull = Box<dyn FnMut(&mut [f32]) + Send>;
pub type OnError = Box<dyn FnMut(VoiceError) + Send>;

pub trait AudioIn: Send {
    /// Entrega quadros de 20 ms (960 amostras) a 48 kHz mono.
    fn start(&mut self, on_frame: OnFrame) -> Result<(), VoiceError>;
    fn stop(&mut self);
}

pub trait AudioOut: Send {
    /// Pede amostras a 48 kHz mono, no tamanho que o dispositivo quiser.
    fn start(&mut self, pull: Pull) -> Result<(), VoiceError>;
    fn stop(&mut self);
}

/// Junta amostras soltas em quadros de 960; a sobra fica para a próxima vez.
#[derive(Default)]
pub struct Framer {
    buf: Vec<f32>,
}

impl Framer {
    pub fn push(&mut self, samples: &[f32], mut each: impl FnMut(&[f32])) {
        self.buf.extend_from_slice(samples);
        let full = self.buf.len() / FRAME * FRAME;
        for f in self.buf[..full].chunks_exact(FRAME) {
            each(f);
        }
        self.buf.drain(..full);
    }
    pub fn pending(&self) -> usize {
        self.buf.len()
    }
}

/// Reamostragem linear simples (voz não precisa de mais).
pub struct Resampler {
    step: f64,
    pos: f64,
    last: f32,
}

impl Resampler {
    pub fn new(from: u32, to: u32) -> Self {
        Self { step: from as f64 / to as f64, pos: 0.0, last: 0.0 }
    }
    pub fn process(&mut self, input: &[f32], out: &mut Vec<f32>) {
        if (self.step - 1.0).abs() < f64::EPSILON {
            out.extend_from_slice(input);
            return;
        }
        // `pos` conta a partir da última amostra do bloco anterior (índice -1 = `last`): atraso de 1 amostra.
        while self.pos < input.len() as f64 {
            let i = self.pos.floor() as isize - 1;
            let frac = (self.pos - self.pos.floor()) as f32;
            let a = if i < 0 { self.last } else { input[i as usize] };
            let b = input[(i + 1) as usize];
            out.push(a + (b - a) * frac);
            self.pos += self.step;
        }
        self.pos -= input.len() as f64;
        if let Some(&l) = input.last() {
            self.last = l;
        }
    }
}

// ---------- falsos ----------

/// O microfone falso: o teste empurra amostras quando quiser.
#[derive(Clone, Default)]
pub struct FakeMic {
    framer: Arc<Mutex<Framer>>,
    sink: Arc<Mutex<Option<OnFrame>>>,
}

impl FakeMic {
    pub fn push(&self, samples: &[f32]) {
        let mut sink = self.sink.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(f) = sink.as_mut() {
            self.framer.lock().unwrap_or_else(|e| e.into_inner()).push(samples, |q| f(q));
        }
    }
}

/// Toca um vetor dado, em quadros de 20 ms, assim que começa; depois aceita mais pelo `FakeMic`.
pub struct FakeIn {
    samples: Vec<f32>,
    mic: FakeMic,
}

impl FakeIn {
    pub fn new(samples: Vec<f32>) -> Self {
        Self { samples, mic: FakeMic::default() }
    }
    pub fn with_mic(mic: FakeMic) -> Self {
        Self { samples: Vec::new(), mic }
    }
    pub fn pending(&self) -> usize {
        self.mic.framer.lock().unwrap_or_else(|e| e.into_inner()).pending()
    }
}

impl AudioIn for FakeIn {
    fn start(&mut self, on_frame: OnFrame) -> Result<(), VoiceError> {
        *self.mic.sink.lock().unwrap_or_else(|e| e.into_inner()) = Some(on_frame);
        let s = std::mem::take(&mut self.samples);
        self.mic.push(&s);
        Ok(())
    }
    fn stop(&mut self) {
        *self.mic.sink.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }
}

/// O alto-falante falso: o teste chama `pump` para puxar amostras e lê `heard`.
#[derive(Clone, Default)]
pub struct FakeSpeaker {
    pull: Arc<Mutex<Option<Pull>>>,
    pub heard: Arc<Mutex<Vec<f32>>>,
}

impl FakeSpeaker {
    pub fn pump(&self, n: usize) {
        if let Some(p) = self.pull.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
            let mut buf = vec![0.0; n];
            p(&mut buf);
            self.heard.lock().unwrap_or_else(|e| e.into_inner()).extend_from_slice(&buf);
        }
    }
}

#[derive(Default)]
pub struct FakeOut {
    pub speaker: FakeSpeaker,
}

impl FakeOut {
    pub fn new() -> Self {
        Self::default()
    }
    pub fn pump(&mut self, n: usize) {
        self.speaker.pump(n);
    }
}

impl AudioOut for FakeOut {
    fn start(&mut self, pull: Pull) -> Result<(), VoiceError> {
        *self.speaker.pull.lock().unwrap_or_else(|e| e.into_inner()) = Some(pull);
        Ok(())
    }
    fn stop(&mut self) {
        *self.speaker.pull.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }
}

/// Quem cria a captura e a saída de cada chamada: `cpal` no app, falsos nos testes.
pub trait AudioFactory: Send + Sync {
    fn input(&self, on_error: OnError) -> Box<dyn AudioIn>;
    fn output(&self, on_error: OnError) -> Box<dyn AudioOut>;
}

#[derive(Clone, Default)]
pub struct FakeAudio {
    pub mic: FakeMic,
    pub speaker: FakeSpeaker,
}

impl AudioFactory for FakeAudio {
    fn input(&self, _: OnError) -> Box<dyn AudioIn> {
        Box::new(FakeIn::with_mic(self.mic.clone()))
    }
    fn output(&self, _: OnError) -> Box<dyn AudioOut> {
        Box::new(FakeOut { speaker: self.speaker.clone() })
    }
}

/// Os dispositivos escolhidos nas Configurações (`None` = o padrão do Windows).
#[derive(Clone, Default)]
pub struct CpalAudio {
    pub input: Option<String>,
    pub output: Option<String>,
}

impl AudioFactory for CpalAudio {
    fn input(&self, on_error: OnError) -> Box<dyn AudioIn> {
        let mut i = CpalIn::new(self.input.clone());
        i.on_error(on_error);
        Box::new(i)
    }
    fn output(&self, on_error: OnError) -> Box<dyn AudioOut> {
        let mut o = CpalOut::new(self.output.clone());
        o.on_error(on_error);
        Box::new(o)
    }
}

// ---------- cpal ----------

/// Nomes dos microfones e das saídas, para as Configurações.
pub fn list_devices() -> (Vec<String>, Vec<String>) {
    let host = cpal::default_host();
    (
        host.input_devices().map(|d| d.map(|d| d.to_string()).collect()).unwrap_or_default(),
        host.output_devices().map(|d| d.map(|d| d.to_string()).collect()).unwrap_or_default(),
    )
}

fn pick(input: bool, name: &Option<String>) -> Result<cpal::Device, VoiceError> {
    let host = cpal::default_host();
    let none = || VoiceError::Device("nenhum dispositivo".into());
    let Some(want) = name else {
        return if input { host.default_input_device() } else { host.default_output_device() }.ok_or_else(none);
    };
    let mut all: Box<dyn Iterator<Item = cpal::Device>> = if input {
        Box::new(host.input_devices().map_err(|e| VoiceError::Device(e.to_string()))?)
    } else {
        Box::new(host.output_devices().map_err(|e| VoiceError::Device(e.to_string()))?)
    };
    all.find(|d| &d.to_string() == want).ok_or_else(none)
}

/// Mantém o stream numa thread própria (o `cpal::Stream` não é `Send` em toda plataforma).
struct Running {
    stop: mpsc::Sender<()>,
    thread: JoinHandle<()>,
}

impl Running {
    fn spawn(build: impl FnOnce() -> Result<cpal::Stream, VoiceError> + Send + 'static) -> Result<Self, VoiceError> {
        let (ready_tx, ready_rx) = mpsc::channel();
        let (stop, stop_rx) = mpsc::channel::<()>();
        let thread = std::thread::spawn(move || {
            let stream = match build().and_then(|s| s.play().map(|_| s).map_err(|e| VoiceError::Device(e.to_string())))
            {
                Ok(s) => s,
                Err(e) => return drop(ready_tx.send(Err(e))),
            };
            let _ = ready_tx.send(Ok(()));
            let _ = stop_rx.recv();
            drop(stream);
        });
        ready_rx.recv().map_err(|_| VoiceError::Device("thread de áudio caiu".into()))??;
        Ok(Self { stop, thread })
    }
    fn end(self) {
        let _ = self.stop.send(());
        let _ = self.thread.join();
    }
}

fn error_sink(on_error: &Arc<Mutex<Option<OnError>>>) -> impl FnMut(cpal::Error) + Send + 'static {
    let on_error = on_error.clone();
    move |e| {
        if let Some(f) = on_error.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
            f(VoiceError::Device(e.to_string()));
        }
    }
}

pub struct CpalIn {
    device: Option<String>,
    on_error: Arc<Mutex<Option<OnError>>>,
    run: Option<Running>,
}

impl CpalIn {
    pub fn new(device: Option<String>) -> Self {
        Self { device, on_error: Arc::default(), run: None }
    }
    /// Microfone sumiu no meio da chamada: quem chama vira isso num evento.
    pub fn on_error(&mut self, f: OnError) {
        *self.on_error.lock().unwrap_or_else(|e| e.into_inner()) = Some(f);
    }
}

impl AudioIn for CpalIn {
    fn start(&mut self, mut on_frame: OnFrame) -> Result<(), VoiceError> {
        self.stop();
        let name = self.device.clone();
        let err = error_sink(&self.on_error);
        self.run = Some(Running::spawn(move || {
            let dev = pick(true, &name)?;
            let cfg = dev.default_input_config().map_err(|e| VoiceError::Device(e.to_string()))?;
            let ch = cfg.channels() as usize;
            let mut rs = Resampler::new(cfg.sample_rate(), RATE);
            let mut framer = Framer::default();
            let (mut mono, mut out) = (Vec::new(), Vec::new());
            let mut feed = move |data: &[f32]| {
                mono.clear();
                mono.extend(data.chunks(ch).map(|c| c.iter().sum::<f32>() / ch as f32));
                out.clear();
                rs.process(&mono, &mut out);
                framer.push(&out, |f| on_frame(f));
            };
            let r = match cfg.sample_format() {
                cpal::SampleFormat::F32 => dev.build_input_stream(cfg.config(), move |d: &[f32], _: &_| feed(d), err, None),
                cpal::SampleFormat::I16 => {
                    let mut tmp = Vec::new();
                    dev.build_input_stream(
                        cfg.config(),
                        move |d: &[i16], _: &_| {
                            tmp.clear();
                            tmp.extend(d.iter().map(|&s| s as f32 / 32768.0));
                            feed(&tmp)
                        },
                        err,
                        None,
                    )
                }
                f => return Err(VoiceError::Device(format!("formato {f:?}"))),
            };
            r.map_err(|e| VoiceError::Device(e.to_string()))
        })?);
        Ok(())
    }
    fn stop(&mut self) {
        if let Some(r) = self.run.take() {
            r.end();
        }
    }
}

impl Drop for CpalIn {
    fn drop(&mut self) {
        self.stop();
    }
}

pub struct CpalOut {
    device: Option<String>,
    on_error: Arc<Mutex<Option<OnError>>>,
    run: Option<Running>,
}

impl CpalOut {
    pub fn new(device: Option<String>) -> Self {
        Self { device, on_error: Arc::default(), run: None }
    }
    pub fn on_error(&mut self, f: OnError) {
        *self.on_error.lock().unwrap_or_else(|e| e.into_inner()) = Some(f);
    }
}

impl AudioOut for CpalOut {
    fn start(&mut self, mut pull: Pull) -> Result<(), VoiceError> {
        self.stop();
        let name = self.device.clone();
        let err = error_sink(&self.on_error);
        self.run = Some(Running::spawn(move || {
            let dev = pick(false, &name)?;
            let cfg = dev.default_output_config().map_err(|e| VoiceError::Device(e.to_string()))?;
            let ch = cfg.channels() as usize;
            let mut rs = Resampler::new(RATE, cfg.sample_rate());
            let (mut src, mut ready) = (Vec::<f32>::new(), std::collections::VecDeque::<f32>::new());
            let mut fill = move |out: &mut [f32]| {
                let need = out.len() / ch;
                while ready.len() < need {
                    src.resize(FRAME / 4, 0.0);
                    pull(&mut src);
                    let mut tmp = Vec::new();
                    rs.process(&src, &mut tmp);
                    ready.extend(tmp);
                }
                for frame in out.chunks_mut(ch) {
                    let s = ready.pop_front().unwrap_or(0.0);
                    frame.fill(s);
                }
            };
            let r = match cfg.sample_format() {
                cpal::SampleFormat::F32 => {
                    dev.build_output_stream(cfg.config(), move |d: &mut [f32], _: &_| fill(d), err, None)
                }
                cpal::SampleFormat::I16 => {
                    let mut tmp = Vec::new();
                    dev.build_output_stream(
                        cfg.config(),
                        move |d: &mut [i16], _: &_| {
                            tmp.resize(d.len(), 0.0);
                            fill(&mut tmp);
                            for (o, s) in d.iter_mut().zip(&tmp) {
                                *o = (s.clamp(-1.0, 1.0) * 32767.0) as i16;
                            }
                        },
                        err,
                        None,
                    )
                }
                f => return Err(VoiceError::Device(format!("formato {f:?}"))),
            };
            r.map_err(|e| VoiceError::Device(e.to_string()))
        })?);
        Ok(())
    }
    fn stop(&mut self) {
        if let Some(r) = self.run.take() {
            r.end();
        }
    }
}

impl Drop for CpalOut {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fake_in_delivers_20ms_frames() {
        let mut inp = FakeIn::new(vec![0.5; 3000]);
        let got = Arc::new(Mutex::new(Vec::new()));
        let g = got.clone();
        inp.start(Box::new(move |f| g.lock().unwrap().push(f.len()))).unwrap();
        assert_eq!(*got.lock().unwrap(), vec![960, 960, 960]);
        assert_eq!(inp.pending(), 120);
    }

    #[test]
    fn fake_out_records_what_it_pulls() {
        let mut out = FakeOut::new();
        out.start(Box::new(|b| b.fill(0.25))).unwrap();
        out.pump(100);
        assert_eq!(out.speaker.heard.lock().unwrap().len(), 100);
    }

    #[test]
    fn resample_44k1_to_48k_keeps_duration() {
        let mut rs = Resampler::new(44_100, 48_000);
        let mut out = Vec::new();
        for _ in 0..10 {
            rs.process(&[0.1; 441], &mut out);
        }
        assert!((out.len() as i64 - 4800).abs() <= 2, "{}", out.len());
        // As 2 primeiras misturam com o silêncio de antes (atraso de 1 amostra).
        assert!(out.iter().skip(2).all(|s| (s - 0.1).abs() < 1e-6));
    }
}
