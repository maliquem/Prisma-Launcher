# Auditoria da tela cheia / TV contra o guia de design

Escopo: `src/tv/*` (TvApp, Home, GamePage, Friends, Settings, Achievements, Edit, GameOptions, overlays Menu/Filters/Search, motor de foco, HintBar, Keyboard, tv.css), o CSS de Amigos na TV (`src/social/social.css`) e `src/ui/LogoMotion.tsx`.
Método: leitura do código (nenhuma captura). Caminhos relativos a `K:\src\Prisma Launcher\src`. Itens já listados no guia §4 foram pulados, salvo onde há linha nova ou caso pior.

Contagem: A = 14, B = 7, C = 9.

---

## A. Bugs de acessibilidade e usabilidade

### A1. Menu Start: "Biblioteca" não leva a lugar nenhum fora do Início (1.7.5, 1.7.8)
- `tv/overlays/Menu.tsx:106` (`onPress={onClose}`); `tv/TvApp.tsx:150-183` (não passa `onLibrary`).
- Caso: em Configurações, Conquistas, Amigos ou na página de um jogo, Start, Biblioteca (A). O menu só fecha e a pessoa continua na mesma tela. Os itens vizinhos (Conquistas, Amigos, Configurações) navegam.
- Correção mínima: `onLibrary` no TvApp que faz o mesmo reset dos outros callbacks (`setEditing(false); setGameId(null); setSettings(false); setAch(null); if (friends) setSection(before.current)`) e passá-lo ao Item.

### A2. Buscar pelo menu por cima de Configurações ou Amigos abre a página do jogo escondida atrás (1.7.2, 1.7.3, 1.7.6, 1.7.7)
- `tv/TvApp.tsx:83-91` (`open` só faz `setOv(null); setGameId(id)`), render em `:126-148` (Settings e Friends vêm depois do GamePage e cobrem).
- Caso: em Configurações, Start, Buscar, digitar, X num resultado ("Detalhes"). A página do jogo monta por baixo, o foco vai para o botão Jogar dela (não está inerte), mas a tela visível continua sendo Configurações. Nenhum foco visível; o primeiro B fecha a página invisível, o segundo fecha Configurações. Idem em Amigos. (Em Conquistas o `.tv-under` fica inerte, então não ocorre.)
- Correção mínima: em `open`, zerar também `setSettings(false)`, `setAch(null)` e `if (friends) setSection(before.current)`, como o Menu já faz.

### A3. Lista de Amigos não rola até o foco (1.7.3, WCAG 2.4.11)
- `tv/screens/Friends.tsx:363` (`<ul>` sem `data-sy`); `social/social.css:423` (`overflow: auto`); o motor só rola contêineres `[data-sx]/[data-sy]` (`tv/focus/Focus.tsx:60-89`).
- Caso: com 12 ou mais linhas (Perfil, Adicionar, pedidos, convites, conversas, cerca de 62px cada, altura útil ~830px), apertar baixo move o foco para uma linha fora da área visível. O foco "some" e a conversa da direita troca (o foco segue a conversa, `Friends.tsx:201-206`), sem nenhum item destacado na tela.
- Correção mínima: `data-sy data-pad="40"` no `<ul>`.

### A4. Amigos: X recusa pedido ou convite, mas a dica diz "Entrar na chamada" (1.7.8, 1.7.5)
- `tv/screens/Friends.tsx:380-415` (`onAlt` = recusar, sem dica) contra `:450-452` (dica X = voz sempre que `on && cur`; `cur` existe enquanto há conversas).
- Caso: com o foco numa linha de pedido de amizade ou convite de grupo, a barra mostra "X Entrar na chamada" e A "Selecionar" (que na verdade aceita). X apaga o pedido, ação destrutiva e sem confirmação, no lugar do que a dica promete. O handler do elemento ganha do da camada (`Focus.tsx:200-206`).
- Correção mínima: dica por foco, como já é feito para a nota do perfil (`:446`): se o foco está em `.req`, mostrar "A Aceitar / X Recusar" e esconder a dica de voz.

