//! Idioma da interface do Windows.

/// O Windows está em português (qualquer variante)?
#[cfg(windows)]
pub fn is_portuguese() -> bool {
    const LANG_PORTUGUESE: u16 = 0x16;
    // SAFETY: sem argumentos nem ponteiros; só devolve o LANGID.
    let lang = unsafe { windows::Win32::Globalization::GetUserDefaultUILanguage() };
    lang & 0x3ff == LANG_PORTUGUESE
}

#[cfg(not(windows))]
pub fn is_portuguese() -> bool {
    false
}
