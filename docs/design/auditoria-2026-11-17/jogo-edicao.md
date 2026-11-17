# Auditoria: páginas do jogo e edição contra GUIA_DESIGN.md

Escopo: `src/desktop/game/*` e `src/desktop/edit/*` com CSS. Só leitura de código; nada rodou, nenhuma captura.
Caminhos relativos a `src/desktop/`. Itens já no §4 só aparecem com linha nova ou caso pior.

## A. Bugs de acessibilidade e usabilidade

A1. Regra 1.8 (papéis/semântica). `edit/game/ArtSearch.tsx:17-22`: o `<button>` das miniaturas de arte tem `role="listitem"`.
  O papel troca o de botão: o leitor de tela lê "item de lista", não "botão".
  Caso: na aba Mídia, quem usa leitor de tela não sabe que dá para escolher a arte. Correção mínima: tirar `role="listitem"` do botão (e `role="list"` do contêiner), ou envolver cada botão num `<li>` real.

A2. Regra 1.8 (abas com setas). `edit/game/GameEditDialog.tsx:117-132`: `role="tablist"` sem setas e sem tabindex móvel (as 7 abas são paradas de Tab; não há `ArrowLeft/Right/Home/End` no arquivo).
  Caso: quem usa teclado passa por 7 abas com Tab; o padrão APG de abas não funciona. Correção: `tabIndex={tab===k?0:-1}` e `onKeyDown` com setas/Home/End movendo `setTab` e o foco.

A3. Regra 1.8 (nome acessível, não só cor). `edit/game/GameEditDialog.tsx:127`: `aria-label` num `<span class="ge-dot">` sem papel; rótulo em span genérico não é anunciado. A bolinha de erro é só cor (terciária) e 6x6 px (`game-edit.css:58-66`).
  Caso: a aba com erro não é anunciada, e quem não distingue a cor vê só um ponto. Correção: texto `.sr-only` dentro do botão da aba e um glifo "!" no lugar do ponto.

A4. Regra 1.8 (alvo >= 24 px). Alturas menores que 24 px:
  - `edit/edit.css:108-116` `.edit-link` (10px, padding 2px 0), cerca de 16 px: botões Formatado/HTML/Prévia (`edit/game/DescriptionEditor.tsx:72,78`) e "Voltar ao original" (`edit/game/Field.tsx:33`).
  - `game/game.css:856-863` `.ach-filter` (10px, padding 3px 8px), cerca de 19 px: filtros de conquistas (`game/AchievementsList.tsx:46`).
  - `edit/edit.css:70-76` `.tag-chip button` (✕, padding 0 4px), cerca de 14x16 px: remove um valor em `edit/game/TermPicker.tsx:51-57`.
  Caso: clicar no ✕ errado remove outra tag; o filtro de conquistas é difícil de acertar. Correção: `min-height: 24px` (e `min-width: 24px` no ✕).

A5. Regra 1.8/1.1 (texto pequeno). Texto de 9-11 px: `game/game.css:93,153,240,367,465,563,594,670,695,700,739,755,766,786,792,849,858,956,967` (10-11 px) e `:923` (9 px, `.cap-badge`); `edit/edit.css:28,100,111,137,193,216`; `edit/game/game-edit.css:33,101,218,233`.
  Caso: rótulo de campo (`.edit-field > label`, 10 px) e abas (11 px) ficam difíceis de ler. Correção: piso de 12 px num token. (Extensão do §4.1; arquivos e linhas novos.)

A6. Regra 1.7.10 (Esc só na camada de cima) e 1.8 (foco preso). `edit/game/MetadataDownload.tsx:95` é um `role="dialog"` desenhado dentro do `DialogFrame` da edição, que trata Esc em `edit/DialogFrame.tsx:62-68` e prende o foco no diálogo todo.
  Caso: com "Baixar metadados" aberto, Esc cai no `onClose` do diálogo de edição (pergunta "Descartar alterações?" ou fecha tudo) em vez de fechar só o painel; Tab entra nos campos de trás. Já no §4.9 pelo papel; aqui está o efeito. Correção: `onKeyDown` do painel com Esc fechando só ele + stopPropagation, e `inert` no `.ge-form` enquanto aberto. (Inferido do código, confirmar na tela.)

A7. Regra 1.8. `edit/game/HelpPopover.tsx:19`: `Popover` cuida do Esc (ok), mas o `role="dialog"` não move o foco ao abrir (§4.9). Caso: leitor de tela não percebe que o balão abriu. Correção: focar o balão ao abrir, ou `role="region"`.

A8. Regra 1.3 (desabilitado com motivo). `edit/AddGameDialog.tsx:120` ("Adicionar" desabilitado por `!path || !preview?.length`) e `:273` (`checked.size === 0`) sem explicação.
  Caso: ela escolhe a pasta, a prévia vem vazia e o botão fica cinza sem dizer por quê. Correção: `.dialog-note` com o motivo quando desabilitado.

A9. Regra 1.3 (erro com tentar de novo). `edit/game/GameEditDialog.tsx:243-248` (carregar a edição falhou) só mostra o erro; `edit/game/ArtSearch.tsx:12` idem; `game/*.tsx` não tem `retry`/`refetch` (grep).
  Caso: erro de rede ao abrir a edição ou buscar arte é beco sem saída; só fechar e abrir de novo. Correção: `<Button onClick={() => q.refetch()}>` no bloco de erro.

A10. Regra 1.2.1 (um primário por área). `edit/AddGameDialog.tsx:243` ("Escolher executável") e `:272` ("Adicionar marcados") são os dois `edit-primary` na mesma aba quando há resultados da varredura.
  Caso: duas ações principais lado a lado. Correção: o primeiro vira `variant="outline"` quando `found.length > 0`.

