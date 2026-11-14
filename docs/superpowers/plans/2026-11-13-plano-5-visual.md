# Plano 5: redesenho visual "Noite editorial" — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Parte A de duas.** A parte B, a tela "Editar jogo", está em `2026-11-13-plano-5b-edicao.md` e começa depois da
Task 15 desta.

**Goal:** Trocar a aparência do launcher inteiro pela direção C · Noite editorial, com movimento em praticamente tudo,
sem mudar dados, núcleo Rust nem o sistema de cores.

**Architecture:** De baixo para cima: primeiro os tokens (cores, raios, tipos e movimento), depois os componentes base
(`Button`, `Segmented`, `Popover`, diálogo, toast e tooltip) e por fim cada tela. Cada task deixa o app compilando,
com os testes passando e dá para olhar.

**Tech Stack:** Tauri 2, React 19, TypeScript, CSS puro, `motion` 12 (`motion/react`), Vitest + Testing Library,
`@fontsource`.

**Spec:** `docs/superpowers/specs/2026-11-13-plano-5-visual-design.md`. Mock de referência:
`docs/superpowers/specs/assets/2026-11-13-plano-5-mock.html`, aba C (tecla 3); o CSS `.d-c` dá espaçamentos e
proporções.

## Global Constraints

- Base: branch `plano-4-interface`. Não fazer push nem merge. Commits em português, sem linha de atribuição.
- Nenhuma mudança em `crates/`, `src-tauri/`, comandos Tauri ou tipos de `src/data/types.ts`. A exceção é a Task 13
  (paleta e migração V7).
- Dependência nova permitida: só `@fontsource/sora`. Nenhuma biblioteca de UI.
- Toda duração e toda curva em CSS vêm de token: `--duration-stagger 40ms`, `--duration-micro 80ms`,
  `--duration-quick 150ms`, `--duration-fast 250ms`, `--duration-medium 350ms`, `--duration-slow 400ms`,
  `--duration-very-slow 500ms`; `--ease-smooth-out cubic-bezier(0.22, 1, 0.36, 1)`, `--ease-in-out ease-in-out`,
  `--ease-out ease-out`, `--ease-linear linear`, `--ease-bounce cubic-bezier(0.34, 1.36, 0.64, 1)`.
- Fechar é mais rápido que abrir (menu e diálogo: 250 → 150ms; painel: 400 → 350ms); fechar não tem atraso nem quique.
- Hover entra em 250ms e sai em 350ms. Stagger de 40ms, no máximo 7 itens escalonados.
- Animar só `transform`, `opacity` e `filter` (a barra de progresso usa `scaleX`, e as barras do gráfico usam `scaleY`).
- Reduced motion: `MotionConfig reducedMotion="user"` e todas as durações viram 0 no CSS.
- Raios: `--radius-pill 999px`, `--radius-sm 4px`, `--radius-xs 3px`. Sem sombras, salvo diálogos e menus suspensos.
- Textos novos de interface entram em `src/data/i18n/pt-BR.json` e `en.json`; as traduções vão para subagente Sonnet
  (CLAUDE.md global).
- Testes: `npx vitest run` (tudo) e `npm run build` (tsc + vite) passam ao fim de cada task.

## Review Focus

1. **Cliques rápidos durante a animação.** Trocar de jogo três vezes seguidas no modo Detalhe mostra o último jogo
   clicado, sem página antiga presa nem duas páginas sobrepostas. Teste na Task 9.
2. **Reduced motion ligado.** Nada se move: nem o stagger, nem o layoutId, nem os números e anéis; os valores aparecem
   já no estado final. Teste na Task 1 (CSS) e na Task 10 (`AnimatedNumber`).
3. **Grade com 1000 jogos.** Só a primeira tela escalona; capas que entram pela rolagem aparecem sem atraso. Teste na
   Task 7.
4. **Jogo sem arte.** Sem background, sem capa e sem logo, o hero usa `GeneratedCover` e o título em texto, e o
   layoutId não quebra. Teste na Task 9.
5. **Filtros mexidos à mão.** Ligar "Instalados" com "Favoritos" ativos faz o menu do topo voltar para Biblioteca; a
   ordem trocada à mão tira o Recentes. Teste na Task 5.

---

### Task 1: Tokens de raio, tipo e movimento; teste de transições reescrito

