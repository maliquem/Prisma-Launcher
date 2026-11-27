//! Controles da Sony (DualSense e DualShock 4) lidos direto pelo HID.
//!
//! Pelo Bluetooth o WebView2 (e o Edge) não mostram esses controles na Gamepad API, então a tela
//! cheia ficava surda a eles. Aqui cada controle vira um estado no mapeamento "standard" da
//! Gamepad API, para a tela tratar igual aos outros. Só lê: nada é gravado no controle.
//! Formato dos relatórios como o Prisma (`src/sys/pads.rs` de lá) e o hid-playstation do Linux.

/// Um controle no mapeamento "standard": 17 botões (16 é o PS) e 4 eixos (y positivo para baixo).
#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize)]
pub struct PadState {
    pub buttons: [bool; 17],
    pub axes: [f32; 4],
}

/// `Some(true)` para DualSense (e Edge), `Some(false)` para DualShock 4, `None` para o resto.
pub fn family(vid: u16, pid: u16) -> Option<bool> {
    match (vid, pid) {
        (0x054c, 0x0ce6 | 0x0df2) => Some(true),
        (0x054c, 0x05c4 | 0x09cc | 0x0ba0) => Some(false),
        _ => None,
    }
}

fn stick(b: u8) -> f32 {
    // Arredondado em décimos: o tremor do analógico não vira um evento por relatório.
    ((b as f32 - 127.5) / 127.5 * 10.0).round() / 10.0
}

/// Lê um relatório de entrada. `ds` é DualSense; `bt` é Bluetooth. USB: 0x01 completo.
/// Bluetooth: 0x01 é o modo simples; 0x31 (DualSense) e 0x11 (DualShock 4) chegam quando outro
/// programa (a Steam, o Prisma) ligou o modo completo.
pub fn parse(ds: bool, bt: bool, r: &[u8]) -> Option<PadState> {
    // Início dos analógicos e se o desenho é o do DualSense (gatilhos antes dos botões).
    let (o, ds_layout) = match (ds, bt, *r.first()?) {
        (true, false, 0x01) => (1, true),
        // A entrada de verdade do 0x31 tem a marca 1; a marca 2 é áudio, não botões.
        (true, _, 0x31) if r.get(1)? & 0x0f == 0x01 => (2, true),
        (_, _, 0x01) => (1, false),
        (false, _, 0x11) => (3, false),
        _ => return None,
    };
    let b = if ds_layout { o + 7 } else { o + 4 };
    let (b0, b1, b2) = (*r.get(b)?, *r.get(b + 1)?, *r.get(b + 2)?);
    let mut s = PadState { buttons: [false; 17], axes: [0.0; 4] };
    for (i, a) in s.axes.iter_mut().enumerate() {
        *a = stick(*r.get(o + i)?);
    }
    let bit = |v: u8, m: u8| v & m != 0;
    // Quadrado é o oeste (2), X o sul (0), círculo o leste (1), triângulo o norte (3).
    s.buttons[2] = bit(b0, 0x10);
    s.buttons[0] = bit(b0, 0x20);
    s.buttons[1] = bit(b0, 0x40);
    s.buttons[3] = bit(b0, 0x80);
    // L1, R1, L2, R2, Create/Share, Options, L3, R3 seguem a ordem do "standard" (4 a 11).
    for i in 0..8 {
        s.buttons[4 + i] = bit(b1, 1 << i);
    }
    let hat = b0 & 0x0f;
    s.buttons[12] = matches!(hat, 7 | 0 | 1);
    s.buttons[15] = matches!(hat, 1..=3);
    s.buttons[13] = matches!(hat, 3..=5);
    s.buttons[14] = matches!(hat, 5..=7);
    s.buttons[16] = bit(b2, 0x01);
    Some(s)
}

