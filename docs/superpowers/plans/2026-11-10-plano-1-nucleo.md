# Prisma Launcher — Plano 1: núcleo Rust e comandos Tauri

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Um backend completo e testável sem interface: biblioteca SQLite, importação de Steam, Epic, GOG e jogos manuais, metadados (loja, SteamGridDB, IGDB), cache de mídia, abrir jogos, tempo de jogo, e os comandos e eventos Tauri que as interfaces vão consumir.

**Architecture:** Workspace Cargo. `crates/launcher-core` concentra toda a regra de negócio e não depende do Tauri; `src-tauri` só converte comandos e repassa eventos. Tudo o que toca o sistema (registro, processos, relógio, rede, cofre de credenciais) fica atrás de uma trait com implementação falsa para testes.

**Tech Stack:** Rust 1.99, edition 2024; Tauri 2; rusqlite 0.41 (`bundled`); thiserror 2; serde/serde_json 1; reqwest 0.13 (`json`, `rustls-tls`); tokio 1; image 0.25; blake3 1.8; strsim 0.11; async-trait 0.1 (traits assíncronas usadas como `dyn`); keyvalues-parser 0.2; winreg 0.56; sysinfo 0.40; keyring 4; tracing 0.1 + tracing-subscriber 0.3 + tracing-appender 0.2; testes: tempfile 3, wiremock 0.6.

**Spec:** `docs/superpowers/specs/2026-11-10-prisma-launcher-design.md` (seções 3 a 7, 9 e 10). Fora deste plano: a ponte `prisma-link` e o servidor no Prisma (Plano 2), as interfaces React desktop e tela cheia, depois da direção visual da `/ui` (Plano 3), instalador, updater e guia (Plano 4).

## Global Constraints

- Windows 11 apenas; o código pode usar `#[cfg(windows)]` sem alternativa para outros sistemas.
- `launcher-core` não depende de `tauri`.
- Banco: `%APPDATA%\Prisma Launcher\library.db`. Mídia e logs: `%LOCALAPPDATA%\Prisma Launcher\media` e `...\logs`. O núcleo recebe esses caminhos prontos (`Paths`); só `src-tauri` resolve as pastas do Windows.
- Antes de cada migração, copiar o banco para `library.db.bak`.
- A importação nunca apaga linhas de `games` e nunca escreve em `game_overrides`.
- Fontes e provedores só leem; nenhum arquivo ou chave de registro de terceiros é alterado.
- Nenhum teste usa a rede, o registro real ou processos reais.
- Tempo é sempre segundos Unix em `i64`, vindo de `Clock`.
- Constantes da spec: IGDB no máximo 4 requisições/s; verificação de processos a cada 2 s; desistência da abertura em 180 s; fim da sessão após 5 s sem processo; gravação da sessão a cada 60 s.
- Comandos Tauri devolvem erro como `{ "code": string, "params": object }`.
- Commits em português, terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Pastas com prefixo comum** (`C:\Games\Hades` e `C:\Games\Hades II`): o tempo de jogo de um nunca pode ser contado no outro. Teste na Task 13.
2. **Launcher morto no meio de uma sessão:** ao reabrir, a sessão aberta fecha no último `last_seen_at`, não fica aberta para sempre nem soma o tempo em que o launcher esteve fechado. Teste na Task 13.
3. **Jogo desinstalado e reinstalado:** volta a `installed = true` com o mesmo `id`, mantendo tempo de jogo, edições e metadados. Teste na Task 3.
4. **Banco criado por uma versão mais nova do launcher:** o app recusa abrir com erro claro e não migra nem sobrescreve. Teste na Task 2.
5. **Itens da Steam que não são jogos** (Steamworks Common Redistributables, appid 228980) e **bibliotecas Steam em outro disco ou com caminho não ASCII:** o primeiro não entra, as segundas entram. Testes na Task 5.

---

## Estrutura de arquivos

```
Cargo.toml                                  workspace (members: crates/*, src-tauri)
crates/launcher-core/
  Cargo.toml
  src/lib.rs                                reexports, Core (fachada)
  src/paths.rs                              Paths
  src/clock.rs                              Clock, SystemClock, FakeClock
  src/events.rs                             CoreEvent, EventSink
  src/library/{mod,db,migrations,games,sessions,settings}.rs
  src/sys/{registry,processes,shell,credentials}.rs   traits + impl Windows + fakes
  src/sources/{mod,steam,vdf,epic,gog,manual,import}.rs
  src/metadata/{mod,matching,http,store_steam,store_gog,steam_local,steamgriddb,igdb,queue}.rs
  src/media/{mod,cache}.rs
  src/launch/{mod,command,tracker}.rs
  tests/fixtures/{steam,epic,http}/...
src-tauri/src/{lib,commands,error,state,tray}.rs
```

Tipos compartilhados (definidos na Task 1 e 3, usados em todo o plano):

```rust
// sources/mod.rs
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SourceId { Steam, Epic, Gog, Manual }

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum LaunchSpec {
    Uri { uri: String },
    Exe { path: PathBuf, args: Vec<String>, workdir: Option<PathBuf> },
}

#[derive(Clone, Debug, PartialEq)]
pub struct ImportedGame {
    pub source: SourceId, pub source_id: String, pub name: String,
    pub install_dir: PathBuf, pub launch: LaunchSpec,
}

pub trait Source: Send + Sync {
    fn id(&self) -> SourceId;
    fn scan(&self) -> Result<Vec<ImportedGame>, SourceError>;
}

#[derive(Debug, thiserror::Error)]
pub enum SourceError {
    #[error("not installed")] NotInstalled,
    #[error("io: {0}")] Io(#[from] std::io::Error),
    #[error("parse {file}: {msg}")] Parse { file: PathBuf, msg: String },
}
```

---

### Task 1: Workspace, `launcher-core`, relógio, eventos e log

