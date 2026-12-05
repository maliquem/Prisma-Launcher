# Prisma Launcher: Plano 11, overlay dentro do jogo

Serve para: especificar a janela `overlay` dentro do jogo (controle, foco, Steam, DirectX 9, abas e Prisma).
Estado (2026-12-05): implementado em `plano-4-interface` com Guia (segurar 1 s via `GuideHold`), atalho `Shift+Tab` configurável (`overlay.shortcut`), `overlay_everywhere`, uBOL e `cap::FILES`.
Próximo passo: sem pendências de código; validar no teste manual em jogos DX9/DX11 e atalho global.
Referência original: 2026-11-17, roteiro `../plans/2026-11-16-roteiro-planos.md`, visual direção C "Noite editorial" (Plano 5) e telas base Plano 8.

## 1. Decisões (resumo)

| Tema | Decisão |
|---|---|
| Janela | Uma janela WebView2 do próprio launcher, rótulo `overlay`: transparente, sem borda, sempre no topo, do tamanho do monitor do jogo. Escondida quando fechada, criada na primeira abertura |
| Abrir e fechar | Segurar o Guia por 1 s abre (`GuideHold`), ou atalho de teclado configurável (`Shift+Tab` por padrão, chave `overlay.shortcut`); apertar o Guia de novo (`Guide::Close`)/atalho/`B`/`Esc`/clicar fora/`Alt+Tab` fecha |
| Ligar | Toggle por jogo na página do jogo (desktop e TV), desligado por padrão, ou chave global `overlay_everywhere` |
| Tela cheia exclusiva | Detectada na hora de abrir (`SHQueryUserNotificationState`); o overlay não abre e o launcher mostra o aviso quando o jogo fecha |
| DirectX 9 | Detectado no próprio processo do jogo (`d3d9.dll` sem `d3d11`/`d3d12`), alimentado também pelo PCGamingWiki (Plano 18). Só exibe aviso sugerindo modo janela / Fullscreenizer |
| Clique | Overlay aberto pega todo clique; clicar fora dos painéis fecha. Não há modo "preso na tela" com clique passando |
| Steam | `OverlayAppEnable = 0` só quando a Steam está fechada na hora de abrir o jogo, com diário para devolver. Steam já aberta: não mexe, só avisa (ver §6) |
| Prisma | Não depende do Prisma. Com ele conectado, **todas** as opções da barra do Prisma entram no overlay |
| Conteúdo | Abas Principal (ações rápidas, sessão, conquistas, amigos, Arquivos P2P em curso), Social (incl. Arquivos P2P), Prisma (5 cartões), Conquistas, Capturas, Navegador (com uBOL opcional); abas dão a volta |
| Um overlay só | O mesmo no desktop e na tela cheia. Mouse, teclado e controle ao mesmo tempo; com controle aparecem os ícones dos botões e o foco fica maior, sem mudar o layout |
| Animação | Abrir: o jogo borra e escurece enquanto os painéis entram (~260 ms). Fechar: o contrário, mais rápido (~180 ms) |

Mock-up de referência: `assets/2026-11-17-plano-11-overlay-mock.html`.

## 2. Objetivos, não objetivos e o que seria falhar

**Objetivos**
- Abrir por cima de um jogo em janela ou janela sem borda, sem sair do jogo, só com o controle.
- Usar o Guia sem pedir nada ao Prisma: o `sys/guide.rs` já emite `pad-guide` (segurado/solto) sem foco.
- Devolver tudo como estava: foco no jogo ao fechar e o overlay da Steam ligado de volta.

**Não objetivos** (cortados desta versão)
- Injeção de DLL ou hook de `Present`. Jogo em tela cheia exclusiva fica sem overlay; o aviso explica.
- Anotações por jogo, mixer separado do volume do chat de voz, widgets presos na tela por cima do jogo.
- Gravar e salvar replay sem o Prisma (quem grava é ele; sem o Prisma esses botões não aparecem).

**Seria falhar**
- O jogo perder o foco e não voltar quando o overlay fecha.
- O overlay da Steam ficar desligado depois que a pessoa abre o jogo pela Steam, sem ela saber por quê.
- O toque no Guia abrir dois overlays (o nosso e o radial do Prisma) ao mesmo tempo, sem separação clara (toque = radial, segurar 1 s = overlay).

