# Auditoria da janela da biblioteca contra o GUIA_DESIGN (seções 1, 2 e 4)

Só leitura. Caminhos relativos a `K:\src\Prisma Launcher\src\`. Números de linha conferidos em 2026-11-17.
Itens já listados na seção 4 do guia ficam de fora, salvo linha nova ou caso pior (marcado "novo caso").
Contraste: cálculo manual com os tokens padrão de `ui/tokens.css`; conferir com `ensureContrast` ou ferramenta.

---

## A. Bugs de acessibilidade e usabilidade (14)

**A1. Ctrl+, abre Configurações com diálogo aberto** (guia 1.7.10)
- `desktop/Shell.tsx:158-161`. O ramo de `/` checa `modalOpen()` (linha 154), o ramo `Ctrl+,` não.
- Caso: com "Editar jogo" aberto, Ctrl+, troca a tela de fundo para Configurações e o diálogo fica sobre ela.
- Correção: no `else if`, `if (modalOpen()) return;` antes de `openSettings()`. Subir o teste de `modalOpen` para o início de `onKey`.

**A2. Grade focada sem nenhum indicador de foco quando não há jogo selecionado; leitor de tela não ouve a seleção** (1.3.8, 1.3.10, 1.8.2, 1.8.6)
- `desktop/grid/grid.css:32` (`outline: none`) e `:66-69`: o único substituto é o contorno sobre `.cover-ring` da capa selecionada. Sem `selectedId`, `.cover-ring` tem opacidade 0.
- `desktop/grid/GridView.tsx:215-223`: `role="grid"` com `tabIndex=0` e a seleção só por `aria-selected` nas células. Não há `aria-activedescendant`.
- Caso 1: primeira abertura, nada selecionado. Tab chega na grade e não aparece foco algum. Caso 2: setas movem a seleção e o leitor de tela não anuncia o jogo.
- Correção: `aria-activedescendant={selectedId ? `${cellBase}-${selectedId}` : undefined}` no `grid-rows`. Em `.grid-rows:focus-visible`, `outline: 2px solid var(--primary); outline-offset: 2px` no próprio contêiner quando não houver `[data-selected="true"]`.
- Novo caso para `grid.css:67` (já citado na seção 4 #7 só pela cor `--text`).

**A3. Vazio por filtro sem "Limpar filtros" e falha de carga mostrada como biblioteca vazia** (1.3.3, 1.3.4, 1.3.5, 1.5.8)
- `desktop/grid/GridView.tsx:211-212`: `<p class="grid-none mono">Nenhum jogo encontrado.</p>`, sem botão. Só os chips têm "Limpar tudo"; busca por texto (`lib.state.search`) não cria chip, então não há como limpar além de achar o campo.
- `desktop/LibraryContext.tsx:241` usa só `gamesQuery.isPending`, e `GridView.tsx:199` trata `games.length === 0` como "vazio". Se `listGames` falhar, aparece "Sua biblioteca está vazia / Não encontramos jogos nas lojas conectadas".
- Caso: erro do backend ao listar vira mensagem falsa e sem "Tentar de novo".
- Correção: no vazio por filtro, `<Button variant="outline" size="sm" onClick={lib.clearFilters}>` e limpar a busca. Expor `gamesQuery.isError` no contexto e renderizar bloco de erro (texto de `errorText()`, botão que chama `refetch`).

**A4. Excluir lista inteligente: um clique, sem confirmar e sem Desfazer** (1.4.4, 1.4.5)
- `desktop/LibraryHeader.tsx:289-298`. `×` fica colado no `✎` (ambos `.filter-link`, cerca de 24px) e chama `del.mutate(l.id)` direto.
- Caso: errar o clique ao editar apaga a lista salva, que tem regras e ordem, sem volta.
- `ui/Toast.tsx:238-242`: `ToastOptions` não aceita ação, então "Desfazer" não existe como padrão.
- Correção mínima: confirmar com `DialogFrame` ("Excluir lista X"). Melhor: apagar de forma adiada e dar ação "Desfazer" ao Toast.

**A5. Foco só por mudança de fundo ou de cor da borda de 1px, `outline: none` sem substituto de 2px** (1.3.8, 1.8.6)
- `desktop/shell.css:135` `.search input` (só a borda de `.search-bg` vira primária, 1px).
- `shell.css:166-171` `.search-adv:focus-visible` (fundo `--surface-2`, igual ao hover; sobre `.search-bg` de `--bg` quase não se vê).
- `shell.css:292-297` `.sort-item`, `:354-358` `.filter-option`, `:411-416` `.filter-link`.
- `shell.css:511-516` `.adv-search` (campo de 52px, `outline: none`, só `border-color`).
- Caso: Tab pelo cabeçalho; na lupa com "+", nas opções de Ordem e nos itens dos filtros não se vê onde o foco está.
- Correção: trocar cada `outline: none` por `outline: 2px solid var(--primary); outline-offset: 2px` (em item de lista, `outline-offset: -2px`).
- Não repete os `outline: none` da seção 4 #7: aqui são outros arquivos e linhas.

**A6. `--text-dim` abaixo de 4,5:1 em texto essencial sobre `--surface`** (1.8.1)
- `desktop/shell.css:75` `.topnav-item` (14px, abas Recentes, Favoritos, Conquistas e Amigos quando inativas, sobre a barra de `--surface`): cerca de 4,4:1 no escuro (#748194 sobre #121b25).
- `ui/components.css:35-47` + `shell.css:42-44`: `.label` (11px) na barra de status. "Prisma ○ desconectado" (`data-tone="dim"`) e a contagem de metadados ficam em `--text-dim` sobre `--surface`.
- No tema claro, `--text-dim` #66717f sobre `--bg` #f1f3f6 dá cerca de 4,4:1 e sobre `--surface-2` cerca de 4,1:1 (`.filter-count`, `shell.css:383-386`, no hover da linha).
- Guia: `--text-dim` só em texto secundário. Navegação e estado de conexão não são.
- Correção: abas inativas e `.statusbar .label` em `--text-2`. Escurecer `--text-dim` por `ensureContrast` a 4,5:1 contra `--surface`.

**A7. Falha de importação só em `title`, na cor "precisa confirmar", sem caminho de retry; barra de status não é região viva** (1.5.2, 1.5.3, 1.5.7, 1.5.8, 1.1.3)
- `desktop/StatusBar.tsx:86-95`: "Steam ✕" em 11px. O texto do erro ("Falha ao importar de Steam") está só no `title`, que o teclado e o leitor de tela não alcançam. Não há botão para tentar de novo. Usa `data-tone="tertiary"` (amarelo, papel de "precisa confirmar").
- `StatusBar.tsx:31-99`: `<footer>` sem `aria-live`. "Atualizando", "Conquistas 12/340" e "Importando..." mudam em silêncio.
- Caso: importação da Epic falha, vira "Epic ✕" e só quem passa o mouse sabe o motivo.
- Correção: o chip vira `<button>` que chama a reimportação (ou abre o toast de erro) com o texto visível. `role="status"` num contêiner só dos rótulos de atividade.

**A8. Toast de erro some sozinho em 8 s, sem pausa; erro e info só se distinguem pela cor de 2px da borda** (1.5.5, 1.8.7, 1.8.9)
- `ui/Toast.tsx:279`: erro tem 8000ms (guia: "fica até fechar"). Não pausa com mouse ou foco (WCAG 2.2.1).
- `ui/components.css:79-87`: `info` = borda tertiary, `error` = borda primary. Laranja e amarelo, 2px, sem ícone nem prefixo de texto.
- Caso: "Lançamento passou do tempo" (`Shell.tsx:173`) sai em 8 s enquanto o jogo carrega, e para daltônico é igual a um aviso comum.
- Correção: `duration` padrão 0 para `tone="error"`. Pausar o timer em `onMouseEnter` e `onFocus`. Prefixar erro com ícone de `ui/icons.tsx`. Usar `role="alert"` no contêiner do erro.

**A9. Destaque "continuar jogando": gira sozinho a cada 8 s sem botão de pausar; pontos de 4px de altura** (1.8.5, WCAG 2.2.2)
- `desktop/grid/ContinueStrip.tsx:42-46` e `:63-74`: só pausa com mouse ou foco dentro. Não há controle de pausa e `prefers-reduced-motion` não para o giro (só encurta as durações).
- `desktop/grid/grid.css:284-300`: `.continue-dot` com 22×4px (40×4 o ativo), muito abaixo de 24×24.
- Caso: quem lê o "Detalhes" do jogo vê o texto trocar; quem usa leitor de tela perde o contexto. Clicar num ponto de 4px exige precisão.
- Correção: botão pausar/continuar (`aria-pressed`). Sem rotação quando `matchMedia("(prefers-reduced-motion: reduce)")`. `.continue-dot { padding: 10px 0; background-clip: content-box }`, ou `height:24px` com a barrinha desenhada por `::before`.

**A10. Menus "Ordem" com `role="menu"` sem setas e sem mover o foco; popovers ficam abertos ao sair por Tab** (1.8.4, 1.7.10)
- `desktop/LibraryHeader.tsx:209-232`: `role="menu"` / `menuitemradio` prometem Setas/Home/End, mas não há `onKeyDown`. O Popover não leva o foco para dentro (só `FilterList` faz, pelo `autoFocus`).
- `ui/Popover.tsx:25-47`: fecha com Esc e clique fora, nunca quando o foco sai (Tab). O menu aberto fica sobre o conteúdo.
- Caso: abrir Ordem com o teclado, apertar seta para baixo e nada acontece. Seguir com Tab deixa o menu aberto por cima da grade.
- Correção: em `SortChip`, focar o item `aria-checked` ao abrir e tratar Up/Down/Home/End. Em `Popover`, fechar em `focusout` quando `relatedTarget` está fora de `ref` e de `anchorRef`.

**A11. "Congelar em coleção" sem progresso e sem desfazer parcial** (1.3.2, 1.5.8)
- `desktop/AdvancedSearch.tsx:315-330`: `for (const g of lib.visible) await api.addToCollection(id, g.id)`, uma chamada por jogo, em série. Se falhar no meio, a coleção fica criada pela metade e só aparece o toast de erro. Os botões só ficam `disabled` (`busy`), sem contagem.
- Caso: lista de 800 jogos fica vários segundos sem sinal, e uma falha no jogo 400 deixa meia coleção.
- Correção: comando em lote no Rust (`addManyToCollection`) ou mostrar "400 de 800" no popover. Em caso de erro, apagar a coleção recém-criada.

**A12. `aria-label` em elementos sem papel, ignorado por leitores de tela** (1.8.2, 1.8.3)
- `desktop/grid/CoverCard.tsx:427-432`: `<span aria-label=...>` com o texto visível em `aria-hidden`. O "3/12 conquistas" da capa não é lido.
- `desktop/grid/ContinueStrip.tsx:108`: mesmo padrão.
- `desktop/LibraryHeader.tsx:262` (`div.lists-menu aria-label`) e `desktop/FilterBar.tsx:167` (`div.filter-stack aria-label`): `div` sem `role`.
- Correção: nos dois primeiros, tirar `aria-hidden` do número e usar `<span class="sr-only">`, ou `role="img"` no span. Nos outros dois, `role="group"`.
- Também `desktop/FilterMenu.tsx:164-166`: botão com `aria-pressed` + `aria-expanded` + `aria-haspopup`; o leitor anuncia "alternar, expandido" juntos. Deixar só `aria-expanded` e pôr o estado do filtro no texto da pílula (já está em `pillText`).

**A13. Dois campos com o mesmo nome acessível na mesma tela** (1.8.2)
- `desktop/AdvancedSearch.tsx:345` e `desktop/TopBar.tsx:152` usam `t("topbar.searchLabel")`, "Buscar jogos". Os dois escrevem em `lib.state.search`.
- Caso: o leitor lê "Buscar jogos, editar" duas vezes e a pessoa não sabe qual é.
- Correção: no campo grande, `aria-label={t("advanced.title")}`, ou esconder o da barra superior (`inert`) enquanto `lib.state.advanced`.

**A14. Esc não sai da Busca avançada** (1.7.10)
- `desktop/AdvancedSearch.tsx:333-339`: só o botão Voltar (`closeAdvanced`). `Shell.tsx` não trata Esc. No campo `type=search` o Esc apenas limpa o texto.
- Caso: quem entrou com o teclado precisa de Tab para o botão Voltar, que é o primeiro foco.
- Correção: `onKeyDown` no contêiner `.adv`: Esc (sem popover aberto) chama `lib.closeAdvanced()`.

---

## B. Inconsistência com tokens, componentes e telas aprovadas (13)

**B1. Caracteres como ícone: linhas novas e variantes que o guia não lista** (1.1.8)
- `desktop/TopBar.tsx:173` (`+` ao lado da lupa), `desktop/LibraryHeader.tsx:275` (`✓`/`+`), `:287` (`✎`), `:297` (`×`; o guia cita `:98/110`, que mudaram), `desktop/FilterBar.tsx:212` (`×`).
- `desktop/StatusBar.tsx:48` (`●`), `:56` (`○`), `:93` (`✕`; o guia só cita este).
- Palavras com símbolo dentro do i18n (`pt-BR.json:121` "▶ JOGAR", `:133` "← VOLTAR"), usadas em `desktop/grid/ContinueStrip.tsx:125` e `desktop/AdvancedSearch.tsx:336`. O leitor de tela lê o nome do símbolo.
- Correção: usar ícones de `ui/icons.tsx` (adicionar Check, Pencil, Close, Plus) e tirar o símbolo da chave.

**B2. Texto em caixa alta digitado no i18n, em vez de `text-transform`** (1.1.7, 1.9.5)
- `pt-BR.json:114-115` ("INSTALADO", "NÃO INSTALADO", usados como `aria-label` em `CoverCard.tsx:423`), `:117` "CONTINUAR JOGANDO", `:120` "TODOS OS JOGOS", `:134` "PREPARANDO…", `:133`.
- As classes `.mono` e `.grid-section` já aplicam `text-transform: uppercase`. O texto das chaves deve ficar em caixa normal.
- Caso: o leitor de tela pode soletrar "INSTALADO" letra por letra. O botão da faixa diz "▶ JOGAR" em vez do verbo no infinitivo ("Jogar").
- Correção: caixa normal nas chaves (PT e EN) e deixar o CSS maiusculizar.

**B3. Cores de papel trocadas** (1.1.3)
- `desktop/shell.css:187-190` `.status-link` ("Conhecer o Prisma") em `--secondary` (papel: instalado/conectado/confirmado). É um convite, não um estado. Usar `--text-2` ou `--primary` só se for ação principal.
- `ui/components.css:79,86` Toast: info = tertiary ("favorito/precisa confirmar/raro") e erro = primary ("ação principal"). Erro e info com papéis trocados.
- `desktop/StatusBar.tsx:86-91`: falha de importação em tertiary (ver A7).

**B4. Texto/ícone sobre a primária com `--surface` em vez de `--on-primary`** (1.8.1)
- `desktop/shell.css:374` (visto do `filter-box` marcado, `box-shadow inset ... var(--surface)`), `:557` (bolinha do switch ligado, `background: var(--surface)`), `:644` (`color: var(--surface)` no `.lists-toggle` ativo).
- Caso: paleta com primária clara (ou tema claro, `--surface` branco): sem contraste. O guia manda `--on-primary`.
- Correção: trocar por `var(--on-primary)`.

**B5. Cores e sombras literais nos CSS do escopo** (1.1.1, 1.1.2; seção 4 #3 e #11 não citam estes)
- `ui/components.css:81` e `:142`: `color-mix(in srgb, #000 30%/35%, transparent)`.
- `desktop/grid/grid.css:90` (`#fff` no reflexo), `:213` (`rgb(0 0 0 / .45)`), `:329` (`rgb(0 0 0 / .4)`), `:420` (idem no polegar do slider).
- Correção: usar `color-mix(in srgb, var(--bg) N%, transparent)` ou criar `--shadow-pop`/`--shine` em `tokens.css`.

**B6. Botão de ícone da barra superior com 28px em vez de `md` 40 ou `sm` 32** (1.1.10)
- `desktop/shell.css:176-182` `.icon-button` (28×28) sobrepõe o `Button variant="icon"` usado em `desktop/TopBar.tsx:190-216`.
- Já passa de 24px (1.8.5), mas fica fora dos tamanhos do guia e menor que o `Segmented` ao lado (28 + 6 de borda). Conferir se o import de `button.css` vem antes de `shell.css`, senão a regra nem vale (C).
- Correção: `size="sm"` e apagar `.icon-button`, ou registrar o 28px no guia.

**B7. Dicas nativas (`title`) em vez de `Tooltip`** (1.1.9)
- `desktop/TopBar.tsx:145,166,194,203,212`; `Tooltip` só é usado em `settings/Appearance.tsx`.
- Caso: no teclado, os três botões só de ícone (adicionar, tela cheia, configurações) não mostram o nome. O `title` nativo não aparece no foco.
- Correção: envolver os `Button variant="icon"` em `<Tooltip content=...>`.

**B8. Tamanhos de fonte fora dos papéis** (1.1.7)
- `desktop/shell.css:452` `.filter-stack h3` em 10px mono (rótulo de seção é 11px).
- `shell.css:42-44` `.statusbar .label` em 11px (corpo/rótulo é 12px).
- `desktop/grid/grid.css:267` `.empty-btn` em 12px (botão é 14px, `sm` 13px). `grid.css:264-274` ainda refaz à mão o `solid` com `[data-primary]`, que o `Button` já dá por padrão.
- Correção: 11px / 12px, e `.empty-btn` removido (usa `Button`).

**B9. Curva literal `"linear"` e raios literais** (1.6.1; 1.1.4)
- `desktop/grid/ContinueStrip.tsx:150` `ease: "linear"` (existe `--ease-linear`; no JS falta o export em `ui/motion.ts`).
- `desktop/shell.css:368` `border-radius: 3px` (= `--radius-xs`). `grid.css:389-391` `2px` do ícone de tamanho de capa.
- Correção: usar `var(--radius-xs)` e exportar `EASE_LINEAR`.

**B10. Borda de campo/chip `--line` bem abaixo de 3:1, contra a regra 1.8.1** (conflito entre guia e visual aprovado)
- `desktop/shell.css:117` `.search-bg`, `:256` `.chip`, `ui/components.css:100` `.seg`, `ui/fields.css:97` `.field`.
- `--line` #1c2733 sobre `--bg` #0c131b dá cerca de 1,2:1. Num campo de busca sem outro contorno, a borda não é percebida (1.4.11).
- É decisão da direção C. Registrar a exceção no guia ou elevar a borda dos campos (`color-mix` de `--text` a 25%).

**B11. Lista Listas: botão de alternar 24px com fundo cheio usando `--surface` e raio 50%** (1.1.4, 1.1.8, 1.8.5)
- `desktop/shell.css:632-645` `.lists-toggle`: 24×24 (mínimo exato). Em linha com dois `filter-link` ao lado. Raio de 50% (permitido só para bolinhas/fotinhas) num botão com caractere.
- Correção: `Button variant="icon" size="sm"` com ícone (ver B1).

**B12. Seleção de ordem do menu sem sinal além da cor** (1.3.10, 1.8.7)
- `desktop/shell.css:298-300` `.sort-item[aria-checked="true"]` só muda para `--primary`. Os outros menus têm caixa (`.filter-box`).
- Correção: marcador (visto de `icons.tsx`) à direita do item marcado.

**B13. Alvos de clique nos filtros no limite** (1.8.5)
- `desktop/shell.css:401-409` `.filter-link` (12px, padding 6/10: altura 24px) usado para Voltar (`AdvancedSearch.tsx:335`), Limpar grupo, editar e excluir lista. Aceitável, mas sem folga, e Excluir fica a 6px de Editar.
- Correção: `padding: 8px 10px` (altura 28px) e `gap` maior em `.lists-row`.

---

## C. Precisa de captura de tela para confirmar (6)

**C1. Barra superior em 1024px de largura mínima, em PT** (1.9.2)
- Janela mínima 1024 (`src-tauri/tauri.conf.json:18`). `desktop/shell.css:32-36` (padding 40+40, `gap: 20px`), `:61-65` (5 itens de aba com ícone, margem 16), `:106-113` (busca 240px), `Segmented`, mais 3 botões.
- Soma estimada acima de 1300px; os itens `nowrap` não encolhem abaixo do conteúdo. Possível rolagem horizontal ou botão Configurações cortado. Capturar em 1024×640 em PT.

**C2. `Button size="sm"` de 32px dentro da barra de status de 28px** (1.2.7)
- `desktop/StatusBar.tsx:34-44` + `shell.css:37-41` (`height: 28px`) + `ui/button.css:41-45`. A regra `.status-link` não reduz a altura (só `font-size` e `padding`).
- Possível vazamento de 2px por cima e por baixo, cobrindo as linhas e cortando o contorno de foco (3px de offset). Capturar o estado "Prisma não instalado" com foco no botão.

**C3. Nome de jogo longo na barra de status** (1.9.2)
- `desktop/StatusBar.tsx:104-111`, `ui/components.css:38` (`.label {white-space: nowrap}`) sem `min-width: 0` nem reticências. Nome longo mais dica "Enter abre · Ctrl+Enter joga" (PT) pode empurrar ou cortar os rótulos da esquerda. Capturar em 1024px com um jogo de título longo.

**C4. Zoom de 200% e espaçamento de texto** (1.8.8)
- Alturas fixas em caixa de texto: `shell.css:38` (barra de status 28px), `:254` `.chip` 30px, `components.css:105` `.seg-item` 28px, `grid.css:164` `.continue-strip` 300px e `:197` `.continue-title` 128px.
- Com texto maior, rótulos ficam cortados e botões do destaque podem sobrepor o logo. Capturar a Biblioteca a 200% com espaçamento WCAG 1.4.12.

**C5. Popovers perto da borda ou na coluna estreita do modo Detalhe** (1.9.2)
- `ui/components.css:132-149` (`left:0` ou `right:0` sem medir a janela) dentro de `.library-area {overflow: auto}` (`shell.css:211-219`). Menu de filtro de 260px (`shell.css:322-324`) na última pílula, ou em `.library-header-side` (Detalhe), pode sair da coluna ou criar rolagem. Capturar Gênero, Tags e Coleções no Detalhe e na Grade em 1024px.

**C6. Contraste do texto em primária sobre fundo de 14% e do contorno de foco da grade em paletas claras e "cor do jogo"** (1.8.1)
- `shell.css:468-478` `.active-chip` (`--primary` sobre `color-mix(primary 14%)`), `:360-362` e `:298-300` (opção selecionada em `--primary` sobre `--surface`/`--surface-2`). `grid.css:66-69` (`--text` sobre `--primary`).
- Passa no preset padrão (cerca de 5,6:1), mas não está conferido com preset claro nem no tema claro. Capturar `lagoa`/`floresta`, tema claro e o modo "cor do jogo".

---

## Observação sobre o que já estava certo
- `Popover` fecha com Esc e devolve o foco. `Segmented` tem `radiogroup` com tabindex móvel e setas. `ViewSwap`, `AnimatedNumber` e `Skeleton` seguem os tokens. `Shell` envolve a árvore em `MotionConfig reducedMotion="user"`. `Button` avisa no dev quando falta `aria-label`. Os filtros (`FilterList`) têm teclado completo (setas, Home/End, letras).
