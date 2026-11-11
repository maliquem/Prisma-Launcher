# Prisma Launcher — Plano 4: interface desktop e edição

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trocar a tela de exemplo do Tauri pela interface desktop da direção Telemetria:

- biblioteca em Grade e em Detalhe;
- página do jogo com conquistas e capturas;
- edição do jogo e fila de "precisa confirmar";
- jogo manual;
- configurações.

Ao fim, a autora consegue usar o launcher no dia a dia com mouse e teclado.

**Architecture:**

- **React 19 + Vite em três camadas:**
  - `src/data/`: tipos, chamadas ao Rust, cache, eventos, traduções e cores;
  - `src/desktop/`: telas;
  - `src/ui/`: peças visuais comuns (chanfro, cantoneiras, leituras em mono, skeleton).
  
  Como diz a spec, as telas nunca chamam `@tauri-apps/api` direto: só `src/data/` chama.
- **Estado:**
  - TanStack Query guarda o que vem do núcleo.
  - O evento `core-event` invalida as consultas certas.
  - O estado de tela (modo, busca, filtros, seleção) fica num `useReducer` de contexto.
  - As preferências ficam na tabela `settings`, via `get_setting` e `set_setting`.
- **Núcleo:** recebe só o que a tela precisa e ainda não existe (Task 1 e Task 2): miniatura da capa e do ícone na
  lista, visualização grande das capturas do jogador, a regra de duas cores, o diálogo de arquivo e o tamanho da
  janela.

**Tech Stack:**

- Frontend:
  - React 19, TypeScript 6, Vite 8;
  - `@tanstack/react-query` 5, `@tanstack/react-virtual` 3, `motion` 12;
  - `@fontsource/geist`, `@fontsource/jetbrains-mono`;
  - `@tauri-apps/plugin-dialog` 2;
  - testes com Vitest 3, `@testing-library/react` 16 e jsdom.
- Rust: `tauri-plugin-dialog` 2. Nenhum crate novo no `launcher-core`.

**Spec:**

- `docs/superpowers/specs/2026-11-10-prisma-launcher-design.md`, seções 3, 5, 8 e 9;
- `docs/superpowers/specs/2026-11-11-direcao-visual-telemetria.md`, inteira menos a seção 5 (tela cheia).

Onde as duas falam da mesma tela, a estrutura vem da principal e a aparência, da visual.

**Decisões da autora para este plano (2026-11-11):**

- Escopo: desktop completo mais a edição do jogo e a fila de candidatos. A tela cheia fica para o Plano 5. Instalador,
  atualização e guia passam para o Plano 6.
- Paleta: arte com só duas cores fortes também vale. A terciária vem da paleta do usuário.
- Idiomas: português do Brasil e inglês agora. A estrutura de traduções já nasce pronta para os 5 idiomas, e
  espanhol, russo e chinês simplificado entram num passo só de tradução, mais tarde.

**Fora deste plano:**

- Tela cheia e Gamepad API (Plano 5).
- Instalador, atualização assinada e guia do usuário (Plano 6).
- Arte personalizada por jogo: `game_overrides` não tem chave de capa, e criá-la é trabalho do núcleo.
- Funções novas do Prisma 0.16 (volume, energia, HDR, NVIDIA, foto e gravação da janela): ficam para uma spec da
  barra do Prisma. A barra deste plano tem só medidor, compartilhar, replay e perfil.
- How Long to Beat, tamanho no disco e notícias (spec visual, seção 8).

## Global Constraints

- **Fronteira:** só `src/data/` importa `@tauri-apps/*`. Um teste de arquitetura (Task 3) falha se outra pasta
  importar.
- **Nenhuma rede no frontend:**
  - Fontes empacotadas pelo `@fontsource`.
  - Imagens locais pelo protocolo de assets (`convertFileSrc`), com escopo restrito a
    `$LOCALAPPDATA/Prisma Launcher/media/**`. O escopo não cresce neste plano.
  - Única exceção: as capas dos candidatos de metadados, que vêm por URL. O `img-src` da CSP ganha só os hosts que os
    provedores devolvem em `cover_url`, conferidos no código dos provedores. Nada de `https:` genérico.
- **Textos:**
  - Todo texto visível passa por `t()`. Nenhuma frase solta em componente.
  - Chaves em `src/data/i18n/{pt-BR,en}.json`, com as mesmas chaves nos dois arquivos (teste na Task 3).
  - O idioma inicial vem do Windows (`navigator.language`): `pt*` vira `pt-BR` e o resto vira `en`. A escolha manual
    fica na configuração `lang`, que o núcleo já usa.
  - Leituras em mono saem em caixa alta pelo CSS (`text-transform`), não pela tradução.
