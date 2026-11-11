# Prisma Launcher — Plano 2: ponte com o Prisma (`prisma-link`)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O launcher conversa com o Prisma por um pipe nomeado local: avisa quando um jogo abre e fecha, abre páginas do Prisma, pede convite do Compartilhar tela e salva o replay. Sem o Prisma, tudo continua funcionando e só aparece "Conhecer o Prisma".

**Architecture:** Um crate novo `crates/prisma-link` (síncrono, sem tokio) traz os tipos do protocolo, o enquadramento JSON com prefixo de tamanho e os dois lados do pipe (servidor com ACL e cliente). No launcher, `launcher-core` ganha uma ponte numa thread própria que conecta, reconecta a cada 10 s, guarda as capacidades e emite `CoreEvent::PrismaChanged`; o `Tracker` passa a sinalizar início e fim de jogo para ela. No Prisma, uma thread atende o pipe e entrega cada pedido à janela `PrismaHub` por `PostMessageW`, porque o estado `App` só existe na thread principal.

**Tech Stack:** Rust 1.99, edition 2024; serde/serde_json 1; `windows` 0.62 (a mesma versão do Prisma, para não duplicar); thiserror 2. Nada novo além disso.

**Spec:** `docs/superpowers/specs/2026-11-10-prisma-launcher-design.md`, seção 7 (e 3, 9 e 10 no que tocam a ponte). Fora deste plano: os botões na interface React (Plano 3), instalador e guia (Plano 4), a camada social.

## Global Constraints

- Pipe: `\\.\pipe\prisma-link-{SID do usuário}`. O Prisma é o servidor; a ACL libera só o SID do usuário.
- Mensagens JSON com prefixo de tamanho u32 little-endian. Tamanho máximo de um quadro: 65 536 bytes; maior que isso derruba a conexão.
- `prisma-link` é síncrono, sem tokio, e não depende da feature `stream` do Prisma.
- Abertura: `Hello { protocol, app_version }` → `Capabilities { protocol, app_version, caps }`. `PROTOCOL = 1`.
- Capacidades e mensagens desconhecidas são ignoradas dos dois lados; a interface só mostra botões das capacidades anunciadas.
- O launcher tenta conectar ao abrir e a cada 10 s.
- Prisma instalado = existe `HKCU\Software\Classes\prisma\shell\open\command` (o Prisma grava essa chave ao abrir). Sem Prisma: um único botão "Conhecer o Prisma" que abre `https://github.com/maliquem/Prisma/releases`.
- `prisma-link` declara as próprias dependências sem `workspace = true`, porque o Prisma o usa por caminho (`../Prisma Launcher/crates/prisma-link`).
- Testes: nada de rede nem registro real. Exceção desta ponte: os testes do pipe usam pipes nomeados reais, locais, com nome único por teste (`\\.\pipe\prisma-link-test-{pid}-{n}`).
- No repositório do Prisma há mudanças da autora não commitadas (`src/app.rs`, `src/config.rs`, `src/pages/*`, `src/sys/*`). Não tocar nelas: o trabalho no Prisma é feito numa worktree `K:\src\Prisma-link`, branch `prisma-link`, criada a partir do HEAD. O merge fica para a autora.
- Commits em português, terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Prisma rodando como administrador e launcher sem elevação:** o launcher precisa conectar. Por padrão o objeto criado por um processo elevado ganha rótulo de integridade alto e bloqueia o cliente médio; o SDDL fixa o rótulo médio (`S:(ML;;NW;;;ME)`). Verificação manual na Task 9.
2. **Prisma fechado no meio da conversa:** o launcher percebe em até 10 s (`Client::alive`), emite `PrismaChanged` com `connected: false` e volta a tentar. Teste na Task 4.
3. **Quadro com tamanho absurdo ou JSON quebrado vindo do outro lado:** derruba só aquela conexão, sem pânico e sem alocar o tamanho anunciado; o servidor volta a esperar o próximo cliente. Testes nas Tasks 1 e 2.
4. **Prisma que não responde ao convite:** o servidor do Prisma sempre responde em até 20 s (`ShareInviteCode` ou `ShareInviteFailed`); o launcher desiste em 30 s com erro `prisma_failed`. Testes nas Tasks 4 e 8.
5. **Jogo aberto pelo launcher cujo processo em primeiro plano não é o mesmo pid** (o launcher do jogo abre o exe real): o Prisma casa a dica por pid ou pelo nome do exe. Teste na Task 7.

---

## Estrutura de arquivos

