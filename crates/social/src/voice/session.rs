//! A chamada ligada ao `Social`: sinais pelos quadros `Voice*`, áudio por datagramas, e o relógio de
//! 100 ms que manda os níveis, tira quem sumiu e dá o sinal de vida.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU32, AtomicU8, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, Weak};
use std::time::Duration;

use iroh::EndpointId;
use tokio::task::JoinHandle;

use super::call::Call;
use super::device::{AudioFactory, AudioIn, AudioOut, CpalAudio, OnError};
use super::dsp::{DspConfig, VoiceDsp};
use crate::SocialError;
use crate::proto::Frame;
use crate::service::{Social, SocialEvent, VoiceLevel, VoiceMember};

/// Máximo de pessoas numa chamada.
pub const MAX_CALL: usize = 8;
const TICK: Duration = Duration::from_millis(100);
/// A cada quantos ticks sai o sinal de vida e o roster com a latência nova (2 s).
const BEAT_EVERY: u32 = 20;

struct Session {
    call: Arc<Mutex<Call>>,
    input: Box<dyn AudioIn>,
    output: Box<dyn AudioOut>,
    tick: JoinHandle<()>,
}

impl Drop for Session {
    fn drop(&mut self) {
        self.input.stop();
        self.output.stop();
        self.tick.abort();
    }
}

pub struct Hub {
    session: Mutex<Option<Session>>,
    audio: Mutex<Arc<dyn AudioFactory>>,
    limit: AtomicUsize,
    volumes: Mutex<HashMap<EndpointId, f32>>,
    local_mutes: Mutex<HashSet<EndpointId>>,
    master_volume: AtomicU32,
    mic_gain: AtomicU32,
    dsp_bits: Arc<AtomicU8>,
}

impl Default for Hub {
    fn default() -> Self {
        Self {
            session: Mutex::default(),
            audio: Mutex::new(Arc::new(CpalAudio::default())),
            limit: AtomicUsize::new(MAX_CALL),
            volumes: Mutex::default(),
            local_mutes: Mutex::default(),
            master_volume: AtomicU32::new(1.0f32.to_bits()),
            mic_gain: AtomicU32::new(1.0f32.to_bits()),
            dsp_bits: Arc::new(AtomicU8::new(DspConfig::default().bits())),
        }
    }
}

impl Social {
    /// Atualiza supressão de ruído (NS) e cancelamento de eco (AEC), inclusive com a chamada já aberta.
    pub fn set_voice_dsp(&self, cfg: DspConfig) {
        self.voice.dsp_bits.store(cfg.bits(), Ordering::Relaxed);
    }

    pub fn voice_dsp(&self) -> DspConfig {
        DspConfig::from_bits(self.voice.dsp_bits.load(Ordering::Relaxed))
    }
    fn call(&self) -> Option<Arc<Mutex<Call>>> {
        self.voice.session.lock().unwrap_or_else(|e| e.into_inner()).as_ref().map(|s| s.call.clone())
    }

    fn call_in(&self, conv: &str) -> Option<Arc<Mutex<Call>>> {
        self.call().filter(|c| c.lock().unwrap_or_else(|e| e.into_inner()).conv == conv)
    }

    /// Troca os dispositivos (vale na próxima chamada) ou, nos testes, põe os falsos.
    pub fn set_audio(&self, f: Arc<dyn AudioFactory>) {
        *self.voice.audio.lock().unwrap_or_else(|e| e.into_inner()) = f;
    }

    /// Limite de pessoas por chamada (8; os testes baixam).
    pub fn set_voice_limit(&self, n: usize) {
        self.voice.limit.store(n, Ordering::Relaxed);
    }

    pub fn voice_conv(&self) -> Option<String> {
        self.call().map(|c| c.lock().unwrap_or_else(|e| e.into_inner()).conv.clone())
    }

    pub fn in_call(&self) -> bool {
        self.call().is_some()
    }

