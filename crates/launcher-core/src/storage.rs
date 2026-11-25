//! Onde ficam os dados: modo portátil (pasta `data` ao lado do exe) ou instalado (AppData), a pasta das
//! mídias, e a mudança segura de um lugar para outro.
//!
//! Mudar de lugar acontece na abertura, antes de abrir o banco: o pedido fica num arquivo e o launcher
//! reabre. Mover é renomear (mesmo disco) ou copiar e conferir o tamanho de cada arquivo, e só então
//! apagar a origem. Se algo falha no meio, o que já chegou ao destino volta e a origem fica como estava.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};

/// Arquivo ao lado do exe que liga o modo portátil.
pub const PORTABLE_MARKER: &str = "portable";
/// Pasta dos dados no modo portátil, ao lado do exe.
pub const DATA_DIR: &str = "data";
const DB_FILE: &str = "library.db";
/// Pasta das mídias escolhida (ausente = a padrão do modo).
const MEDIA_FILE: &str = "media-dir.txt";
/// Troca da pasta das mídias pedida, feita na próxima abertura.
const MEDIA_NEXT: &str = "media-next.txt";
/// De onde trazer os dados na próxima abertura (troca de modo).
const MOVE_FROM: &str = "move-from.json";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Portable,
    Install,
}

/// As duas raízes dos dados: o banco fica em `roaming`, o resto em `local`. No portátil são a mesma.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Layout {
    pub roaming: PathBuf,
    pub local: PathBuf,
}

impl Layout {
    pub fn portable(exe_dir: &Path) -> Layout {
        let d = exe_dir.join(DATA_DIR);
        Layout { roaming: d.clone(), local: d }
    }

    pub fn db(&self) -> PathBuf {
        self.roaming.join(DB_FILE)
    }

    pub fn default_media(&self) -> PathBuf {
        self.local.join("media")
    }

    fn roots(&self) -> Vec<&Path> {
        if self.roaming == self.local { vec![&self.local] } else { vec![&self.roaming, &self.local] }
    }
}

pub fn mode(exe_dir: &Path) -> Mode {
    if exe_dir.join(PORTABLE_MARKER).is_file() { Mode::Portable } else { Mode::Install }
}

/// Onde os dados vão morar no modo dado.
pub fn layout_for(mode: Mode, exe_dir: &Path, installed: &Layout) -> Layout {
    match mode {
        Mode::Portable => Layout::portable(exe_dir),
        Mode::Install => installed.clone(),
    }
}

#[derive(Clone, Debug)]
pub struct Resolved {
    pub mode: Mode,
    /// Onde os dados estão nesta abertura (a origem, se a mudança falhou).
    pub layout: Layout,
    pub media: PathBuf,
    /// O que não deu certo nesta abertura, para a tela mostrar.
    pub errors: Vec<MoveIssue>,
}

/// Uma mudança de pasta que falhou na abertura: `kind` é "data" ou "media"; `path` é a origem dos dados
/// ou o destino das mídias; `detail` é o erro do sistema.
#[derive(Clone, Debug, Serialize)]
pub struct MoveIssue {
    pub kind: &'static str,
    pub path: PathBuf,
    pub detail: String,
}

impl std::fmt::Display for MoveIssue {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{} {}: {}", self.kind, self.path.display(), self.detail)
    }
}

/// Decide os caminhos desta abertura, fazendo antes a mudança pedida na anterior. Roda antes de abrir o
/// banco e antes do log (os erros voltam em `errors`).
pub fn resolve(exe_dir: &Path, installed: &Layout) -> Resolved {
    let mode = mode(exe_dir);
    let target = layout_for(mode, exe_dir, installed);
    let mut errors = Vec::new();
    let pending = target.local.join(MOVE_FROM);
    let layout = match read_json::<Layout>(&pending) {
        Some(from) if from != target => match move_data(&from, &target, &fs_copy) {
            Ok(()) => {
                let _ = fs::remove_file(&pending);
                target
            }
            // O pedido fica: a próxima abertura tenta de novo. Até lá, os dados seguem na origem.
            Err(e) => {
                errors.push(MoveIssue { kind: "data", path: from.local.clone(), detail: e.to_string() });
                from
            }
        },
        Some(_) => {
            let _ = fs::remove_file(&pending);
            target
        }
        None => target,
    };
    let mut media = media_dir(&layout);
    let next_file = layout.local.join(MEDIA_NEXT);
    if let Ok(next) = fs::read_to_string(&next_file) {
        let _ = fs::remove_file(&next_file);
        let next = PathBuf::from(next.trim());
        if next != media {
            match move_media(&layout, &media, &next, &fs_copy) {
                Ok(()) => media = next,
                Err(e) => errors.push(MoveIssue { kind: "media", path: next, detail: e.to_string() }),
            }
        }
    }
    Resolved { mode, layout, media, errors }
}

