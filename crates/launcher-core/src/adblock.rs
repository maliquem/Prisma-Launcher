//! Bloqueador de anúncios do navegador interno: o uBlock Origin Lite (MV3), baixado do lançamento
//! oficial numa versão fixa, conferido pelo SHA-256 e desempacotado na pasta do navegador. A licença
//! dele é GPLv3: não vai no instalador, só é baixado aqui.

use std::path::{Path, PathBuf};

use crate::prisma_download::{client, net, sha256_hex};

pub const GITHUB: &str = "https://github.com";
pub const VERSION: &str = "2026.1122.1948";
/// SHA-256 de `uBOLite_{VERSION}.chromium.zip`, o mesmo que o GitHub mostra no lançamento.
pub const SHA256: &str = "7cd72ae78fe6fa007193de633d2dec085a0da50f53283e821918a77978d105fb";
const NAME: &str = "uBOLite";
/// O pacote tem uns 9 MB; muito acima disso não é ele.
const MAX_ZIP: u64 = 64 << 20;

pub fn url(base: &str) -> String {
    format!(
        "{}/uBlockOrigin/uBOL-home/releases/download/{VERSION}/uBOLite_{VERSION}.chromium.zip",
        base.trim_end_matches('/')
    )
}

/// Só as extensões: o WebView2 carrega cada subpasta desta, então nada mais entra nela.
fn extensions(dir: &Path) -> PathBuf {
    dir.join("extensoes")
}

/// O hash do pacote que está desempacotado; escrito por último, depois de tudo no lugar.
fn marker(dir: &Path) -> PathBuf {
    dir.join(format!("{NAME}.sha256"))
}

/// A pasta de extensões para o WebView2, se o pacote de hash `sha256` já está desempacotado em `dir`.
pub fn installed(dir: &Path, sha256: &str) -> Option<PathBuf> {
    let same = std::fs::read_to_string(marker(dir)).is_ok_and(|s| s.trim() == sha256);
    let ext = extensions(dir);
    (same && ext.join(NAME).join("manifest.json").is_file()).then_some(ext)
}

/// Baixa `url`, confere o SHA-256 e desempacota em `dir`. Erro (rede, hash, pacote): o que já estava
/// instalado não muda, e nada que não bateu o hash chega ao disco.
pub async fn install(url: &str, sha256: &str, dir: &Path) -> Result<PathBuf, String> {
    let data = fetch(url).await?;
    let got = sha256_hex(&data);
    if got != sha256 {
        return Err(format!("hash do uBOL Lite não confere ({got}); descartado"));
    }
    unpack(&data, dir, sha256).map_err(|e| format!("uBOL Lite não desempacotou: {e}"))?;
    Ok(extensions(dir))
}

async fn fetch(url: &str) -> Result<Vec<u8>, String> {
    let mut resp = client().get(url).send().await.and_then(|r| r.error_for_status()).map_err(net)?;
    let mut data = Vec::with_capacity(resp.content_length().unwrap_or(0).min(MAX_ZIP) as usize);
    while let Some(chunk) = resp.chunk().await.map_err(net)? {
        if (data.len() + chunk.len()) as u64 > MAX_ZIP {
            return Err(format!("o pacote do uBOL Lite passa de {} MB", MAX_ZIP >> 20));
        }
        data.extend_from_slice(&chunk);
    }
    Ok(data)
}

fn unpack(zip: &[u8], dir: &Path, sha256: &str) -> std::io::Result<()> {
    // Fora de `extensoes`: uma janela aberta no meio não carrega a metade.
    let tmp = dir.join(format!("{NAME}.tmp"));
    if tmp.exists() {
        std::fs::remove_dir_all(&tmp)?;
    }
    zip::ZipArchive::new(std::io::Cursor::new(zip))
        .and_then(|mut z| z.extract(&tmp))
        .map_err(std::io::Error::other)?;
    if !tmp.join("manifest.json").is_file() {
        let _ = std::fs::remove_dir_all(&tmp);
        return Err(std::io::Error::other("pacote sem manifest.json"));
    }
    let dest = extensions(dir).join(NAME);
    // A marca sai primeiro: se cair no meio, a próxima abertura instala de novo.
    match std::fs::remove_file(marker(dir)) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e),
        _ => {}
    }
    if dest.exists() {
        std::fs::remove_dir_all(&dest)?;
    }
    std::fs::create_dir_all(extensions(dir))?;
    std::fs::rename(&tmp, &dest)?;
    std::fs::write(marker(dir), sha256)
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use super::*;
    use wiremock::matchers::path;
    use wiremock::{Mock, MockServer, ResponseTemplate};

    fn fake_zip() -> Vec<u8> {
        let mut w = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
        for (name, body) in [("manifest.json", "{\"manifest_version\":3}"), ("js/a.js", "1")] {
            w.start_file(name, opts).unwrap();
            w.write_all(body.as_bytes()).unwrap();
        }
        w.finish().unwrap().into_inner()
    }

    async fn server(status: u16, body: Vec<u8>) -> (MockServer, String) {
        let s = MockServer::start().await;
        let u = url(&s.uri());
        let p = u.strip_prefix(&s.uri()).unwrap().to_string();
        Mock::given(path(p)).respond_with(ResponseTemplate::new(status).set_body_bytes(body)).mount(&s).await;
        (s, u)
    }

    #[tokio::test]
    async fn right_hash_unpacks_and_is_installed() {
        let zip = fake_zip();
        let sha = sha256_hex(&zip);
        let (_s, u) = server(200, zip).await;
        let dir = tempfile::tempdir().unwrap();
        let ext = install(&u, &sha, dir.path()).await.unwrap();
        assert_eq!(installed(dir.path(), &sha), Some(ext.clone()));
        assert!(ext.join(NAME).join("js/a.js").is_file());
        // Só a extensão na pasta que o WebView2 percorre.
        assert_eq!(std::fs::read_dir(&ext).unwrap().count(), 1);
        // Outra versão fixa no código não vale a instalada.
        assert_eq!(installed(dir.path(), SHA256), None);
    }

    #[tokio::test]
    async fn wrong_hash_is_refused_and_writes_nothing() {
        let (_s, u) = server(200, fake_zip()).await;
        let dir = tempfile::tempdir().unwrap();
        let e = install(&u, SHA256, dir.path()).await.unwrap_err();
        assert!(e.contains("hash"), "{e}");
        assert_eq!(installed(dir.path(), SHA256), None);
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
    }

    #[tokio::test]
    async fn network_failure_keeps_the_old_install() {
        let zip = fake_zip();
        let sha = sha256_hex(&zip);
        let dir = tempfile::tempdir().unwrap();
        let (s, u) = server(200, zip).await;
        install(&u, &sha, dir.path()).await.unwrap();
        drop(s);
        let (_s, u) = server(500, Vec::new()).await;
        assert!(install(&u, &sha, dir.path()).await.is_err());
        // Servidor fora do ar: erro, não pânico.
        assert!(install("http://127.0.0.1:9/x.zip", &sha, dir.path()).await.is_err());
        assert!(installed(dir.path(), &sha).is_some());
    }

    #[test]
    fn url_points_to_the_pinned_chromium_package() {
        assert_eq!(
            url(GITHUB),
            "https://github.com/uBlockOrigin/uBOL-home/releases/download/2026.1122.1948/uBOLite_2026.1122.1948.chromium.zip"
        );
    }
}
