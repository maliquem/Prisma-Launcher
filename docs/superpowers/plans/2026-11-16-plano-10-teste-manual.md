# Roteiro de teste manual: social (texto e voz) do Prisma Launcher

Este roteiro testa o social (texto na seção 1 a 10, voz na seção 11) com dois launchers. Cada passo diz o que fazer e o que deve acontecer.

## Preparação

- [ ] Ter dois launchers prontos. Pode ser:
  - dois PCs; ou
  - um PC com duas contas do Windows (A e B).
  - O launcher abre uma instância por conta do Windows. Não há pasta de dados separada.
- [ ] Abrir a versão de desenvolvimento (`npm run tauri dev`) ou a build do branch `claude/plano-10-social-46efee`, nos dois lados.
- [ ] Anotar o apelido de A e o de B.
- [ ] Deixar os dois com o relay "Padrão (n0, público para teste)", salvo onde o roteiro disser outra coisa.

## 1. Primeira vez no social

1. [ ] Abrir o launcher como A e clicar em **Amigos** na barra de cima.
   - Deve: aparecer uma tela explicando o social e pedindo o apelido.
2. [ ] Digitar o apelido de A e clicar em **Ligar o social**.
   - Deve: abrir a lista de amigos. A aparece como Online.
3. [ ] Fazer o mesmo com B.
   - Deve: B também fica Online.

## 2. Adicionar amigo

1. [ ] Como A, clicar em **Adicionar** na lista.
   - Deve: aparecer "Seu código" (curto), um QR e o botão **Copiar link**.
   - Deve: aparecer "Vale por mais ..." com o tempo que resta.
2. [ ] Clicar em **Copiar link** e mandar para B. B cola o link no campo de adicionar amigo.
   - Deve: o pedido é enviado. A amizade ainda não existe.
3. [ ] Olhar a lista de A.
   - Deve: o pedido aparece na seção de pedidos, no topo da lista, com **Aceitar** e **Recusar**.
4. [ ] Clicar em **Aceitar** em A.
   - Deve: colar o código já conta como o aceite de B; o de A fecha a amizade. B não recebe um segundo pedido.
   - Deve: depois dos dois aceitarem, A e B aparecem um na lista do outro.
5. [ ] Com um terceiro launcher (C), repetir o passo 2 usando só o código curto de A (C cola o código). Entre A e B já amigos, um novo pedido não faz nada.
   - Deve: o pedido funciona do mesmo jeito.
6. [ ] Deixar A na tela **Adicionar** aberta e esperar.
   - Deve: a validade "Vale por mais ..." diminui e o código se renova sozinho perto de 25 min.

## 3. Lista de amigos e presença

1. [ ] Com A e B amigos, olhar a lista de A.
   - Deve: a lista tem grupos e separa Online e Offline.
2. [ ] Fechar o launcher de B.
   - Deve: em A, B aparece como Offline.
3. [ ] Abrir o launcher de B de novo.
   - Deve: em A, B volta para Online. A fotinha de B dá um pulso.
4. [ ] Fazer B começar a jogar um jogo.
   - Deve: em A, B aparece como "Jogando {nome do jogo}".
5. [ ] Parar o jogo de B.
   - Deve: em A, B volta para "No launcher", na seção Online.

## 4. Conversa

1. [ ] Como A, abrir a conversa com B. Escrever uma mensagem e enviar.
   - Deve: a mensagem aparece com o estado "enviada", depois "entregue".
2. [ ] Como B, responder.
   - Deve: a resposta aparece na conversa de A.
3. [ ] Como A, começar a digitar sem enviar. Olhar a tela de B.
   - Deve: aparece "A está escrevendo" na conversa de B.
   - Deve: quando A para de digitar, o aviso some.
4. [ ] Como A, clicar em **Convidar pelo Prisma**.
   - Deve: B recebe um cartão de convite do Prisma.

## 5. Mensagens com B offline