## 3. Janela e foco

- Criada como a do HUD de voz (`src-tauri/src/social.rs`): `transparent`, `decorations(false)`, `always_on_top`,
  `skip_taskbar`. Montada por `pickRoot("overlay")` em `src/windows.tsx`.
- **Posição:** o monitor onde está a janela principal do jogo (pelo pid que o rastreador já conhece), ocupando o
  monitor inteiro. Fundo escurecido a ~60 % com os painéis por cima.
- **Abrir:** mostra, traz para a frente e pega o foco (a Gamepad API do WebView2 só lê com a janela em foco).
- **Jogo borrado:** uma janela transparente não anima o desfoque do que está atrás (Acrylic liga ou desliga, sem transição).
  Ao abrir, o launcher captura um quadro GDI do monitor do jogo (`media/overlay-shot.jpg`) e anima o CSS (desfoque 0 → 18 px, brilho 100 → 55 % e escala 1 → 1,03 em 260 ms, painéis em cascata de 30 ms).
  Fechar faz o caminho de volta em 180 ms; com "reduzir movimento", só esmaece; se a captura falhar, fica só escurecido.
- **Fechar:** esconde e devolve o foco à janela do jogo (`SetForegroundWindow`; o launcher ainda é o processo em
  primeiro plano nesse momento, então o Windows deixa).
- **Clique:** com o overlay aberto, tudo vai para ele; clicar no fundo escurecido fecha. Isso resolve o "clique
  passando para o jogo" do roteiro sem polling: overlay fechado = janela escondida, overlay aberto = janela
  interativa. O HUD de voz continua como está (sem clique).
- Arrastar e soltar entre o overlay e o jogo: fora.

## 4. Botão Guia e atalho

- O overlay ouve o mesmo `pad-guide` que o `screenMode.tsx` usa (`crates/launcher-core/src/overlay/tap.rs`, `GuideHold`).
  **Segurar por 1 s** (`HOLD = 1 s`) com um jogo com overlay em foco abre o overlay; com o overlay aberto, apertar o Guia de novo (`Guide::Close`) fecha na hora (com o launcher em foco, 1 s abre a tela cheia e 2 s fecha).
- Só vale quando: há um jogo aberto pelo launcher com o overlay ligado (`overlay_games` ou `overlay_everywhere`) **e** o primeiro plano é a janela desse jogo (ou o próprio overlay/`navegador`, para fechar).
- **Prisma:** o radial dele abre ao **soltar um toque rápido** (ou Back, conforme configuração do Prisma); portanto, **toque rápido = radial do Prisma** e **segurar 1 s = overlay do launcher**. Os dois convivem sem conflito no Guia.
- **Game Bar:** o Prisma já trata quando ativo. Sem o Prisma, há a opção **Desligar a Barra de Jogo do Windows** em Configurações > Geral > Overlay, além do ajuste nas configurações do Windows ("Abrir a Game Bar com este botão do controle").
- **Teclado:** atalho global configurável (`overlay.shortcut`, **`Shift+Tab` por padrão**), atualizado ao vivo (`update_shortcut`).
  Registrado só enquanto um jogo com overlay está rodando (`tauri-plugin-global-shortcut`); inicialmente `Ctrl+Shift+O`, foi alterado para `Shift+Tab` (como na Steam) após revisão.

## 5. Ligar por jogo, aviso de janela e DirectX 9

- **Toggle "Overlay do launcher"** na página do jogo (desktop e TV, chave `overlay_games` na tabela `settings`), mais chave global **"Ativar overlay para todos os jogos"** (`overlay_everywhere`) nas Configurações > Overlay.
- **Aviso ao ligar** (uma vez por jogo, sempre também no manual): "Para o overlay funcionar, o jogo precisa abrir
  em modo janela ou em janela sem borda (borderless)." Com o Prisma conectado e com a capacidade
  `fullscreenizer`, o aviso acrescenta: "Se o jogo só tiver modo janela, ligue o Fullscreenizer do Prisma: ele
  deixa a janela em tela cheia sem borda." e um botão **Ligar os dois**, que liga o overlay e o Fullscreenizer
  pelo `prismaSet` que a barra do Prisma já usa.
