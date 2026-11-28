//! Controle como mouse dentro do overlay (Plano 11): analógico esquerdo move o cursor, o direito
//! rola, o A clica enquanto o cursor é o jeito de apontar. O direcional devolve o foco à tela.
//! Os controles escrevem aqui o último estado; o overlay lê enquanto está aberto.

use std::collections::{HashMap, HashSet};
use std::hash::Hash;
use std::sync::Mutex;

/// O que o overlay precisa de um controle. Eixos de -1 a 1, y positivo para baixo (como a tela).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Snap {
    pub lx: f32,
    pub ly: f32,
    pub rx: f32,
    pub ry: f32,
    pub a: bool,
    pub b: bool,
    pub lb: bool,
    pub rb: bool,
    pub dpad: bool,
}

impl Snap {
    /// `XINPUT_GAMEPAD`: botões e analógicos (y positivo para cima no XInput).
    pub fn from_xinput(buttons: u16, thumbs: [i16; 4]) -> Self {
        let f = |v: i16| (v as f32 / 32767.0).clamp(-1.0, 1.0);
        Self {
            lx: f(thumbs[0]),
            ly: -f(thumbs[1]),
            rx: f(thumbs[2]),
            ry: -f(thumbs[3]),
            a: buttons & 0x1000 != 0,
            b: buttons & 0x2000 != 0,
            lb: buttons & 0x0100 != 0,
            rb: buttons & 0x0200 != 0,
            dpad: buttons & 0x000f != 0,
        }
    }

    /// Mapeamento "standard" (o dos controles da Sony em `sony_pads`).
    pub fn from_standard(buttons: &[bool; 17], axes: [f32; 4]) -> Self {
        Self {
            lx: axes[0],
            ly: axes[1],
            rx: axes[2],
            ry: axes[3],
            a: buttons[0],
            b: buttons[1],
            lb: buttons[4],
            rb: buttons[5],
            dpad: buttons[12..16].iter().any(|b| *b),
        }
    }

    fn merge(self, o: Snap) -> Snap {
        let big = |a: f32, b: f32| if a.abs() >= b.abs() { a } else { b };
        Snap {
            lx: big(self.lx, o.lx),
            ly: big(self.ly, o.ly),
            rx: big(self.rx, o.rx),
            ry: big(self.ry, o.ry),
            a: self.a || o.a,
            b: self.b || o.b,
            lb: self.lb || o.lb,
            rb: self.rb || o.rb,
            dpad: self.dpad || o.dpad,
        }
    }
}

/// Último estado de cada controle, pela chave de quem lê (lugar do XInput, id da Sony).
static SNAPS: Mutex<Option<HashMap<u32, Snap>>> = Mutex::new(None);

/// Chave dos controles da Sony, longe dos lugares 0 a 3 do XInput.
pub const SONY_KEY: u32 = 1 << 16;

pub fn publish(key: u32, s: Option<Snap>) {
    let mut m = SNAPS.lock().unwrap_or_else(|e| e.into_inner());
    let m = m.get_or_insert_with(HashMap::new);
    match s {
        Some(s) => m.insert(key, s),
        None => m.remove(&key),
    };
}

/// Todos os controles juntos: o eixo mais forçado, qualquer botão.
pub fn current() -> Snap {
    let m = SNAPS.lock().unwrap_or_else(|e| e.into_inner());
    m.iter().flat_map(|m| m.values()).fold(Snap::default(), |a, s| a.merge(*s))
}

/// Controle que acabou de conectar, a cada nova lista dos ligados. A primeira lista só registra:
/// quem já estava ligado quando o launcher abriu não conta, e apertar botão não muda a lista.
#[derive(Default)]
pub struct Arrivals<K> {
    seen: Option<HashSet<K>>,
}