    /// Entra na voz da conversa (sai da anterior, se houver) e chama os outros membros.
    pub async fn voice_join(self: &Arc<Self>, conv: &str) -> Result<(), SocialError> {
        if self.call_in(conv).is_some() {
            return Ok(());
        }
        if self.store().conversation(conv)?.is_none() {
            return Err(SocialError::NotFound);
        }
        self.voice_leave().await;
        let mut raw_call = Call::new(conv).map_err(|e| SocialError::Voice(e.to_string()))?;
        raw_call.master_volume = f32::from_bits(self.voice.master_volume.load(Ordering::Relaxed));
        raw_call.mic_gain = f32::from_bits(self.voice.mic_gain.load(Ordering::Relaxed));
        let call = Arc::new(Mutex::new(raw_call));
        let audio = self.voice.audio.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let weak = Arc::downgrade(self);
        let rt = tokio::runtime::Handle::current();

        // Microfone caiu: a chamada segue, a pessoa fica muda e vê o aviso.
        let on_in_error: OnError = {
            let (weak, rt) = (weak.clone(), rt.clone());
            Box::new(move |e| {
                tracing::warn!("microfone: {e}");
                if let Some(s) = weak.upgrade() {
                    rt.spawn(async move { s.device_lost().await });
                }
            })
        };
        let on_out_error: OnError = {
            let weak = weak.clone();
            Box::new(move |e| {
                tracing::warn!("saída de áudio: {e}");
                if let Some(s) = weak.upgrade() {
                    s.fire(SocialEvent::VoiceError { code: "output".into() });
                }
            })
        };
        let mut input = audio.input(on_in_error);
        let mut output = audio.output(on_out_error);

        let (mut dsp_in, dsp_out) = VoiceDsp::pair(self.voice.dsp_bits.clone());
        let (c, node) = (call.clone(), self.node().clone());
        let mic = input.start(Box::new(move |frame| {
            let processed = dsp_in.process(frame);
            let (pkt, peers) = {
                let mut c = c.lock().unwrap_or_else(|e| e.into_inner());
                (c.mic(processed), c.peers())
            };
            if let Some(p) = pkt {
                for id in peers {
                    node.send_datagram(&id, p.clone());
                }
            }
        }));
        if let Err(e) = mic {
            tracing::warn!("sem microfone: {e}");
            call.lock().unwrap_or_else(|e| e.into_inner()).muted = true;
            self.fire(SocialEvent::VoiceError { code: "device".into() });
        }
        let c = call.clone();
        if let Err(e) = output.start(Box::new(move |out| {
            c.lock().unwrap_or_else(|e| e.into_inner()).mix(out);
            dsp_out.render(out);
        })) {
            tracing::warn!("sem saída: {e}");
            self.fire(SocialEvent::VoiceError { code: "output".into() });
        }

        let (c, clock) = (call.clone(), self.clock());
        self.node().on_datagram(Some(Arc::new(move |peer, data| c.lock().unwrap_or_else(|e| e.into_inner()).datagram(&peer, data, clock.now()))));
        let tick = tokio::spawn(tick_loop(weak));
        *self.voice.session.lock().unwrap_or_else(|e| e.into_inner()) = Some(Session { call, input, output, tick });

        self.fire_roster();
        self.set_voice(Some(conv.to_string())).await;
        let f = Frame::VoiceJoin { conv: conv.to_string() };
        for id in self.others_in(conv) {
            let (s, f) = (self.clone(), f.clone());
            tokio::spawn(async move {
                let _ = s.send_to(id, &f).await;
            });
        }
        Ok(())
    }

    /// Sai da voz e avisa os outros.
    pub async fn voice_leave(&self) {
        let Some(session) = self.voice.session.lock().unwrap_or_else(|e| e.into_inner()).take() else { return };
        self.node().on_datagram(None);
        let (conv, peers) = {
            let c = session.call.lock().unwrap_or_else(|e| e.into_inner());
            (c.conv.clone(), c.peers())
        };
        drop(session);
        let f = Frame::VoiceLeave { conv: conv.clone() };
        let _ = tokio::time::timeout(Duration::from_secs(2), self.send_all(peers, &f)).await;
        self.fire(SocialEvent::VoiceRoster { conv, members: vec![] });
        self.set_voice(None).await;
    }

    pub async fn voice_mute(self: &Arc<Self>, muted: bool) {
        let Some(c) = self.call() else { return };
        let conv = {
            let mut c = c.lock().unwrap_or_else(|e| e.into_inner());
            c.muted = muted || c.deaf;
            c.conv.clone()
        };
        self.fire_roster();
        self.beat(&conv);
    }

