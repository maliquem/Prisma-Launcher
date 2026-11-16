# Plano 8: modo tela cheia — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Um segundo conjunto de telas, para TV e controle (início em fileiras, página do jogo, opções, filtros, menu, busca, configurações e edição), no mesmo app e sobre os mesmos dados do desktop.

**Architecture:** Tudo novo fica em `src/tv/`. A entrada (Gamepad API + teclado) vira ações abstratas (`confirm`, `back`, …). Um motor de foco espacial próprio escolhe o próximo elemento `[data-f]` dentro da camada do topo. As telas usam `LibraryProvider`/`useLibrary` e os hooks de `src/data/queries.ts`, como o desktop, então filtros, ordem, listas e gravações são os mesmos. `App.tsx` escolhe entre `Shell` (desktop) e `TvApp` pelo modo de tela. O Rust só passa `--fullscreen` para o front.

**Tech Stack:** React 19, TypeScript, Vitest 3 + jsdom + Testing Library, TanStack Query, Tauri 2 (`@tauri-apps/api/window`), Rust (src-tauri).

**Spec:** `docs/superpowers/specs/2026-11-16-plano-8-tela-cheia-design.md` (aprovada pela autora em 2026-11-16). Mock: direção 1 de `docs/superpowers/specs/assets/2026-11-16-plano-8-tela-cheia-mock.html`. O CSS e o JS do mock são a referência de medidas, cores e movimento; copie valores de lá.

## Global Constraints

- Palco de 1920×1080 que escala sem distorcer (`scale = min(w/1920, h/1080)`); margens laterais de 96 px; barra de dicas de 84 px.
- Cores, fontes e tokens de movimento do Plano 5 (`src/ui/tokens.css`). O destaque é `--primary` (no mock, `--ac`). Nada de cor nova.
- Fabricante pelo `id` do controle: Microsoft `045e`, Sony `054c`, Nintendo `057e`; sem fabricante conhecido, Xbox.
- Nintendo: confirmar é o índice 1 (leste), voltar é o índice 0 (sul).
- Nota do foco: `distância na direção + desvio lateral × 2,5`. Esquerda/direita só com sobreposição vertical.
- Repetição ao segurar: ~350 ms de atraso inicial, depois ~90 ms.
- Com `prefers-reduced-motion: reduce`, trocas viram fades curtos e o anel pula sem deslizar.
- Ícones: Kenney Input Prompts (CC0), SVG, com o arquivo de licença junto.
- Nada de dependência nova de UI (nem biblioteca de foco espacial).
- Todo texto visível passa por `t()`, com a chave em `src/data/i18n/en.json` e `pt-BR.json`.
- Gamepad lido em `requestAnimationFrame` só com a tela cheia aberta e a janela em foco.
- Commits em português, sem linha de atribuição. Sem push nem merge. Não mexer em `K:\src\Prisma` nem em `K:\src\Prisma-link`.

## Review Focus

- **Controle desconectado no meio do uso, ou dois controles ao mesmo tempo:** os ícones seguem o último que mandou entrada e nada trava. Teste na Task 2.
- **Botão segurado ao trocar de tela:** o A que abriu a página não pode "clicar" de novo na tela nova. Só conta a borda de descida. Teste na Task 1.
- **Lista vazia** (filtro sem resultado, jogo sem conquistas ou capturas): o foco não some, e o início mostra um texto no lugar da fileira. Testes nas Tasks 3 e 7.
- **Elemento em foco removido** (o jogo some da lista ao desmarcar favorito com o filtro ligado): o foco vai para o vizinho mais próximo, não para o nada. Teste na Task 3.
- **Prisma não instalado ou desligado:** as opções do jogo aparecem desativadas com a linha explicando, e A nelas não grava nada. Teste na Task 8.

---

## Estrutura de arquivos

```
src/tv/
  input/pad.ts          tipo do controle, mapa de botões, repetição (puro)
  input/useInput.ts     laço da Gamepad API + teclado → ações; último tipo de controle
  focus/engine.ts       escolha do próximo foco (puro)
  focus/Focus.tsx       FocusProvider, camadas, restauração, reveal
  focus/FocusRing.tsx   anel que desliza
  glyphs/               SVGs do Kenney + LICENSE.txt + index.ts
  ui/Glyph.tsx          ícone de uma ação para o controle em uso
  ui/HintBar.tsx        barra de dicas
  ui/OptionRow.tsx      linha de opção (liga/desliga, ciclo)
  ui/Keyboard.tsx       teclado na tela
  Stage.tsx             palco 1920×1080
  TvApp.tsx             pilha de telas e de overlays
  screens/Home.tsx      herói + fileiras + seções
  screens/GamePage.tsx  página do jogo
  screens/GameOptions.tsx  opções do Prisma como linhas
  screens/Settings.tsx  configurações como linhas
  screens/Edit.tsx      edição do jogo na tela cheia
  overlays/Filters.tsx  gaveta de filtros
  overlays/Menu.tsx     menu Start
  overlays/Search.tsx   busca
  tv.css
src/data/screenMode.ts  modo desktop/tela cheia, entrada e saída
```