- **Erros:** os comandos rejeitam com `{ code, params }`. A interface traduz pelo `code`, com a chave `error.<code>`, e
  nunca mostra `params.message` cru. Falha de uma fonte ou provedor aparece junto do item (spec principal, seção 9).
- **Cores:** os valores exatos da spec visual, seção 3: neutros dos dois modos, primária `#ff5a1f`, secundária
  `#2fb8a6`, terciária `#f2c14e`, contraste mínimo de **3:1** contra o fundo, texto sobre a cor preto ou branco, o que
  der mais contraste.
- **Formas:**
  - chanfro de **10 px** no Jogar e nas faixas grandes, de **6 px** em blocos, botões de ícone e capas;
  - linhas de 1 px;
  - sem sombra, desfoque, vidro nem brilho;
  - marquinha quadrada de **6 px** na primária nos blocos de números.
- **Animação:**
  - cores: 250 ms;
  - cantoneiras: mola de até 200 ms, escala de 0,96 a 1;
  - botão pressionado: escala 0,98;
  - capa vira arte da página por `layoutId`;
  - skeleton com brilho, nunca spinner;
  - nada de paralaxe, entrada encadeada ou número animado;
  - `prefers-reduced-motion` torna tudo instantâneo.
- **Desempenho:**
  - grade e lista virtualizadas;
  - a grade só carrega miniaturas, nunca o arquivo original;
  - com 1500 jogos falsos, rolar a grade não monta mais que as linhas visíveis mais uma margem (teste na Task 6).
- **Configurações:** chaves novas na tabela `settings`, todas com prefixo `ui.`:
  - `ui.theme`: `system`, `light` ou `dark`;
  - `ui.palette`: id da paleta pronta ou `custom`;
  - `ui.primary`, `ui.secondary`, `ui.tertiary`: `#rrggbb`;
  - `ui.neutral_tone`: `neutral`, `warm` ou `cool`;
  - `ui.color_mode`: `mine` ou `game`;
  - `ui.library_mode`: `grid` ou `detail`;
  - `ui.filters_visible`: `true` ou `false`.
  
  Valor ausente ou inválido cai no padrão, sem erro.
- **Testes:**
  - `npm test` roda o Vitest;
  - `cargo test --workspace -j 2` continua verde (o `-j 2` evita falta de memória nesta máquina);
  - nenhum teste usa a rede, o registro ou as pastas reais do usuário.
- **Commits:** em português, terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Nunca
  commitar `package-lock.json` sem querer: ele passa a ser commitado de propósito na Task 3, porque o plano adiciona
  dependências npm.

## Review Focus

1. **Biblioteca vazia ou ainda importando:** primeira abertura, sem jogos. A tela mostra skeleton durante a
   importação e, depois, um estado vazio com "Adicionar jogo" e "Atualizar biblioteca", nunca uma grade em branco.
   O teste fica na Task 6.
2. **Jogo sem arte nenhuma:** a capa gerada a partir do nome (iniciais sobre a superfície 2, com chanfro) aparece na
   grade, na lista e no topo da página. O nome longo é cortado com reticências. Teste na Task 6.
3. **Cor da arte ruim:** uma paleta extraída quase branca no tema claro ou quase preta no escuro passa pelo ajuste de
   contraste antes de virar variável de CSS. Paleta de duas cores usa a terciária do usuário. Testes na Task 4.
4. **Comando que falha ou demora:** `prisma_share_invite` leva até 30 s e pode falhar; `launch_game` pode falhar; o
   evento `launchTimedOut` chega 3 min depois. Cada caso mostra uma mensagem traduzida no lugar certo e o botão volta
   a responder. Testes nas Tasks 7 e 9.
5. **Edição que apaga valor:** limpar o nome editado volta ao nome importado (`set_override` com `null`), sem gravar
   string vazia. Comando de abertura inválido é recusado antes de chamar o núcleo. Teste na Task 9.

---

### Task 1: Núcleo — paleta de duas cores

**Files:**
- Modify: `crates/launcher-core/src/media/palette.rs`
- Modify: `crates/launcher-core/src/library/migrations.rs`, `crates/launcher-core/src/library/db.rs` (`SCHEMA_VERSION`)
- Test: os testes do próprio `palette.rs` e o teste de migração existente

**Interfaces:**
- Produces: `Palette(pub Vec<String>)`, com 2 ou 3 cores `#rrggbb`. No JSON, o array tem 2 ou 3 itens. A interface
  completa a terceira com a terciária do usuário.

