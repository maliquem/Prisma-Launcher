//! Overlay da Steam desligado só durante a sessão aberta pelo launcher, ou de vez na conta toda
//! (`appid` vazio: `system/EnableGameOverlay`, com o diário próprio que só volta a pedido).
//!
//! A Steam lê o `localconfig.vdf` ao abrir e grava por cima ao fechar, então só se mexe no
//! arquivo com a Steam fechada. O valor de antes vai para um diário; ele volta na próxima vez
//! que o launcher vê a Steam fechada (mesmo depois de o launcher ter fechado no meio).
//!
//! A edição é cirúrgica: só a linha de `OverlayAppEnable` do app muda, o resto do arquivo fica
//! byte a byte igual.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

const KEY: &str = "OverlayAppEnable";
const APPS: [&str; 4] = ["Software", "Valve", "Steam", "apps"];
/// Overlay geral da conta (Configurações › No jogo da Steam).
const GLOBAL_KEY: &str = "EnableGameOverlay";

/// Bloco e chave do overlay: o do app ou, com `appid` vazio, o geral da conta.
fn spot(appid: &str) -> (Vec<&str>, &'static str) {
    if appid.is_empty() {
        (vec!["system"], GLOBAL_KEY)
    } else {
        let mut b = APPS.to_vec();
        b.push(appid);
        (b, KEY)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Entry {
    file: PathBuf,
    appid: String,
    /// Valor antes de mexer; `None` = a chave não existia.
    before: Option<String>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct Journal {
    entries: Vec<Entry>,
}

fn read_journal(path: &Path) -> Journal {
    let Ok(t) = fs::read_to_string(path) else { return Journal::default() };
    serde_json::from_str(&t).unwrap_or_else(|_| {
        // Diário ilegível: guardado de lado para o próximo `disable` não apagar as entradas.
        let _ = fs::rename(path, path.with_extension("corrupt"));
        Journal::default()
    })
}

fn write_atomic(path: &Path, text: &str) -> io::Result<()> {
    let tmp = path.with_extension("tmp-prisma");
    let mut f = fs::File::create(&tmp)?;
    io::Write::write_all(&mut f, text.as_bytes())?;
    // No disco antes do rename: queda de energia não deixa o localconfig vazio.
    f.sync_all()?;
    drop(f);
    fs::rename(&tmp, path)
}

/// Desliga o overlay da Steam no app (`appid` vazio: na conta toda), com a Steam fechada, e anota
/// o valor de antes. Falso quando já estava desligado ou o arquivo não tem o bloco.
pub fn disable(file: &Path, appid: &str, journal: &Path) -> io::Result<bool> {
    let text = fs::read_to_string(file)?;
    let before = get_app_value(&text, appid);
    if before.as_deref() == Some("0") {
        return Ok(false);
    }
    let Some(new) = set_app_value(&text, appid, Some("0")) else {
        return Ok(false);
    };
    // Diário antes do arquivo: se cair entre os dois, devolver só regrava o valor de antes.
    let mut j = read_journal(journal);
    if !j.entries.iter().any(|e| e.file == file && e.appid == appid) {
        j.entries.push(Entry { file: file.to_path_buf(), appid: appid.to_string(), before });
        if let Some(dir) = journal.parent() {
            fs::create_dir_all(dir)?;
        }
        write_atomic(journal, &serde_json::to_string_pretty(&j).map_err(io::Error::other)?)?;
    }
    write_atomic(file, &new)?;
    Ok(true)
}

/// Há algo para devolver?
pub fn pending(journal: &Path) -> bool {
    !read_journal(journal).entries.is_empty()
}

/// O overlay geral da conta está desligado neste `localconfig.vdf`?
pub fn global_off(file: &Path) -> bool {
    fs::read_to_string(file).is_ok_and(|t| get_app_value(&t, "").as_deref() == Some("0"))
}

/// Devolve os valores anotados (chame só com a Steam fechada) e apaga o diário. Entradas cujo
/// arquivo não deu para regravar ficam para a próxima vez. Devolve quantas voltaram.
pub fn restore(journal: &Path) -> io::Result<usize> {
    let j = read_journal(journal);
    let mut left = Vec::new();
    let mut done = 0;
    for e in j.entries {
        let ok = fs::read_to_string(&e.file).ok().and_then(|text| {
            // A chave não existia antes e segue ausente: já está como era.
            if e.before.is_none() && get_app_value(&text, &e.appid).is_none() {
                return Some(());
            }
            let new = set_app_value(&text, &e.appid, e.before.as_deref())?;
            write_atomic(&e.file, &new).ok()
        });
        match ok {
            Some(()) => done += 1,
            // Arquivo sumiu (conta apagada): nada a devolver.
            None if !e.file.exists() => {}
            None => left.push(e),
        }
    }
    if left.is_empty() {
        let _ = fs::remove_file(journal);
    } else {
        write_atomic(journal, &serde_json::to_string_pretty(&Journal { entries: left }).map_err(io::Error::other)?)?;
    }
    Ok(done)
}

// ---- leitura e edição do texto VDF ----

struct Val {
    path: Vec<String>,
    key: String,
    key_start: usize,
    /// Conteúdo entre as aspas.
    val: (usize, usize),
}

struct Block {
    path: Vec<String>,
    close: usize,
}

fn scan(text: &str) -> (Vec<Val>, Vec<Block>) {
    let b = text.as_bytes();
    let (mut vals, mut blocks) = (Vec::new(), Vec::new());
    let mut stack: Vec<String> = Vec::new();
    let mut pending: Option<(String, usize)> = None;
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'"' => {
                let start = i + 1;
                let mut j = start;
                while j < b.len() && b[j] != b'"' {
                    j += if b[j] == b'\\' { 2 } else { 1 };
                }
                let end = j.min(b.len());
                let s = text[start..end].to_string();
                match pending.take() {
                    None => pending = Some((s, i)),
                    Some((key, key_start)) => vals.push(Val { path: stack.clone(), key, key_start, val: (start, end) }),
                }
                i = end + 1;
            }
            b'{' => {
                stack.push(pending.take().map(|p| p.0).unwrap_or_default());
                i += 1;
            }
            b'}' => {
                blocks.push(Block { path: stack.clone(), close: i });
                stack.pop();
                pending = None;
                i += 1;
            }
            b'/' if b.get(i + 1) == Some(&b'/') => {
                while i < b.len() && b[i] != b'\n' {
                    i += 1;
                }
            }
            _ => i += 1,
        }
    }
    (vals, blocks)
}

/// O caminho (sem a raiz) é `block`, ignorando maiúsculas.
fn is_at(path: &[String], block: &[&str]) -> bool {
    path.len() == block.len() + 1 && path[1..].iter().zip(block).all(|(a, b)| a.eq_ignore_ascii_case(b))
}

pub(crate) fn get_app_value(text: &str, appid: &str) -> Option<String> {
    let (block, key) = spot(appid);
    scan(text)
        .0
        .into_iter()
        .find(|v| v.key.eq_ignore_ascii_case(key) && is_at(&v.path, &block))
        .map(|v| text[v.val.0..v.val.1].to_string())
}

fn line_indent(text: &str, pos: usize) -> &str {
    let start = text[..pos].rfind('\n').map_or(0, |n| n + 1);
    let line = &text[start..pos];
    &line[..line.len() - line.trim_start().len()]
}

/// Texto novo com a chave do overlay do app (ou da conta) em `value` (`None` tira a linha).
/// `None` se o arquivo não tem o bloco de cima (`apps` ou `system`): aí não se mexe.
pub(crate) fn set_app_value(text: &str, appid: &str, value: Option<&str>) -> Option<String> {
    let (block, key) = spot(appid);
    let (vals, blocks) = scan(text);
    if let Some(v) = vals.iter().find(|v| v.key.eq_ignore_ascii_case(key) && is_at(&v.path, &block)) {
        return Some(match value {
            Some(new) => format!("{}{new}{}", &text[..v.val.0], &text[v.val.1..]),
            None => {
                let start = text[..v.key_start].rfind('\n').map_or(0, |n| n + 1);
                let end = text[v.val.1..].find('\n').map_or(text.len(), |n| v.val.1 + n + 1);
                format!("{}{}", &text[..start], &text[end..])
            }
        });
    }
    let value = value?; // Tirar uma chave que já não existe: nada a fazer.
    if let Some(app) = blocks.iter().find(|b| is_at(&b.path, &block)) {
        let ind = line_indent(text, app.close);
        let at = text[..app.close].rfind('\n').map_or(app.close, |n| n + 1);
        return Some(format!("{}{ind}\t\"{key}\"\t\t\"{value}\"\n{}", &text[..at], &text[at..]));
    }
    let (last, parent) = block.split_last()?;
    let apps = blocks.iter().find(|b| is_at(&b.path, parent))?;
    let ind = line_indent(text, apps.close);
    let at = text[..apps.close].rfind('\n').map_or(apps.close, |n| n + 1);
    Some(format!(
        "{}{ind}\t\"{last}\"\n{ind}\t{{\n{ind}\t\t\"{key}\"\t\t\"{value}\"\n{ind}\t}}\n{}",
        &text[..at],
        &text[at..]
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    const BASE: &str = "\"UserLocalConfigStore\"\n{\n\t\"Software\"\n\t{\n\t\t\"Valve\"\n\t\t{\n\t\t\t\"Steam\"\n\t\t\t{\n\t\t\t\t\"apps\"\n\t\t\t\t{\n\t\t\t\t\t\"10\"\n\t\t\t\t\t{\n\t\t\t\t\t\t\"LastPlayed\"\t\t\"1\"\n\t\t\t\t\t}\n\t\t\t\t\t\"20\"\n\t\t\t\t\t{\n\t\t\t\t\t\t\"OverlayAppEnable\"\t\t\"1\"\n\t\t\t\t\t}\n\t\t\t\t}\n\t\t\t}\n\t\t}\n\t}\n}\n";

    fn setup(text: &str) -> (tempfile::TempDir, PathBuf, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("localconfig.vdf");
        fs::write(&file, text).unwrap();
        let journal = dir.path().join("j").join("steam-overlay.json");
        (dir, file, journal)
    }

    #[test]
    fn key_absent_is_added_and_removed_back() {
        let (_d, file, journal) = setup(BASE);
        assert!(disable(&file, "10", &journal).unwrap());
        let t = fs::read_to_string(&file).unwrap();
        assert_eq!(get_app_value(&t, "10").as_deref(), Some("0"));
        assert!(keyvalues_parser::parse(&t).is_ok());
        assert!(pending(&journal));
        assert_eq!(restore(&journal).unwrap(), 1);
        assert_eq!(fs::read_to_string(&file).unwrap(), BASE);
        assert!(!journal.exists());
    }

    #[test]
    fn key_present_goes_back_to_old_value() {
        let (_d, file, journal) = setup(BASE);
        assert!(disable(&file, "20", &journal).unwrap());
        assert_eq!(get_app_value(&fs::read_to_string(&file).unwrap(), "20").as_deref(), Some("0"));
        // O launcher fechou no meio: o diário segue no disco e a devolução vem depois.
        assert!(pending(&journal));
        restore(&journal).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), BASE);
        // Devolver de novo não muda nada.
        assert_eq!(restore(&journal).unwrap(), 0);
        assert_eq!(fs::read_to_string(&file).unwrap(), BASE);
    }

    #[test]
    fn app_absent_gets_a_block() {
        let (_d, file, journal) = setup(BASE);
        assert!(disable(&file, "30", &journal).unwrap());
        let t = fs::read_to_string(&file).unwrap();
        assert_eq!(get_app_value(&t, "30").as_deref(), Some("0"));
        assert!(keyvalues_parser::parse(&t).is_ok());
        restore(&journal).unwrap();
        let back = fs::read_to_string(&file).unwrap();
        assert_eq!(get_app_value(&back, "30"), None);
    }

    #[test]
    fn already_off_or_no_apps_block_is_left_alone() {
        let off = BASE.replace("\"OverlayAppEnable\"\t\t\"1\"", "\"OverlayAppEnable\"\t\t\"0\"");
        let (_d, file, journal) = setup(&off);
        assert!(!disable(&file, "20", &journal).unwrap());
        assert!(!journal.exists());
        let (_d2, file2, journal2) = setup("\"UserLocalConfigStore\"\n{\n}\n");
        assert!(!disable(&file2, "20", &journal2).unwrap());
        assert!(!journal2.exists());
    }

    #[test]
    fn absent_key_still_absent_counts_as_restored() {
        let (_d, file, journal) = setup(BASE);
        assert!(disable(&file, "10", &journal).unwrap());
        // A escrita do localconfig "falhou": a chave segue ausente.
        fs::write(&file, BASE).unwrap();
        assert_eq!(restore(&journal).unwrap(), 1);
        assert!(!pending(&journal));
        assert_eq!(fs::read_to_string(&file).unwrap(), BASE);
    }

    #[test]
    fn global_overlay_off_and_back_keeps_the_rest() {
        let with_system = BASE.replacen(
            "	\"Software\"",
            "	\"system\"
	{
		\"enablegameoverlay\"		\"1\"
	}
	\"Software\"",
            1,
        );
        let (_d, file, journal) = setup(&with_system);
        assert!(!global_off(&file));
        assert!(disable(&file, "", &journal).unwrap());
        assert!(global_off(&file));
        let t = fs::read_to_string(&file).unwrap();
        assert!(keyvalues_parser::parse(&t).is_ok());
        // O overlay do app não mudou.
        assert_eq!(get_app_value(&t, "20").as_deref(), Some("1"));
        // De novo: já está desligado, o diário guarda o valor do começo.
        assert!(!disable(&file, "", &journal).unwrap());
        assert_eq!(restore(&journal).unwrap(), 1);
        assert_eq!(fs::read_to_string(&file).unwrap(), with_system);
        // Sem o bloco `system`, ele nasce na raiz e some de novo ao devolver.
        let (_d2, file2, journal2) = setup(BASE);
        assert!(disable(&file2, "", &journal2).unwrap());
        assert!(global_off(&file2));
        restore(&journal2).unwrap();
        assert_eq!(get_app_value(&fs::read_to_string(&file2).unwrap(), ""), None);
    }

    #[test]
    fn corrupt_journal_is_set_aside_not_overwritten() {
        let (_d, file, journal) = setup(BASE);
        fs::create_dir_all(journal.parent().unwrap()).unwrap();
        fs::write(&journal, "{ quebrado").unwrap();
        assert!(disable(&file, "20", &journal).unwrap());
        assert_eq!(fs::read_to_string(journal.with_extension("corrupt")).unwrap(), "{ quebrado");
        assert!(pending(&journal));
    }
}