---

### Task 1: Tipo de controle, mapa de botões e repetição

**Files:**
- Create: `src/tv/input/pad.ts`
- Test: `src/tv/input/pad.test.ts`

**Interfaces:**
- Produces:
  - `type PadKind = "xbox" | "ps" | "nin"`
  - `type Action = "up" | "down" | "left" | "right" | "confirm" | "back" | "filters" | "details" | "menu" | "prev" | "next"`
  - `padKind(id: string): PadKind`
  - `padActions(kind: PadKind, buttons: readonly boolean[], axes: readonly number[]): Set<Action>`: o que está pressionado agora
  - `class Repeater { constructor(delay = 350, rate = 90); step(held: Set<Action>, now: number): Action[] }`: devolve as ações a disparar neste quadro (borda de descida, depois a repetição só nas direções)

- [ ] **Step 1: Write the failing tests**

```ts
test("padKind lê o fabricante", () => {
  expect(padKind("Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)")).toBe("xbox");
  expect(padKind("DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)")).toBe("ps");
  expect(padKind("Pro Controller (Vendor: 057e Product: 2009)")).toBe("nin");
  expect(padKind("054c-0ce6-Wireless Controller")).toBe("ps");
  expect(padKind("Generic USB Joystick")).toBe("xbox");
});
test("Nintendo troca confirmar e voltar", () => {
  const b = (i: number) => Array.from({ length: 17 }, (_, k) => k === i);
  expect(padActions("xbox", b(0), [0, 0])).toEqual(new Set(["confirm"]));
  expect(padActions("nin", b(1), [0, 0])).toEqual(new Set(["confirm"]));
  expect(padActions("nin", b(0), [0, 0])).toEqual(new Set(["back"]));
  expect(padActions("xbox", b(3), [0, 0])).toEqual(new Set(["filters"]));   // botão de cima
  expect(padActions("xbox", b(2), [0, 0])).toEqual(new Set(["details"]));  // botão da esquerda
  expect(padActions("ps", b(9), [0, 0])).toEqual(new Set(["menu"]));
  expect(padActions("xbox", b(4), [0, 0])).toEqual(new Set(["prev"]));
  expect(padActions("xbox", b(15), [0, 0])).toEqual(new Set(["right"]));
  expect(padActions("xbox", b(-1), [0, 0.8])).toEqual(new Set(["down"]));   // analógico
  expect(padActions("xbox", b(-1), [0.3, 0])).toEqual(new Set());           // zona morta 0,5
});
test("Repeater: borda, atraso e repetição", () => {
  const r = new Repeater();
  expect(r.step(new Set(["down"]), 0)).toEqual(["down"]);
  expect(r.step(new Set(["down"]), 300)).toEqual([]);
  expect(r.step(new Set(["down"]), 350)).toEqual(["down"]);
  expect(r.step(new Set(["down"]), 440)).toEqual(["down"]);
});
test("Repeater: confirmar segurado não repete", () => {
  const r = new Repeater();
  expect(r.step(new Set(["confirm"]), 0)).toEqual(["confirm"]);
  expect(r.step(new Set(["confirm"]), 2000)).toEqual([]);
  expect(r.step(new Set(), 2010)).toEqual([]);
  expect(r.step(new Set(["confirm"]), 2020)).toEqual(["confirm"]);
});
```

- [ ] **Step 2: Run** `npx vitest run src/tv/input/pad.test.ts`. Expected: FAIL (módulo não existe).
- [ ] **Step 3: Implement `pad.ts`.** Mapeamento padrão da Gamepad API ("standard"): 0 sul, 1 leste, 2 oeste, 3 norte, 4/5 ombros, 9 start, 12–15 direcional. O fabricante é o primeiro de `045e|054c|057e` que aparecer no `id` (sem diferenciar maiúsculas). Zona morta do analógico: 0,5.
- [ ] **Step 4: Run** o mesmo comando. Expected: PASS.
- [ ] **Step 5: Commit** `git add src/tv/input/pad.ts src/tv/input/pad.test.ts` e `git commit -m "tela cheia: tipo de controle, mapa de botões e repetição"`.