```
Prisma Launcher (este repositório, branch de trabalho a partir de master)
  crates/prisma-link/
    Cargo.toml
    src/lib.rs            reexports, PROTOCOL, MAX_FRAME, cap::*
    src/proto.rs          Request, Reply, Page, Capabilities
    src/frame.rs          write_frame, read_frame
    src/pipe.rs           (cfg windows) current_user_sid, pipe_name, default_pipe_name
    src/server.rs         (cfg windows) ServerInfo, serve
    src/client.rs         (cfg windows) Client
    tests/pipe.rs         cliente e servidor de verdade
  crates/launcher-core/src/launch/tracker.rs   GameSignal
  crates/launcher-core/src/prisma.rs           PrismaBridge, PrismaStatus, PrismaError
  crates/launcher-core/src/{lib,events}.rs     Core + CoreEvent::PrismaChanged
  src-tauri/src/{commands,error,lib}.rs        comandos prisma_*

Prisma (worktree K:\src\Prisma-link, branch prisma-link)
  Cargo.toml              prisma-link por caminho
  src/link.rs             thread do pipe, fila, WM_LINK, Outcome
  src/main.rs             link::start(hub)
  src/app.rs              WM_LINK → link::drain; App::on_link
  src/sys/power.rs        Detector::hint / unhint
  src/pages/share.rs      create_invite, invite_of pub(crate)
```

Tipos do protocolo (Task 1), usados no plano todo:

```rust
pub const PROTOCOL: u32 = 1;
pub const MAX_FRAME: u32 = 65_536;

pub mod cap {
    pub const GAME_EVENTS: &str = "game_events";
    pub const PAGE_METER: &str = "page.meter";
    pub const PAGE_SHARE: &str = "page.share";
    pub const PAGE_GAME_PROFILE: &str = "page.game_profile";
    pub const SHARE_INVITE: &str = "share_invite";
    pub const SAVE_REPLAY: &str = "save_replay";
}

#[serde(tag = "type", rename_all = "snake_case")]
pub enum Request {
    Hello { protocol: u32, app_version: String },
    GameStarted { pid: u32, exe: String, name: String },
    GameStopped { pid: u32 },
    OpenPage { page: Page },
    ShareInvite,
    SaveReplay,
    #[serde(other)] Unknown,
}

#[serde(rename_all = "snake_case")]
pub enum Page { Meter, Share, GameProfile, #[serde(other)] Unknown }

#[serde(tag = "type", rename_all = "snake_case")]
pub enum Reply {
    Capabilities { protocol: u32, app_version: String, caps: Vec<String> },
    ShareInviteCode { code: String, link: String },
    ShareInviteFailed { reason: String },
    #[serde(other)] Unknown,
}

pub struct Capabilities { pub protocol: u32, pub app_version: String, pub caps: Vec<String> }
impl Capabilities { pub fn has(&self, cap: &str) -> bool }
```

`ShareInviteFailed` não está na tabela da spec; existe para que um convite que falhou responda em vez de deixar o launcher esperando (spec §9: erro visível).

---

### Task 1: `prisma-link` — protocolo e enquadramento

**Files:**
- Create: `crates/prisma-link/Cargo.toml`, `src/lib.rs`, `src/proto.rs`, `src/frame.rs`

**Interfaces:**
- Produces: os tipos acima; `write_frame<W: Write, T: Serialize>(w: &mut W, msg: &T) -> io::Result<()>`; `read_frame<R: Read, T: DeserializeOwned>(r: &mut R) -> io::Result<Option<T>>` (`Ok(None)` = fim limpo antes do prefixo; JSON inválido e quadro grande demais = `ErrorKind::InvalidData`).

`Cargo.toml`: `serde = { version = "1", features = ["derive"] }`, `serde_json = "1"`; em `[target.'cfg(windows)'.dependencies]`, `windows = { version = "0.62", features = ["Win32_Foundation", "Win32_Security", "Win32_Security_Authorization", "Win32_Storage_FileSystem", "Win32_System_Pipes", "Win32_System_Threading", "Win32_System_IO"] }`. Sem `workspace = true`.

- [ ] **Step 1: Testes que falham** (em `frame.rs` e `proto.rs`)