**Files:**
- Create: `Cargo.toml` (workspace, `resolver = "3"`, `[workspace.dependencies]` com as versões do Tech Stack, `[profile.release]` movido de `src-tauri/Cargo.toml`)
- Modify: `src-tauri/Cargo.toml` (remover `[profile.release]`, usar `workspace = true` em serde/serde_json, depender de `launcher-core = { path = "../crates/launcher-core" }`)
- Create: `crates/launcher-core/Cargo.toml`, `src/lib.rs`, `src/paths.rs`, `src/clock.rs`, `src/events.rs`
- Test: testes unitários em `clock.rs` e `events.rs`

**Interfaces:**
- Produces:
  - `pub struct Paths { pub db: PathBuf, pub media: PathBuf, pub logs: PathBuf }`
  - `pub trait Clock: Send + Sync { fn now(&self) -> i64; }`, `SystemClock`, `FakeClock::new(start) / .set(t) / .advance(secs)` (interior `AtomicI64`)
  - `pub type EventSink = Arc<dyn Fn(CoreEvent) + Send + Sync>`
  - `CoreEvent` (serde, `#[serde(tag = "type", rename_all = "camelCase")]`):
    `ImportStarted { source: SourceId }`, `ImportFinished { source: SourceId, count: usize }`, `ImportFailed { source: SourceId, code: String }`, `LibraryChanged`, `MetadataUpdated { game_id: i64 }`, `NeedsConfirmation { game_id: i64 }`, `SessionStarted { game_id: i64 }`, `SessionEnded { game_id: i64, seconds: i64 }`, `LaunchTimedOut { game_id: i64 }`
  - `pub fn init_logging(logs: &Path) -> tracing_appender::non_blocking::WorkerGuard` (arquivo `launcher.log`, rotação diária, mantém 7 arquivos)

- [ ] **Step 1:** Escrever `fake_clock_advances` (`FakeClock::new(100)`, `advance(5)` → `now() == 105`) e `core_event_serializes_tagged` (`ImportFinished{source: Steam, count: 3}` → `{"type":"importFinished","source":"steam","count":3}`).
- [ ] **Step 2:** `cargo test -p launcher-core` → falha de compilação.
- [ ] **Step 3:** Criar o workspace, os tipos acima e `SourceId` (em `sources/mod.rs`, só o enum por enquanto).
- [ ] **Step 4:** `cargo test -p launcher-core` → PASS; `cargo build -p prisma-launcher` → compila.
- [ ] **Step 5:** Commit `Workspace e esqueleto do launcher-core`.

---

### Task 2: Banco, migrações e configurações

**Files:**
- Create: `crates/launcher-core/src/library/{mod,db,migrations,settings}.rs`

**Interfaces:**
- Produces:
  - `pub struct Db { conn: Mutex<rusqlite::Connection> }`, `Db::open(path: &Path) -> Result<Db, DbError>`, `Db::open_in_memory() -> Result<Db, DbError>`, `Db::with<T>(&self, f: impl FnOnce(&Connection) -> rusqlite::Result<T>) -> Result<T, DbError>`
  - `DbError { Sqlite(rusqlite::Error), Io(io::Error), TooNew { found: i64, supported: i64 } }`
  - `pub const SCHEMA_VERSION: i64 = 1;`
  - `Settings::get(&Db, key) -> Result<Option<String>, DbError>`, `Settings::set(&Db, key, value) -> Result<(), DbError>`

Esquema v1 (em `migrations.rs`, versão em `PRAGMA user_version`, `PRAGMA foreign_keys = ON`, `journal_mode = WAL`):

```sql
CREATE TABLE games (id INTEGER PRIMARY KEY, source TEXT NOT NULL, source_id TEXT NOT NULL,
  name TEXT NOT NULL, install_dir TEXT NOT NULL, launch TEXT NOT NULL,      -- launch = JSON de LaunchSpec
  installed INTEGER NOT NULL DEFAULT 1, hidden INTEGER NOT NULL DEFAULT 0, favorite INTEGER NOT NULL DEFAULT 0,
  added_at INTEGER NOT NULL, last_played INTEGER,
  metadata_state TEXT NOT NULL DEFAULT 'pending',                         -- pending|done|needs_confirm|none
  UNIQUE(source, source_id));
CREATE TABLE game_overrides (game_id INTEGER NOT NULL REFERENCES games(id), key TEXT NOT NULL, value TEXT NOT NULL,
  PRIMARY KEY(game_id, key));                                              -- chaves: name, launch, cover, pref.text, pref.art
CREATE TABLE metadata (game_id INTEGER NOT NULL REFERENCES games(id), field TEXT NOT NULL, provider TEXT NOT NULL,
  value TEXT NOT NULL, fetched_at INTEGER NOT NULL, PRIMARY KEY(game_id, field, provider));
CREATE TABLE media (game_id INTEGER NOT NULL REFERENCES games(id), kind TEXT NOT NULL, provider TEXT NOT NULL,
  path TEXT NOT NULL, thumb_path TEXT, hash TEXT NOT NULL, PRIMARY KEY(game_id, kind, provider));
CREATE TABLE play_sessions (id INTEGER PRIMARY KEY, game_id INTEGER NOT NULL REFERENCES games(id),
  started_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL, ended_at INTEGER);
CREATE TABLE tags (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
CREATE TABLE game_tags (game_id INTEGER NOT NULL REFERENCES games(id), tag_id INTEGER NOT NULL REFERENCES tags(id), PRIMARY KEY(game_id, tag_id));
CREATE TABLE collections (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
CREATE TABLE collection_games (collection_id INTEGER NOT NULL REFERENCES collections(id), game_id INTEGER NOT NULL REFERENCES games(id), PRIMARY KEY(collection_id, game_id));
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
```

