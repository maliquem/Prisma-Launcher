# Prisma Launcher: Plano 8, modo tela cheia

Data: 2026-11-16. Parte da spec geral `2026-11-10-prisma-launcher-design.md` (§8, Tela cheia) e do roteiro
`../plans/2026-11-16-roteiro-planos.md` (Plano 8). O visual parte da direção C "Noite editorial" do Plano 5
(`2026-11-13-plano-5-visual-design.md`). Cores, fontes e tokens de movimento são os de lá; esta spec só diz o que muda
numa TV a 3 metros.

Mock-up de referência: direção **1 · Fileiras** de `assets/2026-11-16-plano-8-tela-cheia-mock.html`. Abra no
navegador e use as setas, Enter (A), Esc (B), Y, X, M (Start), Q/E (LB/RB). A tecla C troca o controle (Xbox, PS,
Nintendo). Os atalhos `#a`, `#a-game`, `#a-filters`, `#a-menu` e `#a-search` abrem cada tela. As artes são
gradientes de exemplo; no app vêm as imagens reais. As direções 2 (Índice) e 3 (Grade) ficam no arquivo só como
registro.

## 1. Decisões da autora

| Tema | Decisão |
|---|---|
| Direção | A · Fileiras: herói grande que segue a capa em foco, fileiras horizontais, seções em LB/RB |
| Página do jogo | Diferente da do desktop, no estilo da foto de referência (detalhe de loja de console): arte em tela cheia, coluna à esquerda, ficha à direita |
| Ações no cartão | Um botão inicia o jogo direto e outro abre a página de detalhes, onde ficam as opções do jogo |
| Cores e movimento | Os do Plano 5, com animação em tudo |

## 2. Objetivos, não objetivos e o que seria falhar

**Objetivos**
- Paridade com o desktop: biblioteca, filtros, busca, listas, página do jogo, conquistas, capturas, barra do Prisma,
  edição e configurações.
- Tudo alcançável só com o controle, sem mouse nem teclado.
- Legível a 3 metros numa TV 1080p, e igual em 4K (o palco escala).

**Não objetivos**
- Telas novas que o desktop não tem.
- Modo "Big Picture" do sistema (substituir a shell do Windows).
- Teclado físico como entrada principal. Ele funciona, mas a referência é o controle.

**Seria falhar**
- Uma ação que só se alcança com o mouse.
- Foco que some, pula para longe ou fica atrás de um overlay.
- Ícone de botão errado para o controle em uso.

## 3. Entrada

### Botões

| Ação | Xbox | PlayStation | Nintendo |
|---|---|---|---|
| Confirmar | A | ✕ | A (leste) |
| Voltar | B | ○ | B (sul) |
| Filtros | Y | △ | X (norte) |
| Detalhes / Opções do jogo | X | □ | Y (oeste) |
| Menu | ☰ | Options | + |
| Seções | LB / RB | L1 / R1 | L / R |

- No Nintendo, confirmar e voltar seguem a convenção do console: A fica no leste (índice 1 da Gamepad API) e B no
  sul (índice 0). Os botões de cima e da esquerda mantêm a posição física: a ação "Filtros" é sempre o botão de cima,
  e o ícone mostra a letra daquele controle.
- A busca sai do X e fica no menu Start e no topo da tela inicial. O X passou a ser "Detalhes".
- Direcional e analógico esquerdo movem o foco. Segurar repete, com atraso inicial de ~350 ms e depois ~90 ms.

### Tipo de controle

- O tipo vem do fabricante no `id` da Gamepad API: Microsoft `045e`, Sony `054c`, Nintendo `057e`. Sem
  fabricante conhecido, vale Xbox.
- Os ícones seguem o último controle que mandou entrada. A troca anima (os ícones da barra de dicas fazem
  crossfade).
- O `id` não tem formato padrão entre navegadores e drivers. O construtor testa com controles reais (Xbox, DualSense,
  Pro Controller) e registra o formato visto no WebView2.
- Ícones: Kenney Input Prompts (CC0), em SVG, copiados para o projeto com a licença.

### Foco espacial

- Um motor próprio: dado o elemento em foco e a direção, escolhe o candidato mais próximo com nota
  `distância na direção + desvio lateral × 2,5`.
- Esquerda/direita só aceitam candidatos que se sobrepõem na vertical (o "feixe"). Para cima/baixo, os que se
  sobrepõem na horizontal ganham; sem nenhum, vale o mais próximo.
- Sem candidato, o foco dá um pequeno tranco na direção pedida e fica onde está.
- Overlays prendem o foco. Ao fechar, ele volta para onde estava.
- Ao voltar de uma página, o foco volta ao cartão que a abriu.
- O elemento em foco sempre fica visível: o contêiner rola até ele, com margem.

## 4. Telas

### Palco

- Tudo é desenhado num palco de 1920×1080 que escala para a janela, sem distorcer.
- Margens laterais de 96 px (zona segura de TV).
- Barra de dicas fixa embaixo (84 px): ícone + rótulo de cada ação da tela atual, à esquerda. À direita, o
  controle em uso.

### Anel de foco

- Um só anel que desliza de um elemento a outro (interpolado a cada quadro), com o raio do elemento.
- Linhas de lista e itens de menu usam uma barra vertical no lugar do anel (`data-ring="bar"` no mock).
- Cor: o destaque do tema (`--ac`).

### Início (fileiras)

