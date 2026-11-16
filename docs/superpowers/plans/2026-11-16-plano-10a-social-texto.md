# Plano 10A · Social: amigos, texto, convites e avisos

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Amigos sem conta (convite curto e QR), presença, conversa em dupla e em grupo com fila para offline, convites
do Prisma no chat e avisos próprios do launcher, no desktop e na tela cheia, com o estado no Rust para o overlay
reaproveitar.

**Architecture:** Um crate novo, `crates/social`, com o iroh: identidade, códigos, protocolo, nó e o serviço `Social`,
que guarda tudo no `library.db` (migração V11 no `launcher-core`) e avisa a interface por um callback de eventos. O
`src-tauri` cria o serviço, expõe comandos e reemite os eventos com `app.emit("social-event", …)`, que chega a todas as
janelas. A interface fica em `src/social/`, em peças soltas que o desktop, a TV, a janela `avisos` e o futuro overlay
montam.

**Tech Stack:** Rust (iroh 1.4.1, a mesma do Prisma; tokio; rusqlite; serde_json; `qrcode`), Tauri 2
(`tauri-plugin-deep-link`), React 19, TypeScript, `motion`, vitest.

**Spec:** `docs/superpowers/specs/2026-11-16-plano-10-social-design.md` (com o mockup em
`docs/superpowers/specs/assets/2026-11-16-plano-10-social-mock.html`).

## Global Constraints

- iroh **1.4.1**, `default-features = false`, features `tls-ring` e `portmapper`, igual a `K:\src\Prisma\Cargo.toml`.
- ALPN `prisma-launcher/social/1`.
- A chave iroh fica no Credential Manager com a chave `social.secret_key`, pela trait `sys::Credentials`.
- Relay padrão: preset da n0. Relay próprio: só a URL configurada, e a descoberta da n0 continua ligada.
- Convite curto: Crockford base32, formato `XXXX-XXXX`, válido por **30 min**, com o mesmo algoritmo de
  `K:\src\Prisma\src\stream\code.rs`, mas com um domínio de derivação próprio (`prisma-launcher/amigo/1`).
- Link do QR: `prisma-launcher://amigo/<NodeId>?relay=<url>&nome=<apelido>`, que não expira.
- Escrevendo: o sinal sai a cada **3 s** enquanto digita e some depois de **5 s** sem sinal. A interface mostra até **3**
  fotinhas; com 4 ou mais, "Várias pessoas estão escrevendo".
- Avisos: no máximo **3** empilhados, nunca pelas notificações do Windows, e a janela `avisos` nunca pega o foco.
- O social é opcional: sem a pessoa ligar, nenhum endpoint iroh abre.
- Os testes não usam rede de verdade: só endpoints iroh em `127.0.0.1` com `RelayMode::Disabled` e sem descoberta, ou
  fakes. Também não usam registro do Windows nem pastas do usuário (`tempfile` para o banco, `MemoryCredentials`).
- `cargo` com `-j 2`. Não commitar `package-lock.json` por acidente. Commits em português, sem linha de atribuição.
- Textos da interface em `src/data/i18n/pt-BR.json` e `en.json`, traduzidos pelo agente `tradutor`.
- O Prisma e o prisma-link não mudam.

## Review Focus

1. **Desconhecido batendo na porta:** um NodeId que não é amigo nem membro de grupo em comum abre conexão e manda
   `Msg`. A conexão tem de ser recusada e nada pode ir para o banco. → Task 5.
2. **Fechar o launcher com mensagem na fila:** reabrir e o amigo entrar tem de entregar a mensagem uma vez só, sem
   duplicar. → Task 8.
3. **Mesma mensagem recebida duas vezes** (reenvio depois de cair a conexão antes do `Ack`): ela aparece uma vez só. →
   Task 8.
4. **Membro de grupo que não é amigo** manda uma mensagem direta ou pede presença: recusado, e só os quadros do grupo
   passam. → Task 9.
5. **Convite curto vencido ou digitado errado** (letras minúsculas, `O` no lugar de `0`, sem hífen): o vencido dá erro
   claro, e o digitado errado é normalizado como no Crockford. → Task 3.

---

## Estrutura de arquivos

