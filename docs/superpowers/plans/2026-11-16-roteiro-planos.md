# Roteiro dos próximos planos

Estado em 2026-11-16: os Planos 1 a 6 estão feitos no ramo `plano-4-interface`, sem push. Cada plano abaixo ganha
spec e plano próprios antes de começar. A pesquisa técnica que embasa os Planos 10 e 11 está em
`docs/research/2026-11-16-social-voz-overlay.md`, escrita por um subagente e ainda não revisada.

## Para fechar a v1

### Plano 7 · Editar jogo
Parte B do Plano 5, já escrita em `2026-11-13-plano-5b-edicao.md`. Ela tem 14 tasks e nenhuma foi feita.
Abas Geral, Avançado, Instalação, Mídia, Links, Ações e Scripts; arte do usuário; baixar metadados; scripts e
companheiros ao abrir; HDR ao abrir. A migração dela é a V10. Também passa o campo `platform` do Plano 6 para
os termos.

### Plano 8 · Tela cheia
- Paridade de recursos com o modo desktop: biblioteca, filtros, busca, listas, página do jogo, conquistas,
  capturas, barra do Prisma, edição e configurações. Tudo alcançável só com o controle.
- Foco espacial próprio; Gamepad API do WebView2. A abre, B volta, Y abre os filtros, Start abre o menu.
- Ícones de botão de Xbox, PlayStation e Nintendo. O pacote Kenney Input Prompts é CC0. O ícone segue o último
  controle que mandou entrada, e o tipo vem do fabricante (Microsoft 045e, Sony 054c, Nintendo 057e). O `id` da
  Gamepad API não tem formato padrão, então isso precisa ser testado com controles reais.
- O visual ainda vai ser definido, numa etapa de direção visual como a do Plano 5.
- Entradas: botão no desktop, `--fullscreen` e a opção "abrir em tela cheia".

### Plano 9 · Distribuição e pendências
- Instalador NSIS e atualização assinada pelo plugin updater, com releases no GitHub.
- Guia do usuário em inglês e português.
- Atualização de conquistas em segundo plano, com progresso. Hoje leva cerca de 15 min para 84 jogos.
- Achar a causa da corrupção do `library.db` vista no Plano 4.
- Conferir na janela o que os roteiros dos Planos 3, 4 e 5 deixaram para depois.
- **Tela de boas-vindas, obrigatória antes do primeiro release público.** Ela abre na primeira execução, depois
  da instalação, para a pessoa deixar tudo configurado antes de começar. Cada passo pode ser pulado, e a tela
  pode ser reaberta nas Configurações. Os passos:
  - **Idioma:** já vem o idioma do sistema, e a pessoa pode trocar. Hoje são inglês e português. A lista sai de
    `LANGS`, para os idiomas novos entrarem sozinhos.
  - **Prisma:** se não estiver instalado, explicar o que o Prisma é e quais funções ele traz ao launcher
    (Medidor, HDR, Som, Fullscreenizer, Otimizar, Replay, Compartilhar e controle). Depois, perguntar se a
    pessoa quer instalá-lo automaticamente. Se ela disser sim, baixar do release oficial no GitHub, conferir a
    assinatura ou o hash e instalar, mostrando o progresso. Se o Prisma já estiver instalado, só mostrar a versão.
  - **Lojas:** detectar Steam, Epic, GOG e as outras que o launcher suporta, mostrar quais achou e já começar o
    scan automático. Quando houver mais de uma conta Steam, mostrar qual é a ativa. A pessoa pode acrescentar
    pastas de jogos avulsos.
  - **Chaves de API dos metadados**, como IGDB/Twitch e SteamGridDB: um link para onde se pega cada chave e um
    campo para colar. A pessoa digita, e a chave vai para o Credential Manager. Os metadados e a arte começam a
    baixar em segundo plano, para a biblioteca já aparecer completa no fim.
  - **Comportamento:** abrir junto com o Windows (e se abre minimizado na bandeja), o que o botão fechar faz
    (`OnClose`) e se o launcher abre em desktop ou em tela cheia (Plano 8).
  - **Sugestões ainda a decidir:**
    - importar as conquistas logo de início, com o aviso de que demora;
    - escolher a pasta das capturas;
    - testar o controle e escolher os ícones Xbox, PS ou Nintendo, para a tela cheia;
    - receber atualizações automáticas;
    - uma tela final com o resumo do que foi achado (jogos por loja), que leva à biblioteca já carregando.

