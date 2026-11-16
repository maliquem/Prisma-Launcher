# Plano 5, parte B: tela "Editar jogo" — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Substituir o `EditDialog` por um diálogo grande com sete abas, com salvamento em transação, baixar
metadados campo a campo, ações, `.exe` companheiros, scripts e HDR por jogo.

**Architecture:** De baixo para cima. Primeiro o núcleo Rust (migração V10, valor efetivo, salvamento em lote, arte,
metadados e lançamento), depois os comandos Tauri e por fim a interface, aba por aba. Cada task fecha com os testes do
seu nível passando.

**Tech Stack:** Rust (`launcher-core`, rusqlite, wiremock, tempfile), Tauri 2, React 19 + TS, TanStack Query, `motion`.

**Spec:** `docs/superpowers/specs/2026-11-13-plano-5b-edicao-design.md`, mais
`docs/superpowers/specs/2026-11-13-edicao-jogo-requisitos.md` (lista de campos). Visual: a parte A
(`2026-11-13-plano-5-visual.md`), que **precisa estar concluída antes**. Esta parte usa `Button`, `Segmented`,
`Popover`, `Tooltip`, `DialogFrame` animado, `src/ui/fields.css` e os tokens de movimento.

## Global Constraints

- As mesmas da parte A (branch, commits, tokens, reduced motion, i18n por subagente Sonnet).
- Nada de `K:\src\Prisma` nem `K:\src\Prisma-link`. Nenhuma dependência nova de UI.
- Valor editado sempre vence e nunca é apagado por processo automático (importação, fila de metadados, tracker).
- Salvar é uma transação só; Cancelar não grava nada.
- Notas são inteiros de 0 a 100. Datas são ISO `AAAA-MM-DD`. O tempo é editado em h, min e s.
- Scripts: `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command -`, corpo pela entrada padrão; variáveis
  `PRISMA_GAME_ID`, `PRISMA_GAME_NAME`, `PRISMA_INSTALL_DIR` e `PRISMA_STAGE`; "antes de iniciar" com limite de 60 s,
  e a falha cancela o jogo.
- Testes: `cargo test -p launcher-core`, `cargo test -p prisma-launcher` e `npx vitest run` passam ao fim de cada task
  do seu nível; `npm run build` nas tasks de interface.

## Review Focus

1. **Reimportação depois de editar.** Uma nova varredura da Steam com outro `install_dir` não muda o valor editado, e
   a fila de metadados não sobrescreve descrição, gêneros e notas editados. Teste na Task 15.
2. **Erro no meio do salvamento.** Um patch com um link de URL inválida não grava nada, nem os campos válidos. Teste
   na Task 16.
3. **Companheiro com pid reaproveitado.** Na recuperação, um pid gravado cujo processo agora tem outro `exe` não é
   fechado. Teste na Task 20.
4. **HTML hostil da loja.** Uma descrição com `<script>`, `onerror` e `javascript:` aparece sem nada disso na página
   do jogo e no editor. Teste na Task 22.
5. **Cancelar com alterações.** Fechar com mudanças pergunta "Descartar alterações?"; escolher "Continuar editando"
   mantém tudo o que foi digitado. Teste na Task 22.

---

### Task 14: Migração V10 e repositórios

**Files:**
- Modify: `crates/launcher-core/src/library/migrations.rs` (V10, `SCHEMA_VERSION = 10`; a V9 é `smart_lists`, do Plano 6 D)
- Create: `crates/launcher-core/src/library/edit.rs` (repositórios de terms, links, actions, companions, scripts,
  companion_runs), registrado em `library/mod.rs`
- Modify: `crates/launcher-core/src/lib.rs` (`check_override` aceita as chaves novas da spec §5)
- Test: `crates/launcher-core/src/library/tests.rs`