```
crates/social/
  Cargo.toml
  src/lib.rs          // pub use; SocialError; SocialEvent
  src/identity.rs     // Identity::load_or_create
  src/code.rs         // FriendCode, CodeDirectory, PkarrDirectory, MemoryDirectory
  src/link.rs         // FriendLink parse/format
  src/proto.rs        // Frame, read_frame, write_frame
  src/node.rs         // Node: endpoint, accept filter, send
  src/store.rs        // Store sobre launcher_core::library::Db
  src/service.rs      // Social: a API que o Tauri usa
  src/tests/          // testes de integração com 2-3 nós locais
crates/launcher-core/src/library/migrations.rs   // V11
src-tauri/src/social.rs                           // comandos, estado, eventos, janelas
src/social/
  types.ts api.ts events.ts useSocial.ts
  Avatar.tsx Typing.tsx MessageList.tsx Composer.tsx InviteCard.tsx
  FriendList.tsx Conversation.tsx AddFriend.tsx Requests.tsx
  notify/NotificationCenter.tsx notify/NotificationCard.tsx notify/rules.ts
  social.css
src/desktop/friends/FriendsPage.tsx
src/tv/screens/Friends.tsx
src/windows.tsx        // escolhe o que montar pelo rótulo da janela
```

---

### Task 1: Crate `social` e identidade

**Files:**
- Create: `crates/social/Cargo.toml`, `crates/social/src/lib.rs`, `crates/social/src/identity.rs`
- Modify: `Cargo.toml` (workspace deps: `iroh`, `qrcode`, `rand`, se não houver)

**Interfaces:**
- Produces: `pub struct Identity { pub secret: iroh::SecretKey }`;
  `Identity::load_or_create(creds: &dyn launcher_core::sys::Credentials) -> Result<Identity, SocialError>`;
  `Identity::node_id(&self) -> iroh::NodeId`; `pub enum SocialError` (thiserror) com `Credentials(String)`,
  `Db(launcher_core::library::DbError)`, `Net(String)`, `Code(CodeError)`, `NotFriend`, `Expired`.

- [ ] **Step 1: Teste que falha** em `identity.rs`:
  `load_or_create_reuses_saved_key`: com `MemoryCredentials::default()`, duas chamadas devolvem o mesmo `node_id()`, e
  `creds.get("social.secret_key")` é `Some`. `corrupt_key_is_error`: com `"xyz"` gravado, devolve
  `Err(SocialError::Credentials(_))` e **não** sobrescreve.
- [ ] **Step 2:** `cargo test -j 2 -p social identity` → FAIL (não compila).
- [ ] **Step 3: Implementar.** A chave é salva em hex. Chave corrompida é erro, não chave nova, porque uma chave nova
  trocaria a identidade da pessoa sem aviso.
- [ ] **Step 4:** `cargo test -j 2 -p social identity` → PASS.
- [ ] **Step 5: Commit** `social: crate novo e identidade iroh no Credential Manager`.

### Task 2: Migração V11 e `Store`

**Files:**
- Modify: `crates/launcher-core/src/library/migrations.rs` (V11, `SCHEMA_VERSION = 11`)
- Create: `crates/social/src/store.rs`

**Interfaces:**
- Produces, em `store.rs`:
  - `pub enum FriendState { RequestSent, RequestReceived, Friend, Blocked }`
  - `pub struct Friend { node_id: String, name: String, avatar: Option<Vec<u8>>, relay: Option<String>, state: FriendState, last_seen: Option<i64> }`
  - `pub enum ConvKind { Direct, Group }`
  - `pub struct Conversation { id: String, kind: ConvKind, name: String, owner: Option<String>, members: Vec<String> }`
  - `pub enum Delivery { Sent, Queued, Delivered }`
  - `pub struct Message { id: String, conv: String, author: String, text: String, at: i64, kind: MsgKind }`, com `MsgKind = Text | Invite { link: String, game: Option<String> }`
  - `Store::new(db: Arc<Db>)`
  - `upsert_friend(&Friend)`, `friend(&str) -> Option<Friend>`, `friends() -> Vec<Friend>`, `remove_friend(&str)`
    (também apaga a fila dele)
  - `upsert_conversation(&Conversation)`, `conversations() -> Vec<Conversation>`, `direct_conv_id(peer: &str) -> String`
    (o mesmo id dos dois lados: blake3 dos dois NodeIds ordenados)
  - `insert_message(&Message, recipients: &[(String, Delivery)]) -> Result<bool, DbError>` (false se o id já existia)
  - `messages(conv: &str, before: Option<i64>, limit: usize) -> Vec<(Message, Vec<(String, Delivery)>)>`
  - `queued_for(peer: &str) -> Vec<Message>`
  - `set_delivery(msg_id: &str, peer: &str, Delivery)`
