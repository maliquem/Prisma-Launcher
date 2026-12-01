//! Baixa o `Prisma.exe` do último release, confere SHA-256 e assinatura e só então abre.
//! A instalação é a boas-vindas do próprio Prisma.

use std::path::{Path, PathBuf};
use std::time::Duration;

use p256::ecdsa::signature::Verifier;
use p256::ecdsa::{Signature, VerifyingKey};
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::sys::shell::Shell;

pub const GITHUB_API: &str = "https://api.github.com";
const REPO: &str = "maliquem/Prisma";
const ASSET: &str = "Prisma.exe";
/// Teto do download na memória: o Prisma tem poucos MB; muito acima disso não é ele.
const MAX_EXE: u64 = 256 << 20;

/// Chave pública do Prisma (x‖y, 64 bytes), a mesma que o atualizador dele usa.
pub const PRISMA_KEY: &[u8; 64] = include_bytes!("../../../res/prisma-update-key.pub");

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DownloadOutcome {
    /// Conferido e aberto.
    Opened { version: String },
    /// A tag do último release não traz uma versão X.Y.Z reconhecida.
    Incompatible { tag: String },
    /// Hash, assinatura ou cabeçalho do exe não conferem: nada foi aberto e o arquivo sumiu.
    BadSignature,
    Failed { message: String },
}

/// `v2.4.0` (ou `v2.4.0-beta`) → `2.4.0`; outro formato → `None`.
pub fn version_of(tag: &str) -> Option<String> {
    let v = tag.strip_prefix('v').unwrap_or(tag);
    let core = v.split('-').next()?;
    let parts: Vec<&str> = core.split('.').collect();
    let ok = parts.len() == 3
        && parts.iter().all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()));
    ok.then(|| v.to_string())
}

pub fn sha256_hex(data: &[u8]) -> String {
    Sha256::digest(data).iter().map(|b| format!("{b:02x}")).collect()
}

/// Mesma conta de `Prisma/src/sys/update.rs::signed`: ECDSA P-256, assinatura IEEE P1363 (r‖s)
/// sobre `"Prisma {versão}\n{sha256 hex}"`.
pub fn verify(data: &[u8], sig: &[u8], version: &str, key: &[u8; 64]) -> bool {
    let mut point = [0u8; 65];
    point[0] = 0x04;
    point[1..].copy_from_slice(key);
    let (Ok(vk), Ok(sig)) = (VerifyingKey::from_sec1_bytes(&point), Signature::from_slice(sig)) else {
        return false;
    };
    let message = format!("Prisma {version}\n{}", sha256_hex(data));
    data.starts_with(b"MZ") && vk.verify(message.as_bytes(), &sig).is_ok()
}

#[derive(serde::Deserialize)]
struct Release {
    tag_name: String,
    assets: Vec<Asset>,
}

#[derive(serde::Deserialize)]
struct Asset {
    name: String,
    browser_download_url: String,
}

pub(crate) fn client() -> reqwest::Client {
    // Sem teto para a resposta inteira: o exe tem dezenas de MB. O que trava é a leitura parada.
    reqwest::Client::builder()
        .user_agent("Prisma-Launcher")
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(30))
        .build()
        .expect("cliente HTTP com configuração fixa")
}

pub(crate) fn net(e: reqwest::Error) -> String {
    e.without_url().to_string()
}

/// Baixa, confere e abre. `progress(recebido, total)` é chamado a cada pedaço do exe.
pub async fn download_and_open(
    api_base: &str,
    dir: &Path,
    key: &[u8; 64],
    shell: &dyn Shell,
    progress: &(dyn Fn(u64, u64) + Sync),
) -> DownloadOutcome {
    match fetch(api_base, dir, key, progress).await {
        Ok(Fetched::Ready { exe, version }) => match shell.spawn(&exe, &[], Some(dir)) {
            Ok(()) => DownloadOutcome::Opened { version },
            Err(e) => DownloadOutcome::Failed { message: e.to_string() },
        },
        Ok(Fetched::Incompatible(tag)) => DownloadOutcome::Incompatible { tag },
        Ok(Fetched::Bad) => DownloadOutcome::BadSignature,
        Err(message) => DownloadOutcome::Failed { message },
    }
}