- [ ] **Step 1:** Testes (com `tempfile::tempdir`):
  - `fresh_db_gets_current_version`: `Db::open` num arquivo novo → `user_version == SCHEMA_VERSION`, e não cria `.bak` (nada a preservar).
  - `existing_db_is_backed_up_before_migrating`: criar arquivo com `user_version = 0` e uma tabela qualquer → `Db::open` → `library.db.bak` existe e contém essa tabela.
  - `reopening_is_idempotent`: abrir duas vezes → sem erro, mesma versão.
  - `newer_db_is_refused`: arquivo com `user_version = 99` → `Err(DbError::TooNew { found: 99, supported: 1 })`, e o arquivo continua com versão 99 e sem `.bak`.
  - `settings_roundtrip`: `set("tray.on_launch","true")` → `get` devolve `Some("true")`; chave ausente → `None`.
- [ ] **Step 2:** `cargo test -p launcher-core library::` → falha.
- [ ] **Step 3:** Implementar. O backup usa `rusqlite` `backup` (não cópia de arquivo, por causa do WAL).
- [ ] **Step 4:** Testes → PASS.
- [ ] **Step 5:** Commit `Banco SQLite com migrações e backup`.

---

### Task 3: Jogos, conciliação da importação e edições

**Files:**
- Create: `crates/launcher-core/src/library/games.rs`
- Modify: `crates/launcher-core/src/sources/mod.rs` (tipos compartilhados acima)

**Interfaces:**
- Consumes: `Db`, `Clock`, `ImportedGame`, `SourceId`, `LaunchSpec`
- Produces:
  - `pub struct Game { pub id: i64, pub source: SourceId, pub source_id: String, pub name: String, pub install_dir: PathBuf, pub launch: LaunchSpec, pub installed: bool, pub hidden: bool, pub favorite: bool, pub added_at: i64, pub last_played: Option<i64>, pub metadata_state: MetadataState, pub playtime_secs: i64 }` (Serialize, camelCase). `name` e `launch` já vêm com a edição aplicada.
  - `pub enum MetadataState { Pending, Done, NeedsConfirm, None }`
  - `pub struct ReconcileReport { pub added: Vec<i64>, pub updated: usize, pub missing: usize }`
  - `Games::reconcile(db, clock, source: SourceId, found: &[ImportedGame]) -> Result<ReconcileReport, DbError>` (uma transação)
  - `Games::list(db) -> Result<Vec<Game>, DbError>`, `Games::get(db, id) -> Result<Option<Game>, DbError>`, `Games::by_source(db, source) -> Result<Vec<Game>, DbError>`
  - `Games::set_override(db, id, key: &str, value: Option<&str>)` (None remove), `Games::overrides(db, id) -> Result<HashMap<String,String>, DbError>`
  - `Games::set_flag(db, id, flag: Flag, on: bool)` com `enum Flag { Hidden, Favorite }`
  - `Games::set_metadata_state(db, id, MetadataState)`
  - `Game` também traz `pub tags: Vec<String>` (ordenadas) e `pub collections: Vec<i64>`
  - `Organize::tag(db, game_id, name)`, `Organize::untag(db, game_id, name)` (a tag sem jogos é removida), `Organize::tags(db) -> Vec<String>`
  - `Organize::create_collection(db, name) -> i64`, `rename_collection(db, id, name)`, `delete_collection(db, id)` (não apaga jogos), `add_to_collection(db, id, game_id)`, `remove_from_collection(db, id, game_id)`, `collections(db) -> Vec<Collection { id, name, game_count }>`

`playtime_secs` = soma de `last_seen_at - started_at` das sessões do jogo (a tabela é criada na Task 2; vazia por enquanto).

- [ ] **Step 1:** Testes (banco em memória, `FakeClock`):
  - `new_game_is_inserted`: reconcile com 1 jogo → `added.len() == 1`, `list()` tem 1 jogo `installed == true`, `added_at == clock.now()`.
  - `reimport_does_not_duplicate`: reconcile duas vezes com o mesmo jogo → 1 linha, `updated == 1` na segunda.
  - `import_updates_fields_but_keeps_overrides`: inserir "Halo", `set_override(id,"name","Meu Halo")`, reimportar com nome "Halo MCC" → `get(id).name == "Meu Halo"`, e `set_override(id,"name",None)` → `"Halo MCC"`.
  - `missing_game_is_marked_not_installed_not_deleted`: inserir A e B, reconcile só com A → B existe com `installed == false`, `missing == 1`.
  - `reinstalled_game_keeps_id_and_data` (Review Focus 3): marcar ausente, `set_flag(Favorite)`, inserir uma sessão, reimportar → mesmo `id`, `installed == true`, `favorite == true`, `playtime_secs` igual.
  - `other_sources_untouched`: reconcile de `Steam` vazio não muda jogos `Epic`.
  - `launch_override_applies`: override `launch` com JSON de `LaunchSpec::Exe` → `get(id).launch` é esse `Exe`.
  - `tags_and_collections`: `tag(id,"RPG")` → `get(id).tags == ["RPG"]`; `untag` → `tags(db)` vazio; `delete_collection` mantém o jogo e esvazia `get(id).collections`.
- [ ] **Step 2:** `cargo test -p launcher-core games::` → falha.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** Testes → PASS.
- [ ] **Step 5:** Commit `Conciliação da importação preservando edições`.

---

### Task 4: Abstrações do sistema: registro

**Files:**
- Create: `crates/launcher-core/src/sys/{mod,registry}.rs`

**Interfaces:**
- Produces:
  - `pub enum Hive { CurrentUser, LocalMachine }`
  - `pub trait RegistryReader: Send + Sync { fn string(&self, hive: Hive, key: &str, value: &str) -> Option<String>; fn subkeys(&self, hive: Hive, key: &str) -> Vec<String>; }`
  - `WinRegistry` (winreg, abre só leitura; em `LocalMachine` tenta a vista de 64 bits e depois `WOW6432Node`, que é o que as chaves da GOG usam)
  - `FakeRegistry::default().with(hive, key, value, data)`; subkeys derivados das chaves inseridas