- Tabelas V11: `social_friends`, `social_conversations`, `social_members`, `social_messages`
  (`id TEXT PRIMARY KEY`), `social_delivery (msg_id, peer, state, PRIMARY KEY(msg_id, peer))`.

- [ ] **Step 1: Testes que falham** (banco em `tempfile`): `migrates_to_v11` (as tabelas existem e `user_version = 11`);
  `insert_message_is_idempotent` (o segundo insert do mesmo id devolve `false`, e `messages()` tem 1);
  `queued_for_lists_only_pending` (Queued para B e Delivered para C → `queued_for("B")` tem 1 e `queued_for("C")` tem 0);
  `remove_friend_drops_queue`; `direct_conv_id_is_symmetric`.
- [ ] **Step 2:** `cargo test -j 2 -p social store` → FAIL.
- [ ] **Step 3:** Implementar a migração e o `Store`.
- [ ] **Step 4:** `cargo test -j 2 -p social store` e `cargo test -j 2 -p launcher-core` → PASS (os testes antigos de
  migração continuam passando).
- [ ] **Step 5: Commit** `social: migração V11 e armazenamento de amigos e mensagens`.

### Task 3: Convite curto e link do QR

**Files:** Create `crates/social/src/code.rs`, `crates/social/src/link.rs`

**Interfaces:**
- Produces:
  - `pub struct FriendCode(String)`, com `FriendCode::random()`, `FriendCode::parse(&str) -> Result<FriendCode, CodeError>`
    (normaliza minúsculas, `O→0`, `I/L→1` e espaços, e aceita sem hífen) e `Display` como `XXXX-XXXX`
  - `#[async_trait] pub trait CodeDirectory: Send + Sync { async fn publish(&self, code: &FriendCode, addr: &iroh::NodeAddr, valid_for: Duration) -> Result<(), CodeError>; async fn resolve(&self, code: &FriendCode) -> Result<iroh::NodeAddr, CodeError>; }`
  - `MemoryDirectory` (testes, com relógio `launcher_core::Clock`)
  - `PkarrDirectory`, com as mesmas crates e chamadas de `K:\src\Prisma\src\stream\code.rs` e os mesmos relays pkarr,
    mas com o domínio `prisma-launcher/amigo/1`
  - `pub struct FriendLink { node_id: iroh::NodeId, relay: Option<Url>, name: String }`, com `parse(&str)` e `to_string()`
  - `pub fn qr_svg(text: &str) -> String` (crate `qrcode`, saída SVG)

- [ ] **Step 1: Testes que falham:** `parse_normalizes` (`"k7m2 qx9p"`, `"K7M2QX9P"` e `"K7M2-QX9P"` dão o mesmo
  código; `"K7M2-QX9O"` vira `…QX90`); `parse_rejects_bad_length`; `memory_directory_expires` (`FakeClock` avança 31
  min → `CodeError::Expired`); `link_roundtrip` (o nome com espaço e acento passa ida e volta); `link_rejects_other_scheme`;
  `qr_svg_starts_with_svg`. `PkarrDirectory` não tem teste de rede: só um teste de que o domínio de derivação muda a
  chave em relação ao do Prisma.
- [ ] **Step 2:** `cargo test -j 2 -p social code link` → FAIL.
- [ ] **Step 3:** Implementar. Copiar o algoritmo de derivação do Prisma e trocar só o domínio.
- [ ] **Step 4:** → PASS.
- [ ] **Step 5: Commit** `social: convite curto de amigo e link do QR`.

### Task 4: Protocolo

**Files:** Create `crates/social/src/proto.rs`

**Interfaces:**
- Produces `#[serde(tag = "t")] pub enum Frame`:
  `Hello { name, avatar_hash: Option<String> }`, `Avatar { png_b64 }`, `FriendRequest { name, relay: Option<String> }`,
  `FriendAccept { name }`, `FriendRemove`, `Presence { status: Status, game: Option<String>, since: Option<i64>, voice: Option<String> }`,
  `Typing { conv }`, `Msg { id, conv, at, text, invite: Option<InviteBody> }`, `Ack { id }`,
  `GroupInvite { conv, name, owner, members }`, `GroupMembers { conv, members }`, `GroupLeave { conv }`.
  `pub enum Status { Online, Away }`.
  Também `async fn write_frame(w: &mut iroh::endpoint::SendStream, f: &Frame)` e
  `async fn read_frame(r: &mut RecvStream) -> Result<Option<Frame>, SocialError>`: prefixo u32 big-endian, máximo de
  **256 KiB** por quadro.