/// A pasta das mídias em uso: a escolhida ou a padrão.
pub fn media_dir(layout: &Layout) -> PathBuf {
    fs::read_to_string(layout.local.join(MEDIA_FILE))
        .ok()
        .map(|s| PathBuf::from(s.trim()))
        .filter(|p| p.is_absolute())
        .unwrap_or_else(|| layout.default_media())
}

/// Pede a troca de modo: na próxima abertura, os dados de `from` vão para `to`.
pub fn request_data_move(from: &Layout, to: &Layout) -> io::Result<()> {
    if from == to {
        return Ok(());
    }
    fs::create_dir_all(&to.local)?;
    let json = serde_json::to_string(from).map_err(io::Error::other)?;
    fs::write(to.local.join(MOVE_FROM), json)
}

/// Por que uma pasta não serve para as mídias (`Err` com o código que a tela traduz).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MediaDirRejected {
    Relative,
    /// Uma pasta dentro da outra.
    Nested,
    /// Dentro da pasta dos dados sem ser a padrão: a troca de modo a levaria junto.
    InsideData,
    /// Já tem arquivos: misturaria com os nossos e o banco passaria a apontar para eles.
    NotEmpty,
}

impl MediaDirRejected {
    pub fn code(self) -> &'static str {
        match self {
            MediaDirRejected::Relative => "media_dir_relative",
            MediaDirRejected::Nested => "media_dir_nested",
            MediaDirRejected::InsideData => "media_dir_inside_data",
            MediaDirRejected::NotEmpty => "media_dir_not_empty",
        }
    }
}

/// Confere se `to` pode receber as mídias que estão em `current`.
pub fn check_media_dir(layout: &Layout, current: &Path, to: &Path) -> Result<(), MediaDirRejected> {
    if !to.is_absolute() {
        return Err(MediaDirRejected::Relative);
    }
    if to != current && (to.starts_with(current) || current.starts_with(to)) {
        return Err(MediaDirRejected::Nested);
    }
    if to != current && to != layout.default_media() {
        if layout.roots().iter().any(|r| to.starts_with(r)) {
            return Err(MediaDirRejected::InsideData);
        }
        if fs::read_dir(to).is_ok_and(|mut d| d.next().is_some()) {
            return Err(MediaDirRejected::NotEmpty);
        }
    }
    Ok(())
}

/// Pede a troca da pasta das mídias, feita na próxima abertura (ver [`check_media_dir`]).
pub fn request_media_move(layout: &Layout, current: &Path, to: &Path) -> io::Result<()> {
    check_media_dir(layout, current, to).map_err(|r| io::Error::new(io::ErrorKind::InvalidInput, r.code()))?;
    fs::write(layout.local.join(MEDIA_NEXT), to.to_string_lossy().as_bytes())
}

/// Copia um arquivo e devolve quantos bytes escreveu. Os testes trocam para simular falha no meio.
pub type CopyFn<'a> = dyn Fn(&Path, &Path) -> io::Result<u64> + 'a;

pub fn fs_copy(from: &Path, to: &Path) -> io::Result<u64> {
    fs::copy(from, to)
}

/// O conteúdo de uma pasta; pasta que não existe conta como vazia, qualquer outro erro volta.
fn entries(dir: &Path) -> io::Result<Vec<PathBuf>> {
    match fs::read_dir(dir) {
        Ok(it) => it.map(|e| e.map(|e| e.path())).collect(),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(e),
    }
}

fn is_db_file(name: &str) -> bool {
    name.starts_with(DB_FILE)
}