**Files:**
- Modify: `src/ui/tokens.css`, `src/ui/fonts.ts`, `package.json`
- Test: `src/test/transitions.test.ts` (reescrito)

**Interfaces:**
- Produces: as variáveis CSS das Global Constraints, mais `--font-display: "Sora", var(--font-sans)`, `--radius-*`;
  `--transition-color: var(--duration-fast)`; a regra global `:where(body *) { transition: var(--tx-color); }` continua.
  Os tokens `--chamfer-*` ficam até a Task 3 (que os remove).

- [ ] **Step 1: Reescrever o teste.** Casos:
  - `"tokens de movimento existem com os valores da spec"`: `tokens.css` contém cada par nome/valor das Global
    Constraints (regex por linha, por exemplo `/--duration-fast:\s*250ms/`).
  - `"a troca de cor vale para toda a interface, com especificidade zero"`: mantém as duas asserções de hoje sobre
    `:where(body *)` e `--tx-color`, e `--transition-color: var(--duration-fast)`.
  - `"nenhuma duração ou curva literal em transition/animation"`: para cada `transition:`/`transition-duration:`/
    `animation:` em `src/**/*.css` (fora de `tokens.css`), falha se houver `\d+m?s` ou `cubic-bezier(` ou as
    palavras `ease`, `ease-in`, `ease-out`, `linear` soltas fora de `var(...)`. A mensagem lista arquivo e valor.
  - `"reduced motion zera todas as durações"`: dentro de `@media (prefers-reduced-motion: reduce)`, cada
    `--duration-*` é `0ms`.
- [ ] **Step 2:** `npx vitest run src/test/transitions.test.ts` → FAIL (tokens ausentes e literais nos CSS de hoje).
- [ ] **Step 3:** Acrescentar os tokens em `tokens.css` e trocar os literais de todos os CSS por tokens, sem mudar o
  efeito: 80ms → `--duration-micro`; 250ms → `--duration-fast`; 1.4s do skeleton → manter como
  `--skeleton-period: 1.4s` declarado em `tokens.css` (não é uma duração de transição).
- [ ] **Step 4:** `npm i @fontsource/sora` e, em `fonts.ts`, importar `@fontsource/sora/200.css`, `300.css`, `600.css` e
  `@fontsource/geist/600.css`.
- [ ] **Step 5:** `npx vitest run` e `npm run build` → PASS.
- [ ] **Step 6:** Commit `visual: tokens de movimento, raio e fonte de títulos`.

### Task 2: Neutros novos

**Files:**
- Modify: `src/data/theme.ts:47-64` (`DARK_NEUTRALS`, `LIGHT_NEUTRALS`; `Neutrals` ganha `text2`), `src/ui/tokens.css`
  (valores iniciais iguais e `--text-2`)
- Test: o teste de tema existente (procure `theme.test.ts`); se não houver, `src/data/theme.test.ts`

**Interfaces:**
- Produces: a variável CSS `--text-2`, gravada por `resolveTheme` como as outras.

- [ ] **Step 1: Teste** `"neutros da spec 5"`: `DARK_NEUTRALS` é `{bg:"#0c131b", surface:"#121b25", surface2:"#16202b",
  line:"#1c2733", text:"#e6eaf0", text2:"#aeb8c5", textDim:"#748194"}` e `LIGHT_NEUTRALS` é `{bg:"#f1f3f6",
  surface:"#ffffff", surface2:"#e6eaf0", line:"#d5dbe3", text:"#0f1720", text2:"#3d4856", textDim:"#66717f"}`;
  `resolveTheme(...)` com tom `"neutral"` grava `--text-2`. Os testes de contraste de hoje continuam (ajuste 3:1).
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar; o deslocamento de tom (`warm`/`cool`) continua igual.
- [ ] **Step 4:** `npx vitest run` → PASS. **Step 5:** Commit `visual: neutros azul-noite`.

### Task 3: `Button` e retirada de chanfros, cantoneiras e Readout

**Files:**
- Create: `src/ui/Button.tsx`, `src/ui/Button.test.tsx`, `src/ui/button.css`
- Delete: `src/ui/Chamfer.tsx`, `src/ui/Corners.tsx`, `src/ui/Readout.tsx` e as regras `.chamfer-*`, `.corners`,
  `.corner-button` de `components.css`; tokens `--chamfer-*`
