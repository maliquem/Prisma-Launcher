//! Duração de um mp4 lida do `mvhd`, sem ler o vídeo.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

/// Teto de bytes lidos no total (só cabeçalhos de caixas e o `mvhd`).
const MAX_READ: u64 = 4 * 1024 * 1024;
/// Teto de caixas percorridas, contra arquivos malformados.
const MAX_BOXES: u32 = 4096;

/// Duração em segundos (arredondada para baixo). Percorre as caixas até `moov/mvhd`, versões 0 e 1,
/// pulando o conteúdo das demais com `seek` (o `moov` fica no início ou no fim do arquivo); lê só
/// cabeçalhos, nunca mais de 4 MiB. Arquivo truncado, sem `mvhd` ou com escala 0 = `None`.
pub fn duration_secs(path: &Path) -> Option<u32> {
    let mut f = File::open(path).ok()?;
    let mut end = f.metadata().ok()?.len();
    let mut read = 0u64;
    let mut pos = 0u64;
    for _ in 0..MAX_BOXES {
        if pos + 8 > end {
            return None;
        }
        f.seek(SeekFrom::Start(pos)).ok()?;
        let mut h = [0u8; 8];
        f.read_exact(&mut h).ok()?;
        read += 8;
        let mut size = u32::from_be_bytes(h[0..4].try_into().ok()?) as u64;
        let mut header = 8u64;
        if size == 1 {
            let mut big = [0u8; 8];
            f.read_exact(&mut big).ok()?;
            read += 8;
            size = u64::from_be_bytes(big);
            header = 16;
        } else if size == 0 {
            size = end - pos;
        }
        if size < header || pos + size > end || read > MAX_READ {
            return None;
        }
        match &h[4..8] {
            b"moov" => {
                // Desce para dentro da caixa.
                pos += header;
                end = pos + size - header;
            }
            b"mvhd" => return parse_mvhd(&mut f, size - header),
            _ => pos += size,
        }
    }
    None
}

fn parse_mvhd(f: &mut File, body: u64) -> Option<u32> {
    let mut v = [0u8; 4];
    f.read_exact(&mut v).ok()?;
    let (timescale, duration) = match v[0] {
        0 if body >= 20 => {
            let mut b = [0u8; 16];
            f.read_exact(&mut b).ok()?;
            (
                u32::from_be_bytes(b[8..12].try_into().ok()?) as u64,
                u32::from_be_bytes(b[12..16].try_into().ok()?) as u64,
            )
        }
        1 if body >= 32 => {
            let mut b = [0u8; 28];
            f.read_exact(&mut b).ok()?;
            (
                u32::from_be_bytes(b[16..20].try_into().ok()?) as u64,
                u64::from_be_bytes(b[20..28].try_into().ok()?),
            )
        }
        _ => return None,
    };
    if timescale == 0 {
        return None;
    }
    u32::try_from(duration / timescale).ok()
}