1. [ ] Fechar o launcher de B.
2. [ ] Como A, mandar 3 mensagens seguidas: "um", "dois", "três".
   - Deve: cada mensagem mostra o relógio (na fila), porque B está offline.
3. [ ] Abrir o launcher de B.
   - Deve: as 3 mensagens chegam a B, na ordem: "um", "dois", "três".
   - Deve: o relógio some de cada mensagem em A (ela passa a "entregue").

## 6. Grupos

1. [ ] Como A, clicar no **+** ao lado de Grupos (Novo grupo). Dar um nome, marcar B e clicar em **Criar grupo**.
   - Deve: o grupo aparece na lista de A.
2. [ ] Olhar os pedidos de B.
   - Deve: o convite de grupo aparece nos pedidos de B.
3. [ ] Como B, clicar em **Aceitar** no convite.
   - Deve: B entra no grupo.
4. [ ] Mandar uma mensagem no grupo, como A.
   - Deve: a mensagem aparece para B dentro do grupo.

Observação: o limite de 8 pessoas e o caso "amigo de amigo" precisam de mais launchers. Com dois launchers, esses casos não são testados aqui.

## 7. Avisos do launcher

Os avisos são do próprio launcher, nunca do Windows. Confira também a central de notificações do Windows: nenhum aviso do social pode aparecer lá.

1. [ ] Com o launcher de A em foco, B manda uma mensagem.
   - Deve: aparece um cartão no canto, dentro do launcher.
   - Deve: o cartão some sozinho em cerca de 5 s.
2. [ ] Mandar 4 mensagens seguidas de B.
   - Deve: no máximo 3 cartões aparecem ao mesmo tempo.
3. [ ] Clicar em um cartão.
   - Deve: a conversa com B abre.
4. [ ] Deixar a conversa com B aberta e em foco em A. B manda uma mensagem.
   - Deve: não aparece aviso de mensagem.
5. [ ] Minimizar o launcher de A. Deixar um jogo em tela cheia ou outra janela em foco. B manda uma mensagem.
   - Deve: aparece uma janela pequena própria, no canto da tela.
   - Deve: a janela não tira o foco do que estava em uso.
6. [ ] Clicar nessa janela pequena.
   - Deve: o launcher abre a conversa com B.
7. [ ] Com o launcher de A minimizado, mandar um pedido de amizade para A a partir de um terceiro launcher (C). Entre A e B já amigos, um novo pedido não faz nada.
   - Deve: aparece aviso de pedido de amizade. Clicar leva aos pedidos.
8. [ ] Fechar e abrir o launcher de A, com B já online.
   - Deve: no arranque, não aparecem avisos de "B entrou" em sequência.
9. [ ] Ligar **Não perturbe** em A. B manda mensagem e entra em um jogo.
   - Deve: nenhum aviso aparece.
   - Deve: os contadores de não lidas continuam funcionando.
   - Desligar **Não perturbe** no fim do teste.

## 8. Configurações > Social

1. [ ] Abrir **Configurações > Social** em A. Mudar o apelido e clicar fora do campo (grava sozinho).
   - Deve: o novo apelido aparece nas configurações.
2. [ ] Em **Relay**, escolher **Próprio** e digitar `http://exemplo.com`.
   - Deve: o launcher recusa, com mensagem dizendo que o endereço precisa começar com https://.
3. [ ] Digitar um endereço com https:// (use um endereço de teste seu).
   - Deve: o endereço é aceito.
   - Deve: aparece o aviso fixo de que todos os amigos precisam usar o mesmo relay.
4. [ ] Com o relay próprio só em A, tentar conversar com B.
   - Deve: os dois deixam de se falar. Isso é o esperado, e o aviso já avisa.
5. [ ] Voltar A para **Padrão (n0, público para teste)**.
   - Deve: aparece o aviso de que o relay padrão é público para testes e costuma ser lento, orientando relay próprio ou VPN; A e B voltam a se falar.