- Modify: os 20 arquivos que importam esses componentes (lista: `grep -rln "CornerButton\|Corners\|Chamfer\|Readout" src`)

**Interfaces:**
- Produces: `Button(props: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "solid" | "outline" | "ghost" | "icon"; size?: "md" | "sm" })`, com `type="button"` por padrão, classe `btn btn-<variant>`;
  `isKeyboardFocus` sai (o foco é por `:focus-visible`).
- O substituto de `Readout` é o elemento com a classe `.label` (Geist 12px, `--text-dim`), e de `SectionTitle` em mono
  continua `SectionTitle`.

- [ ] **Step 1: Testes** `"variante padrão é solid e type=button"`, `"variant=icon exige aria-label"` (console.error
  ou asserção em dev quando falta), `"repasse de onClick e disabled"`.
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar o `Button` e o CSS: pílula; `solid` com `--primary` e
  `--on-primary`; `outline` com borda de 1px `--line`; `icon` redondo de 40px; `:active` com `scale(0.97)` em
  `--duration-quick`; hover do `solid` com `filter: brightness(1.08)` (entra em `--duration-fast`, sai em
  `--duration-medium`); foco com contorno de 2px na primária e afastamento de 3px.
- [ ] **Step 4:** Trocar os usos, apagar os componentes antigos e atualizar os testes que procuravam `corner-button`
  ou `chamfer`.
- [ ] **Step 5:** `npx vitest run`, `npm run build` e `grep -rn "chamfer\|corner-button\|Corners\|Readout" src` sem
  resultado → PASS. **Step 6:** Commit `visual: botão em pílula; saem chanfros e cantoneiras`.

### Task 4: Componentes de movimento base

**Files:**
- Create: `src/ui/Segmented.tsx`, `src/ui/Popover.tsx`, `src/ui/Tooltip.tsx`, `src/ui/motion.ts`, testes ao lado
- Modify: `src/desktop/edit/DialogFrame.tsx`, `src/ui/Toast.tsx`, `src/ui/components.css`

**Interfaces:**
- Produces:
  - `src/ui/motion.ts`: `export const DUR = { stagger: 0.04, micro: 0.08, quick: 0.15, fast: 0.25, medium: 0.35, slow: 0.4, verySlow: 0.5 }`, `export const EASE_SMOOTH = [0.22, 1, 0.36, 1] as const`, `export const EASE_BOUNCE = [0.34, 1.36, 0.64, 1] as const` — os mesmos valores dos tokens, para `motion/react`.
  - `Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: ReactNode }[]; onChange(v: T): void; label: string })` — `role="radiogroup"`, indicador em pílula que desliza (`layoutId` próprio por instância via `useId`).
  - `Popover({ open, onClose, anchorRef, children, placement?: "bottom-start" | "bottom-end" })` — `AnimatePresence`, entra com escala 0.97 + opacidade em `DUR.fast`, sai com 0.99 em `DUR.quick`; fecha com Esc e clique fora; o foco volta para o âncora.
  - `Tooltip({ content, children })` — aparece depois de `DUR.micro`, escala 0.98, `DUR.quick`; também no foco.
  - `DialogFrame` (mesma API de hoje) ganha a entrada com escala 0.96 em `DUR.fast` e a saída em `DUR.quick`, com o fundo por opacidade; cabeçalho em Geist 600 e o X como `Button variant="icon"`.
  - Toasts entram de baixo com 8px em `DUR.fast`, saem em `DUR.medium` e se empilham (`layout`).
- [ ] **Step 1: Testes:** `Segmented` — `"marca o item atual com aria-checked"`, `"setas mudam o valor"`; `Popover` —
  `"Esc e clique fora fecham"`, `"o foco volta ao âncora"`; `Tooltip` — `"não aparece antes de 80ms"` (fake timers),
  `"aparece no foco"`; `DialogFrame` — os testes de hoje continuam.
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar. **Step 4:** `npx vitest run` → PASS.
- [ ] **Step 5:** Commit `visual: segmentado, popover, tooltip, diálogo e toast animados`.

### Task 5: Barra superior com navegação derivada

**Files:**
- Modify: `src/desktop/TopBar.tsx`, `src/desktop/shell.css`, `src/desktop/library.ts`, `src/data/i18n/*.json`
- Test: `src/desktop/library.test.ts` (crie se não existir) e `src/desktop/Shell.test.tsx`