enum Fetched {
    Ready { exe: PathBuf, version: String },
    Incompatible(String),
    Bad,
}

async fn fetch(
    api_base: &str,
    dir: &Path,
    key: &[u8; 64],
    progress: &(dyn Fn(u64, u64) + Sync),
) -> Result<Fetched, String> {
    let http = client();
    let url = format!("{}/repos/{REPO}/releases/latest", api_base.trim_end_matches('/'));
    let release: Release = http
        .get(url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(net)?
        .json()
        .await
        .map_err(net)?;
    let Some(version) = version_of(&release.tag_name) else {
        return Ok(Fetched::Incompatible(release.tag_name));
    };
    let asset = |name: &str| {
        release
            .assets
            .iter()
            .find(|a| a.name == name)
            .map(|a| a.browser_download_url.clone())
            .ok_or_else(|| format!("o release {} não tem {name}", release.tag_name))
    };
    let (exe_url, sig_url) = (asset(ASSET)?, asset(&format!("{ASSET}.sig"))?);

    let sig = http
        .get(sig_url)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(net)?
        .bytes()
        .await
        .map_err(net)?;
    let mut resp = http
        .get(exe_url)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(net)?;
    let total = resp.content_length().unwrap_or(0);
    // Fica na memória até conferir: nada que não passou na assinatura chega ao disco.
    let mut data = Vec::with_capacity(total.min(MAX_EXE) as usize);
    progress(0, total);
    while let Some(chunk) = resp.chunk().await.map_err(net)? {
        if (data.len() + chunk.len()) as u64 > MAX_EXE {
            return Err(format!("o Prisma baixado passa de {} MB", MAX_EXE >> 20));
        }
        data.extend_from_slice(&chunk);
        progress(data.len() as u64, total);
    }
    if !verify(&data, &sig, &version, key) {
        tracing::warn!(%version, "Prisma baixado não confere com a assinatura; descartado");
        return Ok(Fetched::Bad);
    }
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let exe = dir.join(ASSET);
    // Temporário e rename: uma queda no meio não deixa um exe truncado no lugar.
    let tmp = exe.with_extension("exe.tmp");
    std::fs::write(&tmp, &data).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &exe).map_err(|e| e.to_string())?;
    Ok(Fetched::Ready { exe, version })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sys::shell::{RecordingShell, ShellCall};
    use p256::ecdsa::SigningKey;
    use p256::ecdsa::signature::Signer;
    use wiremock::matchers::{method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    fn keypair() -> (SigningKey, [u8; 64]) {
        let sk = SigningKey::from_bytes(&[7u8; 32].into()).unwrap();
        let point = sk.verifying_key().to_encoded_point(false);
        let mut key = [0u8; 64];
        key.copy_from_slice(&point.as_bytes()[1..]);
        (sk, key)
    }

    fn sign(sk: &SigningKey, data: &[u8], version: &str) -> Vec<u8> {
        let sig: Signature = sk.sign(format!("Prisma {version}\n{}", sha256_hex(data)).as_bytes());
        sig.to_bytes().to_vec()
    }

    async fn server(tag: &str, exe: &[u8], sig: Vec<u8>) -> MockServer {
        let s = MockServer::start().await;
        let body = serde_json::json!({
            "tag_name": tag,
            "assets": [
                { "name": "Prisma.exe", "browser_download_url": format!("{}/dl/Prisma.exe", s.uri()) },
                { "name": "Prisma.exe.sig", "browser_download_url": format!("{}/dl/Prisma.exe.sig", s.uri()) },
            ]
        });
        Mock::given(method("GET"))
            .and(path("/repos/maliquem/Prisma/releases/latest"))
            .respond_with(ResponseTemplate::new(200).set_body_json(body))
            .mount(&s)
            .await;
        Mock::given(path("/dl/Prisma.exe"))
            .respond_with(ResponseTemplate::new(200).set_body_bytes(exe.to_vec()))
            .mount(&s)
            .await;
        Mock::given(path("/dl/Prisma.exe.sig"))
            .respond_with(ResponseTemplate::new(200).set_body_bytes(sig))
            .mount(&s)
            .await;
        s
    }

    const EXE: &[u8] = b"MZ\x90\x00 um exe de mentira";

    async fn run(s: &MockServer, key: &[u8; 64]) -> (DownloadOutcome, RecordingShell, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        let shell = RecordingShell::new();
        let out = download_and_open(&s.uri(), dir.path(), key, &shell, &|_, _| {}).await;
        (out, shell, dir)
    }

    fn files(dir: &Path) -> Vec<String> {
        std::fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect()
    }

    #[tokio::test]
    async fn good_signature_opens_the_exe() {
        let (sk, key) = keypair();
        let s = server("v1.4.0", EXE, sign(&sk, EXE, "1.4.0")).await;
        let (out, shell, dir) = run(&s, &key).await;
        assert_eq!(out, DownloadOutcome::Opened { version: "1.4.0".into() });
        assert_eq!(files(dir.path()), ["Prisma.exe"]);
        assert!(matches!(
            shell.calls().as_slice(),
            [ShellCall::Spawn { exe, .. }] if exe == &dir.path().join("Prisma.exe")
        ));
    }

    #[tokio::test]
    async fn wrong_key_or_signature_opens_nothing_and_leaves_no_file() {
        let (sk, key) = keypair();
        let other = SigningKey::from_bytes(&[9u8; 32].into()).unwrap();
        for sig in [sign(&other, EXE, "1.4.0"), sign(&sk, EXE, "1.4.1"), vec![0u8; 64]] {
            let s = server("v1.4.0", EXE, sig).await;
            let (out, shell, dir) = run(&s, &key).await;
            assert_eq!(out, DownloadOutcome::BadSignature);
            assert!(files(dir.path()).is_empty());
            assert!(shell.calls().is_empty());
        }
    }

    #[tokio::test]
    async fn swapped_file_fails_the_hash() {
        let (sk, key) = keypair();
        let s = server("v1.4.0", b"MZ outro exe", sign(&sk, EXE, "1.4.0")).await;
        let (out, shell, dir) = run(&s, &key).await;
        assert_eq!(out, DownloadOutcome::BadSignature);
        assert!(files(dir.path()).is_empty());
        assert!(shell.calls().is_empty());
    }

    #[tokio::test]
    async fn v2_4_0_release_is_accepted_and_opened() {
        let (sk, key) = keypair();
        let s = server("v2.4.0", EXE, sign(&sk, EXE, "2.4.0")).await;
        let (out, shell, dir) = run(&s, &key).await;
        assert_eq!(out, DownloadOutcome::Opened { version: "2.4.0".into() });
        assert_eq!(files(dir.path()), ["Prisma.exe"]);
        assert!(matches!(
            shell.calls().as_slice(),
            [ShellCall::Spawn { exe, .. }] if exe == &dir.path().join("Prisma.exe")
        ));
    }

    #[tokio::test]
    async fn invalid_tag_is_incompatible_and_downloads_nothing() {
        let (sk, key) = keypair();
        let s = server("nightly", EXE, sign(&sk, EXE, "2.4.0")).await;
        let (out, shell, dir) = run(&s, &key).await;
        assert_eq!(out, DownloadOutcome::Incompatible { tag: "nightly".into() });
        assert!(files(dir.path()).is_empty());
        assert!(shell.calls().is_empty());
    }

    #[test]
    fn version_parses_semver_tags() {
        assert_eq!(version_of("v1.2.3").as_deref(), Some("1.2.3"));
        assert_eq!(version_of("v1.2.3-beta").as_deref(), Some("1.2.3-beta"));
        assert_eq!(version_of("v2.4.0").as_deref(), Some("2.4.0"));
        assert_eq!(version_of("2.4.0-rc1").as_deref(), Some("2.4.0-rc1"));
        assert_eq!(version_of("v1.2"), None);
        assert_eq!(version_of("latest"), None);
    }

    #[test]
    fn bundled_key_is_the_64_byte_point() {
        assert_eq!(PRISMA_KEY.len(), 64);
        let mut point = [0u8; 65];
        point[0] = 0x04;
        point[1..].copy_from_slice(PRISMA_KEY);
        assert!(VerifyingKey::from_sec1_bytes(&point).is_ok(), "não é um ponto da P-256");
    }
}