- [ ] **Step 1: Testes que falham**
  - `two_strong_colors_make_a_palette`: imagem sintética com duas cores fortes de matizes a mais de 30° e o resto
    cinza devolve `Some` com 2 cores, a mais frequente primeiro.
  - `one_color_is_not_enough`: imagem com uma cor forte e o resto cinza devolve `None`.
  - `three_colors_still_three`: o caso de três cores do teste atual continua devolvendo 3.
  - `palette_json_accepts_old_rows`: `'["#a","#b","#c"]'` e `'["#a","#b"]'` desserializam.
  - Migração V3: depois de migrar, linhas com `palette = '[]'` viram `NULL`, e as outras não mudam.
- [ ] **Step 2:** Rodar `cargo test -p launcher-core palette -j 2` e ver os testes falharem.
- [ ] **Step 3: Implementar**
  - `extract` aceita `picked.len() >= 2`.
  - Migração V3: `UPDATE media SET palette = NULL WHERE palette = '[]'`. Assim, o `backfill_palettes` que já existe
    recalcula pela regra nova. `SCHEMA_VERSION` passa a 3, e o `.bak` continua sendo feito pelo `Db::open`.
  - Atualizar o comentário do módulo ("paleta de duas ou três cores").
- [ ] **Step 4:** Rodar `cargo test --workspace -j 2` e ver tudo passar.
- [ ] **Step 5:** Commit `paleta: aceita duas cores e recalcula a arte sem cor (migração V3)`.

### Task 2: Núcleo e casca — o que a tela precisa

**Files:**
- Modify: `crates/launcher-core/src/lib.rs`, `crates/launcher-core/src/media/mod.rs`
- Modify: `src-tauri/src/commands.rs`, `src-tauri/src/lib.rs`, `src-tauri/Cargo.toml`
- Modify: `src-tauri/tauri.conf.json`, `src-tauri/capabilities/default.json`
- Test: `crates/launcher-core/src/core_tests.rs`, testes de `commands.rs`

**Interfaces:**
- Produces:
  - `list_games` devolve `Vec<GameSummary>`. Em JSON: os campos de `Game` (flatten) mais
    `coverThumb: string | null` e `iconThumb: string | null`, que são caminhos absolutos das miniaturas no cache de
    mídia, já com a preferência de arte aplicada. Tudo numa consulta só, sem N+1.
  - `capture_preview(id: i64, path: String) -> String`: caminho de uma imagem de até 1920 px de largura no cache de
    mídia (`media/{game_id}/previews/`), gerada pelo `Thumbnailer` na primeira vez e reaproveitada depois. Valida o
    caminho como `open_capture`: só capturas listadas daquele jogo, com extensão aceita. Para vídeo, devolve o quadro
    que o Windows dá.
  - `parse_page` aceita também as páginas novas do `Page` do prisma-link 0.16, para a barra futura. Não muda a barra
    deste plano.
  - Plugin `dialog` registrado, com permissão só para `dialog:allow-open`.

- [ ] **Step 1: Testes que falham**
  - `list_games_carries_thumbs`: jogo com capa e ícone no cache traz os dois caminhos. Jogo sem mídia traz `null`.
    Com override `pref.art`, vale o provedor preferido.
  - `capture_preview_rejects_unlisted_path`: um caminho fora da lista dá `invalid_argument`, e o `Thumbnailer` falso
    não é chamado.
  - `capture_preview_is_cached`: duas chamadas iguais chamam o `Thumbnailer` falso uma vez só.
- [ ] **Step 2:** Rodar `cargo test --workspace -j 2` e ver os testes falharem.
- [ ] **Step 3: Implementar**
  - `GameSummary` e a consulta na camada de mídia.
  - `capture_preview` reaproveita a validação de `open_capture`, extraída para uma função comum, sem copiar o bloco.
  - Janela principal: 1280×800, mínimo de 1024×640, título "Prisma Launcher".
  - CSP: acrescentar ao `img-src` os hosts das capas de candidatos (procurar `cover_url` em `metadata/`).
- [ ] **Step 4:** Rodar `cargo test --workspace -j 2` e `cargo clippy --workspace --all-targets -j 2`, e ver tudo
  limpo.
- [ ] **Step 5:** Commit `app: miniaturas na lista, prévia de captura e diálogo de arquivo`.

### Task 3: Base do frontend — dados, eventos, traduções

**Files:**
- Delete: `src/App.css`, `src/assets/react.svg` e o conteúdo de exemplo de `src/App.tsx`
- Create: `src/data/types.ts`, `src/data/api.ts`, `src/data/events.ts`, `src/data/queries.ts`,
  `src/data/settings.ts`, `src/data/i18n/index.ts`, `src/data/i18n/pt-BR.json`, `src/data/i18n/en.json`