- [ ] **Step 1: Testes que falham:** `frame_json_roundtrip` (para cada variante); `oversized_frame_is_error` (prefixo de 1 MiB →
  `Err`, sem alocar). Usar `tokio::io::duplex` com funções genéricas sobre `AsyncRead`/`AsyncWrite`.
- [ ] **Steps 2-4:** FAIL → implementar → PASS.
- [ ] **Step 5: Commit** `social: quadros do protocolo`.

### Task 5: Nó iroh com filtro de quem entra

**Files:** Create `crates/social/src/node.rs`, `crates/social/src/tests/mod.rs`

**Interfaces:**
- Consumes: `Identity`, `Frame`, `read_frame/write_frame`.
- Produces:
  - `pub enum RelayChoice { N0, Custom(Url), Disabled }` (`Disabled` só em testes)
  - `pub struct NodeConfig { secret: SecretKey, relay: RelayChoice, discovery: bool, bind: Option<SocketAddr> }`
  - `pub trait Gate: Send + Sync { fn allow(&self, peer: &NodeId, frame: &Frame) -> bool; }`: decide por quadro, para a
    regra de grupo da Task 9
  - `Node::start(cfg, gate: Arc<dyn Gate>, inbox: mpsc::Sender<(NodeId, Frame)>) -> Result<Node, SocialError>`
  - `Node::addr(&self) -> NodeAddr`, `Node::send(&self, to: &NodeAddr, f: Frame) -> Result<(), SocialError>` (reusa a
    conexão aberta e abre um stream por quadro), `Node::is_connected(&NodeId) -> bool`,
    `Node::path(&NodeId) -> Option<(PathKind, Duration)>` (`PathKind = Direct | Relay`, para a voz e a tela),
    `Node::shutdown()`
- Quadro barrado pelo `Gate`: descartado e registrado em `tracing::warn`. Se for o primeiro quadro da conexão, a conexão
  fecha.
- [ ] **Step 1: Testes que falham** com 2 e 3 nós locais (`RelayChoice::Disabled`, `bind 127.0.0.1:0`):
  `friend_frame_arrives`; `stranger_is_refused` (o `Gate` nega → o inbox não recebe nada, e a conexão fecha dentro de
  2 s); `send_reuses_connection`.
- [ ] **Steps 2-4:** FAIL → implementar (endpoint como em `K:\src\Prisma\src\stream\net.rs:460`, trocando o preset
  conforme o `RelayChoice`) → PASS.
- [ ] **Step 5: Commit** `social: nó iroh com ALPN próprio e filtro de quem entra`.

### Task 6: Serviço `Social`, pareamento e eventos

**Files:** Create `crates/social/src/service.rs`; modify `lib.rs`

**Interfaces:**
- Produces:
  - `#[serde(tag = "type", rename_all = "camelCase")] pub enum SocialEvent`:
    `FriendsChanged`, `FriendRequest { nodeId, name }`, `Presence { nodeId, status, game, voice }`,
    `Typing { conv, nodeId }`, `Message { conv, id }`, `Delivery { id, peer, state }`, `ConversationsChanged`,
    `InviteReady { conv, msgId }`, `Error { code }`
  - `pub struct SocialConfig { relay: RelayChoice, me_name: String, show_game: bool, discovery: bool, bind: Option<SocketAddr> }`
  - `Social::start(cfg, identity, store: Store, dir: Arc<dyn CodeDirectory>, clock: Arc<dyn Clock>, emit: Arc<dyn Fn(SocialEvent) + Send + Sync>) -> Result<Arc<Social>, SocialError>`
  - `Social::my_code(&self) -> Result<(FriendCode, i64 /*expira em*/), SocialError>` (publica no diretório)
  - `Social::my_link(&self) -> FriendLink`
  - `Social::add_by_code(&self, &str)`, `Social::add_by_link(&self, &FriendLink)`: os dois mandam um `FriendRequest`
  - `Social::answer_request(&self, node: &str, accept: bool)`, `Social::remove_friend(&self, node: &str)`
  - `Social::shutdown()`
- O `Gate` do serviço deixa passar `FriendRequest` de qualquer um, mas só um pedido pendente por NodeId, até 20 no
  total. Os outros quadros passam só de `Friend`, e de membros de grupo pela Task 9. O `Blocked` não passa nada.
