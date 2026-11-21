//! Relatório de bug: monta o texto e o endereço de "nova issue" do GitHub, já com nomes de usuário,
//! nome do PC e caminhos apagados. A página do GitHub é pública; nada sai daqui sem a pessoa abrir.

use std::path::Path;

use serde::Serialize;

const REPO: &str = "maliquem/Prisma-Launcher";
/// Deslogado, o GitHub reembala o endereço em `/login?return_to=` e dá erro 500 quando ele passa de ~7000
/// (medido no Prisma em 2026-11-21). Por isso a conta usa o endereço reembalado.
const URL_MAX: usize = 6500;
const LOG_LINES: usize = 30;
const LINE_MAX: usize = 200;
const TAIL_BYTES: u64 = 64 * 1024;

#[derive(Debug, Clone, Default)]
pub struct Report {
    pub area: String,
    pub what: String,
    pub steps: String,
    /// Vai colar uma foto na página (o endereço não leva imagem).
    pub photo: bool,
    pub version: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Ready {
    pub url: String,
    /// O relatório inteiro, para copiar quando o texto não coube no endereço.
    pub full: String,
    pub cut: bool,
}

/// Percentuais de URL (RFC 3986): só letras, números e `-_.~` ficam como estão.
fn encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 2);
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// Troca `word` em qualquer caixa. `whole`: só onde não há letra nem número dos dois lados.
fn replace_any_case(text: &str, word: &str, by: &str, whole: bool) -> String {
    let w: Vec<char> = word.chars().collect();
    if w.is_empty() {
        return text.to_string();
    }
    let t: Vec<char> = text.chars().collect();
    let free = |k: usize| !whole || !t.get(k).is_some_and(|c| c.is_alphanumeric());
    let (mut out, mut k) = (String::new(), 0);
    while k < t.len() {
        let hit = k + w.len() <= t.len()
            && t[k..k + w.len()].iter().zip(&w).all(|(a, b)| a.to_lowercase().eq(b.to_lowercase()))
            && (k == 0 || free(k - 1))
            && free(k + w.len());
        if hit {
            out.push_str(by);
            k += w.len();
        } else {
            out.push(t[k]);
            k += 1;
        }
    }
    out
}

/// Tira `names` (valor, etiqueta) e, de um caminho de arquivo em diante, a linha inteira.
fn scrub_with(line: &str, names: &[(String, &str)]) -> String {
    let mut s = line.to_string();
    for (name, tag) in names {
        let name = name.trim();
        // Nome curto só como palavra inteira: "Al" não come pedaço de "Alt".
        s = replace_any_case(&s, name, tag, name.chars().count() < 3);
    }
    let b = s.as_bytes();
    let path = (0..b.len()).find(|&i| {
        let drive = i + 2 < b.len()
            && b[i].is_ascii_alphabetic()
            && b[i + 1] == b':'
            && matches!(b[i + 2], b'\\' | b'/')
            && (i == 0 || !b[i - 1].is_ascii_alphanumeric());
        drive || (b[i] == b'\\' && b.get(i + 1) == Some(&b'\\'))
    });
    if let Some(i) = path {
        s.truncate(i);
        s.push_str("<path>");
    }
    s.chars().take(LINE_MAX).collect()
}

/// Tira o nome de usuário e o do PC do Windows e os caminhos de arquivo.
pub fn scrub(line: &str) -> String {
    let env = [("USERNAME", "<user>"), ("COMPUTERNAME", "<pc>")]
        .map(|(v, tag)| (std::env::var(v).unwrap_or_default(), tag));
    scrub_with(line, &env)
}

/// As últimas linhas do registro mais novo (`launcher.AAAA-MM-DD.log`), já limpas.
pub fn log_tail(logs: &Path) -> Vec<String> {
    let newest = std::fs::read_dir(logs)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().starts_with("launcher."))
        .max_by_key(|e| e.file_name());
    let text = newest.and_then(|e| tail_text(&e.path())).unwrap_or_default();
    let lines: Vec<&str> = text.lines().collect();
    lines[lines.len().saturating_sub(LOG_LINES)..].iter().map(|l| scrub(l)).collect()
}

/// Só o fim do arquivo (o registro do dia pode ter megabytes e o comando roda na thread principal).
fn tail_text(path: &Path) -> Option<String> {
    use std::io::{Read, Seek, SeekFrom};
    let mut f = std::fs::File::open(path).ok()?;
    let len = f.metadata().ok()?.len();
    let start = len.saturating_sub(TAIL_BYTES);
    f.seek(SeekFrom::Start(start)).ok()?;
    let mut buf = Vec::new();
    f.read_to_end(&mut buf).ok()?;
    let text = String::from_utf8_lossy(&buf).into_owned();
    // Começou no meio de uma linha: a primeira (partida) sai.
    Some(if start > 0 { text.split_once('\n')?.1.to_string() } else { text })
}

fn too_long(url: &str) -> bool {
    "https://github.com/login?return_to=".len() + encode(url).len() > URL_MAX
}

impl Report {
    fn title(&self) -> String {
        let first = self.what.lines().find(|l| !l.trim().is_empty()).unwrap_or("").trim();
        let mut cut: String = first.chars().take(70).collect();
        if first.chars().count() > 70 {
            cut.push_str("...");
        }
        format!("[{}] {cut}", self.area)
    }

