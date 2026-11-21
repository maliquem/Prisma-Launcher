//! Miniaturas de capturas pelo shell do Windows (imagens e vídeos), atrás de uma trait com versão
//! falsa para testes. Também acha a pasta Vídeos do usuário.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use image::{DynamicImage, ImageFormat, RgbImage};

use crate::media::jpeg_of_width;

/// Gera a miniatura de um arquivo como JPEG com `width` px de largura; `None` se não conseguir.
pub trait Thumbnailer: Send + Sync {
    fn thumbnail(&self, path: &Path, width: u32) -> Option<Vec<u8>>;
}

/// Miniaturas do shell (as mesmas do Explorador): servem para imagens e vídeos.
#[cfg(windows)]
#[derive(Clone, Copy, Debug, Default)]
pub struct ShellThumbnailer;

#[cfg(windows)]
impl Thumbnailer for ShellThumbnailer {
    fn thumbnail(&self, path: &Path, width: u32) -> Option<Vec<u8>> {
        if width == 0 {
            return None;
        }
        // O shell não aceita barras normais (`SHCreateItemFromParsingName` falha).
        let fixed;
        let path = if path.to_string_lossy().contains('/') {
            fixed = PathBuf::from(path.to_string_lossy().replace('/', "\\"));
            fixed.as_path()
        } else {
            path
        };
        let _com = win::Com::init();
        let img = match win::shell_image(path, width) {
            Ok(img) => img,
            Err(e) => {
                tracing::debug!(path = %path.display(), error = %e, "miniatura do shell falhou");
                return None;
            }
        };
        jpeg_of_width(&DynamicImage::ImageRgb8(img), width)
    }
}

/// Pasta Vídeos do usuário (`FOLDERID_Videos`).
#[cfg(windows)]
pub fn videos_folder() -> Option<PathBuf> {
    win::videos_folder()
}

/// Pasta Documentos do usuário (`FOLDERID_Documents`, segue o redirecionamento do OneDrive).
#[cfg(windows)]
pub fn documents_folder() -> Option<PathBuf> {
    win::documents_folder()
}

/// Guarda de COM por thread, usada também por `ShellExecuteW`.
#[cfg(windows)]
pub(crate) use win::Com;

#[cfg(windows)]
mod win {
    use std::ffi::c_void;
    use std::path::{Path, PathBuf};

    use image::RgbImage;
    use windows::Win32::Foundation::SIZE;
    use windows::Win32::Graphics::Gdi::{
        BI_RGB, BITMAP, BITMAPINFO, BITMAPINFOHEADER, CreateCompatibleDC, DIB_RGB_COLORS, DeleteDC,
        DeleteObject, GetDIBits, GetObjectW, HBITMAP, HGDIOBJ,
    };
    use windows::Win32::System::Com::{
        COINIT_APARTMENTTHREADED, CoInitializeEx, CoTaskMemFree, CoUninitialize,
    };
    use windows::Win32::UI::Shell::{
        FOLDERID_Documents, FOLDERID_Videos, IShellItemImageFactory, KF_FLAG_DEFAULT, SHCreateItemFromParsingName,
        SHGetKnownFolderPath, SIIGBF_BIGGERSIZEOK, SIIGBF_RESIZETOFIT,
    };
    use windows::core::HSTRING;

    /// COM iniciado nesta thread (apartamento único); `CoUninitialize` ao sair, só se o
    /// `CoInitializeEx` deu certo (thread já em outro modo continua como está).
    pub(crate) struct Com(bool);

    impl Com {
        pub(crate) fn init() -> Com {
            // SAFETY: sem ponteiros; o par init/uninit fica na mesma thread pelo `Drop`.
            let hr = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
            Com(hr.is_ok())
        }
    }

    impl Drop for Com {
        fn drop(&mut self) {
            if self.0 {
                // SAFETY: equilibra o `CoInitializeEx` bem-sucedido desta mesma thread.
                unsafe { CoUninitialize() };
            }
        }
    }

    /// Libera o HBITMAP ao sair.
    struct Bitmap(HBITMAP);

    impl Drop for Bitmap {
        fn drop(&mut self) {
            // SAFETY: o bitmap é nosso (veio de `GetImage`) e não é usado depois.
            unsafe {
                let _ = DeleteObject(HGDIOBJ::from(self.0));
            }
        }
    }

    pub(super) fn shell_image(path: &Path, width: u32) -> windows::core::Result<RgbImage> {
        let height = (width * 9 / 16).max(1);
        let size = SIZE {
            cx: width as i32,
            cy: height as i32,
        };
        // SAFETY: o caminho é um HSTRING válido durante a chamada; o resultado é uma interface COM
        // com contagem de referência própria.
        let bitmap = unsafe {
            let factory: IShellItemImageFactory =
                SHCreateItemFromParsingName(&HSTRING::from(path.as_os_str()), None)?;
            Bitmap(factory.GetImage(size, SIIGBF_RESIZETOFIT | SIIGBF_BIGGERSIZEOK)?)
        };
        to_rgb(&bitmap)
    }