6. [ ] Em B, desligar **Mostrar o que estou jogando**. B começa a jogar.
   - Deve: em A, B aparece só como "No launcher", sem o jogo.
7. [ ] Ligar de novo **Mostrar o que estou jogando** em B.
   - Deve: em A, B volta a aparecer como "Jogando {nome do jogo}".
8. [ ] Em B, desligar um tipo de aviso (por exemplo, mensagens) em **Avisos** (Mensagens, Pedidos de amizade, Convites para jogar, Convites de grupo, Amigos que entram ou começam a jogar). A manda mensagem para B.
   - Deve: B não recebe o aviso daquele tipo.
   - Deve: os outros tipos continuam aparecendo.
9. [ ] Em B, clicar em **Desligar o social**.
   - Deve: B fica offline em A.
10. [ ] Em B, clicar em **Ligar o social** de novo.
    - Deve: a lista de amigos e as conversas antigas estão lá.

## 9. Tela cheia (controle)

Use o controle nestes passos. A tela cheia tem o mesmo social do desktop.

1. [ ] Abrir o menu Start e escolher **Amigos**.
   - Deve: a lista fica à esquerda e a conversa à direita.
2. [ ] Com a conversa com B aberta em A, escolher a pílula **Bora!** e apertar A.
   - Deve: a mensagem "Bora!" é enviada e aparece para B.
3. [ ] Testar as outras pílulas: **Tô dentro**, **Chego em 5 min**, **GG**, **Já volto**.
   - Deve: cada uma envia a mensagem certa.
4. [ ] Apertar **Y**.
   - Deve: abre o teclado na tela.
   - Deve: dá para escrever e enviar uma mensagem própria.
5. [ ] Apertar **LB** e **RB**.
   - Deve: a conversa troca entre os contatos da lista.
6. [ ] Com um pedido de amizade pendente em A (vindo de C ou de outro launcher que ainda não é amigo), usar **A** para aceitar; num segundo pedido, **X** para recusar.
   - Deve: o pedido aceito vira amizade. O recusado some.
7. [ ] Com A na tela **Adicionar amigo**, apertar **Y**.
   - Deve: abre o teclado para digitar o código de amigo.
8. [ ] Com B mandando mensagem enquanto A joga na tela cheia.
   - Deve: o aviso aparece maior que no desktop.
   - Deve: clicar ou abrir o aviso leva à aba **Amigos**.
9. [ ] Abrir **Configurações da tela cheia > Social**.
   - Deve: mostra o relay atual e o aviso correspondente (relay público de teste + VPN/próprio no padrão, ou todos no mesmo relay no próprio); apelido e relay mandam abrir no desktop.
   - Deve: os avisos, Não perturbe, Mostrar o que estou jogando e Desligar o social mudam por ali.

## 10. Casos de ordem e mistura

1. [ ] B fica offline. A manda 3 mensagens. B volta.
   - Deve: as mensagens chegam na ordem certa (já testado no item 5; repetir com o launcher em tela cheia de B, se possível).
2. [ ] Entre dois launchers, usar o desktop em A e a tela cheia em B.
   - Deve: as mensagens e os avisos funcionam nos dois lados.

## 11. Voz

Use fone de ouvido em A e em B, salvo no caso 3. Os dois precisam de microfone.

1. [ ] Como A, abrir a conversa com B em **Amigos** e clicar em **Entrar na voz**. Como B, abrir a conversa com A e clicar em **Entrar na voz**. Como A, falar, clicar em **Abrir o chat**, voltar pela barrinha **Em voz** e clicar em **Sair**.
   - Deve: em A, a grade mostra "Você" e B. O rótulo de B vai de "Conectando" para "Direto · NN ms".
   - Deve: o anel de A acende enquanto A fala, em A e em B.
   - Deve: ao clicar em **Abrir o chat**, aparece a barrinha **Em voz** no rodapé. Clicar no nome nela abre a chamada de novo.
   - Deve: ao sair, a barrinha some e A some da grade de B.