- [ ] **Step 1: Testes que falham** (2 nós, `MemoryDirectory` e `FakeClock`): `add_by_code_then_accept` (A pede, B recebe
  `FriendRequest`, B aceita, e os dois ficam `Friend`); `refused_request_leaves_no_friend`; `blocked_peer_cannot_request_again`;
  `request_flood_is_capped` (21 pedidos de nós diferentes → 20 guardados).
- [ ] **Steps 2-4:** FAIL → implementar → PASS.
- [ ] **Step 5: Commit** `social: serviço, pareamento por código e link, e eventos`.

### Task 7: Presença e "escrevendo"

**Files:** Modify `service.rs`

**Interfaces:**
- Produces: `Social::set_activity(&self, game: Option<String>)` (o Tauri chama no `SessionStarted`/`SessionEnded`),
  `Social::set_show_game(&self, bool)`, `Social::presence(&self) -> Vec<(String, PresenceView)>`,
  `Social::typing(&self, conv: &str)` (manda no máximo 1 a cada 3 s), e
  `pub struct PresenceView { online: bool, game: Option<String>, since: Option<i64>, voice: Option<String> }`.
- Ao abrir e a cada 60 s, o serviço tenta conectar nos amigos offline. Quando a conexão cai, o amigo vira offline e
  `last_seen` é gravado.
- [ ] **Step 1: Testes que falham:** `presence_reaches_friend` (A `set_activity(Some("Hades II"))` → B recebe `Presence`
  com o jogo); `show_game_off_hides_game` (o jogo chega `None`); `typing_is_throttled` (10 chamadas em 1 s → 1 quadro);
  `disconnect_marks_offline`.
- [ ] **Steps 2-4:** FAIL → implementar → PASS.
- [ ] **Step 5: Commit** `social: presença, privacidade do jogo e sinal de escrevendo`.

### Task 8: Mensagens, fila e confirmação

**Files:** Modify `service.rs`

**Interfaces:**
- Produces: `Social::send_text(&self, conv: &str, text: &str) -> Result<Message, SocialError>` (máximo de 4000
  caracteres) e `Social::messages(&self, conv: &str, before: Option<i64>, limit: usize)`.
- Para cada destinatário: conectado → envia e grava `Sent`, e vira `Delivered` no `Ack`. Desconectado → `Queued`. Ao
  conectar, o serviço manda o `queued_for(peer)` em ordem. Quem recebe responde `Ack` mesmo se a mensagem já existia
  (idempotente).
- [ ] **Step 1: Testes que falham:** `online_message_is_delivered`; `offline_message_waits_then_delivers` (B parado → `Queued`;
  B sobe → `Delivered` e B tem a mensagem); `queue_survives_restart` (A para, A reabre com o mesmo banco, B sobe → entrega
  1 vez); `duplicate_is_ignored` (o mesmo `Msg` 2 vezes → 1 linha e 2 `Ack`); `too_long_is_error`.
- [ ] **Steps 2-4:** FAIL → implementar → PASS.
- [ ] **Step 5: Commit** `social: mensagens com fila para offline e confirmação de entrega`.

### Task 9: Grupos e amigo de amigo

**Files:** Modify `service.rs`

**Interfaces:**
- Produces: `Social::create_group(&self, name: &str, members: &[String]) -> Conversation`,
  `Social::invite_to_group(&self, conv, friend)`, `Social::answer_group(&self, conv, accept)`,
  `Social::remove_from_group(&self, conv, node)` (só o `owner`) e `Social::leave_group(&self, conv)`.
- Regra (spec §5): qualquer membro convida um amigo **seu**. O convidado aceita e recebe a lista do convidante. Um
  NodeId que não é amigo, mas é membro de um grupo em comum, passa no `Gate` só com `Msg`/`Typing`/`Ack` daquele `conv`,
  sem `Presence` e sem conversa direta. Cada membro que entra manda `GroupMembers` aos outros.
- [ ] **Step 1: Testes que falham** (3 nós; A amigo de B e de C; B e C não são amigos): `friend_of_friend_chats_in_group`
  (C recebe a mensagem de B no grupo); `non_friend_cannot_dm` (B manda `Msg` com o `direct_conv_id` → barrado);
  `non_friend_gets_no_presence`; `owner_removes_member` (depois disso, C barra B); `only_owner_removes`.
- [ ] **Steps 2-4:** FAIL → implementar → PASS.
- [ ] **Step 5: Commit** `social: grupos em malha com amigo de amigo restrito ao grupo`.