**Interfaces:**
- **Plataforma (Plano 6, Parte C):** hoje a plataforma editada é o override `platform` (texto livre, sem migração),
  lido por `platform::resolve` antes da marca `recomp.json` e do IGDB. Esta task passa isso para `terms.platform`:
  migrar os overrides `platform` existentes para termos e fazer `resolve` ler o termo.
- Produces (em `library/edit.rs`):
  - `pub enum TermField { Platform, Series, AgeRating, Genres, Region, Developers, Origin, Publishers, Completion, Categories, Features }` com `as_str()` igual aos nomes da spec e `single()` (true para platform, series, age_rating, region, origin, completion).
  - `Terms::{set(conn, game_id, field, names: &[String]) -> Result<()>, get(conn, game_id, field) -> Result<Vec<String>>, suggest(conn, field) -> Result<Vec<String>>}` — `set` rejeita mais de um nome em campo `single`; remove termos órfãos.
  - `Links::{replace(conn, game_id, &[Link]), list(conn, game_id)}`, `Link { name: String, url: String }`.
  - `Actions::{replace(conn, game_id, &[Action]), list}`, `Action { id: Option<i64>, name, is_play: bool, kind: ActionKind (File|Url), tracking: Tracking (Default|Folder|Process|None), path, args, workdir }`.
  - `Companions::{replace, list}`, `Companion { path, args, close_on_exit: bool }`.
  - `Scripts::{set(conn, game_id, stage: Stage, body, run_global), get}`, `Stage { Pre, PostStart, PostExit }`.
  - `CompanionRuns::{add(conn, game_id, pid: u32, exe: &str, at), list(conn, game_id), remove(conn, game_id, pid), all(conn)}`.

- [ ] **Step 1: Testes:** `"v10 migra um banco v9 com jogos e faz backup"`, `"terms single recusa dois valores"`,
  `"terms remove órfãos"`, `"completion nasce com os sete termos"`, `"check_override aceita user_score 0..=100 e
  recusa 101 e -1"`, `"check_override recusa release_date fora de AAAA-MM-DD"`.
- [ ] **Step 2:** `cargo test -p launcher-core library` → FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `edição: migração V10 e repositórios`.

### Task 15: Valor efetivo e leitura `GameEdit`

**Files:**
- Modify: `crates/launcher-core/src/library/games.rs` (consulta de `Game` aplica overrides de `install_dir`,
  `installed`, `added_at`, `last_played`, `sort_name` e `stats.*`), `metadata/mod.rs` (`MetadataStore::text` respeita
  `description`, `release_date` e `terms.<campo>`), `lib.rs` (`Core::game_edit`)
- Create: `crates/launcher-core/src/edit/mod.rs` (tipos `GameEdit`, `FieldValue<T> { source: Option<T>, edited: Option<T> }`)
- Test: `crates/launcher-core/src/core_tests.rs`

**Interfaces:**
- Produces: `Core::game_edit(&self, id: i64) -> Result<GameEdit>`. `GameEdit` tem uma seção por aba (`general`,
  `advanced`, `media`, `links`, `install`, `actions`, `scripts`), e cada campo editável é um `FieldValue`.
  Serializa em camelCase.
- Ordem por nome usa `COALESCE(sort_name, name)`.

- [ ] **Step 1: Testes:** `"tempo editado soma só sessões depois do T"` (N=144000, T; sessão antes de T não conta;
  sessão depois soma); `"última partida editada some quando há sessão mais nova"`; `"reimportação não muda
  install_dir editado"` (Review Focus 1); `"fila de metadados não sobrescreve descrição editada"`; `"terms.genres=1 com
  lista vazia mostra gêneros vazios"`; `"installed só vale com o override presente"`.
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar (a soma fica na mesma consulta que hoje soma
  `play_sessions`). **Step 4:** PASS. **Step 5:** Commit `edição: valor efetivo e leitura da tela`.

### Task 16: Salvamento em lote