```rust
#[test] fn every_request_round_trips()     // cada variante de Request: write_frame → read_frame dá o mesmo valor
#[test] fn every_reply_round_trips()       // idem para Reply
#[test] fn json_shape_is_stable() {
    // assert_eq!(serde_json::to_string(&Request::OpenPage { page: Page::GameProfile }).unwrap(),
    //            r#"{"type":"open_page","page":"game_profile"}"#);
    // assert_eq!(serde_json::to_string(&Request::Hello { protocol: 1, app_version: "0.1.0".into() }).unwrap(),
    //            r#"{"type":"hello","protocol":1,"app_version":"0.1.0"}"#);
}
#[test] fn unknown_type_reads_as_unknown()  // {"type":"future_thing","x":1} → Request::Unknown e Reply::Unknown
#[test] fn unknown_page_reads_as_unknown()  // {"type":"open_page","page":"stats"} → OpenPage { page: Page::Unknown }
#[test] fn extra_fields_are_ignored()       // {"type":"game_stopped","pid":5,"extra":true} → GameStopped { pid: 5 }
#[test] fn prefix_is_u32_le()               // os 4 primeiros bytes de write_frame == (json.len() as u32).to_le_bytes()
#[test] fn clean_eof_is_none()              // read_frame de &[] → Ok(None)
#[test] fn oversized_frame_is_rejected_without_reading_body() // prefixo 65_537 → InvalidData
#[test] fn bad_json_is_invalid_data()       // prefixo 3 + "{{{" → InvalidData
#[test] fn truncated_body_is_error()        // prefixo 10 + 4 bytes → UnexpectedEof
#[test] fn capabilities_has()               // caps ["page.meter","foo"]: has("page.meter") true, has("save_replay") false
```

- [ ] **Step 2:** `cargo test -p prisma-link` — FAIL (não compila).
- [ ] **Step 3:** Implementar. `read_frame` confere o tamanho contra `MAX_FRAME` antes de alocar.
- [ ] **Step 4:** `cargo test -p prisma-link` — PASS.
- [ ] **Step 5:** Commit `prisma-link: protocolo e enquadramento`.

---

### Task 2: `prisma-link` — pipe, servidor com ACL e cliente

**Files:**
- Create: `crates/prisma-link/src/pipe.rs`, `src/server.rs`, `src/client.rs`, `tests/pipe.rs`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `pipe_name(sid: &str) -> String` → `\\.\pipe\prisma-link-{sid}`
  - `current_user_sid() -> io::Result<String>` (token do processo, `TokenUser`, `ConvertSidToStringSidW`)
  - `default_pipe_name() -> io::Result<String>`
  - `pub struct ServerInfo { pub app_version: String, pub caps: Vec<String> }`
  - `serve(name: &str, info: ServerInfo, handler: impl FnMut(Request) -> Option<Reply>) -> io::Result<()>` — só retorna se não conseguir criar o pipe
  - `Client::connect(name: &str, app_version: &str) -> io::Result<Client>`, `Client::capabilities(&self) -> &Capabilities`, `Client::send(&mut self, req: &Request) -> io::Result<()>`, `Client::recv(&mut self) -> io::Result<Reply>`, `Client::alive(&self) -> bool`

Decisões:
- Servidor: cria o pipe uma vez com `PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE`, `PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS`, 1 instância, buffers de 64 KiB, e descritor de segurança de `ConvertStringSecurityDescriptorToSecurityDescriptorW` com o SDDL `D:P(A;;GA;;;{sid})S:(ML;;NW;;;ME)`. Depois, em laço: `ConnectNamedPipe` (aceitando `ERROR_PIPE_CONNECTED`), atende o cliente até erro ou fim, `DisconnectNamedPipe`. Um cliente por vez; um segundo cliente recebe `ERROR_PIPE_BUSY` e tenta de novo no próximo ciclo dele.
- Atendimento: o primeiro quadro tem de ser `Hello`, senão desconecta. `Hello` (no início ou depois) responde `Capabilities { protocol: PROTOCOL, app_version, caps }`. `Unknown` é ignorado sem chamar o handler. Os outros vão ao handler; se ele devolver `Some(reply)`, escreve a resposta. Erro de leitura (quadro grande, JSON inválido) desconecta esse cliente e volta a esperar.
- Cliente: abre com `OpenOptions` leitura+escrita, envia `Hello { PROTOCOL, app_version }`, espera `Capabilities` (outra coisa = `InvalidData`). Aceita qualquer `protocol >= 1`; o que vale são as capacidades. `recv` pula `Reply::Unknown`. `alive` usa `PeekNamedPipe` (falha = morto).

- [ ] **Step 1: Testes que falham** (`tests/pipe.rs`, `#![cfg(windows)]`, cada teste com nome de pipe único e o servidor numa thread solta)