### Task 2: Laço de entrada (controle + teclado)

**Files:**
- Create: `src/tv/input/useInput.ts`
- Test: `src/tv/input/useInput.test.tsx`

**Interfaces:**
- Consumes: `padKind`, `padActions`, `Repeater`, `Action`, `PadKind` (Task 1).
- Produces:
  - `useInput(onAction: (a: Action) => void): void`: um laço `requestAnimationFrame`, que para quando `document.hasFocus()` é falso ou o componente desmonta
  - `PadKindContext` / `usePadKind(): PadKind`: o tipo do último controle que mandou entrada. Começa em `"xbox"`. O teclado não muda o tipo.
  - Teclado: setas, `Enter`/espaço = confirm, `Escape`/`Backspace` = back, `y` = filters, `x` = details, `m` = menu, `q`/`e` = prev/next. Esc segurado por 1 s chama `onExitHold()` (prop opcional do provider).
  - `InputProvider({ onAction, onExitHold, children })`

- [ ] **Step 1: Write the failing tests** em `useInput.test.tsx`, com `navigator.getGamepads` falso e `requestAnimationFrame` controlado por `vi.useFakeTimers()`:
  - `"A do Xbox dispara confirm uma vez"`: botão 0 pressionado por 3 quadros, então `onAction` é chamado 1 vez com `"confirm"`.
  - `"o tipo segue o último controle"`: dois controles (045e e 054c). Só o segundo aperta, e então `usePadKind()` vira `"ps"`. Depois o primeiro aperta, e vira `"xbox"`.
  - `"controle desconectado não trava"`: `getGamepads` passa a devolver `[null]` com um botão segurado. Nenhuma exceção, e nenhuma ação repetida.
  - `"teclado: x = details, Esc segurado 1 s = sair"`: `keydown` em `x` dá `"details"`. `keydown` em Escape com `repeat` por 1000 ms chama `onExitHold` uma vez, e não dispara `back` depois de passar de 1 s.
- [ ] **Step 2: Run** `npx vitest run src/tv/input`. Expected: FAIL.
- [ ] **Step 3: Implement** `useInput.ts`. Um `Repeater` por controle, indexado por `gamepad.index`. O Esc dispara `back` ao soltar, se foi segurado por menos de 1 s.
- [ ] **Step 4: Run** o mesmo comando. Expected: PASS.
- [ ] **Step 5: Commit** com `git commit -m "tela cheia: entrada por controle e teclado"`.

### Task 3: Motor de foco espacial

**Files:**
- Create: `src/tv/focus/engine.ts`, `src/tv/focus/Focus.tsx`
- Test: `src/tv/focus/engine.test.ts`, `src/tv/focus/Focus.test.tsx`

**Interfaces:**
- Produces:
  - `type Dir = "up" | "down" | "left" | "right"`
  - `type Box = { left: number; top: number; right: number; bottom: number }`
  - `pickNext(from: Box, cands: Box[], dir: Dir): number | null`: índice do escolhido. Descarta quem estiver a ≤ 4 px na direção. Nota = `p + s × 2,5`. Em cima/baixo, quem se sobrepõe na horizontal ganha um bônus de −1e5. Esquerda/direita exigem sobreposição vertical.
  - `nearest(from: Box, cands: Box[]): number | null`: o mais próximo pelo centro (usado quando o foco some)
  - `FocusProvider({ children })`, `useFocus(): { focused: HTMLElement | null; setFocus(el): void; move(d: Dir): boolean; pushLayer(root: HTMLElement): () => void }`
  - Camada: só os `[data-f]` da camada do topo são candidatos. Fechar uma camada devolve o foco ao elemento que estava focado quando ela abriu.
  - `reveal(el)`: rola os ancestrais `[data-sx]`/`[data-sy]` até o elemento caber com a margem `data-pad` (padrão 60). `data-sy="center"` centraliza.
  - `move` devolve `false` quando não há candidato; quem chama faz o tranco.
  - Foco removido do DOM: um `MutationObserver` na camada do topo põe o foco em `nearest` da última caixa conhecida.
  - Ao focar, a classe `is-f` vai para o elemento, e `focused` muda (o anel e as telas reagem).