**Files:**
- Modify: `crates/launcher-core/src/edit/mod.rs` (`GameEditPatch`), `lib.rs` (`Core::save_game_edit`),
  `src-tauri/src/commands.rs` e `src-tauri/src/lib.rs` (comandos `get_game_edit`, `save_game_edit`, `list_terms`)
- Test: `core_tests.rs`, `src-tauri/src/commands.rs` (testes)

**Interfaces:**
- Produces: `Core::save_game_edit(&self, id: i64, patch: GameEditPatch) -> Result<()>`. Cada campo do patch é
  `Option<Option<T>>`: ausente não mexe, `Some(None)` volta ao original e `Some(Some(v))` grava. Listas (links,
  ações, companheiros e scripts) são substituídas inteiras quando presentes. Grava `modified_at`. Tempo e partidas
  gravam `since = clock.now()`.
- Validação: URL de link `http(s)://`, caminhos não vazios em ações e companheiros, notas de 0 a 100. Um erro
  devolve `CoreError::Invalid { field: String, message: String }` e nada é gravado.

- [ ] **Step 1: Testes:** `"patch vazio não muda nada"` (nem `modified_at`); `"Some(None) remove a
  edição"`; `"link inválido não grava nenhum campo"` (Review Focus 2); `"favorito e oculto gravam as colunas"`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar numa transação (`conn.transaction()`). **Step 4:** PASS (os dois
  crates). **Step 5:** Commit `edição: salvar tudo numa transação`.

### Task 17: Arte do usuário

**Files:**
- Modify: `crates/launcher-core/src/media/mod.rs`, `media/cache.rs`, `lib.rs` (`ART_PROVIDERS` com `user` no topo;
  `art.hidden.<kind>`), `metadata/steamgriddb.rs` (busca por tipo)
- Modify: `src-tauri/src/commands.rs` (`set_art_file`, `set_art_url`, `remove_art`, `search_art`, `art_info`,
  `open_media_folder`)
- Test: `media` (unidade) e `crates/launcher-core/tests/sgdb_igdb.rs` (busca)

**Interfaces:**
- Produces: `Core::{set_art_file(id, kind: ArtKind, path: &Path), set_art_url(id, kind, url: &str), remove_art(id, kind), search_art(id, kind) -> Vec<ArtCandidate>, art_info(path) -> (u32, u32)}`. `ArtCandidate { url, thumb_url, width, height }`. Todas refazem a miniatura (capa) e a paleta (capa e fundo).

- [ ] **Step 1: Testes:** `"arte do usuário vence pref.art"`, `"remove_art sem arte do usuário esconde a da loja"`,
  `"remove_art com arte do usuário volta à da loja"`, `"set_art_file recalcula a paleta"`, `"search_art lê a
  fixture do SteamGridDB"`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS. **Step 5:** Commit `edição: arte do usuário`.

### Task 18: Metadados novos e prévia campo a campo

**Files:**
- Modify: `metadata/store_steam.rs` (metacritic, categorias como recursos, classificação; reviews em
  `appreviews`), `metadata/igdb.rs` (plataformas, série, classificação, websites, `aggregated_rating`),
  `metadata/mod.rs` (campos `critic_score`, `critic_source`, `community_score`, `platforms`, `series`, `age_rating`,
  `features`, `links`), `metadata/queue.rs` (grava os novos campos)
- Modify: `lib.rs` (`Core::fetch_metadata_preview`), `src-tauri/src/commands.rs`
- Test: `crates/launcher-core/tests/steam.rs`, `tests/sgdb_igdb.rs`, fixtures novas em `tests/fixtures/`

**Interfaces:**
- Produces: `Core::fetch_metadata_preview(id, sources: &[Source]) -> Result<MetadataPreview>`, com
  `Source { Steam, SteamGridDb, Igdb }` e `MetadataPreview { rows: Vec<PreviewRow>, needs_candidate: Vec<Source> }`.
  Cada `PreviewRow` tem `field`, `current`, `incoming`, `source` e `checked` (marcado se o atual está vazio e não há
  edição). Não grava nada.

