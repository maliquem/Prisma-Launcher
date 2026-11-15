# Prisma Launcher: direção visual "Telemetria"

> **Substituída na aparência** pela spec do Plano 5 (`2026-11-13-plano-5-visual-design.md`, direção C, "noite
> editorial"). Esta fica como histórico; onde as duas divergem, vale a do Plano 5.

Data: 2026-11-11. Complementa a spec principal (`2026-11-10-prisma-launcher-design.md`, seção 2, "Direção visual",
e seção 8, "Interface"). Onde as duas falam da mesma tela, a estrutura vem da spec principal e a aparência vem desta.

## 1. Decisões da autora

| Tema | Decisão |
|---|---|
| Tema base | Segue o Windows (claro ou escuro), com opção manual nas configurações |
| Identidade | Própria, separada do Prisma. O Prisma aparece só como barra e status |
| Clima | Arte do jogo em destaque, com cara de jogo sem ficar pesado |
| Conceito | Telemetria: leituras de HUD, cantoneiras de seleção, cantos chanfrados |
| Animação | Moderada: transições curtas, sem paralaxe nem entradas encadeadas |
| Cores | Personalizáveis: três cores, paletas prontas e modo "cor do jogo" |
| Desktop | Dois modos de biblioteca: Grade e Detalhe (lista à esquerda, página à direita) |

## 2. Linguagem visual

### Tipografia

- **Geist** (sans) para nomes de jogo, títulos e texto corrido.
- **JetBrains Mono** em caixa alta, com espaçamento de 0,06em, para as leituras: contagens, fontes, tempos, status,
  rótulos de seção e atalhos.
- As duas fontes têm licença OFL e vão empacotadas no app (pacotes `@fontsource`). O app nunca busca fonte na rede.
- Os títulos de jogo na página e na faixa "continuar jogando" ficam em Geist 700, em caixa alta. O nome do jogo na
  lista e na grade fica em caixa normal, para continuar legível com mais de 1000 jogos.

### Formas

- Cantos chanfrados (`clip-path`) em vez de arredondados: 10 px no botão Jogar e nas faixas grandes, 6 px nos blocos,
  nos botões de ícone e nas capas.
- Os blocos de números têm uma marquinha quadrada de 6 px na cor primária, no canto superior direito.
- Linhas de 1 px separam as áreas. Não há sombras, desfoque, vidro nem brilho.
- Seções da página do jogo numeradas: `01 SESSÕES · 30 DIAS`, `02 SOBRE`, `03 DADOS`. O número sai na cor primária.

### Seleção e foco

O item selecionado ganha cantoneiras (quatro cantos em L) na cor primária. É o mesmo sinal para o mouse, o teclado e
o controle, no desktop e na tela cheia. Na lista do modo Detalhe, a seleção é uma barra de 2 px à esquerda com o fundo
tingido de 13% da primária.

### Arte

- A arte de fundo do jogo ocupa o topo da página e se dissolve no fundo da janela com um degradê vertical.
- Linhas de varredura leves (1 px a cada 4 px, 18% de preto) sobre a arte da página do jogo.
- A faixa "continuar jogando" usa um degradê lateral para o texto ficar legível sobre a arte.

## 3. Cores

### Neutros (fixos, não personalizáveis)

| Papel | Escuro | Claro |
|---|---|---|
| Fundo | `#0a0c0d` | `#eceff0` |
| Superfície | `#11161a` | `#f6f8f8` |
| Superfície 2 | `#171e22` | `#e3e8e9` |
| Linha | `#232c30` | `#cfd7d8` |
| Texto | `#e3e9eb` | `#101517` |
| Texto apagado | `#7f8c8f` | `#59666a` |

### Os três papéis personalizáveis

| Papel | Onde aparece | Padrão (escuro) |
|---|---|---|
| Primária | Jogar, seleção, foco, cantoneiras, números de seção, marquinha dos blocos, último dia do gráfico | `#ff5a1f` |
| Secundária | Dados: barras do gráfico, status "conectado", selo "instalado", metadados confirmados | `#2fb8a6` |
| Terciária | Destaques raros: favoritos, "precisa confirmar" | `#f2c14e` |

Além das três, um quarto controle opcional muda o tom dos neutros: neutro, quente ou frio. Ele só desloca o matiz
dos neutros, sem mudar a claridade.

Paletas prontas: quatro, incluindo a padrão. A escolha fica na tabela `settings` e vale também na tela cheia.

### Ajuste automático de contraste

Cada cor, escolhida ou extraída, passa pelo mesmo ajuste antes de virar variável de CSS:

1. Converte para OKLCH.
2. Ajusta só a claridade (L), mantendo matiz e croma, até atingir contraste de 3:1 contra o fundo do modo atual.
   Isso garante que um lima escolhido no escuro continue visível no claro.
3. O texto sobre a cor (como no botão Jogar) é preto ou branco, o que der mais contraste.

O ajuste fica numa função pura do frontend, com testes para os casos extremos: cor quase branca no modo claro, quase
preta no escuro e cinza puro.

### Modo "cor do jogo"

- **Configuração:** a opção "Cor" tem dois valores, "Minha paleta" (padrão) e "Cor do jogo".
- **Onde vale:** no modo "Cor do jogo", só a área do jogo selecionado usa as cores da arte:
  - a página do jogo;
  - o destaque dele na lista;
  - as cantoneiras dele na grade.
  
  A barra de cima, os filtros e o resto da interface continuam com a paleta do usuário.
- **Extração:** o Rust tira as cores quando gera a miniatura, uma vez por arquivo de mídia:
  - Usa a arte de fundo do jogo; se ela não existir, usa a capa.
  - Reduz a imagem, agrupa as cores (median cut) e escolhe até três das mais frequentes com croma OKLCH acima de
    0,08, com matizes separados por pelo menos 30°.
  - A paleta tem de uma a três cores. A mais frequente vira primária, e as outras, secundária e terciária.
  - O que a arte não tiver vem da paleta do usuário: com uma cor (por exemplo dourado sobre preto), secundária e
    terciária são as do usuário; com duas, a terciária.
- **Arte sem cor:**
  - Se a arte não tiver nenhuma cor acima do limite, a paleta extraída fica vazia.
  - A página usa a paleta do usuário e mostra a leitura `ARTE SEM COR SUFICIENTE · USANDO SUA PALETA` na linha da
    última sessão.
- **Banco:** a migração V2 acrescenta a coluna `palette TEXT` (JSON com uma a três cores em hex, `[]` para "sem cor",
  ou nulo enquanto não calculada) na tabela `media`. Uma mídia nova ou trocada recalcula a paleta junto da miniatura.
  As migrações V3 (regra de duas cores) e V4 (regra de uma cor) voltam as marcas `[]` a nulo para recalcular pela
  regra nova.
- **Transição:** 250 ms nas cores ao trocar de jogo.

## 4. Desktop

### Barra superior (comum aos dois modos)

Da esquerda para a direita:

- o nome do app em mono;
- o seletor `GRADE | DETALHE`, cujo segmento ativo tem o fundo na primária;
- a busca (`BUSCAR  /`, e a tecla `/` foca a busca);
- o botão `FILTROS`;
- à direita, a contagem `1 284 JOGOS · 312 INSTALADOS` e a ordenação (`ORDEM: ÚLTIMO JOGADO ↓`).

O modo escolhido fica salvo nas configurações.

### Filtros

- **O que filtra:** os filtros da spec principal: fonte, instalados, favoritos, tags, coleções e "precisa confirmar".
- **Grade:** os filtros formam uma coluna lateral de 150 px, que o botão `FILTROS` mostra ou esconde. Cada linha em
  mono traz o nome e a contagem, e o filtro ativo fica tingido na primária.
- **Detalhe:** o mesmo componente abre como painel suspenso sobre a lista, porque a coluna de jogos já ocupa a
  esquerda.
- **"Precisa confirmar":** aparece sob o rótulo `ATENÇÃO`, com um ponto na terciária.

### Modo Grade

- **Faixa "continuar jogando":** fica no topo, com 120 px de altura e chanfro de 10 px. Ela usa o jogo instalado
  jogado mais recentemente:
  - à esquerda, o rótulo `▌CONTINUAR JOGANDO` na primária, o nome do jogo e a leitura de horas e última sessão;
  - à direita, o botão `▶ JOGAR`.
  
  A faixa some quando nenhum jogo instalado foi jogado.
- **Grade de capas:** capas 2:3 com chanfro de 6 px, virtualizada (`@tanstack/react-virtual`). O número de colunas
  depende da largura da janela, com capa de pelo menos 120 px.
- **Cada capa mostra:**
  - na base, o selo `INSTALADO` (fundo na secundária) ou `NÃO INSTALADO` (fundo na superfície 2);
  - o nome embaixo, em uma linha;
  - as horas jogadas em mono.
  
  Os jogos não instalados ficam esmaecidos com um véu de 45% do fundo.
- **Seleção:** cantoneiras na primária, e o nome do jogo fica na primária.

### Modo Detalhe

- **Lista à esquerda:** coluna de 180 px, virtualizada, com os grupos `INSTALADOS` e `NÃO INSTALADOS`. O cabeçalho
  de cada grupo traz a contagem. Cada linha tem ícone de 18 px, nome e horas em mono. Os não instalados ficam com 60%
  de opacidade.
- **Página completa à direita**, que rola sozinha:
  1. **Arte de fundo:** 200 px de altura, dissolvendo no fundo, com as linhas de varredura. Sobre ela ficam o selo da
     fonte (fundo no texto, letra no fundo), os gêneros e o ano em mono, e o nome do jogo em Geist 700, caixa alta.
  2. **Linha de ação:**
     - `▶ JOGAR` (chanfro de 10 px, 40 px de altura);
     - a leitura `ÚLTIMA SESSÃO · ONTEM · 1H 52M`;
     - à direita, os botões de ícone Favorito (na terciária quando ativo) e Editar.
  3. **Barra do Prisma:** só quando conectado. Mostra `PRISMA ●` na secundária e um botão para cada capacidade
     anunciada (medidor, compartilhar, replay, perfil), com ícone e rótulo em mono.
  4. **Quatro blocos de números:** tempo total, sessões, média por sessão e conquistas (`23/40`, com uma barra fina
     de progresso na secundária). Jogo sem conquistas mostra "adicionado em" no quarto bloco.
  5. **Duas colunas:**
     - à esquerda, `01 SESSÕES · 30 DIAS` (30 barras, uma por dia, na secundária; o dia de hoje na primária; dia
       sem jogo vira um traço na cor da linha) e `02 SOBRE` (descrição);
     - à direita, `03 DADOS`: estúdio, lançamento, fonte, metadados (provedor e confirmação), tags e pasta.
  6. **`04 CONQUISTAS`:**
     - Uma faixa de ícones quadrados de 40 px com chanfro de 6 px. As desbloqueadas vêm primeiro, da mais recente
       para a mais antiga; as bloqueadas ficam em cinza com 40% de opacidade.
     - As raras (abaixo de 10% dos jogadores, quando a fonte informa) ganham a marquinha na terciária.
     - Passar o mouse ou focar mostra nome, descrição, data e raridade num painel em mono.
     - `VER TODAS` abre a lista completa, filtrável por desbloqueadas e bloqueadas.
  7. **`05 CAPTURAS`:**
     - Uma fileira de miniaturas 16:9 com chanfro de 6 px. Cada uma tem um selo na base: `OFICIAL`, `STEAM`,
       `GAME BAR` ou `PRISMA`. O replay tem ainda um `▶` no canto e a duração em mono.
     - Ordem: as do jogador primeiro, da mais recente para a mais antiga; depois as oficiais.
     - Um filtro em mono no cabeçalho da seção separa `TODAS | MINHAS | OFICIAIS`.
     - Clicar abre um visualizador em tela inteira dentro do app, com setas e a leitura de origem e data. Ele
       também oferece `ABRIR NO WINDOWS`.
  
  A seção sem itens some, sem deixar um espaço vazio.
- **Mesmo componente:** a página do jogo é a mesma no modo Detalhe e quando aberta a partir da Grade. Na Grade, ela
  abre no lugar da grade, com um botão `← VOLTAR`.

### Barra de status (rodapé, comum aos dois modos)

Leituras em mono:

- `PRISMA ● CONECTADO V0.14`, ou `PRISMA ○ DESCONECTADO` em texto apagado;
- o progresso dos metadados (`METADADOS 1 281/1 284`);
- à direita, o atalho do item selecionado (`HOLLOW TIDE · ENTER JOGA`).

## 5. Tela cheia (controle)

- **Fileiras horizontais:** Recentes, Favoritos, Todos e coleções. Cada fileira tem um rótulo em mono com a contagem.
- **Capa focada:** maior que as outras (150 px de altura contra 112 px), com cantoneiras na primária.
- **Rodapé de comandos:** `A JOGAR  B VOLTAR  Y FILTROS`, com a letra do botão principal na primária. À direita, o
  nome do jogo focado com horas e última sessão.
- **Página do jogo:** a mesma estrutura do desktop, com tipos maiores (1,25×) e foco espacial entre os blocos.
- **Cores:** as mesmas regras, incluindo o modo "cor do jogo".

## 6. Animação

- Troca de cor (seleção, cor do jogo, tema): 250 ms.
- Foco e seleção: as cantoneiras aparecem com mola curta (até 200 ms) e escala de 0,96 a 1.
- Botões: retorno ao pressionar, com escala 0,98.
- Troca Grade ↔ Detalhe e abertura da página do jogo: a capa selecionada vira a arte da página, por transição de
  elemento compartilhado (`layoutId`, `motion`). Se a capa não estiver visível, faz só um esmaecimento curto.
- Carregamento: blocos com brilho deslizante (skeleton), nunca um spinner.
- Fica fora: paralaxe, entradas encadeadas por seção e números animados.
- Com `prefers-reduced-motion`, toda animação vira troca instantânea.

## 7. Configurações novas

Tudo isso fica na tabela `settings`:

- tema: Sistema, Claro ou Escuro;
- paleta: uma das prontas ou personalizada;
- primária, secundária e terciária;
- tom dos neutros;
- cor: "Minha paleta" ou "Cor do jogo";
- modo da biblioteca: Grade ou Detalhe;
- filtros visíveis na Grade.

## 8. Fora desta spec

- Porcentagem da campanha: vem com a integração opcional com o How Long to Beat (spec principal, item 8 de "Fora da
  v1"). Até lá, a faixa "continuar jogando" mostra só horas e última sessão. Quando a integração existir, a faixa
  ganha a leitura `64% DA CAMPANHA ESTIMADA` com barra na primária, e a página do jogo ganha um bloco de duração.
- Tamanho do jogo no disco: o núcleo não guarda esse dado, e medir pastas grandes é caro.
- Notícias.