**Interfaces:**
- Produces em `library.ts`:
  - `export type NavItem = "library" | "recent" | "favorites"`
  - `export function activeNav(state: LibraryState, savedSort: Sort): NavItem | null` — `"favorites"` se o único filtro ativo for `favorites` (e a busca vazia); `"recent"` se não houver filtro e a ordem for `{last_played, desc}`; senão `"library"`.
  - `export function navTarget(item: NavItem, savedSort: Sort): { filters: Filters; sort: Sort }` — Biblioteca: filtros vazios e `savedSort`; Recentes: filtros vazios e `{last_played, desc}`; Favoritos: só `favorites` e a ordem atual.
- Consumes: `Segmented` e `Button` (Tasks 3 e 4); `LibraryApi.setSort`, `clearFilters`, `toggleFlag`.
- Nota: quando `savedSort` já é `{last_played, desc}`, Biblioteca e Recentes coincidem; `activeNav` devolve
  `"library"` nesse caso.

- [ ] **Step 1: Testes** de `activeNav`: os casos de cima, mais os da Review Focus 5 (`favorites + installed` →
  `"library"`; ordem `name asc` sem filtro → `"library"`). E em `Shell.test.tsx`: `"configurações abertas: nenhum item
  do menu marcado"`, `"/ foca a busca"` (já existe; continua).
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar as funções e a `TopBar` da spec 6: marca, menu com sublinhado
  deslizante (`layoutId`), a busca como ícone que expande para pílula (largura por `transform: scaleX` num fundo +
  `opacity` do campo; o campo fica no DOM para `/` funcionar), `Segmented` Grade | Detalhe e o botão de configurações.
  A contagem e a ordem saem da barra (vão para a Task 6).
- [ ] **Step 4:** Textos novos `nav.library`, `nav.recent`, `nav.favorites` em pt-BR e en (Sonnet). `npx vitest run` →
  PASS. **Step 5:** Commit `visual: barra superior com menu Biblioteca, Recentes e Favoritos`.

### Task 6: Fileira de chips, painel de filtros e ordem

**Files:**
- Create: `src/desktop/LibraryHeader.tsx` (título, contagem, chips, chip Filtros, chip Ordem)
- Modify: `src/desktop/Filters.tsx` (um modo só), `src/desktop/LibraryContext.tsx` (sai `FILTERS_VISIBLE_KEY`,
  `filtersOpen` vira só da sessão), `src/desktop/Shell.tsx`, `shell.css`, `src/desktop/settings/Library.tsx` (sai a opção de esconder filtros), i18n
- Test: `src/desktop/Shell.test.tsx`, `src/desktop/settings/Settings.test.tsx`

**Interfaces:**
- Consumes: `Popover`, `Button`; `SORTS` (exportar de `TopBar.tsx` para `library.ts` como `export const SORTS: Sort[]`).
- Produces: `LibraryHeader()` sem props, usado no topo da Grade e acima da lista do Detalhe.
- `Filters` perde a prop `variant` e sempre renderiza dentro do `Popover`.

- [ ] **Step 1: Testes:** `"chip Instalados liga o filtro e fica marcado"`, `"Precisa confirmar só aparece com
  counts.needsConfirm > 0"`, `"chip Ordem abre as seis ordens e aplica a escolhida"`, `"Filtros abre o painel com
  fonte, tags e coleções"`; nas configurações, `"não há opção de esconder a coluna de filtros"`.
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar (spec 6, "Filtros"). Os chips ativos têm borda na cor do
  texto; a troca é por cor em `--duration-fast`. **Step 4:** `npx vitest run` e `npm run build` → PASS.
- [ ] **Step 5:** Commit `visual: filtros em chips e painel; ordem em menu`.

### Task 7: Grade e destaque "Continuar jogando"

**Files:**
- Modify: `src/desktop/grid/GridView.tsx`, `ContinueStrip.tsx` (vira o destaque de 300px), `CoverCard.tsx`,
  `layout.ts`, `grid.css`
- Test: `src/desktop/grid/GridView.test.tsx`, `CoverCard.test.tsx`, `layout.test.ts` (se existir; senão crie)

**Interfaces:**
- Produces em `layout.ts`: `GAP_X = 20`, `GAP_Y = 28`, `PAD = 40` (laterais, como a barra), `MIN_COVER = 120`; `gridLayout` usa `GAP_X` e `GAP_Y` separados.
- `CoverCard` ganha a prop `enterIndex: number | null` — o índice de entrada escalonada (`null` = sem animação de entrada).
- Consumes: `Button`, `DUR`, `EASE_SMOOTH`.