### Task 10: Convites do Prisma no chat

**Files:** Modify `service.rs`; modify `crates/launcher-core/src/prisma.rs` (uma função pública que só pede o convite)

**Interfaces:**
- Consumes: o `ShareInvite` e o `ShareInviteForGame` que já existem em `prisma.rs` (perto das linhas 478 e 631).
- Produces:
  - `#[async_trait] pub trait PrismaInvites: Send + Sync { async fn invite_now(&self) -> Result<String /*link*/, String>; async fn arm_for_game(&self, exe: &str) -> Result<(), String>; }`
  - `Social::invite_prisma(&self, conv: &str, game: Option<(String /*nome*/, String /*exe*/)>)`:
    - sem jogo, chama `invite_now`, manda o `Msg` com `invite`;
    - com jogo, chama `arm_for_game`, cria uma mensagem local "Preparando convite…" e guarda o `conv` pendente.
  - `Social::invite_link_arrived(&self, link: String)`: o Tauri chama quando `Options.invite` traz o link. A mensagem
    pendente é enviada, e sai `InviteReady`.
  - `minutes` só é mandado com a capacidade `share_invite.minutes`.
- [ ] **Step 1: Testes que falham** (com `FakePrisma`): `invite_without_game_sends_card`; `invite_with_game_waits_for_link`
  (nada sai até `invite_link_arrived`); `prisma_failure_emits_error` (`SocialEvent::Error { code: "prisma_invite" }`).
- [ ] **Steps 2-4:** FAIL → implementar → PASS.
- [ ] **Step 5: Commit** `social: convites do Prisma enviados pelo chat`.

### Task 11: Ligação no Tauri, janelas e link do QR

**Files:**
- Create: `src-tauri/src/social.rs`
- Modify: `src-tauri/src/lib.rs`, `src-tauri/src/state.rs`, `src-tauri/Cargo.toml` (`social`,
  `tauri-plugin-deep-link`), `src-tauri/tauri.conf.json` (o esquema `prisma-launcher` no plugin deep-link),
  `src-tauri/capabilities/default.json` (`"windows": ["main", "avisos", "hud-voz"]`)

**Interfaces:**
- Produces os comandos (todos `Result<_, CommandError>`): `social_status() -> { enabled, nodeId, name }`,
  `social_enable(name: String)`, `social_disable()`, `social_my_code() -> { code, expiresAt, link, qrSvg }`,
  `social_add(input: String)` (aceita código ou link), `social_answer(nodeId, accept)`, `social_remove(nodeId)`,
  `social_friends()`, `social_presence()`, `social_conversations()`, `social_messages(conv, before, limit)`,
  `social_send(conv, text)`, `social_typing(conv)`, `social_create_group(name, members)`,
  `social_invite_group(conv, nodeId)`, `social_answer_group(conv, accept)`, `social_invite_prisma(conv)`,
  `social_open_invite(link)` (abre o link pelo `opener`), `social_settings_get()` e `social_settings_set(...)` (relay,
  `showGame`, apelido, foto e tipos de aviso).
- Eventos: `app.emit("social-event", SocialEvent)`, para todas as janelas.
- Deep link `prisma-launcher://amigo/...`: chega pelo `single-instance` e pelo plugin, mostra a janela principal e
  emite `"social-open-link"` com a URL. A interface pergunta antes de mandar o pedido.
- Liga no `SessionStarted`/`SessionEnded` (`set_activity`) e no `Options.invite` do Prisma (`invite_link_arrived`).
- Configurações na tabela `settings`: `social.enabled`, `social.relay` (`""` = n0), `social.name`, `social.show_game`,
  `social.notify.<tipo>` e `social.dnd`.
- Função `ensure_notice_window(app) -> WebviewWindow` (rótulo `avisos`): transparente, sem borda, sempre no topo,
  `skip_taskbar`, `focusable(false)`, `shadow(false)`, 380×420, no canto inferior direito do monitor principal. Se o
  Tauri ainda pegar o foco, aplicar `WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW` pelo crate `windows`.
- [ ] **Step 1: Teste que falha** em `src-tauri/src/social.rs`: `parse_add_input` (código → `Add::Code`, link → `Add::Link`,
  lixo → erro). O resto é ligação, conferida no Step 4.
- [ ] **Steps 2-3:** FAIL → implementar.
- [ ] **Step 4:** `cargo test -j 2 --workspace` → PASS; `cargo build -j 2 -p prisma-launcher` (nome do pacote em
  `src-tauri/Cargo.toml`) compila.