- Create: `src/data/format.ts` (horas, datas relativas, contagens com espaço fino de milhar)
- Create: `vitest.config.ts`, `src/test/setup.ts`, `src/test/boundary.test.ts`
- Modify: `package.json` (dependências e `"test": "vitest run"`)
- Commit: `package-lock.json`

**Interfaces:**
- Produces:
  - `types.ts`: espelho TypeScript dos tipos serializados (`GameSummary`, `GameDetail`, `SessionInfo`,
    `AchievementsView`, `Capture`, `Candidate`, `Collection`, `PrismaStatus`, `CoreEvent`, `CommandError`). Os nomes e
    os valores de enum vêm do serde do Rust (`camelCase` nos campos, `snake_case` ou `lowercase` nos enums).
  - `api.ts`: uma função por comando Tauri, mesmo nome em camelCase (`listGames`, `getGame`, `capturePreview`...),
    tipada.
  - `queries.ts`: hooks `useGames`, `useGame(id)`, `useAchievements(id)`, `useCaptures(id)`, `usePrisma`,
    `useTags`, `useCollections`, `useSetting(key, fallback)`, e mutações com invalidação.
  - `events.ts`: `startCoreEvents(queryClient)`, que mapeia cada `CoreEvent` às chaves que invalida:
    - `libraryChanged`, `refreshFinished`, `metadataUpdated` e `needsConfirmation` → `games` (e `game` do id);
    - `sessionStarted` e `sessionEnded` → `games` e `game` do id;
    - `achievementsUpdated` → `achievements` do id e `games`;
    - `capturesUpdated` → `captures` do id;
    - `prismaChanged` → `prisma`.
    
    Os eventos de importação (`importStarted`, `importFinished`, `importFailed`, `refreshStarted`) e
    `launchTimedOut` vão para um armazenamento de atividade, que a barra de status e os avisos leem.
  - `i18n`: `t(key, params?)`, `useT()`, `setLang`. A interpolação usa `{nome}`. Chave ausente mostra a própria chave
    e loga um aviso no modo dev.
  - `format.ts`: `formatPlaytime(secs)` → `"12H 04M"` ou `"45M"`; `formatRelativeDay(ts, now)` → hoje, ontem,
    `há N dias` ou a data; `formatCount(n)` → `"1 284"`.

- [ ] **Step 1: Testes que falham**
  - `events.test.ts`: cada `CoreEvent` invalida exatamente as chaves listadas acima, com um `QueryClient` espiado.
  - `i18n.test.ts`: `pt-BR.json` e `en.json` têm o mesmo conjunto de chaves; a interpolação funciona; `navigator.language`
    `pt-PT` escolhe `pt-BR`, e `de` escolhe `en`.
  - `format.test.ts`: 0 s, 59 s, 3600 s, 45 296 s; hoje, ontem e 3 dias; 1284 vira `1 284`.
  - `boundary.test.ts`: lê os arquivos de `src/` e falha se algum fora de `src/data/` importar `@tauri-apps`.
- [ ] **Step 2:** Rodar `npm test` e ver os testes falharem.
- [ ] **Step 3:** Implementar. `App.tsx` passa a ser só os providers (`QueryClientProvider`, idioma, tema) e a casca
  desktop vazia.
- [ ] **Step 4:** Rodar `npm test` e `npm run build`, e ver os dois passarem.
- [ ] **Step 5:** Commit `interface: camada data com tipos, comandos, eventos e traduções`.

### Task 4: Tema e cores

**Files:**
- Create: `src/data/color.ts`, `src/data/theme.ts`, `src/ui/tokens.css`, `src/ui/fonts.ts`
- Test: `src/data/color.test.ts`, `src/data/theme.test.ts`