- [ ] **Step 1: Testes:** `gridLayout` com os novos gaps; `"só a primeira tela escalona"`: na primeira renderização,
  os cards visíveis recebem `enterIndex` de 0 a 6 e os seguintes `enterIndex` 6 (teto); depois de rolar, os cards novos
  recebem `null` (Review Focus 3); `CoverCard`: `"instalado mostra o ponto na secundária e não há tarja"`, `"não
  instalado mantém o véu"`; `ContinueStrip`: `"some sem jogo"` (já existe), `"mostra Jogar e Detalhes"`.
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar conforme a spec 6 ("Biblioteca"): capa com raio de 4px;
  contorno de seleção de 2px afastado 3px (escala 0.98 → 1 em `--duration-fast`); reflexo diagonal no hover (pseudo
  elemento com `transform: translateX` em 700ms, declarado como `--duration-sheen: 700ms` em `tokens.css`); a capa não
  sobe. Destaque com o texto à esquerda e a arte mascarada à direita (`mask-image` da spec 4, "Arte").
- [ ] **Step 4:** `npx vitest run` → PASS. Abrir o app com uma biblioteca grande e rolar rápido; não pode haver queda
  visível de quadros. **Step 5:** Commit `visual: grade e destaque Continuar jogando`.

### Task 8: Lista do modo Detalhe

**Files:**
- Modify: `src/desktop/detail/DetailView.tsx`, `GameList.tsx`, `shell.css`
- Test: `src/desktop/detail/DetailView.test.tsx`

- [ ] **Step 1: Teste** `"a linha selecionada tem aria-selected e o marcador"`; os testes de hoje continuam.
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Linhas de 40px; seleção com barra de 2px na primária que desliza entre as
  linhas (`layoutId` dentro da lista virtualizada; se a linha selecionada sair da janela virtual, o marcador some sem
  animar); grupos com rótulo mono e linha. **Step 4:** PASS. **Step 5:** Commit `visual: lista do modo Detalhe`.

### Task 9: Hero, ação e transição para a página

**Files:**
- Modify: `src/desktop/game/Hero.tsx`, `ActionRow.tsx`, `PrismaBar.tsx`, `GamePage.tsx`, `game.css`,
  `src/desktop/grid/CoverCard.tsx` (o `layoutId` passa para o quadro)
- Test: `src/desktop/game/GamePage.test.tsx`

**Interfaces:**
- `layoutId` continua `"art-" + game.id`, agora no quadro da arte (capa na grade ↔ área direita do hero).
- `Hero` escolhe a imagem: `art.background` → `art.cover` → `GeneratedCover`; o título: `art.logo` (altura máxima de
  96px) → texto em `--font-display` 200.
- Logo da SteamGridDB (item que saiu do Plano 4): o núcleo já baixa o logo (`steamgriddb.rs`, `/logos/game/{id}`;
  `ALL_ART` em `queue.rs`) e ele chega em `game.art.logo` (`ArtFile`, via `assetUrl`). Nada muda no núcleo; esta task
  é a primeira a ler `art.logo` na interface.
- `ActionRow`: o botão Jogar troca o texto entre `play`, `opening` e `playing` (as chaves de i18n que já existem ou
  novas) com troca de texto de 4px em `--duration-quick`.

- [ ] **Step 1: Testes:** `"sem background usa a capa; sem capa usa GeneratedCover"`, `"com logo mostra a imagem e
  esconde o título em texto (que fica para leitores de tela)"` (Review Focus 4); `"três trocas rápidas de jogo mostram
  o último"`: no Detalhe, `select` em A, B e C seguidos, sem esperar, e só o nome de C está no documento depois de
  `await` das animações (Review Focus 1, use `AnimatePresence mode="popLayout"` ou chave por id, para o conteúdo antigo
  nunca ficar).
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar a spec 6 ("Página do jogo", itens 1 e 2) e a linha "Troca
  Biblioteca ↔ página" da spec 7: o quadro se expande em `DUR.fast` com `EASE_SMOOTH`; a capa faz troca cruzada com o
  background; a máscara entra por opacidade depois; o resto da página entra com 8px, desfoque de 3px e opacidade.
  O "← Voltar" fica acima do hero como `Button variant="ghost"`. Favorito com quique (`EASE_BOUNCE`) ao ativar.