```rust
#[test] fn pipe_name_uses_sid()                  // pipe_name("S-1-5-21-1") == r"\\.\pipe\prisma-link-S-1-5-21-1"
#[test] fn current_sid_looks_like_a_sid()        // começa com "S-1-"
#[test] fn handshake_returns_server_caps()       // ServerInfo { "9.9.9", ["page.meter"] } → client.capabilities() igual, protocol == 1
#[test] fn newer_server_protocol_is_accepted()    // servidor falso cru (escreve Reply::Capabilities { protocol: 2, caps: ["page.meter","teleport"] })
                                                  //   → connect ok, has("teleport") true e nada quebra
#[test] fn requests_reach_handler_in_order()     // send GameStarted, OpenPage(Meter), SaveReplay → handler vê os 3 na ordem
#[test] fn reply_comes_back()                    // handler: ShareInvite → Some(ShareInviteCode{"ABC-123","https://x/#ABC-123"}) → recv igual
#[test] fn unknown_message_is_skipped()           // cliente cru manda {"type":"future"} e depois SaveReplay → handler vê só SaveReplay
#[test] fn first_frame_must_be_hello()            // cliente cru manda SaveReplay primeiro → handler não vê nada; a leitura seguinte dá EOF
#[test] fn bad_client_does_not_kill_server()      // cliente cru manda prefixo 1_000_000 → é desconectado; um Client normal conecta logo depois
#[test] fn alive_turns_false_when_server_drops()  // servidor falso cru responde o Hello e fecha o handle → alive() false
#[test] fn second_server_on_same_name_fails()     // serve() no mesmo nome enquanto o primeiro existe → Err
```

"Cliente cru"/"servidor falso cru" = `OpenOptions` ou `CreateNamedPipeW` direto + `write_frame`/`read_frame`, para mandar o que o `Client`/`serve` nunca mandariam.

- [ ] **Step 2:** `cargo test -p prisma-link` — FAIL.
- [ ] **Step 3:** Implementar `pipe.rs`, `server.rs`, `client.rs`. Reexportar em `lib.rs` sob `#[cfg(windows)]`.
- [ ] **Step 4:** `cargo test -p prisma-link` — PASS; `cargo clippy -p prisma-link -- -D warnings` limpo.
- [ ] **Step 5:** Commit `prisma-link: pipe com ACL do usuário, servidor e cliente`.

---

### Task 3: `Tracker` avisa início e fim de jogo

**Files:**
- Modify: `crates/launcher-core/src/launch/tracker.rs`, `crates/launcher-core/src/lib.rs` (construção do `Tracker`)

**Interfaces:**
- Produces:
  ```rust
  pub enum GameSignal { Started { pid: u32, exe: PathBuf, name: String }, Stopped { pid: u32 } }
  pub type GameSignalSink = Arc<dyn Fn(GameSignal) + Send + Sync>;
  Tracker::new(db, procs, clock, sink, signals: GameSignalSink)
  ```

`Watched` passa a guardar `name` (de `Game`) e, em `Running`, o `pid` e o `exe` do primeiro processo que casou. `Started` sai junto com `SessionStarted`; `Stopped` sai junto com cada `SessionEnded`, inclusive em `close_all`. `CoreEvent` não muda.

- [ ] **Step 1: Testes que falham** (no `mod tests` do tracker, com um sink que grava os sinais)

```rust
#[test] fn start_signal_carries_pid_exe_and_name() // processo (4242, install_dir/game.exe) aparece → [Started { 4242, .../game.exe, "Hades" }]
#[test] fn stop_signal_uses_started_pid()          // processo some por 5 s → último sinal Stopped { pid: 4242 }
#[test] fn close_all_sends_stop()                  // jogo rodando, close_all() → Stopped { 4242 }
#[test] fn timeout_sends_nothing()                 // nunca aparece, 180 s → nenhum sinal
```

- [ ] **Step 2:** `cargo test -p launcher-core tracker` — FAIL.
- [ ] **Step 3:** Implementar. No `Core::new`, passar por enquanto um sink que não faz nada (a Task 4 liga a ponte).
- [ ] **Step 4:** `cargo test -p launcher-core` — PASS (os testes antigos do tracker ganham o sink vazio).
- [ ] **Step 5:** Commit `Núcleo: tracker sinaliza início e fim de jogo`.

---

### Task 4: Ponte no `launcher-core`

**Files:**
- Create: `crates/launcher-core/src/prisma.rs`
- Modify: `crates/launcher-core/Cargo.toml` (`prisma-link = { path = "../prisma-link" }`), `src/lib.rs`, `src/events.rs`, `src/core_tests.rs`