- **DirectX 9, recorte mínimo sem PCGamingWiki:** quando o jogo roda, o launcher olha os módulos do processo uma
  vez (~10 s depois de abrir): `d3d9.dll` carregado e nenhum `d3d11.dll`/`d3d12.dll` = DX9. Guarda em
  `games.graphics_api` (coluna nova, texto: `dx9` por enquanto). Se o overlay está ligado e o jogo é DX9, o aviso
  de cima vira o específico do roteiro: "Jogos DirectX 9 quase nunca têm janela sem borda. Abra o jogo em modo
  janela; com o Fullscreenizer ele fica em tela cheia com o overlay." (sem Prisma: só a primeira frase e "use o
  modo janela"). O Plano 18 preenche a mesma coluna pelo PCGamingWiki antes da primeira vez.
- **Quando não consegue aparecer:** ao tocar o Guia, se `SHQueryUserNotificationState` disser
  `QUNS_RUNNING_D3D_FULL_SCREEN`, o overlay não abre (uma janela por cima não apareceria). O launcher anota e,
  quando o jogo fecha, mostra o aviso na janela de avisos: "O overlay não abriu em {jogo}: ele estava em tela
  cheia exclusiva." + a mesma sugestão de modo janela/Fullscreenizer. Uma vez por jogo, até a pessoa mudar algo.

## 6. Overlay da Steam

O que sabemos: a Steam lê o `localconfig.vdf` ao abrir e grava por cima ao fechar. Mudar o arquivo com a Steam
aberta não vale para esta sessão e é desfeito quando ela fecha. Não há opção por linha de comando para desligar
o overlay de um jogo.

Decisão:
1. **Steam fechada ao abrir o jogo pelo launcher:** antes de chamar `steam://rungameid/...`, o launcher grava
   `OverlayAppEnable "0"` no app do jogo, no `localconfig.vdf` da conta ativa (o mesmo caminho que
   `sources/steam.rs` já lê), e um **diário** (`steam-overlay.json`) ao lado da pasta de mídia (pasta de dados do launcher) com appid, a conta e o valor de antes (ausente = sem a chave).
2. **Devolver:** o valor só pode voltar com a Steam fechada (se não, ela grava o 0 de novo ao sair). O launcher
   confere o diário ao iniciar e a cada vez que vê a Steam fechar (o lister de processos já existe); com a Steam
   fechada, devolve o valor de antes e apaga o diário. Se o launcher fechar no meio, o diário fica e a devolução
   acontece na próxima vez que ele abrir com a Steam fechada.
3. **Steam já aberta (o caso comum):** o launcher não mexe no arquivo. Na primeira vez que o overlay abre num
   jogo da Steam, ele mostra uma faixa: "O overlay da Steam também usa o botão Guia. Para desligá-lo só neste
   jogo: Steam → Propriedades do jogo → Geral → Ativar o overlay da Steam durante o jogo."
4. Consequência a aceitar: no caso 1, se a pessoa abrir o mesmo jogo pela Steam antes de fechar a Steam, o overlay
   da Steam continua desligado nesse intervalo. O manual diz isso.

Fechar e reabrir a Steam para valer na hora: botão **Reiniciar a Steam e desligar** na página do jogo (desktop e
TV), com confirmação porque derruba downloads. Recusa com o jogo aberto (fechar a Steam mataria o jogo). Fecha a
Steam com `steam.exe -shutdown`, espera até 60 s, grava o arquivo com o diário e reabre a Steam; a devolução
espera a Steam reaberta e vale quando ela fechar de novo.

## 7. Conteúdo

Barra de cima fixa: logo do jogo, tempo da sessão, hora, amigos online, indicador de gravação/replay e dica de fechar.
Abaixo, abas (`LB`/`RB` no controle, `Q`/`E` ou clique no mouse/teclado), nesta ordem: Principal, Social, Prisma, Conquistas, Capturas, Navegador; a troca dá a volta entre a última e a primeira.
A comunicação com o Prisma usa o `prisma-link` (`prisma_set`, `set_option`, `save_replay`, `record`, `invite_for_game`, `sound.eq`, `hdr.caps`, `cap::FILES` e abertura do perfil no Prisma).

