//! O motor de uma chamada, sem rede: quem está nela, o que sai do meu microfone, a mistura de quem
//! fala e quem sumiu. A sessão (`session.rs`) liga isso ao nó e aos dispositivos.

use std::collections::{HashMap, VecDeque};

use iroh::EndpointId;

use super::codec::{Decoder, Encoder, pack, unpack};
use super::jitter::JitterBuffer;
use super::level::level;
use super::{FRAME, VoiceError};

/// Bitrate padrão do Opus.
pub const BITRATE: i32 = 32_000;
/// Alvo do buffer de jitter.
pub const JITTER_MS: u32 = 60;
/// Sem pacote nem sinal por mais que isso (segundos), a pessoa sai da chamada.
pub const SILENT_DROP_S: i64 = 5;

/// Limiter suave para boost até 300%: linear até 0.85, curva tanh suave até ±0.99.
#[inline]
pub fn soft_limit(s: f32) -> f32 {
    const KNEE: f32 = 0.85;
    const HEADROOM: f32 = 0.14;
    let a = s.abs();
    if a <= KNEE {
        s
    } else {
        s.signum() * (KNEE + HEADROOM * ((a - KNEE) / HEADROOM).tanh())
    }
}

struct Member {
    muted: bool,
    local_muted: bool,
    heard: i64,
    jitter: JitterBuffer,
    dec: Decoder,
    volume: f32,
    level: f32,
}

pub struct Call {
    pub conv: String,
    members: HashMap<EndpointId, Member>,
    enc: Encoder,
    seq: u16,
    pub muted: bool,
    pub deaf: bool,
    pub master_volume: f32,
    pub mic_gain: f32,
    my_level: f32,
    pending: VecDeque<f32>,
}

impl Call {
    pub fn new(conv: &str) -> Result<Self, VoiceError> {
        Ok(Self {
            conv: conv.to_string(),
            members: HashMap::new(),
            enc: Encoder::new(BITRATE)?,
            seq: 0,
            muted: false,
            deaf: false,
            master_volume: 1.0,
            mic_gain: 1.0,
            my_level: 0.0,
            pending: VecDeque::new(),
        })
    }

    /// Quantos na chamada, contando comigo.
    pub fn len(&self) -> usize {
        self.members.len() + 1
    }

    pub fn is_alone(&self) -> bool {
        self.members.is_empty()
    }

    pub fn has(&self, peer: &EndpointId) -> bool {
        self.members.contains_key(peer)
    }

    pub fn peers(&self) -> Vec<EndpointId> {
        self.members.keys().copied().collect()
    }

    /// `(id, mudo)` de cada outro membro.
    pub fn roster(&self) -> Vec<(EndpointId, bool)> {
        self.members.iter().map(|(k, m)| (*k, m.muted)).collect()
    }

    /// Entra alguém (ou só renova o sinal de vida). Devolve se é novo.
    pub fn add(&mut self, peer: EndpointId, now: i64, volume: f32) -> Result<bool, VoiceError> {
        if let Some(m) = self.members.get_mut(&peer) {
            m.heard = now;
            return Ok(false);
        }
        let m = Member {
            muted: false,
            local_muted: false,
            heard: now,
            jitter: JitterBuffer::new(JITTER_MS),
            dec: Decoder::new()?,
            volume,
            level: 0.0,
        };
        self.members.insert(peer, m);
        Ok(true)
    }

    pub fn remove(&mut self, peer: &EndpointId) -> bool {
        self.members.remove(peer).is_some()
    }

    /// O outro avisou mudo (ou mandou o sinal de vida). Devolve se mudou.
    pub fn set_muted_of(&mut self, peer: &EndpointId, muted: bool, now: i64) -> bool {
        let Some(m) = self.members.get_mut(peer) else { return false };
        m.heard = now;
        if muted {
            m.level = 0.0;
        }
        std::mem::replace(&mut m.muted, muted) != muted
    }

    pub fn set_volume(&mut self, peer: &EndpointId, v: f32) {
        if let Some(m) = self.members.get_mut(peer) {
            m.volume = v;
        }
    }

    pub fn set_local_muted(&mut self, peer: &EndpointId, muted: bool) {
        if let Some(m) = self.members.get_mut(peer) {
            m.local_muted = muted;
        }
    }

    /// Um quadro do meu microfone: o pacote para mandar a todos, ou nada se estou mudo.
    pub fn mic(&mut self, frame: &[f32]) -> Option<Vec<u8>> {
        if self.muted {
            self.my_level = 0.0;
            return None;
        }
        let frame: &[f32; FRAME] = frame.try_into().ok()?;
        let gain = self.mic_gain.clamp(0.0, 2.0);
        let mut gained = *frame;
        if (gain - 1.0).abs() > f32::EPSILON {
            for s in &mut gained {
                *s = soft_limit(*s * gain);
            }
        }
        self.my_level = level(&gained);
        let pkt = pack(self.seq, &self.enc.encode(&gained));
        self.seq = self.seq.wrapping_add(1);
        Some(pkt)
    }

    /// Chegou voz de alguém da chamada (de fora, ignora).
    pub fn datagram(&mut self, peer: &EndpointId, data: &[u8], now: i64) {
        let (Some(m), Some((seq, payload))) = (self.members.get_mut(peer), unpack(data)) else { return };
        m.heard = now;
        m.jitter.push(seq, payload.to_vec());
    }