**Interfaces:**
- Consumes: `prisma_link::{Client, Request, Reply, Page, cap}`; `GameSignal` (Task 3); `RegistryReader`, `Shell`.
- Produces:
  ```rust
  #[derive(Clone, Debug, Default, PartialEq, Serialize)] #[serde(rename_all = "camelCase")]
  pub struct PrismaStatus { pub installed: bool, pub connected: bool, pub app_version: Option<String>, pub caps: Vec<String> }

  pub enum PrismaError { Unavailable, Failed(String) }        // thiserror

  pub struct PrismaBridge;
  impl PrismaBridge {
      pub fn start(pipe: String, app_version: String, retry: Duration, sink: EventSink) -> Arc<PrismaBridge>
      pub fn status(&self) -> PrismaStatus                    // installed fica false aqui; o Core completa
      pub fn signal(&self, s: GameSignal)                     // vira GameStarted/GameStopped se conectado e com cap game_events; senão descarta
      pub fn open_page(&self, page: Page) -> Result<(), PrismaError>
      pub fn share_invite(&self) -> Result<(String, String), PrismaError>   // (code, link); espera até 30 s
      pub fn save_replay(&self) -> Result<(), PrismaError>
  }
  pub const RETRY: Duration = Duration::from_secs(10);
  pub const RELEASES_URL: &str = "https://github.com/maliquem/Prisma/releases";

  CoreEvent::PrismaChanged { status: PrismaStatus }           // JSON: {"type":"prismaChanged","status":{...}}
  CoreError::Prisma(PrismaError)
  CoreDeps.prisma_pipe: Option<String>                        // None = ponte desligada
  Core::prisma_status(&self) -> PrismaStatus
  Core::prisma_open_page(&self, page: Page) -> Result<(), CoreError>
  Core::prisma_share_invite(&self) -> Result<(String, String), CoreError>
  Core::prisma_save_replay(&self) -> Result<(), CoreError>
  Core::prisma_learn_more(&self) -> Result<(), CoreError>     // shell.open_uri(RELEASES_URL)
  ```

Decisões:
- Uma thread dona da conexão. Comandos chegam por `mpsc`: `Send(Request)` e `Invite(Sender<Result<(String,String), PrismaError>>)`. Sem conexão: tenta `Client::connect`; falhou, espera `retry` (ou um comando, que é respondido com `Unavailable`) e tenta de novo. Conectada: `recv_timeout(retry)`; no timeout confere `alive()`. Erro de escrita/leitura ou `alive() == false` → desconectado.
- Cada mudança de `connected` ou de capacidades emite `PrismaChanged` com o status novo. Não emite nada enquanto continua desconectado.
- Os métodos conferem a capacidade antes de mandar (`open_page`: `page.meter`/`page.share`/`page.game_profile`; `share_invite`: `share_invite`; `save_replay`: `save_replay`); sem ela, `Unavailable` sem tocar no pipe. `Page::Unknown` → `Unavailable`.
- `share_invite`: a thread envia `ShareInvite` e lê até `ShareInviteCode` (`Ok`) ou `ShareInviteFailed` (`Failed(reason)`); quem chamou espera no máximo 30 s e devolve `Failed("timeout")`.
- `Core::prisma_status` = status da ponte com `installed = connected || registry.string(CurrentUser, r"Software\Classes\prisma\shell\open\command", "").is_some()`. Sem ponte (`prisma_pipe: None`): tudo falso, exceto `installed` pelo registro.
- `Core::new` cria a ponte quando `prisma_pipe` é `Some`, com `env!("CARGO_PKG_VERSION")` e `RETRY`, e passa ao `Tracker` um sink que chama `bridge.signal`. `CoreDeps::windows()` usa `prisma_link::default_pipe_name().ok()`; os fakes de teste usam `None`.

- [ ] **Step 1: Testes que falham** (em `prisma.rs`, servidor de verdade de `prisma_link::serve` num nome único, `retry` de 50 ms, eventos num `Vec` atrás de `Mutex`)