- [ ] **Step 4:** `npx vitest run` → PASS. **Step 5:** Commit `visual: hero editorial e transição da capa`.

### Task 10: Números, gráfico, Sobre/Dados, conquistas e capturas

**Files:**
- Create: `src/ui/AnimatedNumber.tsx` e teste
- Modify: `src/desktop/game/StatBlocks.tsx`, `SessionsChart.tsx`, `About.tsx`, `DataBlock.tsx`,
  `AchievementsSection.tsx`, `AchievementParts.tsx`, `AchievementsList.tsx`, `CapturesSection.tsx`, `CaptureViewer.tsx`,
  `SectionTitle.tsx`, `game.css`

**Interfaces:**
- Produces: `AnimatedNumber({ value, format }: { value: number; format?: (n: number) => string })` — ao mudar o valor, os
  dígitos que mudaram deslizam 4px com opacidade em `DUR.quick`; com reduced motion, troca direta. `aria-live` fica
  fora (é leitura estática).
- Consumes: `Tooltip` (conquistas), `DUR`.

- [ ] **Step 1: Testes:** `AnimatedNumber` — `"mostra o valor formatado"`, `"com reduced motion o valor novo aparece sem
  elemento de saída"` (mock de `matchMedia`, Review Focus 2); `SessionsChart` — `"30 barras; hoje na primária"` (já
  pode existir); conquistas — `"anel e barra recebem o progresso como transform"` (`scaleX` e `stroke-dashoffset`
  finais).
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar a spec 6, itens 3 a 6, e as linhas da spec 7 para números,
  anel e barra (`--duration-very-slow`), gráfico (`scaleY` com stagger de 10ms por barra, total de ~300ms; o stagger
  usa `calc(var(--i) * 10ms)` com `--stagger-bar: 10ms` declarado em `tokens.css`), tooltip das conquistas e capturas
  com raio de 3px e selos em pílula. O `CaptureViewer` usa a entrada do diálogo.
- [ ] **Step 4:** `npx vitest run` → PASS. **Step 5:** Commit `visual: números, gráfico, conquistas e capturas`.

### Task 11: Campos de formulário e diálogos globais

O `EditDialog` não é redesenhado aqui: a parte B (`2026-11-13-plano-5b-edicao.md`) o substitui. Esta task cria os
estilos de campo que a parte B reaproveita e aplica nos outros diálogos.

**Files:**
- Create: `src/ui/fields.css` (campo de texto, área de texto, caixa de seleção, campo numérico, lista de chips)
- Modify: `AddGameDialog.tsx`, `CandidatesDialog.tsx`, `edit.css`, `src/desktop/CloseDialog.tsx`,
  `src/desktop/game/InviteDialog.tsx`
- Test: `src/desktop/edit/Edit.test.tsx`, `src/desktop/CloseDialog.test.tsx`

- [ ] **Step 1: Teste** `"campo inválido treme e recebe aria-invalid"` (classe `shake` aplicada e removida no
  `animationend`).
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Campos em pílula (textarea com raio de 4px), borda de 1px e foco na
  primária; chips de tags em pílula com entrada de escala; tremor de 6/8px em `--duration-micro` por segmento.
- [ ] **Step 4:** PASS. **Step 5:** Commit `visual: diálogos de edição`.

### Task 12: Configurações e barra de status

**Files:**
- Modify: `src/desktop/settings/*.tsx`, `settings.css`, `src/desktop/StatusBar.tsx`, `shell.css`
- Test: `src/desktop/settings/Settings.test.tsx`

- [ ] **Step 1: Teste** `"tema, paleta e modo de cor usam Segmented"` (`role="radiogroup"` com os valores de hoje) e
  `"as amostras de paleta são botões com aria-pressed"`.
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar a spec 6 ("Configurações", "Barra de status"). As amostras são
  bolinhas de 22px com escala 1.12 no hover. **Step 4:** PASS. **Step 5:** Commit `visual: configurações e barra de status`.

### Task 13: Paleta sai do fundo em quase todos os jogos

**Files:**
- Modify: `crates/launcher-core/src/media/palette.rs` (`extract` com segunda passada), 
  `crates/launcher-core/src/library/migrations.rs` (V7: `UPDATE media SET palette = NULL WHERE palette = '[]';`,
  `SCHEMA_VERSION = 7`)
