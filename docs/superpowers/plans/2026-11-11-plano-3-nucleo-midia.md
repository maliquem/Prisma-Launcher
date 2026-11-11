# Prisma Launcher — Plano 3: núcleo de conquistas, capturas e cores

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O núcleo passa a entregar à interface tudo o que a página do jogo da direção Telemetria precisa além do que
já existe:

- a paleta de três cores tirada da arte;
- as conquistas da Steam (e do GOG, se a pesquisa achar dados locais), com raridade e ícones;
- as capturas oficiais e as do jogador (Steam, Xbox Game Bar e Prisma).

Tudo sai por comandos Tauri e eventos, sem nenhuma tela nova.

**Architecture:**

- **Migração V2:** acrescenta a coluna `palette` à mídia e as tabelas de conquistas e capturas oficiais.
- **Paleta:** uma função pura extrai a paleta quando a mídia é gravada; um passe de recuperação cobre a mídia antiga.
- **Conquistas:** um módulo novo `achievements` traz o modelo, a terceira interface de extensão (`AchievementSource`)
  e a fonte da Steam. Essa fonte lê os arquivos binários locais da Steam (KeyValues binário) e usa a API web pública
  para a raridade e, com a chave do jogador, como plano B.
- **Capturas:** um módulo novo `captures` lista as pastas do jogador e liga cada arquivo a um jogo pela data de
  modificação dentro das sessões. As miniaturas vêm da miniatura do próprio Windows, atrás de uma trait.
- **Ponte com o Prisma:** a ponte ganha o pedido `CaptureDirs`, e o Prisma responde com a pasta de capturas dele.

**Tech Stack:** Rust 1.99, edition 2024; rusqlite 0.41; image 0.25; reqwest 0.13 (rustls); `windows` 0.62 (features
novas: `Win32_Graphics_Gdi`, `Win32_System_Com`); async-trait; wiremock nos testes. Nenhum crate novo.