### A5. Amigos sem conversas: dica "Y Escrever" que não faz nada (1.7.8)
- Dica em `tv/screens/Friends.tsx:449` (sempre que não é perfil); handler em `:210` (`!on || cur || adding`).
- Caso: conta social ligada sem nenhum amigo/conversa (`cur` nulo, não está em "Adicionar"). A barra mostra Y e Y não faz nada.
- Correção mínima: usar a mesma condição `(!on || cur || adding)` ao montar a dica.

### A6. B não funciona enquanto a página do jogo ou a Edição carrega (ou se o dado nunca vem) (1.7.6)
- `tv/screens/GamePage.tsx:127` (`if (!g) return <div ref={root} .../>`), `tv/screens/Edit.tsx:97`, e `tv/TvApp.tsx:105-114` (sem tratamento de `back` quando nada consome).
- Motivo: sem item focável na tela nova, `cur` continua no cartão do Início (escondido). `focus.act` sobe a partir dele, passa pelo handler do Início (só trata prev/next/up) e B não chega à página. LB/RB trocam a seção do Início por baixo.
- Caso: abrir um jogo cujo detalhe falha ou demora, ou abrir Editar antes de `useGameEdit` voltar: B morto, sem saída até o dado chegar. Pior: em Edição, B vai para o handler do GamePage e fecha as duas telas.
- Correção mínima: em `TvApp.onAction`, depois do `focus.act`: `else if (a === "back" && !ov) { if (editing) setEditing(false); else if (gameId !== null) back(); }`.

### A7. Aba Capturas do Início: dica "A Jogar" mas A abre a página do jogo; herói não acompanha o foco (1.7.8)
- Dica `tv/screens/Home.tsx:354`; `CaptureCard` `:109-124` (A e X chamam `onOpen`); o herói só segue cartões com `data-row` (`:263`), e `CaptureCard` não tem.
- Caso: Início, aba Capturas, foco numa captura: a barra diz "A Jogar", o A abre os detalhes do jogo. O herói continua no primeiro jogo, mesmo andando por outras fileiras.
- Correção mínima: dica específica para `section === "captures"` (A Abrir) e `data-row={game.name}` no `CaptureCard`.

### A8. Botões do herói (Jogar, Detalhes): X morto enquanto a dica diz "X Detalhes" (1.7.5, 1.7.8)
- `tv/screens/Home.tsx:149-154` (`HeroButton` só trata `confirm`); dica `:355`.
- Caso: subir da primeira fileira para o botão Jogar do herói e apertar X: nada acontece, apesar da dica.
- Correção mínima: `HeroButton` com `a === "details"` chamando `onOpen`, ou esconder a dica quando o foco está no herói.

### A9. Página do jogo: conquistas e capturas são focáveis mas inertes ao A (1.7.8, 1.7.2)
- `tv/screens/GamePage.tsx:227` (`.tv-ach` com `data-f`, sem ação) e `:255` (`.tv-card` de captura com `data-f`, sem ação). Barra: "A Selecionar" (`:308`).
- Caso: página do jogo, descer até Capturas, A: nada. Não há visualizador de capturas na TV. Cada captura (até 24) e cada conquista é um ponto de parada que não faz nada.
- Correção mínima: tirar o `data-f` desses itens e deixar um só "Ver todas" (já existe para conquistas), ou ligar o A a abrir a aba Capturas. Se forem só visuais, o foco passa direto.

### A10. Busca: dicas erradas ao digitar (1.7.8)
- `tv/overlays/Search.tsx:132-138`; `tv/ui/Keyboard.tsx:149-170` (a tecla só trata `confirm`).
- Caso: foco numa letra do teclado: a barra mostra "X Detalhes", e X não faz nada (só vale num cartão de resultado). Com o foco num resultado, A mostra "Selecionar" mas lança o jogo (`Home.tsx:55-56`).
- Correção mínima: dica dependente do foco (teclado: A Digitar / B Fechar; resultado: A Jogar / X Detalhes). Sem controle para apagar letra (só a tecla na tela): dar a X o papel de apagar quando o foco está no teclado, mostrando a dica.