**Interfaces:**
- Produces:
  - `color.ts`, todas funções puras:
    - `toOklch(hex)` e `fromOklch(l, c, h)`;
    - `contrast(hexA, hexB)`: razão WCAG;
    - `ensureContrast(hex, bg, min = 3)`: ajusta só L, mantendo matiz e croma, até `contrast >= min`, e devolve hex;
    - `textOn(hex)`: `#000000` ou `#ffffff`;
    - `shiftNeutral(hex, tone)`: desloca só o matiz dos neutros para quente ou frio, sem mudar a claridade.
  - `theme.ts`:
    - `PRESETS`: 4 paletas, sendo a primeira a padrão da spec. As outras três a implementação escolhe, cada uma
      passando no contraste dos dois modos;
    - `resolveTheme(settings, systemDark, gamePalette?)` → objeto de variáveis CSS (`--bg`, `--surface`,
      `--surface-2`, `--line`, `--text`, `--text-dim`, `--primary`, `--on-primary`, `--secondary`, `--on-secondary`,
      `--tertiary`, `--on-tertiary`). Com `gamePalette` de 2 cores, `--tertiary` vem do usuário;
    - `useThemeVars()` aplica as variáveis no `:root`;
    - `GameColorScope`, um componente que aplica as variáveis da paleta do jogo só dentro de si.
  - `tokens.css`: chanfros (`--chamfer-lg: 10px`, `--chamfer-sm: 6px`) por `clip-path`, as famílias Geist e
    JetBrains Mono, a classe `.mono` (caixa alta e espaçamento de 0,06em) e as transições de cor de 250 ms com
    `prefers-reduced-motion`.

- [ ] **Step 1: Testes que falham**
  - `ensureContrast`: `#fafafa` contra o fundo claro sobe para contraste de pelo menos 3; `#050505` contra o escuro
    também; `#808080` (croma zero) funciona nos dois; uma cor que já passa não muda.
  - O matiz se mantém (diferença menor que 1°) depois do ajuste, em cores com croma acima de 0,02.
  - `textOn('#ff5a1f')` dá o que tiver mais contraste; `textOn('#f2c14e')` dá `#000000`.
  - `resolveTheme`: valor de configuração inválido cai no padrão; paleta de 2 cores usa a terciária do usuário;
    `ui.theme = system` segue o `systemDark`.
  - Cada paleta de `PRESETS` passa por `ensureContrast` sem mudar nos dois modos (sem ajuste visível).
- [ ] **Step 2:** Rodar `npm test` e ver os testes falharem.
- [ ] **Step 3:** Implementar. As fontes entram por `@fontsource/geist/{400,500,700}.css` e
  `@fontsource/jetbrains-mono/{400,500}.css`.
- [ ] **Step 4:** Rodar `npm test` e ver tudo passar.
- [ ] **Step 5:** Commit `interface: tema, paletas e ajuste de contraste`.

### Task 5: Casca desktop — barra superior, filtros, barra de status

**Files:**
- Create: `src/desktop/Shell.tsx`, `src/desktop/TopBar.tsx`, `src/desktop/Filters.tsx`, `src/desktop/StatusBar.tsx`
- Create: `src/desktop/library.ts` (estado e funções puras) e `src/desktop/LibraryContext.tsx`
- Create: `src/ui/Corners.tsx`, `src/ui/Chamfer.tsx`, `src/ui/Skeleton.tsx`, `src/ui/Readout.tsx`, `src/ui/Toast.tsx`
- Test: `src/desktop/library.test.ts`, `src/desktop/Shell.test.tsx`

**Interfaces:**
- Produces:
  - `library.ts`:
    - `LibraryState`: `mode`, `search`, `sort` (`name | last_played | playtime`, com direção), `filters` (fonte,
      instalados, favoritos, tags, coleções, `needs_confirm`), `selectedId`, `pageOpen`;
    - `visibleGames(games, state)`: aplica busca (sem acento e sem caixa), filtros e ordem. Esconde `hidden`, a não
      ser que um filtro "ocultos" esteja ativo;
    - `filterCounts(games)`: a contagem de cada linha do painel de filtros;
    - `continueGame(games)`: o jogo instalado com o `lastPlayed` mais recente, ou `null`.
  - `Corners`: as cantoneiras animadas, o sinal único de seleção e foco.
  - Barra de status:
    - `PRISMA ● CONECTADO V<versão>` ou `PRISMA ○ DESCONECTADO`, ou o botão "Conhecer o Prisma" quando
      `installed = false`;
    - `METADADOS <prontos>/<total>`, contando os que não estão em `pending`;
    - a importação em curso por fonte, com a falha de uma fonte ao lado do nome;
    - à direita, o atalho do selecionado.

- [ ] **Step 1: Testes que falham**
  - `visibleGames`: a busca `pokemon` acha `Pokémon`; filtro de fonte mais "instalados" combinados; cada ordem com
    `lastPlayed` nulo no fim; jogo oculto fica fora.
  - `continueGame`: ignora jogo não instalado e devolve `null` quando nada foi jogado.
  - `Shell.test.tsx` (com `api` falso): a tecla `/` foca a busca; o seletor `GRADE | DETALHE` grava `ui.library_mode`;
    `FILTROS` alterna `ui.filters_visible`.
