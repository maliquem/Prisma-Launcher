use std::path::PathBuf;

/// Caminhos prontos recebidos de `src-tauri`; o núcleo nunca resolve pastas do Windows.
#[derive(Clone, Debug)]
pub struct Paths {
    pub db: PathBuf,
    pub media: PathBuf,
    pub logs: PathBuf,
}
