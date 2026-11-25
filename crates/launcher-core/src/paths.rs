use std::path::PathBuf;

/// Caminhos prontos recebidos de `src-tauri`; o núcleo nunca resolve pastas do Windows.
#[derive(Clone, Debug)]
pub struct Paths {
    pub db: PathBuf,
    pub media: PathBuf,
    pub logs: PathBuf,
    /// Raiz dos dados locais (downloads, caches); a mídia pode estar fora dela.
    pub data: PathBuf,
}
