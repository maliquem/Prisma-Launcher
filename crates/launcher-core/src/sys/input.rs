//! Última entrada do jogador: teclado e mouse pelo Windows (`GetLastInputInfo`), controle pelos avisos de
//! `note_input` (o Windows não conta o controle). Uma fonte só para o Ausente do Social e o AFK das sessões.

use std::sync::Mutex;
use std::time::Instant;

/// Quando um controle mexeu pela última vez.
static PAD_AT: Mutex<Option<Instant>> = Mutex::new(None);

/// Um controle mexeu agora (laço do XInput, controles Sony, tela cheia).
pub fn note_input() {
    *PAD_AT.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
}

/// Segundos sem entrada nenhuma: o menor entre o teclado/mouse e o controle.
pub fn idle_secs() -> u64 {
    let pad = PAD_AT.lock().unwrap_or_else(|e| e.into_inner()).map(|t| t.elapsed().as_secs());
    idle_with_pad(os_idle_secs(), pad)
}

/// O ocioso de verdade: o menor entre o do Windows e o do controle.
pub fn idle_with_pad(os_secs: u64, pad_secs: Option<u64>) -> u64 {
    pad_secs.map_or(os_secs, |p| os_secs.min(p))
}

/// Segundos desde a última entrada de mouse ou teclado no Windows.
#[cfg(windows)]
fn os_idle_secs() -> u64 {
    use windows::Win32::System::SystemInformation::GetTickCount;
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    let mut info = LASTINPUTINFO { cbSize: size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
    // SAFETY: a estrutura é nossa e tem o tamanho certo em `cbSize`.
    if !unsafe { GetLastInputInfo(&mut info) }.as_bool() {
        return 0;
    }
    // SAFETY: sem argumentos.
    let now = unsafe { GetTickCount() };
    u64::from(now.wrapping_sub(info.dwTime)) / 1000
}

#[cfg(not(windows))]
fn os_idle_secs() -> u64 {
    0
}

/// Quanto um eixo (de -1 a 1, gatilho de 0 a 1) precisa andar para contar como entrada.
const DEAD_ZONE: f32 = 0.25;

/// O último estado de um controle que contou como entrada. Analógico parado oscila e mudaria o pacote
/// do XInput (e o relatório HID) sem ninguém mexer: só botão ou eixo que andou além da zona morta conta.
#[derive(Default)]
pub struct PadActivity(Option<(u32, [f32; 6])>);

impl PadActivity {
    /// `true` se este estado é entrada nova. A primeira leitura só guarda o estado.
    pub fn changed(&mut self, buttons: u32, axes: [f32; 6]) -> bool {
        let moved = self
            .0
            .is_some_and(|(b, a)| b != buttons || a.iter().zip(&axes).any(|(x, y)| (x - y).abs() > DEAD_ZONE));
        if moved || self.0.is_none() {
            self.0 = Some((buttons, axes));
        }
        moved
    }
}

/// O que o tracker precisa saber da entrada: segundos parado e o processo da janela da frente.
pub trait InputProbe: Send + Sync {
    fn idle_secs(&self) -> i64;
    fn foreground_pid(&self) -> Option<u32>;
}

/// A entrada de verdade do Windows.
pub struct SysInput;

impl InputProbe for SysInput {
    fn idle_secs(&self) -> i64 {
        idle_secs() as i64
    }

    fn foreground_pid(&self) -> Option<u32> {
        super::game_window::foreground_pid()
    }
}

/// Entrada de teste: parada há `idle` segundos, com `front` na frente.
#[cfg(test)]
#[derive(Default)]
pub struct FakeInput {
    pub idle: std::sync::atomic::AtomicI64,
    pub front: Mutex<Option<u32>>,
}

#[cfg(test)]
impl InputProbe for FakeInput {
    fn idle_secs(&self) -> i64 {
        self.idle.load(std::sync::atomic::Ordering::SeqCst)
    }

    fn foreground_pid(&self) -> Option<u32> {
        *self.front.lock().unwrap()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pad_counts_as_input() {
        assert_eq!(idle_with_pad(900, None), 900);
        assert_eq!(idle_with_pad(900, Some(5)), 5);
        assert_eq!(idle_with_pad(3, Some(700)), 3);
    }

    #[test]
    fn stick_noise_is_not_input() {
        let mut p = PadActivity::default();
        assert!(!p.changed(0, [0.0; 6]), "a primeira leitura só guarda");
        assert!(!p.changed(0, [0.1, -0.1, 0.05, 0.0, 0.0, 0.0]), "ruído do analógico parado");
        assert!(p.changed(1, [0.0; 6]), "botão");
        assert!(!p.changed(1, [0.0; 6]));
        assert!(p.changed(1, [0.0, 0.9, 0.0, 0.0, 0.0, 0.0]), "analógico empurrado");
        assert!(p.changed(1, [0.0, 0.9, 0.0, 0.0, 0.0, 1.0]), "gatilho");
    }
}