- [ ] **Step 1: Write the failing tests** em `engine.test.ts`, com caixas literais:
  - `"direita só no feixe"`: de `{0,0,100,100}`, candidatos `{200,0,300,100}` e `{150,300,250,400}`, então `right` dá 0.
  - `"direita sem feixe dá null"`: só `{150,300,250,400}`, então `right` dá `null`.
  - `"baixo prefere sobreposição"`: de `{0,0,100,100}`, candidatos `{500,120,600,220}` (perto, fora) e `{0,600,100,700}` (longe, dentro), então `down` dá 1.
  - `"baixo sem sobreposição cai no mais próximo"`: só `{500,120,600,220}`, então `down` dá 0.
  - `"ignora quem está a 4 px"`: candidato `{103,0,203,100}` com centro a 3 px na direção, então `right` dá `null`.
- [ ] **Step 2: Write the failing tests** em `Focus.test.tsx`, com `getBoundingClientRect` falso por `data-x/data-y` (jsdom não faz layout):
  - `"camada prende e restaura"`: foco em B1, `pushLayer(overlay)`, foco dentro do overlay; `move` só escolhe do overlay; o retorno de `pushLayer` é chamado e o foco volta a B1.
  - `"foco removido vai para o vizinho"`: três cartões em linha, foco no do meio. O do meio é removido, e o foco vai para um dos outros dois.
  - `"lista vazia"`: a camada tem só a pílula Voltar, e `move("down")` devolve `false` sem mudar o foco.
- [ ] **Step 3: Run** `npx vitest run src/tv/focus`. Expected: FAIL.
- [ ] **Step 4: Implement** `engine.ts` (puro) e `Focus.tsx`. Siga `move`, `reveal` e `setF` do mock (linhas ~653–673), trocando o estado global por contexto.
- [ ] **Step 5: Run** o mesmo comando. Expected: PASS.
- [ ] **Step 6: Commit** com `git commit -m "tela cheia: motor de foco espacial e camadas"`.

### Task 4: Palco, anel, ícones e barra de dicas

**Files:**
- Create: `src/tv/Stage.tsx`, `src/tv/focus/FocusRing.tsx`, `src/tv/glyphs/*` (SVG + `LICENSE.txt` + `index.ts`), `src/tv/ui/Glyph.tsx`, `src/tv/ui/HintBar.tsx`, `src/tv/tv.css`
- Test: `src/tv/ui/Glyph.test.tsx`

**Interfaces:**
- Consumes: `usePadKind` (Task 2), `useFocus` (Task 3).
- Produces:
  - `Stage({ children })`: div 1920×1080 com `--k` e `transform: translate(-50%,-50%) scale(var(--k))`. Recalcula no `resize`, e também no primeiro `ResizeObserver` (no mock, um palco medido com 0×0 ficava com escala 0).
  - `FocusRing()`: segue `focused` com interpolação a cada quadro, por `requestAnimationFrame`. Usa o filho `[data-rt]` se houver e o raio dele (≥ 24 vira pílula). Com `data-ring="bar"`, desenha uma barra de 4 px à esquerda. Com reduzir movimento, pula sem deslizar.
  - `Glyph({ action }: { action: "confirm" | "back" | "filters" | "details" | "menu" | "lbrb" })`: um `<img>` do SVG certo para `usePadKind()`, com crossfade de 200 ms ao trocar.
  - `glyphs/index.ts`: `GLYPHS: Record<PadKind, Record<GlyphAction, string>>` (URLs importadas pelo Vite).
  - `HintBar({ items }: { items: [GlyphAction, string][] })`: dicas à esquerda e o nome do controle em uso à direita.
- Escolha dos SVGs (Kenney Input Prompts, pastas Xbox Series, PlayStation 5 e Nintendo Switch):

| Ação | Xbox | PS | Nintendo |
|---|---|---|---|
| confirm | A | cross | A |
| back | B | circle | B |
| filters | Y | triangle | X |
| details | X | square | Y |
| menu | menu | options | plus |
| lbrb | LB+RB | L1+R1 | L+R |

