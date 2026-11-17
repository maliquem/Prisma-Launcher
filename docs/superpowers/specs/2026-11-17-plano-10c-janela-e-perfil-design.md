# Plano 10C — Amigos em janela própria e perfil

## Por quê

No desktop, Amigos ocupava a janela do launcher inteira. A usuária quer o jeito do Steam: um botão abre uma janelinha
independente (redimensiona, minimiza, fecha) e o social continua rodando por trás, com avisos. A tela cheia mantém a
tela inteira, agora como aba. E o perfil (foto, nome, status) precisa ser editável depois de ligar o social.

## Decidido com a usuária

- Desktop: Amigos vira uma janela Tauri própria. Fechar só esconde; o serviço e os avisos seguem.
- Tela cheia: Amigos vira aba da barra do Início (além do Start).
- Perfil: foto, nome, status e recado.
- Status: Disponível, Ausente, Ocupado (silencia os avisos) e Invisível (aparece offline, mas recebe mensagens).
  Ausente sozinho depois de 10 min sem mouse, teclado ou controle. Recado opcional de até 60 letras.

## Abordagens

1. **Janela Tauri própria com o mesmo React** (escolhida): rótulo `amigos` em `windows.tsx`, como os avisos e o
   indicador de voz. Reaproveita `FriendsPage` inteira.
2. Abrir uma segunda instância do `main`: não dá, o `main` carrega biblioteca, jogos e o resto.
3. Painel flutuante dentro da janela principal: não sai da janela, que é o que ela pediu.

## Como fica

**Janela `amigos`**
- `social_open_friends(conv?)`: cria (900×640, mínimo 560×420, lembra posição e tamanho em `social.window`) ou mostra,
  desminimiza e foca; `conv` chega por evento `friends-open` (janela nova lê `#conv=` da URL).
- O X esconde (CloseRequested → hide). O serviço vive no Rust; nada para.
- O botão Amigos da barra de cima chama o comando. A página Amigos sai do `Shell`.
- Aviso clicado no desktop abre a janela na conversa (sem trazer a principal). Na tela cheia, como antes.
- Estado entre janelas: a conversa aberta (que silencia o aviso dela e zera as não lidas) vai por evento global
  `social-open-conv`; vale só com a janela visível.
- O aperte-para-falar também fica montado na janela `amigos`.

**Perfil (crate)**
- `Status { Online, Away, Busy, Invisible }`. `Presence` ganha `note` e `name` (`serde(default)`).
- Quem recebe `Invisible` mostra offline, mas a conexão segue e a fila é entregue.
- Efetivo: manual Disponível + ocioso = Ausente. O Tauri olha `GetLastInputInfo` a cada 30 s; com jogo aberto não
  conta como ocioso (o controle não mexe nesse contador).
- Nome novo vai na próxima presença; quem recebe atualiza o nome guardado.
- Foto: PNG 128×128 (recorte quadrado no canvas), até 96 KB. Vai num `Frame::Avatar` uma vez por amigo por sessão e de
  novo quando muda; vazio = tirou a foto. Quem recebe confere a assinatura PNG e o tamanho e guarda em `avatar`.
- Ocupado silencia os avisos como o Não perturbe.

**Perfil (telas)**
- Janela Amigos: cabeçalho com a minha foto, nome e status; clicar abre o editor (foto, nome, status, recado).
- Configurações › Social perde o campo de nome (fica no perfil).
- Tela cheia: status e recado pelo controle, nome pelo teclado da tela; foto só no desktop.
- Lista e cabeçalho mostram o status (cor da bolinha e texto) e o recado.

**Tela cheia**
- `SECTIONS` ganha `friends`; LB/RB troca de aba. Dentro de Amigos, a troca de conversa é pelo direcional na lista.

## Fica com quem constrói

Visual dos controles do editor dentro do estilo da direção C, textos em pt-BR (inglês pelo `tradutor`).