    /// Preenche a saída com a mistura de todos (silêncio se ensurdecido).
    pub fn mix(&mut self, out: &mut [f32]) {
        while self.pending.len() < out.len() {
            let mut sum = [0.0f32; FRAME];
            for m in self.members.values_mut() {
                let Some(pkt) = m.jitter.pop() else {
                    m.level = 0.0;
                    continue;
                };
                let f = m.dec.decode(pkt.as_deref());
                m.level = if m.muted || m.local_muted { 0.0 } else { level(&f) };
                if !m.local_muted {
                    for (s, x) in sum.iter_mut().zip(f) {
                        *s += x * m.volume;
                    }
                }
            }
            let deaf = self.deaf;
            let master = self.master_volume.clamp(0.0, 3.0);
            self.pending.extend(sum.iter().map(|s| if deaf { 0.0 } else { soft_limit(s * master) }));
        }
        let n = out.len();
        for (o, s) in out.iter_mut().zip(self.pending.drain(..n)) {
            *o = s;
        }
    }

    /// Quem ficou calado demais sai (caiu sem avisar).
    pub fn prune(&mut self, now: i64) -> Vec<EndpointId> {
        let gone: Vec<_> =
            self.members.iter().filter(|(_, m)| now - m.heard > SILENT_DROP_S).map(|(k, _)| *k).collect();
        for k in &gone {
            self.members.remove(k);
        }
        gone
    }

    /// O meu nível e o de cada outro, de 0 a 1.
    pub fn levels(&self) -> (f32, Vec<(EndpointId, f32)>) {
        (self.my_level, self.members.iter().map(|(k, m)| (*k, m.level)).collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn id(n: u8) -> EndpointId {
        iroh::SecretKey::from_bytes(&[n; 32]).public()
    }

    fn tone(k: usize) -> [f32; FRAME] {
        std::array::from_fn(|i| 0.5 * (2.0 * std::f32::consts::PI * 440.0 * (k * FRAME + i) as f32 / 48_000.0).sin())
    }

    #[test]
    fn silent_member_dropped_after_5s() {
        let mut c = Call::new("g").unwrap();
        c.add(id(1), 100, 1.0).unwrap();
        c.add(id(2), 100, 1.0).unwrap();
        c.set_muted_of(&id(2), true, 104); // o mudo manda o sinal de vida
        assert!(c.prune(105).is_empty());
        assert_eq!(c.prune(106), vec![id(1)]);
        assert!(c.has(&id(2)));
        assert_eq!(c.len(), 2);
    }

    #[test]
    fn muted_mic_produces_no_packet() {
        let mut c = Call::new("g").unwrap();
        assert!(c.mic(&tone(0)).is_some());
        c.muted = true;
        assert!(c.mic(&tone(1)).is_none());
        assert_eq!(c.levels().0, 0.0);
    }

    #[test]
    fn mix_plays_what_a_member_sent() {
        let mut a = Call::new("g").unwrap();
        let mut b = Call::new("g").unwrap();
        b.add(id(1), 0, 1.0).unwrap();
        for k in 0..10 {
            let p = a.mic(&tone(k)).unwrap();
            b.datagram(&id(1), &p, 0);
        }
        b.datagram(&id(9), &a.mic(&tone(10)).unwrap(), 0); // de fora: ignorado
        let mut out = vec![0.0; FRAME * 8];
        b.mix(&mut out);
        let rms = (out[FRAME * 4..].iter().map(|s| s * s).sum::<f32>() / (FRAME * 4) as f32).sqrt();
        assert!(rms > 0.2, "{rms}");
        assert!(b.levels().1[0].1 > 0.5);
        b.deaf = true;
        let mut out = vec![1.0; FRAME];
        b.mix(&mut out);
        assert!(out.iter().all(|s| *s == 0.0));
    }

    #[test]
    fn boost_soft_limits_and_local_mute_silences_without_losing_volume() {
        assert_eq!(soft_limit(0.5), 0.5);
        assert!(soft_limit(3.0) < 1.0 && soft_limit(3.0) > 0.95);
        assert!(soft_limit(-3.0) > -1.0 && soft_limit(-3.0) < -0.95);

        let mut a = Call::new("g").unwrap();
        let mut b = Call::new("g").unwrap();
        b.add(id(1), 0, 2.5).unwrap();
        b.master_volume = 2.0;
        for k in 0..8 {
            let p = a.mic(&tone(k)).unwrap();
            b.datagram(&id(1), &p, 0);
        }
        let mut out = vec![0.0; FRAME * 6];
        b.mix(&mut out);
        assert!(out.iter().all(|s| s.abs() < 1.0));
        let peak = out[FRAME * 3..].iter().map(|s| s.abs()).fold(0.0f32, f32::max);
        assert!(peak > 0.85, "peak={peak}");

        // Mutar localmente zera a saída mas mantém volume 2.5 salvo.
        b.set_local_muted(&id(1), true);
        for k in 8..12 {
            let p = a.mic(&tone(k)).unwrap();
            b.datagram(&id(1), &p, 0);
        }
        let mut muted_out = vec![1.0; FRAME * 3];
        b.mix(&mut muted_out);
        assert!(muted_out.iter().all(|s| *s == 0.0));
        b.set_local_muted(&id(1), false);
        assert_eq!(b.members.get(&id(1)).unwrap().volume, 2.5);
    }
}