## Depois da v1

### Plano 10 · Social
- **Sem conta:** o código de amigo é a chave pública do iroh (NodeId), que o Prisma já usa. Ela autentica a
  conexão por si. O NodeId é longo; a spec decide se mostra o código inteiro, um QR ou um convite curto.
- **Lista de amigos e presença** (online, jogando o quê) pelo iroh-gossip.
- **Mensagens de texto** diretas. Sem servidor não há caixa postal. A mensagem para um amigo offline fica na
  fila de quem enviou e sai quando os dois estiverem online.
- **Convites do Prisma:** assistir e jogar junto, usando as funções que o Prisma já tem.
- **Voz P2P:** datagramas QUIC do iroh, mais Opus (`opus-codec`), `cpal` para o áudio e
  `webrtc-audio-processing` para o cancelamento de eco. O exemplo de referência é o `callme` da n0, que usa
  `iroh-roq` e é experimental, parado desde 2025. Não é preciso criar um protocolo.
- **Grupos:** malha completa, em que cada um envia para todos. Em voz a banda não é o limite: 6 pessoas usam
  cerca de 240 kbps de upload. Limite proposto: 6 a 8 pessoas. Acima disso, um participante mistura o áudio.
- **Decisão pendente: relays.** Os relays públicos da n0 servem para desenvolvimento e teste, não para produção.
  Para produção, é preciso o Shared Relays pago da n0 ou um relay próprio, que é de código aberto. É preciso
  conferir o que o Prisma usa hoje.

### Plano 11 · Overlay
- Uma janela WebView2 transparente, sem borda e sempre no topo, aberta por atalho durante o jogo.
- Funciona com jogos em janela sem borda. Não terá injeção de DLL nem hook de `Present`, que é como Steam,
  Discord e NVIDIA fazem: isso exige muito trabalho, e anti-cheats como EAC bloqueiam overlays de terceiros.
- **Aviso obrigatório ao jogador:** "Para o overlay funcionar, o jogo precisa abrir em modo janela ou em janela
  sem borda (borderless)". Se o jogo estiver em modo janela e o Fullscreenizer do Prisma estiver ligado, ele
  já vira borderless em tela cheia; o aviso e o manual devem sugerir isso. No Windows 11, as otimizações de
  tela cheia fazem a maioria dos jogos DX11/DX12 em "tela cheia" se comportar como borderless. A tela cheia
  exclusiva de verdade ainda existe em alguns casos, como em jogos DX9 antigos ou com essas otimizações
  desligadas. O overlay deve detectar quando não consegue aparecer e mostrar o aviso.
- **Liga e desliga por jogo:** um toggle de overlay em cada jogo, como as opções do Prisma. O overlay é do
  próprio launcher e não depende do Prisma.
- **Jogos DirectX 9:** a versão do DirectX vem do PCGamingWiki (Plano 18). Jogos DX9 quase nunca têm janela sem
  borda, mas costumam ter modo janela. Ao ligar o overlay num jogo DX9, o launcher avisa que o overlay só funciona
  com o jogo em modo janela e sugere ligar o Fullscreenizer, para o jogo ficar em tela cheia com o overlay. Se a
  pessoa disser sim, o launcher liga os dois de uma vez. O Fullscreenizer é do Prisma: se o Prisma não estiver
  instalado, o aviso diz só para usar o modo janela.
- Por isso, a parte do Plano 18 que lê o PCGamingWiki precisa vir antes deste plano, ou entrar nele.
- **Conteúdo:**
  - a parte social (amigos, mensagens, convites, voz);
  - todas as opções da barra do Prisma, para mudar sem sair do jogo;
  - um navegador, que é outra janela WebView2, a mesma do Tauri. Não é preciso um navegador em Rust: o Servo é
    pré-1.0 e o Blitz é alpha.