/// Move os dados de uma disposição para outra: banco para `to.roaming`, o resto para `to.local`. Os
/// caminhos guardados no banco que apontavam para `from.local` passam a apontar para `to.local`.
pub fn move_data(from: &Layout, to: &Layout, copy: &CopyFn<'_>) -> io::Result<()> {
    let mut moves = Vec::new();
    for root in from.roots() {
        for src in entries(root)? {
            let name = src.file_name().unwrap_or_default().to_string_lossy().into_owned();
            let lower = name.to_lowercase();
            // O exe, o marcador e a pasta de destino podem morar aqui (instalação do NSIS em `%LOCALAPPDATA%`).
            if name == MOVE_FROM
                || name == PORTABLE_MARKER
                || lower.ends_with(".exe")
                || lower.ends_with(".dll")
                || to.roots().iter().any(|t| t.starts_with(&src))
            {
                continue;
            }
            let dest_root = if is_db_file(&name) { &to.roaming } else { &to.local };
            moves.push((src, dest_root.join(&name)));
        }
    }
    for r in to.roots() {
        fs::create_dir_all(r)?;
    }
    let done = transfer(&moves, copy, true)?;
    let db = to.db();
    if from.local != to.local && db.is_file() {
        if let Err(e) = rewrite_prefix(&db, &from.local, &to.local) {
            done.undo();
            return Err(io::Error::other(e));
        }
    }
    done.finish();
    for root in from.roots() {
        let _ = fs::remove_dir(root);
    }
    Ok(())
}

/// Move o conteúdo da pasta das mídias e corrige os caminhos no banco. Grava a escolha (sem arquivo
/// quando é a padrão).
pub fn move_media(layout: &Layout, from: &Path, to: &Path, copy: &CopyFn<'_>) -> io::Result<()> {
    let mut moves = Vec::new();
    for src in entries(from)? {
        moves.push((src.clone(), to.join(src.file_name().unwrap_or_default())));
    }
    fs::create_dir_all(to)?;
    let done = transfer(&moves, copy, true)?;
    let db = layout.db();
    if db.is_file() {
        if let Err(e) = rewrite_prefix(&db, from, to) {
            done.undo();
            return Err(io::Error::other(e));
        }
    }
    let choice = layout.local.join(MEDIA_FILE);
    let saved = if to == layout.default_media() {
        fs::remove_file(&choice).or_else(|e| if e.kind() == io::ErrorKind::NotFound { Ok(()) } else { Err(e) })
    } else {
        fs::write(&choice, to.to_string_lossy().as_bytes())
    };
    if let Err(e) = saved {
        done.undo();
        // O banco já aponta para o destino: volta junto com os arquivos.
        if db.is_file() {
            let _ = rewrite_prefix(&db, to, from);
        }
        return Err(e);
    }
    done.finish();
    let _ = fs::remove_dir(from);
    Ok(())
}

/// O que já foi levado ao destino, para desfazer (falha) ou apagar a origem (sucesso).
#[derive(Debug, Default)]
struct Transfer {
    renamed: Vec<(PathBuf, PathBuf)>,
    copied: Vec<PathBuf>,
    /// Arquivos e pastas criados no destino pela cópia, na ordem em que nasceram.
    created: Vec<PathBuf>,
}

impl Transfer {
    fn undo(self) {
        for p in self.created.iter().rev() {
            let _ = if p.is_dir() { fs::remove_dir(p) } else { fs::remove_file(p) };
        }
        for (src, dst) in self.renamed.iter().rev() {
            if let Err(e) = fs::rename(dst, src) {
                tracing::error!("não voltou {} para {}: {e}", dst.display(), src.display());
            }
        }
    }

    fn finish(self) {
        for src in &self.copied {
            let gone = if src.is_dir() { fs::remove_dir_all(src) } else { fs::remove_file(src) };
            if let Err(e) = gone {
                tracing::warn!("origem {} ficou: {e}", src.display());
            }
        }
    }
}