- [ ] **Step 1:** Teste `fake_registry_lists_subkeys_and_values`: inserir `LocalMachine` `SOFTWARE\GOG.com\Games\123` `gameName = "Witcher"` → `subkeys(LocalMachine,"SOFTWARE\\GOG.com\\Games") == ["123"]` e `string(...)` devolve `Some("Witcher")`; valor ausente → `None`.
- [ ] **Step 2:** Rodar → falha.
- [ ] **Step 3:** Implementar `FakeRegistry` e `WinRegistry`. Comparação de chaves sem diferenciar maiúsculas.
- [ ] **Step 4:** Rodar → PASS. Teste extra `#[ignore]` `win_registry_reads_steam_path` que só imprime `HKCU\Software\Valve\Steam\SteamPath`, para conferência manual.
- [ ] **Step 5:** Commit `Leitura de registro com implementação falsa`.

---

### Task 5: Fonte Steam

**Files:**
- Create: `crates/launcher-core/src/sources/{steam,vdf}.rs`
- Create: `crates/launcher-core/tests/fixtures/steam/` com `steamapps/libraryfolders.vdf`, `steamapps/appmanifest_620.acf` (Portal 2), `steamapps/appmanifest_228980.acf` (Steamworks Common Redistributables), e uma segunda biblioteca `lib2_jogos_ção/steamapps/appmanifest_1145360.acf` (Hades)
- Test: `crates/launcher-core/tests/steam.rs`

**Interfaces:**
- Consumes: `RegistryReader`, `Source`, `ImportedGame`
- Produces:
  - `SteamSource::new(registry: Arc<dyn RegistryReader>)`; `SteamSource::with_root(root: PathBuf)` para testes
  - `pub fn steam_root(reg: &dyn RegistryReader) -> Option<PathBuf>` (HKCU `Software\Valve\Steam` `SteamPath`), usado também pela arte local na Task 10

Regras: bibliotecas = cada `path` de `libraryfolders.vdf` (o arquivo do fixture aponta a segunda biblioteca por caminho absoluto; o teste reescreve o arquivo no tempdir com o caminho real). Para cada `appmanifest_*.acf`: `appid`, `name`, `installdir` → `install_dir = <lib>/steamapps/common/<installdir>`, `source_id = appid`, `launch = Uri { "steam://rungameid/<appid>" }`. Ignorar a lista fixa `IGNORED_APPIDS = [228980]` e manifestos cujo `StateFlags` não tenha o bit 4 (instalado). Raiz ausente → `SourceError::NotInstalled`. Manifesto ilegível → registra aviso no log e pula esse manifesto, sem falhar a fonte.

- [ ] **Step 1:** Testes:
  - `steam_lists_games_from_all_libraries` (Review Focus 5): resultado tem exatamente os appids `620` e `1145360`; o Hades tem `install_dir` dentro de `lib2_jogos_ção`.
  - `steam_skips_redistributables` (Review Focus 5): `228980` ausente.
  - `steam_launch_is_rungameid`: Portal 2 → `Uri { "steam://rungameid/620" }`.
  - `steam_missing_root_is_not_installed`.
  - `steam_skips_broken_manifest`: um `appmanifest_9.acf` com lixo → os outros dois continuam.
- [ ] **Step 2:** `cargo test -p launcher-core --test steam` → falha.
- [ ] **Step 3:** Implementar com `keyvalues-parser` para `.vdf` e `.acf`.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `Importação da Steam`.

---

### Task 6: Fontes Epic e GOG

**Files:**
- Create: `crates/launcher-core/src/sources/{epic,gog}.rs`
- Create: `tests/fixtures/epic/Manifests/{a.item,b.item,broken.item}`
- Test: `crates/launcher-core/tests/epic_gog.rs`

**Interfaces:**
- Produces: `EpicSource::new()` (pasta `%ProgramData%\Epic\EpicGamesLauncher\Data\Manifests`), `EpicSource::with_dir(PathBuf)`; `GogSource::new(Arc<dyn RegistryReader>)`

Epic: cada `*.item` JSON → `AppName` (source_id), `DisplayName`, `InstallLocation`; `launch = Uri { "com.epicgames.launcher://apps/<AppName>?action=launch&silent=true" }`. Ignorar itens com `bIsIncompleteInstall == true`. Pasta ausente → `NotInstalled`; arquivo ilegível → pula.

GOG: subchaves de `LocalMachine` `SOFTWARE\GOG.com\Games` → `gameID` (source_id), `gameName`, `path` (install_dir), `exe`, `launchParam` (dividido em args respeitando aspas), `workingDir` (vazio → `None`); `launch = Exe { .. }`. Nenhuma subchave → `NotInstalled`. Subchave sem `exe` → pula.

- [ ] **Step 1:** Testes:
  - `epic_reads_manifests`: 2 jogos, `source_id` e URI exatos para o primeiro.
  - `epic_skips_incomplete_and_broken`.
  - `gog_reads_registry`: `FakeRegistry` com um jogo com `launchParam = "-skipintro \"C:\\x y\""` → `args == ["-skipintro", "C:\\x y"]`, `workdir` correto.
  - `gog_without_games_is_not_installed`.
- [ ] **Step 2:** → falha.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5:** Commit `Importação da Epic e da GOG`.

---

### Task 7: Jogos manuais

**Files:**
- Create: `crates/launcher-core/src/sources/manual.rs`
- Test: em `manual.rs`, com `tempdir`