- **Outras funções sugeridas:**
  - conquistas do jogo, com progresso;
  - capturas e replays da sessão;
  - tempo de jogo da sessão;
  - anotações por jogo;
  - mixer de volume do jogo e do chat.
- **Problemas conhecidos:** clique passando para o jogo (`set_ignore_cursor_events` com polling), foco e
  arrastar e soltar.
- **Overlay da Steam desligado:** quando o jogo for aberto pelo Prisma Launcher com o overlay ligado, o overlay da
  Steam precisa estar desligado, para os dois não brigarem pela tela e pelo botão Guia. Quando o jogo fecha, o
  overlay da Steam volta a ficar ligado. Se a pessoa abrir o jogo pela Steam, o overlay da Steam fica ligado
  como sempre. A spec decide como desligar só naquela sessão: a opção por jogo da Steam (`OverlayAppEnable`
  no `localconfig.vdf` da conta ativa) ou outro caminho, e como devolver a opção se o launcher fechar no meio.

### Botão Guia do controle (tela cheia e overlay)
- **Fora do jogo, com o Prisma Launcher em foco:** segurar o Guia por 1 s abre o modo tela cheia; segurar por
  2 s fecha. O launcher precisa pegar o botão antes dos outros apps (Steam, Xbox Game Bar).
- **Dentro do jogo, com o overlay:** um toque no Guia abre o overlay, e outro toque fecha.
- **O Prisma já lê o Guia.** Ele lê o botão mesmo sem foco: os controles Xbox pela função escondida do XInput
  (ordinal 100) e os de PlayStation e outros pelo HID (`K:\src\Prisma\src\sys\pads.rs`). Ele já separa toque de
  segurar e abre o menu radial com o Guia (`radial.rs`), e também já faz a função normal do Guia (Win + G) com a
  Game Bar sem o botão. A Gamepad API do WebView2 não mostra o Guia, então o launcher deve pedir o botão ao
  Prisma pelo prisma-link, em vez de ler de novo.
- **A spec decide:**
  - quem fica com o Guia quando os dois querem: com o launcher em foco, segurar vai para o launcher; dentro do
    jogo, o toque abre o overlay ou o radial do Prisma, conforme a escolha da pessoa;
  - o que o prisma-link precisa ganhar: um aviso de "Guia tocado" e "Guia segurado por N ms", ou uma ação nova
    no radial, como "Abrir o Prisma Launcher em tela cheia";
  - o que fazer sem o Prisma instalado: o launcher lê o Guia sozinho (a mesma função escondida, no Rust) ou só
    oferece a tela cheia pelo teclado e pelo botão da janela;
  - a Steam e a Game Bar, que pegam o Guia antes. O Prisma já trata a Game Bar; a Steam, com o overlay
    desligado naquela sessão (acima), deixa o botão livre.
- O Prisma é outro repositório: mudar o prisma-link é trabalho dele, combinado na spec.
- Este trabalho serve ao Plano 11 e ao modo tela cheia do Plano 8; pode virar uma parte do Plano 11.

### Plano 12 · Emuladores e ROMs
Inclui as conquistas do RetroAchievements no modelo de conquistas que já existe.

### Plano 13 · Xbox e Microsoft Store
Feito como 13b: `docs/superpowers/specs/2026-11-18-plano-13b-xbox-design.md`. Jogos instalados pelo app Xbox,
sem login; os não instalados ficam para o Plano 15.

### Plano 14 · Recomps e decomps
Os recomps de PS1 da autora primeiro, integrados ao Quiver Launcher e ao Recomp Launcher.

### Plano 15 · Jogos comprados e não instalados
Exige login em cada loja. Inclui as conquistas da Epic e do GOG.

### Plano 16 · Metadados
Ordem de preferência global e um proxy próprio para o IGDB.

### Plano 17 · How Long to Beat
- Opcional e desligado por padrão: duração estimada e porcentagem da campanha.
- **Registro automático das sessões:** quando a pessoa ligar a integração, cada sessão de jogo (o tempo que o
  launcher já mede, o mesmo do overlay) é enviada para o How Long to Beat dela.
