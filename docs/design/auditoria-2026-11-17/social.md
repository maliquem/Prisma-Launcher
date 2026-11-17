# Auditoria de UI: social (Amigos) contra GUIA_DESIGN.md

Escopo lido: `src/social/*` (FriendList, Conversation, ProfileEditor, Avatar, Composer, MessageList, AddFriend, NewGroup, Requests, FirstRun, InviteCard, Typing, notify/*, voice/*, social.css) e `src/desktop/friends/*`.
Só leitura. Itens de §4 do guia foram pulados, salvo onde há file:line novo. "Regra" = número no guia. Linhas de `social.css` são do arquivo atual.

---
## A. Bugs de acessibilidade e usabilidade (14)

**A1. Layout não colapsa na largura mínima da janela (1.2.3, 1.9.2, §2.7)**
- `social.css` `.social-page { grid-template-columns: 300px minmax(0,1fr) }` (~l.292); o arquivo não tem nenhum `@media` de largura (só o de reduced-motion, l.513). A janela Tauri tem mínimo 560 px.
- Caso: a 560 px o painel direito fica com 260 px. `.chead` tem `padding: 0 32px`, avatar 40 px e dois `.pill` com `white-space: nowrap` ("Convidar para jogar" + "Entrar na voz", em PT): estouram; `.tt` com `min-width:0` encolhe e o nome da conversa some. `.addf` (padding 40/48) deixa ~164 px: o `.addf-mine` (QR 132 + código mono 34px) não cabe.
- Correção mínima: `@media (max-width: 860px) { .social-page { grid-template-columns: 1fr } }` mostrando lista ou painel; `.chead` com `flex-wrap` e `min-height` em vez de `height: 76px`. Confirmar em captura (C5).

**A2. Foco não vai para o painel que abre (1.4.1, 1.7.10, 1.7.7)**
- `FriendsPage.tsx:83-118` troca `right` sem mover o foco; `AddFriend.tsx:86-95`, `NewGroup.tsx:45`, `ProfileEditor.tsx:86` e `Composer.tsx:59` não têm `autoFocus` (só `FirstRun.tsx:36` tem).
- Caso: teclado, Enter em "Adicionar" (`FriendList.tsx:139`): o formulário aparece à direita, mas o foco fica no botão, e como `side-col` vem antes de `panes` no DOM é preciso passar por todas as linhas de amigos e grupos para chegar ao campo. Idem ao abrir uma conversa: para digitar, Tab por toda a lista.
- Correção: `autoFocus` no primeiro campo de AddFriend/NewGroup/ProfileEditor e no input do Composer.

**A3. Janela em branco ao carregar e quando a consulta falha; falha de lista vira "ninguém por aqui" (1.3.1, 1.3.3, 1.3.5)**
- `FriendsPage.tsx:58` `if (!status.data) return null;` e `:74-76` (`friends.data ?? []`, `convs.data ?? []`, `presence.data ?? {}`) ignoram `isError`.
- Caso: serviço social lento ou parado: a janela Amigos fica só com o fundo, sem esqueleto, sem erro, sem "Tentar de novo". Se só `friends` falhar, o painel diz "Ninguém por aqui ainda. Use Adicionar…" (`social.page.noFriends`), como se a pessoa não tivesse amigos.
- Correção: `status.isError`/`friends.isError` renderizam `.empty` com `errorText()` e botão `refetch`; carregando >300 ms, `Skeleton` no lugar do `null`.

**A4. Erro ao carregar mensagens aparece como "Nenhuma mensagem ainda. Diga oi!" (1.3.5)**
- `MessageList.tsx:170-171`: `rows.length === 0 && !q.isPending` não separa erro de vazio.
- Caso: `socialMessages` falha numa conversa com histórico: a pessoa vê conversa vazia e pode achar que perdeu tudo.
- Correção: `q.isError ? <erro + Tentar de novo> : ...`.

**A5. Falhas engolidas em silêncio (1.5.2, 1.5.3, 1.5.8)**
- `Conversation.tsx:51-54` (`socialInvitePrisma ... .catch(() => {})`) e `:73` (`joinVoice ... .catch(() => {})`); `Requests.tsx:20` e `:24`; `VoicePane.tsx:27` (`const fail = () => {}` em mudo, ensurdecer, convidar, sair); `VoiceDock.tsx:24,32`.
- Caso: "Aceitar" pedido de amizade sem conexão: nada acontece e o pedido continua, sem aviso. Pior: `Requests.tsx:23-27` chama `dropGroupInvite(conv)` mesmo quando `socialAnswerGroup` falhou, então um convite de grupo que falhou **some da lista** e a pessoa o perde. "Sair" da chamada com erro não faz nada.
- Correção: `Toast` `data-tone="error"` com `errorText()`; em `answerGroup` só chamar `dropGroupInvite` se o `await` não falhar.

**A6. Clique morto em amigo sem conversa direta (1.5.1, 1.3.6)**
- `FriendList.tsx:101` `onClick={() => conv && onOpen(conv)}`: com `conv` indefinido não faz nada, sem `disabled`, sem aviso.
- Caso: amigo recém-aceito cuja conversa direta ainda não está em `convs`: a linha parece clicável (hover, cursor) e não responde. Não confirmei se o backend cria a conversa no aceite; se criar sempre, só ocorre entre o aceite e o refetch.
- Correção: `aria-disabled` com estado visual, ou criar/abrir a conversa no clique.

**A7. Crachás com `aria-label` em `<span>` sem papel (1.8.2, WCAG 4.1.2)**
- `FriendsNav.tsx:18` (`<span className="badge" aria-label=...>`) e `VoiceTile.tsx:27` (`<span className="vmute" aria-label=...>`). `aria-label` em elemento genérico é ignorado por leitores de tela.
- Caso: leitor diz "Amigos 3" sem "não lidas"; na chamada o ícone de mudo de um participante não é anunciado. `VoiceHud.tsx:16-20` nem tem rótulo.
- Correção: `role="img"` no span (ou texto visually-hidden).

**A8. Contador de não lidas na lista sem nome acessível (1.8.2, 1.8.7)**
- `FriendList.tsx:76-77` (usado em `:115` e `:174`): `<span className="ct">3</span>` dentro do botão: lê "Ana Disponível 3". Sem teto "99+" (o `FriendsNav.tsx:19` tem).
- Correção: `role="img"` + `aria-label={t("social.unreadCount", { n })}` (chave já existe, `pt-BR.json:881`) e `99+`.

**A9. Foco indicado só por borda de 1 px (1.3.8, 1.8.6, 1.8.1)**
- `social.css:402` `.ntf:hover, .ntf:focus-visible { border-color: var(--primary); outline: none }`; `:264-265` `.cbox:focus-within { border-color: var(--text-2) }` + `.cbox input { outline: 0 }`; `:535` `.prof-field input:focus-visible { outline: none; border-color: var(--primary) }`. §4.7 não cita esses.
- Caso: o campo de mensagem, onde a pessoa mais fica, só troca uma linha de 1 px de `--line` por `--text-2`: abaixo de 3:1 e sem contorno de 2 px; o cartão de aviso idem.
- Correção: `outline: 2px solid var(--primary); outline-offset: 2px` nos três (no `.cbox`, via `:focus-within`).

**A10. Alvo de clique de 14 px (1.8.5, WCAG 2.5.8)**
- `social.css:305-306` `.sec-add { padding: 0 }` com `svg` 14 px; usado em `FriendList.tsx:148` ("Novo grupo").
- Correção: `padding: 5px` (alvo 24 px).

**A11. Erros e sucessos não anunciados (1.5.7, 1.4.8)**
- `AddFriend.tsx:100-101` (`.ok-line`, `.err-line`), `NewGroup.tsx:66`, `FirstRun.tsx:45`, `Composer.tsx:77` (`.cerr`) sem `role="alert"`/`aria-live`; só `ProfileEditor.tsx:125` tem. Campos sem `aria-invalid`/`aria-describedby`.
- Caso: colar um código inválido e enviar: leitor de tela não diz nada; "Pedido enviado" também não.
- Correção: `role="alert"` nos erros, `role="status"` no `.ok-line`.

**A12. Avisos somem em 5 s, sem pausa nem histórico (1.8.9, 1.5.5, WCAG 2.2.1)**
- `NotificationCenter.tsx:12,18` `NOTICE_MS = 5000`; `dismissNotice` apaga de vez (`data/social/notices.ts:10`, sem histórico). Hover e foco não pausam.
- Caso: chega pedido de amizade ou convite para jogar (o aviso é um botão que abre o destino) enquanto a pessoa lê outra coisa ou usa teclado: em 5 s some e não há onde reler.
- Correção: pausar o timer em `onMouseEnter`/`onFocus`; avisos acionáveis (convite, pedido) ficam até fechar ou vão para um histórico.

**A13. Nome lido duas vezes e Avatar sem nome (1.8.2)**
- `Avatar.tsx:40-41` `role="img" aria-label={name}` sempre, mesmo ao lado do nome em texto: `FriendList.tsx:103-114`, `Requests.tsx:37-40`, `MessageList.tsx:117-124`, `NewGroup.tsx:57-58`. Leitor: "Ana, imagem, Ana".
- `VoiceHud.tsx:37` passa `names[...] ?? ""`: avatar sem nome nem inicial.
- Correção: prop `decorative` (`aria-hidden`, sem role) quando há texto ao lado; no HUD `t("social.unknown")`.

**A14. Rolagem puxada ao fim e histórico limitado a 200 (sem regra direta; 1.5.8)**
- `MessageList.tsx:163-166` rola ao fim a cada mudança de `rows.length`, mesmo com a pessoa lendo mais acima. `:149` busca só 200 e não há "mensagens anteriores".
- Caso: lendo algo antigo, o amigo escreve e a tela salta para o fim. Em conversa com mais de 200 mensagens as antigas ficam inalcançáveis.
- Correção: rolar só se já estava a poucos px do fim; botão que chama `socialMessages(conv, before, 200)`.
- Extra (1.9.4): `MessageList.tsx:68-69` `toLocaleTimeString([], …)` usa o idioma do Windows, não o do app; com o app em EN num Windows PT mostra "14:05" em vez de "2:05 PM".

---
## B. Inconsistência com tokens, componentes e telas aprovadas (10)

**B1. `.pill` é um segundo botão, com medidas próprias (1.1.9, 1.1.10)**
- `social.css:335-345`: altura **36px** (guia: 40 ou 32), `font-size: 13.5px` (guia: 14 ou 13), hover só muda a borda. Usado em `FriendList.tsx:139`, `ProfileEditor.tsx:65,69`, `Conversation.tsx:64,70`, `VoicePane.tsx:45,79,83`, `VoiceDock.tsx:21,30`. §4.8 cita só `Conversation.tsx`.
- Caso: na coluna esquerda, "Adicionar" (36 px) fica acima do `Button` de `Requests.tsx:42` (32 px), e no painel o `Button` de `AddFriend.tsx:96` tem 40 px: três alturas de botão na mesma janela, com hover e desabilitado diferentes.
- Correção: `Button variant="outline" size="sm"` e `variant="icon"` nos `pill ic`; `.bad`/`.muted` viram `data-tone`.

**B2. Campos feitos à mão, fora de `.field` (1.1.9, 1.1.4, 1.4.7)**
- Três estilos: `social.css:376-380` (`.addf-in input`, raio 6px, foco outline offset 1px), `:534-535` (`.prof-field input`, raio 6px, foco só borda) e `:263-265` (`.cbox`). Usados em `AddFriend.tsx:88`, `NewGroup.tsx:45`, `FirstRun.tsx:33`, `ProfileEditor.tsx:86,114`. Guia: uma linha = pílula, `.field`, foco com contorno na primária.
- Caso: o apelido em "Meu perfil" e o campo de código em "Adicionar" têm cantos de 6 px e foco diferentes um do outro e dos campos de Configurações.
- Correção: `className="field"` e apagar os blocos (Composer mantém a caixa, com foco como em A9).

**B3. Erro e "ocupado" na cor primária (1.1.3, 1.8.7)**
- `social.css:288` `.cerr`, `:385` `.err-line`, `:541` `.prof-err` e `:66` (`data-p="busy"`) usam `var(--primary)`; o guia reserva a primária para ação, item ativo e foco; já existe `--social-bad`.
- Caso: com paleta de primária azul ou verde, "Não foi possível enviar" aparece na cor do botão principal e do item ativo, e o "Ocupado" fica da cor da ação.
- Correção: um token de erro único para as três mensagens; busy com outra cor.

**B4. Raios fora da escala, além de §4.2 (1.1.4)**
- `social.css:174` (`.inv` 6px), `:309` (`.fr` 6px), `:367` (`.addf-mine` 8px), `:387` (`.pick-row` 6px), `:398` (`.ntf` 10px), `:469` (`.vmini .in` 8px), `:526` (`.me-btn` 8px), `:241` (`.tdots` 14px). Painéis/menus = `--radius-sm` 4px.
- Correção: `var(--radius-sm)` (o `.vhud` l.497, sobre o jogo, pode ficar).

**B5. Cores e sombras fixas novas no CSS de tela (1.1.1, 1.1.2, 1.1.5)**
- `social.css:38-39` (`.av` `#fff` + `text-shadow rgba`), `:182` (`--c1: #5b1a1a`), `:187` (`#05070a`), `:194-197,203` (`#fff`, `rgba`), `:399` (`box-shadow ... #000` em `.ntf`; aviso não é diálogo/menu/toast do guia), `:497` (`rgba(12,19,27,.55)`), `:503` (`#fff`). §4.3 cita só `--social-bad`.
- Caso: no tema claro o cartão de convite continua vermelho-escuro fixo e o `.vhud` azul-marinho, sem seguir paleta nem cor do jogo.
- Correção: `color-mix(in srgb, var(--primary) …, var(--bg))` na arte do convite; `--on-primary`/`--text` no texto; sombra do `.ntf` sem `#000`. O QR branco (`:368`) é exceção legítima.
- Foco: `.send` (l.267), `.sec-add` (l.305), `.vmini .tx` (l.470) e `.stack` não têm `:focus-visible`; caem no anel padrão do navegador, diferente do 2px primária (1.3.8).

**B6. Animação de propriedades que causam reflow (1.6.5)**
- `social.css` `.row.enter` anima `grid-template-rows` (`soc-rowH`, ~l.95), `.typing` (~l.226) e `.vmini` (l.465) transicionam `grid-template-rows`; `soc-glow` (l.138-140) anima `box-shadow`.
- Caso: mensagem nova numa conversa de 200 linhas reflui a lista a cada quadro. Vem do mock aprovado (§2.7), então é decisão a rever ou anotar como exceção no guia.
- Correção: anotar a exceção no guia, ou `transform/opacity` com altura medida uma vez.

**B7. Durações e atrasos literais (1.6.1)**
- `social.css:9-10,13` laços `2s`, `1.2s`, `0.9s` (§4.4 cita só `--social-sheen-delay`); `:243-244` `animation-delay: 0.15s/0.3s`; `:462-463` `-0.3s/-0.6s`.
- Correção: derivar de `--duration-*` ou declarar tokens de laço em `tokens.css`.

**B8. Semântica: listas sem `<ul>/<li>` e sem `<h1>` (1.8.3)**
- `FriendList.tsx:144-192` agrupa botões em `div role="group"`: o leitor não anuncia "lista de 12". `FriendsWindow.tsx:64-66`: o primeiro título é `h2` (`Conversation.tsx:61`, `ProfileEditor.tsx:60`), sem `h1`. `.sec` (`FriendList.tsx:146`, `Requests.tsx:31`) é `div`, não título.
- Correção: `<ul><li>` nas linhas; `h1` visually-hidden com `t("nav.friends")` em `FriendsWindow`.

**B9. Tamanhos de fonte fora da escala 14/13/12 (1.1.7)**
- `social.css:111` e `:265` (14.5px), `:249`, `:288`, `:383` (12.5px), `:338`, `:349` (13.5px), `:377` (15px). §4.1 cita só `:533`.
- Correção: 14/13/12.

**B10. Perfil grava sem feedback e descarta nome vazio em silêncio (1.4.9, 1.5.1)**
- `ProfileEditor.tsx:91-95`: ao sair do campo, nada indica que gravou; nome apagado volta ao anterior sem mensagem.
- Caso: troca o apelido e clica fora: não sabe se gravou; apaga o nome e ele "pula" de volta.
- Correção: marca discreta "Salvo" (ou `Toast`) e mensagem "O apelido não pode ficar vazio" com `aria-invalid`.

---
## C. Precisa de captura para confirmar (5)

**C1. Contraste de `--social-bad` (#e5484d) no tema claro (1.8.1)**: usado como texto em `social.css:340-343` (`.pill.bad`, `.muted`), `:488-489` (`.vhint.bad`, `.vmute`). Estimo ~3,9:1 sobre branco (abaixo de 4,5:1 para 13,5px). Medir com paleta clara e escura.

**C2. Texto branco no gradiente do avatar (1.8.1)**: `.av` (`social.css:38`, 14px em avatar de 36px, `fromOklch(0.62, 0.15, h)` em `Avatar.tsx:17`). Algumas matizes (amarelo/verde) devem ficar < 4,5:1 com `#fff`. A inicial é decorativa (o nome está no `aria-label`). Medir nas 360 matizes.

**C3. `--text-dim` em informação essencial (1.8.1, 1.8.7)**: `.fr small` (status e "visto há…", 12px), `.chead small`, `.st` (Entregue/Na fila, 11px mono) em `social.css:312-316,321,185`. Medir `--text-dim` sobre `--surface-2` (linha selecionada) em todas as paletas; se < 4,5:1, usar `--text-2`.

**C4. Bolinha "offline" quase invisível (1.8.1)**: `.av[data-p="off"]::after { background: var(--social-s3); transform: scale(0.8) }` (`social.css:66`) contra a borda `var(--under)`, quase a mesma luminosidade. Há texto "visto…", então não bloqueia; ver se some no tema claro.

**C5. Janela mínima 560 px em PT e EN, e posição dos avisos (1.9.2, 1.5.5, checklist §3)**: ver A1. Conferir `.chead`, `.addf-mine`, `.inv` (420 px, `max-width:100%`) e `.vgrid`. `.ntf-desk { right: 24px; top: 84px }` (`social.css:393`) fica no canto superior direito; o guia (1.5.5) diz inferior direito: ver no mock do Plano 10 se o topo foi aprovado.

---
Contagem: A = 14, B = 10, C = 5.