2. [ ] Com A e B na chamada, clicar em **Desligar o microfone** em A. Depois, clicar em **Ligar o microfone**, clicar em **Desligar o som da chamada** (ícone de fone) em A e B falar. Por fim, clicar em **Ligar o som da chamada**.
   - Deve: em B, A aparece com o ícone de mudo, e o anel de A não acende.
   - Deve: com o som desligado, A não ouve nada de B, e o microfone de A também fica desligado (B não ouve A).
   - Deve: ao ligar o som de novo, A volta a ouvir B; o microfone de A continua desligado até clicar em **Ligar o microfone**.
3. [ ] Eco SEM fone: colocar A e B em caixas de som, perto um do outro, sem fone. Falar nos dois lados. Depois, colocar fone nos dois e falar de novo.
   - Deve: sem fone, quem fala ouve um eco da própria voz vindo do outro lado. Esse eco é o esperado.
   - Deve: sem fone, a tela da chamada e **Configurações > Social** mostram o aviso para usar fone de ouvido.
   - Deve: com fone, não há eco.
4. [ ] Relay forçado: bloquear o UDP direto entre A e B. Pode ser um dos PCs em rede de celular (hotspot) ou um firewall que bloqueia UDP de saída, exceto 443. Entrar na voz nos dois e falar. Ao fim, desfazer o bloqueio.
   - Deve: o rótulo de B mostra "Relay · NN ms".
   - Deve: a fala segue nos dois lados.
5. [ ] Grupo com 3 pessoas: com A, B e C num grupo (ver seção 6), entrar na voz nos três pela conversa do grupo.
   - Deve: a grade mostra os três e o contador mostra "3 de 8".
   - Deve: cada um ouve os outros dois.
   - Deve, se houver um nono launcher: ele recebe "A chamada está cheia (até 8 pessoas)" e não entra.
6. [ ] Aperte para falar: em A, abrir **Configurações > Social > Voz**, escolher **Aperte para falar** (o botão passa a pedir "Aperte uma tecla… (Esc cancela)"; se não pedir, clicar em **Escolher a tecla**). Apertar a tecla desejada. Entrar na voz com B e falar sem apertar a tecla. Segurar a tecla e falar. Com outra janela em foco (por exemplo, um navegador), segurar a tecla e falar de novo. Por fim, clicar no botão **Tecla: X · trocar** e apertar **Esc**.
   - Deve: sem apertar a tecla, B não ouve A.
   - Deve: segurando a tecla, B ouve A e o anel de A acende. Ao soltar, B para de ouvir.
   - Deve: com outra janela em foco, B não ouve A. A tecla só vale com a janela do launcher em foco.
   - Deve: com **Esc**, a tecla escolhida não muda.
7. [ ] Volume por amigo: com B na chamada, abrir **Configurações > Social > Voz** e mudar o volume de B para 0%. Depois, mudar para 200% e por fim para 100%.
   - Deve: em 0%, A não ouve B.
   - Deve: em 200%, B fica mais alto que em 100%.
8. [ ] Indicador sobre jogo em janela sem borda (borderless): em A, abrir **Configurações > Social > Voz**, ligar **Mostrar quem fala por cima dos jogos** e escolher outro canto da tela. Abrir um jogo em janela sem borda em A, voltar ao launcher e entrar na voz com B. Com B falando, clicar sobre a fileira de bolinhas. Sair da voz. Depois, desligar a opção e entrar na voz de novo.
   - Deve: ao entrar na voz, aparece no canto escolhido uma fileira de bolinhas semitransparentes, por cima do jogo; o nome de quem fala aparece embaixo da bolinha.
   - Deve: a bolinha de B acende enquanto ele fala.
   - Deve: o clique chega ao jogo. A fileira não recebe o clique.
   - Deve: ao sair da voz, a fileira some.
   - Deve: com a opção desligada, nada aparece sobre o jogo.
