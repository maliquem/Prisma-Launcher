//! A chamada em malha com áudio falso: datagramas de verdade entre nós locais.

use std::sync::Arc;
use std::time::Duration;

use super::service::{Peer, group3, until};
use crate::service::SocialEvent;
use crate::voice::device::FakeAudio;

fn fake(p: &Peer) -> FakeAudio {
    let a = FakeAudio::default();
    p.social.set_audio(Arc::new(a.clone()));
    a
}

/// O último roster que a pessoa recebeu tem `n` membros.
fn roster_len(p: &Peer) -> usize {
    p.events
        .lock()
        .unwrap()
        .iter()
        .rev()
        .find_map(|e| match e {
            SocialEvent::VoiceRoster { members, .. } => Some(members.len()),
            _ => None,
        })
        .unwrap_or(0)
}

fn tone(secs: f32) -> Vec<f32> {
    (0..(48_000.0 * secs) as usize)
        .map(|i| 0.5 * (2.0 * std::f32::consts::PI * 440.0 * i as f32 / 48_000.0).sin())
        .collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn audio_reaches_all_members() {
    let (_w, a, b, c, g) = group3().await;
    let (fa, fb, fc) = (fake(&a), fake(&b), fake(&c));
    // Teste de transporte usa senoide estacionária de 440 Hz; sem desligar o NS ele trata como zumbido contínuo.
    a.social.set_voice_dsp(crate::voice::dsp::DspConfig { ns: false, aec: false });
    b.social.voice_join(&g).await.unwrap();
    c.social.voice_join(&g).await.unwrap();
    a.social.voice_join(&g).await.unwrap();
    for p in [&a, &b, &c] {
        until("roster de 3", || roster_len(p) == 3).await;
    }
    fa.mic.push(&tone(1.0));
    for p in [&b, &c] {
        until("voz chega", || p.social.node().datagrams().1 >= 40).await;
    }
    for f in [&fb, &fc] {
        f.speaker.pump(48_000);
        let heard = f.speaker.heard.lock().unwrap();
        let rms = (heard.iter().map(|s| s * s).sum::<f32>() / heard.len() as f32).sqrt();
        assert!(rms > 0.05, "{rms}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn muted_sends_nothing() {
    let (_w, a, b, _c, g) = group3().await;
    let fa = fake(&a);
    fake(&b);
    // Teste de transporte usa senoide estacionária de 440 Hz; sem desligar o NS ele trata como zumbido contínuo.
    a.social.set_voice_dsp(crate::voice::dsp::DspConfig { ns: false, aec: false });
    b.social.voice_join(&g).await.unwrap();
    a.social.voice_join(&g).await.unwrap();
    until("roster de 2", || roster_len(&a) == 2).await;
    a.social.voice_mute(true).await;
    fa.mic.push(&tone(0.5));
    until("B vê A mudo", || {
        b.saw(|e| matches!(e, SocialEvent::VoiceRoster { members, .. } if members.iter().any(|m| m.node_id == a.id() && m.muted)))
    })
    .await;
    assert_eq!(a.social.node().datagrams().0, 0);
}

#[tokio::test(flavor = "multi_thread")]
async fn ninth_member_is_refused() {
    let (_w, a, b, c, g) = group3().await;
    for p in [&a, &b, &c] {
        fake(p);
        p.social.set_voice_limit(2);
    }
    a.social.voice_join(&g).await.unwrap();
    // Teste de transporte usa senoide estacionária de 440 Hz; sem desligar o NS ele trata como zumbido contínuo.
    a.social.set_voice_dsp(crate::voice::dsp::DspConfig { ns: false, aec: false });
    b.social.voice_join(&g).await.unwrap();
    until("A e B juntos", || roster_len(&a) == 2 && roster_len(&b) == 2).await;
    // O VoiceJoin que B mandou a C ao entrar abre conexão nova e pode chegar depois: espera assentar.
    let bid = b.id().parse().unwrap();
    until("B e C conectados", || c.social.node().is_connected(&bid)).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    c.social.voice_join(&g).await.unwrap();
    until("C recusado", || c.saw(|e| matches!(e, SocialEvent::VoiceError { code } if code == "full"))).await;
    assert_eq!(c.social.voice_conv(), None);
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(roster_len(&a), 2);
    assert_eq!(roster_len(&b), 2);
}

#[tokio::test(flavor = "multi_thread")]
async fn levels_are_throttled() {
    let (_w, a, _b, _c, g) = group3().await;
    fake(&a);
    a.social.voice_join(&g).await.unwrap();
    let count = || a.events.lock().unwrap().iter().filter(|e| matches!(e, SocialEvent::VoiceLevels { .. })).count();
    let before = count();
    tokio::time::sleep(Duration::from_secs(1)).await;
    let n = count() - before;
    assert!((8..=11).contains(&n), "{n} eventos de nível em 1 s");
    a.social.voice_leave().await;
    let after = count();
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(count(), after, "parou de mandar níveis ao sair");
}

#[tokio::test(flavor = "multi_thread")]
async fn speech_with_dsp_enabled_reaches_member() {
    let (_w, a, b, _c, g) = group3().await;
    let (fa, fb) = (fake(&a), fake(&b));
    a.social.set_voice_dsp(crate::voice::dsp::DspConfig { ns: true, aec: true });
    b.social.voice_join(&g).await.unwrap();
    a.social.voice_join(&g).await.unwrap();
    until("roster de 2", || roster_len(&a) == 2 && roster_len(&b) == 2).await;
    let speech: Vec<f32> = (0..48_000)
        .map(|i| {
            let t = i as f32 / 48_000.0;
            let pitch = 140.0 + 40.0 * (2.0 * std::f32::consts::PI * 1.5 * t).sin();
            let env = 0.55 + 0.45 * (2.0 * std::f32::consts::PI * 5.0 * t).sin();
            env * (0.35 * (2.0 * std::f32::consts::PI * pitch * t).sin() + 0.25 * (2.0 * std::f32::consts::PI * pitch * 3.1 * t).sin())
        })
        .collect();
    fa.mic.push(&speech);
    until("voz com NS+AEC chega", || b.social.node().datagrams().1 >= 40).await;
    fb.speaker.pump(48_000);
    let heard = fb.speaker.heard.lock().unwrap();
    let rms = (heard.iter().map(|s| s * s).sum::<f32>() / heard.len().max(1) as f32).sqrt();
    assert!(rms > 0.03, "rms={rms}");
}
