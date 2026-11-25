//! Janela do jogo para o overlay (Plano 11): achar a janela pelo pid, o monitor dela, se ela
//! está em primeiro plano, devolver o foco, tela cheia exclusiva e uma foto do monitor para o
//! fundo borrado. Fora do Windows tudo responde "não sei".

use std::path::Path;

/// Retângulo do monitor em pixels físicos: x, y, largura, altura.
pub type Rect = (i32, i32, u32, u32);

#[cfg(windows)]
mod win {
    use std::path::Path;

    use image::{RgbImage, imageops};
    use windows::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows::Win32::Graphics::Gdi::{
        BI_RGB, BITMAPINFO, BITMAPINFOHEADER, BitBlt, CreateCompatibleBitmap, CreateCompatibleDC,
        DIB_RGB_COLORS, DeleteDC, DeleteObject, GetDC, GetDIBits, GetMonitorInfoW, HGDIOBJ,
        MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromWindow, ReleaseDC, SRCCOPY, SelectObject,
    };
    use windows::Win32::UI::Shell::{
        QUNS_BUSY, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN, SHQueryUserNotificationState,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GW_OWNER, GetForegroundWindow, GetWindow, GetWindowThreadProcessId, IsWindowVisible,
        SetForegroundWindow,
    };
    use windows::core::BOOL;

    use super::Rect;

    fn pid_of(h: HWND) -> u32 {
        let mut pid = 0u32;
        // SAFETY: `h` veio do sistema; `pid` vive até o fim da chamada.
        unsafe { GetWindowThreadProcessId(h, Some(&mut pid)) };
        pid
    }

    /// Primeira janela visível, sem dona, de um dos pids.
    pub fn main_window(pids: &[u32]) -> Option<isize> {
        struct Find<'a> {
            pids: &'a [u32],
            found: Option<isize>,
        }
        unsafe extern "system" fn each(h: HWND, l: LPARAM) -> BOOL {
            // SAFETY: `l` é o `&mut Find` passado abaixo, vivo durante o `EnumWindows`.
            let f = unsafe { &mut *(l.0 as *mut Find) };
            let visible = unsafe { IsWindowVisible(h) }.as_bool();
            let owned = unsafe { GetWindow(h, GW_OWNER) }.is_ok_and(|o| !o.is_invalid());
            if visible && !owned && f.pids.contains(&pid_of(h)) {
                f.found = Some(h.0 as isize);
                return false.into();
            }
            true.into()
        }
        let mut f = Find { pids, found: None };
        // SAFETY: o callback só usa `f`, que vive até o retorno.
        let _ = unsafe { EnumWindows(Some(each), LPARAM(&mut f as *mut Find as isize)) };
        f.found
    }

    pub fn foreground_pid() -> Option<u32> {
        // SAFETY: sem argumentos.
        let h = unsafe { GetForegroundWindow() };
        (!h.is_invalid()).then(|| pid_of(h))
    }

    pub fn focus(hwnd: isize) -> bool {
        // SAFETY: uma janela que já fechou só faz a chamada falhar.
        unsafe { SetForegroundWindow(HWND(hwnd as *mut _)) }.as_bool()
    }

    pub fn monitor_of(hwnd: isize) -> Option<Rect> {
        // SAFETY: `info` vive durante a chamada e tem `cbSize` certo.
        unsafe {
            let m = MonitorFromWindow(HWND(hwnd as *mut _), MONITOR_DEFAULTTONEAREST);
            let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
            if !GetMonitorInfoW(m, &mut info).as_bool() {
                return None;
            }
            let RECT { left, top, right, bottom } = info.rcMonitor;
            Some((left, top, (right - left) as u32, (bottom - top) as u32))
        }
    }

    pub fn exclusive_fullscreen() -> bool {
        // SAFETY: sem ponteiros além do retorno.
        unsafe { SHQueryUserNotificationState() }.is_ok_and(|s| s == QUNS_RUNNING_D3D_FULL_SCREEN)
    }

    /// O Windows vê um programa em tela cheia (sem bordas ou exclusiva, vídeo) ou uma apresentação.
    pub fn fullscreen_app() -> bool {
        // SAFETY: sem ponteiros além do retorno.
        unsafe { SHQueryUserNotificationState() }.is_ok_and(|s| {
            [QUNS_BUSY, QUNS_RUNNING_D3D_FULL_SCREEN, QUNS_PRESENTATION_MODE].contains(&s)
        })
    }

    /// Foto do retângulo da tela, reduzida para `max_w` de largura, em JPEG.
    pub fn shot(r: Rect, max_w: u32, out: &Path) -> bool {
        let (x, y, w, h) = r;
        if w == 0 || h == 0 {
            return false;
        }
        // SAFETY: cada objeto GDI criado aqui é solto antes de sair; `buf` tem w*h*4 bytes.
        let bgra = unsafe {
            let screen = GetDC(None);
            let dc = CreateCompatibleDC(Some(screen));
            let bmp = CreateCompatibleBitmap(screen, w as i32, h as i32);
            let old = SelectObject(dc, HGDIOBJ(bmp.0));
            let ok = BitBlt(dc, 0, 0, w as i32, h as i32, Some(screen), x, y, SRCCOPY).is_ok();
            let mut info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: w as i32,
                    biHeight: -(h as i32),
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut buf = vec![0u8; (w * h * 4) as usize];
            let lines = if ok {
                GetDIBits(dc, bmp, 0, h, Some(buf.as_mut_ptr().cast()), &mut info, DIB_RGB_COLORS)
            } else {
                0
            };
            SelectObject(dc, old);
            let _ = DeleteObject(HGDIOBJ(bmp.0));
            let _ = DeleteDC(dc);
            ReleaseDC(None, screen);
            if lines == 0 {
                return false;
            }
            buf
        };
        let rgb: Vec<u8> = bgra.chunks_exact(4).flat_map(|p| [p[2], p[1], p[0]]).collect();
        let Some(img) = RgbImage::from_raw(w, h, rgb) else { return false };
        let nw = max_w.min(w);
        let nh = (h as u64 * nw as u64 / w as u64) as u32;
        let small = imageops::resize(&img, nw, nh.max(1), imageops::FilterType::Triangle);
        small.save_with_format(out, image::ImageFormat::Jpeg).is_ok()
    }
}

#[cfg(windows)]
pub use win::{exclusive_fullscreen, focus, foreground_pid, fullscreen_app, main_window, monitor_of};

#[cfg(windows)]
pub fn shot(r: Rect, max_w: u32, out: &Path) -> bool {
    win::shot(r, max_w, out)
}

#[cfg(not(windows))]
pub fn main_window(_pids: &[u32]) -> Option<isize> {
    None
}
#[cfg(not(windows))]
pub fn foreground_pid() -> Option<u32> {
    None
}
#[cfg(not(windows))]
pub fn focus(_hwnd: isize) -> bool {
    false
}
#[cfg(not(windows))]
pub fn monitor_of(_hwnd: isize) -> Option<Rect> {
    None
}
#[cfg(not(windows))]
pub fn exclusive_fullscreen() -> bool {
    false
}
#[cfg(not(windows))]
pub fn fullscreen_app() -> bool {
    false
}
#[cfg(not(windows))]
pub fn shot(_r: Rect, _max_w: u32, _out: &Path) -> bool {
    false
}
