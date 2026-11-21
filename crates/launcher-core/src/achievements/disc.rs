//! Hash de disco do RetroAchievements (PS1 e PS2): MD5 do nome do arquivo de boot seguido do próprio
//! executável, como a rcheevos e o `disc.cpp` do launcher do Breath of Fire IV fazem. Só lê imagens de
//! faixa de dados em `.cue`, `.m3u`, `.iso`, `.bin` e `.img`; `.chd`, `.pbp` e arquivos compactados dão `None`.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use md5::{Digest, Md5};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DiscKind {
    Ps1,
    Ps2,
}

const SECTOR: usize = 2048;
const PS1_MAX: u32 = 16 * 1024 * 1024;
const PS2_MAX: u32 = 32 * 1024 * 1024;

/// Os 2048 bytes de dados de cada setor da faixa 1, seja a imagem crua (2352) ou só dados (2048).
struct Track {
    file: File,
    raw: u64,
    offset: u64,
}

impl Track {
    fn open(path: &Path) -> Option<Track> {
        let file = File::open(path).ok()?;
        [(2048, 0), (2352, 16), (2352, 24)].into_iter().find_map(|(raw, offset)| {
            let mut t = Track { file: file.try_clone().ok()?, raw, offset };
            let pvd = t.read(16)?;
            (pvd[0] == 1 && &pvd[1..6] == b"CD001").then_some(t)
        })
    }

    fn read(&mut self, lba: u32) -> Option<[u8; SECTOR]> {
        let mut out = [0u8; SECTOR];
        self.file.seek(SeekFrom::Start(u64::from(lba) * self.raw + self.offset)).ok()?;
        self.file.read_exact(&mut out).ok()?;
        Some(out)
    }

    /// (primeiro setor, tamanho) de um arquivo da pasta raiz; o `;1` do nome não conta.
    fn root_file(&mut self, name: &str) -> Option<(u32, u32)> {
        let pvd = self.read(16)?;
        let (dir_lba, dir_size) = (le32(&pvd[158..]), le32(&pvd[166..]));
        for s in 0..dir_size.div_ceil(SECTOR as u32).min(64) {
            let sec = self.read(dir_lba + s)?;
            let mut off = 0;
            while off < SECTOR && sec[off] != 0 {
                let len = sec[off] as usize;
                let name_len = *sec.get(off + 32)? as usize;
                let raw = sec.get(off + 33..off + 33 + name_len)?;
                let found = String::from_utf8_lossy(raw);
                if found.split(';').next().is_some_and(|n| n.eq_ignore_ascii_case(name)) {
                    return Some((le32(&sec[off + 2..]), le32(&sec[off + 10..])));
                }
                off += len;
            }
        }
        None
    }
}

fn le32(b: &[u8]) -> u32 {
    u32::from_le_bytes([b[0], b[1], b[2], b[3]])
}

/// O primeiro arquivo de dados que o `.cue` ou o `.m3u` cita, relativo à pasta deles.
fn first_listed(list: &Path, ext: &str) -> Option<PathBuf> {
    let text = std::fs::read_to_string(list).ok().filter(|t| t.len() <= 64 * 1024)?;
    let dir = list.parent()?;
    let name = text.lines().map(str::trim).find_map(|l| match ext {
        "cue" => {
            let rest = l.get(..5).filter(|p| p.eq_ignore_ascii_case("FILE ")).map(|_| &l[5..])?;
            match rest.strip_prefix('"') {
                Some(q) => q.split('"').next(),
                None => rest.split_whitespace().next(),
            }
        }
        _ => (!l.is_empty() && !l.starts_with('#')).then_some(l),
    })?;
    Some(dir.join(name))
}

/// Imagem de dados por trás do que o emulador abre: segue `.m3u` e `.cue` até o arquivo de verdade.
fn data_image(path: &Path) -> Option<PathBuf> {
    let mut p = path.to_path_buf();
    for _ in 0..3 {
        match p.extension().map(|e| e.to_string_lossy().to_lowercase()).as_deref() {
            Some(e @ ("cue" | "m3u")) => p = first_listed(&p, e)?,
            Some("iso" | "bin" | "img") => return Some(p),
            _ => return None,
        }
    }
    None
}