**Interfaces:**
- Consumes: `Games::by_source`, `ImportedGame`
- Produces:
  - `pub fn manual_entry(exe: &Path, name: Option<String>) -> ImportedGame` → `source_id` = 16 primeiros hex do `blake3` do caminho em minúsculas; nome padrão = nome do arquivo sem extensão; `install_dir` = pasta do exe; `launch = Exe { path, args: [], workdir: Some(pasta) }`
  - `pub fn scan_folder(root: &Path) -> Vec<PathBuf>`: `.exe` até profundidade 3, ordenados, sem os nomes (sem diferenciar maiúsculas) que comecem com `unins`, `vc_redist`, `dxsetup`, `unitycrashhandler`, `crashreport` ou contenham `setup`
  - `ManualSource::new(existing: Vec<Game>)`: `scan()` devolve as entradas cujo exe ainda existe (o exe sai do `launch` original quando é `Exe`), para a conciliação marcar as outras como não instaladas

- [ ] **Step 1:** Testes:
  - `manual_entry_is_stable`: mesmo caminho com maiúsculas diferentes → mesmo `source_id`.
  - `scan_folder_filters_installers`: árvore com `game.exe`, `bin/game2.exe`, `unins000.exe`, `Setup.exe`, `a/b/c/d/deep.exe` → exatamente `game.exe` e `bin/game2.exe`.
  - `manual_source_drops_missing_exe`.
- [ ] **Step 2:** → falha. **Step 3:** Implementar. **Step 4:** → PASS.
- [ ] **Step 5:** Commit `Jogos adicionados à mão`.

---

### Task 8: Orquestração da importação

**Files:**
- Create: `crates/launcher-core/src/sources/import.rs`

**Interfaces:**
- Consumes: `Source`, `Games::reconcile`, `EventSink`
- Produces: `pub fn import_all(db: &Db, clock: &dyn Clock, sources: &[Arc<dyn Source>], sink: &EventSink) -> Vec<(SourceId, Result<ReconcileReport, ImportError>)>`; emite `ImportStarted`, depois `ImportFinished` ou `ImportFailed { code }` por fonte, e `LibraryChanged` uma vez no fim se algo mudou. `code`: `"not_installed"`, `"io"`, `"parse"`, `"db"`.

Regra: `NotInstalled` **não** concilia (não marca os jogos daquela loja como desinstalados só porque o cliente sumiu); outros erros também não conciliam.

- [ ] **Step 1:** Testes com fontes falsas:
  - `one_failing_source_does_not_stop_others`: fonte A dá `Io`, B devolve 1 jogo → B inserido; eventos na ordem `Started(A), Failed(A,"io"), Started(B), Finished(B,1), LibraryChanged`.
  - `not_installed_source_keeps_existing_games`: jogo Epic já no banco, fonte Epic dá `NotInstalled` → jogo continua `installed == true`.
  - `no_change_no_library_event`.
- [ ] **Step 2:** → falha. **Step 3:** Implementar. **Step 4:** → PASS.
- [ ] **Step 5:** Commit `Importação de todas as fontes com falhas isoladas`.

---

### Task 9: Metadados: interface, correspondência por nome e armazenamento

**Files:**
- Create: `crates/launcher-core/src/metadata/{mod,matching}.rs`

**Interfaces:**
- Produces:
  - `pub enum Field { Description, Genres, ReleaseDate, Developer, Publisher }` e `pub enum ArtKind { Cover, Background, Logo, Icon }` (serde lowercase)
  - `pub struct Candidate { pub provider: &'static str, pub provider_id: String, pub name: String, pub year: Option<i32>, pub cover_url: Option<String>, pub confidence: f32 }`
  - `pub struct Fetched { pub text: Vec<(Field, String)>, pub art: Vec<(ArtKind, String /* url ou caminho local */)> }`
  - `#[async_trait] pub trait MetadataProvider: Send + Sync { fn name(&self) -> &'static str; fn fields(&self) -> &'static [Field]; fn art(&self) -> &'static [ArtKind]; async fn find(&self, game: &Game) -> Result<Vec<Candidate>, ProviderError>; async fn fetch(&self, c: &Candidate) -> Result<Fetched, ProviderError>; }` (dependência `async-trait`)
  - `ProviderError { NoCredentials, RateLimited { retry_after: Option<u64> }, Http(u16), Network(String), Parse(String) }`
  - `pub fn normalize(name: &str) -> String` (minúsculas, remove `™ ® ©`, troca pontuação por espaço, junta espaços)
  - `pub fn score(a: &str, b: &str) -> f32` (1.0 se normalizados iguais; senão `strsim::jaro_winkler`)
  - `pub enum Decision { Apply(Candidate), Confirm(Vec<Candidate>), Nothing }` e `pub fn decide(cands: Vec<Candidate>) -> Decision`: **Apply** se o melhor tem ≥ 0.95 e o segundo (se houver) < 0.90; **Confirm** com os candidatos ≥ 0.60 (no máximo 8, ordenados) se houver algum; senão **Nothing**. Candidatos achados por ID da loja chegam com `confidence = 1.0` e são únicos.
  - `MetadataStore::save_text(db, game_id, provider, &[(Field,String)], now)`, `MetadataStore::text(db, game_id) -> Result<HashMap<Field,String>, DbError>` escolhendo por campo na ordem `pref.text` (override) ou `["igdb","steam","gog"]`

- [ ] **Step 1:** Testes:
  - `normalize_strips_marks`: `"Halo: The Master Chief Collection™"` → `"halo the master chief collection"`.
  - `decide_applies_clear_winner`: `[0.97, 0.70]` → `Apply`.
  - `decide_asks_when_two_are_close`: `[0.97, 0.93]` → `Confirm` com os dois.
  - `decide_nothing_below_threshold`: `[0.4]` → `Nothing`.
  - `text_prefers_igdb_then_store`: salvar descrição de `steam` e de `igdb` → devolve a do `igdb`; com override `pref.text = "steam"` → a da Steam; só `gog` salvo → a da GOG.
- [ ] **Step 2:** → falha. **Step 3:** Implementar. **Step 4:** → PASS.
- [ ] **Step 5:** Commit `Interface de metadados e correspondência por nome`.

---

### Task 10: Cache de mídia, HTTP comum, lojas e arte local da Steam