- [ ] **Step 5: Commit** `social: comandos, eventos para todas as janelas e link do QR`.

### Task 12: Dados no front e roteamento por janela

**Files:** Create `src/social/types.ts`, `api.ts`, `events.ts`, `useSocial.ts`, `src/windows.tsx`; modify `src/main.tsx`,
`src/data/keys.ts`

**Interfaces:**
- Produces:
  - `types.ts` espelha `SocialEvent`, `Friend`, `PresenceView`, `Conversation`, `Message` e `Delivery` (camelCase)
  - `api.ts`: uma função por comando da Task 11
  - `keys.social.*`
  - `handleSocialEvent(qc, e)`, que invalida as consultas e alimenta o estado de "escrevendo"
  - `useTypers(conv): string[]`: some cada pessoa depois de 5 s sem sinal e tira a pessoa quando chega mensagem dela
  - `useSocial()`: liga o `listen("social-event")` uma vez por janela
  - `windows.tsx`: `pickRoot(label: string)` → `main` = `<App/>`, `avisos` = `<NoticeWindow/>`, `hud-voz` = `<VoiceHud/>`
    (placeholder até o 10B), e qualquer outro rótulo = `<App/>`
- [ ] **Step 1: Testes que falham (vitest):** `typing_expires_after_5s` (timers falsos); `message_clears_typer`;
  `pickRoot_by_label`; `social_event_invalidates_messages`.
- [ ] **Steps 2-4:** `npx vitest run src/social` FAIL → implementar → PASS.
- [ ] **Step 5: Commit** `social: dados no front e escolha do que montar por janela`.

### Task 13: Peças da conversa com as animações do mockup

**Files:** Create `src/social/Avatar.tsx`, `Typing.tsx`, `MessageList.tsx`, `Composer.tsx`, `InviteCard.tsx`, `social.css`

**Interfaces:**
- Produces:
  - `<Avatar id name photo? size presence?/>` (gradiente com inicial, cores derivadas do NodeId)
  - `<Typing typers={Friend[]} size="desk"|"tv"/>` (até 3 fotinhas e o texto da regra das Global Constraints)
  - `<MessageList conv size/>` (agrupa as seguidas do mesmo autor, divisor de dia e estado Enviada/Na fila/Entregue)
  - `<Composer conv onSend/>` (Enter envia e chama `social_typing`)
  - `<InviteCard msg/>` (com "Preparando convite…" e "Prisma não instalado")
- Movimento copiado do mockup (`docs/superpowers/specs/assets/2026-11-16-plano-10-social-mock.html`, classes `.row.enter`,
  `.typing`, `.tstack`, `.tdots`, `.st`, `.inv`), com os tokens de `src/ui/tokens.css` e respeitando
  `prefers-reduced-motion`. Use `motion` onde o projeto já usa, e CSS onde o mock é CSS puro.
- [ ] **Step 1: Testes que falham:** `typing_text_rules` (1, 2 e 3 nomes, e "Várias pessoas…" com 4); `consecutive_messages_group`;
  `queued_state_shows_label`; `invite_card_hides_actions_without_prisma`.
- [ ] **Steps 2-4:** FAIL → implementar → PASS.
- [ ] **Step 5: Commit** `social: conversa com escrevendo, entrada de mensagem e cartão de convite`.

### Task 14: Página Amigos no desktop

**Files:** Create `src/social/FriendList.tsx`, `Conversation.tsx`, `AddFriend.tsx`, `Requests.tsx`,
`src/desktop/friends/FriendsPage.tsx`; modify `src/desktop/TopBar.tsx` e `src/desktop/Shell.tsx`

**Interfaces:**
- Produces:
  - `<FriendList/>`: seus dados, Grupos, Online e Offline; reorganiza com FLIP (`src/ui/useMorph.ts` se servir) e dá um
    pulso em quem entra
  - `<AddFriend/>`: o código grande, a contagem até expirar, o QR e o link copiável, mais um campo para colar um código
    ou link de outra pessoa
  - `<Requests/>`: pedidos de amizade e de grupo
  - `<FriendsPage/>`: lista e conversa, como no mockup
  - Entrada "Amigos" na barra de cima, com a contagem de não lidas
  - Primeira vez: uma tela que liga o social, pede o apelido e explica o relay
