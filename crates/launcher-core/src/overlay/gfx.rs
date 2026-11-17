//! API gráfica do jogo pelos módulos carregados no processo. Só o DirectX 9 importa por
//! enquanto: ele quase nunca tem janela sem borda, então o aviso do overlay muda.

/// `dx9` quando há `d3d9.dll` e nenhum `d3d11.dll`/`d3d12.dll` (jogos novos carregam o
/// d3d9 às vezes só para checar a placa).
pub fn classify<S: AsRef<str>>(modules: &[S]) -> Option<&'static str> {
    let has = |n: &str| modules.iter().any(|m| m.as_ref().eq_ignore_ascii_case(n));
    (has("d3d9.dll") && !has("d3d11.dll") && !has("d3d12.dll")).then_some("dx9")
}

/// Nomes dos módulos (DLLs) carregados no processo; vazio se não deu para ler.
#[cfg(windows)]
pub fn modules_of(pid: u32) -> Vec<String> {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, MODULEENTRY32W, Module32FirstW, Module32NextW, TH32CS_SNAPMODULE,
        TH32CS_SNAPMODULE32,
    };
    let mut out = Vec::new();
    unsafe {
        let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPMODULE | TH32CS_SNAPMODULE32, pid) else {
            return out;
        };
        let mut e = MODULEENTRY32W { dwSize: size_of::<MODULEENTRY32W>() as u32, ..Default::default() };
        let mut ok = Module32FirstW(snap, &mut e).is_ok();
        while ok {
            let len = e.szModule.iter().position(|&c| c == 0).unwrap_or(e.szModule.len());
            out.push(String::from_utf16_lossy(&e.szModule[..len]));
            ok = Module32NextW(snap, &mut e).is_ok();
        }
        let _ = CloseHandle(snap);
    }
    out
}

#[cfg(not(windows))]
pub fn modules_of(_pid: u32) -> Vec<String> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::classify;

    #[test]
    fn dx9_only_without_newer_d3d() {
        assert_eq!(classify(&["KERNEL32.DLL", "D3D9.dll"]), Some("dx9"));
        assert_eq!(classify(&["d3d9.dll", "d3d11.dll"]), None);
        assert_eq!(classify(&["d3d9.dll", "D3D12.dll"]), None);
        assert_eq!(classify(&["d3d11.dll"]), None);
        assert_eq!(classify::<&str>(&[]), None);
    }
}
