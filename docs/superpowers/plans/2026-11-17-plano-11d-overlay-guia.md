# Plano 11D: overlay de acordo com o guia de design

Revisão do overlay no branch `claude/plano-11-overlay-085961` (até 48f1130), comparada com
`docs/design/GUIA_DESIGN.md`. A revisão foi só pelo código; nenhuma foto do app foi tirada.

O que **não** muda, porque já foi aprovado (guia §2.6): o vidro sobre a foto borrada do jogo, a ordem das abas, os
atalhos (Guia, Shift+Tab, Esc/B, LB/RB) e o ritmo das animações do mock.

## O que está fora do guia

### A. Erros (acessibilidade)

1. **Reduced motion quase não vale no overlay.**
   - Os 17 tempos `--ov-*` (`overlay.css:11-27`) não zeram com reduced motion; só os `--duration-*` zeram.
   - O bloco `@media (prefers-reduced-motion)` (`overlay.css:1012`) só para `.ov-in` e `.ov-panel`. Continuam:
     - o pulso infinito da gravação, `ov-pulse` (linha 170);
     - os `ov-pop` dos cartões (linhas 162, 433, 823 e 1005);
     - o `ovp-menuIn`.
   - O `OverlayWindow` não está dentro de `<MotionConfig reducedMotion="user">`, e as peças do desktop que ele usa
     (Amigos, Conquistas e Capturas) animam pelo `motion/react`.
   - Guia 1.6.7 e WCAG 2.3.3.
2. **Foco do teclado some.** `.ov [data-pad-focus] { outline: none }` (linha 308) vale também no modo mouse/teclado,
   e não há `:focus-visible` substituto. Com Tab, a pessoa não vê onde está. Guia 1.3.8 e WCAG 2.4.7.
3. **Foco do controle só por brilho e escala**, sem o anel de 2px.
   - O brilho em cima do vidro pode não chegar a 3:1 de contraste.
   - A tela cheia usa anel, então o overlay diverge da TV, que ele diz imitar.
   - Guia 1.7.2 e 1.8.6.
4. **Texto pequeno demais para o palco de 1920.** Guia 1.7.9 pede rótulo ≥ 15px e corpo ≥ 20px.
   - Rótulos: 13px mono em 5 lugares (linhas 121, 203, 354, 726 e outra) e 14px em 1.
   - Corpo: 16px em 6 lugares.
5. **Caracteres no lugar de ícone:** `‹ › ↻ →` em `BrowserPanel.tsx:51-69` e `◆` em `HomePanel.tsx:245`. Guia
   1.1.8.

### B. Consistência com o resto do app

6. **Cores fixas:**
   - `--ac2 #2fb8a6` e `--ac3 #f2c14e` repetem a paleta "prisma" em hex. Por isso o overlay não segue a paleta
     escolhida nem a cor do jogo.
   - `--rec #ff4d5e` é o mesmo papel de `--social-bad #e5484d`, com outro tom.
   - A aba selecionada usa `#0b0d10` em vez de `--on-primary`.
   - No total são 46 hex/rgb. O vidro (`--glass`, `--glass2`, `--edge`) é exceção aprovada.
   - Guia 1.1.1–1.1.3.
7. **16 `<button>` feitos à mão e nenhum `Button`** (BrowserPanel 5, HomePanel 6, OverlayWindow 3, PadSelect 1 e
   PrismaPanel 1). Cada um reinventa desabilitado, pressão e foco. Guia 1.1.9.
8. **Raios variados:** 6, 12, 14, 16, 18 e 20px, mais 999px e 50%. Guia 1.1.4; o mock aprovado usa cartões
   arredondados.
9. **9 `box-shadow`.** Pelo guia, só o brilho de foco seria aceitável aqui. Guia 1.1.5.

### C. Não conferido (precisa de foto do app)

10. Amigos, a lista de Conquistas e Capturas são peças do desktop dentro do palco de 1920. Falta ver se o texto e o
    foco ficam legíveis com o controle.
11. Os textos cortados em PT e EN, a barra de dicas mostrando só ações válidas e o foco escondido sob a barra
    (guia 1.7.3 e 1.7.8).

## Plano

Ordem: primeiro o que dá para fazer sem mexer no visual aprovado, depois o que muda a cara do overlay.

1. **Reduced motion** (item 1):
   - Em `@media (prefers-reduced-motion: reduce)`, zerar todos os `--ov-*` dentro de `.ov`.
   - Parar `ov-pulse`, `ov-pop`, `ovp-menuIn` e `ov-fillx`.
   - Envolver `OverlayWindow` em `<MotionConfig reducedMotion="user">`.
   - Teste: o `transitions.test.ts`, ou um teste novo, cobra que todo `--ov-*` zera.
2. **Foco** (itens 2 e 3):
   - No modo mouse/teclado: `:focus-visible` com contorno de 2px `--primary` e offset de 2px.
   - No modo controle: manter escala e brilho e acrescentar o anel de 2px `--primary`, como na tela cheia.
   - Tirar o `outline: none` geral.
3. **Cores** (item 6):
   - `--ac2` → `var(--secondary)` e `--ac3` → `var(--tertiary)`.
   - `#0b0d10` → `var(--on-primary)`.
   - Criar `--danger` em `src/ui/tokens.css` e usar em `--rec` e em `--social-bad`.
   - Tons do vidro por `color-mix()` a partir de `--bg`, para seguir o tema claro.
4. **Ícones** (item 5): voltar, avançar, recarregar, ir e o losango vêm de `src/ui/icons.tsx`, criando os que
   faltarem.
5. **Botões** (item 7): trocar os 16 `<button>` por `Button` com `className` `ov-*` para o tamanho do palco, sem
   mudar o visual.
6. **Tamanho do texto** (item 4): rótulos de 13–14px para 15px; corpo de 16px para 18–20px. *Muda o mock
   aprovado; aprovado pela usuária em 2026-11-17.*
7. **Raios e sombras** (itens 8 e 9): ficar com 2 raios (cartão e pílula) e só a sombra do brilho de foco. *Muda o
   mock aprovado; aprovado pela usuária em 2026-11-17.*
8. **Conferência com fotos** (itens 10 e 11), por subagente `fotos-teste`:
   - cada aba em PT e EN;
   - no modo controle e no modo mouse;
   - com reduced motion ligado.
   Corrigir o que aparecer e comparar com o mock lado a lado.
9. **Fechamento:**
   - Atualizar `GUIA_DESIGN.md` §2.6 (exceções do overlay) e §4 (riscar os itens 3, 4, 6 e 7 no que tocar o
     overlay).
   - Atualizar os manuais, se algo visível mudar.
   - Rodar tsc, vitest e `cargo test -j 2`.

Onde fazer: na sessão do Plano 11 (branch `claude/plano-11-overlay-085961`), que tem o contexto. Os commits
67775d7, 5e15253, 4135a64 e 48f1130 desse branch ainda não estão no `plano-4-interface`.