- [ ] **Step 1: Testes que falham:** `friends_grouped_by_presence`; `add_friend_accepts_code_or_link` (chama
  `social_add` com o texto colado); `first_run_asks_name`; `topbar_shows_unread`.
- [ ] **Steps 2-4:** FAIL → implementar → PASS.
- [ ] **Step 5: Commit** `social: página Amigos no desktop`.

### Task 15: Avisos próprios

**Files:** Create `src/social/notify/rules.ts`, `NotificationCenter.tsx`, `NotificationCard.tsx`, `NoticeWindow.tsx`;
modify `src-tauri/src/social.rs` (decide qual janela mostra)

**Interfaces:**
- Produces:
  - `noticeFor(e: SocialEvent, ctx): Notice | null` em `rules.ts`, com
    `Notice = { kind: "message"|"request"|"online"|"playing"|"invite"|"voice"|"delivered", title, body, avatarOf, target }`.
    Devolve `null` se o tipo estiver desligado, com "Não perturbe", ou quando a conversa já está aberta e com foco.
  - `<NotificationCenter placement="desk"|"tv"|"window"/>`: no máximo 3 visíveis e o resto em fila; cada um some depois
    de 5 s; o clique abre o destino
  - Rust: `notice_target(main_focused: bool, main_visible: bool) -> Target { InApp, Window }`. Se for `Window`, chama
    `ensure_notice_window`, mostra a janela sem foco e emite `"notice"` para ela. Clicar no aviso emite
    `"notice-open"` para a `main`, que vem para a frente.
- [ ] **Step 1: Testes que falham:** `rules_respect_dnd_and_toggles`; `no_notice_for_open_conversation`;
  `center_caps_at_three` (5 avisos → 3 na tela e 2 depois); Rust `notice_target_matrix`.
- [ ] **Steps 2-4:** FAIL → implementar → PASS.
- [ ] **Step 5: Commit** `social: avisos próprios dentro do launcher e numa janela sem foco`.

### Task 16: Amigos na tela cheia

**Files:** Create `src/tv/screens/Friends.tsx`; modify `src/tv/TvApp.tsx` (aba nova e avisos no palco)

**Interfaces:**
- Consumes: `FriendList` (dados), `MessageList size="tv"`, `Typing size="tv"`, `NotificationCenter placement="tv"`, o
  teclado em `src/tv/ui/Keyboard.tsx` e o foco espacial do Plano 8.
- Produces: `<Friends/>`, com a lista à esquerda, a conversa à direita, as pílulas de resposta rápida ("Bora!",
  "Tô dentro", "Chego em 5 min", "GG", "Já volto", nas chaves de i18n), o teclado no Y, LB/RB para trocar de conversa
  e Adicionar amigo com o código grande e o QR.
- [ ] **Step 1: Testes que falham:** `quick_reply_sends` (A na pílula → `social_send`); `y_opens_keyboard`; `lb_rb_switch_conversation`.
- [ ] **Steps 2-4:** FAIL → implementar → PASS.
- [ ] **Step 5: Commit** `social: aba Amigos na tela cheia`.

### Task 17: Configurações do social e textos

**Files:** Modify `src/desktop/settings/*` e `src/tv/screens/Settings.tsx` (seção Social); `src/data/i18n/pt-BR.json` e
`en.json`

**Interfaces:**
- Produces a seção Social com:
  - apelido e foto;
  - relay: "Padrão (n0, gratuito)" ou "Próprio" com a URL, e o aviso fixo de que todos os amigos precisam usar o mesmo
    relay;
  - "Mostrar o que estou jogando";
  - avisos por tipo e "Não perturbe";
  - desligar o social.
- [ ] **Step 1: Teste que falha:** `custom_relay_requires_https_url`, `relay_warning_always_visible`.
- [ ] **Steps 2-4:** FAIL → implementar → PASS. Todas as chaves novas em `pt-BR.json`; o agente `tradutor` cria o
  `en.json`.
- [ ] **Step 5: Commit** `social: configurações e textos em português e inglês`.

### Task 18: Conferência final

- [ ] `cargo test -j 2 --workspace`, `npx tsc --noEmit` e `npx vitest run`, cada saída num arquivo, lendo só o fim.
  Tudo PASS.
- [ ] `git status`: o `package-lock.json` não pode estar no índice.
- [ ] Escrever o roteiro de teste com dois launchers (dois PCs, ou dois perfis com `--data-dir` se existir) em
  `docs/superpowers/plans/2026-11-16-plano-10-teste-manual.md`.