impl<K: Eq + Hash> Arrivals<K> {
    pub fn arrived(&mut self, now: HashSet<K>) -> bool {
        let new = self.seen.as_ref().is_some_and(|old| !now.is_subset(old));
        self.seen = Some(now);
        new
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Out {
    Move(i32, i32),
    /// Rolagem em unidades do Windows (120 = um dente da roda), positivo para cima.
    Wheel(i32),
    /// Botão esquerdo: `true` aperta, `false` solta.
    Click(bool),
    /// Mudou quem aponta: `true` o cursor, `false` o foco da tela (direcional).
    Stick(bool),
    Prev,
    Next,
    Back,
}

const DEAD: f32 = 0.2;
/// Pixels por segundo com o analógico no fim (curva quadrática até lá).
const SPEED: f32 = 1500.0;
/// Unidades de rolagem por segundo com o analógico no fim.
const WHEEL: f32 = 2400.0;

fn curve(v: f32) -> f32 {
    let m = ((v.abs() - DEAD) / (1.0 - DEAD)).clamp(0.0, 1.0);
    m * m * v.signum()
}

/// Estado do mouse do controle; `step` a cada leitura, sem mexer no sistema (dá para testar).
#[derive(Default)]
pub struct PadMouse {
    prev: Snap,
    stick: bool,
    rest: (f32, f32, f32),
    primed: bool,
    down: bool,
}

impl PadMouse {
    /// `step` com este estado não sai nada, com ou sem `browser`: nenhum botão mudou e os analógicos
    /// estão na zona morta. Quem chama pula o que custa para saber `browser` (o foco da janela).
    pub fn idle(&self, s: Snap) -> bool {
        let p = self.prev;
        let same = (s.a, s.b, s.lb, s.rb, s.dpad) == (p.a, p.b, p.lb, p.rb, p.dpad);
        self.primed && same && curve(s.lx) == 0.0 && curve(s.ly) == 0.0 && curve(s.ry) == 0.0
    }

    /// `dt` em segundos. `browser`: o navegador do overlay tem o foco (LB/RB/B passam por aqui,
    /// e o A sempre clica: lá não há foco do controle).
    pub fn step(&mut self, s: Snap, dt: f32, browser: bool) -> Vec<Out> {
        let mut out = vec![];
        // O aperto que abriu o overlay não vira ação: o primeiro quadro só registra.
        if !self.primed {
            self.primed = true;
            self.prev = s;
            return out;
        }
        let p = self.prev;
        self.prev = s;
        let (vx, vy) = (curve(s.lx), curve(s.ly));
        if vx != 0.0 || vy != 0.0 {
            if !self.stick {
                self.stick = true;
                out.push(Out::Stick(true));
            }
            self.rest.0 += vx * SPEED * dt;
            self.rest.1 += vy * SPEED * dt;
            let (dx, dy) = (self.rest.0.trunc(), self.rest.1.trunc());
            self.rest.0 -= dx;
            self.rest.1 -= dy;
            if dx != 0.0 || dy != 0.0 {
                out.push(Out::Move(dx as i32, dy as i32));
            }
        }
        let w = curve(s.ry);
        if w != 0.0 {
            self.rest.2 += -w * WHEEL * dt;
            let n = self.rest.2.trunc();
            self.rest.2 -= n;
            if n != 0.0 {
                out.push(Out::Wheel(n as i32));
            }
        }
        if s.dpad && !p.dpad && self.stick {
            self.stick = false;
            out.push(Out::Stick(false));
        }
        if s.a && !p.a && (self.stick || browser) {
            self.down = true;
            out.push(Out::Click(true));
        }
        // Solta o que apertou, mesmo se o modo mudou no meio: o botão não fica preso.
        if !s.a && p.a && self.down {
            self.down = false;
            out.push(Out::Click(false));
        }
        if browser {
            if s.lb && !p.lb {
                out.push(Out::Prev);
            }
            if s.rb && !p.rb {
                out.push(Out::Next);
            }
            if s.b && !p.b {
                out.push(Out::Back);
            }
        }
        out
    }
}

/// Manda o que `step` pediu para o Windows (`SendInput`): o cursor e a roda reais.
#[cfg(windows)]
pub fn send(o: Out) {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MOVE,
        MOUSEEVENTF_WHEEL, MOUSEINPUT, MOUSE_EVENT_FLAGS,
    };
    let (dx, dy, data, flags): (i32, i32, i32, MOUSE_EVENT_FLAGS) = match o {
        Out::Move(x, y) => (x, y, 0, MOUSEEVENTF_MOVE),
        Out::Wheel(n) => (0, 0, n, MOUSEEVENTF_WHEEL),
        Out::Click(true) => (0, 0, 0, MOUSEEVENTF_LEFTDOWN),
        Out::Click(false) => (0, 0, 0, MOUSEEVENTF_LEFTUP),
        _ => return,
    };
    let input = INPUT {
        r#type: INPUT_MOUSE,
        Anonymous: INPUT_0 {
            mi: MOUSEINPUT { dx, dy, mouseData: data as u32, dwFlags: flags, time: 0, dwExtraInfo: 0 },
        },
    };
    // SAFETY: um INPUT montado aqui, com o tamanho certo.
    unsafe { SendInput(&[input], std::mem::size_of::<INPUT>() as i32) };
}

#[cfg(not(windows))]
pub fn send(_o: Out) {}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(m: &mut PadMouse, s: Snap, browser: bool) -> Vec<Out> {
        m.step(s, 0.1, browser)
    }