/// Leva cada `(origem, destino)`. Antes de mexer em algo, recusa se algum arquivo já existe no destino
/// (nada é sobrescrito). `rename`: tenta renomear primeiro (mesmo disco, instantâneo).
fn transfer(moves: &[(PathBuf, PathBuf)], copy: &CopyFn<'_>, rename: bool) -> io::Result<Transfer> {
    for (src, dst) in moves {
        if let Some(clash) = first_clash(src, dst) {
            return Err(io::Error::new(
                io::ErrorKind::AlreadyExists,
                format!("o destino já tem {}", clash.display()),
            ));
        }
    }
    let mut t = Transfer::default();
    for (src, dst) in moves {
        if rename && !dst.exists() && fs::rename(src, dst).is_ok() {
            t.renamed.push((src.clone(), dst.clone()));
            continue;
        }
        if let Err(e) = copy_tree(src, dst, copy, &mut t.created) {
            t.undo();
            return Err(e);
        }
        t.copied.push(src.clone());
    }
    Ok(t)
}

fn first_clash(src: &Path, dst: &Path) -> Option<PathBuf> {
    let meta = fs::symlink_metadata(src).ok()?;
    if meta.is_dir() {
        if !dst.exists() {
            return None;
        }
        if !dst.is_dir() {
            return Some(dst.to_path_buf());
        }
        fs::read_dir(src).ok()?.flatten().find_map(|e| first_clash(&e.path(), &dst.join(e.file_name())))
    } else {
        dst.exists().then(|| dst.to_path_buf())
    }
}

fn copy_tree(src: &Path, dst: &Path, copy: &CopyFn<'_>, created: &mut Vec<PathBuf>) -> io::Result<()> {
    let meta = fs::symlink_metadata(src)?;
    if meta.is_dir() {
        if !dst.exists() {
            fs::create_dir_all(dst)?;
            created.push(dst.to_path_buf());
        }
        for e in fs::read_dir(src)? {
            let e = e?;
            copy_tree(&e.path(), &dst.join(e.file_name()), copy, created)?;
        }
        Ok(())
    } else if meta.is_file() {
        created.push(dst.to_path_buf());
        let written = copy(src, dst)?;
        let landed = fs::metadata(dst)?.len();
        if written != meta.len() || landed != meta.len() {
            return Err(io::Error::other(format!("cópia incompleta de {}", src.display())));
        }
        Ok(())
    } else {
        // Atalho do sistema (junção, link): não segue nem copia.
        tracing::warn!("{} não é arquivo nem pasta: ficou de fora", src.display());
        Ok(())
    }
}

/// Troca o começo `from` por `to` em todo texto do banco que for um caminho dentro de `from` (capas,
/// miniaturas, ícones de conquista...). Uma transação só: ou tudo, ou nada.
pub fn rewrite_prefix(db: &Path, from: &Path, to: &Path) -> rusqlite::Result<usize> {
    let sep = std::path::MAIN_SEPARATOR;
    let old = format!("{}{sep}", from.to_string_lossy().trim_end_matches(sep));
    let new = format!("{}{sep}", to.to_string_lossy().trim_end_matches(sep));
    let len = old.chars().count() as i64;
    let mut c = Connection::open(db)?;
    let tx = c.transaction()?;
    let tables: Vec<String> = tx
        .prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
             AND sql NOT LIKE 'CREATE VIRTUAL%'",
        )?
        .query_map([], |r| r.get(0))?
        .collect::<Result<_, _>>()?;
    let mut changed = 0;
    for t in tables {
        let cols: Vec<String> = tx
            .prepare(&format!("PRAGMA table_info(\"{t}\")"))?
            .query_map([], |r| Ok((r.get::<_, String>(1)?, r.get::<_, String>(2)?)))?
            .filter_map(Result::ok)
            .filter(|(_, ty)| ty.to_uppercase().contains("TEXT"))
            .map(|(n, _)| n)
            .collect();
        for col in cols {
            changed += tx.execute(
                &format!("UPDATE \"{t}\" SET \"{col}\" = ?2 || substr(\"{col}\", ?3) WHERE substr(\"{col}\", 1, ?4) = ?1"),
                rusqlite::params![old, new, len + 1, len],
            )?;
        }
    }
    tx.commit()?;
    Ok(changed)
}

fn read_json<T: for<'de> Deserialize<'de>>(path: &Path) -> Option<T> {
    serde_json::from_str(&fs::read_to_string(path).ok()?).ok()
}

/// Quanto a pasta das mídias ocupa e quantos jogos têm mídia nela (uma subpasta por jogo).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaUsage {
    pub bytes: u64,
    pub games: usize,
}