**Files:**
- Create: `crates/launcher-core/src/media/{mod,cache}.rs`, `src/metadata/{http,store_steam,store_gog,steam_local}.rs`
- Create: `tests/fixtures/http/{steam_appdetails_620.json,gog_product_1207658924.json}`
- Test: `crates/launcher-core/tests/stores.rs` (wiremock)

**Interfaces:**
- Produces:
  - `pub struct Http { client: reqwest::Client, min_interval: Duration, last: tokio::sync::Mutex<Instant> }`; `Http::new(min_interval)`, `Http::get_json<T>(url, headers) -> Result<T, ProviderError>`, `Http::post_text<T>(url, headers, body)`, `Http::get_bytes(url)`; respeita `min_interval` entre requisições do mesmo `Http`; mapeia 429 (lendo `Retry-After`) e status ≥ 400.
  - `MediaCache::new(root: PathBuf)`, `MediaCache::store(game_id, kind: ArtKind, bytes: &[u8], ext: &str) -> io::Result<StoredMedia>` com `StoredMedia { path, thumb_path: Option<PathBuf>, hash }`. Nome: `<kind>-<16 hex blake3>.<ext>` em `<root>/<game_id>/`; só `Cover` ganha miniatura `thumb-<hash>.jpg` de 300 px de largura, JPEG qualidade 85. Mesmo conteúdo → mesmo arquivo, sem regravar.
  - `MediaStore::save(db, game_id, kind, provider, &StoredMedia)`, `MediaStore::best(db, game_id, kind) -> Option<StoredMedia>` na ordem `pref.art` ou `["steam_local","steamgriddb","igdb"]`
  - `SteamStore::new(Arc<Http>, base_url)` (padrão `https://store.steampowered.com`): só jogos Steam; `find` → candidato `confidence 1.0` pelo appid; `fetch` → `/api/appdetails?appids=<id>&l=english` → `short_description`, `genres[].description` unidos por `", "`, `release_date.date`, `developers[0]`, `publishers[0]`.
  - `GogStore::new(Arc<Http>, base_url)` (padrão `https://api.gog.com`): só GOG; `/products/<id>?expand=description` → `description.full`, `release_date`.
  - `SteamLocalArt::new(steam_root: Option<PathBuf>)`: provedor `"steam_local"` sem rede; para o appid procura em `appcache/librarycache/` tanto `<appid>_library_600x900.jpg`, `<appid>_library_hero.jpg`, `<appid>_logo.png`, `<appid>_icon.jpg` quanto a forma nova `<appid>/library_600x900.jpg`, `<appid>/library_hero.jpg`, `<appid>/logo.png`; devolve caminhos locais em `Fetched.art`.

- [ ] **Step 1:** Testes:
  - `same_bytes_same_file`: `store` duas vezes → mesmo caminho, um arquivo só; `thumb_path` existe e tem 300 px de largura (cover gerada com `image` no teste, 600×900).
  - `steam_store_parses_appdetails`: wiremock com o fixture → descrição, gêneros `"Action, Adventure"` e desenvolvedora exatos.
  - `http_maps_429_with_retry_after`: resposta 429 `Retry-After: 7` → `RateLimited { retry_after: Some(7) }`.
  - `http_spaces_requests`: `min_interval = 250ms`, 3 GETs seguidos → duração total ≥ 500 ms.
  - `steam_local_finds_both_layouts`: tempdir com forma antiga para 620 e forma nova para 1145360 → capa encontrada nos dois.
  - `best_art_prefers_steam_local`.
- [ ] **Step 2:** → falha. **Step 3:** Implementar. **Step 4:** → PASS.
- [ ] **Step 5:** Commit `Cache de mídia, lojas e arte local da Steam`.

---

### Task 11: Credenciais, SteamGridDB e IGDB

**Files:**
- Create: `crates/launcher-core/src/sys/credentials.rs`, `src/metadata/{steamgriddb,igdb}.rs`
- Create: `tests/fixtures/http/{sgdb_grids_steam_620.json,sgdb_search_hades.json,twitch_token.json,igdb_external_620.json,igdb_game.json}`
- Test: `crates/launcher-core/tests/sgdb_igdb.rs`

**Interfaces:**
- Produces:
  - `pub trait Credentials: Send + Sync { fn get(&self, key: &str) -> Option<String>; fn set(&self, key: &str, value: &str) -> Result<(), String>; fn delete(&self, key: &str) -> Result<(), String>; }`; `WinCredentials` (crate `keyring`, serviço `"Prisma Launcher"`), `MemoryCredentials`. Chaves: `steamgriddb.key`, `igdb.client_id`, `igdb.client_secret`.
  - `SteamGridDb::new(Arc<Http>, Arc<dyn Credentials>, base_url)` (padrão `https://www.steamgriddb.com/api/v2`, header `Authorization: Bearer <key>`): `find` por loja (`/games/steam/<appid>`, `/games/gog/<id>` → `confidence 1.0`) ou por nome (`/search/autocomplete/<nome>`, `confidence = score`); `fetch` → `/grids/game/<id>?dimensions=600x900`, `/heroes/game/<id>`, `/logos/game/<id>`, `/icons/game/<id>`, primeiro resultado de cada. Sem chave → `NoCredentials`.
  - `Igdb::new(Arc<Http>, Arc<dyn Credentials>, Arc<dyn Clock>, token_url, api_url)` (padrões `https://id.twitch.tv/oauth2/token` e `https://api.igdb.com/v4`). Token: `POST token_url?client_id=..&client_secret=..&grant_type=client_credentials`, guardado em memória até `expires_in - 60` s. Consultas `POST <api>/<endpoint>` com headers `Client-ID` e `Authorization: Bearer`, corpo Apicalypse. `find` por loja via `external_games` filtrando a origem (Steam 1, GOG 5, Epic 26; usar o campo de origem que a documentação atual da API indicar, `external_game_source`, que substituiu `category`) e `uid`; por nome via `games` com `search "<nome>"; fields name,first_release_date,cover.url; limit 10;`. `fetch` → `summary`, `genres.name`, `first_release_date`, `involved_companies` (developer/publisher), `cover.image_id` e `artworks.image_id` montados como `https://images.igdb.com/igdb/image/upload/t_cover_big/<id>.jpg` e `t_1080p`. Sem credenciais → `NoCredentials`. `Http` do IGDB criado com `min_interval = 250ms` (4/s).