9. [ ] Tela cheia com controle: abrir **Amigos** na tela cheia, com a conversa com B aberta. Apertar **X**. Apertar **X** de novo.
   - Deve: o primeiro **X** entra na voz. A barra de dicas mostra "Sair da voz" e aparece a fileira com quem está na chamada.
   - Deve: o segundo **X** sai. A barra de dicas volta a "Entrar na voz" e a fileira some.
10. [ ] Microfone some no meio da chamada: com A e B na chamada e falando, tirar o microfone USB de A. Depois, clicar em **Sair** em A.
    - Deve: A vê um aviso de falha no microfone e fica no mudo.
    - Deve: a chamada continua para A e para B. B continua na grade.
    - Deve: A sai da chamada normalmente.

Observação: o limite de 8 pessoas precisa de 9 launchers. Sem eles, esse passo do caso 5 não é testado. O relay forçado precisa de um PC em rede de celular ou de um firewall que bloqueie UDP.

## 10C — Amigos numa janela própria, perfil e status

Este bloco testa a janela Amigos, o perfil (foto, apelido, status, recado) e a tela cheia. Use os dois launchers, A e B, como nas seções anteriores.

### Desktop

1. [ ] Clicar em **Amigos** na barra de cima.
   - Deve: abre uma janela própria (o título dela é "Prisma Launcher"; o nome Amigos aparece só no botão e na janela por dentro). O launcher não troca de tela.
   - Deve: a janela pode ser redimensionada, com as bordas do Windows.
2. [ ] Fechar a janela **Amigos** com o X. Como B, mandar uma mensagem para A.
   - Deve: a janela some, mas o social continua.
   - Deve: o aviso da mensagem continua aparecendo.
3. [ ] Clicar no aviso da mensagem.
   - Deve: a janela Amigos abre na conversa com B.
4. [ ] Fechar a janela Amigos de novo. Com um terceiro launcher (C), que ainda não é amigo de A, mandar um pedido de amizade para A. Clicar no aviso do pedido.
   - Deve: a janela Amigos abre, sem conversa aberta.
5. [ ] Com a janela Amigos em foco e a conversa com B aberta em A, mandar uma mensagem de B.
   - Deve: nenhum aviso aparece.
   - Deve: a conversa com B não ganha contador de não lidas.
6. [ ] Tirar o foco da janela Amigos (clicar em outra janela). Mandar uma mensagem de B.
   - Deve: aparece aviso.
   - Deve: o contador de não lidas da conversa com B sobe.
7. [ ] Clicar no cartão do próprio A (foto, nome e status), no topo da lista.
   - Deve: abre o editor de perfil no painel da direita.
8. [ ] Clicar em **Escolher foto** e escolher uma imagem PNG, JPG, WebP ou GIF.
   - Deve: a foto aparece recortada no meio, em 128×128.
9. [ ] Clicar em **Escolher foto** e escolher uma imagem ruim (por exemplo, um .png corrompido).
   - Deve: aparece a mensagem "Não deu para usar essa imagem. Tente outra (PNG, JPG, WebP ou GIF)." e a foto anterior fica.
   - Obs.: depois de ter foto, aparece também o botão **Tirar foto**, que remove a foto (testar: o avatar volta às iniciais).
10. [ ] No campo **Apelido**, digitar um apelido de até 32 caracteres e sair do campo (clicar fora ou apertar Enter).
    - Deve: o novo apelido aparece no cartão do topo da lista.
11. [ ] Apagar o apelido inteiro e sair do campo.
    - Deve: o apelido volta ao anterior.
12. [ ] No campo **Status** (4 botões em fila), clicar em cada uma das 4 opções: Disponível, Ausente, Ocupado, Invisível.
    - Deve: o cartão do topo mostra a opção escolhida, em cada caso (Invisível aparece com a bolinha de offline). Ocupado e Invisível mostram uma frase de ajuda embaixo.
13. [ ] No campo **Recado**, digitar um recado de até 60 caracteres. Sair do campo (clicar fora ou Enter) para gravar. Depois, esvaziar o campo e sair de novo.
    - Deve: o recado é aceito, e também o campo vazio (o recado é opcional).