- [ ] **Step 1: Write the failing test** `"Glyph segue o controle"`: renderize `<Glyph action="filters"/>` dentro de `PadKindContext` com `"xbox"` e espere um `img` com `src` contendo `GLYPHS.xbox.filters`. Troque para `"nin"` e espere `GLYPHS.nin.filters` (o "X" do Nintendo).
- [ ] **Step 2: Run** `npx vitest run src/tv/ui`. Expected: FAIL.
- [ ] **Step 3: Copy** os SVGs (só os 18 da tabela) e `License.txt` do pacote Kenney para `src/tv/glyphs/`. Implemente os quatro componentes. Leve o CSS de palco, anel e dicas do mock para `tv.css`, trocando `--ac` por `--primary`.
- [ ] **Step 4: Run** o mesmo comando. Expected: PASS.
- [ ] **Step 5: Commit** com `git commit -m "tela cheia: palco, anel de foco, ícones Kenney e barra de dicas"`.

### Task 5: Modo de tela, entrada pelo `--fullscreen` e TvApp vazio

**Files:**
- Create: `src/data/screenMode.ts`, `src/tv/TvApp.tsx`
- Modify: `src/App.tsx` (escolhe `Shell` ou `TvApp`), `src/desktop/TopBar.tsx` (botão "Tela cheia"), `src/desktop/settings/General.tsx` (opção "Abrir em tela cheia"), `src-tauri/src/lib.rs` (lê o argumento, inclusive na segunda instância), `src-tauri/src/state.rs` (guarda o pedido), `src-tauri/src/commands.rs` (`start_fullscreen`), `src-tauri/capabilities/default.json` (`core:window:allow-set-fullscreen`), `src/data/api.ts`, `src/data/i18n/en.json`, `src/data/i18n/pt-BR.json`
- Test: `src/data/screenMode.test.tsx`; teste Rust em `src-tauri/src/lib.rs` (ou `state.rs`) para `wants_fullscreen`

**Interfaces:**
- Produces:
  - Rust: `fn wants_fullscreen(args: &[String]) -> bool` (`--fullscreen` em qualquer posição). Comando `start_fullscreen() -> bool`: devolve e zera o pedido guardado. A segunda instância com `--fullscreen` emite o evento `"enter-fullscreen"` depois de `show_main`.
  - TS: `api.startFullscreen(): Promise<boolean>`
  - `useScreenMode(): { mode: "desktop" | "tv"; enter(): void; exit(): void }`. `enter` chama `getCurrentWindow().setFullscreen(true)` e depois muda o modo. `exit` faz o contrário. Na abertura, o modo é `"tv"` se `startFullscreen()` der true ou se a configuração `ui.start_fullscreen` for `"1"`. O evento `"enter-fullscreen"` também chama `enter`.
  - `TvApp()`: `LibraryProvider > InputProvider > FocusProvider > Stage`, com uma pilha de telas e de overlays. Nesta task, só uma tela "Início" vazia e o `onExitHold` → `exit`.

- [ ] **Step 1: Write the failing tests:**
  - Rust `wants_fullscreen`: `["prisma.exe","--fullscreen"]` dá true; `["prisma.exe"]` dá false.
  - `screenMode.test.tsx` (com `vi.mock` de `./api` e de `@tauri-apps/api/window`):
    - `"abre em tv quando o argumento pede"`;
    - `"abre em tv pela configuração"`;
    - `"enter chama setFullscreen(true) e exit chama setFullscreen(false)"`.
- [ ] **Step 2: Run** `npx vitest run src/data/screenMode.test.tsx` e `cargo test -p prisma-launcher wants_fullscreen`. Expected: FAIL.
- [ ] **Step 3: Implement.** A chave nova `ui.start_fullscreen` ("0" ou "1") entra em `General.tsx` com o mesmo `Choice` das outras opções. O botão do `TopBar` usa `t("tv.enter")`. As chaves i18n novas: `tv.enter`, `settings.startFullscreen`.
- [ ] **Step 4: Run** os mesmos comandos e `npx vitest run`. Expected: PASS, sem quebrar `Shell.test.tsx` nem `Settings.test.tsx`.
- [ ] **Step 5: Commit** com `git commit -m "tela cheia: modo de tela, --fullscreen e entrada pelo desktop"`.

### Task 6: Linha de opção e teclado na tela

**Files:**
- Create: `src/tv/ui/OptionRow.tsx`, `src/tv/ui/Keyboard.tsx`
- Test: `src/tv/ui/OptionRow.test.tsx`, `src/tv/ui/Keyboard.test.tsx`