```rust
#[test] fn connects_and_reports_caps()          // servidor com ["page.meter","save_replay"] → evento PrismaChanged { connected: true, caps iguais, app_version Some }
#[test] fn retries_until_server_appears()       // ponte primeiro, servidor 200 ms depois → acaba conectada, sem eventos antes disso
#[test] fn notices_server_going_away()          // servidor cru que aceita, responde Hello e fecha → PrismaChanged { connected: false } e depois reconecta
#[test] fn missing_cap_is_unavailable()         // caps [] → save_replay() == Err(Unavailable) e o handler não recebe nada
#[test] fn open_page_sends_request()            // caps ["page.share"] → open_page(Share) Ok; handler vê OpenPage { Share }
#[test] fn invite_round_trip()                  // handler responde ShareInviteCode{"K7Q-2PX","https://l/#K7Q-2PX"} → Ok(("K7Q-2PX","https://l/#K7Q-2PX"))
#[test] fn invite_failure_is_reported()         // handler responde ShareInviteFailed{"sem rede"} → Err(Failed("sem rede"))
#[test] fn signals_need_game_events_cap()       // sem a cap: signal(Started) não chega; com a cap: chega GameStarted { pid, exe: caminho completo em texto, name }
#[test] fn disconnected_commands_fail_fast()    // sem servidor: open_page(Meter) == Err(Unavailable) em menos de 1 s
```

Em `core_tests.rs`:

```rust
#[test] fn prisma_status_without_bridge_reads_registry() // fake registry com a chave → installed true, connected false
#[test] fn prisma_learn_more_opens_releases()            // FakeShell grava RELEASES_URL
#[test] fn prisma_event_serializes()                     // PrismaChanged → {"type":"prismaChanged","status":{"installed":true,"connected":true,"appVersion":"0.15.0","caps":["page.meter"]}}
```

- [ ] **Step 2:** `cargo test -p launcher-core prisma` — FAIL.
- [ ] **Step 3:** Implementar `prisma.rs`, `PrismaChanged`, `CoreError::Prisma`, `CoreDeps.prisma_pipe`, os métodos do `Core` e a ligação com o `Tracker`.
- [ ] **Step 4:** `cargo test -p launcher-core` — PASS.
- [ ] **Step 5:** Commit `Núcleo: ponte com o Prisma`.

---

### Task 5: Comandos Tauri

**Files:**
- Modify: `src-tauri/src/commands.rs`, `src-tauri/src/error.rs`, `src-tauri/src/lib.rs` (registro dos comandos)

**Interfaces:**
- Consumes: os métodos `Core::prisma_*` (Task 4).
- Produces (nomes que a interface do Plano 3 usa):
  - `prisma_status() -> PrismaStatus`
  - `prisma_open_page(page: String)` com `"meter" | "share" | "game_profile"`; outro valor → `invalid_argument`
  - `prisma_share_invite() -> { code: String, link: String }` — comando `async` que roda em `spawn_blocking` (pode esperar 30 s)
  - `prisma_save_replay()`
  - `prisma_learn_more()`
  - códigos de erro novos: `prisma_unavailable` (params `{}`), `prisma_failed` (params `{ "reason": string }`)
  - `PrismaChanged` sai pelo canal `"core-event"` já existente, sem código novo.

- [ ] **Step 1: Testes que falham** (no `mod tests` de `error.rs`)

```rust
#[test] fn prisma_unavailable_code()  // CoreError::Prisma(Unavailable) → {"code":"prisma_unavailable","params":{}}
#[test] fn prisma_failed_code()       // CoreError::Prisma(Failed("sem rede")) → {"code":"prisma_failed","params":{"reason":"sem rede"}}
#[test] fn page_name_parses()         // "meter"/"share"/"game_profile" → Page; "x" → invalid_argument (função pura parse_page em commands.rs)
```

- [ ] **Step 2:** `cargo test -p prisma-launcher` — FAIL.
- [ ] **Step 3:** Implementar e registrar os 5 comandos.
- [ ] **Step 4:** `cargo test --workspace` e `cargo clippy --workspace -- -D warnings` — PASS.
- [ ] **Step 5:** Commit `Tauri: comandos da ponte com o Prisma`.

---

## Etapa no repositório do Prisma

Antes da Task 6, uma vez: `git -C K:\src\Prisma worktree add K:\src\Prisma-link -b prisma-link`. Todas as Tasks 6 a 8 rodam em `K:\src\Prisma-link` e commitam na branch `prisma-link`. O caminho relativo `../Prisma Launcher/crates/prisma-link` vale igual a partir de `K:\src\Prisma` e de `K:\src\Prisma-link`.

Testes do Prisma: `cargo test` (com a feature `stream`, padrão) e `cargo build --no-default-features`.

### Task 6: Servidor no Prisma, páginas e replay

**Files:**
- Create: `src/link.rs`
- Modify: `Cargo.toml` (`prisma-link = { path = "../Prisma Launcher/crates/prisma-link" }`), `src/main.rs`, `src/app.rs`

