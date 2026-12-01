//! Scripts do usuário (PowerShell) em volta do lançamento.

use std::io::Read;
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;

/// Saída guardada de um script: o resto é lido e descartado.
pub const MAX_OUTPUT: usize = 64 * 1024;
/// Limite do "antes de iniciar": passou disso, o jogo não abre.
pub const PRE_TIMEOUT: Duration = Duration::from_secs(60);
/// Limite dos scripts que rodam sem esperar (depois de iniciar e depois de sair).
pub const BACKGROUND_TIMEOUT: Duration = Duration::from_secs(600);

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptRun {
    pub code: Option<i32>,
    pub output: String,
    pub timed_out: bool,
}

impl ScriptRun {
    pub fn ok(&self) -> bool {
        !self.timed_out && self.code == Some(0)
    }
}

pub trait ScriptRunner: Send + Sync {
    fn run(&self, body: &str, env: &[(String, String)], timeout: Duration) -> ScriptRun;
}

/// `powershell.exe -NoProfile -ExecutionPolicy Bypass -EncodedCommand`, com UTF-16LE em base64.
pub struct PowerShellRunner;

fn encoded_command(body: &str) -> String {
    let mut bytes = Vec::with_capacity(body.len() * 2);
    for unit in body.encode_utf16() {
        bytes.extend_from_slice(&unit.to_le_bytes());
    }
    crate::stores::base64(&bytes)
}

/// Depois que o PowerShell sai, quanto esperar o fim da saída: um filho que herdou o pipe
/// (`Start-Process`, daemon) o segura aberto.
const DRAIN_GRACE: Duration = Duration::from_secs(2);

/// Lê tudo de `r` (para o processo não travar com o pipe cheio) e guarda até `MAX_OUTPUT`.
fn drain(r: Option<impl Read + Send + 'static>) -> mpsc::Receiver<Vec<u8>> {
    let (tx, rx) = mpsc::channel();
    thread::spawn(move || {
        let mut kept = Vec::new();
        let Some(mut r) = r else {
            let _ = tx.send(kept);
            return;
        };
        let mut buf = [0u8; 8192];
        while let Ok(n) = r.read(&mut buf) {
            if n == 0 {
                break;
            }
            let room = MAX_OUTPUT.saturating_sub(kept.len());
            kept.extend_from_slice(&buf[..n.min(room)]);
        }
        let _ = tx.send(kept);
    });
    rx
}

impl ScriptRunner for PowerShellRunner {
    fn run(&self, body: &str, env: &[(String, String)], timeout: Duration) -> ScriptRun {
        let encoded = encoded_command(body);
        let mut cmd = Command::new("powershell.exe");
        cmd.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", &encoded])
            .envs(env.iter().map(|(k, v)| (k, v)))
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        let mut child = match cmd.spawn() {
            Ok(c) => c,
            Err(e) => return ScriptRun { code: None, output: e.to_string(), timed_out: false },
        };
        let out = drain(child.stdout.take());
        let err = drain(child.stderr.take());
        let start = Instant::now();
        let (code, timed_out) = loop {
            match child.try_wait() {
                Ok(Some(st)) => break (st.code(), false),
                Ok(None) if start.elapsed() >= timeout => {
                    super::companions::kill_tree(child.id());
                    let _ = child.kill();
                    let _ = child.wait();
                    break (None, true);
                }
                Ok(None) => thread::sleep(Duration::from_millis(50)),
                Err(e) => break (None, { tracing::warn!("script: {e}"); false }),
            }
        };
        // Prazo para as duas leituras juntas; o que não chegar fica de fora.
        let until = Instant::now() + DRAIN_GRACE;
        let take = |rx: mpsc::Receiver<Vec<u8>>| rx.recv_timeout(until.saturating_duration_since(Instant::now())).unwrap_or_default();
        let mut bytes = take(out);
        bytes.extend(take(err));
        bytes.truncate(MAX_OUTPUT);
        ScriptRun { code, output: String::from_utf8_lossy(&bytes).into_owned(), timed_out }
    }
}

#[cfg(test)]
pub mod fake {
    use std::sync::{Arc, Mutex};

    use super::*;

    /// Grava `script:<corpo>` no registro compartilhado. Corpo `fail` sai com 1; `slow`
    /// estoura o tempo.
    pub struct FakeScriptRunner {
        pub log: Arc<Mutex<Vec<String>>>,
        pub timeouts: Mutex<Vec<Duration>>,
    }

    impl FakeScriptRunner {
        pub fn new(log: Arc<Mutex<Vec<String>>>) -> Self {
            FakeScriptRunner { log, timeouts: Mutex::new(Vec::new()) }
        }
    }

    impl ScriptRunner for FakeScriptRunner {
        fn run(&self, body: &str, env: &[(String, String)], timeout: Duration) -> ScriptRun {
            let stage = env.iter().find(|(k, _)| k == "PRISMA_STAGE").map(|(_, v)| v.as_str()).unwrap_or("");
            self.log.lock().unwrap().push(format!("script:{stage}:{body}"));
            self.timeouts.lock().unwrap().push(timeout);
            match body {
                "fail" => ScriptRun { code: Some(1), output: "deu ruim".into(), timed_out: false },
                "slow" => ScriptRun { code: None, output: String::new(), timed_out: true },
                _ => ScriptRun { code: Some(0), output: String::new(), timed_out: false },
            }
        }
    }
}

#[cfg(test)]
mod drain_tests {
    use super::*;

    /// Pipe que um filho segura aberto: nunca chega ao fim.
    struct Held;
    impl Read for Held {
        fn read(&mut self, _: &mut [u8]) -> std::io::Result<usize> {
            thread::sleep(Duration::from_secs(30));
            Ok(0)
        }
    }

    #[test]
    fn held_pipe_does_not_block_past_the_deadline() {
        let start = Instant::now();
        assert!(drain(Some(Held)).recv_timeout(Duration::from_millis(100)).is_err());
        assert!(start.elapsed() < Duration::from_secs(5));
        assert_eq!(drain(Some(&b"oi"[..])).recv_timeout(DRAIN_GRACE).unwrap(), b"oi");
    }
}

#[cfg(test)]
mod encoding_tests {
    use super::*;

    #[test]
    fn encodes_multiline_utf16le_base64() {
        let script = "if ($true) {\n\n  Write-Output \"olá\"\n}";
        let b64 = encoded_command(script);
        // UTF-16LE de "if" começa com 'i',0x00,'f',0x00 = "aQBm" em base64 e mantém múltiplo de 4.
        assert!(b64.starts_with("aQBm"), "{b64}");
        assert_eq!(b64.len() % 4, 0, "{b64}");
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    #[ignore = "abre o powershell.exe de verdade"]
    fn powershell_reads_body_env_and_exit_code() {
        let env = [("PRISMA_STAGE".to_string(), "pre".to_string())];
        let body = "if ($true) {\n\n    Write-Output \"$env:PRISMA_STAGE-olá\"\n}\nexit 3";
        let r = PowerShellRunner.run(body, &env, PRE_TIMEOUT);
        assert_eq!(r.code, Some(3));
        assert!(r.output.contains("pre-"), "{r:?}");
    }
}