pub fn media_usage(dir: &Path) -> MediaUsage {
    let bytes = crate::sys::size::dir_size(dir, &std::sync::atomic::AtomicBool::new(false)).unwrap_or(0);
    let games = fs::read_dir(dir)
        .map(|it| {
            it.flatten()
                .filter(|e| e.path().is_dir() && e.file_name().to_string_lossy().parse::<i64>().is_ok())
                .count()
        })
        .unwrap_or(0);
    MediaUsage { bytes, games }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    fn installed(base: &Path) -> Layout {
        Layout { roaming: base.join("roaming"), local: base.join("local") }
    }

    fn put(p: &Path, body: &str) {
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, body).unwrap();
    }

    /// Banco com um caminho de capa dentro da pasta das mídias.
    fn db_with(path: &Path, cover: &Path) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        let c = Connection::open(path).unwrap();
        c.execute_batch("CREATE TABLE media (game_id INTEGER, path TEXT NOT NULL, thumb_path TEXT, n INTEGER)").unwrap();
        c.execute("INSERT INTO media VALUES (1, ?1, NULL, 3)", [cover.to_string_lossy()]).unwrap();
        c.execute("INSERT INTO media VALUES (2, 'C:\\outra\\capa.jpg', NULL, 4)", []).unwrap();
    }

    fn paths_in(db: &Path) -> Vec<String> {
        let c = Connection::open(db).unwrap();
        let mut s = c.prepare("SELECT path FROM media ORDER BY game_id").unwrap();
        s.query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect()
    }

    #[test]
    fn marker_picks_portable_and_data_folder() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("app");
        fs::create_dir_all(&exe).unwrap();
        let inst = installed(dir.path());
        let r = resolve(&exe, &inst);
        assert_eq!(r.mode, Mode::Install);
        assert_eq!(r.layout, inst);
        assert_eq!(r.media, inst.local.join("media"));
        fs::write(exe.join(PORTABLE_MARKER), "").unwrap();
        let r = resolve(&exe, &inst);
        assert_eq!(r.mode, Mode::Portable);
        assert_eq!(r.layout.local, exe.join("data"));
        assert_eq!(r.layout.db(), exe.join("data").join("library.db"));
        assert_eq!(r.media, exe.join("data").join("media"));
    }

    #[test]
    fn switching_to_portable_and_back_moves_everything() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("app");
        let inst = installed(dir.path());
        let cover = inst.local.join("media").join("1").join("cover.jpg");
        put(&cover, "capa");
        put(&inst.local.join("logs").join("a.log"), "log");
        db_with(&inst.db(), &cover);
        put(&exe.join("Prisma Launcher.exe"), "exe");

        // Para portátil: marcador + pedido, e a próxima abertura muda.
        fs::write(exe.join(PORTABLE_MARKER), "").unwrap();
        request_data_move(&inst, &Layout::portable(&exe)).unwrap();
        let r = resolve(&exe, &inst);
        assert!(r.errors.is_empty(), "{:?}", r.errors);
        let data = exe.join("data");
        assert_eq!(r.layout.local, data);
        assert!(data.join("library.db").is_file());
        assert!(data.join("logs").join("a.log").is_file());
        let moved = data.join("media").join("1").join("cover.jpg");
        assert_eq!(fs::read_to_string(&moved).unwrap(), "capa");
        assert_eq!(paths_in(&data.join("library.db")), [moved.to_string_lossy().into_owned(), "C:\\outra\\capa.jpg".into()]);
        assert!(!inst.db().exists() && !inst.local.join("media").exists(), "origem apagada");
        assert!(!data.join(MOVE_FROM).exists(), "pedido cumprido");
        assert!(exe.join("Prisma Launcher.exe").is_file());

        // De volta para instalado.
        fs::remove_file(exe.join(PORTABLE_MARKER)).unwrap();
        request_data_move(&Layout::portable(&exe), &inst).unwrap();
        let r = resolve(&exe, &inst);
        assert!(r.errors.is_empty(), "{:?}", r.errors);
        assert_eq!(r.layout, inst);
        assert!(inst.db().is_file());
        assert_eq!(paths_in(&inst.db())[0], cover.to_string_lossy());
        assert!(cover.is_file());
        assert!(!data.exists());
    }

    /// Instalação do NSIS: o exe e os dados dividem `%LOCALAPPDATA%\Prisma Launcher`.
    #[test]
    fn portable_inside_the_nsis_folder_leaves_the_exe() {
        let dir = tempfile::tempdir().unwrap();
        let inst = installed(dir.path());
        let exe = inst.local.clone();
        put(&exe.join("Prisma Launcher.exe"), "exe");
        put(&exe.join("uninstall.exe"), "u");
        let cover = inst.local.join("media").join("1").join("c.jpg");
        put(&cover, "c");
        db_with(&inst.db(), &cover);
        let to = Layout::portable(&exe);
        fs::write(exe.join(PORTABLE_MARKER), "").unwrap();
        request_data_move(&inst, &to).unwrap();
        let r = resolve(&exe, &inst);
        assert!(r.errors.is_empty(), "{:?}", r.errors);
        assert_eq!(r.mode, Mode::Portable);
        assert!(exe.join(PORTABLE_MARKER).is_file(), "o marcador fica ao lado do exe");
        assert!(exe.join("Prisma Launcher.exe").is_file() && exe.join("uninstall.exe").is_file());
        let moved = to.local.join("media").join("1").join("c.jpg");
        assert!(moved.is_file() && !cover.exists());
        assert_eq!(paths_in(&to.db())[0], moved.to_string_lossy(), "o novo prefixo contém o antigo: troca uma vez só");
    }

    #[test]
    fn failure_mid_copy_keeps_the_source() {
        let dir = tempfile::tempdir().unwrap();
        let from = installed(dir.path());
        put(&from.db(), "banco");
        for i in 0..5 {
            put(&from.local.join("media").join(i.to_string()).join("c.jpg"), "capa");
        }
        let to = Layout::portable(&dir.path().join("app"));
        let calls = Cell::new(0);
        let flaky = |a: &Path, b: &Path| {
            calls.set(calls.get() + 1);
            if calls.get() == 3 { Err(io::Error::other("disco cheio")) } else { fs::copy(a, b) }
        };
        // Sem renomear: força a cópia, como entre discos.
        let moves: Vec<_> = [&from.db(), &from.local.join("media")]
            .into_iter()
            .map(|s| (s.clone(), to.local.join(s.file_name().unwrap())))
            .collect();
        assert!(transfer(&moves, &flaky, false).is_err());
        assert_eq!(fs::read_to_string(from.db()).unwrap(), "banco");
        for i in 0..5 {
            assert!(from.local.join("media").join(i.to_string()).join("c.jpg").is_file());
        }
        assert!(!to.local.join("media").exists(), "a cópia parcial sai do destino");
        assert!(!to.db().exists());
    }

    #[test]
    fn short_copy_counts_as_failure() {
        let dir = tempfile::tempdir().unwrap();
        let src = dir.path().join("a.bin");
        put(&src, "12345");
        let short = |_: &Path, b: &Path| fs::write(b, "12").map(|_| 2);
        let err = transfer(&[(src.clone(), dir.path().join("b.bin"))], &short, false).unwrap_err();
        assert!(err.to_string().contains("incompleta"));
        assert!(src.is_file() && !dir.path().join("b.bin").exists());
    }

    #[test]
    fn existing_file_in_destination_stops_before_touching_anything() {
        let dir = tempfile::tempdir().unwrap();
        let from = installed(dir.path());
        put(&from.db(), "novo");
        let to = Layout::portable(&dir.path().join("app"));
        put(&to.db(), "velho");
        assert!(move_data(&from, &to, &fs_copy).is_err());
        assert_eq!(fs::read_to_string(from.db()).unwrap(), "novo");
        assert_eq!(fs::read_to_string(to.db()).unwrap(), "velho");
    }

    #[test]
    fn failed_data_move_runs_from_the_source_and_retries() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("app");
        let inst = installed(dir.path());
        put(&inst.db(), "novo");
        fs::create_dir_all(&exe).unwrap();
        fs::write(exe.join(PORTABLE_MARKER), "").unwrap();
        let to = Layout::portable(&exe);
        request_data_move(&inst, &to).unwrap();
        put(&to.db(), "conflito");
        let r = resolve(&exe, &inst);
        assert_eq!(r.layout, inst, "segue com os dados da origem");
        assert_eq!(r.errors.len(), 1);
        assert!(to.local.join(MOVE_FROM).is_file(), "tenta de novo na próxima");
    }

    #[test]
    fn media_moves_to_a_custom_folder_and_back() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("app");
        let inst = installed(dir.path());
        let cover = inst.default_media().join("1").join("cover.jpg");
        put(&cover, "capa");
        db_with(&inst.db(), &cover);
        let custom = dir.path().join("D").join("Mídias");

        request_media_move(&inst, &inst.default_media(), &custom).unwrap();
        let r = resolve(&exe, &inst);
        assert!(r.errors.is_empty(), "{:?}", r.errors);
        assert_eq!(r.media, custom);
        let moved = custom.join("1").join("cover.jpg");
        assert!(moved.is_file() && !cover.exists());
        assert_eq!(paths_in(&inst.db())[0], moved.to_string_lossy());
        assert_eq!(media_dir(&inst), custom, "a escolha fica gravada");

        request_media_move(&inst, &custom, &inst.default_media()).unwrap();
        let r = resolve(&exe, &inst);
        assert_eq!(r.media, inst.default_media());
        assert!(cover.is_file());
        assert!(!inst.local.join(MEDIA_FILE).exists(), "a padrão não precisa de arquivo");
        assert_eq!(paths_in(&inst.db())[0], cover.to_string_lossy());
    }

    #[test]
    fn media_move_failure_keeps_the_old_folder() {
        let dir = tempfile::tempdir().unwrap();
        let inst = installed(dir.path());
        let cover = inst.default_media().join("1").join("cover.jpg");
        put(&cover, "capa");
        db_with(&inst.db(), &cover);
        let custom = dir.path().join("D");
        request_media_move(&inst, &inst.default_media(), &custom).unwrap();
        put(&custom.join("1").join("cover.jpg"), "outra"); // apareceu depois do pedido
        let r = resolve(&dir.path().join("app"), &inst);
        assert_eq!(r.media, inst.default_media());
        assert_eq!(r.errors.len(), 1);
        assert_eq!(fs::read_to_string(&cover).unwrap(), "capa");
        assert_eq!(paths_in(&inst.db())[0], cover.to_string_lossy());
    }

    #[test]
    fn media_folder_rules() {
        let dir = tempfile::tempdir().unwrap();
        let inst = installed(dir.path());
        let cur = inst.default_media();
        assert!(request_media_move(&inst, &cur, &cur.join("sub")).is_err());
        assert!(request_media_move(&inst, &cur, &inst.local.join("outra")).is_err());
        assert!(request_media_move(&inst, &cur, Path::new("relativa")).is_err());
        let other = dir.path().join("Fotos");
        put(&other.join("minha.jpg"), "x");
        assert_eq!(check_media_dir(&inst, &cur, &other), Err(MediaDirRejected::NotEmpty));
        let empty = dir.path().join("Vazia");
        fs::create_dir_all(&empty).unwrap();
        assert_eq!(check_media_dir(&inst, &cur, &empty), Ok(()));
        assert_eq!(check_media_dir(&inst, &cur, &dir.path().join("Nova")), Ok(()));
    }

    #[test]
    fn unreadable_media_folder_stops_the_move() {
        let dir = tempfile::tempdir().unwrap();
        let inst = installed(dir.path());
        let not_a_dir = dir.path().join("arquivo");
        put(&not_a_dir, "x");
        let custom = dir.path().join("D");
        assert!(move_media(&inst, &not_a_dir, &custom, &fs_copy).is_err());
        assert!(!inst.local.join(MEDIA_FILE).exists(), "a escolha não muda");
        assert!(not_a_dir.is_file());
    }

    #[test]
    fn usage_counts_bytes_and_games() {
        let dir = tempfile::tempdir().unwrap();
        put(&dir.path().join("1").join("a.jpg"), "1234");
        put(&dir.path().join("2").join("b.jpg"), "12");
        put(&dir.path().join("emulators").join("x.jpg"), "1");
        assert_eq!(media_usage(dir.path()), MediaUsage { bytes: 7, games: 2 });
    }
}
