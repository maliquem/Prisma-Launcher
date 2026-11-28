# Guia de design do Prisma Launcher

Toda tela nova ou modificada (janela, tela cheia/TV, overlay e janela de Amigos) segue este guia. Quando uma regra
daqui conflitar com uma spec antiga, vale a spec mais nova aprovada pela usuária; depois atualize este guia.

Fonte da verdade do código: `src/ui/tokens.css` (cores, raios, movimento, fontes), `src/ui/motion.ts` (os mesmos
tempos para `motion/react`), `src/data/theme.ts` (neutros e paletas), `src/ui/Button.tsx`, `src/ui/fields.css`,
`src/ui/components.css`, `src/desktop/edit/DialogFrame.tsx` e `src/tv/` (palco, foco, dicas).

Formato das regras: **regra** — porquê. *(fonte)*

---

## 1. Regras gerais

### 1.1 Consistência visual

1. **Cor só por token** (`--bg`, `--surface`, `--surface-2`, `--line`, `--line-field`, `--text`, `--text-2`, `--text-dim`,
   `--primary`, `--secondary`, `--tertiary` e os `--on-*`; o AFK das sessões regula a mistura com `--afk-*`, §2.16).
   Nada de hex/rgb no CSS de tela. — As cores vêm de
   `resolveTheme` (paleta, cor personalizada, cor do jogo, tema claro); valor fixo não acompanha. *(Fluent 2, design
   tokens: https://fluent2.microsoft.design/design-tokens)*
2. **Tons derivados com `color-mix()` a partir de um token**, nunca um hex novo (ex.: `color-mix(in srgb, var(--text)
   14%, transparent)`). — Continua certo em qualquer paleta e no tema claro.
3. **Papéis fixos:** primária = ação principal, item ativo, seleção e foco; secundária = instalado, conectado,
   confirmado; terciária = favorito, "precisa confirmar", raro. Não usar a primária como decoração. — Uma cor de
   destaque só tem força se aparecer pouco. *(spec Plano 5 §5)*
4. **Raios:** `--radius-pill` (botões, chips, busca, segmentados, campos de uma linha), `--radius-sm` 4px (capas,
   painéis, diálogos, menus, textarea), `--radius-xs` 3px (miniaturas), `50%` só em fotinhas e bolinhas. —
   Poucos raios dão a cara "editorial"; 16px em tudo é visual de template. *(spec Plano 5 §3 e §4)*
5. **Sem sombra e sem vidro.** Separar por linha de 1px em `--line`. Exceções: diálogos, menus suspensos e toasts
   (uma sombra discreta) e o overlay (vidro sobre o jogo, já aprovado). Borda de campo, busca, chip e segmentado
   usa `--line-field` (3:1 contra o fundo); `--line` fica para divisórias. — Direção C. *(spec Plano 5 §4;
   WCAG 1.4.11)*
6. **Espaçamento na escala de 4px:** 4, 8, 12, 16, 20, 24, 28, 32, 40, 48, 64, 96. Fora disso, comentar o porquê. —
   Ritmo igual entre telas; evita o "13px aqui, 14px ali". *(prática comum; sem fonte primária)*
7. **Tipografia em papéis:**
   - Sora 200–300 (`--font-display`) para títulos grandes: título de página ~44px, nome do jogo 54–58px (TV: 120px),
     números grandes ~40px, `letter-spacing: -0.025em`.
   - Geist (`--font-sans`) no corpo: 14px corpo/botão, 13px secundário e botão pequeno, 12px rótulo (`.label`).
     Geist 600 em títulos de diálogo.
   - JetBrains Mono (`--font-mono`) só em rótulo de seção (11px, caixa alta, `letter-spacing: 0.12em`), atalhos e
     leituras pequenas (classe `.mono`). Texto técnico que a pessoa digita ou confere (caminho, argumentos,
     variáveis, scripts) fica em mono sem caixa alta, como foi escrito.
   - Piso de 12px: abaixo disso só o rótulo de seção mono de 11px.
   — Três famílias com papel fixo mantêm a hierarquia; nome de jogo nunca em caixa alta. *(spec Plano 5 §4)*
8. **Ícones de `src/ui/icons.tsx`** (desktop), `src/social/icons.tsx` (social) e `src/tv/glyphs` (botões do
   controle, Kenney CC0). Nada de emoji ou caractere como ícone (✕ ✓ ✎ +); traço `currentColor`, 16/18/20px. — Um
   conjunto só fica coerente no peso do traço e no alinhamento.
9. **Componentes da casa antes de HTML cru:** `Button` (`solid`/`outline`/`ghost`/`icon`, `md`/`sm`), `Segmented`,
   `Popover`, `Tooltip`, `Toast`, `Skeleton`, `ViewSwap`, `AnimatedNumber`, `ProgressRing`, `DialogFrame`,
   `.field`/`.label`. — Cada `<button>` feito à mão reinventa foco, hover, desabilitado e pressão. 
10. **Botão:** altura 40px (`md`) ou 32px (`sm`), pílula, peso 500. Um botão `solid` por área. — Ver 1.4.

### 1.2 Hierarquia e layout

1. **Uma ação primária por tela ou diálogo** (o único `Button variant="solid"` dela). — Duas primárias competem e a
   pessoa hesita. *(NN/g, heurísticas: https://www.nngroup.com/articles/ten-usability-heuristics/)*
2. **Ordem de leitura = ordem de importância:** título (Sora) → resumo/dados → ações → detalhe. — O olho entra pelo
   maior peso visual.
3. **Lista à esquerda, detalhe à direita** em telas mestre-detalhe (Conquistas "Estante", Emuladores, Amigos), com
   a coluna da esquerda entre 240 e 320px e quebra para uma coluna abaixo de ~860px. — Padrão já aprovado em três
   telas.
4. **Alinhar à mesma borda.** Rótulo e valor alinhados em grade, sem centralizar blocos de texto longos. — Texto
   centralizado cansa a leitura.
5. **Texto de leitura até ~70 caracteres por linha** (`max-width` em `ch`). — Linhas longas fazem perder a linha
   seguinte.
6. **Arte com texto por cima:** texto à esquerda (até ~46% da largura) sobre máscara que escurece da esquerda. —
   Legibilidade sem cobrir a arte. *(spec Plano 5 §4)*
7. **Rolagem só onde há conteúdo que cresce**, com as barras discretas de `tokens.css`. Cabeçalho e ações fixos. —
   A ação principal não pode sumir rolando.

### 1.3 Estados

Todo componente que mostra dados tem os cinco estados desenhados: **carregando, vazio, erro, normal, desabilitado**.

1. **Carregando:** `Skeleton` no formato do conteúdo (não spinner solto) quando a espera for > ~300ms; o conteúdo
   revela com 2px de desfoque em `--duration-slow`. Abaixo de ~300ms, nada. — Esqueleto reduz a sensação de espera;
   piscar um carregamento de 100ms incomoda. *(NN/g: https://www.nngroup.com/articles/skeleton-screens/ e
   https://www.nngroup.com/articles/response-times-3-important-limits/)*
2. **Mais de ~10s:** mostrar progresso real (barra `scaleX`, contagem "12 de 340") e deixar cancelar. — Sem
   progresso a pessoa acha que travou. *(NN/g, response times)*
3. **Vazio:** dizer o que falta e dar a ação que resolve (ex.: "Nenhum emulador. [Procurar instalados]"). Nunca
   tela em branco. — Estado vazio é a primeira tela de quem chega. *(NN/g:
   https://www.nngroup.com/articles/empty-state-interface-design/)*
4. **Vazio por filtro ≠ vazio de verdade:** no primeiro, oferecer "Limpar filtros". — São problemas diferentes.
5. **Erro:** no lugar do conteúdo que falhou, com o que houve, o que fazer e "Tentar de novo". — Ver 1.5.
6. **Desabilitado:** `disabled` (ou `aria-disabled="true"` quando precisa continuar focável para explicar), opacidade
   0.5, e o motivo visível ao lado ou em `Tooltip` (ex.: "Precisa do Prisma instalado"). — Botão apagado sem motivo
   parece defeito. *(spec Plano 8 §5)*
7. **Hover:** só muda cor/fundo/brilho (`--surface-2`, `filter: brightness(1.08)`), entra em `--duration-fast` e sai
   em `--duration-medium`. Nada sobe nem inclina. — Hover é dica, não evento. *(spec Plano 5 §7)*
8. **Foco:** contorno de 2px em `--primary` com `outline-offset` 2–3px, só em `:focus-visible`. Nunca
   `outline: none` sem substituto igual ou mais visível. — O teclado precisa ver onde está. *(WCAG 2.4.7)*
9. **Pressionado:** `scale(0.97)` em `--duration-quick` (já no `.btn`). — Resposta ao toque em até 100ms.
10. **Selecionado ≠ focado:** seleção usa o contorno 2px primária afastado 3px; foco usa o mesmo desenho, mas os dois
    podem coexistir em itens diferentes. Indicar seleção também por algo além da cor (`aria-selected`,
    `aria-current`, marcador). — Cor sozinha não chega a quem não distingue cores. *(WCAG 1.4.1)*

### 1.4 Formulários e diálogos

1. **Diálogo modal sempre em `DialogFrame`:** `role="dialog"`, `aria-modal="true"`, título em `<h2>`, foco inicial no
   primeiro campo (ou `data-autofocus`), Tab preso dentro, Esc fecha, clique no fundo fecha, foco volta a quem abriu.
   — Tudo isso já está pronto e testado lá. *(WAI-ARIA APG, dialog modal:
   https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)*
2. **Botões no rodapé, à direita: secundário (`outline`/`ghost`) à esquerda, primário (`solid`) por último.** — Padrão
   do Windows; a mão já vai para lá. *(Microsoft, dialogs:
   https://learn.microsoft.com/en-us/windows/apps/design/controls/dialogs-and-flyouts/dialogs)*
3. **Rótulo do botão é o verbo do que acontece** ("Remover emulador", "Varrer agora"), nunca "OK"/"Sim". O secundário
   é "Cancelar" ou "Voltar". — A pessoa decide lendo só o botão. *(Microsoft, dialogs; NN/g confirmation:
   https://www.nngroup.com/articles/confirmation-dialog/)*
4. **Confirmar só o que destrói e não volta** (apagar arquivo, remover pasta de ROMs com jogos). O resto age na hora. —
   Confirmação demais vira clique automático. *(NN/g, confirmation dialog)*
5. **Preferir desfazer a confirmar:** remover da lista, ocultar, desmarcar → agir e mostrar `Toast` com "Desfazer". —
   Desfazer não interrompe e protege igual.
6. **Ação destrutiva com cor e posição próprias:** não é o botão padrão do Enter. — Evita apagar por reflexo.
7. **Todo campo tem `<label>` visível** (placeholder não é rótulo); campos em `.field` (pílula, ou raio 4px no
   textarea), foco com contorno na primária. — Placeholder some ao digitar. *(WCAG 3.3.2)*
8. **Validação ao sair do campo ou ao enviar, não a cada tecla;** erro embaixo do campo, com `aria-invalid` e
   `aria-describedby`, tremor de 6/8px. — Erro antes de terminar de digitar irrita. *(GOV.UK error message:
   https://design-system.service.gov.uk/components/error-message)*
9. **Guardar sem botão quando possível** (configurações gravam ao mudar, com feedback discreto). Diálogos de edição
   com "Salvar" mantêm o rascunho se fechar por engano, ou avisam antes. — Não perder o que a pessoa digitou.
10. **Diálogo sem rolagem dupla:** corpo rola, cabeçalho e rodapé fixos. — Botão de salvar sempre à vista.

### 1.5 Feedback e erros

1. **Toda ação responde em até 100ms** (pressão, troca de texto "Jogar" → "Abrindo…" → "Jogando"). — Abaixo de 0,1s
   parece instantâneo. *(NN/g, response times)*
2. **Mensagem de erro = o que houve + o que fazer**, em linguagem da pessoa, sem código cru, sem culpar. Ex.: "Não
   achei o exe do RetroArch. Aponte o arquivo de novo." — *(NN/g:
   https://www.nngroup.com/articles/error-message-guidelines/)*
3. **Erro perto de onde aconteceu:** campo → embaixo do campo; seção → no lugar dela; ação em segundo plano → `Toast`
   com `data-tone="error"`. — A pessoa olha onde agiu. *(GOV.UK error message)*
4. **Texto de erro vem de `errorText()`** (`src/data/errors.ts`) e do i18n, nunca a mensagem crua do Rust. —
   Consistência e tradução.
5. **Toast:** canto inferior direito, até 360px, empilha, some sozinho (sucesso em 5 s, erro em 10 s) e tem no
   máximo uma ação ("Desfazer", "Abrir"). O mesmo aviso repetido não empilha: o que está na tela recomeça o tempo.
   Só fica até fechar o que pede `duration: 0` (ex.: biblioteca recuperada). — Toast é aviso, não lugar de decisão;
   erro que não some vira pilha de ruído (2026-11-25, pedido dela).
6. **Sucesso silencioso quando o resultado já aparece** (o jogo entrou na lista). Toast só quando o resultado está
   fora da vista. — Aviso demais vira ruído.
7. **Avisos lidos por leitor de tela:** toasts e mudanças de status em região `aria-live="polite"`; erro bloqueante em
   `role="alert"`. *(WCAG 4.1.3)*
8. **Nada some sem rastro:** operação longa que falhou deixa marca (ex.: pasta não marcada como varrida) e caminho
   para tentar de novo. — Erro silencioso é o pior erro.

### 1.6 Movimento

1. **Toda duração e curva vem de token** (`var(--duration-*)`, `var(--ease-*)` no CSS; `DUR`, `EASE_SMOOTH`,
   `EASE_BOUNCE` em `motion/react`). O teste `src/test/transitions.test.ts` cobra no CSS. — Um ritmo só no app.
2. **Tabela de uso:**
   | Token | Valor | Uso |
   |---|---|---|
   | `--duration-micro` | 80ms | atraso de intenção do tooltip, tremor |
   | `--duration-quick` | 150ms | fechar menu/diálogo, troca de texto, pressão |
   | `--duration-fast` | 250ms | abrir menu/diálogo, troca de página, abas, hover, cor |
   | `--duration-medium` | 350ms | fechar painel/toast, saída do hover |
   | `--duration-slow` | 400ms | abrir painel, revelar depois do skeleton |
   | `--duration-very-slow` | 500ms | anel e barra de conquistas, destaque |
   | `--duration-stagger` | 40ms | entre itens (máx. 7–10 itens escalonados, `STAGGER_MAX`) |
3. **Fechar é mais rápido que abrir** e nunca tem atraso nem quique. — A pessoa já decidiu sair. *(Fluent motion:
   https://fluent2.microsoft.design/motion)*
4. **Curva padrão `--ease-smooth-out`;** `--ease-bounce` só em entradas pequenas (selo, favorito). — Quique em
   painel grande parece brinquedo.
5. **Animar só `transform`, `opacity` e `filter`** (barra de progresso com `scaleX`). — Largura/altura/posição
   provocam reflow e queda de quadros na grade de 1000 jogos.
6. **Nada bloqueia a ação:** clique no meio da animação vale na hora. — Animação nunca pode deixar o app mais lento.
7. **Reduced motion:** as durações dos tokens viram 0 (já em `tokens.css`); `motion/react` dentro de
   `<MotionConfig reducedMotion="user">`; laços infinitos (pulso, brilho, equalizador) param no `@media
   (prefers-reduced-motion: reduce)` do próprio CSS; na TV o anel pula em vez de deslizar e a troca de tela vira fade.
   — Movimento causa enjoo em parte das pessoas. *(WCAG 2.3.3; web.dev:
   https://web.dev/articles/prefers-reduced-motion)*
8. **Troca de cor em 250ms** pela regra global `--tx-color`; quem declara `transition` própria inclui
   `var(--tx-color)` na lista. — Senão a troca de paleta pula nesse elemento.

### 1.7 Controle e teclado (tela cheia/TV e overlay)

1. **Palco 1920×1080 escalado** (`Stage`, `--k`), margens laterais de 96px (zona segura) e barra de dicas de 84px
   embaixo. — A TV corta as bordas. *(Android TV layouts:
   https://developer.android.com/training/tv/start/layouts)*
2. **Sempre um, e só um, foco visível:** o anel único que desliza (raio do elemento) ou a barra vertical
   (`data-ring="bar"`) em listas e menus. — No sofá não há mouse; sem foco a pessoa se perde. *(XAG 112/113:
   https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/113)*
3. **Foco nunca fica fora da tela nem coberto** (barra de dicas, gaveta): o contêiner rola até ele com margem. —
   *(WCAG 2.4.11: https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html)*
4. **Ordem espacial previsível** pelo motor de `src/tv/focus` (feixe; sem candidato, tranco e fica). Nada de
   `tabIndex` positivo. — A direção apertada é a direção que o foco vai.
5. **Mapa fixo de botões em toda tela:** A confirma, B volta, X detalhes/opções, Y filtros, Start menu, Select menu do
   jogo focado, LB/RB seções ou abas. Uma tela não reaproveita um botão para outra coisa sem mostrar na barra de dicas. — Memória muscular.
   *(spec Plano 8 §3)*
6. **B sempre volta um nível** e, no topo, não sai do app sem perguntar. Overlay: B/Esc fecha; gavetas: B fecha e
   aplica. — Saída garantida evita armadilha de foco. *(Game Accessibility Guidelines:
   https://gameaccessibilityguidelines.com/basic/)*
7. **Ao voltar, o foco volta ao item que abriu** a tela; ao abrir uma tela, foco no item principal (ex.: Jogar). —
   Não fazer a pessoa navegar de novo.
8. **Barra de dicas mostra só as ações válidas agora,** com o ícone do controle em uso (Xbox/PlayStation/Nintendo,
   pelo último que mandou entrada). — Dica que não funciona ensina errado.
9. **Tamanhos na TV (em px do palco):** texto de corpo ≥ 20px, rótulos ≥ 15px, linha de opção 78px, alvos ≥ 48px.
   — Lido a 3 metros. *(Android TV; números de referência, sem fonte primária única)*
10. **Teclado na janela:** tudo que o mouse faz, o Tab faz; Esc fecha o que está por cima (e só ele); atalhos globais
    quietos com diálogo aberto (`modalOpen()`). — Acessibilidade e quem usa teclado. *(WCAG 2.1.1, 2.1.2)*
11. **Repetição ao segurar:** ~350ms de atraso, depois ~90ms. — Rápido sem pular itens.
12. **Mouse e teclado na TV** (pela peça comum `src/tv/focus`, nunca tela por tela): passar o mouse foca sem rolar,
    clicar é o A, a roda anda como o direcional e cada dica da barra é clicável com a ação do botão dela. Só movimento
    real do cursor move o foco (o Chromium manda `mousemove` parado quando a tela rola). Os ícones continuam os do
    controle. Elemento `[data-f]` não leva `onClick` próprio: o clique já chega como A. — Quem não tem controle
    também usa, sem o mouse parado roubar o foco. *(Plano 19, item 17)*

### 1.8 Acessibilidade (WCAG 2.2 AA)

1. **Contraste:** texto ≥ 4,5:1 (texto grande ≥ 3:1); ícone, borda de campo e anel de foco ≥ 3:1 contra o fundo. A
   paleta já passa por `ensureContrast` (3:1); texto sobre a primária usa `--on-primary`. `--text-dim` sai do tema
   com 4,5:1 sobre `--surface-2` e `--line-field` com 3:1 sobre `--bg` (teste em `theme.test.tsx`); ainda assim
   `--text-dim` só em texto secundário, nunca em informação essencial pequena. — *(WCAG 1.4.3, 1.4.11)*
2. **Nome acessível em todo controle:** botão de ícone com `aria-label` (o `Button` avisa no dev), imagem com `alt`
   (decorativa: `alt=""`), campo com `<label>`. — Leitor de tela lê "botão" sem nome. *(WCAG 4.1.2)*
3. **HTML semântico primeiro:** `<button>` para ação, `<a>` para ir a outro lugar, `<ul>/<li>` para listas, `<h1>`–
   `<h3>` em ordem, `<main>`/`<nav>`/`<aside>`. ARIA só onde o HTML não basta. — *(WCAG 1.3.1)*
4. **Abas e segmentados:** `role="tablist"`/`tab`/`tabpanel` com `aria-selected`, ou `aria-pressed` em grupo de
   botões; setas andam entre eles. — O leitor anuncia "aba 2 de 6".
5. **Alvo de clique ≥ 24×24px** (o `btn-sm` tem 32px); na TV ≥ 48px. Ícones pequenos ganham área por padding. —
   *(WCAG 2.5.8: https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)*
6. **Foco visível e com área:** contorno de 2px, não só mudança de cor de fundo. — *(WCAG 2.4.7, 2.4.13 como meta)*
7. **Não depender só de cor:** raro tem barra/ícone além da cor; status de amigo tem texto além da bolinha; erro tem
   texto além do vermelho. — *(WCAG 1.4.1)*
8. **Texto ampliável:** com zoom de 200% e espaçamento de texto aumentado nada some nem sobrepõe; nada de altura fixa
   em caixa de texto. — *(WCAG 1.4.4, 1.4.12: https://w3c.github.io/wcag/understanding/text-spacing)*
9. **Tempo:** nada some antes de a pessoa ler: erro fica 10 s, o dobro do aviso comum, e o ponteiro ou o foco em
   cima seguram o tempo. Conteúdo que troca sozinho (o destaque "continuar jogando") tem botão de pausar e para no hover e no
   foco. — *(WCAG 2.2.1, 2.2.2)*
10. **Movimento:** ver 1.6.7; nada pisca mais de 3 vezes por segundo. — *(WCAG 2.3.1)*

### 1.9 Textos em PT e EN

1. **Todo texto visível passa por `useT()`** com chave em `src/data/i18n/pt-BR.json` e `en.json`, no mesmo commit;
   o teste `i18n.test.ts` cobra as duas. Exceções: marca ("Prisma Launcher") e nomes de teclas. — Nenhuma tela meio
   traduzida.
2. **Conferir nos dois idiomas:** o português é ~20–30% mais longo que o inglês. Nada de largura fixa em botão, aba,
   chip ou coluna com texto; deixar quebrar ou crescer, e reticências (`text-overflow: ellipsis` + `title`) só em
   nome de jogo/arquivo, nunca em rótulo de ação. — Texto cortado esconde a ação. *(W3C i18n quick tips:
   https://www.w3.org/International/quicktips/; https://frontendchecklist.io/rules/i18n/text-expansion)*
3. **Frase inteira numa chave,** com variáveis (`{n} jogos`), nunca colar pedaços. Plural com as formas dos dois
   idiomas. — A ordem das palavras muda entre línguas.
4. **Datas, números e durações por `Intl`** com o idioma ativo (`Intl.DateTimeFormat`, `NumberFormat`,
   `RelativeTimeFormat`). — "1.234" e "1,234" querem dizer coisas diferentes. *(ECMA-402:
   https://402.ecma-international.org/5.0/)*
5. **Tom:** português do Brasil, direto, segunda pessoa sem "você" sobrando, verbos no infinitivo nos botões
   ("Salvar", "Varrer agora"). Mesmo termo para a mesma coisa em todo o app (Biblioteca, Coleções, Capturas,
   Conquistas, Emuladores, Amigos). — Termos trocados parecem funções diferentes.
6. **Manuais e guia** (`docs/guide/GUIA.md` e `GUIDE.md`) mudam no mesmo commit quando algo que o jogador vê muda.
7. **Singular com `_one`:** chave `x` e `x_one`; `t("x", { count })` escolhe sozinho ("1 jogo", "2 jogos").

### 1.10 Peças prontas (Plano 13, 2026-11-17)

Usar estas antes de escrever uma nova:

1. **Confirmar o que destrói:** `useConfirm()` (`desktop/edit/ConfirmDialog.tsx`) devolve `[confirm, node]`;
   `await confirm({ title, message, confirmLabel })`. Rótulo com o verbo; Esc e Cancelar devolvem `false`.
2. **Erro de carga:** `<LoadError error onRetry />` (`ui/LoadError.tsx`) no lugar do conteúdo, com o texto de
   `errorText()` e "Tentar de novo". Nunca mostrar falha como lista vazia.
3. **Erro curto ao lado do controle:** classe `.err-text` (ícone `AlertIcon` + texto, cor de erro) com `role="alert"`.
4. **Toast com ação:** `toast.show(msg, { action: { label, onClick } })`; erro e aviso com ação ficam 10 s,
   o resto 5 s (`duration: 0` fixa até fechar); o mesmo aviso de novo não empilha; o ponteiro ou o foco em cima seguram o aviso.
5. **Menus em `Popover`** (o de botão direito é o `ContextMenu`, 2.12): `role="menu"` ganha foco no item marcado (ou no primeiro), setas/Home/End andam, Esc,
   clique fora e Tab para fora fecham. Item marcado mostra `CheckIcon`, não só a cor.
6. **Painel por cima dentro de um diálogo** (ex.: Baixar metadados, "Descartar?"): o resto fica `inert`, o foco entra
   no painel, Esc fecha só o painel e o foco volta ao botão que o abriu.
7. **Abas:** `role="tablist"`, só a aba ativa com `tabIndex=0`, setas/Home/End trocam e levam o foco; erro da aba
   com marca visual e texto `.sr-only`.
8. **Foto de pessoa ao lado do nome:** `<Avatar decorative />` (o nome já está escrito; o leitor não repete).
9. **Ícones:** só de `ui/icons.tsx` (`ArrowLeftIcon`, `PlayIcon`, `ChevronLeft/RightIcon`, `CheckIcon`, `PlusIcon`,
   `CloseIcon`, `RefreshIcon`...). Nada de ✓ ✕ › ▶ ← no texto nem nas chaves de tradução. Na TV, `size="1em"`
   acompanha o texto.
10. **TV:** dicas da barra só com ações que existem; teclado na tela com `KeyboardHints`; cartão que não reage ao A
    leva `data-inert`.
11. **Caixa de seleção:** `.check` ou dentro de `.edit-check`/`.dialog` já sai com o desenho da casa; opção que
    depende de outra desligada leva `data-disabled` no `<label>`.
12. **Janela sem moldura:** `<WindowControls />` (`ui/WindowControls.tsx`) traz minimizar, maximizar/restaurar e
    fechar com `aria-label`; o estado e as ações vêm de `useWindowFrame()` (`data/window.ts`, a fronteira do Tauri),
    que marca `data-window-active` no `<html>` para apagar a barra quando a janela não está na frente. Arrastar e duplo clique vêm de `data-tauri-drag-region` no fundo da barra e nos itens que não são
    controle (marca, espaçador). O Tauri só arrasta pelo próprio elemento marcado, então os filhos da marca e do
    título levam `pointer-events: none`. Fechar passa pelo mesmo pedido do X do Windows. Janela secundária usa a faixa
    `.win-strip` (32px) com `.win-title`.

---

## 2. Telas aprovadas

Estas telas foram aprovadas pela usuária. Telas novas parecidas copiam os padrões daqui. Quando o código diverge do
mock aprovado, vale o mock (divergências na seção 4).

### 2.1 Visual base: direção C "Noite editorial" (2026-11-13)
- Mock: aba C de `docs/superpowers/specs/assets/2026-11-13-plano-5-mock.html`; spec
  `docs/superpowers/specs/2026-11-13-plano-5-visual-design.md`.
- Azul-noite chapado (`--bg #0c131b`, `--surface #121b25`, `--surface-2 #16202b`, `--line #1c2733`), linhas finas de
  1px, títulos grandes e leves em Sora 200–300, menu no topo com sublinhado de 2px deslizante, botões em pílula.
- **Cores mantidas:** presets (`prisma` e as seis cores da Gema: `vermelho`, `laranja`, `amarelo`, `verde`, `azul`, `roxo`, cada uma com o ícone da janela e da bandeja na sua cor; os antigos `violeta`, `lagoa`, `floresta` viram `roxo`, `azul`, `verde`), cor personalizada, tom neutro (neutro,
  quente, frio) e modo "cor do jogo" (`GameColorScope`). Toda tela nova funciona com qualquer um deles e no tema
  claro.
- **Animação em tudo**, com os tokens da seção 1.6: troca de página com 8px de deslize + 3px de desfoque, entrada
  escalonada, reflexo diagonal na capa (`--duration-sheen` 700ms, uma vez), números que deslizam 4px
  (`AnimatedNumber`), anel/barra de conquistas em 500ms, segmentado com indicador deslizante (`Segmented`, `.seg`).
- Seleção na grade: contorno 2px na primária afastado 3px. Seções numeradas em mono com o número na primária
  (`01 SESSÕES`).

### 2.2 Conquistas na janela: direção A "Estante" (2026-11-16)
- Mock: `docs/superpowers/specs/assets/2026-11-16-conquistas-mock.html` (aba A). Código:
  `src/desktop/achievements/AchievementsPage.tsx`, `GameAchievements.tsx`, `achievements.css`.
- Jogos à esquerda (`aside.achp-side`, `ul.achp-games`, linhas `achp-row`), conquistas do escolhido à direita em
  ladrilhos (`achp-tile`). Soma grande em Sora 200 52px (`achp-big`).
- Filtros Todas / Desbloqueadas / Bloqueadas / Raras e ordem Recentes / Raridade / Nome em segmentados.
- **Rara = raridade < 10%** (`isRare` em `src/desktop/game/achievements.ts`), barra e destaque na terciária
  (`.is-rare`).
- **Secreta borrada** (`achp-secret`, `blur(5px)`) até o botão Revelar (`achp-reveal`).
- Ladrilhos entram com `achp-up` em `--duration-medium`, escalonados; barras crescem em 500ms; tudo para no reduced
  motion.
- Grade virtualizada por fileira (só as à vista existem): a entrada vale para a primeira tela e para troca de filtro
  ou ordem; fileira que chega rolando aparece pronta (`no-enter`). Na TV também, com a fileira do foco sempre montada.

### 2.3 Conquistas na TV (2026-11-16)
- Mesmo mock (parte TV). Código: `src/tv/screens/Achievements.tsx` (`tv-achs`, cartões `tv-acard`, ladrilhos
  `tv-at`, painel de detalhe `tv-adet`).
- Visão geral com cartões dos jogos → grade de conquistas do jogo com painel de detalhe do item em foco.
- Controles aprovados no mock: **LB/RB trocam de jogo, A revela secreta, B volta, Y filtro, X ordem**. Abre pelo item
  Conquistas do menu e pelo cartão "Ver todas" no fim da faixa da página do jogo (aí B volta à página).
- Entradas em cascata com `--i` limitado (cartões até 12, ladrilhos até 16).

### 2.4 Abertura e transições de tela cheia (2026-11-28)
- Protótipo: `docs/logo/animacoes.html` (escolhidas: abertura **4 · Leque de cor**, tela cheia **B · Cor domina / cores
  voltam**). Código: `src/ui/LogoMotion.tsx`, `src/ui/logoMotion.css`, `src/tv/Stage.tsx`.
- **Abertura** (`OPEN_MS` 2,77s): as fatias abrem do centro em sentido horário numa cor só, as seis cores se espalham a
  partir da fatia daquela cor, o nome entra embaixo, tudo encolhe e some. O app monta quando o nome termina (1,87s).
- **Entrar** na tela cheia (1,21s): Gema colorida, uma cor toma as seis fatias e a Gema cresce. **Sair** (1,11s): Gema
  daquela cor, as cores voltam, ela encolhe e some. Sem o nome. A cor é sorteada; a saída repete a da última entrada.
- **Cores:** as de `docs/logo/gerar.py` (OKLCH), com `light-dark()` para o tema claro. Nome: `docs/logo/nome.svg` em
  SVG inline, "PRISMA" em `--text` e "LAUNCHER" em `--text-2`.
- Gema `clamp(96px, 16vmin, 180px)`, nome `clamp(150px, 25vmin, 281px)`. Curvas: saída
  `cubic-bezier(0.22,1,0.36,1)` (= `--ease-smooth-out`) e entrada `cubic-bezier(0.64,0,0.78,0)`. Com reduced motion,
  sem a sequência (`reducedMotion()`).

### 2.5 Emuladores no estilo Playnite (2026-11-17)
- Spec `docs/superpowers/specs/2026-11-17-plano-12-emuladores-design.md`, mock
  `docs/superpowers/specs/assets/2026-11-17-emuladores-mock.html`. Código: `src/desktop/settings/emulators/`
  (`EmulatorsPage.tsx`, `emulators.css`).
- Página própria aberta de Configurações → Emuladores (`.settings[data-wide]`, até 1120px).
- Lista de emuladores à esquerda (`emu-list`, `emu-row`, **com o ícone do próprio exe**), emulador escolhido à direita
  (`emu-layout`: `minmax(240px, 300px) 1fr`, uma coluna abaixo de 860px).
- Perfis como cartões que abrem (`emu-prof`, `emu-prof-head`, `emu-prof-toggle`, `[data-open]`, `[data-off]`); no
  RetroArch um perfil por core com o nome "Core (Plataforma)"; core não instalado aparece apagado com o motivo.
- Campos com `.field` de `ui/fields.css` em grade (`emu-grid`, `emu-fld`); pré-visualização do comando em mono.
- Padrão por plataforma; pastas de ROMs com plataforma, emulador e agenda (ao abrir, diário, à mão); aba ROMs separada
  em Adicionar jogos; ação "Emulador" no Editar jogo.
- Não voltar ao modelo "um emulador fixo por plataforma".

### 2.6 Overlay dentro do jogo (2026-11-17)
- Spec `docs/superpowers/specs/2026-11-17-plano-11-overlay-design.md`, mock
  `docs/superpowers/specs/assets/2026-11-17-plano-11-overlay-mock.html`. Código: `src/overlay/` (`OverlayWindow.tsx`,
  `nav.ts`, `overlay.css`).
- Palco 1920×1080 escalado como a TV; fundo = foto do jogo borrada (`blur(18px) brightness(0.55)`, escala 1.03) com
  véu radial. É a **única tela com vidro** (`--glass`, `--edge`).
- Abas na ordem Principal, Social, Prisma, Conquistas, Capturas, Navegador (`nav.ts`); Prisma some sem a integração.
- Abre por toque no Guia ou **Shift+Tab** (como na Steam); Esc/B fecha; LB/RB trocam de aba; reaproveita `Glyph` e
  peças da TV.
- Tempos do mock em variáveis `--ov-*` e curvas `--eso` (= `--ease-smooth-out`) / `--esi`; fechar anima 180ms
  (`CLOSE_MS`) antes de esconder a janela.

### 2.7 Amigos em janela própria (2026-11-17)
- Specs `docs/superpowers/specs/2026-11-16-plano-10-social-design.md` e
  `2026-11-17-plano-10c-janela-e-perfil-design.md`; mock
  `docs/superpowers/specs/assets/2026-11-16-plano-10-social-mock.html`. Código: `src/desktop/friends/FriendsWindow.tsx`,
  `src/social/*`, `social.css`.
- Janela Tauri própria (900×640, mínimo 560×420, lembra posição); **fechar só esconde**, o serviço segue.
- `<main className="friends-window">` dentro de `MotionConfig reducedMotion="user"`.
- Cabeçalho com a minha foto, nome e status; clicar abre o editor de perfil (foto, nome, status, recado).
- Status com cor da bolinha **e** texto: Disponível, Ausente, Ocupado (silencia avisos), Invisível.
- Lista de conversas à esquerda, conversa à direita; fotinha `.av` (`--sz`), ícones `svg.si` 18px de traço 1.7.
- Movimento do mock: bolha entra (`soc-bubIn`), sobe (`soc-fadeUp`), brilho (`soc-glow`, `soc-sheen`); laços param
  no reduced motion.
- Na tela cheia, Amigos é aba do Início (LB/RB) e a troca de conversa é pelo direcional na lista.

### 2.8 Tela cheia / TV (base, Plano 8)
- Spec `docs/superpowers/specs/2026-11-16-plano-8-tela-cheia-design.md`, mock
  `docs/superpowers/specs/assets/2026-11-16-plano-8-tela-cheia-mock.html`. Código: `src/tv/`.
- Palco 1920×1080, margens de 96px, barra de dicas `tv-hints` de 84px (Geist 500 20px, `--text-2`, dicas entrando em
  cascata), controle em uso à direita em mono.
- Herói com crossfade de arte; fileiras horizontais; página do jogo com nome em Sora 200 120px e cartão "Seu jogo"
  fixo à direita.
- Linhas de opção (`OptionRow`) de 78px: nome, descrição, valor à direita; liga/desliga e ciclo `‹ valor ›`.
- Troca de tela desliza 48px na direção do movimento; reduced motion vira fade e o anel pula.

### 2.9 Configurações na janela: página única (2026-11-18)
- Spec `docs/superpowers/specs/2026-11-18-configuracoes-design.md`, mock (aba C)
  `docs/superpowers/specs/assets/2026-11-18-configuracoes-mock.html`. Código: `src/desktop/settings/` (`layout.tsx`
  com `Row`, `Check`, `Group`, `Category`, `Opt`; `SettingsPage.tsx`; `settings.css`).
- Página única: coluna fixa à esquerda (`.set-aside`, 248px) com Voltar, título em Sora 200, **Buscar** (`.field`,
  Ctrl+F) e índice numerado que acompanha a rolagem (`aria-current`, borda de 2px na primária; ↑↓/Home/End, Enter
  leva o foco ao título da categoria). Conteúdo até 820px.
- Sete categorias na ordem Geral, Aparência, Biblioteca, Emuladores, Integrações, Social, Avançado; título
  `01 Geral` em Sora 200 32px com o número mono na primária; grupos com rótulo mono de 11px sobre a linha.
- Linha de opção: nome (14px) e dica (12px, `--text-dim`) à esquerda, controle à direita; `stack` põe o controle
  embaixo; `sub` recua 28px a opção que depende da de cima (e ela apaga quando a de cima está desligada). Caixas de
  seleção com a caixa antes do nome.
- A busca filtra pelo texto da linha, do grupo e da categoria, sem acento e sem caixa; some o grupo e a categoria sem
  linha que bata; nada encontrado mostra o texto e **Limpar busca**. Esc no campo limpa; fora dele, volta.
- Categorias entram com `set-in` (8px, `--duration-medium`, escalonadas). Opção nova entra numa categoria e num
  grupo existentes, com `Row`/`Check`; as mesmas peças aparecem empilhadas na Boas-vindas.
- Navegador (2026-11-25): grupo **Navegador** em Geral, com uma `Check` "Bloquear anúncios no navegador" (ligada
  quando a chave `browser.adblock` não existe) e a dica de uma linha. Na TV é um `OptionRow` toggle com a mesma dica,
  logo depois da bandeja, na seção Geral. Sem tela nova: o bloqueador não tem interface própria.

---

### 2.9 Barra de título própria (2026-11-18)
- Mock: opção A de `docs/superpowers/specs/assets/2026-11-18-barra-titulo-mock.html`. Código: `desktop/TopBar.tsx`,
  `desktop/shell.css`, `ui/WindowControls.tsx`, `desktop/friends/FriendsWindow.tsx`.
- Sem a moldura do Windows (`decorations: false` na principal e em Amigos). A barra de cima é a barra da janela,
  como Steam e Playnite: botões no canto direito depois de uma linha de 1px em `--line`; fechar fica na cor de erro
  (fundo `--danger` a 18%) no hover; janela inativa apaga marca e botões para `--text-dim`.
- Cabe na janela mínima (1024×640) em PT e EN: abaixo de 1520px, margens 24px, intervalos 12px, busca 180px e só o
  símbolo da marca; abaixo de 1280px, menu só com ícones de 36px (nome em `title` e no leitor de tela), sublinhado
  e contador de não lidas mantidos. A coluna da `.shell` é `minmax(0, 1fr)`: nada empurra a página de lado.
- Amigos: faixa fina `.win-strip` de 32px com símbolo + "Amigos" e botões de 40×28; o X só esconde.

### 2.10 Lojas e Instalar (2026-11-21)
- Sem mock próprio: peças que já existem. Código: `desktop/settings/Stores.tsx` (grupo "Lojas" em Integrações, dentro de
  `Group` e `Row`, botões `outline` `edit-btn`) e `desktop/game/ActionRow.tsx`.
- Uma linha por loja: nome, estado na dica ("Conectada como …", "Não conectada") e Entrar/Sair à direita; Sair não pede
  confirmação (não apaga jogo nenhum). O erro da última atualização vem na dica da loja, em `.err-text role="alert"`,
  com o que fazer. "Atualizar agora" desligado traz o motivo em `title`.
- Jogo comprado e não instalado (Steam, Epic, GOG): o botão principal `solid` é **Instalar** (ícone de seta) no lugar
  de Jogar, com `title` "Instalar na Epic" e aviso "Abrindo a Epic…". Outras fontes não instaladas seguem com o Jogar
  desligado e o motivo.
- Plano 19 (item 8): abaixo de cada loja, uma linha recuada (`Choice` com `sub`, `Segmented`) "Todos os jogos da conta" /
  "Só os instalados"; o padrão é "Todos". A dica única do grupo explica que nada é apagado.
- Plano 19 (item 9): a Boas-vindas reaproveita as peças de Configurações com `bare` (sem o título do grupo, que o passo
  já tem): `Stores bare` (login + escolha, sem "Atualizar agora"), `Keys bare`, `Hltb bare`, `Backloggd bare`. O passo
  "Serviços" junta HLTB, Backloggd e um texto do PCGamingWiki (sem chave nem conta). Tudo pulável.

### 2.11 Faixa de destaque do jogo (2026-11-21)
- Mock aprovado: `docs/superpowers/specs/assets/2026-11-21-faixa-destaque-mock.html`. Peça única `src/ui/Band.tsx` +
  `band.css` (`BandMeta`, `BandStats`, `lastSessionText`), usada na página do jogo (`Hero`), no destaque da Biblioteca
  (`ContinueStrip`), no Início da TV e na página do jogo da TV.
- O logo enche a largura da linha de dados e para numa altura máxima (`--band-logo-h`), colado à esquerda embaixo; sem
  logo, o nome em Sora 200, até 2 linhas. Sem rótulo visível ("Continuar jogando" fica só no `aria-label`).
- Dados em mono, caixa alta, espaçados: ano, estúdio, gêneros, loja, com reticências; "● Última sessão · quando · duração"
  sempre inteira, ponto na cor secundária quando instalado. Números "Conquistas" (estrela em 100%; some sem conquistas)
  e "Tempo total", sem fundo nem borda.
- Só o Jogar é `solid`. Na página do jogo o resto das ações (manual, launcher, escolher metadados, Backloggd, aviso de
  arte sem cor) mora no botão "⋯" (`MoreMenu`, `Popover` + `.sort-menu`).

### 2.12 Menu de botão direito do jogo (2026-11-21)
- Mock aprovado: `docs/superpowers/specs/assets/2026-11-21-menu-contexto-mock.html` (as bolinhas de origem são só
  do mock). Peça genérica `src/ui/ContextMenu.tsx` (`.popover.cmenu` em `components.css`, linhas de 32 px), itens em
  `src/desktop/menu/GameMenu.tsx`; `GameMenuProvider` no `Shell` guarda o menu aberto, a confirmação e o nome da
  coleção nova (o menu fecha antes da ação rodar).
- Abre no cartão da Grade, na linha do Detalhe, na faixa de destaque e no herói da página; o botão direito também
  seleciona o jogo. Tecla Menu ou Shift+F10 abre no item focado. Setas/Home/End andam, → abre submenu, ← e Esc voltam,
  Tab fecha; ao fechar por teclado ou escolha o foco volta a quem abriu.
- Abre no ponteiro e vira perto das bordas (`placeMenu`); submenu abre à esquerda sem espaço; rola em janela baixa.
- Item que não se aplica some (`false` na lista; separadores sobrando caem em `cleanEntries`). Bloqueado fica à vista,
  `aria-disabled`, com o porquê no próprio texto ("Prisma fechado: abra o Prisma para mudar"). Marcáveis usam
  `menuitemcheckbox`/`menuitemradio` com `CheckIcon`. Jogar em negrito (`main`); Desinstalar e Remover em perigo e
  sempre confirmam.
- Grade: Ctrl+clique marca, Shift+clique marca o intervalo, Esc desmarca; o menu de um jogo marcado é o do grupo, com
  cabeçalho mono "N jogos selecionados".
- TV: **Select** abre a gaveta direita (`src/tv/overlays/GameMenu.tsx`) com os mesmos itens, ordem e grupos, para o
  cartão focado em qualquer tela ou para o jogo da página aberta. A lista e as regras ficam em `src/ui/gameMenu.tsx`
  (`useGameEntries` com um `MenuHost` por lugar); a janela e a TV só trocam o que cada uma tem. Submenu, confirmação
  (foco começa em Cancelar), nome de coleção e Prisma (as linhas de `GameOptions`) abrem como níveis dentro da
  gaveta; B volta um nível e o foco volta ao item que abriu; Select fecha. Fora da TV: copiar nome, pastas, atalho,
  trocar arte, metadados além de "baixar os que faltam", Ir para sessões/capturas e a seleção de vários jogos.
  Select deixou de abrir as Conquistas na página do jogo (o bloco Conquistas leva a elas).

### 2.13 Links com ícones em Dados (2026-11-25)
- Mock aprovado: `docs/superpowers/specs/assets/2026-11-25-links-dados-final.html` (estilo "na placa"; a folha
  `2026-11-25-links-icones-vetor.html` tem todos os ícones). Formas dos logotipos do Simple Icons (CC0), uma cor só
  (`--text-2`); site sem ícone ganha a inicial na placa.
- Janela: Links é a primeira linha de Dados, só ícones: placa 34 px, raio 9 px, fundo `--surface-2`, ícone 18 px.
  Mouse ou foco: escala 1,12, ícone na cor do site, placa com 18% dela; o nome aparece numa etiqueta acima. Entrada
  `--duration-fast`, saída `--duration-medium`, `--ease-smooth-out`. Nome: o dado na edição; sem ele, o do site
  pelo domínio.
- TV: bloco Dados depois de Sobre. Placas de 104 px, ícone 48 px; foco com escala 1,1, anel laranja e a cor do site;
  o nome e o domínio do link em foco aparecem embaixo da fileira. A abre o site; o resto de Dados é só leitura (as
  pastas aparecem, mas não abrem o Explorer).
- TV, navegador (2026-11-25): A na placa abre o site no navegador do Prisma (a mesma janela `navegador` do
  overlay, sem capacidades, só http/https), presa à janela principal e posta no quadro entre uma barra de 120 px em
  cima e a barra de dicas. Barra: botões `tv-pill` redondos de 64 px (voltar, avançar, recarregar), o domínio em
  26 px com o endereço em mono 18 px, e fechar à direita; entra com `tv-fade` em `--duration-fast`. Com a página em
  foco o controle é mouse (`pad_mouse`): analógico esquerdo cursor, direito rola, A clica, LB/RB histórico, B fecha
  e o foco volta à placa. Na barra (clicada com o cursor) valem o direcional e o A da TV, e baixo devolve o foco à
  página. Código: `src/tv/overlays/Browser.tsx`.

### 2.14 Boas-vindas em 14 passos (2026-11-25)
- Mock aprovado: `docs/superpowers/specs/assets/2026-11-25-boas-vindas-mock.html` (cada passo tem a nota do que é
  novo, igual ou trabalho fora da tela).
- Janela 1280: trilho de passos à esquerda (280 px) em quatro grupos com rótulo mono (Começo, Biblioteca, Recursos,
  Fim), "Passo N de 14" e barra fina de progresso em `scaleX`. Passo atual: fundo `--surface`, barra de 2 px na
  primária à esquerda e número na primária; passos vistos com o visto na secundária. Conteúdo à direita com até
  680 px: rótulo mono "NN Grupo", título Sora 300 44 px, texto e controles. Rodapé fixo de 72 px: Pular tudo e Guia
  (ghost) à esquerda; Voltar (outline), Pular (ghost) e Continuar (solid) à direita. No Resumo o solid vira "Ir
  para a biblioteca" e cada linha tem "Mudar", que volta ao passo.
- Escolha entre duas formas (Instalar/Portátil, overlay sim/não) usa cartões: raio 4, borda `--line-field`, seleção
  com contorno 2 px primária afastado 3 px e bolinha de rádio. Escolha curta usa `Segmented`; lista de opções com
  caminho usa rádio por linha com o caminho em mono `--text-dim`. Estados em mono caixa alta com bolinha:
  secundária = achado/automático, terciária = precisa de você.
- Ordem: Idioma, Instalação, Pastas (mídias e capturas), Prisma | Lojas, Emuladores, Metadados (alcance e chaves),
  Serviços | Overlay, Social, Tela cheia e controle, Comportamento | Conquistas, Resumo. O botão de baixar do Prisma
  é outline: o solid da tela é o Continuar. Conquistas só avisa, sem botão: elas vêm sozinhas depois da procura.

### 2.15 Social: a Vitrine (aprovada e implementada, 2026-11-26)
- Ela escolheu a direção A "Vitrine" do mock `docs/superpowers/specs/assets/2026-11-25-social-repaginada-mock.html`
  (as direções B "Diário" e C "Sala" ficam só no mock). Vale junto com a 2.7 em todas as superfícies: Amigos no
  launcher, na janela de Amigos (900) e na aba Social do overlay; Amigos na tela cheia; bloco de amigos no Início do
  overlay; HUD de voz e avisos no jogo. Classes em `src/social/social.css` (`.social-page.a`, `.a-*`; TV `.ta-*`).
- Tudo o que o Social fazia continua (texto, voz até 8, grupos até 8, presença, convites do Prisma, pedidos, perfil,
  novo grupo, sair/remover/bloquear com confirmação, avisos, HUD). Bolhas, cartões e convites com raio 4; sem sombra
  fora de diálogo, menu e aviso. Arte do jogo só como fundo com máscara (regra 1.2.6), vinda da capa do jogo na
  biblioteca (`useGameArt`); sem capa, cai no degradê.
- Lista (coluna de 300 px, 240–480 arrastável): "Jogando agora" no topo com a arte atrás da linha, depois Grupos,
  Online e Offline; pedidos numa faixa terciária acima da lista, que abre em diálogo. Adicionar, novo grupo, perfil
  e pedidos abrem em diálogo (`.soc-dlg`, 560 px, rodapé com Salvar/Cancelar); o perfil salva no botão, não ao
  sair do campo.
- Conversa: cabeçalho com a arte do jogo de quem está do outro lado (no grupo, o jogo da maioria), título Sora 300
  30 px e "Entrar na voz" como o solid; divisor "N novas" na primária; convite do Prisma em cartão de 132 px com a
  arte. Voz em ladrilhos 4:3 com a arte do jogo de cada um e o anel de volume; barrinha "Em voz" no pé da lista.
- Sem amigos: os dois círculos ligados, o texto, o código, o QR e o campo de colar já na tela; carregando: linhas e
  bolhas em esqueleto.
- Movimento: entrada da página escalonada (`--social-stagger` 40 ms, 8 px, desfoque de 3 px); mensagem nova sobe
  10 px; a lista se reorganiza deslizando quando alguém começa a jogar; reflexo de 700 ms no convite uma vez;
  ladrilhos de voz entram escalonados; aviso entra deslizando 16 px; tudo parado com movimento reduzido.
- Fora por enquanto: a faixa "Sem conexão" com "Tentar agora" (o backend ainda não dá esse sinal) e a arte do meu
  próprio jogo no meu ladrilho de voz (a presença não me inclui).

### 2.16 Sessões de jogo

- Vale a aba Sessões e o diálogo de sessões do jogo (980 px). Os
  dois usam a mesma peça, `SessionsView`, com o jogo fixo ou com todos. Classes em `src/desktop/sessions/sessions.css`
  (`.sess-*`, `.tl-*`, `.chart-*`). Dados e contas em `src/data/sessions.ts`; o hook de período e o CSV em
  `src/desktop/sessions/hooks.ts`.
- Aba: grade de 280 px (coluna de jogos) + miolo flexível, padding 26 px 32 px 32 px no miolo e 26 px 18 px 20 px 28 px
  na coluna; o miolo rola, e na coluna só a lista (`.sess-games-scroll`) rola, com título e busca fixos. Abaixo de
  760 px do contêiner (`@container`), `.sess-cols` (lista e lado) vira uma coluna e `.sess-side` (Por jogo / sessão
  escolhida) sobe.
- Títulos: a aba usa Sora 200 40 px (miolo) e 34 px (coluna); rótulos de bloco são `.sess-label` (11 px, caixa alta,
  espaçamento 0,12em, `--text-dim`, mono). Números grandes em Sora 300 32 px; a sequência (`.sess-big`),
  30 px; os recordes, 13 px com o valor em peso 500.
- Coluna de jogos: linha `.sess-row` (ícone 32 px, padding 8 px, nome, tempo mono 12 px e barra da cor do jogo).
  Selecionado por `aria-pressed` (fundo `--surface-2` e filete de 2 px `--primary` à esquerda); foco com `:focus-visible`.
- Gráfico (`SessionsChart`): colunas de largura igual, barras com `--secondary`; a de hoje em `--primary`; dia sem
  sessão, uma linha de 2 px em `--line`. Eixo em mono 11 px. Em Todos os jogos, as barras empilham as cores dos jogos.
- Linha do tempo: trilha de 28 px com raio `--radius-xs`, em `--secondary`; ausente em faixa listrada terciária no
  modo Descontar e neutra (`--line-field` / `--surface-2`) em Mostrar à parte. As misturas da terciária vêm de
  `tokens.css`: faixa cheia com `--afk-strong` sobre `--afk-ground`, faixa fraca com `--afk-weak` sobre `--bg` (as duas
  também na TV) e texto com `--afk-ink` sobre `--text`. No claro a faixa cheia chega a 3:1 e o texto a 4,5:1, também
  sobre `--surface-2` (§1.8.1, teste em `theme.test.tsx`). Marcas de captura e conquista em 20 px acima; com a sessão
  aberta, só a ponta de 6 px em `--primary` pulsa (`tl-pulse`, opacidade até 0,2; 4× a `--duration-very-slow`, em loop).
- Mapa de calor: grade 32 px + 24 colunas, espaço de 2 px, máximo 720 px, mono 11 px.
- Retrospectiva: total do ano em Sora 200 96 px; cartões de 150 px com a arte do jogo; recordes em grade
  `minmax(170px, 1fr)`, rótulo mono em caixa alta. Cabeçalho (voltar, rótulo, anos) com 20 px entre as peças e o
  rótulo sem margem: o voltar abre focado e o anel ocupa 5 px do vão.
- Diálogo (`DialogFrame`): `min(980px, 100vw - 32px)`. O rodapé é fixo (`sticky`, fundo `--surface`, filete de
  `--line` em cima). Edição de sessão usa o mesmo `DialogFrame`; campo com erro em `aria-invalid`, com a mensagem
  embaixo; apagar passa por `useConfirm`.
- Botões: período em `Segmented`; **Ver sessões**, **Adicionar sessão** e **Editar sessão** em `outline sm`;
  **Apagar** em `ghost sm` (no diálogo de edição, `outline`); **Retrospectiva** e **Abrir na aba Sessões** em `ghost`;
  **Exportar CSV…** em solid na aba e no diálogo e `outline` nas Configurações.
- Estados:
  - Carregando: `Skeleton` no lugar do conteúdo (420 px na aba, 320 px no diálogo), sem spinner.
  - Erro: `LoadError` no lugar do conteúdo, com **Tentar de novo** (refaz a consulta).
  - Vazio: na página do jogo, **Nenhuma sessão nos últimos 30 dias.** no lugar do gráfico (a seção só aparece com
    alguma sessão); **Nenhuma sessão neste período.** no lugar da lista, com o botão **Ver tudo** (o gráfico fica);
    **Nenhuma sessão registrada ainda.** no lugar do miolo todo.
  - Busca sem resultado: texto `sess-dim` com **Nenhum jogo encontrado.**
- Movimento (tokens, sem valor fixo na tela):
  - Barras crescem de baixo com `scaleY` em `--duration-fast`, escalonadas por `--duration-stagger` (`--i`, máx. 10).
  - Itens da coluna de jogos sobem 6 px em `--duration-medium` (escalonados, máx. 10).
  - Retrospectiva entra com opacidade, 3 px de desfoque e 8 px em `--duration-slow` (escalonados, máx. 10).
  - Linhas da tabela só trocam a cor, em `--tx-color`.
- Overlay, aba Principal: o cartão **Sessão** (`SessionCard`, `.ov-sess` em `src/overlay/overlay.css`) tem o rótulo
  com um selo à direita (`.ov-sst`, pílula de 32 px, Geist 500 15 px): **Jogando** com ponto `--secondary` que respira
  (opacidade até 0,35 em `--ov-1200`, em loop) ou **AFK há N min** na mesma faixa listrada terciária da linha do tempo,
  com texto `--on-tertiary`. Contador em `.ov-big` com números tabulares; no modo Descontar ele para e cai para opacidade
  0,45 enquanto está ausente (`--ov-300`). Embaixo, **Começou** com dia e hora (18 px, `--text-2`) e, se houve AFK, os
  minutos ausentes (16 px, `--text-dim`). Sem detecção de AFK, selo e linha somem. Reduced motion para o ponto.
  - Reduzir movimento: as durações dos tokens viram 0; o pulso da sessão aberta tem regra própria
    (`prefers-reduced-motion: reduce`, `animation: none`).
- Textos: todo texto vem de `pt-BR.json`/`en.json` (chaves `sessions.*`, `nav.sessions`, `section.sessions`,
  `settings.grp.sessions`, `settings.afk*`, `settings.minutes`, `settings.row.exportSessions`,
  `settings.exportSessions*`, `error.session_*`).

## 3. Checklist antes de entregar uma tela

- [ ] Nenhum hex/rgb, duração, curva, raio fora dos tokens no CSS novo (`npm test` passa o `transitions.test.ts`).
- [ ] Usa `Button`, `DialogFrame`, `.field`, `Segmented`, `Toast`, `Skeleton` em vez de peças feitas à mão.
- [ ] Uma ação primária (`solid`) só; botões com verbo; destrutivo confirma ou tem Desfazer.
- [ ] Estados desenhados: carregando, vazio (com ação), erro (com o que fazer), desabilitado (com motivo).
- [ ] Tab percorre tudo em ordem; foco visível em todo controle; Esc fecha o de cima; foco volta a quem abriu.
- [ ] Na TV/overlay: um foco visível, B volta, foco volta ao item de origem, barra de dicas certa, nada sob a barra.
- [ ] Botão de ícone com `aria-label`; imagens com `alt`; listas e abas com a semântica certa.
- [ ] Contraste conferido no tema escuro, no claro e com uma paleta clara e uma escura (e cor do jogo).
- [ ] Reduced motion ligado: nada se move, nada some, laços param.
- [ ] Conferido em PT e EN, com a janela no tamanho mínimo: nenhum texto cortado ou sobreposto.
- [ ] Chaves novas nos dois JSON de idioma; manuais/guia atualizados se o jogador vê a mudança.
- [ ] Comparado lado a lado com a tela aprovada mais parecida (seção 2).

---

## 4. Inconsistências que já existem (achados de 2026-11-17)

Levantadas por busca no código; contagens aproximadas (grep, sem os testes). O Plano 13
(`docs/superpowers/plans/2026-11-17-plano-13-telas-guia.md`) corrigiu parte delas nas telas fora do overlay:

- **Resolvido:** `#7d8899`, `#0b0d10` e os painéis `rgb(12 19 27/…)` da TV viraram tokens (#3); foco sem substituto
  da janela e das Configurações (#7); `HelpPopover` e `MetadataDownload` recebem o foco (#9); ✓/✎/+ da Biblioteca,
  ✕ do visualizador de capturas, setas da TV e dos emuladores, "▶ JOGAR" e "← VOLTAR" viraram ícones (#10);
  `--surface` sobre a primária virou `--on-primary`; erros do Social na cor de erro; escalonamento no teto
  `STAGGER_MAX`; troca de aba da edição sem desfoque. Com aprovação: `--text-dim` a 4,5:1 e `--line-field` a 3:1
  nos campos; mono sem caixa alta em texto técnico; um `solid` por área nas Configurações (as seções usam
  `outline`, o editor de emulador e o fim da Boas-vindas ficam com o `solid`); pausa e pontos de 24px no destaque;
  piso de 12px na tela do jogo e na edição.
- **Ainda pendente:** `.pill` do Social e os seis "botões que reagem ao A" da TV como componentes próprios
  (#8); `<button>` à mão no `PrismaBar` e `Row` sem `htmlFor`; campos de Chaves, relay, microfone e scripts fora de
  `.field`; ✕ em `DialogFrame.tsx`, `StatusBar.tsx` e `tabs/Actions.tsx` (com ↑↓), ●/○ da barra de status, ⇧ do
  teclado da TV; caixa alta digitada no i18n (deixar o CSS maiusculizar); raios de 6/8px do Social; animação de
  `grid-template-rows` do Social (vem do mock aprovado, fica como exceção); altura animada do cartão de perfil de
  emulador; download do Prisma sem Cancelar; perfil de Amigos sem "Salvo"; amigos sem `<ul>/<li>` e janela sem `h1`;
  `"ease-out"` solto no véu da tela cheia (`LogoMotion.tsx`).

1. **Sem escala de espaçamento e tipografia em token.** ~500 paddings/margins/gaps e ~200 `font-size` em px soltos
   nos 16 CSS (ex.: `social.css:533` `font: 500 11px`).
2. **Raios soltos:** além de `--radius-pill/sm/xs`, há ~17 valores diferentes (0 a 26px): `overlay.css` 14/18/20px,
   `tv.css` 9/10/12px, `social.css` 14/26px e bolha `16px 16px 16px 5px`, `grid.css` 7px.
3. **Cores fixas fora dos tokens:** ~110 ocorrências em 11 arquivos. Maiores: `overlay.css` (35, ex. `--glass`,
   `--rec #ff4d5e`, e `--ac2/--ac3` repetindo a paleta prisma em hex), `tv.css` (25, ex. `:67 #7d8899`,
   `:90 #1b2531`), `social.css` (14, ex. `--social-bad #e5484d`). As do overlay e da TV não seguem a paleta escolhida
   nem o tema claro.
4. **Escalas de movimento paralelas:** `overlay.css:11-29` tem 17 durações próprias (`--ov-60` a `--ov-1200`) e
   curvas `--eso/--esi`; `social.css:11` `--social-sheen-delay`; valores literais em `TvApp.tsx:30` (220),
   `tv/ui/SwapText.tsx:18` (380 + cubic-bezier), `LogoMotion.tsx` (`OUT`, `IN`).
5. **`ease: "easeOut"` literal** em vez de `EASE_SMOOTH` no fechamento de `DialogFrame.tsx:81`, `ui/Toast.tsx:90` e
   `ui/Popover.tsx:58`.
6. **Reduced motion no `motion/react` só onde há `MotionConfig`** (`Shell.tsx`, `FriendsWindow.tsx`); a tela cheia e
   o overlay não envolvem as próprias árvores nele (conferir). `grid.css:355` tem pulso infinito sem bloco próprio de
   reduced motion (depende da regra global).
7. **Foco diferente:** quase tudo usa 2px `--primary`, mas `grid.css:67` usa `--text`, `fields.css:41` usa a primária
   a 35%, e os offsets variam (-2px a 4px, em `social.css` e `grid.css`). ~25 `outline: none`, alguns sem substituto
   confirmado (`overlay.css:306/309/338`, `settings.css:7/129`, só alvos de foco por código, `game-edit.css:170`).
8. **Botões feitos à mão:** ~74 `<button>` sem o componente `Button` em 33 arquivos (ex.: `overlay/BrowserPanel.tsx`,
   `social/Conversation.tsx`, `desktop/AdvancedSearch.tsx`, `settings/Keys.tsx`, e 15 em `EmulatorsPage.tsx` usando
   classes `btn*` direto).
9. **Diálogos sem o padrão:** `role="dialog"` sem `aria-modal` e sem foco preso em `edit/game/HelpPopover.tsx:19`,
   `edit/game/MetadataDownload.tsx:95`, `game/PrismaBar.tsx:338` (se forem popovers, trocar o papel; se forem modais,
   usar `DialogFrame`). `CaptureViewer.tsx` tem armadilha própria em vez de `DialogFrame`.
10. **Ícones de quatro origens** (`ui/icons.tsx`, `social/icons.tsx`, `tv/glyphs`, `ui/NavIcon.tsx`) mais 13 SVG
    inline (ex.: `TopBar.tsx` 4×) e caracteres como ícone: ✕ (`StatusBar.tsx:93`, `Toast.tsx:94`,
    `DialogFrame.tsx:93`, `CaptureViewer.tsx:156`), ✓/✎/+ (`LibraryHeader.tsx:98/110`), ✓
    (`tv/screens/Achievements.tsx:336`).
11. **Sombras sem token:** 26 `box-shadow` em 8 arquivos, apesar da regra "sem sombra" (fora diálogo/menu/toast).
12. **Conquistas na TV diverge do mock aprovado nos botões:** o mock tem LB/RB = trocar jogo e Y = filtro; o código
    (`tv/screens/Achievements.tsx:87-98`) usa LB/RB = filtro, LT/RT = trocar jogo, e Y não faz nada.
13. **Texto da conquista secreta diverge do mock:** mock "Descrição escondida para não estragar a surpresa.", código
    "Esta conquista é secreta até você revelar." (`pt-BR.json`).
14. **Abertura:** o mock borra a biblioteca atrás (`blur 14px brightness .45`); o código usa véu `rgba(5,9,13,0.55)`
    com blur 14px (`VEIL_ON` em `LogoMotion.tsx`), cor fixa fora do token.
15. **Escalonamento das conquistas na janela** usa 20ms fixo (`achievements.css:301`) em vez de
    `--duration-stagger` (40ms).

---

## Fontes

- NN/g: heurísticas, tempos de resposta, skeleton, estado vazio, confirmação, mensagens de erro (links nas regras).
- Microsoft: Fluent 2 (tokens, movimento, elevação), diálogos do Windows, Xbox Accessibility Guidelines 107/112/113.
- W3C: WCAG 2.2 (Understanding), WAI-ARIA APG (dialog modal), Internationalization quick tips.
- GOV.UK Design System (mensagem de erro); web.dev (prefers-reduced-motion); Android TV (layouts);
  Game Accessibility Guidelines; ECMA-402 (Intl).
- Specs e mocks do projeto em `docs/superpowers/specs/`.