**Spec:** `docs/superpowers/specs/2026-11-10-prisma-launcher-design.md`, seção 5 ("Conquistas", "Capturas") e seção 7
(`CaptureDirs`). A spec visual `docs/superpowers/specs/2026-11-11-direcao-visual-telemetria.md` cobre a seção 3 ("Modo
cor do jogo"), na parte de extração e banco.

**Fora deste plano:**

- A interface React: o Plano 4. Ela inclui o ajuste de contraste em OKLCH, que é uma função do frontend.
- O instalador, a atualização e o guia: Plano 5.
- As conquistas da Epic e do RetroAchievements, que dependem das specs de login e de emuladores.
- O How Long to Beat.

## Global Constraints

- **Migração V2:**
  - Só acrescenta: nunca apaga nem reescreve dado da V1.
  - O banco V1 é copiado para `library.db.bak` antes de migrar. O `Db::open` já faz isso.
  - `SCHEMA_VERSION` passa a 2.
- **Coluna `media.palette`:**
  - `NULL` = ainda não calculada;
  - `'[]'` = calculada, arte sem cor suficiente;
  - `'["#rrggbb","#rrggbb","#rrggbb"]'` = primária, secundária e terciária, em hex minúsculo.
  - Só `cover` e `background` têm paleta. Os outros tipos de mídia ficam sempre `NULL`.
- **Extração da paleta:**
  - Reduz a imagem para no máximo 64×64 e agrupa as cores por median cut em até 16 grupos.
  - Descarta grupos com croma OKLCH abaixo de **0,08** e grupos com menos de 2% dos pixels. Pixels com alfa abaixo
    de 128 são ignorados.
  - Ordena por população e escolhe três cores com matiz separado por pelo menos **30°**.
  - Se não houver três cores assim, o resultado é "sem cor".
  - A paleta do jogo vem do fundo; se ele não tiver paleta, vem da capa.
- **Conquistas:**
  - O modelo é comum a todas as fontes.
  - Ícones e raridade são opcionais.
  - A raridade é a porcentagem global de jogadores (0–100).
  - O idioma vem da configuração `lang`: `en` (padrão), `pt-BR`, `es`, `ru` ou `zh-CN`. Na Steam, eles viram
    `english`, `brazilian`, `latam`, `russian` e `schinese`, com recuo para `english`.
- **Steam:**
  - A conta é a do `loginusers.vdf` marcada como `MostRecent`. Sem ela, vale o arquivo de estatísticas mais recente.
  - O id de conta de 32 bits é o SteamID64 − 76561197960265728.
  - A chave da API web fica no cofre com o nome `steam.web_api_key`, e é opcional.
  - A API de raridade (`GetGlobalAchievementPercentagesForApp`) é pública, sem chave.
- **Capturas do jogador:**
  - Nunca são copiadas: o launcher guarda só o caminho.
  - A ligação ao jogo usa a data de modificação do arquivo dentro de `[started_at − 60, ended_at + 60]` de uma sessão
    do jogo. Uma sessão aberta usa "agora" como fim.
  - Extensões aceitas: `png`, `jpg`, `jpeg`, `jxr` e `webp` como imagem; `mp4` como vídeo.
  - A busca nas pastas não entra em subpastas.
- **Miniaturas:**
  - JPEG com 320 px de largura, em `media\{game_id}\cap-{hash}.jpg`.
  - O `hash` vem de caminho + data de modificação + tamanho, então uma captura trocada gera miniatura nova.
  - As capturas oficiais baixadas ficam em `media\{game_id}\shot-{hash}.{ext}`.
- **Prisma:**
  - Capacidade `capture_dirs`. O pedido `CaptureDirs` recebe a resposta `CaptureDirs { shots, replays }`.
  - O Prisma de hoje usa a mesma pasta nos dois campos.
  - A última resposta fica na configuração `prisma.capture_dirs`, em JSON.
  - Sem Prisma e sem cache, o padrão é `%USERPROFILE%\Videos\Prisma`.
- **Testes:** nada de rede real, registro real nem pastas reais do usuário.
  - Rede com wiremock, registro com `FakeRegistry`.
  - Pastas com `tempfile`.
  - Miniatura do Windows atrás de uma trait com versão falsa.
  - Exceções: as tarefas de pesquisa (Tasks 4 e 10) leem os arquivos reais desta máquina, sem copiá-los para o
    repositório.
- **Ritmo de rede:**
  - Um `Http` próprio para a Steam Web API, com intervalo mínimo de 250 ms.
  - Downloads de ícones e de capturas oficiais usam o `Http` sem intervalo que os provedores já dividem.
- **Repositório do Prisma:** o trabalho continua na worktree `K:\src\Prisma-link`, branch `prisma-link`. O merge fica
  para a autora, e as mudanças dela não commitadas no checkout principal não são tocadas.
- **Verificação de cada task:** `cargo test --workspace` e `cargo clippy --workspace --all-targets -- -D warnings`
  verdes.
- **Commits:** em português, terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Arquivos da Steam ausentes, de outra conta ou corrompidos:** a fonte devolve "sem conquistas" para aquele jogo, sem
   pânico, e registra um aviso. Com chave da API, ela tenta a API. Um arquivo truncado no meio de um campo é um erro
   de leitura, não um pânico nem um laço. Testes nas Tasks 5 e 7.
2. **Pastas de captura com milhares de arquivos:**
   - `captures()` só lista as pastas e lê as datas; não abre arquivo nenhum.
   - As miniaturas são feitas em segundo plano, em até 24 por chamada de `prepare_captures`, das mais recentes para
     as mais antigas.
   - Teste com 2 000 arquivos na Task 13.
3. **Arte esquisita:**
   - imagem 1×1, cinza puro, transparente ou de duas cores só: paleta "sem cor", sem pânico;
   - imagem ilegível: paleta não calculada fica `'[]'`, para não tentar de novo a cada abertura.
   
   Testes na Task 2.
4. **Prisma antigo, sem `capture_dirs`, ou fechado:** `captures()` usa o cache de `prisma.capture_dirs` ou o padrão,
   sem erro nem espera. Com o Prisma conectado e mudo, a espera máxima é de 5 s, e só fora da thread da interface.
   Testes nas Tasks 15 e 16.
5. **Caminho de captura vindo da interface:** `open_capture` só abre caminhos que `captures(id)` devolveria para aquele
   jogo. Qualquer outro caminho é `invalid_argument`, e nada chega ao `ShellExecute`. Teste na Task 14.

---

## Estrutura de arquivos

```
crates/launcher-core/src/
  library/migrations.rs        V2
  media/mod.rs                 MediaStore grava/lê paleta; MediaStore::palette_of; pendentes de paleta
  media/cache.rs               StoredMedia.palette; store_file (ícones e capturas oficiais); store_thumb
  media/palette.rs             NOVO: Palette, extract
  achievements/mod.rs          NOVO: AchievementDef, AchievementSet, AchievementSource, AchievementStore, views
  achievements/kv_bin.rs       NOVO: leitor de KeyValues binário
  achievements/steam.rs        NOVO: SteamAchievements (arquivos locais + API)
  achievements/gog.rs          NOVO só se a Task 10 achar dados locais
  captures/mod.rs              NOVO: Capture, CaptureOrigin, CaptureKind, ligação por sessão, ordenação
  captures/scan.rs             NOVO: listagem de pastas, pasta do Game Bar, pasta de capturas da Steam
  captures/mp4.rs              NOVO: duração pelo mvhd
  sys/thumbs.rs                NOVO: trait Thumbnailer, ShellThumbnailer (Windows), FakeThumbnailer
  sources/steam.rs             active_account(root)
  metadata/mod.rs              Fetched.screenshots
  metadata/igdb.rs, store_steam.rs   links de capturas oficiais
  metadata/queue.rs            grava os links de capturas
  events.rs                    AchievementsUpdated, CapturesUpdated
  lib.rs                       Core: palette em GameDetail, achievements, refresh_achievements, captures,
                               prepare_captures, open_capture, backfill_palettes; CoreDeps.thumbnailer, videos_dir
crates/prisma-link/src/        Request::CaptureDirs, Reply::CaptureDirs, cap::CAPTURE_DIRS
crates/launcher-core/src/prisma.rs   PrismaBridge::capture_dirs
src-tauri/src/commands.rs, lib.rs, state.rs   comandos novos; conquistas ao fim da atualização e de cada sessão
docs/research/                 NOVO: notas das Tasks 4 e 10
K:\src\Prisma-link\src\link.rs  resposta a CaptureDirs
```

---

### Task 1: Migração V2

**Files:**
- Modify: `crates/launcher-core/src/library/migrations.rs`
- Test: `crates/launcher-core/src/library/tests.rs`

**Interfaces:**
- Produces: `SCHEMA_VERSION = 2` and these tables (exact SQL):

```sql
ALTER TABLE media ADD COLUMN palette TEXT;
CREATE TABLE achievements (game_id INTEGER NOT NULL REFERENCES games(id), source TEXT NOT NULL,
  api_name TEXT NOT NULL, ord INTEGER NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL,
  hidden INTEGER NOT NULL, icon_url TEXT, icon_locked_url TEXT, icon_path TEXT, icon_locked_path TEXT,
  rarity REAL, PRIMARY KEY(game_id, source, api_name));
CREATE TABLE achievement_unlocks (game_id INTEGER NOT NULL REFERENCES games(id), source TEXT NOT NULL,
  api_name TEXT NOT NULL, unlocked_at INTEGER NOT NULL, PRIMARY KEY(game_id, source, api_name));
CREATE TABLE screenshots (game_id INTEGER NOT NULL REFERENCES games(id), provider TEXT NOT NULL,
  ord INTEGER NOT NULL, url TEXT NOT NULL, path TEXT, thumb_path TEXT, PRIMARY KEY(game_id, provider, ord));
```

- [ ] **Step 1: Write the failing tests** in `library/tests.rs`:
  - `v1_database_migrates_to_v2_keeping_rows`: create a V1 file by hand (V1 SQL + `PRAGMA user_version = 1`) with one
    game and one media row.
    - Open it with `Db::open`.
    - Assert `user_version == 2`, the game and the media row survive with `palette IS NULL`, and
      `library.db.bak` exists.
  - `v2_tables_exist`: `Db::open_in_memory()`, then insert one row into each new table and read it back.
- [ ] **Step 2:** `cargo test -p launcher-core v2` → FAIL.
- [ ] **Step 3:** Add `const V2` with the SQL above, `MIGRATIONS = [V1, V2]`, `SCHEMA_VERSION = 2`.
- [ ] **Step 4:** `cargo test -p launcher-core` → PASS (the existing "too new" test must still use a version above 2).
- [ ] **Step 5:** Commit `banco: migração V2 (paleta, conquistas, capturas oficiais)`.

### Task 2: Extração da paleta

**Files:**
- Create: `crates/launcher-core/src/media/palette.rs`
- Modify: `crates/launcher-core/src/media/mod.rs` (`mod palette; pub use palette::{Palette, extract};`)

**Interfaces:**
- Produces:
  - `#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)] #[serde(transparent)] pub struct Palette(pub [String; 3]);`
    holds lowercase `#rrggbb` strings in the order primary, secondary, tertiary.
  - `pub fn extract(bytes: &[u8]) -> Option<Palette>`, which returns `None` both for unreadable images and for images
    without enough color.
  - `pub const MIN_CHROMA: f32 = 0.08;`

- [ ] **Step 1: Write the failing tests** (images built in memory with `image::RgbaImage`, encoded to PNG):
  - `three_strong_colors`: 50% `#e04020`, 30% `#20a090`, 20% `#f0c040` → `Some`. Each returned color is within 12 units
    per channel of the input, in that order.
  - `grayscale_is_none`: a gradient from black to white → `None`.
  - `two_colors_is_none`: half red, half blue → `None`.
  - `near_hues_merge`: 40% `#e04020`, 30% `#e05030` (same hue), 30% `#2040e0` → `None`. Only two hues are 30° apart.
  - `transparent_pixels_ignored`: 3 colors on 70% fully transparent background → `Some` with those 3.
  - `tiny_and_garbage`: a 1×1 image → `None`; `b"not an image"` → `None`; neither panics.
  - `small_groups_dropped`: a fourth color at 1% → not chosen.
- [ ] **Step 2:** `cargo test -p launcher-core palette` → FAIL.
- [ ] **Step 3:** Implement following Global Constraints:
  - `image::load_from_memory`, then `thumbnail(64, 64)`, then RGBA pixels.
  - Median cut on RGB until 16 boxes, splitting the box with the widest channel range at its median.
  - Box mean → OKLab → OKLCH, using the standard sRGB → linear → LMS → OKLab matrices.
  - Filter by chroma ≥ `MIN_CHROMA` and population ≥ 2%, sort by population, then greedily pick colors whose hue
    differs from every picked hue by ≥ 30°.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `mídia: paleta de três cores tirada da arte`.

### Task 3: Paleta gravada com a mídia e entregue no `GameDetail`

**Files:**
- Modify: `media/cache.rs`, `media/mod.rs`, `metadata/queue.rs`, `lib.rs`, `core_tests.rs`

**Interfaces:**
- Consumes: `palette::extract`, V2 column.
- Produces:
  - `StoredMedia` gains `pub palette: Option<Palette>`.
  - `MediaCache::store` fills the palette for `Cover` and `Background` only.
  - `MediaStore::save` writes the palette per the Global Constraints: `'[]'` when `kind` is cover/background and the
    palette is `None`, and `NULL` for other kinds.
  - `pub fn MediaStore::palette_of(db: &Db, game_id: i64) -> Result<Option<Palette>, DbError>`: palette of the best
    `Background`, else of the best `Cover`, else `None`.
  - `pub fn MediaStore::pending_palettes(db: &Db, limit: usize) -> Result<Vec<(i64, String, String, PathBuf)>, DbError>`
    returns rows `(game_id, kind, provider, path)` where `palette IS NULL` and kind is cover or background.
  - `pub fn MediaStore::set_palette(db, game_id, kind: ArtKind, provider: &str, p: Option<&Palette>) -> Result<(), DbError>`.
  - `GameDetail` gains `pub palette: Option<Palette>`.
  - `pub fn Core::backfill_palettes(&self) -> usize`: reads each pending file from disk, runs `extract`, stores the
    result, and returns how many rows it did. A missing file stores `'[]'`. It works in batches of 50 until nothing is
    pending.

- [ ] **Step 1: Write the failing tests:**
  - `media::tests::store_computes_palette_for_cover_only`: storing a 3-color PNG as Cover gives `Some`, and as Logo
    gives `None`.
  - `media::tests::save_writes_empty_marker`: a cover with `palette: None` gives a column value `'[]'`.
  - `media::tests::palette_prefers_background`: background with palette A and cover with B → A; background `'[]'` and
    cover B → B.
  - `core_tests::game_detail_has_palette`.
  - `core_tests::backfill_fills_old_rows`: a media row inserted by SQL with `palette NULL` pointing to a 3-color PNG on
    disk, plus one pointing to a missing file. Backfill returns 2; the first gets colors, the second `'[]'`, and a
    second backfill returns 0.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement the interfaces listed above.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `mídia: paleta gravada, recuperada para mídia antiga e entregue no detalhe do jogo`.

### Task 4: Pesquisa — conquistas locais da Steam

This is a research task. It writes no product code.

**Files:**
- Create: `docs/research/2026-11-11-steam-conquistas-locais.md`

- [ ] **Step 1:** On this machine, find the Steam root (`HKCU\Software\Valve\Steam\SteamPath`). List
  `appcache\stats\UserGameStatsSchema_*.bin` and `UserGameStats_*_*.bin`, and pick two installed games that have
  achievements.
- [ ] **Step 2:** With a throwaway script in the scratchpad (not in the repo), dump both files as a tree of
  `type key = value`, using the binary KeyValues types listed in Task 5.
- [ ] **Step 3:** Write the note. It must have:
  - **Schema path** to the achievement list. The expected shape is
    `{appid}/stats/{statid}/type == 4 (bits)/bits/{bit}/{name, display/name/{lang}, display/desc/{lang}, display/hidden, display/icon, display/icon_gray}`;
    confirm it or correct it.
  - **User stats path** to the unlock bits and times. The expected shape is
    `cache/{statid}/data (int32 bitmask)` and `cache/{statid}/AchievementTimes/{bit} (int32 unix)`; confirm it or
    correct it.
  - **Icon URL pattern.** Expected: `https://cdn.akamai.steamstatic.com/steamcommunity/public/images/apps/{appid}/{icon}`.
    Check one with an HTTP HEAD.
  - **Accounts:** how `loginusers.vdf` (`config\loginusers.vdf`) marks `MostRecent`, and whether the account id in the
    stats file name matches SteamID64 − 76561197960265728.
  - **What breaks:** games with stats but no achievements, and games whose user file is missing.
  - **No game text copied:** only key names and types.
- [ ] **Step 4:** Commit `pesquisa: formato dos arquivos de conquistas da Steam`.

If the shapes differ from the expected ones, Tasks 5 and 7 follow the note. The controller records a ruling in the
ledger.

### Task 5: Leitor de KeyValues binário

**Files:**
- Create: `crates/launcher-core/src/achievements/kv_bin.rs`, `crates/launcher-core/src/achievements/mod.rs`
  (only `mod kv_bin;` for now)
- Modify: `crates/launcher-core/src/lib.rs` (`pub mod achievements;`)

**Interfaces:**
- Produces:
  - `pub enum Kv { Map(Vec<(String, Kv)>), Str(String), Int(i64), Float(f32), UInt64(u64) }`
  - `impl Kv { pub fn get(&self, key: &str) -> Option<&Kv>; pub fn path(&self, keys: &[&str]) -> Option<&Kv>; pub fn as_str(&self) -> Option<&str>; pub fn as_i64(&self) -> Option<i64>; pub fn entries(&self) -> &[(String, Kv)] }`.
    Lookup is case-insensitive, as Steam's files mix case.
  - `pub fn parse(bytes: &[u8]) -> Result<Kv, KvError>` returns the root as a `Map`.
  - `#[derive(Debug, thiserror::Error)] pub enum KvError { #[error("truncated at {0}")] Truncated(usize), #[error("unknown type {0:#x} at {1}")] UnknownType(u8, usize), #[error("too deep")] TooDeep }`.
- Type bytes:
  - `0x00` map; `0x01` string (NUL-terminated UTF-8, lossy);
  - `0x02` int32 LE; `0x03` float32 LE; `0x04` pointer, read as int32;
  - `0x05` wide string (UTF-16LE NUL-terminated); `0x06` color, read as int32;
  - `0x07` uint64 LE; `0x0A` int64 LE;
  - `0x08` end of map; `0x0B` alternate end.
  
  Maximum nesting is 64.
- The test module has a small writer `fn kv(entries) -> Vec<u8>` to build fixtures.

- [ ] **Step 1: Write the failing tests:**
  - `nested_map_round_trip`: a writer-built `{a: {b: "x", c: 7}}` gives `path(["a","b"]) == "x"` and
    `path(["A","C"]) == 7`.
  - `all_scalar_types`;
  - `truncated_string_errors`: cut the bytes in the middle of a string → `Err(Truncated)`.
  - `truncated_int_errors`;
  - `unknown_type_errors`;
  - `deep_nesting_errors`: 65 levels → `Err(TooDeep)`.
  - `empty_input_is_empty_map`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement as a cursor over `&[u8]`. Never index past the end and never allocate from a declared
  length.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `conquistas: leitor de KeyValues binário`.

### Task 6: Modelo de conquistas, interface de fonte e armazenamento

**Files:**
- Modify: `crates/launcher-core/src/achievements/mod.rs`
- Test: same file, `#[cfg(test)] mod tests`

**Interfaces:**
- Produces:

```rust
pub struct AchievementDef { pub api_name: String, pub name: String, pub description: String, pub hidden: bool,
    pub icon_url: Option<String>, pub icon_locked_url: Option<String>, pub rarity: Option<f32> }
pub struct AchievementSet { pub defs: Vec<AchievementDef>, pub unlocked: Vec<(String, i64)> } // (api_name, unix)
#[async_trait] pub trait AchievementSource: Send + Sync {
    fn name(&self) -> &'static str;                     // "steam", "gog"
    fn handles(&self, game: &Game) -> bool;
    /// Ok(None): jogo sem conquistas nesta fonte.
    async fn fetch(&self, game: &Game, lang: &str) -> Result<Option<AchievementSet>, ProviderError>;
}
#[derive(Clone, Debug, PartialEq, Serialize)] #[serde(rename_all = "camelCase")]
pub struct AchievementView { pub api_name: String, pub name: String, pub description: String, pub hidden: bool,
    pub icon_path: Option<PathBuf>, pub icon_locked_path: Option<PathBuf>, pub rarity: Option<f32>,
    pub unlocked_at: Option<i64> }
#[derive(Clone, Debug, Default, PartialEq, Serialize)] #[serde(rename_all = "camelCase")]
pub struct AchievementsView { pub total: usize, pub unlocked: usize, pub items: Vec<AchievementView> }
pub struct AchievementStore;
impl AchievementStore {
    /// Substitui as conquistas e desbloqueios do jogo naquela fonte; mantém icon_path/icon_locked_path de quem
    /// tem o mesmo api_name e a mesma URL. Devolve se algo mudou.
    pub fn save(db: &Db, game_id: i64, source: &str, set: &AchievementSet) -> Result<bool, DbError>;
    pub fn view(db: &Db, game_id: i64) -> Result<AchievementsView, DbError>;
    /// (game_id, source, api_name, url, locked) dos ícones ainda sem arquivo.
    pub fn missing_icons(db: &Db, game_id: i64) -> Result<Vec<(String, String, String, bool)>, DbError>;
    pub fn set_icon(db: &Db, game_id: i64, source: &str, api_name: &str, locked: bool, path: &Path) -> Result<(), DbError>;
}
```

- `view` order:
  1. unlocked first, newest `unlocked_at` first;
  2. then locked in schema order (`ord`).
- `total` and `unlocked` count every source.

- [ ] **Step 1: Write the failing tests:**
  - `save_then_view_orders_unlocked_first`;
  - `save_replaces_removed_achievements`;
  - `save_reports_no_change_when_identical`: a second save with the same set gives `false`.
  - `icon_path_kept_when_url_same`;
  - `icon_path_cleared_when_url_changes`;
  - `missing_icons_lists_both_kinds`;
  - `view_of_game_without_achievements_is_default`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement. `save` runs in one transaction.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `conquistas: modelo comum, interface de fonte e armazenamento`.

### Task 7: Fonte de conquistas da Steam

**Files:**
- Create: `crates/launcher-core/src/achievements/steam.rs`
- Modify: `crates/launcher-core/src/sources/steam.rs`, `crates/launcher-core/src/sys/credentials.rs`
- Test: `crates/launcher-core/tests/steam_achievements.rs`

**Interfaces:**
- Consumes:
  - `kv_bin::parse` and the research note from Task 4;
  - `Http::get_json`;
  - `Credentials`;
  - `ProviderError`.
- Produces:
  - `pub fn sources::steam::active_account(root: &Path) -> Option<u32>`, which reads `config\loginusers.vdf` with
    `keyvalues-parser` (`MostRecent == "1"`, SteamID64 − 76561197960265728).
  - `pub const KEY_STEAM_WEB_API: &str = "steam.web_api_key";`, also added to `CREDENTIAL_KEYS` in `lib.rs`.
  - `pub struct SteamAchievements` with `pub fn new(root: Option<PathBuf>, http: Arc<Http>, credentials: Arc<dyn Credentials>, api_base: impl Into<String>) -> Self`
    and `pub const STEAM_API_BASE_URL: &str = "https://api.steampowered.com";`. It implements `AchievementSource`
    with `name() == "steam"` and `handles == (game.source == SourceId::Steam)`.
- Behavior of `fetch(game, lang)`:
  1. The appid is `game.source_id`. The Steam language comes from `lang` per the Global Constraints.
  2. **Local schema** `appcache\stats\UserGameStatsSchema_{appid}.bin`:
     - Build defs in bit order.
     - Name, description and hidden come from the localized display, falling back to `english`.
     - Icons follow the CDN pattern.
     - A schema with no achievement bits gives `Ok(None)`.
  3. **Local user file:**
     - Find `UserGameStats_{account}_{appid}.bin`, with `account = active_account(root)`. If it is missing, use the
       newest `UserGameStats_*_{appid}.bin`.
     - A set bit is unlocked, at its `AchievementTimes` value. If the time is missing, the time is 0.
     - A missing user file means nothing is unlocked.
  4. **No local schema:** if `steam.web_api_key` is set, use `GetSchemaForGame/v2?key&appid&l` and
     `GetPlayerAchievements/v1?key&steamid&appid&l`. The steamid is SteamID64 of the active account.
     Otherwise `Ok(None)`.
  5. **Rarity:** always try `ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/?gameid={appid}` and match by
     api name. Its failure only leaves `rarity: None`.
  6. **Unreadable file** (KvError): log a warning and behave as if the file were missing.

- [ ] **Step 1: Write the failing tests.** Fixtures are built with the Task 5 writer (copy it into the test file),
  under a `tempfile` Steam root. Network uses wiremock.
  - `active_account_reads_most_recent`: two users in `loginusers.vdf`, the second with `MostRecent "1"` → its 32-bit
    id.
  - `local_schema_and_unlocks`: 3 bits, bits 0 and 2 set with times → 3 defs, 2 unlocked with the right times.
  - `localized_name_falls_back_to_english`: `lang = "pt-BR"` with only `english` present → the English name.
  - `brazilian_name_used`.
  - `no_user_file_means_nothing_unlocked`.
  - `schema_without_bits_is_none`.
  - `corrupt_user_file_is_not_fatal`: a truncated user file → defs present, 0 unlocked.
  - `rarity_from_public_api` (wiremock): percentages are matched by name. A 500 response leaves `rarity: None`
    without failing.
  - `web_api_fallback_without_local_files`: key set, no files, wiremock answers both endpoints → set built from JSON.
  - `no_files_no_key_is_none`.
  - `non_steam_game_not_handled`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement. The API uses its own `Http::new(Duration::from_millis(250))`, created in `Core::with_deps`.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `conquistas: fonte da Steam (arquivos locais, raridade pública e API como plano B)`.

### Task 8: Atualização das conquistas e ícones

**Files:**
- Modify: `crates/launcher-core/src/lib.rs`, `crates/launcher-core/src/events.rs`, `crates/launcher-core/src/media/cache.rs`, `crates/launcher-core/src/core_tests.rs`

**Interfaces:**
- Consumes: `AchievementSource`, `AchievementStore`, `MediaCache`.
- Produces:
  - `CoreEvent::AchievementsUpdated { game_id: i64 }`, serialized `{"type":"achievementsUpdated","gameId":N}`.
  - `pub fn MediaCache::store_file(&self, game_id: i64, prefix: &str, bytes: &[u8], ext: &str) -> io::Result<PathBuf>`
    writes `<root>/<game_id>/<prefix>-<hash16>.<ext>`, with the same atomic write as `store`.
  - `pub fn Core::achievements(&self, id: i64) -> Result<AchievementsView, CoreError>`.
  - `pub async fn Core::refresh_achievements(&self, only: Option<i64>) -> usize`. It covers every game, or only the
    one given, that some source `handles`:
    - fetch with `lang` from the setting `lang` (default `en`);
    - `save`;
    - download the missing icons as `ach-…` files;
    - emit `AchievementsUpdated` when `save` returned `true` or a new icon was stored;
    - return the number of games updated.
    
    A source error is logged and skipped for that game. Games are handled one at a time. `Core` holds
    `achievement_sources: Vec<Arc<dyn AchievementSource>>`.
  - `CoreDeps` needs no change: `SteamAchievements` is built from `steam_root(registry)`, a new
    `Http::new(250 ms)` and the credentials.

- [ ] **Step 1: Write the failing tests** in `core_tests.rs`. Use a fake `AchievementSource` injected through a new
  `#[cfg(test)] pub(crate) fn Core::set_achievement_sources(&mut self, s: Vec<Arc<dyn AchievementSource>>)`.
  `core_tests` has no injection hook for providers today; this is the first one.
  - `refresh_saves_and_emits_once`: refresh twice with the same data → one `AchievementsUpdated`.
  - `refresh_only_one_game`.
  - `source_error_is_skipped`: one game fails, the other still updates.
  - `icons_downloaded_and_paths_returned` (wiremock icon URLs) → `achievements(id).items[0].icon_path` exists on disk.
  - `achievements_of_unknown_game_is_not_found`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `conquistas: atualização, ícones em cache e evento`.

### Task 9: Comandos e gatilhos das conquistas no app

**Files:**
- Modify: `src-tauri/src/commands.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/state.rs`

**Interfaces:**
- Consumes: `Core::achievements`, `Core::refresh_achievements`, `Core::backfill_palettes`.
- Produces:
  - Tauri commands `get_achievements(id) -> AchievementsView` and `refresh_achievements(id: Option<i64>) -> ()`. The
    second spawns the work and returns at once.
  - `spawn_refresh` runs, after `process_metadata`:
    1. `backfill_palettes` (inside `spawn_blocking`);
    2. `refresh_achievements(None)`.
    
    Only then does it emit `RefreshFinished`.
  - The event bridge in `state.rs` sees `CoreEvent::SessionEnded { game_id, .. }` and spawns
    `refresh_achievements(Some(game_id))` outside the event callback.

- [ ] **Step 1: Write the failing test** in `state.rs`: `session_end_requests_achievement_refresh`. Extract the
  decision into a pure function `fn follow_up(ev: &CoreEvent) -> Option<FollowUp>`, with
  `enum FollowUp { Achievements(i64) }`, and test it.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement and register the commands in `lib.rs`.
- [ ] **Step 4:** PASS, then run `cargo build -p prisma-launcher` (the src-tauri crate).
- [ ] **Step 5:** Commit `app: comandos de conquistas; atualização ao fim da biblioteca e de cada sessão`.

### Task 10: Pesquisa — conquistas locais do GOG Galaxy

This is a research task with a decision gate.

**Files:**
- Create: `docs/research/2026-11-11-gog-galaxy-conquistas.md`

- [ ] **Step 1:** If `C:\ProgramData\GOG.com\Galaxy\storage\galaxy-2.0.db` exists, open it read-only with a throwaway
  script in the scratchpad (rusqlite or `sqlite3`). List the tables and columns, and look for anything about
  achievements: table or column names containing `achiev`, and JSON values with `unlock`. If the file does not exist,
  note that GOG Galaxy is not installed here.
- [ ] **Step 2:** Write the note. It must have:
  - the tables found, with their key columns;
  - how a row ties to a game: `releaseKey` like `gog_{productId}`, matched against `games.source_id` of GOG games;
  - whether there are names, descriptions, icons, unlock times and rarity;
  - **Decision:** `ENTRA` (Task 11 runs) or `NÃO ENTRA` (Task 11 is skipped, and the spec's GOG line moves to "Fora
    da v1", item 5).
- [ ] **Step 3:** If the decision is `NÃO ENTRA`, edit spec section 5 "Conquistas" to say so.
- [ ] **Step 4:** Commit `pesquisa: conquistas no banco local do GOG Galaxy`.

### Task 11: Fonte de conquistas do GOG (só se a Task 10 decidiu `ENTRA`)

**Files:**
- Create: `crates/launcher-core/src/achievements/gog.rs`
- Test: `crates/launcher-core/tests/gog_achievements.rs`

**Interfaces:**
- Produces: `pub struct GogAchievements` with `pub fn new(db_path: Option<PathBuf>) -> Self`; the default path is the
  one from Task 10. It implements `AchievementSource` with `name() == "gog"` and handles GOG games. It opens the
  database with `OpenFlags::SQLITE_OPEN_READ_ONLY | SQLITE_OPEN_NO_MUTEX` and a 2 s busy timeout, because Galaxy
  may be running.

- [ ] **Step 1: Write the failing tests** against a fixture database built in a `tempfile`, with the columns from the
  note:
  - `reads_defs_and_unlocks`;
  - `missing_db_is_none`;
  - `locked_db_is_not_fatal`: another connection holds an exclusive lock → `Err(ProviderError::Network(..))` or
    `Ok(None)` within 3 s, as the note decides.
  - `other_game_is_none`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement following the note, and register it in `Core::with_deps`.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `conquistas: fonte do GOG Galaxy`.

### Task 12: Links de capturas oficiais nos metadados

**Files:**
- Modify: `metadata/mod.rs`, `metadata/igdb.rs`, `metadata/store_steam.rs`, `metadata/queue.rs`
- Test: `crates/launcher-core/tests/sgdb_igdb.rs`, `crates/launcher-core/tests/stores.rs`, the `queue.rs` tests

**Interfaces:**
- Produces:
  - `Fetched` gains `pub screenshots: Vec<String>`, a list of URLs in display order.
  - IGDB adds `screenshots.image_id` to the fetch query and maps it with `image_url("t_1080p", id)`.
  - The Steam store reads `screenshots[].path_full` from `appdetails`.
  - Both keep at most **12**.
  - `pub struct ScreenshotStore` with:
    - `pub fn replace(db, game_id, provider: &str, urls: &[String]) -> Result<(), DbError>` replaces that
      provider's rows. It keeps `path`/`thumb_path` of rows whose `ord` and `url` are unchanged.
    - `pub fn list(db, game_id) -> Result<Vec<OfficialShot>, DbError>`.
    - `pub fn set_files(db, game_id, provider, ord, path: &Path, thumb: Option<&Path>) -> Result<(), DbError>`.
  - `pub struct OfficialShot { pub provider: String, pub ord: i64, pub url: String, pub path: Option<PathBuf>, pub thumb_path: Option<PathBuf> }`.
  - `queue.apply` calls `replace` when `fetched.screenshots` is not empty. That counts as "saved".

- [ ] **Step 1: Write the failing tests:**
  - IGDB wiremock body with 14 screenshots → `fetched.screenshots.len() == 12`, URLs in the `t_1080p` form.
  - Steam `appdetails` with `screenshots` → URLs taken from `path_full`.
  - `queue` test: a fetch with screenshots → `ScreenshotStore::list` has them.
  - `replace_keeps_downloaded_files_when_unchanged`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement. Existing `Fetched { text, art }` literals gain `..Default::default()` or
  `screenshots: vec![]`.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `metadados: links de capturas oficiais do IGDB e da loja Steam`.

### Task 13: Capturas do jogador — listagem e ligação por sessão

**Files:**
- Create: `crates/launcher-core/src/captures/mod.rs`, `crates/launcher-core/src/captures/scan.rs`, `crates/launcher-core/src/captures/mp4.rs`
- Modify: `crates/launcher-core/src/lib.rs` (`pub mod captures;`), `crates/launcher-core/src/library/sessions.rs`

**Interfaces:**
- Produces:

```rust
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)] #[serde(rename_all = "snake_case")]
pub enum CaptureOrigin { Official, Steam, GameBar, Prisma }
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)] #[serde(rename_all = "snake_case")]
pub enum CaptureKind { Image, Video }
#[derive(Clone, Debug, PartialEq, Serialize)] #[serde(rename_all = "camelCase")]
pub struct Capture { pub origin: CaptureOrigin, pub kind: CaptureKind, pub path: Option<PathBuf>,
    pub url: Option<String>, pub thumb_path: Option<PathBuf>, pub taken_at: Option<i64>,
    pub duration_secs: Option<u32> }
pub struct FileEntry { pub path: PathBuf, pub modified: i64, pub size: u64 }
/// Arquivos com extensão aceita, sem subpastas; pasta ausente = vazio.
pub fn scan::list_dir(dir: &Path) -> Vec<FileEntry>;
/// `{steam_root}\userdata\{account}\760\remote\{appid}\screenshots`
pub fn scan::steam_dir(root: &Path, account: u32, appid: &str) -> PathBuf;
/// Valor de pasta do Game Bar no registro (confirmado no Step 0), senão `{videos}\Captures`.
pub fn scan::game_bar_dir(reg: &dyn RegistryReader, videos: Option<&Path>) -> Option<PathBuf>;
/// Entradas dentro de [start-60, end+60] de alguma janela.
pub fn within_sessions(files: Vec<FileEntry>, windows: &[(i64, i64)]) -> Vec<FileEntry>;
/// Junta as origens: do jogador primeiro (mais recente → mais antiga), depois oficiais por (provider, ord).
pub fn merge(player: Vec<(CaptureOrigin, FileEntry)>, official: Vec<OfficialShot>) -> Vec<Capture>;
pub fn mp4::duration_secs(path: &Path) -> Option<u32>; // lê caixas até moov/mvhd, v0 e v1; no máx. 64 KiB do início e 4 MiB no total
pub fn Sessions::windows(db: &Db, game_id: i64, now: i64) -> Result<Vec<(i64, i64)>, DbError>; // aberta usa now
```

- [ ] **Step 0 (research inside the task):** check on this machine which registry value holds the Game Bar capture
  folder. Candidates: `HKCU\Software\Microsoft\Windows\CurrentVersion\GameDVR` `AppCaptureFolder`; the `Captures`
  folder under the user's Videos known folder. Write the answer as a doc comment on `game_bar_dir`.
- [ ] **Step 1: Write the failing tests** with `tempfile` dirs, setting mtimes with `std::fs::File::set_modified`:
  - `list_dir_filters_extensions_and_skips_subdirs`;
  - `missing_dir_is_empty`;
  - `within_sessions_includes_slack_edges`: start−60 and end+60 are in; start−61 is out.
  - `open_session_uses_now`;
  - `merge_orders_player_newest_first_then_official`;
  - `video_kind_and_duration`: a hand-built minimal mp4 (`ftyp` + `moov/mvhd` v0 with timescale 1000 and duration
    90500) → 90 s. Also test a v1 `mvhd` and a truncated file → `None`.
  - `two_thousand_files_listed_fast`: 2 000 empty `.png` files → `list_dir` returns 2 000 in under 2 s, opening none
    of them.
  - `game_bar_dir_from_registry_then_videos`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement. The extension check is case-insensitive.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `capturas: listagem das pastas, ligação por sessão e duração de mp4`.

### Task 14: Miniaturas pelo Windows e fachada das capturas

**Files:**
- Create: `crates/launcher-core/src/sys/thumbs.rs`
- Modify: `crates/launcher-core/src/sys/mod.rs`, `lib.rs`, `events.rs`, `media/cache.rs`, `core_tests.rs`, the
  workspace `Cargo.toml` (windows features `Win32_Graphics_Gdi`, `Win32_System_Com`)

**Interfaces:**
- Produces:
  - `pub trait Thumbnailer: Send + Sync { fn thumbnail(&self, path: &Path, width: u32) -> Option<Vec<u8>>; }`
    returns JPEG bytes.
  - `ShellThumbnailer` (Windows):
    - `SHCreateItemFromParsingName` → `IShellItemImageFactory::GetImage(SIZE{width, width*9/16}, SIIGBF_RESIZETOFIT | SIIGBF_BIGGERSIZEOK)`;
    - `GetDIBits` to BGRA, then `image` to JPEG at quality 85;
    - COM initialized per call (`CoInitializeEx` apartment-threaded, `CoUninitialize` on drop).
  - `FakeThumbnailer`: it records calls and returns a 4×4 JPEG, or `None` for paths containing `fail`.
  - `CoreDeps` gains `pub thumbnailer: Arc<dyn Thumbnailer>` and `pub videos_dir: Option<PathBuf>`. On Windows, the
    Videos folder comes from `SHGetKnownFolderPath(FOLDERID_Videos)`.
  - `pub fn MediaCache::store_thumb(&self, game_id: i64, key: &str, jpeg: &[u8]) -> io::Result<PathBuf>` writes
    `cap-{blake3(key)[..16]}.jpg`; `pub fn MediaCache::thumb_for(&self, game_id: i64, key: &str) -> Option<PathBuf>`
    returns that path when the file exists.
  - The thumbnail key is `format!("{}|{}|{}", path, modified, size)`.
  - `CoreEvent::CapturesUpdated { game_id: i64 }`.
  - `pub fn Core::captures(&self, id: i64) -> Result<Vec<Capture>, CoreError>`:
    - Steam folder for Steam games (`active_account` + appid);
    - Game Bar folder and Prisma folders, filtered by `Sessions::windows`;
    - official shots from `ScreenshotStore`;
    - a `thumb_path` from `thumb_for` only when the thumbnail already exists;
    - `duration_secs` for videos;
    - Prisma folders come from `prisma_capture_dirs()` in Task 16. Until then, use the setting
      `prisma.capture_dirs`, or else `{USERPROFILE}\Videos\Prisma`.
  - `pub async fn Core::prepare_captures(&self, id: i64) -> usize`:
    - downloads up to 12 official shots that have no file yet, as `shot-…`, plus a thumbnail made with `image`
      (320 px);
    - creates up to **24** missing player thumbnails, newest first, with the `Thumbnailer` inside `spawn_blocking`;
    - emits `CapturesUpdated` when it did anything, and returns how many items it did.
  - `pub fn Core::open_capture(&self, id: i64, path: &Path) -> Result<(), CoreError>`. The path must equal a `path` in
    `captures(id)`; otherwise it fails with `InvalidArgument`. It then calls `Shell::open_uri(path)`.

- [ ] **Step 1: Write the failing tests** in `core_tests.rs`, with `FakeThumbnailer`, `tempfile` folders and
  `FakeRegistry`:
  - `captures_link_gamebar_file_inside_session`;
  - `captures_ignore_file_outside_sessions`;
  - `steam_captures_need_no_session`;
  - `prepare_makes_at_most_24_thumbs_newest_first`: 30 files → 24 thumbnailer calls; the newest have `thumb_path`
    after a new `captures()`.
  - `prepare_downloads_official_shots` (wiremock);
  - `thumbnail_failure_is_skipped`;
  - `open_capture_rejects_unknown_path`: path outside the list → `invalid_argument`, and `RecordingShell` has no call.
  - `open_capture_opens_listed_path`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement. Check `ShellThumbnailer` by hand: a temporary binary in the scratchpad (not in the repo)
  makes a thumbnail of a PNG and of an mp4 on this machine. Record the result in the task report.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `capturas: miniaturas pelo Windows, fachada e abertura segura`.

### Task 15: Ponte — pedido `CaptureDirs`

**Files:**
- Modify: `crates/prisma-link/src/proto.rs`, `crates/prisma-link/src/lib.rs`, `crates/prisma-link/tests/pipe.rs`, `crates/launcher-core/src/prisma.rs`

**Interfaces:**
- Produces:
  - `Request::CaptureDirs` (serialized `{"type":"capture_dirs"}`) and
    `Reply::CaptureDirs { shots: String, replays: String }`.
  - `cap::CAPTURE_DIRS = "capture_dirs"`.
  - `pub fn PrismaBridge::capture_dirs(&self) -> Result<(PathBuf, PathBuf), PrismaError>`:
    - fails with `Unavailable` without the capability;
    - waits at most **5 s**, then fails with `Failed("timeout")` and drops the connection, as the invite does;
    - an `Unknown` reply gives `Failed("unexpected reply")`.
  - `PROTOCOL` stays 1, since the capability makes the change optional.

- [ ] **Step 1: Write the failing tests:**
  - `proto` round-trip of both messages;
  - an old peer that sees `capture_dirs` decodes it as `Unknown`;
  - bridge tests with the fake server from Plan 2:
    - `capture_dirs_answered`;
    - `capture_dirs_without_cap_is_unavailable`;
    - `capture_dirs_timeout_reconnects`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement by mirroring the `Cmd::Invite` path, as a `Cmd::CaptureDirs` with its own deadline.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `ponte: pedido CaptureDirs`.

### Task 16: Pastas do Prisma usadas pelas capturas

**Files:**
- Modify: `crates/launcher-core/src/lib.rs`, `crates/launcher-core/src/core_tests.rs`

**Interfaces:**
- Produces: `fn Core::prisma_capture_dirs(&self) -> Vec<PathBuf>`, which returns the distinct folders:
  1. if the bridge has `capture_dirs`, ask; on success, store the JSON `{"shots":..,"replays":..}` in the setting
     `prisma.capture_dirs` and use it;
  2. else, or on failure, use the stored setting;
  3. else `{USERPROFILE}\Videos\Prisma`.
  
  `Core::captures` uses it in place of the Task 14 stand-in. The 5 s wait never runs on the Tauri main thread: the
  command `get_captures` runs inside `spawn_blocking`.

- [ ] **Step 1: Write the failing tests:**
  - `prisma_dirs_from_cache_when_disconnected`;
  - `prisma_dirs_default_without_cache`;
  - `prisma_dirs_from_bridge_are_cached`: fake server → the setting is written.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `capturas: pastas do Prisma pela ponte, com cache e padrão`.

### Task 17: Comandos das capturas

**Files:**
- Modify: `src-tauri/src/commands.rs`, `src-tauri/src/lib.rs`

**Interfaces:**
- Produces Tauri commands:
  - `get_captures(id) -> Vec<Capture>`, which runs in `spawn_blocking`;
  - `prepare_captures(id) -> ()`, which spawns the work and returns at once;
  - `open_capture(id, path: String) -> ()`.
- Errors use the existing codes.

- [ ] **Step 1:** Add the commands and register them. Add a `#[cfg(test)]` test of the `String → PathBuf` parsing,
  using the same helper style as `scan_folder`.
- [ ] **Step 2:** `cargo build -p prisma-launcher` and `cargo test --workspace` → PASS.
- [ ] **Step 3:** Commit `app: comandos de capturas`.

### Task 18: Prisma responde `CaptureDirs`

**Files** (worktree `K:\src\Prisma-link`, branch `prisma-link`):
- Modify: `src/link.rs`, plus the place in `src/app.rs` that answers link requests, if replies are produced there.

**Interfaces:**
- Consumes: `Request::CaptureDirs`, `Reply::CaptureDirs`, `cap::CAPTURE_DIRS` (path dependency on the launcher's
  `prisma-link`).
- Produces:
  - Prisma advertises `capture_dirs` and answers with `cfg.cap_dir` in both fields.
  - The value comes from the main thread, like the invite, through the same queue-and-wait mechanism with a 5 s
    limit. On timeout there is no reply, and the launcher times out on its own.

- [ ] **Step 1: Write the failing test** in `src/link.rs`: `capture_dirs_reply_uses_config_dir`, built like the
  existing invite queue tests.
- [ ] **Step 2:** FAIL (`cargo test` inside the worktree).
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS. Also run `cargo build` in the worktree.
- [ ] **Step 5:** Commit in the worktree: `Ponte: responde as pastas de captura ao launcher`.

### Task 19: Roteiro manual

**Files:**
- Create: `docs/superpowers/plans/2026-11-11-plano-3-roteiro.md`

- [ ] **Step 1:** With the real app (`npm run tauri dev`) and this machine's Steam:
  1. `refresh_library`, then `get_achievements` for two Steam games with achievements. Compare totals and unlocks
     with the Steam client.
  2. `get_game` for three games with background art: the `palette` is present or `null` as expected from the art.
  3. `get_captures` + `prepare_captures` for a game with Steam screenshots; the thumbnails exist in the media folder.
  4. With the worktree Prisma open, take a Prisma screenshot during a session launched by the launcher. It appears
     in `get_captures`.
  5. Close Prisma: `get_captures` still lists that capture, from the cache.
- [ ] **Step 2:** Write the results table, as in the Plan 2 run-through, and commit
  `docs: roteiro manual do Plano 3`.

---

## Self-review (controller)

- **Spec coverage:**
  - Paleta: Tasks 2 and 3.
  - Conquistas: model in Task 6, Steam in Tasks 4, 5 and 7, GOG in Tasks 10 and 11, triggers in Tasks 8 and 9.
  - Capturas: oficiais in Task 12, do jogador in Task 13, miniaturas and fachada in Task 14, Prisma in Tasks 15, 16
    and 18.
  - Banco: Task 1.
  - The UI parts of the visual spec belong to Plan 4.
- **Order:**
  - Task 3 needs Tasks 1 and 2; Task 7 needs Tasks 4, 5 and 6; Task 8 needs Task 7; Task 14 needs Tasks 12 and 13;
    Task 16 needs Tasks 14 and 15.
  - Task 18 needs Task 15, because it uses the protocol types.