### A11. Teclados na tela sem barra de dicas, e B descarta o texto sem avisar (1.7.8, 1.7.6)
- `tv/screens/Edit.tsx:29-53` (`TextEntry`, a `HintBar` da tela fica em `:318`, depois do teclado) e `tv/screens/Friends.tsx:77-104` (`KbLayer`, sem dica própria). Contraste: `Search.tsx` tem `HintBar`.
- Caso: Edição, Descrição, digitar um parágrafo, B: tudo perdido sem confirmação, e a barra (se aparecer) diz "B Voltar". Start com o teclado aberto abre o menu por cima (`TvApp.tsx:110` só testa `!ov`) e escolher Configurações desmonta a Edição, perdendo o texto.
- Correção mínima: `HintBar` com A Digitar, B Cancelar, "OK" salva, em `TextEntry` e `KbLayer`; ignorar Start enquanto houver camada de teclado (flag no `TvApp` ou camada marcada).

### A12. Texto corrido abaixo de 20px do palco (1.7.9: corpo ≥ 20, rótulo ≥ 15)
Linhas que são frase ou descrição (não rótulo mono curto):
- `tv/tv.css:164` `.tv-opt small` 16px (descrição de toda linha de opção, ex. "Mostrar jogo", dica de FPS).
- `tv/tv.css:678` `.tv-note` 19px (avisos "Abra no desktop", relay, dica de Prisma); `:636` `.tv-feats span` 19px; `:788` `.tv-pt` 19px; `:890` `.tv-sub` 19px.
- `tv/tv.css:743` `.tv-nm small` 17px (descrição da conquista na página do jogo); `:1344` `.tv-areveal` 18px ("aperte A para revelar"); `:814` `.tv-kv` 18px; `:652` `.tv-blk h2 small` 18px; `:603` `.tv-tag` 17px; `:516` `.tv-cs` 17px (tempo de jogo de todo cartão); `:690` `.tv-kv3 small` 16px; `:778` `.tv-big2 small` 17px.
- `social/social.css:418` `.social-tv .st` 14px, `:511` `.tvf-voice .vt .cn` 13px, `:416` `.ttext` 18px, `:414` `.who` 18px (abaixo até do piso de 15px dos rótulos nos dois primeiros).
- Caso: lido a 3 m. O pior é o `.tv-opt small` e o `.tv-note` (frases inteiras em todas as telas de linhas).
- Correção mínima: subir os de frase para 20px; `.st` e `.cn` para ≥ 15px.

### A13. Amigos: histórico de mensagens sem como rolar pelo controle (1.7.3, 1.7.4)
- `tv/screens/Friends.tsx:339` (`MessageList size="tv"`), `social/MessageList.tsx:165-169` (`.msgs` é `overflow` próprio, não `[data-sy]` e nenhum item focável dentro).
- Caso: conversa com mais mensagens que a altura da área: só aparecem as últimas, as anteriores são inalcançáveis; o controle não tem rolagem (`tv/input/pad.ts` só lê o analógico esquerdo e o direcional como direção).
- Correção mínima: dar ao contêiner `.msgs` `data-sy` e tornar a lista alcançável (por ex. cima a partir das respostas rápidas foca a última mensagem), ou mapear LT/RT/analógico direito para rolar a conversa.

### A14. Conquistas na TV: dica não mostra A "Revelar" (1.7.8, 2.3)
- `tv/screens/Achievements.tsx:135-141` (nível do jogo) versus `Tile` `:330` (A revela secreta).
- Caso: conquista secreta em foco: o painel diz "aperte A", mas a barra não lista A; só aparece LB/RB, LT/RT, X, B. (Os botões divergentes do mock, §4.12, não foram repetidos.)
- Correção mínima: item `["confirm", t("tv.ach.reveal")]` quando o foco está numa secreta.

---

## B. Inconsistência com tokens, componentes e mockups aprovados

