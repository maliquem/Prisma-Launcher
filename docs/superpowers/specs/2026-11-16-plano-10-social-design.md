# Prisma Launcher: Plano 10, social

Spec de 2026-11-16. Mockup aprovado em `assets/2026-11-16-plano-10-social-mock.html`
(https://claude.ai/artifact/1z5EufY2g6yaukb5LGBpaX). A pesquisa de base é `docs/research/2026-11-16-social-voz-overlay.md`,
escrita por um subagente e não revisada: o que esta spec usa dela foi conferido no código do Prisma ou está marcado como
risco.

## 1. Decisões da autora

- **Só entre amigos.** O social é privado, para grupos de amigos que já se conhecem. Não tem busca de pessoas, perfil
  público nem nada para conhecer gente nova.
- **Sem conta e sem servidor nosso.** Tudo é P2P sobre o iroh.
- **Relays:** o padrão são os relays públicos e gratuitos da n0. Nas Configurações, a pessoa pode pôr um relay próprio,
  pago ou gratuito. A tela diz com clareza que todo o grupo de amigos precisa usar o mesmo relay.
- **Código de amigo:** um convite curto (como `K7M2-QX9P`), no mesmo esquema do convite do Prisma, e um QR Code.
- **Visual e animações:** os do mockup. Fotinhas de quem está escrevendo, com os três pontinhos pulando (várias pessoas
  de uma vez em grupo), entrada suave de mensagem nova e anel de fala na voz.
- **Notificações próprias**, nunca as do Windows, no mesmo visual do social. Valem para mensagem, convite e qualquer
  outro aviso do social.
- **Preparado para o overlay (Plano 11):** toda a parte social precisa poder abrir no overlay. Também fica pronto um
  **indicador de voz** semitransparente com as bolinhas de quem está na conversa, que acendem quando a pessoa fala.
- **Tela cheia:** tudo funciona só com o controle.
- **Depois, fora deste plano:** uma biblioteca de sons aberta para o launcher inteiro.

## 2. Objetivos, não objetivos e o que seria falhar

**Objetivos**
- Adicionar um amigo pelo convite curto ou pelo QR, com aceite dos dois lados.
- Ver quem está online e o que está jogando.
- Conversar por texto, em dupla ou em grupo. A mensagem para quem está offline espera na fila de quem enviou.
- Mandar convites do Prisma (jogar junto ou só assistir) pelo chat.
- Conversar por voz em grupo de até 8 pessoas.
- Avisos próprios do launcher para tudo isso.

**Não objetivos**
- Achar pessoas desconhecidas, perfis públicos e status para quem não é amigo.
- Caixa postal num servidor: se os dois nunca estiverem online ao mesmo tempo, a mensagem não chega.
- Sincronizar o histórico entre PCs da mesma pessoa.
- Vídeo, compartilhar tela pelo launcher (isso é o Prisma) e chamadas com mais de 8 pessoas.
- A janela do overlay em si, o atalho e a detecção do jogo (Plano 11).
- Sons (fica para a biblioteca de sons).

**Falharia se**
- Um desconhecido conseguisse mandar mensagem, ver presença ou entrar numa chamada sem ter sido aceito.
- A mensagem sumisse sem aviso, por exemplo uma da fila que se perdeu ao fechar o launcher.
- O aviso roubasse o foco do jogo ou travasse o launcher.
- A voz tivesse eco ou atraso que impeça conversar.
- O social só funcionasse com mouse.

## 3. Identidade e rede

- O launcher tem a **própria chave iroh**, separada da do Prisma. Ela é criada na primeira vez que o social é ligado e
  fica no Credential Manager (`sys::Credentials`), como as chaves de API. A chave pública (NodeId) é a identidade.
- **Endpoint:** iroh 1.4.1, a mesma versão do Prisma. Com o relay padrão, usa o preset da n0 (relays e descoberta da
  n0). Com um relay próprio, usa só ele, e a descoberta da n0 continua para achar amigos que mudam de IP.
- **Protocolo:** um ALPN próprio, `prisma-launcher/social/1`. Cada mensagem é um quadro curto em JSON num stream QUIC.
  A voz usa datagramas QUIC na mesma conexão.
- **Só amigos entram.** Fora do pareamento, o launcher recusa qualquer conexão cujo NodeId não esteja na lista de
  amigos aceitos.
- **Presença por conexão direta, não por iroh-gossip.** Ao abrir, o launcher conecta em cada amigo e manda a própria
  presença (online, jogando o quê, em voz). Com uma lista de amigos pequena isso é mais simples, mais fácil de testar e
  não exige um tópico de gossip compartilhado. *Chamada minha:* o roteiro dizia iroh-gossip.
- **Relay próprio.** Configurações → Social → Relay: "Padrão (n0, gratuito)" ou "Próprio", com um campo de URL. Um aviso
  fixo diz que todos os amigos precisam usar o mesmo relay. Cada amigo guarda também o relay que ele usava ao ser
  adicionado, como dica de onde procurá-lo.
- **Privacidade da presença.** Configurações → Social → "Mostrar o que estou jogando", ligado por padrão. Desligado, os
  amigos veem só "Online". *Chamada minha.*

## 4. Adicionar amigo

- **Convite curto:** o botão "Adicionar" mostra um código como `K7M2-QX9P`, que vale 30 minutos, e um QR. É o mesmo
  esquema do convite do Prisma (Crockford base32, blake3 esticado, registro no pkarr), mas com domínio próprio, para
  um código de amigo nunca ser lido como convite de jogo. O código só serve para achar o endereço e não dá acesso
  nenhum.
- **QR:** traz o NodeId inteiro e o relay, num link `prisma-launcher://amigo/<NodeId>?relay=<url>&nome=<apelido>`. Ele
  não expira e não depende do pkarr. Para o link abrir o launcher, o esquema de URL precisa ser registrado no Windows,
  com o `tauri-plugin-deep-link`, que funciona junto do `single-instance` que já existe. O QR também tem o texto do link
  embaixo, para quem quiser copiar e colar. *Chamada minha.*
- **Aceite dos dois lados.** Quem digita o código manda um pedido. O outro lado vê um aviso, "Ana quer te adicionar",
  com Aceitar e Recusar. Só depois disso os dois entram na lista um do outro.
- **Apelido e foto:** cada pessoa escolhe um apelido e uma foto ao ligar o social. A foto é enviada uma vez ao amigo e
  fica guardada. Sem foto, aparece a bolinha em gradiente com a inicial, como no mockup.
- Remover ou bloquear um amigo apaga a conexão e as mensagens da fila para ele.

## 5. Texto

- Conversas em dupla e em grupo. Um grupo tem um id aleatório, um nome e os membros. Só quem criou o grupo (o dono)
  convida, sempre um amigo dele, e quem recebe aceita ou recusa (decisão da autora, 2026-11-27). A mensagem vai
  direto para cada membro online, em malha.
- **Amigo de amigo no grupo (decisão da autora).** Um membro do grupo pode não ser amigo de todos os outros. Ele conversa
  e fala só dentro daquele grupo: não vê a presença de quem não é amigo dele e não pode mandar mensagem direta. Na
  conexão, o launcher aceita um NodeId que não é amigo só se ele estiver na lista de membros de um grupo em comum, e
  só para quadros daquele grupo. A lista de membros que vale é a do dono; um outro membro
  só anuncia a si mesmo. Quem criou o grupo pode remover membros. *Chamada minha:* essa regra de quem remove.
- **Fila:** a mensagem para quem está offline fica guardada no banco, com o estado "Na fila". Ela sai quando os dois
  estiverem online e vira "Entregue" quando o outro lado confirmar. Em grupo, ela fica na fila só para os membros
  ausentes.
- **Estados:** Enviada → Entregue, ou Na fila → Entregue. O ícone de reloginho vira o "entregue" desenhado, como no
  mockup.
- **Escrevendo:** o aviso de que alguém está escrevendo vai a cada 3 s enquanto a pessoa digita e some depois de 5 s sem
  sinal. A interface mostra até 3 fotinhas e o texto "Ana, Léo e Bia estão escrevendo". Com 4 ou mais, aparece
  "Várias pessoas estão escrevendo".
- **Entrega e ordem.** Cada mensagem vai direto de quem escreveu para cada destinatário, sem repasse por outro membro.
  Por isso não precisa de assinatura própria: o iroh já autentica o NodeId de quem enviou. A ordem na tela segue a hora
  de quem enviou, com o id como desempate. Quem esteve offline vê as mensagens da fila no lugar certo da conversa, e o
  histórico pode ficar um pouco diferente entre os membros. *Chamada minha.*
- Histórico local no SQLite, sem limite por enquanto. Só texto: sem anexos e sem edição de mensagem nesta versão.

## 6. Convites do Prisma

- O botão "Convidar pelo Prisma" pede um convite ao Prisma: `ShareInviteForGame` com o jogo em execução, ou
  `ShareInvite` sem jogo. Isso já existe no prisma-link v1.2.0, e o Prisma não precisa de nada novo.
- O link vai no chat como um cartão de convite: arte do jogo, quem chamou, as permissões, Jogar junto, Só assistir e a
  validade.
- Ao clicar, o launcher abre o link no Prisma do amigo, que pergunta antes de abrir, como já faz hoje. Sem o Prisma
  instalado, o cartão diz isso e não mostra os botões.
- **Com jogo aberto ou sem jogo.** O `ShareInviteForGame` não responde com o link na hora: ele só arma o convite, e o
  link chega depois em `Options.invite`, quando o jogo abre. Por isso:
  - com um jogo do launcher rodando, usa `ShareInviteForGame`, e o cartão aparece no chat quando o link chegar, com
    "Preparando convite…" até lá;
  - sem jogo, usa `ShareInvite`, que devolve o código na hora.
  - A validade só é mandada se o Prisma anunciar a capacidade `share_invite.minutes`. O campo `to` é ignorado pelo
    Prisma e não é usado. *Chamada minha.*
- *A conferir no construtor:* se "Só assistir" e "Jogar junto" viram permissões diferentes no pedido ao Prisma. Se o
  prisma-link não permitir escolher, os dois botões abrem o mesmo link e o Prisma pergunta as permissões.

## 7. Voz

- Malha completa: cada pessoa envia o próprio áudio para todas, em datagramas QUIC. Limite de 8 pessoas.
- Áudio: `cpal` para captar e tocar, Opus a 48 kHz em quadros de 20 ms, e `webrtc-audio-processing` para cancelar o eco,
  reduzir o ruído e controlar o ganho. Um buffer de jitter simples por pessoa.
- **Risco:** as bibliotecas de Opus e de processamento de áudio compilam código C e C++ no Windows. A primeira task da
  voz é uma prova curta de que elas compilam com o toolchain do projeto. Se o cancelamento de eco não compilar, a voz
  segue sem ele, com o aviso "Use fone de ouvido". Se o Opus não compilar, o plano para e a autora decide. *Chamada
  minha, provisória: a autora ainda não respondeu sobre isso.*
- **Nível de voz:** o núcleo calcula o volume de cada pessoa cerca de 10 vezes por segundo e manda para a interface. É
  isso que acende o anel no launcher e as bolinhas no indicador de voz.
- Na tela: a grade de pessoas, o anel de fala, o mudo, se a conexão é direta ou pelo relay e a latência, e "4 de 8".
  Controles: microfone, fone, Convidar pelo Prisma e Sair. Uma barrinha "Em voz" fica no rodapé da lista de amigos
  enquanto a pessoa navega.
- Configurações → Social → Voz: microfone, saída, volume de cada amigo, aperte para falar ou voz contínua.

## 8. Avisos próprios

- **Nunca as notificações do Windows.** O launcher desenha os próprios avisos, no visual do mockup: cartão escuro com
  borda fina, foto, título e uma linha, entrada deslizando e saída esmaecendo.
- **Tipos:** mensagem nova, pedido de amizade, amigo entrou, amigo começou a jogar, convite do Prisma, chamada de voz e
  mensagem da fila entregue. Cada tipo pode ser ligado ou desligado nas Configurações, e há um "Não perturbe".
- **Onde aparecem:**
  - com o launcher em primeiro plano, dentro da janela, no canto superior direito, como no mockup;
  - na tela cheia, dentro do palco, maiores, como no mockup;
  - com o launcher minimizado, na bandeja ou atrás de outra janela, numa **janela de avisos** própria: pequena,
    transparente, sem borda, sempre no topo, fora da barra de tarefas e sem pegar o foco, no canto inferior direito.
    Ela usa o Tauri (`focusable(false)`) e, se isso não bastar, o estilo `WS_EX_NOACTIVATE` pelo crate `windows`, que o
    projeto já usa. *Chamada minha.*
- **Ação:** clicar no aviso abre a conversa ou o convite. A janela de avisos não rouba o foco nem de jogo nem de outro
  programa: ela só aparece, e o clique é o que traz o launcher para a frente.
- **Jogos em tela cheia exclusiva** cobrem a janela de avisos, então o aviso não aparece. Em janela sem borda ele
  aparece. O overlay resolve isso no Plano 11.
- No máximo 3 avisos empilhados. Os outros esperam, e a contagem fica no ícone de Amigos.

## 9. Preparado para o overlay

- **Estado no núcleo.** Amigos, presença, conversas, fila e voz vivem no Rust. A interface só lê, por comandos, e escuta
  eventos. Os eventos saem com `app.emit`, que chega a todas as janelas. Assim, uma janela nova (o overlay) recebe o
  mesmo estado sem duplicar lógica.
- **Componentes soltos.** A interface do social fica em `src/social/`, sem depender do `Shell` do desktop nem do palco da
  TV. Desktop, TV, a janela de avisos e o futuro overlay montam as mesmas peças.
- **Cada janela escolhe o que mostra pelo próprio rótulo** (`main`, `avisos`, `hud-voz` e, depois, `overlay`), com um
  ponto de entrada único em `main.tsx`.
- **Indicador de voz (`hud-voz`):** uma janela transparente, sem borda, sempre no topo e que deixa o clique passar
  (`set_ignore_cursor_events`). Ela mostra, numa fileira semitransparente, as bolinhas de quem está na voz. Cada uma
  acende com o anel quando a pessoa fala, e o mudo aparece como um ícone pequeno. Neste plano ela já funciona sozinha,
  com uma opção em Configurações → Social → Voz, "Mostrar quem fala por cima dos jogos", desligada por padrão, mais o
  canto da tela. O Plano 11 vai reaproveitar a janela e o componente.

## 10. Tela cheia

- Uma aba Amigos no palco, como no mockup: lista à esquerda, conversa à direita e o anel de foco do Plano 8.
- Respostas rápidas em pílulas ("Bora!", "Tô dentro", "5 min", "GG", "Já volto"). O teclado virtual que já existe
  (`src/tv/ui/Keyboard.tsx`) abre no Y, e a voz abre no X. LB e RB trocam de conversa.
- Pedido de amizade, convite e voz também abrem com o controle. Adicionar amigo mostra o código grande e o QR, para
  outra pessoa ler pelo celular.

## 11. Movimento

O mesmo do mockup, com os tokens de `src/ui/tokens.css` e `motion`, e respeitando a redução de movimento:
- fotinhas entram com salto e saem encolhendo, os pontinhos pulam em onda, e o texto troca com esmaecido;
- a mensagem nova abre a altura, sobe e ganha nitidez, com um contorno que acende e apaga;
- a lista de amigos reorganiza com FLIP quando a presença muda, e quem entra ganha um pulso;
- a grade da voz reorganiza com FLIP;
- os avisos deslizam ao entrar e esmaecem ao sair.

## 12. Dados

Migração V11 no `library.db`:
- `friends`: NodeId, apelido, foto, relay de quando foi adicionado, estado (pedido enviado, pedido recebido, amigo,
  bloqueado) e quando foi visto pela última vez;
- `conversations`: dupla ou grupo, nome e membros;
- `messages`: conversa, autor, texto, hora, id único gerado por quem enviou (para não duplicar) e o estado por
  destinatário (`message_delivery`);
- as configurações do social na tabela de configurações que já existe.

A chave iroh vai para o Credential Manager, não para o banco.

## 13. Divisão

- **10A:** identidade, convite curto e QR, aceite, presença, texto, fila, convites do Prisma, avisos próprios e a aba
  Amigos no desktop e na tela cheia.
- **10B:** voz, grupos de voz, indicador de voz (`hud-voz`) e configurações de áudio.

## 14. Restrições

- Os testes não usam rede de verdade: dois ou mais endpoints iroh locais, sem relay e sem descoberta, ou um transporte
  falso atrás de uma trait. Não usam registro do Windows nem pastas do usuário.
- O áudio fica atrás de traits, para testar com captura e saída falsas.
- Build e testes com `-j 2`. Textos em `pt-BR.json` e `en.json`.
- O Prisma e o prisma-link não mudam. O social é opcional: até a pessoa ligar, o launcher não abre nenhum endpoint iroh.

## 15. Fica para o construtor

- Em que crate o social vive. Um crate novo, `crates/social`, mantém o iroh e o áudio fora do `launcher-core`.
- O formato exato dos quadros e a versão do protocolo.
- O tamanho do buffer de jitter, o bitrate do Opus e os limites de reconexão.
- Os nomes de comandos, eventos e componentes.

## 16. Chamadas minhas para a autora conferir

1. Presença por conexão direta com cada amigo, em vez de iroh-gossip.
2. O QR traz o NodeId inteiro e o relay e não expira. O convite curto vale 30 minutos.
3. O esquema de URL `prisma-launcher://` no Windows, para abrir o link do QR.
4. A janela de avisos e o indicador de voz são janelas próprias do launcher, e o indicador começa desligado.
5. Histórico local sem limite e sem anexos.
6. "Aperte para falar" como opção, com voz contínua como padrão.