- Test: os testes de `palette.rs` e `media/mod.rs`

**Interfaces:**
- Produces: `pub const RELAXED_CHROMA: f32 = 0.03`, `pub const RELAXED_POPULATION: f32 = 0.005`; `extract(bytes) -> Option<Palette>` com a mesma assinatura.

- [ ] **Step 1: Testes** em `palette.rs`:
  - `"fundo pouco saturado gera paleta na segunda passada"`: faixas com 90% de `#20262c` e 10% de `#5a6f86`
    (croma ~0.05) → `Some`, com a cor próxima de `#5a6f86`.
  - `"cinza puro continua sem paleta"`: o `grayscale_is_none` de hoje continua passando.
  - `"primeira passada vence quando acha cor"`: os testes de três, duas e uma cor de hoje dão o mesmo resultado.
  - Na migração: `"v7 zera as marcas [] e mantém as paletas"`.
- [ ] **Step 2:** `cargo test -p launcher-core palette` → FAIL. **Step 3:** Implementar.
- [ ] **Step 4:** `cargo test -p launcher-core` → PASS. Abrir o app com a biblioteca real, esperar o recálculo e
  contar (subagente Haiku, com o `sqlite3` lendo uma cópia do banco):
  `SELECT COUNT(*), SUM(palette IS NOT NULL AND palette <> '[]') FROM media WHERE kind='background'`. A meta é
  ≥ 95%. Abaixo disso, levar os números à autora antes de afrouxar mais.
- [ ] **Step 5:** Commit `cor do jogo: paleta do fundo em quase todos os jogos`.

### Task 14: Opção de colorir as barras com a cor do jogo

**Files:**
- Modify: `src/data/theme.ts` (`export const COLOR_CHROME_KEY = "ui.color_chrome"`), 
  `src/desktop/settings/Appearance.tsx` (caixa abaixo de "Cor", desativada quando a cor não é "Cor do jogo"),
  `src/desktop/detail/GameList.tsx` (só usa `GameColorScope` com a opção ligada), `src/desktop/Shell.tsx` ou
  `TopBar.tsx` (envolve a barra de cima em `GameColorScope` com a paleta do jogo atual quando a opção está ligada),
  i18n
- Test: `src/desktop/detail/DetailView.test.tsx`, `src/desktop/Shell.test.tsx`, `src/desktop/settings/Settings.test.tsx`

**Interfaces:**
- Produces: `useChromeGame(): GameSummary | null`, em `LibraryContext.tsx`. Devolve o jogo cuja cor as barras usam:
  no Detalhe, o selecionado; na Grade, o da página aberta; senão, `null`. A paleta vem de `useGame(id).data.palette`,
  como na página.

- [ ] **Step 1: Testes:**
  - `"cor do jogo sem a opção: a lista usa a paleta da usuária"` (ajusta o teste de `DetailView` que hoje espera a
    lista colorida);
  - `"com a opção: lista e barra de cima usam a paleta do jogo"`;
  - `"na Grade sem página aberta, a barra de cima usa a paleta da usuária"`;
  - `"a opção fica desativada com Minha paleta"`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS. **Step 5:** Commit `cor do jogo: barras coloridas
  como opção`.

### Task 15: Fechamento

- [ ] **Step 1:** `grep -rnE "[0-9]+m?s|cubic-bezier" src --include=*.css` fora de `tokens.css` sem resultado;
  `npx vitest run` e `npm run build` → PASS (subagente Haiku devolve só os erros).
- [ ] **Step 2:** Rodar o app (`npm run tauri dev`) e conferir, com fotos lidas por subagente Haiku: Grade, Detalhe,
  página do jogo, um diálogo e as configurações, nos temas escuro e claro, com "cor do jogo" ligada e com uma cor
  personalizada bem clara. Comparar com a aba C do mock.
- [ ] **Step 3:** Ligar "Mostrar animações" = desligado no Windows (reduced motion) e conferir que nada se move.
- [ ] **Step 4:** Atualizar a spec antiga `2026-11-11-direcao-visual-telemetria.md` com uma linha no topo dizendo que
  a aparência foi substituída pela spec do Plano 5. Commit `visual: fecha o Plano 5`.
- [ ] **Step 5:** Pedir à autora o teste manual do visual.