- [ ] **Step 1: Testes:** `"community_score = round(100*pos/total)"` (fixture com 1234/1500 → 82);
  `"community_score vazio com menos de 10 avaliações"`; `"critic vem do metacritic na Steam e do IGDB fora dela"`
  (com `critic_source`); `"prévia marca só campos vazios e não editados"`; `"fonte sem candidato confirmado vai para
  needs_candidate"`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS. **Step 5:** Commit `edição: notas, novos campos e
  prévia de metadados`.

### Task 19: Ações e rastreio por processo

**Files:**
- Modify: `crates/launcher-core/src/launch/tracker.rs` (`Track` enum), `launch/command.rs`, `lib.rs`
  (`Core::launch_game(id, action: Option<ActionRef>)`), `src-tauri/src/commands.rs` (`launch_game` com
  `action`, `list_play_actions`)
- Test: `tracker.rs` (testes com `FakeProcesses`), `core_tests.rs`

**Interfaces:**
- Produces: `enum Track { Folder(PathBuf), ExeName(String), None }`; `Tracker::watch(&game, track: Track)`.
  `ActionRef { Integration, Id(i64) }`. `Core::play_actions(id) -> Vec<PlayAction { action: ActionRef, name }>`; sem
  `action`, `launch_game` usa `actions.last`, senão a primeira. Gravar `actions.last` a cada lançamento.

- [ ] **Step 1: Testes:** `"Track::ExeName acha o processo pelo nome em qualquer pasta"`, `"Track::None não abre
  sessão"`, `"Folder mantém o comportamento de hoje"` (os testes atuais continuam), `"sem include_integration a ação
  da loja some da lista"`, `"actions.last vira o padrão"`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS. **Step 5:** Commit `edição: ações e rastreio por
  processo`.

### Task 20: Scripts, companheiros e HDR no lançamento

**Files:**
- Create: `crates/launcher-core/src/launch/scripts.rs` (executor com trait para teste), `launch/companions.rs`
- Modify: `lib.rs` (sequência da spec §9 em `Core::launch_game`; fechamento ao fim da sessão e na recuperação),
  `launch/tracker.rs` (gancho em `SessionEnded`), `prisma.rs` (`hdr` em `GameStarted` com `#[serde(default)]`),
  `src-tauri/src/commands.rs` (`launch_game` em `spawn_blocking`; `test_script`), `library/settings.rs` (chaves
  `scripts.global.*`)
- Test: `core_tests.rs`, `prisma.rs` (serialização)

**Interfaces:**
- Produces: `trait ScriptRunner { fn run(&self, body: &str, env: &[(String, String)], timeout: Duration) -> ScriptRun }`, `ScriptRun { code: Option<i32>, output: String, timed_out: bool }` (saída truncada em 64 KB). `PowerShellRunner` real e `FakeScriptRunner` nos testes. `trait ProcessKiller { fn exe_of(pid) -> Option<String>; fn kill_tree(pid) }` (`taskkill /T /PID`).
- `Core::test_script(id, stage, body) -> ScriptRun`.

- [ ] **Step 1: Testes:** `"ordem: global pre, jogo pre, companheiros, ação, post_start"` (gravando chamadas nos
  fakes); `"pre com código 1 cancela o lançamento e devolve a saída"`; `"pre além de 60 s cancela"`; `"run_global
  desmarcado pula o global"`; `"fim de sessão roda post_exit e fecha só os companheiros marcados"`; `"recuperação
  fecha companheiro com o mesmo exe e não fecha pid com exe diferente"` (Review Focus 3); `"GameStarted serializa hdr
  e desserializa sem o campo"`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS (os dois crates). **Step 5:** Commit `edição:
  scripts, companheiros e HDR ao jogar`.