**Interfaces:**
- Produces:
  - `OptionRow` com as props `{ label: string; hint?: string; disabled?: boolean } & ({ kind: "toggle"; value: boolean; onChange(v: boolean): void } | { kind: "cycle"; value: string; options: { value: string; label: string }[]; onChange(v: string): void })`. Tem `data-f`, altura de 78 px, e mostra `‹ valor ›` com troca de texto animada.
  - Para as linhas reagirem a confirmar, esquerda e direita: `useFocus` ganha `onAction` por elemento, `registerAction(el, (a: Action) => boolean)`. Se o handler devolver true, a ação foi consumida e o motor não move. Isso entra em `Focus.tsx`, com um teste em `Focus.test.tsx`.
  - Esquerda/direita num ciclo mudam o valor (anterior/próximo, dando a volta). Num liga/desliga, não consomem.
  - `Keyboard({ value, onChange, onDone })`: grade de letras, números, espaço, apagar e OK, toda com `data-f`.

- [ ] **Step 1: Write the failing tests:**
  - `"toggle: confirm alterna"`.
  - `"cycle: confirm e direita avançam, esquerda volta, com volta no fim"`: com opções `60|120|144|off`, o valor `off` mais direita dá `60`.
  - `"disabled não grava"`: `onChange` não é chamado.
  - `"teclado digita e apaga"`: confirm em "a", "b", apagar e OK dá `onDone("a")`.
- [ ] **Step 2: Run** `npx vitest run src/tv/ui src/tv/focus`. Expected: FAIL.
- [ ] **Step 3: Implement.** O CSS da linha vem do mock (`.opt`).
- [ ] **Step 4: Run** o mesmo comando. Expected: PASS.
- [ ] **Step 5: Commit** com `git commit -m "tela cheia: linha de opção e teclado na tela"`.

### Task 7: Início (herói, fileiras, seções)

**Files:**
- Create: `src/tv/screens/Home.tsx`
- Modify: `src/tv/TvApp.tsx`, `src/tv/tv.css`, i18n
- Test: `src/tv/screens/Home.test.tsx`

**Interfaces:**
- Consumes: `useLibrary()` (`visible`, `continueGames`, `lists`, `games`), `useCaptures`, `api.launchGame`, `Glyph`, `HintBar`, `useFocus`.
- Produces:
  - `Home({ onOpenGame(id: number): void })`.
  - Seções em LB/RB: `"home" | "library" | "collections" | "captures"`.
  - Fileiras do Início: Continue jogando (`continueGames`), Favoritos, Recomps (fonte recomp) e uma fileira por lista em `lists`. Uma fileira vazia não aparece. Se todas estiverem vazias, aparece o texto `t("tv.home.empty")`.
  - Biblioteca: `visible` em fileiras de 7, na ordem e com os filtros atuais.
  - Coleções: uma fileira por coleção. Capturas: as capturas dos jogos de `continueGames`.
  - O cartão tem `data-g={id}`. Confirm chama `launchGame`, e `details` chama `onOpenGame`. O herói segue o cartão em foco (crossfade da arte) e encolhe para 280 px fora da primeira fileira. Os botões Jogar (A) e Detalhes (X) do herói ficam sempre à vista.
  - Dicas: `[confirm Jogar] [details Detalhes] [filters Filtros] [lbrb Seções] [menu Menu]`.

- [ ] **Step 1: Write the failing tests** (com `vi.mock` de `../../data/api` e um `LibraryProvider` com jogos falsos):
  - `"A no cartão inicia o jogo"`: `launchGame` é chamado com o id.
  - `"X no cartão abre detalhes"`: `onOpenGame` é chamado com o id.
  - `"biblioteca vazia mostra o texto"`: nenhum cartão, e o texto `tv.home.empty` aparece.
  - `"RB troca de seção"`.
