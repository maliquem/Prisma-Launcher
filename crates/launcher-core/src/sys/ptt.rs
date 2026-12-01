//! Detecção global da tecla do Aperte-para-Falar (PTT) sem depender do foco do launcher e sem
//! engolir a tecla do jogo em execução.

/// Converte um `KeyboardEvent.code` da Web em Virtual-Key (`VK_*`) do Windows.
pub fn code_to_vk(code: &str) -> Option<u16> {
    if let Some(rest) = code.strip_prefix("Key")
        && rest.len() == 1
    {
        let b = rest.as_bytes()[0];
        if b.is_ascii_uppercase() {
            return Some(u16::from(b));
        }
    }
    if let Some(rest) = code.strip_prefix("Digit")
        && rest.len() == 1
    {
        let b = rest.as_bytes()[0];
        if b.is_ascii_digit() {
            return Some(u16::from(b));
        }
    }
    if let Some(rest) = code.strip_prefix("F")
        && let Ok(n) = rest.parse::<u16>()
        && (1..=24).contains(&n)
    {
        return Some(0x70 + n - 1);
    }
    if let Some(rest) = code.strip_prefix("Numpad")
        && rest.len() == 1
    {
        let b = rest.as_bytes()[0];
        if b.is_ascii_digit() {
            return Some(0x60 + u16::from(b - b'0'));
        }
    }
    Some(match code {
        "Space" => 0x20,
        "Tab" => 0x09,
        "Enter" | "NumpadEnter" => 0x0D,
        "Backspace" => 0x08,
        "CapsLock" => 0x14,
        "NumLock" => 0x90,
        "ScrollLock" => 0x91,
        "Pause" => 0x13,
        "ShiftLeft" => 0xA0,
        "ShiftRight" => 0xA1,
        "ControlLeft" => 0xA2,
        "ControlRight" => 0xA3,
        "AltLeft" => 0xA4,
        "AltRight" => 0xA5,
        "MetaLeft" => 0x5B,
        "MetaRight" => 0x5C,
        "Insert" => 0x2D,
        "Delete" => 0x2E,
        "Home" => 0x24,
        "End" => 0x23,
        "PageUp" => 0x21,
        "PageDown" => 0x22,
        "ArrowLeft" => 0x25,
        "ArrowUp" => 0x26,
        "ArrowRight" => 0x27,
        "ArrowDown" => 0x28,
        "NumpadMultiply" => 0x6A,
        "NumpadAdd" => 0x6B,
        "NumpadSubtract" => 0x6D,
        "NumpadDecimal" => 0x6E,
        "NumpadDivide" => 0x6F,
        "Semicolon" => 0xBA,
        "Equal" => 0xBB,
        "Comma" => 0xBC,
        "Minus" => 0xBD,
        "Period" => 0xBE,
        "Slash" => 0xBF,
        "Backquote" => 0xC0,
        "IntlRo" => 0xC1,
        "BracketLeft" => 0xDB,
        "Backslash" => 0xDC,
        "BracketRight" => 0xDD,
        "Quote" => 0xDE,
        "IntlBackslash" => 0xE2,
        "Mouse2" => 0x04,
        "Mouse3" | "XButton1" => 0x05,
        "Mouse4" | "XButton2" => 0x06,
        _ => return None,
    })
}

/// Estado instantâneo da tecla física sem interceptar o evento do jogo.
#[cfg(windows)]
pub fn is_vk_down(vk: u16) -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;
    // SAFETY: `GetAsyncKeyState` apenas lê o estado global do teclado sem alocar nem manter ponteiros.
    unsafe { (GetAsyncKeyState(i32::from(vk)) as u16 & 0x8000) != 0 }
}

#[cfg(not(windows))]
pub fn is_vk_down(_vk: u16) -> bool {
    false
}

/// Máquina de estado da transmissão: devolve `Some(muted)` só quando o microfone precisa abrir/fechar.
#[derive(Debug, Default)]
pub struct PttTracker {
    open: bool,
}

impl PttTracker {
    pub fn new(initial_open: bool) -> Self {
        Self { open: initial_open }
    }

    pub fn step(&mut self, down: bool, typing: bool) -> Option<bool> {
        let want_open = down && !typing;
        (want_open != self.open).then(|| {
            self.open = want_open;
            !want_open
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_letters_digits_fkeys_modifiers_and_abnt2() {
        assert_eq!(code_to_vk("KeyV"), Some(0x56));
        assert_eq!(code_to_vk("Digit4"), Some(0x34));
        assert_eq!(code_to_vk("F1"), Some(0x70));
        assert_eq!(code_to_vk("F12"), Some(0x7B));
        assert_eq!(code_to_vk("F24"), Some(0x87));
        assert_eq!(code_to_vk("F25"), None);
        assert_eq!(code_to_vk("Space"), Some(0x20));
        assert_eq!(code_to_vk("ShiftLeft"), Some(0xA0));
        assert_eq!(code_to_vk("ControlRight"), Some(0xA3));
        assert_eq!(code_to_vk("AltRight"), Some(0xA5));
        assert_eq!(code_to_vk("IntlRo"), Some(0xC1));
        assert_eq!(code_to_vk("IntlBackslash"), Some(0xE2));
        assert_eq!(code_to_vk("Numpad0"), Some(0x60));
        assert_eq!(code_to_vk(""), None);
        assert_eq!(code_to_vk("UnknownKey"), None);
    }

    #[test]
    fn tracker_transitions_respect_typing_and_deduplicate() {
        let mut t = PttTracker::new(false);
        assert_eq!(t.step(false, false), None);
        assert_eq!(t.step(true, false), Some(false)); // unmuted
        assert_eq!(t.step(true, false), None);
        assert_eq!(t.step(true, true), Some(true)); // typing inside launcher mutes
        assert_eq!(t.step(false, true), None);
        assert_eq!(t.step(false, false), None);
        assert_eq!(t.step(true, false), Some(false));
        assert_eq!(t.step(false, false), Some(true));
    }
}