/// Observa os controles da Sony ligados e chama `on_change(id, estado)` quando a entrada muda,
/// e `None` quando o controle sai. Cada controle tem uma thread parada na leitura.
/// `on_connect`: um controle acabou de ligar.
#[cfg(windows)]
pub fn watch(on_change: impl Fn(u32, Option<PadState>) + Send + Sync + 'static, on_connect: impl Fn() + Send + 'static) {
    use std::collections::HashSet;
    use std::sync::{Arc, Mutex};
    let on_change = Arc::new(on_change);
    let open: Arc<Mutex<HashSet<String>>> = Arc::default();
    std::thread::spawn(move || {
        let mut next_id = 0u32;
        let mut arrivals = super::pad_mouse::Arrivals::default();
        loop {
            let found = win::devices();
            if arrivals.arrived(found.iter().map(|(p, _)| p.clone()).collect::<HashSet<_>>()) {
                on_connect();
            }
            for (path, ds) in found {
                if !open.lock().unwrap().insert(path.clone()) {
                    continue;
                }
                let (id, on_change, open) = (next_id, on_change.clone(), open.clone());
                next_id += 1;
                std::thread::spawn(move || {
                    let mut activity = super::input::PadActivity::default();
                    win::read_loop(&path, ds, |s| {
                        let buttons = s.buttons.iter().enumerate().fold(0u32, |m, (i, b)| m | (u32::from(*b) << i));
                        let [a, b, c, d] = s.axes;
                        if activity.changed(buttons, [a, b, c, d, 0.0, 0.0]) {
                            super::input::note_input();
                        }
                        on_change(id, Some(s))
                    });
                    on_change(id, None);
                    open.lock().unwrap().remove(&path);
                });
            }
            std::thread::sleep(std::time::Duration::from_secs(2));
        }
    });
}

#[cfg(windows)]
mod win {
    use super::{family, parse, PadState};
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::Devices::DeviceAndDriverInstallation::*;
    use windows::Win32::Devices::HumanInterfaceDevice::*;
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::Storage::FileSystem::*;

    fn open(path: &str, access: u32) -> Option<HANDLE> {
        unsafe {
            CreateFileW(
                &HSTRING::from(path),
                access,
                FILE_SHARE_READ | FILE_SHARE_WRITE,
                None,
                OPEN_EXISTING,
                FILE_FLAGS_AND_ATTRIBUTES(0),
                None,
            )
            .ok()
        }
    }

    /// Caminho e família (DualSense ou não) de cada controle da Sony presente.
    pub fn devices() -> Vec<(String, bool)> {
        let mut out = vec![];
        unsafe {
            let guid = HidD_GetHidGuid();
            let Ok(set) = SetupDiGetClassDevsW(Some(&guid), None, None, DIGCF_PRESENT | DIGCF_DEVICEINTERFACE) else {
                return out;
            };
            for i in 0.. {
                let mut d = SP_DEVICE_INTERFACE_DATA {
                    cbSize: std::mem::size_of::<SP_DEVICE_INTERFACE_DATA>() as u32,
                    ..Default::default()
                };
                if SetupDiEnumDeviceInterfaces(set, None, &guid, i, &mut d).is_err() {
                    break;
                }
                let mut buf = vec![0u64; 260];
                let detail = buf.as_mut_ptr() as *mut SP_DEVICE_INTERFACE_DETAIL_DATA_W;
                (*detail).cbSize = std::mem::size_of::<SP_DEVICE_INTERFACE_DETAIL_DATA_W>() as u32;
                if SetupDiGetDeviceInterfaceDetailW(set, &d, Some(detail), (buf.len() * 8) as u32, None, None).is_err() {
                    continue;
                }
                let path = PCWSTR((*detail).DevicePath.as_ptr()).to_string().unwrap_or_default();
                let Some(h) = open(&path, 0) else { continue };
                let mut a = HIDD_ATTRIBUTES { Size: std::mem::size_of::<HIDD_ATTRIBUTES>() as u32, ..Default::default() };
                let got = HidD_GetAttributes(h, &mut a);
                let _ = CloseHandle(h);
                if let Some(ds) = got.then(|| family(a.VendorID, a.ProductID)).flatten() {
                    out.push((path, ds));
                }
            }
            let _ = SetupDiDestroyDeviceInfoList(set);
        }
        out
    }