- Herói em cima: arte do jogo em foco com crossfade, nome, linha de dados e dois botões em pílula com o ícone do
  botão dentro: **Jogar** (A) e **Detalhes** (X).
- Fileiras horizontais embaixo: Continue jogando, Favoritos, Recomps, RPG e as listas do usuário.
- Ao descer para as fileiras de baixo, o herói encolhe para 280 px. O texto some e os dois botões continuam à
  vista.
- A num cartão inicia o jogo. X num cartão abre a página de detalhes.
- LB/RB trocam as seções do topo: Início, Biblioteca, Coleções, Capturas.
- Biblioteca: todas as capas em fileiras pela ordem escolhida. Coleções: as listas do desktop. Capturas: a grade de
  capturas.

### Página do jogo

Diferente da do desktop. Segue a foto de referência.

- Fundo: arte do jogo em tela cheia, escurecida da esquerda para a direita e de baixo para cima.
- Topo: pílula **Voltar** com o ícone de B, à esquerda; relógio à direita.
- Coluna da esquerda (até 1340 px, rola na vertical):
  - etiquetas (fonte, gênero, ano, instalado) em pílulas; a primeira é cheia;
  - nome em Sora 200, 120 px;
  - linha "Última vez: …" com o estúdio;
  - botões: **Jogar** ou **Instalar** (A), **Opções do jogo** (X) e favorito;
  - chips de recursos (controle, tela cheia, 60 FPS, widescreen, conquistas);
  - **Sobre o jogo**: nota da crítica, descrição, lançamento, estúdio e gênero;
  - **Opções do jogo** (§5);
  - **Conquistas** e **Capturas**, em faixas horizontais.
- Cartão da direita, fixo, "Seu jogo": horas e sessões (contam ao aparecer), barra de conquistas, fonte,
  executável, tamanho, data em que entrou e estado dos metadados. Embaixo, **Editar jogo**, que abre a edição do
  Plano 5B adaptada ao controle.
- Ao abrir, o foco vai para Jogar. X leva o foco direto às opções. Voltar ao topo da coluna rola de volta.

### Filtros (Y)

- Gaveta pela direita, com os grupos do desktop (fonte, estado, gênero, listas) e a ordem.
- A marca e desmarca. X limpa tudo. B fecha e aplica.

### Menu (Start)

- Gaveta pela esquerda: Buscar, Biblioteca, Configurações, voltar ao desktop, sair.

### Busca

- Teclado na tela, com resultados que se atualizam ao digitar. Os resultados são cartões normais.

### Configurações e edição

- As mesmas opções do desktop, como linhas de opção (§5). O construtor adapta cada controle do desktop a uma linha:
  liga/desliga, ciclo de valores ou um subpainel.

## 5. Linhas de opção

Usadas nas Opções do jogo, nas Configurações e na edição.

- Linha de 78 px: nome, descrição curta embaixo e o valor à direita.
- **Liga/desliga**: A alterna. Chave animada.
- **Ciclo**: A avança para o próximo valor (`‹ valor ›`), com troca de texto animada. Esquerda/direita na linha
  também trocam o valor.
- Opções do jogo no mock: Medidor de desempenho, Limite de FPS, Auto HDR, Fullscreenizer, Otimizar ao abrir, Volume
  do jogo e Controle. A lista real é a da barra do Prisma no desktop para aquele jogo, e grava no mesmo lugar.
- Sem o Prisma instalado, as opções que dependem dele aparecem desativadas, com uma linha explicando.

## 6. Movimento

- Os tokens do Plano 5. Nada novo, exceto:
  - troca de tela: a nova entra deslizando 48 px na direção do movimento (ida para a direita, volta para a esquerda);
  - herói e fundo da página: crossfade de arte;
  - listas e faixas: entrada em cascata (`--k`);
  - números: contagem ao aparecer.
- Com "reduzir movimento" do sistema, as trocas viram fades curtos e o anel pula sem deslizar.

## 7. Como se entra e se sai

- Botão no desktop, argumento `--fullscreen` e a opção "Abrir em tela cheia" nas Configurações.
- A janela vai para tela cheia sem borda no monitor atual.
- Sair: menu Start → "Voltar ao desktop", ou Esc segurado por 1 s no teclado.

## 8. Restrições

- Mesmo app, mesma janela e mesmo núcleo Rust. A tela cheia é outro conjunto de telas React sobre os mesmos dados
  (`useGames`, comandos Tauri e eventos).
- Nada de dependência nova de UI para foco espacial; o motor é pequeno e fica no projeto.
- Gamepad API do WebView2, lida num laço de `requestAnimationFrame` só quando a tela cheia está aberta e a janela
  está em foco.

## 9. Fica para o construtor

- Formato real do `id` dos controles no WebView2.
- Onde a escolha "abrir em tela cheia" fica salva (junto das outras configurações).
- Como cada tela do desktop (edição, configurações) vira linhas de opção, sem perder nenhuma opção.
- Fontes: o mock usa Inter no lugar da Geist; o app usa as fontes que já tem.

## 10. Chamadas minhas para a autora conferir

- **X = Detalhes no cartão** e a busca indo para o menu Start. É o mapeamento de console (A joga, X abre opções).
- **Nintendo com A no leste** (convenção do console), não na posição do A do Xbox.
- **Esquerda/direita mudam o valor de uma linha de ciclo** (o mock só usa A).
- **Editar jogo** fica no cartão "Seu jogo", não como botão grande na linha de ações.