| Aba | O que mostra |
|---|---|
| **Principal** (abre nela) | Ações rápidas em blocos grandes: **Gravar**, **Salvar replay**, **Convite de tela**, **Medidor** (`meter.on_launch`), **Limite de FPS**, **Volume do jogo** + mudo e **Saída de som**. Ao lado: sessão (início, tempo, AFK), conquistas, amigos online e cartão rápido de **Arquivos P2P** (quando há transferências ativas ou pares online com arquivos) |
| **Social** | Amigos, conversas, convites, voz e painel **Arquivos P2P** sem diálogos nativos (`src/social`) |
| **Prisma** | 5 cartões do `PrismaPanel`: **Desempenho** (medidor, limite/máx FPS, energia), **Som** (saída, entrada, volume fixo, equalizador `sound.eq`), **HDR e shaders** (HDR ao abrir, Auto HDR, Modo, HDR próprio, shaders, preset e **Ajustar no Prisma**), **Imagem e controle** (Fullscreenizer, Otimizar, perfil do controle) e **Replay** |
| **Conquistas** | Progresso e lista do jogo atual (virtualizada, igual à TV; inclui RetroAchievements em emuladores) |
| **Capturas** | As desta sessão primeiro, depois as do jogo (`captures::scan::list_dir`) |
| **Navegador** | Campo de endereço, favoritos (busca direta do jogo), voltar, avançar, recarregar e fechar; abre a janela `navegador` (com uBOL opcional via `browser.adblock`) |

Sem o Prisma conectado, a aba Prisma e os blocos dele na Principal somem; no lugar, um cartão "Instale ou abra o
Prisma para gravar, medir FPS e trocar o som".

**Mouse, teclado e controle no mesmo overlay.** O layout é o mesmo para os três. O overlay troca de modo pela
última entrada: mexer o mouse ou teclar = modo mouse (hover, foco fino, rodapé com teclas); apertar algo no
controle = modo controle (o item em foco ganha destaque e cresce um pouco, sem contorno, igual à seleção da tela cheia; a seleção do mouse e teclado fica como está; ícones dos botões nas abas e no rodapé, no estilo do
controle em uso, como na TV). A troca é instantânea e não mexe na posição de nada. No controle, o direcional usa foco espacial, os analógicos movem o cursor e rolam via `pad_mouse` (LB/RB trocam abas), e no teclado setas/Tab/Enter ficam nativos.

**Navegador:** janela `navegador`, sem borda, no mesmo monitor, abaixo do overlay na pilha, com a página pedida.
O campo de endereço fica no overlay; Enter navega (`webview.navigate`). Sem capacidades do Tauri: o rótulo
`navegador` não entra em `capabilities/default.json`, então a página não chama nada do launcher. A CSP do
launcher não vale para ela (é outra origem). Fecha junto com o jogo.

## 8. Testes

- Rust: a regra de segurar Guia 1 s (`GuideHold`: `HOLD = 1 s`, segurar abre, toque com overlay aberto fecha na hora, toque fechado não dispara); o diário da Steam (grava,
  devolve com a chave ausente e presente, não devolve com a Steam aberta, sobrevive a um "fechou no meio") com
  `localconfig.vdf` em pasta temporária; a classificação DX9 a partir de uma lista de módulos.
- TS: o toggle e os avisos da página do jogo (com e sem Prisma, DX9 e não); `pickRoot("overlay")`; as abas do
  overlay e o B/Esc fechando; a aba Prisma e os blocos dele somem sem o Prisma; cada bloco da Principal chama o
  `prismaSet`/`saveReplay`/`record` certo; a troca de modo mouse ↔ controle pela última entrada.
- Nada de rede, registro ou pasta do usuário nos testes. Janela, foco, `SHQueryUserNotificationState` e a Steam de
  verdade ficam para a conferência no app.

## 9. Manuais

`docs/guide/GUIA.md` e `GUIDE.md` têm a seção "Overlay": como ligar (por jogo e global), `Shift+Tab` e Guia 1 s, janela/borderless, Fullscreenizer, DX9, Steam (caso 4 da §6 e **Reiniciar a Steam e desligar**), Navegador c/ uBOL e Game Bar.