- [ ] **Step 2: Run** `npx vitest run src/tv/screens/Home.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.** A arte vem de `assetUrl` (como no desktop). Medidas e CSS vêm de `DIRS.a.home` do mock.
- [ ] **Step 4: Run** o mesmo comando. Expected: PASS.
- [ ] **Step 5: Commit** com `git commit -m "tela cheia: início com herói, fileiras e seções"`.

### Task 8: Página do jogo e opções do jogo

**Files:**
- Create: `src/tv/screens/GamePage.tsx`, `src/tv/screens/GameOptions.tsx`
- Modify: `src/tv/TvApp.tsx`, `src/tv/tv.css`, i18n
- Test: `src/tv/screens/GamePage.test.tsx`, `src/tv/screens/GameOptions.test.tsx`

**Interfaces:**
- Consumes: `useGame`, `useAchievements`, `useCaptures`, `usePrisma`, `usePrismaOptions`, `api.prismaSet`, `api.launchGame`, `useSetFavorite`, `OptionRow`.
- Produces:
  - `GamePage({ id, onBack, onEdit }: { id: number; onBack(): void; onEdit(id: number): void })`. O layout é o de `DIRS.a.game` do mock:
    - fundo em tela cheia e pílula Voltar;
    - coluna com etiquetas, nome, "Última vez", e os botões Jogar/Instalar, Opções do jogo e favorito;
    - chips, Sobre o jogo, `GameOptions`, Conquistas e Capturas;
    - cartão "Seu jogo" com horas, sessões, conquistas, fonte, executável, tamanho, data em que entrou, metadados e Editar jogo.
  - Ao abrir, o foco vai para Jogar. `details` leva o foco à primeira linha de `GameOptions`. Focar algo fora das seções rola a coluna ao topo. Fileiras sem itens mostram um texto e não ficam focáveis.
  - Ao voltar, o foco volta ao cartão que abriu a página: `TvApp` guarda o `data-g`.
  - `GameOptions({ gameId })`, com uma linha por campo de `GameOptions`:
    - Medidor (`meter`, ciclo off/compact/full);
    - Limite de FPS (`fpsLimit`, ciclo off/auto/30/60/120/144, onde número vira `{ manual: n }`);
    - Auto HDR (`autoHdr`, ciclo Windows/ligado/desligado, onde `null` = Windows);
    - HDR ao abrir (`hdrOnLaunch`, liga/desliga);
    - Fullscreenizer (liga/desliga);
    - Otimizar (liga/desliga);
    - Volume (ciclo sem fixo/40/60/80/100, onde "sem fixo" é `null`);
    - saída de áudio (ciclo por `audioOut`).
  - Cada mudança chama `api.prismaSet(gameId, { key: "game", value: { <campo>: v } })`, com os nomes de `GameOption` em `types.ts`. Os rótulos usam as mesmas chaves i18n da `PrismaBar` do desktop sempre que existirem.
  - Prisma ausente ou desligado (`usePrisma()`): todas as linhas ficam `disabled`, com a linha `t("tv.options.needsPrisma")` em cima.

- [ ] **Step 1: Write the failing tests:**
  - `"Jogar inicia e favorito grava"`.
  - `"X foca as opções"`.
  - `"sem conquistas mostra o texto e nada focável na faixa"`.
  - `GameOptions`: `"limite de FPS grava { fps_limit: { manual: 60 } }"`, `"Auto HDR null aparece como Windows"` e `"sem Prisma: linhas desativadas e prismaSet não é chamado"`.
- [ ] **Step 2: Run** `npx vitest run src/tv/screens`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** o mesmo comando. Expected: PASS.
- [ ] **Step 5: Commit** com `git commit -m "tela cheia: página do jogo e opções do Prisma"`.

### Task 9: Filtros, menu Start e busca

**Files:**
- Create: `src/tv/overlays/Filters.tsx`, `src/tv/overlays/Menu.tsx`, `src/tv/overlays/Search.tsx`
- Modify: `src/tv/TvApp.tsx`, `src/tv/tv.css`, i18n
- Test: `src/tv/overlays/overlays.test.tsx`

**Interfaces:**
- Consumes: `useLibrary()` (`patchFilters`, `clearFilters`, `setSort`, `setSearch`, `counts`, `lists`, `toggleList`), `useGroups()` de `src/desktop/FilterBar.tsx`, `Keyboard`, `useFocus().pushLayer`.
- Produces:
  - `Filters({ onClose })`: uma gaveta à direita com os grupos de `useGroups()` (os mesmos do desktop), as listas e a ordem. Confirm marca e desmarca, details limpa tudo, e back fecha.
  - `Menu({ onClose, onSearch, onSettings, onExit })`: uma gaveta à esquerda com Buscar, Biblioteca, Configurações, Voltar ao desktop e Sair (`api.quitLauncher(false)`).
  - `Search({ onClose, onOpenGame })`: `Keyboard` mais resultados (`setSearch` ao digitar). Os resultados são cartões com o mesmo comportamento A/X do Início.
  - Em `TvApp`: `filters` abre Filtros (no Início), `menu` abre o Menu, e cada overlay chama `pushLayer`.

- [ ] **Step 1: Write the failing tests:**
  - `"Y abre filtros e marcar Favoritos filtra o Início"`.
  - `"X nos filtros limpa"`.
  - `"B fecha e o foco volta ao cartão"`.
  - `"busca: digitar 'bre' deixa só Breath of Fire"`.
  - `"menu: Voltar ao desktop chama exit"`.
- [ ] **Step 2: Run** `npx vitest run src/tv/overlays`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** o mesmo comando. Expected: PASS.
- [ ] **Step 5: Commit** com `git commit -m "tela cheia: filtros, menu e busca"`.

### Task 10: Configurações e edição na tela cheia

**Files:**
- Create: `src/tv/screens/Settings.tsx`, `src/tv/screens/Edit.tsx`
- Modify: `src/tv/TvApp.tsx`, i18n
- Test: `src/tv/screens/Settings.test.tsx`, `src/tv/screens/Edit.test.tsx`

**Interfaces:**
- Consumes: `useSetting`, `useSetSetting`, as listas de opções de `src/desktop/settings/*.tsx`, `useGame`, `useSetOverride`, `useSetHidden`, `useTagGame`/`useUntagGame`, `useAddToCollection`/`useRemoveFromCollection`, `OptionRow`, `Keyboard`.
- Produces:
  - `Settings({ onBack })`: as abas do desktop (Aparência, Geral, Biblioteca, Prisma) como seções de linhas. Cada `Choice` do desktop vira um ciclo com os mesmos valores e a mesma chave. Itens que precisam de caminho de arquivo ou de chave de API mostram "Abra no desktop" (`t("tv.desktopOnly")`) e uma linha que chama `exit()`.
  - Para não duplicar as listas de valores, exporte de cada arquivo do desktop a constante de opções que ele já usa. Por exemplo, de `General.tsx`: `export const GENERAL_OPTIONS`. Os testes do desktop continuam passando.
  - `Edit({ id, onBack })`: nome (com `Keyboard`), oculto (liga/desliga), favorito, tags e coleções (liga/desliga por item) e os campos de `setOverride` que o `EditDialog` edita como texto curto. A arte e o executável mostram "Abra no desktop".
- [ ] **Step 1: Write the failing tests:**
  - `"mudar o idioma grava 'lang'"`.
  - `"abrir em tela cheia grava ui.start_fullscreen"`.
  - `"editar nome chama setOverride(id,'name',v)"`.
  - `"marcar coleção chama addToCollection"`.
- [ ] **Step 2: Run** `npx vitest run src/tv/screens src/desktop/settings`. Expected: FAIL nos novos e PASS nos do desktop.
- [ ] **Step 3: Implement.** Confira a chave real de cada campo de `setOverride` em `src/desktop/edit/EditDialog.tsx`.
- [ ] **Step 4: Run** `npx vitest run`. Expected: tudo PASS.
- [ ] **Step 5: Commit** com `git commit -m "tela cheia: configurações e edição"`.

### Task 11: Movimento, tradução e conferência na janela

**Files:**
- Modify: `src/tv/tv.css`, `src/data/i18n/en.json`, `src/data/i18n/pt-BR.json`

- [ ] **Step 1:** Leve do mock as animações que faltarem:
  - entrada de tela de 48 px na direção do movimento;
  - crossfade de arte;
  - cascata `--k`;
  - contagem de números (use `src/ui/AnimatedNumber.tsx`);
  - tranco sem candidato.

  Tudo com o bloco `prefers-reduced-motion` do `tokens.css`.
- [ ] **Step 2:** Rode o agente `tradutor` para conferir que todas as chaves `tv.*` existem nos dois arquivos, com texto natural em pt-BR e em inglês.
- [ ] **Step 3: Run** `npx vitest run` e `npx tsc --noEmit`. Expected: PASS e nenhum erro.
- [ ] **Step 4:** Abra o app com `--fullscreen` (`npm run tauri dev -- -- --fullscreen`) e percorra com um controle real:
  - início, detalhes, opções, filtros, menu, busca, configurações, edição e saída;
  - Xbox, DualSense e Pro Controller, se houver.

  Anote no fim deste plano o formato do `id` de cada controle no WebView2. As capturas ficam num subagente que devolve só texto.
- [ ] **Step 5: Commit** com `git commit -m "tela cheia: movimento, tradução e notas dos controles"`.

## Notas dos controles (Task 11, Step 4)

Pendente: a conferência com controle real (Xbox, DualSense, Pro Controller) e o formato do `id` de cada um no WebView2 precisam de alguém com o controle na mão. Roteiro: `npm run tauri dev -- -- --fullscreen`; percorrer início, detalhes, opções, filtros, menu, busca, configurações, edição e saída; anotar aqui o `navigator.getGamepads()[i].id` de cada controle.