- [ ] **Step 2:** Rodar `npm test` e ver os testes falharem.
- [ ] **Step 3:** Implementar. Na Grade, os filtros são uma coluna de 150 px; no Detalhe, um painel suspenso (spec
  visual, seção 4, "Filtros"). "Precisa confirmar" fica sob `ATENÇÃO`, com o ponto na terciária.
- [ ] **Step 4:** Rodar `npm test` e ver tudo passar.
- [ ] **Step 5:** Commit `interface: casca desktop com busca, filtros e barra de status`.

### Task 6: Modo Grade

**Files:**
- Create: `src/desktop/grid/GridView.tsx`, `src/desktop/grid/ContinueStrip.tsx`, `src/desktop/grid/CoverCard.tsx`
- Create: `src/ui/GeneratedCover.tsx`, `src/ui/EmptyLibrary.tsx`
- Test: `src/desktop/grid/GridView.test.tsx`

**Interfaces:**
- Consumes: `visibleGames`, `continueGame` (Task 5); `GameSummary.coverThumb` (Task 2).
- Produces: `CoverCard` com `layoutId={"art-" + id}`, para a transição até a página (Task 7).

- [ ] **Step 1: Testes que falham**
  - Com 1500 jogos falsos numa janela de 1280×800, o número de `CoverCard` montados fica abaixo de 120.
  - O número de colunas acompanha a largura, com capa de pelo menos 120 px.
  - Biblioteca vazia durante a importação mostra skeleton; vazia depois do `refreshFinished` mostra o `EmptyLibrary`
    com os dois botões.
  - Jogo sem `coverThumb` mostra o `GeneratedCover` com as iniciais.
  - Jogo não instalado tem o véu de 45% e o selo `NÃO INSTALADO`.
  - A faixa "continuar jogando" some quando `continueGame` é `null`, e o `▶ JOGAR` dela chama `launchGame`.
- [ ] **Step 2:** Rodar `npm test` e ver os testes falharem.
- [ ] **Step 3:** Implementar com `useVirtualizer` por linhas. Setas, Home e End movem a seleção; Enter abre a página;
  Ctrl+Enter joga.
- [ ] **Step 4:** Rodar `npm test` e ver tudo passar.
- [ ] **Step 5:** Commit `interface: modo Grade com faixa continuar jogando`.

### Task 7: Modo Detalhe e página do jogo

**Files:**
- Create: `src/desktop/detail/DetailView.tsx`, `src/desktop/detail/GameList.tsx`
- Create: `src/desktop/game/GamePage.tsx`, `src/desktop/game/Hero.tsx`, `src/desktop/game/ActionRow.tsx`,
  `src/desktop/game/PrismaBar.tsx`, `src/desktop/game/InviteDialog.tsx`, `src/desktop/game/StatBlocks.tsx`,
  `src/desktop/game/SessionsChart.tsx`, `src/desktop/game/About.tsx`, `src/desktop/game/DataBlock.tsx`
- Create: `src/desktop/game/sessions.ts`
- Test: `src/desktop/game/sessions.test.ts`, `src/desktop/game/GamePage.test.tsx`

**Interfaces:**
- Consumes: `useGame`, `useAchievements`, `usePrisma`; `GameColorScope` (Task 4); `layoutId` da Task 6.
- Produces:
  - `GamePage({ id, onBack? })`: o mesmo componente no Detalhe e quando aberto da Grade, onde ganha o `← VOLTAR`;
  - `sessions.ts`: `last30Days(sessions, now)` devolve 30 totais em segundos, um por dia local, com hoje por último.
    Uma sessão que atravessa a meia-noite é dividida entre os dias; uma sessão aberta conta até `now`.
  - Slots vazios `<AchievementsSection id/>` e `<CapturesSection id/>`, preenchidos na Task 8.

- [ ] **Step 1: Testes que falham**
  - `last30Days`: sessão das 23h às 1h divide em 1 h e 1 h; sessão de 40 dias atrás fica fora; sessão aberta conta
    até agora.
  - `GamePage`: o `▶ JOGAR` chama `launchGame` e fica ocupado até a resposta; uma falha mostra `error.launch_failed`
    traduzido e reabilita o botão.
  - O evento `launchTimedOut` do jogo mostra um aviso.
  - A barra do Prisma só aparece com `connected = true`, só com os botões das capacidades anunciadas.
  - O convite mostra o código e o link com botão de copiar. `prisma_failed` mostra o motivo traduzido, e o diálogo
    pode ser fechado durante a espera.
  - No modo "cor do jogo" com paleta, as variáveis valem só dentro da página. Sem paleta, aparece a leitura
    `ARTE SEM COR SUFICIENTE · USANDO SUA PALETA`.
  - Favorito alterna com `setFavorite` e atualiza a lista sem recarregar a página.