### B1. Texto de contraste fixo `#7d8899` e `#0b0d10` fora dos tokens (1.1.1, 1.8.1; §4.3 só cita `:67` e `:90`)
- `tv/tv.css:262` (`.tv-lbl`, o rótulo numerado de toda fileira e seção), `:313`, `:409`, `:517` (`.tv-cs`, tempo de jogo dos cartões), `:67` (`.tv-who`).
- `tv/tv.css:220` e `:346` (`#0b0d10` fixo em vez de `--on-primary`): "Jogar" (`.tv-pill.full`) e o botão do liga/desliga ficam com texto escuro mesmo se a paleta escolhida tiver primária escura.
- Caso: tema claro, o rótulo `#7d8899` sobre fundo claro dá cerca de 3,4:1 (< 4,5:1). Troque a paleta para uma primária escura e o texto de "Jogar" some.
- Correção mínima: `--text-dim` (ou `color-mix(var(--text) 60%, transparent)`) e `var(--on-primary)`.

### B2. Caracteres como ícone na TV (1.1.8; §4.10 só cita `Achievements.tsx:336`)
- `tv/screens/GamePage.tsx:243` (`›`), `tv/screens/Settings.tsx:48` (`›` em toda ActionRow), `tv/ui/OptionRow.tsx:359,361` (`‹ ›` em todo ciclo), `tv/screens/Achievements.tsx:116` (`›` na trilha), `tv/screens/Friends.tsx:375` (`+`), `tv/ui/Keyboard.tsx:196` (`⇧`).
- Correção mínima: um ícone de `tv/glyphs` ou `ui/icons.tsx` (seta direita/esquerda).

### B3. Amigos na TV tem foco e botões próprios, diferentes do resto da TV (1.7.2, 1.1.9, 1.1.4)
- `social/social.css:434` (`.tvf-side li.is-f`), `:447` (`.tvf .pill.is-f`), `:544` (`.tvf-field.is-f`): o foco é só a cor da borda (2px). No resto da TV é brilho + escala (`tv.css:168-173` `.tv-opt.is-f`, `:335-339` `.tv-pill.is-f`).
- `.tvf .pill` (`social.css:442`) refaz o botão em vez de `tv-pill`; raios 10/12/16px soltos (`:437`, `:424`).
- Caso: Amigos, linha da conversa com `sel` (fundo) e foco (borda) se confundem; a pílula de resposta rápida focada parece com a não focada.
- Correção mínima: usar a classe `.tv-pill` (e `.tv-opt`-style de foco) nesses elementos.

### B4. Guia 1.7.2 descreve um anel único que desliza; o código é um realce por elemento
- `tv/focus/Focus.tsx:119-127` (só troca a classe `.is-f`); não existe `data-ring` nem anel no `tv.css`. Menus e gavetas: `.tv-menu li.is-f` (`translateX(10px)`), sem a "barra vertical".
- Efeito: a regra do guia (anel que desliza, "o anel pula" com reduced motion, 1.6.7) não descreve a implementação; quem for conferir contra o guia verá falso desvio.
- Correção mínima: ajustar o texto do guia (1.7.2, 1.6.7) para "realce `.is-f` (brilho + escala)" ou registrar como pendência.

### B5. Seis componentes quase idênticos de "elemento focável que reage ao A" (1.1.9)
- `tv/screens/GamePage.tsx:25-47` (`Btn`), `tv/screens/Home.tsx:138-168` (`HeroButton`), `tv/screens/Achievements.tsx:42-64` (`Press`), `tv/screens/Friends.tsx:37-74` (`Pressable`), `tv/ui/Keyboard.tsx:149-170` (`Key`), `tv/overlays/Menu.tsx:58-71` (`Item`) e `ActionRow` em `Settings.tsx:35-51`.
- Efeito: cada um trata só um subconjunto de ações (causa direta de A4, A8, A10); é por isso que cada tela tem dicas diferentes para o mesmo botão.
- Correção mínima: um só `FocusButton` em `tv/ui` com `onPress`/`onAlt` e `tabIndex={-1}`.