A11. Regra 1.8 (foco visível). `edit/game/game-edit.css:169-172` `.desc-area:focus-visible { outline: none; border-color }`: foco só pela cor da borda de 1 px (§4.7 cita a linha; caso pior: é o campo onde ela mais digita e a troca de cor da borda tem contraste baixo). Correção: `outline: 2px solid var(--primary); outline-offset: 2px`.
  `game/game.css:25` `.list-resizer` (`outline: none`, 8 px, `col-resize`): ver C3.

A12. Regra 1.1 (ícones, §4.10). Glifos de texto como ícone, além do ✕ de `CaptureViewer.tsx:156`: `game/CaptureViewer.tsx:168,174,187` (← ▶ →), `game/CapturesSection.tsx:92` (▶), `edit/game/tabs/Links.tsx:47,50,58` e `edit/game/tabs/Actions.tsx:104,107,110` (↑ ↓ ✕), `edit/game/TermPicker.tsx:56` (✕), `game/PrismaBar.tsx:741` (●).
  Caso: tamanho e alinhamento mudam com a fonte; ↑/↓/✕ não alinham entre as linhas. Correção: ícones de `ui/icons.tsx`.

## B. Inconsistências com tokens, componentes e telas aprovadas

B1. Regra 1.1 (componente Button). `<button>` à mão em vez de `Button`: `game/PrismaBar.tsx:56,170,196,314,479,571,604,691,715`, `game/AchievementsList.tsx:46`, `game/AchievementsSection.tsx:30`, `game/ActionRow.tsx:70`, `game/CapturesSection.tsx:58,74`, `game/DataBlock.tsx:102`, `game/OverlayToggle.tsx:39,53`, `edit/game/DescriptionEditor.tsx:72,78`, `edit/game/Field.tsx:33`, `edit/game/CollectionsField.tsx:94,103,115`, `edit/game/GameEditDialog.tsx:116`, `edit/game/TermPicker.tsx:51,89`.
  Abas, switch e chip são legítimos; `pmenu-action`, `ach-all`, `ach-filter`, `edit-link` repetem altura, foco e press por conta própria. Correção: migrar os de ação para `Button` (`btn-sm`).

B2. Regra 1.1 (altura de botão 32/40). `game/game.css:375` e `:505` com `height: 30px`; `.edit-link`/`.ach-filter` por padding. Nenhum bate 32 nem 40. Correção: `btn-sm`.

B3. Regra 1.1 (raios). `game/game.css:187` `.hero { border-radius: 4px }` literal em vez de token (§4.2 cobre o geral).

B4. Regra 1.6 (movimento). `edit/game/GameEditDialog.tsx:139-141` troca de aba com `blur(3px)` e `x: 8`; o guia não prevê blur na troca de aba.
  Caso: texto desfocado por ~120 ms a cada troca, ruim para baixa visão. Correção: só opacidade e deslocamento. Também conferir se `ge-shake` (`GameEditDialog.tsx:138`, CSS em `game-edit.css`) tem bloco `prefers-reduced-motion` (não achei no que li).

B5. Regra 1.4 (diálogos, §4.9). `game/CaptureViewer.tsx:111-130` reimplementa foco/Esc/Enter à mão em vez de `useFocusTrap` (`ui/focusTrap.ts`). Caso: mudança na regra de Esc/foco precisa ser feita em dois lugares. Correção: usar `useFocusTrap` e deixar só as setas no visualizador.

B6. Regra 1.4 (rótulos). `game/PrismaBar.tsx:401-409,532-540` e demais `input`/`select` dos menus têm `aria-label` repetindo à mão o texto do `Row label` (sem `htmlFor`). Risco de divergir em PT/EN. Correção: `Row` gerar `id` e `<label htmlFor>`.

B7. Regra 1.9 (larguras fixas). `game/game.css:455` `.pmenu { min-width: 300px }`, `:471` `.pmenu-select { width: 170px }`, `:500` `.pmenu-range` 170 px, `.pmenu-row` sem `flex-wrap`. Rótulo longo em PT empurra o controle. Ver C1.

## C. Precisa de captura para confirmar

C1. Menus da barra do Prisma (`game/game.css:451-505`, `game/PrismaBar.tsx:338`) em PT, janela 1024x640: rótulos longos x controle fixo de 170 px; menu do último item pode sair da janela.

C2. Hero fixo de 300 px com título de 128 px (`game/game.css:181,256`) e arte a partir de 42% (`:177-183`): com título de 2 linhas, meta longa e as ações em 1024 px, conferir invasão da arte ou quebra da linha de ações.

C3. `game/game.css:25` `.list-resizer` e `:80` `.list` com `outline: none`: há foco substituto ou alça por teclado? (`detail/DetailView.tsx:103`, fora do escopo).

C4. Contraste (4.5:1) de `--text-dim` sobre `--surface` nos temas claro e escuro para textos de 10 px: `game/game.css:858`, `edit/edit.css:28`, `edit/game/game-edit.css:36`. E `hero-dot` (`game/game.css:244-251`, `Hero.tsx:112`, `aria-hidden`): "instalado" aparece em texto ao lado ou só pela cor?

C5. Bolinha de erro (`game-edit.css:58-66`) no tema claro e com daltonismo.

C6. Troca de aba com `blur(3px)` em máquina fraca: pode piscar no painel com `contenteditable`.

## O que ficou de fora
- Sem captura; app não rodou. Esc/Popover/foco inferidos do código.
- Não revi a fundo `StatBlocks`, `SessionsChart`, `About`, `InvitePanel`, `Hero`; abas `General`, `Install`, `Media`, `Scripts` só por grep.
- Linhas de B1 e A5 vêm de grep e não foram abertas uma a uma.