- [ ] **Step 2:** Rodar `npm test` e ver os testes falharem.
- [ ] **Step 3: Implementar**
  - A ordem dos blocos segue a spec visual, seção 4, "Modo Detalhe", itens 1 a 5.
  - O 4º bloco é conquistas (`unlocked/total` com barra na secundária) ou "adicionado em".
  - A lista do Detalhe tem 180 px, grupos `INSTALADOS` e `NÃO INSTALADOS` com contagem, ícone de 18 px (`iconThumb`,
    senão as iniciais) e virtualização.
  - A transição Grade → página usa `layoutId`. Sem capa visível, faz só um esmaecimento curto.
- [ ] **Step 4:** Rodar `npm test` e ver tudo passar.
- [ ] **Step 5:** Commit `interface: modo Detalhe e página do jogo`.

### Task 8: Conquistas e capturas na página

**Files:**
- Create: `src/desktop/game/AchievementsSection.tsx`, `src/desktop/game/AchievementsList.tsx`
- Create: `src/desktop/game/CapturesSection.tsx`, `src/desktop/game/CaptureViewer.tsx`
- Create: `src/desktop/game/achievements.ts`
- Test: `src/desktop/game/achievements.test.ts`, `src/desktop/game/Captures.test.tsx`

**Interfaces:**
- Consumes: `useAchievements`, `useCaptures`, `api.prepareCaptures`, `api.capturePreview`, `api.openCapture`.
- Produces:
  - `achievements.ts`: `orderAchievements(items)` põe as desbloqueadas primeiro, da mais recente para a mais antiga,
    e depois as bloqueadas na ordem original; `isRare(a)` é `rarity < 10`.

- [ ] **Step 1: Testes que falham**
  - `orderAchievements` e `isRare`, com raridade ausente sem contar como rara.
  - Conquista oculta e bloqueada mostra "Conquista oculta" no lugar da descrição.
  - A seção some quando `total = 0`.
  - Ao abrir a página, `prepareCaptures(id)` é chamado uma vez.
  - O filtro `TODAS | MINHAS | OFICIAIS` funciona, e o selo de cada origem aparece.
  - O vídeo mostra `▶` e a duração.
  - O visualizador pede `capturePreview` para captura do jogador e usa o arquivo do cache para a oficial. As setas
    andam entre as capturas; `ABRIR NO WINDOWS` chama `openCapture`; Esc fecha.
- [ ] **Step 2:** Rodar `npm test` e ver os testes falharem.
- [ ] **Step 3:** Implementar conforme a spec visual, seção 4, itens 6 e 7. Os ícones têm 40 px com chanfro de 6 px.
  O painel do hover também abre pelo foco do teclado. `VER TODAS` abre a lista completa com o filtro desbloqueadas e
  bloqueadas.
- [ ] **Step 4:** Rodar `npm test` e ver tudo passar.
- [ ] **Step 5:** Commit `interface: conquistas e capturas na página do jogo`.

### Task 9: Edição do jogo, "precisa confirmar" e jogo manual

**Files:**
- Create: `src/desktop/edit/EditDialog.tsx`, `src/desktop/edit/CandidatesDialog.tsx`,
  `src/desktop/edit/AddGameDialog.tsx`, `src/desktop/edit/launchSpec.ts`
- Test: `src/desktop/edit/launchSpec.test.ts`, `src/desktop/edit/Edit.test.tsx`

**Interfaces:**
- Consumes: `setOverride`, `setHidden`, `tagGame`/`untagGame`, os comandos de coleção, `metadataCandidates`,
  `chooseCandidate`, `addManualGame`, `scanFolder`; o `open` do plugin de diálogo, por `api.ts`.
- Produces:
  - `launchSpec.ts`: `parseLaunchInput({ kind, uri | path, args, workdir })` devolve o JSON de `LaunchSpec` do Rust
    (`{"kind":"uri","uri"}` ou `{"kind":"exe","path","args","workdir"}`), ou um código de erro: URI vazia, exe sem
    `.exe`, caminho relativo. Os argumentos seguem as regras de aspas do Windows.
  - As chaves de override que o núcleo aceita: `name`, `launch`, `pref.text`, `pref.art`.