### B6. Curvas e durações literais na abertura além das já listadas (1.6.1; §4.4 cita `LogoMotion.tsx:10-11`)
- `ui/LogoMotion.tsx:76,79,85,87,104,111` (`"ease-out"`/`"ease-in"` soltos), `:62-63` (ritmo multiplica durações em ms literais). O resto do mock usa `OUT`/`IN`.
- Efeito baixo (abertura aprovada em 2.4), mas escapa do teste `transitions.test.ts` por estar no TS.
- Correção mínima: `OUT`/`IN` nesses seis pontos.

### B7. Cores de painel fixas que ignoram o tema claro (1.1.1; §4.3 só cita `:67` e `:90`)
- `tv/tv.css:543,559,602,638,664,756,841,935` (`rgb(12 19 27 / …)`, `rgb(18 27 37 / …)`, `rgb(6 10 15 / …)`), sob texto em `--text` / `--text-2`. Ver C1 para a confirmação visual.
- Correção mínima: `color-mix(in srgb, var(--bg) N%, transparent)`.

---

## C. Precisa de captura para confirmar

### C1. Tema claro na TV: painéis escuros fixos com texto de tema claro
- Gaveta/busca (`tv.css:935` `.tv-bgx` 97% navy), página do jogo (`:664` `.tv-panel`, `:756` `.tv-side`), tags e botão voltar (`:559,602,638`).
- Hipótese: Configurações, Tema, Claro; abrir Busca ou a página do jogo: `--text`/`--text-2` escuros sobre navy dão texto ilegível.

### C2. Foco coberto pela barra de dicas em listas longas (1.7.3)
- Contêineres com `data-pad` 40 (`Achievements.tsx:195,297`) e a barra de 84px (`tv.css:35-49`, `z-index: 65`). Conferir se a última linha de conquistas ou a última linha de Configurações (`data-pad=140`) fica livre da barra quando focada.

### C3. Teclado na tela sobre a tela: a barra de dicas de baixo fica visível ou coberta?
- `Edit.tsx:317-323` (`HintBar` depois do `TextEntry`) e `Friends.tsx:442-474`. Se a barra da tela aparecer sob o teclado, ela mostra "B Voltar" que descarta o texto (A11); se `tv-ov` cobrir, o teclado fica sem dicas.

### C4. Conquistas com filtro vazio: foco na grade (sem `data-f`)
- `Achievements.tsx:249-254` (`focus.setFocus(... ?? g)`). A grade não é `.tv-at`; conferir se há anel visível ou se, para quem olha, o foco "sumiu" (B ainda funciona).

### C5. Aba Capturas com jogos sem nenhuma captura
- `Home.tsx:305,326,336`: `empty` olha `continueGames`, não as capturas. Provável: herói visível, sem fileira e sem mensagem de vazio; o foco cai no botão do herói.

### C6. Amigos, "Adicionar": `AddFriend` do desktop dentro da TV
- `Friends.tsx:313`. Os botões/campos internos não têm `data-f`; conferir se o código/QR/botão copiar mostrado na TV é utilizável só com o controle (hoje só Y digita o código).

### C7. Voltar da página aberta pela busca: onde o foco pousa
- `TvApp.tsx:86` (`opener.current = ov ? null : focus.focused`). Ao fechar a página, o foco vai para o cartão geometricamente mais próximo (`Focus.tsx:174-191`), não para o jogo aberto (1.7.7). Conferir o efeito na prática.

### C8. Abertura: veículo bloqueia cliques ~1,95 s e a entrada do controle passa por baixo
- `ui/logoMotion.css:12-15` (`.lm[data-kind="open"] { pointer-events: auto }`) contra 1.6.6 (clique no meio da animação vale na hora); `tv/input/useInput.ts:44-69` lê o controle desde o primeiro quadro. Com "Iniciar em tela cheia" ligado, A apertado durante o logotipo lança o jogo em foco por baixo.

### C9. Amigos: `sel` versus foco, contraste do realce de 2px
- `social/social.css:431,434`: confirmar se a borda `--primary` de 2px sobre `--surface` chega a 3:1 e se dá para distinguir a linha selecionada da focada.