    fn primed() -> PadMouse {
        let mut m = PadMouse::default();
        m.step(Snap::default(), 0.1, false);
        m
    }

    #[test]
    fn first_frame_only_registers() {
        let mut m = PadMouse::default();
        assert!(m.step(Snap { a: true, lx: 1.0, ..Default::default() }, 0.1, true).is_empty());
    }

    #[test]
    fn left_stick_moves_and_takes_over_until_dpad() {
        let mut m = primed();
        let out = run(&mut m, Snap { lx: 1.0, ly: -1.0, ..Default::default() }, false);
        assert_eq!(out, vec![Out::Stick(true), Out::Move(150, -150)]);
        // Zona morta: parado.
        assert!(run(&mut m, Snap { lx: 0.1, ..Default::default() }, false).is_empty());
        // Com o cursor apontando, o A clica.
        assert_eq!(run(&mut m, Snap { a: true, ..Default::default() }, false), vec![Out::Click(true)]);
        assert_eq!(run(&mut m, Snap::default(), false), vec![Out::Click(false)]);
        // O direcional devolve à tela, e o A deixa de clicar.
        assert_eq!(run(&mut m, Snap { dpad: true, ..Default::default() }, false), vec![Out::Stick(false)]);
        assert!(run(&mut m, Snap { a: true, ..Default::default() }, false).is_empty());
    }

    #[test]
    fn idle_means_step_is_silent_whatever_browser() {
        let m = PadMouse::default();
        assert!(!m.idle(Snap::default()), "o primeiro quadro ainda registra");
        let mut m = primed();
        // Analógico com folga dentro da zona morta e nada apertado: parado.
        assert!(m.idle(Snap { lx: 0.1, ry: -0.1, ..Default::default() }));
        assert!(!m.idle(Snap { lx: 1.0, ..Default::default() }));
        assert!(!m.idle(Snap { b: true, ..Default::default() }));
        run(&mut m, Snap { b: true, ..Default::default() }, true);
        // Segurando o B: sem borda, nada sai; soltar é borda.
        assert!(m.idle(Snap { b: true, ..Default::default() }));
        assert!(!m.idle(Snap::default()));
        for browser in [false, true] {
            let mut m = primed();
            let s = Snap { lx: 0.1, ..Default::default() };
            assert!(m.idle(s) && run(&mut m, s, browser).is_empty());
        }
    }

    #[test]
    fn right_stick_scrolls_up_when_pushed_up() {
        let mut m = primed();
        let out = run(&mut m, Snap { ry: -1.0, ..Default::default() }, false);
        assert_eq!(out, vec![Out::Wheel(240)]);
    }

    #[test]
    fn browser_gets_shoulders_back_and_clicks() {
        let mut m = primed();
        let out = run(&mut m, Snap { lb: true, b: true, a: true, ..Default::default() }, true);
        assert_eq!(out, vec![Out::Click(true), Out::Prev, Out::Back]);
        // Fora do navegador os ombros são da tela.
        let mut m = primed();
        assert!(run(&mut m, Snap { rb: true, ..Default::default() }, false).is_empty());
    }

    #[test]
    fn a_pad_connects_only_after_the_first_look() {
        let mut a = Arrivals::default();
        let on = |pads: &[u32]| pads.iter().copied().collect::<HashSet<_>>();
        // Já ligado quando o launcher abriu; continuar ligado também não é conectar.
        assert!(!a.arrived(on(&[0])));
        assert!(!a.arrived(on(&[0])));
        assert!(a.arrived(on(&[0, 1])));
        // Sair não conta; voltar conta.
        assert!(!a.arrived(on(&[1])));
        assert!(a.arrived(on(&[0, 1])));
        // Abrir sem controle: o primeiro que ligar conta.
        let mut a = Arrivals::default();
        assert!(!a.arrived(on(&[])));
        assert!(a.arrived(on(&[2])));
    }

    #[test]
    fn xinput_y_is_flipped_and_pads_merge() {
        let s = Snap::from_xinput(0x1000 | 0x0001, [0, 32767, 0, 0]);
        assert_eq!((s.ly, s.a, s.dpad), (-1.0, true, true));
        publish(900, Some(Snap { lx: 0.5, ..Default::default() }));
        publish(901, Some(Snap { lx: -0.9, b: true, ..Default::default() }));
        let c = current();
        assert_eq!((c.lx, c.b), (-0.9, true));
        publish(900, None);
        publish(901, None);
    }
}