### Task 21: Camada de dados do frontend

**Files:**
- Modify: `src/data/types.ts` (`GameEdit`, `GameEditPatch`, `FieldValue<T>`, `MetadataPreview`, `ArtCandidate`,
  `PlayAction`, `ScriptRun`), `src/data/api.ts` (wrappers dos comandos das Tasks 16 a 20), `src/data/queries.ts`
  (`useGameEdit`, `useSaveGameEdit`, `useTerms`, `useMetadataPreview`, `useArtSearch`, `usePlayActions`)
- Test: `src/data/queries.test.ts` (crie se não existir)

- [ ] **Step 1: Teste** `"useSaveGameEdit invalida jogo, lista e edição"` (mock de `invoke`).
- [ ] **Step 2:** FAIL. **Step 3:** Implementar espelhando os tipos Rust (camelCase). **Step 4:** PASS.
- [ ] **Step 5:** Commit `edição: tipos e consultas do frontend`.

### Task 22: Diálogo com abas, rascunho e aba Geral

**Files:**
- Create: `src/desktop/edit/game/GameEditDialog.tsx` (diálogo, abas, barra de baixo, rascunho), `useEditDraft.ts`
  (estado do rascunho e o patch), `TermPicker.tsx` (lista com "+"), `ScoreField.tsx`, `DescriptionEditor.tsx`,
  `sanitize.ts` (+ testes), `tabs/General.tsx`, `game-edit.css`
- Delete: `src/desktop/edit/EditDialog.tsx` (as funções úteis, como `LaunchForm`, `TagsField` e `CollectionsField`,
  vão para arquivos próprios em `src/desktop/edit/game/`)
- Modify: `src/desktop/LibraryContext.tsx` (`editGame` abre o novo diálogo), i18n

**Interfaces:**
- Produces: `useEditDraft(edit: GameEdit) -> { draft, set<K>(path, value), reset(path), dirty: boolean, errors: Record<TabId, string[]>, toPatch(): GameEditPatch }`. `sanitizeHtml(html: string): string` (lista de permissões da spec §8). `TabId = "general" | "advanced" | "media" | "links" | "install" | "actions" | "scripts"`.

- [ ] **Step 1: Testes:** `sanitizeHtml` remove `<script>`, atributos `on*`, `href="javascript:"` e `img` sem https,
  e mantém `p`/`b`/`ul`/`a[href^=http]` (Review Focus 4); `useEditDraft` produz patch só com os campos mudados e
  `null` para "Voltar ao original"; diálogo: `"fechar com alterações pergunta e Continuar editando mantém o texto"`
  (Review Focus 5); `"Salvar com erro vai para a primeira aba com erro"`; `TermPicker`: `"+ cria e seleciona"`,
  `"lista de um valor troca em vez de somar"`; `DescriptionEditor`: `"alternar HTML ↔ Formatado preserva o
  conteúdo"`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar o visual da spec §10 com os componentes da parte A. A página do jogo
  passa a mostrar a descrição por `sanitizeHtml`. **Step 4:** PASS e `npm run build`. **Step 5:** Commit `edição:
  diálogo com abas e aba Geral`.

### Task 23: Abas Avançado e Instalação

**Files:**
- Create: `tabs/Advanced.tsx` (tempo em h/min/s, partidas, datas, versão, manual, oculto, favorito, HDR, adicionado,
  modificado, notas, IDs, biblioteca, fontes preferidas), `tabs/Install.tsx` (pasta, instalado + substituir,
  tamanho com "Calcular")
- Modify: `src-tauri/src/commands.rs` + `lib.rs` (`measure_install_size` em thread, cancelável), i18n

- [ ] **Step 1: Testes:** `"3 h 5 min 7 s vira 11107 s no patch"`; `"0 mostra Não jogado"`; `"desmarcar Substituir
  remove o override installed"`; `measure_install_size` com `tempfile` (`"soma os arquivos de subpastas"`).
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS. **Step 5:** Commit `edição: abas Avançado e
  Instalação`.