- Não há API oficial. A spec decide como ler os dados, como enviar as sessões (isso pode exigir login) e o que
  fazer quando a página mudar.

- **Backloggd (entrou aqui em 2026-11-21):** opcional e desligado por padrão, como o How Long to Beat. Serve
  para registrar o jogo na conta do Backloggd da pessoa (jogando, zerado, tempo). O Backloggd não tem API
  pública; usa o mesmo método do How Long to Beat (página do site, com o login da própria pessoa). Os jogos do
  Backloggd vêm do IGDB, então o jogo é achado pelo id do IGDB que o launcher já guarda. A spec confere os termos
  de uso do site antes.

### Plano 18 · PCGamingWiki: melhorias e problemas
- Uma seção nova na página do jogo, "Melhorias e problemas". Ela lista o que a página do jogo no PCGamingWiki
  traz: correções, problemas conhecidos, ajustes e melhorias. Cada item tem o link para a seção dele, e há um
  link para a página inteira.
- O PCGamingWiki é um MediaWiki com API pública (`api.php`) e tabelas Cargo. Achar a página pelo AppID da
  Steam ou pelo nome. A spec confere os termos de uso e como manter um cache para não pedir a página a cada
  abertura.
- **Dados técnicos na página de detalhes do jogo:** o PCGamingWiki sempre informa a API gráfica, por exemplo
  DirectX 9, 11 ou 12, Vulkan ou OpenGL. Mostre isso e outros dados úteis dele, como o modo janela, a janela sem
  borda, as resoluções widescreen e ultrawide, o HDR, o limite de FPS e o suporte a controle. A spec escolhe
  quais dados entram.
- A versão do DirectX alimenta o aviso do overlay para jogos DX9 (Plano 11). Guarde esse dado no banco, e não só
  na tela.

- **HDR e Shaders do Prisma (entraram aqui em 2026-11-21):** são as duas funções novas do Prisma e cabem aqui
  porque também são melhorias do jogo.
  - **HDR do Prisma:** o `prisma-link` novo traz `Request::LaunchGame` e a capacidade `launch.hdr`. Quando o
    jogo usa o HDR do Prisma, quem abre o jogo é o Prisma, porque ele precisa entrar antes de o jogo criar a
    imagem. O launcher pede `LaunchGame`. Se vier `not_supported`, abre como sempre. Nos dois casos ele
    continua acompanhando o jogo: sessão, tempo de jogo e overlay. A seção de melhorias mostra esse HDR, e o HDR
    que o PCGamingWiki informa ajuda a sugerir quando ligar.
  - **Shaders do Prisma:** o `prisma-link` ainda não tem nada para os shaders (nem opção por jogo, nem página).
    O launcher só pode mexer neles depois que o Prisma expuser isso. A spec deste plano diz o que o launcher
    precisa do protocolo, e essa parte é feita no repositório do Prisma.

### Plano 19 · Efeitos de som (penúltimo)
- Sons curtos na interface, principalmente no modo tela cheia. Por exemplo: passar de um item para outro,
  selecionar, abrir e fechar, e voltar.
- Os sons vêm de uma biblioteca aberta, que permita distribuir junto com o launcher (CC0 ou parecida). A spec
  escolhe a biblioteca e confere a licença de cada arquivo.
- Ligado por padrão, com uma opção nas Configurações para desligar. A spec decide se a janela também toca sons
  ou só a tela cheia, e se há controle de volume.

### Plano 20 · Otimização de velocidade (último)
- Vem depois de todos os recursos prontos. O alvo é a fluidez: abrir mais rápido, rolar e navegar sem nenhum
  quadro travado e responder na hora ao mouse, ao teclado e ao controle.
- Memória não é o foco: cortar o WebView2 deu ganho quase irrelevante.
- Medir antes de mexer, com o mesmo método do teste do gpui-kit (branch `claude/cranky-einstein-b05a05`,
  `spikes/gpui-grade/RELATORIO.md`): tempo até a biblioteca aparecer e a duração dos quadros ao rolar. Lá, o
  Tauri teve um quadro de 33 ms por rodada ao decodificar capas.