    fn to_rgb(bitmap: &Bitmap) -> windows::core::Result<RgbImage> {
        let fail = || windows::core::Error::from(windows::Win32::Foundation::E_FAIL);
        let mut info = BITMAP::default();
        // SAFETY: `info` é um BITMAP do tamanho informado.
        let n = unsafe {
            GetObjectW(
                HGDIOBJ::from(bitmap.0),
                size_of::<BITMAP>() as i32,
                Some(&mut info as *mut BITMAP as *mut c_void),
            )
        };
        if n == 0 || info.bmWidth <= 0 || info.bmHeight == 0 {
            return Err(fail());
        }
        let (w, h) = (info.bmWidth as u32, info.bmHeight.unsigned_abs());
        let mut bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: w as i32,
                // Negativo: linhas de cima para baixo.
                biHeight: -(h as i32),
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        let mut bgra = vec![0u8; w as usize * h as usize * 4];
        // SAFETY: o DC é nosso e liberado logo depois; `bgra` tem w*h*4 bytes, o que um DIB de
        // 32 bits e `h` linhas ocupa.
        let lines = unsafe {
            let dc = CreateCompatibleDC(None);
            let lines = GetDIBits(
                dc,
                bitmap.0,
                0,
                h,
                Some(bgra.as_mut_ptr() as *mut c_void),
                &mut bmi,
                DIB_RGB_COLORS,
            );
            let _ = DeleteDC(dc);
            lines
        };
        if lines != h as i32 {
            return Err(fail());
        }
        Ok(super::bgra_to_rgb(w, h, &bgra))
    }

    pub(super) fn videos_folder() -> Option<PathBuf> {
        known_folder(&FOLDERID_Videos)
    }

    pub(super) fn documents_folder() -> Option<PathBuf> {
        known_folder(&FOLDERID_Documents)
    }

    fn known_folder(id: &windows::core::GUID) -> Option<PathBuf> {
        // SAFETY: o PWSTR devolvido é nosso e liberado com `CoTaskMemFree` depois da cópia.
        unsafe {
            let p = SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None).ok()?;
            let s = p.to_string();
            CoTaskMemFree(Some(p.0 as *const c_void));
            s.ok().filter(|s| !s.is_empty()).map(PathBuf::from)
        }
    }
}

/// BGRA → RGB; o alfa é descartado (JPEG não tem transparência).
#[cfg_attr(not(windows), allow(dead_code))]
fn bgra_to_rgb(w: u32, h: u32, bgra: &[u8]) -> RgbImage {
    let rgb = bgra
        .as_chunks::<4>()
        .0
        .iter()
        .flat_map(|&[b, g, r, _]| [r, g, b])
        .collect();
    RgbImage::from_raw(w, h, rgb).unwrap_or_else(|| RgbImage::new(w, h))
}

/// Grava as chamadas e devolve um JPEG 4×4; caminhos com `fail` devolvem `None`.
#[derive(Default)]
pub struct FakeThumbnailer(Mutex<Vec<PathBuf>>);

impl FakeThumbnailer {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn calls(&self) -> Vec<PathBuf> {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
}

impl Thumbnailer for FakeThumbnailer {
    fn thumbnail(&self, path: &Path, _width: u32) -> Option<Vec<u8>> {
        self.0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .push(path.to_path_buf());
        if path.to_string_lossy().contains("fail") {
            return None;
        }
        let mut out = Vec::new();
        RgbImage::new(4, 4)
            .write_to(&mut std::io::Cursor::new(&mut out), ImageFormat::Jpeg)
            .ok()?;
        Some(out)
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn shell_thumbnailer_makes_a_320px_jpeg_of_a_png() {
        let dir = tempfile::tempdir().unwrap();
        let png = dir.path().join("shot.png");
        let img = image::RgbImage::from_fn(640, 360, |x, _| image::Rgb([(x % 256) as u8, 40, 200]));
        img.save(&png).unwrap();
        let jpeg = ShellThumbnailer.thumbnail(&png, 320).expect("thumbnail");
        assert_eq!(
            image::guess_format(&jpeg).unwrap(),
            ImageFormat::Jpeg,
            "JPEG"
        );
        let thumb = image::load_from_memory(&jpeg).unwrap();
        assert_eq!(thumb.width(), 320);
        let slashes = png.to_string_lossy().replace('\\', "/");
        assert!(
            ShellThumbnailer
                .thumbnail(Path::new(&slashes), 320)
                .is_some()
        );
        assert!(
            ShellThumbnailer
                .thumbnail(&dir.path().join("nada.png"), 320)
                .is_none()
        );
    }

    #[test]
    fn bgra_becomes_rgb() {
        let img = bgra_to_rgb(1, 1, &[1, 2, 3, 255]);
        assert_eq!(img.get_pixel(0, 0).0, [3, 2, 1]);
    }
}