**Interfaces:**
- Consumes: `prisma_link::{serve, ServerInfo, default_pipe_name, Request, Reply, Page, cap}`.
- Produces:
  ```rust
  pub const WM_LINK: u32 = WM_APP + 92;          // conferir que nenhum outro WM_APP+92 existe
  pub enum Outcome { Done, InviteLog(PathBuf), Failed(String) }
  pub fn caps() -> Vec<String>                    // ver abaixo
  pub fn start(hub: HWND)                         // thread do pipe; guarda o hub como isize
  pub fn drain(app: &mut App)                     // chamado no WM_LINK, na thread principal
  impl App { pub(crate) fn on_link(&mut self, req: Request) -> Outcome }
  ```

Decisões:
- Fila global `Mutex<VecDeque<(Request, SyncSender<Outcome>)>>`. A thread do pipe empilha, faz `PostMessageW(hub, WM_LINK, 0, 0)` e espera o `Outcome` por até 5 s (sem resposta: segue sem responder ao cliente). `drain` esvazia a fila chamando `on_link` dentro de `app::with`.
- `caps()`: `game_events`, `page.meter`, `page.share`, `save_replay` sempre; `share_invite` só com `cfg!(feature = "stream")`. **Não** anuncia `page.game_profile`: o Prisma ainda não tem uma página de perfil por jogo (o `Profile` em `config.rs` é editado de forma implícita), então o launcher não mostra esse botão. Quando a página existir, basta anunciar.
- `on_link`: `OpenPage(Meter)` → `page = Page::Meter; show_main()`; `OpenPage(Share)` → `Page::Share; show_main()`; outras páginas → `Done` sem efeito. `SaveReplay` → o `save_replay()` que já existe (ele mesmo mostra o aviso quando o replay está desligado). `GameStarted`/`GameStopped` → Task 7. `ShareInvite` → Task 8 (até lá, `Failed("indisponível")`).
- `main.rs` chama `link::start(hub)` logo depois de criar a janela `PrismaHub`, só na instância principal (a segunda instância sai antes). Se `serve` falhar (outro Prisma já tem o pipe, ex.: a versão de desenvolvimento junto com a instalada), registra no log e a thread termina; o Prisma segue normal.
- A thread do pipe nunca toca em `App`.

- [ ] **Step 1: Testes que falham** (em `link.rs`)

```rust
#[test] fn caps_follow_features()   // contém page.meter, page.share, save_replay, game_events; share_invite só se cfg!(feature="stream"); nunca page.game_profile
#[test] fn queue_round_trip()       // push de SaveReplay com um SyncSender; um drain de teste (closure no lugar de App) responde Done → o receptor recebe Done
```

(Para o segundo teste, `drain` delega a `fn drain_with(f: impl FnMut(Request) -> Outcome)`, que é o que se testa.)

- [ ] **Step 2:** `cargo test link` — FAIL.
- [ ] **Step 3:** Implementar `link.rs`, o caso `WM_LINK` no procedimento da janela em `app.rs`, `on_link` e a chamada em `main.rs`.
- [ ] **Step 4:** `cargo test` e `cargo build --no-default-features` — PASS.
- [ ] **Step 5:** Commit `Ponte com o Prisma Launcher: servidor do pipe, páginas e replay`.

---

### Task 7: Dica de jogo vinda do launcher

**Files:**
- Modify: `src/sys/power.rs` (`Detector`), `src/app.rs` (`on_link`)

**Interfaces:**
- Produces: `Detector::hint(&mut self, pid: u32, exe: &str)`, `Detector::unhint(&mut self, pid: u32)`, `fn hinted(&self, pid: u32, exe: &str) -> bool`.

Decisões:
- `Detector` guarda `launched: Vec<(u32, String)>` com o nome do exe (só o arquivo, `procs::exe_name`). `hinted` é verdadeiro se o pid bate ou se o nome do exe bate sem diferenciar maiúsculas.
- No `tick`, se o processo em primeiro plano é `hinted`, ele vira o jogo na hora: `game = Some((exe, pid))` sem as regras de tela cheia, biblioteca, `NOT_GAMES` nem o mínimo de GPU. O resto do fluxo (`Event::Enter`, plano de energia do perfil, replay, `apply_profile`) já existe e não muda.
- `GameStarted` → `hint(pid, exe)`; `GameStopped` → `unhint(pid)`. A saída do modo jogo continua pela regra própria do `Detector`.

