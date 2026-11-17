# Auditoria de UI: configurações, emuladores, boas-vindas e conquistas (janela)

Guia: `docs/design/GUIA_DESIGN.md` (seções 1, 2 e 4). Só leitura, nenhum código alterado.
Escopo: `src/desktop/settings/*` (inclui `emulators/EmulatorsPage.tsx`, `Keys.tsx`, `SocialSettings.tsx`, `VoiceSettings.tsx`), `src/desktop/emulators/parts.tsx`, `src/desktop/welcome/*`, `src/desktop/achievements/*`, com os CSS.
Caminhos abaixo relativos a `src/desktop/`, salvo indicação. Regras citadas como número do guia (ex. 1.4.4).

Já tratados no guia §4 e por isso fora daqui: `outline:none` de `settings.css:97/176` (§4.7), `<button>` à mão em `Keys.tsx`/`EmulatorsPage.tsx` (§4.8), ✕/✓ em outros arquivos (§4.10), 20ms do escalonamento de `achievements.css:301` (§4.15), raios/blur/10px de `achievements.css` (batem com o mock aprovado "Estante", que vale).

Notas de método: contrastes calculados com as cores de `data/theme.ts` (escuro: `--text-dim` #748194 sobre `--bg` 4,72:1, sobre `--surface` 4,39:1, sobre `--surface-2` 4,16:1). O Tauri tem `minWidth` 1024 (`src-tauri/tauri.conf.json:18`), então os `@media (max-width: 860/900px)` nunca disparam na janela.

---

## A. Bugs de acessibilidade e usabilidade (14)

**A1. Esc durante a captura da tecla de falar também sai das Configurações** (1.7.10)
- `settings/VoiceSettings.tsx:26-35` (ouvinte `keydown` em `window`, `once`) e `settings/SettingsPage.tsx:32-41` (ouvinte global de Esc, registrado antes).
- Caso: Social > Voz > "Aperte para falar" > clicar em "Escolher tecla" > Esc para cancelar. O VoiceSettings cancela a captura e o SettingsPage, no mesmo Esc, volta para a biblioteca (o foco está num botão, `isTyping` é falso). Além disso, Tab vira a tecla escolhida (`e.code` "Tab"), então quem tenta sair do botão com o teclado grava Tab como tecla de falar.
- Correção mínima: no ouvinte da captura usar `{ capture: true }` e chamar `e.stopImmediatePropagation()`; ignorar `Tab` (e modificadores sozinhos) em `if (e.code !== "Escape")`.

**A2. Rascunho do emulador some sem aviso** (1.4.9)
- `settings/emulators/EmulatorsPage.tsx:262` (`draft`), `:504` (`setSel(e.id)`), `:528` (`key={current.id}` remonta o editor) e `settings/SettingsPage.tsx:32-41` (Esc/Voltar).
- Caso: editar os argumentos de um perfil, clicar em outro emulador da lista (ou apertar Esc com o foco fora de um campo, ou "Voltar"): o editor remonta e o que foi digitado se perde, sem aviso. O botão "Salvar" só aparece habilitado enquanto se está no mesmo emulador.
- Correção mínima: subir `dirty` para `EmulatorsTab`/`EmulatorsPage`; se `dirty`, trocar de emulador/voltar pede "Salvar / Descartar" (ou salva antes). Para o Esc, `SettingsPage` não deve voltar quando há rascunho sujo.

**A3. "Remover emulador" apaga na hora, sem confirmar nem desfazer** (1.4.4, 1.4.5, 1.4.6)
- `settings/emulators/EmulatorsPage.tsx:317-326`.
- Caso: o botão fica ao lado de "Trocar executável", mesma aparência; um clique perde todos os perfis, argumentos e extensões configurados (um RetroArch com dezenas de cores) e os padrões por plataforma que apontavam para ele.
- Correção mínima: confirmar em `DialogFrame` com o verbo "Remover emulador" (ou `Toast` com "Desfazer" que regrava o `emu`).

**A4. "Remover pasta de ROMs" apaga na hora** (1.4.4: o guia cita este caso)
- `settings/emulators/EmulatorsPage.tsx:790-796` (botão ✕, `del.mutate`).
- Caso: o ✕ fica ao lado de "↻" (varrer agora), na mesma linha; um clique errado remove a pasta e, pela dica de `emu.foldersHint`, os jogos dela passam a "não instalados".
- Correção mínima: `Toast` com "Desfazer" (regravar `{...f, id: null}`) ou confirmar quando a pasta tem jogos.

**A5. "Remover" chave de API sem desfazer** (1.4.4)
- `settings/Keys.tsx:136-151`.
- Caso: a chave só existe no cofre; remover é imediato e o campo não guarda o valor. Quem clicou sem querer precisa gerar a chave de novo no site. Aceitável confirmar só nesse botão.
- Correção mínima: confirmação em linha ("Remover mesmo? Sim / Não") ou `Toast` explicando que precisa colar de novo.

**A6. `.mono` deixa em CAIXA ALTA texto técnico que o jogador edita e confere** (1.1.7: caixa alta só em rótulo de seção)
- `ui/tokens.css:131-135` põe `text-transform: uppercase` em `.mono`; nenhum CSS do escopo desfaz. Atingidos: campos de argumentos, extensões e pasta de trabalho (`settings/emulators/EmulatorsPage.tsx:183, 206, 214`, classe `field mono`), a prévia da linha de comando (`:221`, `.emu-preview mono`), o caminho do exe (`:42`), os botões de variável (`:194`: `{ROM}`, `{ROMDIR}`... enquanto o texto inserido é `{rom}`, `{romDir}`), o caminho na tabela de pastas (`:181`), o `<small class="mono">` da lista de achados (`:220`) e o textarea de scripts globais (`settings/Scripts.tsx:23`, `mono ge-code`).
- Caso: o jogador digita `-L cores\snes9x_libretro.dll "{rom}"` e vê tudo em maiúsculas; caminho `D:\ROMs\SNES` aparece `D:\ROMS\SNES`; no textarea, `Start-Process` aparece `START-PROCESS`. Os botões mostram `{ROMNAMENOEXT}` mas inserem `{romNameNoExt}`, então a prévia (também maiúscula) não deixa ver a diferença de caixa.
- Correção mínima: uma regra em `emulators.css` e `game-edit.css`: `.field.mono, textarea.mono, .emu-preview, .emu-path, .emu-path-cell, .emu-row-text small, .emu-vars .mono { text-transform: none; letter-spacing: 0; }`. (Confirmar com foto; o CSS é determinístico.)

**A7. Texto pequeno em `--text-dim` abaixo de 4,5:1** (1.8.1: `--text-dim` não serve para informação essencial pequena)
- `achievements/achievements.css:316-322` (descrição da conquista, 13px, sobre `--surface`: 4,39:1; é a informação principal do ladrilho), `:340-350` (data de desbloqueio e raridade, 10,5px, 4,39:1), `settings/emulators/emulators.css:81-90` (contagem de perfis ativos / "Executável não encontrado" em 11,5px sobre `--surface-2` quando a linha está selecionada: 4,16:1).
- Caso: tema escuro padrão, descrição "Termine o jogo no difícil" fica abaixo do mínimo AA. Em tema claro `#66717f` sobre `#e6eaf0` (`--surface-2`) também fica perto do limite (conferir).
- Correção mínima: `--text-2` nesses três seletores (ou subir `--text-dim` em `data/theme.ts`).

**A8. Foco some ao trocar de página (Configurações > Emuladores e Boas-vindas)** (1.3.8, 1.7.7, 1.8.2)
- `settings/SettingsPage.tsx:73-77` (botão "Gerenciar emuladores" é desmontado por `setSub`) e `:56` ("Voltar" desmonta a subpágina); o `useEffect` de foco (`:43-45`) só roda na montagem. `welcome/Welcome.tsx:65-72`: no último passo o botão "Continuar" focado é removido (`!last`).
- Caso: teclado: Enter em "Gerenciar emuladores" e o foco cai no `body`; o próximo Tab começa do topo da janela. Na Boas-vindas, Enter repetido em "Continuar" até o "Resumo" e o foco cai no nada; leitor de tela também não anuncia a troca de passo (o `<section key>` troca sem foco nem `aria-live`).
- Correção mínima: `root.current?.focus()` quando `sub` muda; em `Welcome`, focar o `<h2 id="welcome-step-title">` (com `tabIndex={-1}`) quando `i` muda.

**A9. Carregando aparece como "vazio"** (1.3.1, 1.3.3)
- `settings/emulators/EmulatorsPage.tsx:524` (`emus.length === 0` mostra "Nenhum emulador cadastrado ainda." enquanto `useEmulators()` ainda não respondeu; mesmo vale para `:629` `platsEmpty` e `:803` `foldersEmpty`, todos com `data ?? []`); `achievements/AchievementsPage.tsx:23-28` (`list.length === 0` mostra "Nenhum jogo com conquistas ainda" enquanto a biblioteca carrega); `achievements/GameAchievements.tsx:33-50` (sem `data`: mostra `0%`, "0 de 0" e a barra zerada, depois anima; nenhum esqueleto, e se `useAchievements` falhar a tela fica assim para sempre, sem erro nem "Tentar de novo").
- Caso: ao abrir Configurações > Emuladores, pisca a mensagem de vazio antes da lista; em Conquistas, o resumo "0 de 0" aparece antes do real.
- Correção mínima: usar `isPending`/`isError` dos hooks: `Skeleton` (ou nada nos primeiros 300ms) e uma linha de erro com `common.retry`.

**A10. Filtro de jogos que não acha nada deixa a tela incoerente** (1.3.4)
- `achievements/AchievementsPage.tsx:63-69` (lista vazia sem mensagem) e `:33-34` (o painel da direita continua mostrando `list[0]`, que não aparece na lista).
- Caso: filtro "100%" sem nenhum jogo completo: a coluna esquerda fica em branco abaixo do segmentado, e à direita continua um jogo que não está na lista nem marcado.
- Correção mínima: se `shown.length === 0`, mostrar `t("achPage.emptyFilter")` (chave já existe para ladrilhos; criar uma para jogos) com botão "Limpar filtro" (`setFilter("all")`).

**A11. Mensagens de erro sem marca visual e presas na tela** (1.4.8, 1.5.2, 1.5.3, 1.8.7)
- `settings/SocialSettings.tsx:113-117`: o erro (`social.set.relayBad`, ou o erro de QUALQUER chave, pois `fail` em `:47` serve a todos) usa `.set-hint` (cinza `--text-dim`, igual às dicas), vem depois da linha de campo e não é limpo quando uma gravação posterior dá certo (só `setErr("")` em `:56` e `:86`). Campo `social-relay` (`:98`) sem `aria-invalid`/`aria-describedby`.
- `welcome/steps.tsx:124-128`: falha do download do Prisma tem `role="alert"` mas usa `.welcome-text` (cor de texto normal).
- Caso: o jogador desmarca "Mostrar o jogo" com o núcleo fora do ar, o erro aparece sob o relay e fica até ele mexer no relay; a URL inválida aparece com o mesmo cinza das dicas.
- Correção mínima: `setErr("")` no começo de cada gravação; classe de erro (`data-tone="error"` com `--tertiary`) nos dois `<p>`; `aria-invalid` + `aria-describedby` no input do relay.

**A12. Passos concluídos da Boas-vindas só diferem por cor** (1.3.10, 1.8.7)
- `welcome/welcome.css:36-39` (`li[data-done]`: só muda `color` e `border-color`) e `welcome/Welcome.tsx:31-39` (sem texto/ícone/aria para "concluído").
- Caso: quem não distingue verde de cinza não sabe quais passos já viu; leitor de tela anuncia só o nome.
- Correção mínima: `aria-label` "{nome}, visto" (ou texto oculto) e um ícone de `ui/icons.tsx` no passo concluído.

**A13. Raridade com ponto decimal em português** (1.9.4)
- `achievements/GameAchievements.tsx:141` (`pct1`: `r.toFixed(1) + "%"`), usado em `:89` ("Mais rara") e `:181` (cada ladrilho).
- Caso: usuária em pt-BR vê "3.2%" em vez de "3,2%".
- Correção mínima: `new Intl.NumberFormat(getLang(), { style: "percent"... })` ou `toLocaleString(getLang(), { minimumFractionDigits: 1 })`.

**A14. Plural fixo nas chaves de contagem** (1.9.3)
- `data/i18n/pt-BR.json:352` ("{count} perfis ativos"), `:451-455` ("Steam: {count} jogos", etc.), `:440` ("{count} conta(s)"), `en.json:353, 441, 452-456`; usados em `settings/emulators/EmulatorsPage.tsx:503-506`, `welcome/steps.tsx:163, 224`.
- Caso: emulador com um perfil mostra "1 perfis ativos"; Resumo mostra "Epic: 1 jogos". Não há mecanismo de plural em `useT()`.
- Correção mínima: chaves `_one`/`_other` (ou duas chaves) escolhidas por `Intl.PluralRules`.

---

## B. Inconsistência com tokens, componentes e telas aprovadas (15)

**B1. Vários botões `solid` na mesma tela** (1.2.1, 1.1.10)
- Configurações empilha seções, cada uma com um `solid`: `settings/Library.tsx:56`, `settings/Keys.tsx:118` (seis "Salvar"), `settings/CapturesFolder.tsx:22` ("Escolher") e `:32` ("Limpar", também `solid`, igual ao "Escolher"), `settings/PrismaSettings.tsx:55`, `settings/SocialSettings.tsx:107`, `settings/General.tsx:183` ("Abrir a tela de boas-vindas", `solid`) ao lado de "Guia" (`outline`).
- Emuladores: `emulators/EmulatorsPage.tsx:385` ("Salvar"), `:454` ("Adicionar emulador"), `:707` ("Adicionar pasta").
- Boas-vindas: o rodapé tem "Continuar" `solid` (`welcome/Welcome.tsx:70`) e os corpos dos passos têm outro: `welcome/steps.tsx:45` (Conquistas), `:112` (Prisma), `:236` (Resumo). No passo Chaves são sete.
- Caso: Configurações mostra ~12 botões cheios ao mesmo tempo; "Limpar" parece tão principal quanto "Escolher".
- Correção mínima: `variant="outline"` em todos, exceto o "Salvar" do editor de emulador (e "Continuar" na Boas-vindas, com os de corpo em `outline`); "Limpar" em `ghost`.

**B2. Caixas de seleção nativas nas telas de configuração** (1.1.9, 1.3.8)
- `fields.css` só estiliza `.check` e `.dialog input[type=checkbox]`; as de Configurações usam `.edit-check` sem `.check`: `settings/Appearance.tsx:228`, `settings/General.tsx:78, 99, 155`, `settings/Autostart.tsx:28, 36`, `settings/SocialSettings.tsx:121, 134, 144`, `settings/VoiceSettings.tsx:92`, `settings/emulators/EmulatorsPage.tsx:137`.
- Caso: a mesma caixa fica redonda/na primária no diálogo "Editar jogo" e nativa (azul do sistema, foco do navegador) em Configurações.
- Correção mínima: `className="check"` nesses `<input>`.

**B3. Campos de texto, URL, seleção e textarea sem `.field`** (1.1.9, 1.1.4, 1.4.7)
- Chaves: `settings/Keys.tsx:108` usa CSS próprio (`settings.css:162-178`, raio 0, padding 7px 9px, foco só por cor de borda).
- `settings/SocialSettings.tsx:98` (`type="url"`) e `settings/VoiceSettings.tsx:44` (`<select>` de microfone/saída) não têm classe nem regra: aparência nativa. `settings/Scripts.tsx:23` (textarea sem `.field`).
- Caso: o campo do relay é um retângulo reto nativo, enquanto o de argumentos do emulador (`.field`) é pílula.
- Correção mínima: `className="field"` (e remover `settings.css:162-178`).

**B4. Raios fora do token em Configurações** (1.1.4)
- `settings/settings.css:116-123` (`input[type=color]`, raio padrão), `:173` (`border-radius: 0` no campo de chave), `:187-192` (`.set-caps li` sem raio).
- Correção mínima: `--radius-sm` no color e nas tags de capacidade; pílula no campo de chave (via B3).

**B5. Rótulos em 10px em vez de 11px** (1.1.7: rótulo mono 11px)
- `settings/settings.css:45` (`.set-label`: nome de cada campo), `:132` (`.set-adjusted`), `:150` (`.set-state`: "SALVA"/"NÃO SALVA"), `:189` (`.set-caps li`); `settings/emulators/emulators.css:296` (cabeçalho das tabelas).
- Correção mínima: `font-size: 11px` e `letter-spacing: 0.12em` (o `.mono` usa 0.06em) nesses seletores.

**B6. Amostra de cor: hover com escala e alvo de 22px** (1.3.7, 1.8.5)
- `settings/settings.css:88-90` (`transform: scale(1.12)` no hover; o guia diz que hover só muda cor/fundo/brilho) e `:72-73` (22x22px; mínimo do guia é 24).
- Correção mínima: trocar a escala por `filter: brightness(1.15)`; subir para 24px.

**B7. Caracteres usados como ícone** (1.1.8)
- `data/i18n/pt-BR.json:133` ("← VOLTAR", usado em `settings/SettingsPage.tsx:56`), `settings/emulators/EmulatorsPage.tsx:120` ("›" como seta do cartão de perfil), `:785` ("↻", varrer pasta agora) e `:795` ("✕", remover pasta). Não estão na lista do §4.10.
- Correção mínima: ícones de `ui/icons.tsx` (seta, chevron, atualizar, fechar), mantendo o `aria-label` que os botões já têm.

**B8. Cartão de perfil anima `height`** (1.6.5)
- `settings/emulators/EmulatorsPage.tsx:150-160` (`height: 0` para `"auto"`).
- Caso: abrir um perfil de RetroArch com 80 cartões recalcula o layout da lista inteira a cada quadro.
- Correção mínima: animar só `opacity` + `grid-template-rows` (0fr para 1fr) em CSS, ou `opacity` e `y`.

**B9. Títulos duplicados e linha extra no passo "Chaves de API"** (1.2.2, 1.1.9)
- `welcome/Welcome.tsx:46` (`<h2>` do passo) + `settings/Keys.tsx:167-171` (outro `<h2>` "Chaves", com `border-top` de `.set-section`, `settings.css:24-30`), reaproveitado em `welcome/steps.tsx:186-188`.
- Caso: o passo mostra o título duas vezes seguidas, a segunda com uma linha acima.
- Correção mínima: prop `bare` em `Keys` (sem `<section>`/título), ou esconder o segundo `<h2>` no passo.

**B10. Escalonamento acima do teto** (1.6.2: máx. 7-10 itens; `STAGGER_MAX = 10` em `ui/motion.ts:20`)
- `achievements/achievements.css:89` (`min(var(--i), 12)`) e `achievements/GameAchievements.tsx:162` (`Math.min(i, 24)`, vezes 20ms: o último ladrilho entra com 480ms de atraso).
- Correção mínima: `STAGGER_MAX` nos dois (e `--duration-stagger`, já listado no §4.15).

**B11. Desabilitado e "apagado" sem motivo ou sem estilo** (1.3.6; 2.5: "core não instalado aparece apagado com o motivo")
- `settings/emulators/EmulatorsPage.tsx:109, 124-134` + `settings/emulators/emulators.css:181-183`: perfil desligado só fica a 55% de opacidade; não há texto de motivo (o modelo `EmulatorProfile` em `data/types.ts:523-532` nem tem campo de "core instalado").
- `settings/emulators/EmulatorsPage.tsx:386`: "Salvar" desabilitado quando o nome está vazio, sem dizer por quê.
- `settings/Autostart.tsx:35-43` e `settings/SocialSettings.tsx:134-139`: `disabled` no `<input>`, mas o rótulo não apaga (só `Appearance.tsx:227` usa `data-disabled`); "Abrir escondido" fica com texto normal quando "Abrir com o Windows" está desligado.
- Correção mínima: `data-disabled={!enabled}` no `<label>` (regra já existe em `settings.css:193`); texto curto de motivo ("Core não instalado"/"Dê um nome") em `Tooltip` ou ao lado.

**B12. Estado vazio de Conquistas sem a ação** (1.3.3)
- `achievements/AchievementsPage.tsx:23-28`: "Elas aparecem aqui depois da busca de conquistas nas Configurações." sem botão.
- Caso: usuária sem conquistas lê o texto e precisa achar o caminho sozinha.
- Correção mínima: `Button` "Abrir Configurações" (`lib.openSettings`, já em `LibraryContext`) e centralização de texto longo removida (`achievements.css:9-14`, 1.2.4).

**B13. Rótulos de botão em CAIXA ALTA gravados na tradução** (1.9.5: "Salvar", "Varrer agora")
- `data/i18n/pt-BR.json:290, 294, 303-304, 317, 334-335, 337-338, 341, 343-347, 350, 363-365` ("ATUALIZAR BIBLIOTECA", "SALVAR", "REMOVER", "GERENCIAR EMULADORES", "ADICIONAR PASTA", "PROCURANDO…"...) e `:463`; também `en.json`. O mesmo arquivo tem "Escolher", "Limpar", "Abrir a tela de boas-vindas" em frase normal.
- Caso: a mesma tela mostra "ATUALIZAR CONQUISTAS" ao lado de "Abrir a tela de boas-vindas"; o `aria-label` de "Salvar: {chave}" também sai em caixa alta; alguns leitores soletram texto todo em maiúsculas.
- Correção mínima: texto em frase normal nos JSON (sem tocar no CSS).

**B14. Botão feito à mão sem o foco do `Button`** (1.1.9, 1.3.8; complementa §4.8/§4.7)
- Novos, sem regra `:focus-visible` própria (aparece o contorno padrão do WebView): `achievements/achievements.css:91` (`.achp-row`, em `AchievementsPage.tsx:90`), `:328` (`.achp-reveal`, em `GameAchievements.tsx:169`), `welcome/welcome.css:26` (`.welcome-steps button`), `settings/settings.css:197` (`.set-link`, em `Keys.tsx:156`; e é um `<button>` que abre página: `<a>` pelo 1.8.3).
- Caso: Tab sobre uma linha de jogo em Conquistas mostra o anel padrão do sistema, não o de 2px na primária dos demais controles.
- Correção mínima: uma regra compartilhada `:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }` nesses quatro seletores.

**B15. Download do Prisma sem cancelar** (1.3.2)
- `welcome/steps.tsx:112-123` (barra de progresso real, sem botão de cancelar).
- Correção mínima: botão "Cancelar" ao lado da barra (se o núcleo tiver cancelamento; senão ao menos um aviso de tempo).

---

## C. Precisa de foto para confirmar (5)

**C1. Filtro de jogos em Conquistas pode estourar a coluna** 
- `achievements/AchievementsPage.tsx:57-62` + `data/i18n/pt-BR.json:56-59` ("TODOS", "100%", "EM ANDAMENTO", "NENHUMA") + `ui/components.css` `.seg` (`inline-flex`, sem quebra, itens com 14px de padding) dentro de `achievements.css:7` (coluna 360px, conteúdo útil ~306px). Estimativa: ~360px de segmentado.
- Ver: PT-BR na janela de 1024px, aba Conquistas; se estoura, encurtar os textos ("Em curso") ou quebrar em duas linhas.

**C2. Anel de foco da linha do jogo cortado nas bordas**
- `achievements/achievements.css:76-85` (`.achp-games` com `overflow: auto` e `margin: 0 -10px`) + `:91-109` (`.achp-row`).
- Ver: Tab sobre a primeira linha; o contorno por fora do botão pode ser cortado em cima/esquerda.

**C3. Cabeçalho de altura fixa com nome longo ou zoom 200%** (1.8.8)
- `achievements/achievements.css:202` (`height: 200px`) e `:221-225` (nome 36px/1.05 sem limite de linhas).
- Ver: jogo com nome de ~60 caracteres em 1024px e com zoom 200%: o texto cresce para cima (`align-items: flex-end`) e pode ser cortado pelo topo do painel.

**C4. Tabela de pastas de ROMs na largura mínima**
- `settings/emulators/emulators.css:288-319` + `settings/emulators/EmulatorsPage.tsx:728-733` (6 colunas, 3 `<select class="field">` com `width:100%`, caminho até 280px; última coluna `<th />` sem nome, `:733`).
- Ver: 1024px em PT, com caminho longo: barra de rolagem horizontal ou selects espremidos; o `<th />` vazio precisa de nome acessível (texto oculto "Ações").

**C5. Varredura de lojas da Boas-vindas que falha em silêncio** (1.5.8)
- `welcome/steps.tsx:152` (`void api.refreshLibrary().catch(() => {})`).
- Ver: com o núcleo falhando (ou sem rede para a Steam): se o rodapé não mostrar erro por evento, o passo "Lojas" continua dizendo "Os jogos das lojas achadas entram na biblioteca" (`pt-BR.json:448`) sem aviso e sem "Tentar de novo". Conferir também o contraste dos selects/URL nativos (B3) no tema claro.
