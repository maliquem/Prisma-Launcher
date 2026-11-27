//! Botão Guia de qualquer controle: o do Xbox (pela função oculta do XInput) e o PS da Sony
//! (que chega por `sony_pads`). O WebView2 não mostra nenhum dos dois na Gamepad API.
//! Funciona com a janela fora de foco; quem decide o que fazer com o botão é a tela.

use std::collections::HashSet;
use std::sync::Mutex;

/// Junta o Guia de todos os controles: segurado enquanto qualquer um segura.
/// Chama `send` só quando o conjunto muda de solto para segurado ou o contrário.
pub struct GuideHeld {
    held: Mutex<(u8, HashSet<u32>)>,
    send: Box<dyn Fn(bool) + Send + Sync>,
}

impl GuideHeld {
    pub fn new(send: impl Fn(bool) + Send + Sync + 'static) -> Self {
        Self { held: Mutex::new((0, HashSet::new())), send: Box::new(send) }
    }

    /// Lugares do XInput (bits 0 a 3) com o Guia apertado.
    pub fn set_xbox(&self, mask: u8) {
        self.update(|h| h.0 = mask);
    }

    /// Guia (PS) de um controle da Sony; `false` também quando ele sai.
    pub fn set_sony(&self, id: u32, on: bool) {
        self.update(|h| {
            if on {
                h.1.insert(id);
            } else {
                h.1.remove(&id);
            }
        });
    }

    fn update(&self, f: impl FnOnce(&mut (u8, HashSet<u32>))) {
        let mut h = self.held.lock().unwrap();
        let before = h.0 != 0 || !h.1.is_empty();
        f(&mut h);
        let after = h.0 != 0 || !h.1.is_empty();
        drop(h);
        if before != after {
            (self.send)(after);
        }
    }
}

/// Lê o Guia dos controles XInput (e publica o estado deles para o `pad_mouse`): os ligados a cada ~16 ms, os lugares vazios a cada segundo
/// (ler um lugar vazio custa caro). `on_connect`: um controle acabou de ligar.
#[cfg(windows)]
pub fn watch_xinput(guide: std::sync::Arc<GuideHeld>, on_connect: impl Fn() + Send + 'static) {
    use std::time::{Duration, Instant};
    let Some(get) = xinput::get_state() else { return };
    std::thread::spawn(move || {
        let mut arrivals = super::pad_mouse::Arrivals::default();
        let mut connected = [false; 4];
        let mut activity: [super::input::PadActivity; 4] = Default::default();
        let mut last_scan = Instant::now() - Duration::from_secs(1);
        loop {
            let scan = last_scan.elapsed() >= Duration::from_secs(1);
            if scan {
                last_scan = Instant::now();
            }
            let mut mask = 0u8;
            for (i, c) in connected.iter_mut().enumerate() {
                if !*c && !scan {
                    continue;
                }
                let mut st = xinput::State::default();
                *c = unsafe { get(i as u32, &mut st) } == 0;
                if *c && st.buttons & xinput::GUIDE != 0 {
                    mask |= 1 << i;
                }
                let f = |v: i16| f32::from(v) / 32767.0;
                let axes = [f(st.thumbs[0]), f(st.thumbs[1]), f(st.thumbs[2]), f(st.thumbs[3]),
                    f32::from(st.triggers[0]) / 255.0, f32::from(st.triggers[1]) / 255.0];
                if *c && activity[i].changed(u32::from(st.buttons), axes) {
                    super::input::note_input();
                }
                // O resto do controle serve ao mouse do overlay (`pad_mouse`).
                super::pad_mouse::publish(i as u32, (*c).then(|| super::pad_mouse::Snap::from_xinput(st.buttons, st.thumbs)));
            }
            guide.set_xbox(mask);
            // Os lugares vazios só são lidos na varredura: é nela que um controle novo aparece.
            // shortcut: desligar e religar entre duas varreduras (menos de 1 s) não conta; comparar a
            // cada volta se isso aparecer no uso.
            if scan && arrivals.arrived((0..4).filter(|&i| connected[i]).collect()) {
                on_connect();
            }
            std::thread::sleep(Duration::from_millis(16));
        }
    });
}

#[cfg(windows)]
mod xinput {
    use windows::core::{w, PCSTR};
    use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};

    pub const GUIDE: u16 = 0x0400;

    /// `XINPUT_STATE`: número do pacote e o `XINPUT_GAMEPAD`.
    #[repr(C)]
    #[derive(Default)]
    pub struct State {
        pub packet: u32,
        pub buttons: u16,
        pub triggers: [u8; 2],
        pub thumbs: [i16; 4],
    }

    pub type GetState = unsafe extern "system" fn(u32, *mut State) -> u32;

    /// A função oculta (ordinal 100) é a única que traz o Guia; sem ela não há o que ler.
    pub fn get_state() -> Option<GetState> {
        unsafe {
            let m = LoadLibraryW(w!("xinput1_4.dll")).ok()?;
            let f = GetProcAddress(m, PCSTR(100usize as *const u8))?;
            Some(std::mem::transmute::<unsafe extern "system" fn() -> isize, GetState>(f))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;

    fn recorder() -> (GuideHeld, Arc<Mutex<Vec<bool>>>) {
        let got = Arc::new(Mutex::new(vec![]));
        let g = got.clone();
        (GuideHeld::new(move |on| g.lock().unwrap().push(on)), got)
    }

    #[test]
    fn any_pad_holds_and_only_changes_are_sent() {
        let (g, got) = recorder();
        g.set_xbox(0);
        g.set_xbox(0b10);
        g.set_xbox(0b10);
        g.set_sony(7, true);
        // O Xbox solta, mas o PS continua segurado: nada muda.
        g.set_xbox(0);
        g.set_sony(7, false);
        assert_eq!(*got.lock().unwrap(), vec![true, false]);
    }

    #[test]
    fn sony_pad_leaving_releases_guide() {
        let (g, got) = recorder();
        g.set_sony(1, true);
        g.set_sony(2, true);
        g.set_sony(1, false);
        g.set_sony(2, false);
        assert_eq!(*got.lock().unwrap(), vec![true, false]);
    }
}