- [ ] **Step 1: Testes que falham** (no `mod tests` de `power.rs`; crie o módulo se não existir)

```rust
#[test] fn hint_matches_pid()                 // hint(10, r"C:\G\Hades.exe"); hinted(10, "other.exe") true
#[test] fn hint_matches_exe_name_any_case()   // hint(10, r"C:\G\Launcher.exe"); hinted(99, "LAUNCHER.EXE") true; hinted(99, "game.exe") false
#[test] fn unhint_removes()                   // hint(10,..); unhint(10); hinted(10, "x.exe") false e o nome também não casa mais
```

- [ ] **Step 2:** `cargo test power` — FAIL.
- [ ] **Step 3:** Implementar e ligar em `on_link`.
- [ ] **Step 4:** `cargo test` — PASS.
- [ ] **Step 5:** Commit `Ponte: o jogo aberto pelo launcher entra no modo jogo sem esperar a detecção`.

---

### Task 8: Convite do Compartilhar tela

**Files:**
- Modify: `src/pages/share.rs`, `src/link.rs`, `src/app.rs` (`on_link`)

**Interfaces:**
- Produces: `pub fn create_invite(app: &mut App) -> Option<PathBuf>` em `share.rs` (caminho do log do convite); `invite_of` passa a `pub(crate)`; em `link.rs`, `fn wait_invite(log: &Path, limit: Duration) -> Reply`.

Decisões:
- `create_invite` é o corpo atual do botão "Criar convite" (liga o host se nem o serviço nem o host estiverem ligados, para o convite anterior, abre `--stream-invite={perms}` com as permissões escolhidas na página) e devolve o caminho do `convite.log`. O botão passa a chamar essa função; o comportamento da página não muda.
- `on_link(ShareInvite)` → `Outcome::InviteLog(path)`, ou `Failed("...")` se `create_invite` devolver `None`. Sem a feature `stream`, `Failed`.
- Na thread do pipe, `wait_invite` lê o log a cada 250 ms por até 20 s; quando `invite_of` acha o código, responde `ShareInviteCode { code, link: weblink::web_link(&code) }`; ao fim do prazo, ou se o log trouxer `CODE_FAIL`, responde `ShareInviteFailed { reason }`.

- [ ] **Step 1: Testes que falham** (em `link.rs`, com arquivos de log temporários)

```rust
#[test] fn invite_found_in_log()      // log com "Convite novo ...\n{CODE_LINE}K7Q-2PX\n" → ShareInviteCode { code: "K7Q-2PX", link: web_link("K7Q-2PX") }
#[test] fn invite_written_late()       // log vazio; outra thread escreve a linha após 300 ms → ShareInviteCode
#[test] fn invite_times_out()          // log sem a linha, limite 500 ms → ShareInviteFailed
```

- [ ] **Step 2:** `cargo test link` — FAIL.
- [ ] **Step 3:** Implementar.
- [ ] **Step 4:** `cargo test` e `cargo build --no-default-features` — PASS.
- [ ] **Step 5:** Commit `Ponte: convite do Compartilhar tela pelo launcher`.

---

### Task 9: Roteiro manual da ponte

Sem código novo; corrigir o que falhar na task dona do código e anotar o resultado em `docs/superpowers/plans/2026-11-11-plano-2-roteiro.md` (commit no repositório do launcher).

- [ ] Prisma da worktree (`cargo run --release`) e `npm run tauri dev` no launcher: o log do launcher mostra a conexão e as capacidades; um ouvinte temporário no front (ou o log) mostra `prismaChanged`.
- [ ] Fechar o Prisma: em até 10 s, `connected: false`; abrir de novo: reconecta sozinho.
- [ ] Prisma **como administrador**, launcher normal: conecta (Review Focus 1).
- [ ] `prisma_open_page("meter")` e `("share")` pelo console do devtools (`window.__TAURI_INTERNALS__.invoke`): o Prisma vem à frente na página certa. `"game_profile"`: erro `prisma_unavailable`.
- [ ] Abrir um jogo real pelo launcher com o replay ligado no Prisma: o Prisma entra no modo jogo logo que o jogo vai ao primeiro plano, aplica o plano de energia do jogo, e `prisma_save_replay` salva um mp4.
- [ ] `prisma_share_invite`: devolve código e link, e o código aparece também na página Compartilhar tela do Prisma.
- [ ] `prisma_learn_more` abre a página de releases no navegador. (O caso sem Prisma instalado fica coberto pelo teste da Task 4; o roteiro não mexe no registro.)