### Task 24: Abas Mídia e Links

**Files:**
- Create: `tabs/Media.tsx` (ícone, capa e fundo, com prévia, resolução em vermelho abaixo da esperada, botões de
  arquivo, URL, remover e buscar; abrir pasta), `ArtSearch.tsx` (grade de candidatos do SteamGridDB), `tabs/Links.tsx`
  (adicionar, subir, descer e remover, com animação de `layout`)

- [ ] **Step 1: Testes:** `"ícone 256x256 mostra a resolução em vermelho; 512x512 não"`; `"subir troca a ordem no
  rascunho"`; `"remover link sai do patch"`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. A arte é aplicada na hora pelos comandos da Task 17 (não espera o
  Salvar), e a tela avisa isso no topo da aba. *(Os arquivos de arte não cabem no rascunho; desfazer é "Voltar ao
  original".)* **Step 4:** PASS. **Step 5:** Commit `edição: abas Mídia e Links`.

### Task 25: Abas Ações e Scripts, configurações de scripts globais e Jogar com menu

**Files:**
- Create: `tabs/Actions.tsx` (incluir ações da integração, lista de ações, companheiros com "fechar ao sair" e o aviso
  quando o rastreio é Nenhum), `tabs/Scripts.tsx` (três áreas, script global, "Testar script" com a saída num painel),
  `HelpPopover.tsx`, `src/desktop/settings/Scripts.tsx`
- Modify: `src/desktop/game/ActionRow.tsx` (Jogar com menu quando houver mais de uma ação; "Preparando…" durante o
  script), `SettingsPage.tsx`, i18n

- [ ] **Step 1: Testes:** `"duas ações de jogar abrem o menu; uma joga direto"`; `"Testar script mostra código e
  saída"`; `"erro do pre aparece no toast"`; `"rastreio Nenhum mostra o aviso ao lado de fechar ao sair"`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS. **Step 5:** Commit `edição: ações, scripts e Jogar
  com menu`.

### Task 26: Baixar metadados

**Files:**
- Create: `src/desktop/edit/game/MetadataDownload.tsx` (fontes, tabela atual × novo com caixa por linha, Aplicar)
- Modify: `GameEditDialog.tsx` (botão na barra), `CandidatesDialog.tsx` (pode ser aberto a partir daqui)

- [ ] **Step 1: Testes:** `"Aplicar leva só as linhas marcadas para o rascunho"`, `"nada é gravado antes do Salvar"`
  (sem chamada a `save_game_edit`), `"fonte sem candidato abre a escolha de candidatos"`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS. **Step 5:** Commit `edição: baixar metadados campo
  a campo`.

### Task 27: Página do jogo com os campos novos e fechamento

**Files:**
- Modify: `src/desktop/game/DataBlock.tsx`, `About.tsx`, `ActionRow.tsx` (botão Manual), `GamePage.tsx` (chips de
  links), `src/desktop/library.ts` (ordem por nome usa o nome de ordenação já vindo do núcleo)
- Test: `GamePage.test.tsx`

- [ ] **Step 1: Testes:** `"Dados mostram plataforma, série, conclusão e as três notas com a fonte da crítica"`,
  `"links viram chips"`, `"manual mostra o botão"`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar a spec §11. **Step 4:** PASS em tudo (`cargo test` nos dois crates,
  `npx vitest run`, `npm run build`), com o subagente Haiku devolvendo só os erros.
- [ ] **Step 5:** Teste manual com a autora: editar um jogo da Steam inteiro, baixar metadados, criar uma ação extra,
  um companheiro marcado para fechar e um script "antes" que falha; jogar; reimportar a biblioteca e conferir que nada
  editado voltou. Commit `edição: campos novos na página do jogo`.