    /// Lê até o controle sair, mandando só as mudanças.
    pub fn read_loop(path: &str, ds: bool, mut send: impl FnMut(PadState)) {
        let p = path.to_ascii_lowercase();
        let bt = p.contains("00001124-0000-1000-8000-00805f9b34fb") || p.contains("00001812-0000-1000-8000-00805f9b34fb");
        let Some(h) = open(path, FILE_GENERIC_READ.0) else { return };
        let mut buf = [0u8; 1024];
        let mut last = None;
        loop {
            let mut n = 0u32;
            if unsafe { ReadFile(h, Some(&mut buf), Some(&mut n), None) }.is_err() {
                break;
            }
            if let Some(s) = parse(ds, bt, &buf[..n as usize]) {
                if last != Some(s) {
                    last = Some(s);
                    send(s);
                }
            }
        }
        unsafe {
            let _ = CloseHandle(h);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pressed(s: &PadState) -> Vec<usize> {
        (0..17).filter(|&i| s.buttons[i]).collect()
    }

    /// Relatório USB do DualSense: analógicos em 1..4, gatilhos em 5..6, botões em 8..10.
    fn ds_usb(b0: u8, b1: u8, b2: u8) -> Vec<u8> {
        let mut r = vec![0u8; 64];
        r[0] = 0x01;
        r[1..5].copy_from_slice(&[128, 128, 128, 128]);
        r[8..11].copy_from_slice(&[b0, b1, b2]);
        r
    }

    #[test]
    fn dualsense_usb_cross_and_dpad() {
        // X (0x20) com o direcional para baixo e esquerda (5).
        let s = parse(true, false, &ds_usb(0x20 | 5, 0, 0)).unwrap();
        assert_eq!(pressed(&s), vec![0, 13, 14]);
    }

    #[test]
    fn dualsense_neutral_hat_shoulders_and_ps() {
        // Direcional solto é 8; L1 (bit 0) e Options (bit 5); PS no byte 2.
        let s = parse(true, false, &ds_usb(8, 0x21, 0x01)).unwrap();
        assert_eq!(pressed(&s), vec![4, 9, 16]);
        assert_eq!(s.axes, [0.0; 4]);
    }

    #[test]
    fn bluetooth_simple_and_full_reports() {
        // Modo simples (0x01, 10 bytes): botões em 5..7; círculo e analógico esquerdo para cima.
        let simple = [0x01, 128, 0, 128, 128, 0x40 | 8, 0, 0, 0, 0];
        let s = parse(true, true, &simple).unwrap();
        assert_eq!(pressed(&s), vec![1]);
        assert_eq!(s.axes[1], -1.0);
        // Modo completo (0x31, marca 1): tudo um byte adiante do USB.
        let mut full = vec![0u8; 78];
        full[0] = 0x31;
        full[1] = 0x01;
        full[2..6].copy_from_slice(&[128, 128, 255, 128]);
        full[9] = 0x80 | 8;
        let s = parse(true, true, &full).unwrap();
        assert_eq!(pressed(&s), vec![3]);
        assert_eq!(s.axes[2], 1.0);
        // Marca 2 é áudio, não entrada.
        full[1] = 0x02;
        assert!(parse(true, true, &full).is_none());
    }

    #[test]
    fn dualshock4_layout() {
        // DS4 USB: botões logo depois dos analógicos (5..7); o byte 7 tem contador nos bits de cima.
        let mut r = vec![0u8; 64];
        r[0] = 0x01;
        r[1..5].copy_from_slice(&[128, 128, 128, 128]);
        r[5] = 0x10;
        r[7] = 0xfc;
        assert_eq!(pressed(&parse(false, false, &r).unwrap()), vec![2, 12]);
    }

    #[test]
    fn only_sony_pads() {
        assert_eq!(family(0x054c, 0x0ce6), Some(true));
        assert_eq!(family(0x054c, 0x09cc), Some(false));
        assert_eq!(family(0x045e, 0x0b13), None);
    }
}