    /// `what` e `steps` por inteiro; `info` é o bloco de máquina e registro (vazio = sem ele).
    fn body(&self, what: &str, steps: &str, info: &str) -> String {
        let mut b = format!("| Area | Version |\n| --- | --- |\n| {} | {} |\n\n", self.area, self.version);
        b.push_str(&format!("### What happened\n\n{}\n\n", what.replace('\r', "").trim()));
        if !steps.trim().is_empty() {
            b.push_str(&format!("### Steps\n\n{}\n\n", steps.replace('\r', "").trim()));
        }
        if self.photo {
            b.push_str("### Photo\n\nDelete this line and paste the photo here (Ctrl+V).\n\n");
        }
        if !info.is_empty() {
            b.push_str(&format!("<details>\n<summary>PC and log</summary>\n\n```text\n{info}```\n\n</details>\n"));
        }
        b
    }

    /// `machine`: linhas já limpas sobre o PC. O registro mais antigo sai primeiro quando o endereço
    /// fica grande; depois sai o bloco todo; por fim o texto é cortado e `cut` avisa.
    pub fn prepare(&self, machine: &str, log: &[String]) -> Ready {
        let address = |t: &str, b: &str| format!("https://github.com/{REPO}/issues/new?title={}&body={}", encode(t), encode(b));
        let info = |skip: usize| format!("{machine}{}\n", log[skip.min(log.len())..].join("\n"));
        let full = self.body(&self.what, &self.steps, &info(0));
        let title = self.title();
        let mut url = address(&title, &full);
        let mut skip = 0;
        while too_long(&url) && skip < log.len() {
            skip += 1;
            url = address(&title, &self.body(&self.what, &self.steps, &info(skip)));
        }
        if too_long(&url) {
            url = address(&title, &self.body(&self.what, &self.steps, ""));
        }
        let mut cut = false;
        // Sem o bloco de máquina, ainda não coube: corta o texto da pessoa até caber.
        let (mut what, mut steps): (Vec<char>, Vec<char>) = (self.what.chars().collect(), self.steps.chars().collect());
        while too_long(&url) && !(what.is_empty() && steps.is_empty()) {
            cut = true;
            let longer = if what.len() >= steps.len() { &mut what } else { &mut steps };
            longer.truncate(longer.len() * 9 / 10);
            let note = "\n\n(text cut - delete this line and paste the full report, Ctrl+V)";
            let (w, s): (String, String) = (what.iter().collect(), steps.iter().collect());
            url = address(&title, &self.body(&format!("{w}{note}"), &s, ""));
        }
        Ready { url, full, cut }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scrub_removes_names_and_paths() {
        let names = [("maria".to_string(), "<user>"), ("PC-SALA".to_string(), "<pc>"), ("Al".to_string(), "<user>")];
        assert_eq!(scrub_with("oi MARIA em PC-sala", &names), "oi <user> em <pc>");
        // Nome curto só como palavra inteira.
        assert_eq!(scrub_with("Alt e al", &names), "Alt e <user>");
        assert_eq!(scrub_with("falhou C:\\Users\\x\\a.txt depois", &[]), "falhou <path>");
        assert_eq!(scrub_with("rede \\\\servidor\\pasta", &[]), "rede <path>");
        assert_eq!(scrub_with("https://a.b/c ok", &[]), "https://a.b/c ok");
        assert_eq!(scrub_with(&"x".repeat(500), &[]).chars().count(), LINE_MAX);
    }

    fn report(what: &str) -> Report {
        Report { area: "Library".into(), what: what.into(), version: "0.1.0".into(), ..Report::default() }
    }

    #[test]
    fn short_report_keeps_everything() {
        let r = report("The grid is empty").prepare("Windows\n", &["12:00 linha".into()]);
        assert!(!r.cut);
        assert!(r.url.starts_with("https://github.com/maliquem/Prisma-Launcher/issues/new?title="));
        assert!(r.url.contains(&encode("12:00 linha")));
    }

    #[test]
    fn long_report_drops_log_then_cuts_text_within_the_limit() {
        let log = vec!["12:00:00 linha de registro".to_string(); 200];
        let r = report("ação ").prepare("Windows\n", &log);
        assert!(!r.cut && !too_long(&r.url));
        let r = report(&"ação ".repeat(2000)).prepare("Windows\n", &log);
        assert!(r.cut && !too_long(&r.url));
        assert!(r.full.contains(&"ação ".repeat(2000).trim().to_string()));
    }

    #[test]
    fn log_tail_reads_newest_file() {
        let dir = std::env::temp_dir().join(format!("prisma-report-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("launcher.2026-01-01.log"), "velho\n").unwrap();
        let many: String = (0..50).map(|i| format!("linha {i}\n")).collect();
        std::fs::write(dir.join("launcher.2026-01-02.log"), many).unwrap();
        let tail = log_tail(&dir);
        assert_eq!(tail.len(), LOG_LINES);
        assert_eq!(tail.last().unwrap(), "linha 49");
        // Arquivo grande: só o fim é lido, e a linha partida do começo não entra.
        let big: String = (0..20000).map(|i| format!("linha {i}\n")).collect();
        std::fs::write(dir.join("launcher.2026-01-03.log"), big).unwrap();
        let tail = log_tail(&dir);
        assert_eq!((tail.len(), tail.last().unwrap().as_str()), (LOG_LINES, "linha 19999"));
        assert!(tail[0].starts_with("linha 199"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