/// "cdrom:\SLUS_013.24;1" → "SLUS_013.24".
fn boot_name(cnf: &str, kind: DiscKind) -> Option<String> {
    let keys: &[&str] = if kind == DiscKind::Ps2 { &["BOOT2"] } else { &["BOOT"] };
    let line = cnf.lines().find(|l| {
        let key = l.split('=').next().unwrap_or("").trim();
        keys.iter().any(|k| key.eq_ignore_ascii_case(k))
    })?;
    let value = line.split_once('=')?.1.trim();
    let value = match value.split_once(':') {
        Some((scheme, rest)) if scheme.to_lowercase().starts_with("cdrom") => rest,
        _ => value,
    };
    let name = value.trim_start_matches(['\\', '/']).split([';', ' ', '\t', '\r']).next()?;
    (!name.is_empty()).then(|| name.to_string())
}

/// O hash do RA de um disco, ou `None` se a imagem não dá para ler desse jeito.
pub fn disc_hash(path: &Path, kind: DiscKind) -> Option<String> {
    let mut track = Track::open(&data_image(path)?)?;
    let (cnf_lba, cnf_size) = track.root_file("SYSTEM.CNF")?;
    let cnf = track.read(cnf_lba)?;
    let cnf = String::from_utf8_lossy(&cnf[..(cnf_size as usize).min(SECTOR)]).into_owned();
    let name = boot_name(&cnf, kind)?;
    let (lba, file_size) = track.root_file(&name)?;
    let first = track.read(lba)?;
    let (size, max) = match kind {
        DiscKind::Ps1 if first.starts_with(b"PS-X EXE") => (le32(&first[28..]).saturating_add(2048), PS1_MAX),
        DiscKind::Ps1 => (file_size, PS1_MAX),
        DiscKind::Ps2 => (file_size, PS2_MAX),
    };
    if size == 0 || size > max {
        return None;
    }
    let mut md5 = Md5::new();
    md5.update(name.as_bytes());
    let mut left = size as usize;
    for s in 0..size.div_ceil(SECTOR as u32) {
        let sec = track.read(lba + s)?;
        let n = left.min(SECTOR);
        md5.update(&sec[..n]);
        left -= n;
    }
    Some(format!("{:x}", md5.finalize()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put32(b: &mut [u8], at: usize, v: u32) {
        b[at..at + 4].copy_from_slice(&v.to_le_bytes());
    }

    fn dir_record(name: &str, lba: u32, size: u32) -> Vec<u8> {
        let mut len = 33 + name.len();
        len += len % 2;
        let mut r = vec![0u8; len];
        r[0] = len as u8;
        put32(&mut r, 2, lba);
        put32(&mut r, 10, size);
        r[32] = name.len() as u8;
        r[33..33 + name.len()].copy_from_slice(name.as_bytes());
        r
    }

    /// Imagem mínima: PVD no 16, raiz no 20, SYSTEM.CNF no 21 e o executável no 22 em diante.
    fn image(boot_line: &str, exe_name: &str, exe: &[u8]) -> Vec<[u8; SECTOR]> {
        let mut sectors = vec![[0u8; SECTOR]; 22 + exe.len().div_ceil(SECTOR)];
        sectors[16][0] = 1;
        sectors[16][1..6].copy_from_slice(b"CD001");
        put32(&mut sectors[16], 158, 20);
        put32(&mut sectors[16], 166, SECTOR as u32);
        let cnf = format!("{boot_line}\r\nTCB = 4\r\n");
        let mut dir = Vec::new();
        dir.extend(dir_record("SYSTEM.CNF;1", 21, cnf.len() as u32));
        dir.extend(dir_record(&format!("{exe_name};1"), 22, exe.len() as u32));
        sectors[20][..dir.len()].copy_from_slice(&dir);
        sectors[21][..cnf.len()].copy_from_slice(cnf.as_bytes());
        for (i, chunk) in exe.chunks(SECTOR).enumerate() {
            sectors[22 + i][..chunk.len()].copy_from_slice(chunk);
        }
        sectors
    }

    fn write(path: &Path, sectors: &[[u8; SECTOR]], raw: Option<usize>) {
        let mut out = Vec::new();
        for s in sectors {
            if let Some(off) = raw {
                out.extend(vec![0u8; off]);
                out.extend(s);
                out.extend(vec![0u8; 2352 - off - SECTOR]);
            } else {
                out.extend(s);
            }
        }
        std::fs::write(path, out).unwrap();
    }

    fn md5_of(name: &str, data: &[u8]) -> String {
        let mut m = Md5::new();
        m.update(name.as_bytes());
        m.update(data);
        format!("{:x}", m.finalize())
    }

    fn ps1_exe() -> Vec<u8> {
        // Cabeçalho de 2048 bytes com o tamanho do texto (3000), e mais bytes de arquivo que o hash ignora.
        let mut exe = vec![7u8; 2048 + 3000 + 500];
        exe[..8].copy_from_slice(b"PS-X EXE");
        exe[28..32].copy_from_slice(&3000u32.to_le_bytes());
        exe
    }

    #[test]
    fn ps1_hash_uses_header_size_in_iso_bin_and_cue() {
        let tmp = tempfile::tempdir().unwrap();
        let exe = ps1_exe();
        let want = md5_of("SLUS_013.24", &exe[..2048 + 3000]);
        let img = image(r"BOOT = cdrom:\SLUS_013.24;1", "SLUS_013.24", &exe);

        write(&tmp.path().join("a.iso"), &img, None);
        assert_eq!(disc_hash(&tmp.path().join("a.iso"), DiscKind::Ps1), Some(want.clone()));

        write(&tmp.path().join("b.bin"), &img, Some(24));
        assert_eq!(disc_hash(&tmp.path().join("b.bin"), DiscKind::Ps1), Some(want.clone()));
        write(&tmp.path().join("c.bin"), &img, Some(16));
        std::fs::write(
            tmp.path().join("c.cue"),
            "FILE \"c.bin\" BINARY\r\n  TRACK 01 MODE1/2352\r\n    INDEX 01 00:00:00\r\n",
        )
        .unwrap();
        assert_eq!(disc_hash(&tmp.path().join("c.cue"), DiscKind::Ps1), Some(want.clone()));

        std::fs::write(tmp.path().join("jogo.m3u"), "#disco\r\nc.cue\r\n").unwrap();
        assert_eq!(disc_hash(&tmp.path().join("jogo.m3u"), DiscKind::Ps1), Some(want));
    }

    #[test]
    fn ps2_hash_uses_whole_file_and_boot2() {
        let tmp = tempfile::tempdir().unwrap();
        let exe = vec![9u8; 5000];
        let img = image("BOOT2 = cdrom0:\\SLUS_200.11;1", "SLUS_200.11", &exe);
        write(&tmp.path().join("p.iso"), &img, None);
        assert_eq!(disc_hash(&tmp.path().join("p.iso"), DiscKind::Ps2), Some(md5_of("SLUS_200.11", &exe)));
        // Um disco de PS2 não é um de PS1: não tem a linha BOOT.
        assert_eq!(disc_hash(&tmp.path().join("p.iso"), DiscKind::Ps1), None);
    }

    #[test]
    fn unreadable_images_are_none() {
        let tmp = tempfile::tempdir().unwrap();
        std::fs::write(tmp.path().join("x.iso"), vec![0u8; 40_000]).unwrap();
        assert_eq!(disc_hash(&tmp.path().join("x.iso"), DiscKind::Ps1), None);
        assert_eq!(disc_hash(&tmp.path().join("y.chd"), DiscKind::Ps1), None);
        assert_eq!(disc_hash(&tmp.path().join("falta.cue"), DiscKind::Ps1), None);
        assert_eq!(boot_name("BOOT = cdrom:\\SLES_123.45;1\n", DiscKind::Ps1).as_deref(), Some("SLES_123.45"));
    }
}