## 10. O que mudou na implementação

- **Foto do fundo:** tirada por GDI do monitor do jogo ao abrir (`media/overlay-shot.jpg`) e borrada no CSS.
- **Diário da Steam:** fica ao lado da pasta de mídia (na pasta de dados do launcher), não num caminho fixo.
- **Navegador:** é uma janela própria (`navegador`, sem capacidades, só http/https) posta sobre o quadro da aba,
  em px físicos.
- **Atalho `Shift+Tab`** (o mesmo da Steam, pedido depois da aprovação): registrado só enquanto roda um jogo com o
  overlay ligado, porque o atalho global prende a tecla em todo programa.
- **DirectX 9:** só um aviso, não bloqueia: jogar no modo janela e maximizar com o Fullscreenizer.
- **Favoritos do navegador:** PCGamingWiki, GameFAQs, Fandom, StrategyWiki, IGN, HowLongToBeat e Speedrun.com,
  abrindo a busca pelo nome do jogo.
- **Analógicos como mouse (rodada 3):** com o overlay aberto, `launcher_core::sys::pad_mouse` lê o estado que o
  laço do XInput e os controles da Sony publicam: o analógico esquerdo move o cursor real (`SendInput`), o direito
  rola, e o A clica enquanto o cursor é quem aponta (até o direcional ser apertado; o overlay sabe pelo evento
  `overlay-stick`). No overlay os analógicos não andam mais pelo foco, e as abas só trocam com LB/RB.
- **Navegador no modo desktop (rodada 3):** sem script nas páginas (o `overlay_pad.js` saiu). Com o navegador em
  foco, LB/RB chegam ao overlay pelo `pad_mouse` (evento `overlay-pad`) e o B volta uma página.
- **Alt-Tab (rodada 3):** se o foco sai do overlay e do navegador para outro programa, o overlay some sem animar e
  sem devolver o foco ao jogo.
- **Ponte do Prisma (rodada 3):** as opções chegam ao Prisma pelo `set_option` com o exe e o pid do jogo; medidor,
  limite e valor de FPS e Fullscreenizer valem com o jogo aberto.
- **Teclado:** setas, Tab e Enter ficam nativos; o overlay trata só Esc, Q/E e R (e nada enquanto se digita).
- **Medidor:** a chave da Principal usa `meter.on_launch` (desligado ↔ compacto).
- **Tempos de animação:** os do mock, como variáveis `--ov-*` no `overlay.css` (regra dos tokens de movimento).
- **Aba Prisma (rodada 3 e Parte 5/Fase 5):** `PrismaPanel` hoje reúne **5 cartões** (**Desempenho**, **Som** [com `sound.eq`], **HDR e shaders** [com `hdr.caps.shaders` e **Ajustar no Prisma**], **Imagem e controle** e **Replay**).
  Usa uma opção por linha e etiquetas AGORA / AO ABRIR (convite e gravação seguem na Principal; Arquivos P2P entrou em Principal e Social na Fase 5).
- **Atalho, Guia e `overlay_everywhere` (rodada 3 / Parte 6):** atalho `Shift+Tab` configurável ao vivo (`overlay.shortcut`) e chave global `overlay_everywhere`.
  Inclui extensão uBOL opcional no navegador (`browser.adblock`) e botão do Guia alterado do toque (<400 ms) para **segurar 1 s** (`GuideHold`, liberando o toque ao radial do Prisma).
- **Listas do controle (rodada 3):** `PadSelect` no lugar dos `<select>` do overlay. Aberta, ela recebe as ações antes
  do overlay (`overlayMenu` em `nav.ts`): cima/baixo andam, A confirma, B, LB e RB fecham. Abre para cima quando não
  cabe embaixo do painel. O FPS máximo é um `‹ n ›` com `data-adjust` (o `nudge` manda o evento `adjust`) e vale após 400 ms.
- Steam: botão Reiniciar a Steam e desligar na página do jogo, com confirmação em dois toques; o núcleo recusa com
  o jogo aberto e a devolução do overlay da Steam espera ela reabrir e fechar de novo.