- [ ] **Step 1:** Testes:
  - `sgdb_without_key_is_no_credentials`.
  - `sgdb_finds_by_steam_id_with_full_confidence`.
  - `sgdb_name_search_scores_candidates`: busca "Hades" com resultados "Hades" e "Hades II" → `decide` dá `Confirm` (os dois acima de 0.90), não aplica sozinho.
  - `igdb_reuses_token_until_expiry`: duas consultas → o mock do token recebe 1 chamada; `FakeClock` avançado além de `expires_in` → segunda chamada ao token.
  - `igdb_builds_image_urls`.
  - `memory_credentials_roundtrip`.
- [ ] **Step 2:** → falha. **Step 3:** Implementar. **Step 4:** → PASS.
- [ ] **Step 5:** Commit `SteamGridDB, IGDB e credenciais no cofre do Windows`.

---

### Task 12: Fila de metadados em segundo plano

**Files:**
- Create: `crates/launcher-core/src/metadata/queue.rs`

**Interfaces:**
- Consumes: `MetadataProvider`, `decide`, `MetadataStore`, `MediaCache`, `MediaStore`, `Games::set_metadata_state`, `EventSink`
- Produces:
  - `pub struct MetadataQueue`; `MetadataQueue::new(db: Arc<Db>, providers: Vec<Arc<dyn MetadataProvider>>, media: Arc<MediaCache>, http: Arc<Http>, clock: Arc<dyn Clock>, sink: EventSink)`
  - `MetadataQueue::process_pending(&self) -> usize` (async): para cada jogo `Pending`, consulta cada provedor; se `decide` → `Apply`, faz `fetch`, salva texto e baixa/guarda a arte (caminhos locais do `steam_local` são lidos do disco); estado final `Done` se algum provedor aplicou, `NeedsConfirm` se algum pediu confirmação e nenhum aplicou (emite `NeedsConfirmation`), senão `None`. Emite `MetadataUpdated` por jogo alterado.
  - `MetadataQueue::candidates(game_id) -> Vec<Candidate>` (async) e `MetadataQueue::choose(game_id, provider, provider_id)` (async), que aplica o candidato escolhido e marca `Done`.
  - Retentativa: em `RateLimited`, `Http(5xx)` ou `Network`, até 3 tentativas com espera `retry_after` ou 1 s, 2 s, 4 s; `NoCredentials` pula o provedor sem erro.

- [ ] **Step 1:** Testes com provedores falsos (sem rede):
  - `applies_clear_match_and_marks_done`.
  - `ambiguous_name_needs_confirmation`: emite `NeedsConfirmation`; nada salvo em `metadata`.
  - `choose_applies_selected_candidate`.
  - `retries_rate_limited_then_succeeds`: provedor falha 2× com `RateLimited{Some(0)}` e acerta na 3ª.
  - `missing_credentials_is_skipped`: um provedor `NoCredentials` e outro que aplica → `Done`.
  - `failing_provider_does_not_block_others`.
- [ ] **Step 2:** → falha. **Step 3:** Implementar. **Step 4:** → PASS.
- [ ] **Step 5:** Commit `Fila de metadados com confirmação e retentativas`.

---

### Task 13: Abrir jogos e tempo de jogo

**Files:**
- Create: `crates/launcher-core/src/sys/{processes,shell}.rs`, `src/launch/{mod,command,tracker}.rs`, `src/library/sessions.rs`

**Interfaces:**
- Produces:
  - `pub trait ProcessLister: Send + Sync { fn running(&self) -> Vec<(u32, PathBuf)>; }`; `SysinfoProcesses`; `FakeProcesses` (lista trocável)
  - `pub trait Shell: Send + Sync { fn open_uri(&self, uri: &str) -> io::Result<()>; fn spawn(&self, exe: &Path, args: &[String], workdir: Option<&Path>) -> io::Result<()>; }`; `WinShell` (`ShellExecuteW` pelo crate `windows`, feature `Win32_UI_Shell`, para URI; `std::process::Command` para exe); `RecordingShell` para testes
  - `pub fn start(shell: &dyn Shell, launch: &LaunchSpec) -> io::Result<()>`
  - `Sessions::open(db, game_id, now) -> i64`, `Sessions::touch(db, session_id, now)`, `Sessions::close(db, session_id, now)` (também atualiza `games.last_played`), `Sessions::recover(db) -> usize` (fecha sessões com `ended_at NULL` em `last_seen_at`)
  - `pub struct Tracker` com `Tracker::new(db, procs: Arc<dyn ProcessLister>, clock, sink)`, `Tracker::watch(game: &Game)` e `Tracker::tick(&mut self)` (uma verificação; o laço de 2 s fica em `src-tauri`). Constantes `POLL_SECS = 2`, `START_TIMEOUT_SECS = 180`, `END_GRACE_SECS = 5`, `HEARTBEAT_SECS = 60`.
  - `pub fn belongs_to(exe: &Path, install_dir: &Path) -> bool`: compara por componentes de caminho, sem diferenciar maiúsculas (`Path::starts_with` sobre caminhos em minúsculas), nunca por prefixo de texto.

Máquina de estados por jogo observado: `Waiting { since }` → primeiro processo → `Running { session_id, last_seen, last_touch }` (abre sessão, emite `SessionStarted`); sem processo em `Waiting` por 180 s → remove e emite `LaunchTimedOut`; em `Running`, a cada 60 s `touch`; sem processo por ≥ 5 s → `close` no último instante visto e emite `SessionEnded { seconds }`.