    /// Ensurdecer também silencia o microfone.
    pub async fn voice_deafen(self: &Arc<Self>, deaf: bool) {
        let Some(c) = self.call() else { return };
        let muted = {
            let mut c = c.lock().unwrap_or_else(|e| e.into_inner());
            c.deaf = deaf;
            c.muted || deaf
        };
        self.voice_mute(muted).await;
    }

    /// Volume de um amigo (0 a 3 = 0–300%), guardado para as próximas chamadas.
    pub fn voice_set_volume(&self, node: &str, v: f32) {
        let Ok(id) = node.parse::<EndpointId>() else { return };
        let v = v.clamp(0.0, 3.0);
        self.voice.volumes.lock().unwrap_or_else(|e| e.into_inner()).insert(id, v);
        if let Some(c) = self.call() {
            c.lock().unwrap_or_else(|e| e.into_inner()).set_volume(&id, v);
        }
    }

    /// Silencia localmente um amigo sem perder o volume salvo dele.
    pub fn voice_set_peer_muted(&self, node: &str, muted: bool) {
        let Ok(id) = node.parse::<EndpointId>() else { return };
        {
            let mut m = self.voice.local_mutes.lock().unwrap_or_else(|e| e.into_inner());
            if muted {
                m.insert(id);
            } else {
                m.remove(&id);
            }
        }
        if let Some(c) = self.call() {
            c.lock().unwrap_or_else(|e| e.into_inner()).set_local_muted(&id, muted);
        }
    }

    /// Boost geral de saída da chamada (0 a 3 = 0–300%).
    pub fn voice_set_master_volume(&self, v: f32) {
        let v = v.clamp(0.0, 3.0);
        self.voice.master_volume.store(v.to_bits(), Ordering::Relaxed);
        if let Some(c) = self.call() {
            c.lock().unwrap_or_else(|e| e.into_inner()).master_volume = v;
        }
    }

    /// Ganho do microfone (0 a 2 = 0–200%).
    pub fn voice_set_mic_gain(&self, v: f32) {
        let v = v.clamp(0.0, 2.0);
        self.voice.mic_gain.store(v.to_bits(), Ordering::Relaxed);
        if let Some(c) = self.call() {
            c.lock().unwrap_or_else(|e| e.into_inner()).mic_gain = v;
        }
    }

    async fn device_lost(self: &Arc<Self>) {
        self.fire(SocialEvent::VoiceError { code: "device".into() });
        self.voice_mute(true).await;
    }

    fn volume_of(&self, id: &EndpointId) -> f32 {
        self.voice.volumes.lock().unwrap_or_else(|e| e.into_inner()).get(id).copied().unwrap_or(1.0)
    }

    fn is_peer_muted(&self, id: &EndpointId) -> bool {
        self.voice.local_mutes.lock().unwrap_or_else(|e| e.into_inner()).contains(id)
    }