- [ ] **Step 1: Testes que falham**
  - `parseLaunchInput`: URI válida; exe com argumentos entre aspas; exe relativo recusado; URI vazia recusada.
  - Limpar o nome chama `setOverride(id, 'name', null)`, nunca com `''`.
  - Comando inválido não chama o núcleo e mostra o erro no campo.
  - A preferência de provedor oferece só os provedores que o núcleo aceita (`TEXT_PROVIDERS`, `ART_PROVIDERS` em
    `lib.rs`).
  - "Precisa confirmar" lista os candidatos com capa, ano e confiança; escolher chama `chooseCandidate`, e o jogo sai
    do filtro quando chega o `metadataUpdated`.
  - Adicionar jogo: escolher um `.exe` chama `addManualGame`. Varrer uma pasta lista os executáveis com caixas
    desmarcadas, e só os marcados entram.
- [ ] **Step 2:** Rodar `npm test` e ver os testes falharem.
- [ ] **Step 3: Implementar**
  - O diálogo de edição tem nome, comando de abertura, preferência de texto e arte, tags (com autocompletar de
    `listTags`), coleções (marcar, criar, renomear, apagar), favorito e oculto.
  - "Adicionar jogo" fica na barra superior e no estado vazio.
- [ ] **Step 4:** Rodar `npm test` e ver tudo passar.
- [ ] **Step 5:** Commit `interface: edição do jogo, candidatos e jogo manual`.

### Task 10: Configurações

**Files:**
- Create: `src/desktop/settings/SettingsPage.tsx` e uma seção por arquivo: `Appearance.tsx`, `Library.tsx`,
  `Keys.tsx`, `PrismaSettings.tsx`, `General.tsx`
- Test: `src/desktop/settings/Settings.test.tsx`

**Interfaces:**
- Consumes: `useSetting`, `setSetting`, `hasCredential`, `setCredential`, `clearCredential`, `refreshLibrary`,
  `refreshAchievements`, `PRESETS`, `ensureContrast`.

- [ ] **Step 1: Testes que falham**
  - Trocar o tema, a paleta, as cores, o tom dos neutros e o modo de cor grava a chave `ui.*` certa e muda as
    variáveis na hora.
  - Uma cor personalizada que não passa no contraste mostra a versão ajustada ao lado.
  - Chaves: o campo nunca mostra o valor guardado (só "salva" ou "não salva", via `hasCredential`). Salvar chama
    `setCredential` e limpa o campo; "Remover" chama `clearCredential`.
  - As chaves vêm das constantes de `sys/credentials.rs`: `steamgriddb.key`, `igdb.client_id`,
    `igdb.client_secret`, `steam.web_api_key`. Cada uma tem o passo a passo curto, traduzido.
  - "Atualizar biblioteca" e "Atualizar conquistas" chamam os comandos; enquanto rodam, o botão mostra o progresso e
    não aceita um segundo clique.
  - Idioma grava `lang` e troca os textos sem reiniciar.
  - `tray.on_launch` alterna.
- [ ] **Step 2:** Rodar `npm test` e ver os testes falharem.
- [ ] **Step 3:** Implementar. As configurações abrem pela barra superior (ícone de engrenagem e `Ctrl+,`) no lugar
  da biblioteca, com `← VOLTAR`.
- [ ] **Step 4:** Rodar `npm test` e ver tudo passar.
- [ ] **Step 5:** Commit `interface: configurações`.

### Task 11: Roteiro manual

**Files:**
- Create: `docs/superpowers/plans/2026-11-11-plano-4-roteiro.md`

- [ ] **Step 1:** Antes de abrir o app, copiar `%APPDATA%\Prisma Launcher` inteiro para uma pasta de backup no
  scratchpad. O núcleo não tem variável para trocar a pasta de dados, e o escopo de assets é fixo, então o roteiro roda
  sobre a pasta real. A migração V3 já guarda `library.db.bak`, e o backup completo protege o resto. Depois, rodar
  `npm run tauri dev`.
- [ ] **Step 2:** Conferir e anotar numa tabela, como nos roteiros 2 e 3:
  1. abre na Grade com capas, sem tela de exemplo;
  2. alterna Grade e Detalhe, e a escolha volta ao reabrir;
  3. busca, filtros e ordem;
  4. página de um jogo Steam com conquistas e capturas;
  5. Jogar abre o jogo, a janela vai para a bandeja, e a sessão aparece ao fechar o jogo;
  6. cor do jogo em três jogos: um com 3 cores, um com 2 e um sem cor;
  7. tema claro, escuro e sistema;
  8. edição de nome e volta ao importado;
  9. fila de "precisa confirmar";
  10. jogo manual;
  11. Prisma conectado: barra, convite e replay;
  12. Prisma fechado: barra some e o rodapé mostra desconectado.
- [ ] **Step 3:** Rodar `npm test`, `npm run build` e `cargo test --workspace -j 2` uma última vez.
- [ ] **Step 4:** Commit `docs: roteiro manual do Plano 4`.
