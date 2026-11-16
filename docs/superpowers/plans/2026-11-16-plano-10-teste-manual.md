# Roteiro de teste manual: social (texto) do Prisma Launcher

Este roteiro testa a parte de texto do social com dois launchers. Cada passo diz o que fazer e o que deve acontecer.

## Preparação

- [ ] Ter dois launchers prontos. Pode ser:
  - dois PCs; ou
  - um PC com duas contas do Windows (A e B).
  - O launcher abre uma instância por conta do Windows. Não há pasta de dados separada.
- [ ] Abrir a versão de desenvolvimento (`npm run tauri dev`) ou a build do branch `claude/plano-10-social-46efee`, nos dois lados.
- [ ] Anotar o apelido de A e o de B.
- [ ] Deixar os dois com o relay "Padrão (n0, gratuito)", salvo onde o roteiro disser outra coisa.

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
5. [ ] Voltar A para **Padrão (n0, gratuito)**.
   - Deve: A e B voltam a se falar.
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
   - Deve: mostra o relay atual e o aviso de que todos precisam usar o mesmo; apelido e relay mandam abrir no desktop.
   - Deve: os avisos, Não perturbe, Mostrar o que estou jogando e Desligar o social mudam por ali.

## 10. Casos de ordem e mistura

1. [ ] B fica offline. A manda 3 mensagens. B volta.
   - Deve: as mensagens chegam na ordem certa (já testado no item 5; repetir com o launcher em tela cheia de B, se possível).
2. [ ] Entre dois launchers, usar o desktop em A e a tela cheia em B.
   - Deve: as mensagens e os avisos funcionam nos dois lados.

## Fora desta etapa

Estes itens ainda não existem neste plano. Não testar agora:

- [ ] Voz (Plano 10B). Não testar.
- [ ] Foto de perfil. Não testar.