- [ ] **Step 1:** Testes (`FakeClock`, `FakeProcesses`, banco em memória):
  - `belongs_to_uses_path_components` (Review Focus 1): `C:\Games\Hades II\Hades2.exe` não pertence a `C:\Games\Hades`; `c:\games\HADES\x64\Hades.exe` pertence.
  - `session_starts_and_ends`: processo aparece em t=10, some em t=130 → depois de tick em t=136, sessão com duração 120 e evento `SessionEnded { seconds: 120 }`; `last_played == 130`.
  - `heartbeat_every_minute`: em t=10+61, `last_seen_at` gravado no banco ≥ 70.
  - `start_timeout`: nenhum processo até t=181 → `LaunchTimedOut`, nenhuma sessão.
  - `recover_closes_dangling_session` (Review Focus 2): sessão com `started_at 0`, `last_seen_at 300`, `ended_at NULL` → `recover` → `ended_at == 300`, duração 300 mesmo com o relógio em 10000.
  - `start_opens_uri_or_spawns_exe`: `RecordingShell` recebe a URI da Steam e o exe/args/workdir da GOG.
- [ ] **Step 2:** → falha. **Step 3:** Implementar. **Step 4:** → PASS.
- [ ] **Step 5:** Commit `Abrir jogos e contar tempo de jogo por sessão`.

---

### Task 14: Fachada `Core`, comandos e eventos Tauri, bandeja

**Files:**
- Modify: `crates/launcher-core/src/lib.rs` (fachada)
- Create: `src-tauri/src/{commands,error,state,tray}.rs`
- Modify: `src-tauri/src/lib.rs`, `src-tauri/Cargo.toml` (feature `tray-icon`), `src-tauri/tauri.conf.json` (`productName "Prisma Launcher"`, título da janela, `app.security.assetProtocol` habilitado com `scope` só para `$LOCALAPPDATA/Prisma Launcher/media/**`, `csp` restritivo com `img-src 'self' asset: http://asset.localhost`), `src-tauri/capabilities/default.json`

**Interfaces:**
- Consumes: tudo das Tasks 1–13
- Produces (contrato para o Plano 3):
  - `Core::new(paths: Paths, sink: EventSink) -> Result<Core, CoreError>` monta `Db` (com `Sessions::recover`), fontes reais, provedores na ordem `steam_local, steamgriddb, igdb, steam, gog`, `MediaCache`, `Tracker`, credenciais Windows.
  - Comandos Tauri (nomes em snake_case, argumentos camelCase no JS):
    `list_games() -> Vec<Game>`, `get_game(id) -> GameDetail` (`Game` + `text: HashMap<Field,String>` + `art: HashMap<ArtKind,{path,thumbPath}>` + `sessions` das últimas 10 + `overrides`),
    `refresh_library() -> ()` (importa e depois processa metadados em segundo plano),
    `launch_game(id) -> ()`, `set_favorite(id, on)`, `set_hidden(id, on)`, `set_override(id, key, value: Option<String>)`,
    `add_manual_game(exe, name: Option<String>) -> i64`, `scan_folder(path) -> Vec<String>`,
    `metadata_candidates(id) -> Vec<Candidate>`, `choose_candidate(id, provider, providerId)`,
    `set_credential(key, value)`, `clear_credential(key)`, `has_credential(key) -> bool` (nunca devolve o valor),
    `get_setting(key) -> Option<String>`, `set_setting(key, value)`,
    `tag_game(id, name)`, `untag_game(id, name)`, `list_tags() -> Vec<String>`,
    `list_collections() -> Vec<Collection>`, `create_collection(name) -> i64`, `rename_collection(id, name)`, `delete_collection(id)`, `add_to_collection(id, gameId)`, `remove_from_collection(id, gameId)`.
  - Evento `core-event` com o `CoreEvent` serializado.
  - Erro: `CommandError { code: String, params: serde_json::Value }` (`"db"`, `"not_found"`, `"io"`, `"launch_failed"`, `"invalid_argument"`, `"credentials"`).
  - Bandeja: ícone com "Abrir" e "Sair". Ao `launch_game`, se `tray.on_launch` (padrão `"true"`) → esconde a janela. Fechar a janela com sessão ativa → esconde em vez de sair. Laço do `Tracker` em thread a cada `POLL_SECS`.
  - Log iniciado com `init_logging` antes do `Core`.

- [ ] **Step 1:** Teste unitário em `src-tauri/src/error.rs`: `db_error_maps_to_code` (`CoreError::Db(..)` → `{"code":"db",...}`) e `not_found_has_id_param` (`{"code":"not_found","params":{"id":7}}`).
- [ ] **Step 2:** `cargo test -p prisma-launcher` → falha.
- [ ] **Step 3:** Implementar a fachada, os comandos, o evento e a bandeja.
- [ ] **Step 4:** `cargo test --workspace` → PASS; `cargo clippy --workspace -- -D warnings` → sem avisos.
- [ ] **Step 5:** Roteiro manual com `npm run tauri dev`, no console do devtools (`window.__TAURI_INTERNALS__.invoke`):
  1. `refresh_library` → `list_games` lista os jogos Steam/Epic/GOG instalados neste PC, sem redistribuíveis.
  2. Sem chaves: jogos Steam ganham capa local; `get_game` traz descrição da Steam.
  3. `set_credential` com uma chave SteamGridDB real → `refresh_library` → um jogo Epic ganha capa ou fica `needsConfirm`.
  4. `launch_game` num jogo Steam → janela some para a bandeja; jogar 2 min, fechar → `get_game` mostra sessão de ~120 s.
  5. Fechar o launcher à força durante um jogo, reabrir → sessão fechada no último minuto gravado.
- [ ] **Step 6:** Commit `Comandos e eventos Tauri sobre o núcleo`.