    /// Os quadros `Voice*` que chegam.
    pub(crate) async fn on_voice(&self, peer: EndpointId, frame: Frame) {
        let now = self.clock().now();
        match frame {
            Frame::VoiceJoin { conv } => {
                let Some(c) = self.call_in(&conv) else { return };
                let reply = {
                    let mut c = c.lock().unwrap_or_else(|e| e.into_inner());
                    if !c.has(&peer) && c.len() >= self.voice.limit.load(Ordering::Relaxed) {
                        Frame::VoiceFull { conv }
                    } else {
                        let _ = c.add(peer, now, self.volume_of(&peer));
                        c.set_local_muted(&peer, self.is_peer_muted(&peer));
                        let mut members: Vec<String> = c.peers().iter().map(|p| p.to_string()).collect();
                        members.push(self.node_id());
                        Frame::VoiceRoster { conv, members }
                    }
                };
                if matches!(reply, Frame::VoiceRoster { .. }) {
                    self.fire_roster();
                }
                let _ = self.send_to(peer, &reply).await;
            }
            Frame::VoiceRoster { conv, .. } => {
                let Some(c) = self.call_in(&conv) else { return };
                {
                    let mut c = c.lock().unwrap_or_else(|e| e.into_inner());
                    let _ = c.add(peer, now, self.volume_of(&peer));
                    c.set_local_muted(&peer, self.is_peer_muted(&peer));
                }
                self.fire_roster();
            }
            Frame::VoiceFull { conv } => {
                // Só quem acabou de chegar e ninguém aceitou sai; os que já estão na chamada ficam.
                if self.call_in(&conv).is_some_and(|c| c.lock().unwrap_or_else(|e| e.into_inner()).is_alone()) {
                    self.voice_leave().await;
                    self.fire(SocialEvent::VoiceError { code: "full".into() });
                }
            }
            Frame::VoiceLeave { conv } => {
                if let Some(c) = self.call_in(&conv)
                    && c.lock().unwrap_or_else(|e| e.into_inner()).remove(&peer)
                {
                    self.fire_roster();
                }
            }
            Frame::VoiceMute { conv, muted } => {
                let Some(c) = self.call_in(&conv) else { return };
                let changed = {
                    let mut c = c.lock().unwrap_or_else(|e| e.into_inner());
                    if c.has(&peer) {
                        c.set_muted_of(&peer, muted, now)
                    } else if c.len() < self.voice.limit.load(Ordering::Relaxed) {
                        // Eu tinha tirado por silêncio, mas ele está vivo: volta.
                        let _ = c.add(peer, now, self.volume_of(&peer));
                        c.set_local_muted(&peer, self.is_peer_muted(&peer));
                        c.set_muted_of(&peer, muted, now);
                        true
                    } else {
                        false
                    }
                };
                if changed {
                    self.fire_roster();
                }
            }
            _ => {}
        }
    }

    /// O sinal de vida (e o meu mudo) para todos da chamada.
    /// Um envio por pessoa, cada um com prazo: quem fechou o app sem sair não atrasa o tique dos outros.
    fn beat(self: &Arc<Self>, conv: &str) {
        let Some(c) = self.call_in(conv) else { return };
        let (muted, peers) = {
            let c = c.lock().unwrap_or_else(|e| e.into_inner());
            (c.muted, c.peers())
        };
        let f = Frame::VoiceMute { conv: conv.to_string(), muted };
        for id in peers {
            let (s, f) = (self.clone(), f.clone());
            tokio::spawn(async move {
                let _ = tokio::time::timeout(Duration::from_secs(2), s.send_to(id, &f)).await;
            });
        }
    }

    fn fire_roster(&self) {
        let Some(c) = self.call() else { return };
        let (conv, me_muted, roster) = {
            let c = c.lock().unwrap_or_else(|e| e.into_inner());
            (c.conv.clone(), c.muted, c.roster())
        };
        let mut members = vec![VoiceMember {
            node_id: self.node_id(),
            muted: me_muted,
            path: None,
            rtt_ms: None,
            via: None,
        }];
        for (id, muted) in roster {
            let p = self.node().path(&id);
            members.push(VoiceMember {
                node_id: id.to_string(),
                muted,
                path: p.map(|p| p.0),
                rtt_ms: p.map(|p| p.1.as_millis() as u32),
                via: self.node().via(&id),
            });
        }
        self.fire(SocialEvent::VoiceRoster { conv, members });
    }

    async fn tick(self: &Arc<Self>, n: u32) {
        let Some(c) = self.call() else { return };
        let (conv, gone, levels) = {
            let mut c = c.lock().unwrap_or_else(|e| e.into_inner());
            let gone = c.prune(self.clock().now());
            (c.conv.clone(), gone, c.levels())
        };
        let mut out = vec![VoiceLevel { node_id: self.node_id(), level: levels.0 }];
        out.extend(levels.1.into_iter().map(|(id, level)| VoiceLevel { node_id: id.to_string(), level }));
        self.fire(SocialEvent::VoiceLevels { levels: out });
        if !gone.is_empty() || n.is_multiple_of(BEAT_EVERY) {
            self.fire_roster();
        }
        if n.is_multiple_of(BEAT_EVERY) {
            self.beat(&conv);
        }
    }
}

async fn tick_loop(weak: Weak<Social>) {
    let mut every = tokio::time::interval(TICK);
    every.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let mut n = 0u32;
    loop {
        every.tick().await;
        let Some(s) = weak.upgrade() else { break };
        s.tick(n).await;
        n = n.wrapping_add(1);
    }
}