14. [ ] Em A, escolher **Ocupado**. Como B, mandar uma mensagem.
    - Deve: nenhum aviso aparece em A (o Ocupado silencia os avisos, como o Não perturbe).
15. [ ] Em A, escolher **Invisível**. Olhar a lista de B.
    - Deve: A aparece como offline em B.
16. [ ] Com A em **Invisível**, mandar uma mensagem de B.
    - Deve: A recebe a mensagem na conversa.
17. [ ] Em A, voltar para **Disponível**. Olhar a lista de B.
    - Deve: A aparece como Online em B.
18. [ ] Em A, deixar o status em **Disponível** e não mexer no mouse nem no teclado por 10 min, sem jogo aberto.
    - Deve: o status de A vira Ausente sozinho (a checagem é de 30 em 30 s). Com um jogo em andamento, não vira.
19. [ ] Mexer no mouse ou no teclado de A.
    - Deve: o status volta a Disponível.
20. [ ] Em A, escolher **Ocupado** e não mexer no mouse nem no teclado por 10 min.
    - Deve: o status continua Ocupado. Não vira Ausente.
21. [ ] Em A, deixar o status em **Ausente**. Olhar a lista de B.
    - Deve: a bolinha de A fica cinza apagada.
22. [ ] Em A, escolher **Ocupado**. Olhar a lista de B.
    - Deve: a bolinha de A fica na cor principal.
23. [ ] Em A, escolher **Ocupado** e escrever o recado "em reunião". Olhar a lista de B e o topo da conversa com A.
    - Deve: aparece "Ocupado · em reunião" na lista e no topo da conversa.
    - Obs.: com A em Disponível e um recado, a lista mostra "No launcher · recado" e a conversa, "Online · recado".
24. [ ] Em A, trocar a foto (passo 8). Olhar a lista de B e a conversa com A.
    - Deve: B vê a foto nova.
25. [ ] Abrir **Configurações > Social** em A.
    - Deve: o campo **Nome** não aparece mais. Ele fica no editor de perfil.

### Tela cheia (controle)

1. [ ] Com a aba **Capturas** aberta, apertar RB.
   - Deve: abre a aba Amigos. A ordem das abas é Início, Biblioteca, Coleções, Capturas, Amigos.
2. [ ] Com a aba **Coleções** aberta, apertar RB até **Amigos**. Apertar **B**.
   - Deve: volta para Coleções, de onde veio.
3. [ ] Dentro de **Amigos**, apertar LB e RB.
   - Deve: a aba troca (por exemplo, para Capturas). A conversa aberta não muda.
4. [ ] Dentro de **Amigos**, andar na lista com o direcional.
   - Deve: a conversa do contato em foco já abre.
5. [ ] Com o primeiro item da lista (o seu próprio nome e foto) em foco, apertar **A**.
   - Deve: abre o perfil.
6. [ ] No perfil, apertar **A** em **Apelido**.
   - Deve: abre o teclado, já com o apelido atual escrito.
7. [ ] No perfil, apertar **A** em **Recado**.
   - Deve: abre o teclado, já com o recado atual escrito.
8. [ ] No perfil, apertar cada um dos 4 botões de **Status**: Disponível, Ausente, Ocupado, Invisível.
   - Deve: cada botão muda o status para a opção escolhida.
9. [ ] Com um recado preenchido e o campo Recado em foco, apertar **X** (a barra de baixo mostra "Apagar recado").
   - Deve: o recado é apagado.
10. [ ] No perfil, tentar trocar a foto.
    - Deve: não há botão de foto na tela cheia; aparece o texto "A foto se troca no modo desktop."
11. [ ] Abrir o menu (botão Start) e escolher **Amigos**.
    - Deve: abre a aba Amigos.
12. [ ] Com B mandando mensagem para A, abrir o aviso da mensagem com o controle.
    - Deve: a aba Amigos abre.
