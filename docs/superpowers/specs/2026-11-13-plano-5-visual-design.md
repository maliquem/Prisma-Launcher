# Prisma Launcher: Plano 5, redesenho visual "Noite editorial"

> O Plano 5 tem duas partes: **A**, este redesenho visual, e **B**, a nova tela "Editar jogo"
> (`2026-11-13-plano-5b-edicao-design.md`). A parte B vem depois da A e usa os componentes dela.

Data: 2026-11-13. Substitui a aparência da spec `2026-11-11-direcao-visual-telemetria.md`. A estrutura das telas, os
dados e o sistema de cores continuam valendo onde esta spec não diz outra coisa.

Mock-up de referência: aba **C · Noite editorial** de `assets/2026-11-13-plano-5-mock.html` (cópia local de
https://claude.ai/artifact/KduqLaqUaMbsxMX5ZLp7FC; abra no navegador e use a tecla 3). Ele mostra a biblioteca e o
detalhe do jogo. As capas e artes do mock são gradientes de exemplo; no app vêm as imagens reais. Os valores do CSS da
direção C (`.d-c` no arquivo) servem de referência para espaçamentos e proporções.

## 1. Por que mudar

A autora acha o visual atual sem graça. Ele tem cantos chanfrados, laranja forte, cantoneiras de HUD e nenhuma
profundidade. As referências dela têm em comum o azul-ardósia escuro, a tipografia leve e uma só cor de destaque. Ela
quer **personalidade sem exagero** e **animações e transições fluidas e elegantes em praticamente tudo**.

## 2. Decisões da autora

| Tema | Decisão |
|---|---|
| Direção | C · Noite editorial: azul-noite chapado, linhas finas, tipografia grande e leve, botões em pílula |
| Cores | Mantém o sistema atual: paletas prontas, cores personalizadas e o modo "cor do jogo" |
| Movimento | Fluido e elegante em praticamente tudo, sem exagero |

## 3. Objetivos, não objetivos e o que seria falhar

**Objetivos**
- O app inteiro (biblioteca, página do jogo, diálogos, configurações e barras) passa a ter a cara do mock C.
- Toda mudança de estado visível tem transição: troca de tela, hover, foco, abrir e fechar, seleção, carregamento e
  números.
- O sistema de cores e o modo "cor do jogo" funcionam igual ao de hoje.

**Não objetivos**
- Nenhuma mudança em dados, no núcleo Rust, nos comandos Tauri ou nas regras de negócio, com uma exceção: a
  cobertura da paleta de cor do jogo (seção 5).
- Não corrige os bugs abertos do teste manual do Plano 4 (imagens, capturas, conquistas e metadados). Isso fica em
  outra frente. O Plano 5 parte de quando eles estiverem corrigidos ou, no mínimo, não depende deles.
- Não inclui a tela cheia de controle. Quando ela for feita, segue esta linguagem.
- Não inclui efeitos pesados de fundo (WebGL, partículas, shaders).

**O que seria falhar mesmo funcionando**
- Animação que atrasa a pessoa: abrir um jogo, voltar ou buscar fica mais lento que hoje.
- Animação que pula, treme ou faz layout reflow em grade com 1000 jogos (queda de quadros na rolagem).
- Visual "de template": vidro, gradiente roxo, sombras em tudo, cantos de 16px em tudo.
- Perder legibilidade no tema claro ou com uma cor personalizada muito clara ou muito escura.

## 4. Linguagem visual

### Tipografia
- Pesos a carregar em `src/ui/fonts.ts`: Sora 200, 300 e 600 (novos) e Geist 600 (novo, para títulos de diálogo e
  botões), além dos que já existem.
- **Sora** (OFL, via `@fontsource/sora`, empacotada; o app nunca busca fonte na rede) para os títulos grandes, em peso
  200 a 300: o título "Biblioteca" (44px), o nome do jogo no destaque e na página (54 a 58px, `letter-spacing:
  -0.025em`) e os números grandes dos blocos (40px).
- **Geist** continua no corpo, nomes de jogo na grade e na lista, botões e textos. Fica a fonte que já está empacotada.
  O mock usa Inter, mas as duas são equivalentes nesse papel. *(Chamada minha.)*
- **JetBrains Mono** continua só nos rótulos de seção, em caixa alta, 11px e `letter-spacing: 0.12em`, e em leituras
  pequenas, como porcentagens e atalhos. Sai das leituras grandes de HUD (`ÚLTIMA SESSÃO · ONTEM · 1H 52M` vira texto
  normal em Geist, com cor apagada).
- Os nomes de jogo deixam de ficar em caixa alta.

### Formas
- **Os chanfros saem do app inteiro.** Os componentes `Chamfer`, `.chamfer-lg`, `.chamfer-sm` e os tokens
  `--chamfer-*` deixam de existir. `Corners` e `CornerButton` também saem: no lugar entra um componente `Button` com
  as variantes cheio (primária), contornado e ícone (redondo), todas em pílula. `Readout` vira um rótulo pequeno em
  Geist, com texto apagado; o mono fica só nos rótulos de seção.
- Raios novos, como tokens: `--radius-pill: 999px` (botões, chips, busca e segmentados), `--radius-sm: 4px` (capas,
  painéis, destaque e hero) e `--radius-xs: 3px` (miniaturas de captura).
- **Sem sombras e sem vidro.** A separação é por linhas de 1px na cor `--line`. Exceção: diálogos e menus suspensos
  ganham uma sombra única e discreta para se destacarem do conteúdo de baixo.
- As **cantoneiras saem.** A seleção na grade vira um contorno de 2px na primária, afastado 3px da capa. O foco de
  teclado usa o mesmo contorno (`:focus-visible`).
- As linhas de varredura sobre a arte saem.
- Os números das seções (`01 SESSÕES`) continuam, em mono, com o número na primária.

### Arte
- No destaque "Continuar jogando" e no hero da página, o texto fica à esquerda (até cerca de 46% da largura) e a arte
  ocupa a direita, a partir de 42% da largura, esmaecida para o fundo por uma máscara horizontal
  (`mask-image: linear-gradient(90deg, transparent, #000 45%)`). Não há degradê escuro por cima da arte.
- Na arte, preferir `art.background`; sem ela, a capa. O **logo** (`art.logo`), que hoje não aparece, entra no hero no
  lugar do título em texto quando existir, com altura máxima de 96px. Sem logo, fica o título em Sora.

## 5. Cores

### Neutros
Novos valores, mais azuis. Continuam fixos e continuam aceitando o deslocamento de tom (`NEUTRAL_TONES`). A tabela
abaixo é a base do tom "neutro" (padrão). "Quente" desloca o matiz para o âmbar, como hoje, e "frio" desloca mais
para o azul, também como hoje. Só a base muda.

| Papel | Escuro | Claro *(proposta minha)* |
|---|---|---|
| Fundo | `#0c131b` | `#f1f3f6` |
| Superfície (hover, campos) | `#121b25` | `#ffffff` |
| Superfície 2 (chips ativos, trilhos) | `#16202b` | `#e6eaf0` |
| Linha | `#1c2733` | `#d5dbe3` |
| Texto | `#e6eaf0` | `#0f1720` |
| Texto 2 (meta, sobre) | `#aeb8c5` | `#3d4856` |
| Texto apagado | `#748194` | `#66717f` |

O tema claro continua existindo e segue o Windows. O mock só mostra o escuro; o claro é a mesma composição com esses
neutros. Os valores ficam em `src/data/theme.ts` (`DARK_NEUTRALS` e `LIGHT_NEUTRALS`) e são a fonte da verdade.

### Papéis personalizáveis
Continuam primária, secundária e terciária, as paletas prontas, a cor personalizada, o ajuste automático de
contraste (OKLCH, 3:1) e o modo "cor do jogo", com a mesma extração e o mesmo escopo (`GameColorScope`). Muda só onde
cada papel aparece:

| Papel | Onde aparece |
|---|---|
| Primária | Botão Jogar (cheio), item ativo do menu do topo (sublinhado de 2px), contorno de seleção e foco, número das seções, anel e barra de conquistas, barra do dia de hoje no gráfico de sessões, chip ativo (borda) |
| Secundária | Selo "instalado", status "conectado", metadados confirmados, barras dos dias do gráfico |
| Terciária | Favorito ativo, "precisa confirmar" |

### Cor do jogo: de onde sai e até onde vai (decisões da autora, 2026-11-13)

**Sai da imagem de fundo.** No modo "Cor do jogo", a cor do jogo vem da imagem de fundo (`art.background`). A capa só
entra quando o jogo não tem fundo. `MediaStore::palette_of` já segue essa ordem; o problema é de cobertura: hoje só
29 de 48 fundos têm paleta, porque `media::palette::extract` descarta como "sem cor suficiente" artes que têm cor.
- `extract` passa a fazer duas passadas. A primeira usa os limites de hoje (`MIN_CHROMA` 0.08, `MIN_POPULATION` 0.02).
  Se ela não achar nenhuma cor, a segunda afrouxa para croma ≥ 0.03 e população ≥ 0.005 e devolve pelo menos a cor
  mais frequente que passar. A separação de matiz (30°) e o limite de três cores continuam.
- Só a arte realmente cinza (nenhum grupo com croma ≥ 0.03) fica sem paleta. Nesse caso cai na capa e, depois, na
  paleta da usuária, como hoje. *(Chamada minha: um fundo cinza viraria um botão Jogar cinza, então ele não gera
  paleta.)*
- Uma migração zera as marcas `[]` para o recálculo de fundo, como fizeram as V3 e V4. A meta é que pelo menos 95%
  dos fundos da biblioteca tenham paleta.

**Barras coloridas, como opção.** Uma configuração nova, "Colorir as barras com a cor do jogo"
(`ui.color_chrome`, desligada por padrão), aparece em Aparência logo abaixo de "Cor" e só fica ativa quando a cor é
"Cor do jogo".
- **Desligada (padrão):** só a página do jogo usa a cor do jogo. A lista do modo Detalhe (a barra lateral) e a barra
  de cima ficam com a paleta da usuária. Isso muda a lista: hoje ela já usa a cor do jogo.
- **Ligada:** a lista do modo Detalhe e a barra de cima também usam a cor do jogo selecionado. Na Grade, a barra de
  cima só usa a cor do jogo enquanto a página dele estiver aberta. A barra de status continua com a paleta da
  usuária.
- A troca de cor entre jogos usa a transição de cor de 250ms que já existe.

A paleta padrão "prisma" continua sendo `#ff5a1f` / `#2fb8a6` / `#f2c14e`. *(Chamada minha: o mock usou o laranja
porque é a cor atual; trocar a paleta padrão fica para a autora decidir quando vir o app.)*

## 6. Telas

### Barra superior (substitui a `TopBar` atual)
Uma linha com 18px de respiro vertical e 40px de margem lateral, com linha de 1px embaixo:
- à esquerda, a marca (ícone de prisma na primária + "Prisma" em Sora 600, 15px);
- a navegação **Biblioteca · Recentes · Favoritos**, em texto apagado; o item ativo fica na cor do texto, com
  sublinhado de 2px na primária, que **desliza** de um item para o outro;
  - "Recentes" é a biblioteca ordenada por último jogado; "Favoritos" é a biblioteca com o filtro de favoritos. São
    atalhos para estados que já existem, não telas novas. Clicar num deles aplica o estado: Biblioteca limpa os
    filtros e volta à ordem salva; Recentes limpa os filtros e ordena por último jogado; Favoritos liga só o filtro de
    favoritos. O item ativo é **derivado** do estado da biblioteca: Favoritos se o único filtro ligado for o de
    favoritos; Recentes se não houver filtro e a ordem for último jogado (decrescente); senão, Biblioteca. Não há
    estado novo no `LibraryContext`;
  - com a página de configurações aberta, nenhum item fica ativo;
- à direita, a busca (ícone que expande para um campo em pílula; a tecla `/` foca), o seletor Grade | Detalhe
  (segmentado em pílula, com indicador deslizante) e o botão de configurações.

### Filtros
A coluna fixa de 220px sai. Os filtros viram:
- uma fileira de **chips em pílula** sob o título da biblioteca, com os mais usados: Todos, Instalados, Favoritos e
  "Precisa confirmar" (este só aparece quando há jogos nele);
- um chip **Filtros** que abre um painel suspenso com todos os filtros (fonte, tags, coleções), igual ao popover que o
  modo Detalhe já usa hoje.

A contagem (`1 284 jogos`) fica ao lado do título "Biblioteca", em texto apagado. A ordenação vira um chip "Ordem:
último jogado ↓" no fim da fileira, que abre um menu suspenso com as seis opções de hoje (`SORTS` da `TopBar`).

`Filters.tsx` passa a ter um modo só, o painel suspenso, nos dois modos da biblioteca. A configuração `ui.filters_visible`
(`FILTERS_VISIBLE_KEY`) e o `toggleFilters` deixam de ser usados e saem do `LibraryContext` e das configurações; a
chave antiga gravada no banco é ignorada.

### Biblioteca (modo Grade)
- **Título:** "Biblioteca" em Sora 200, 44px, com a contagem ao lado.
- **Destaque "Continuar jogando":** substitui a faixa de 120px. Mede 300px de altura, com borda de 1px e raio de 4px.
  Mostra o rótulo de seção em mono, o nome do jogo em Sora 200 (54px), a leitura "Hoje · 42 h jogadas" e os botões
  Jogar e Detalhes. A arte fica à direita, com máscara. Usa o mesmo jogo da regra atual e some quando não há jogo.
- **Grade:** rótulo "TODOS OS JOGOS" em mono, com linha embaixo. Capas 2:3 com raio de 4px, gap de 28px na vertical e
  20px na horizontal, nome em Geist 13px e horas em texto apagado 12px. A grade continua virtualizada (`gridLayout`
  ganha os novos espaçamentos).
- **Não instalado:** o véu de 45% continua. O selo "INSTALADO / NÃO INSTALADO" vira um ponto de 6px (secundária quando
  instalado) ao lado das horas, sem tarja sobre a capa.

### Modo Detalhe
Continua com a lista à esquerda e a página à direita. A lista ganha linhas de 40px, a seleção vira o texto na cor
normal com uma barra de 2px na primária à esquerda (sem fundo tingido) e os grupos usam o rótulo mono com linha.

### Página do jogo
Mesma ordem de hoje, nova aparência:
1. **Hero:** 300px, igual ao destaque (texto à esquerda, arte mascarada à direita). Mostra o ponto e "Última vez:
   hoje", o logo ou o nome, a linha de meta (`2000 · Capcom · RPG · Steam`) e os botões em pílula: Jogar (cheio),
   Editar (contornado) e Favorito (contornado, ícone). O "← Voltar" (quando vem da grade) fica acima do hero, em texto
   apagado.
2. **Barra do Prisma:** uma linha de chips em pílula contornados.
3. **Números:** quatro colunas sem caixa, separadas por linhas verticais de 1px e com linhas de 1px em cima e embaixo.
   Rótulo pequeno apagado e número em Sora 200 (40px). As conquistas ganham o anel na primária à direita do número.
4. **Sessões e Sobre / Dados:** duas colunas com 40px de distância, sem caixas, cada uma com o título de seção em mono
   e linha.
5. **Conquistas:** lista de linhas com ícone redondo contornado, nome, descrição apagada e raridade em mono, com uma
   linha entre cada uma, mais a barra de progresso na primária. "Ver todas" abre o diálogo.
6. **Capturas:** miniaturas 16:9 com raio de 3px e os selos de origem em pílula pequena.

A seção vazia continua sumindo.

### Diálogos, menus e toasts
- Fundo na superfície, borda de 1px, raio de 4px, sombra discreta e cabeçalho com o título em Geist 600 (o cabeçalho
  em mono sai). O X fica como botão de ícone redondo.
- Campos em pílula ou com raio de 4px (textarea), com borda de 1px e foco em contorno na primária.
- Toasts no canto inferior direito, com o mesmo estilo.

### Configurações
Mesmo conteúdo. As seções viram blocos com o título em Sora 300 e linhas entre os grupos. Os seletores de tema, paleta
e modo de cor usam o segmentado em pílula com indicador deslizante. As amostras de paleta viram bolinhas de 22px.

### Barra de status
Continua no rodapé, com 1px de linha em cima e leituras pequenas em Geist, em texto apagado. O mono fica só nos
atalhos.

## 7. Movimento

### Tokens
Ficam em `src/ui/tokens.css`, com os nomes e valores do `transitions-polish` (`_root.css`):

| Duração | Valor | Uso |
|---|---|---|
| `--duration-stagger` | 40ms | atraso entre itens |
| `--duration-micro` | 80ms | atraso de intenção do tooltip, segmento do tremor de erro |
| `--duration-quick` | 150ms | fechar menu ou diálogo, troca de texto, tooltip |
| `--duration-fast` | 250ms | abrir menu ou diálogo, troca de página, abas e segmentados, hover, troca de cor |
| `--duration-medium` | 350ms | fechar painel ou toast, saída do hover |
| `--duration-slow` | 400ms | abrir painel, revelar conteúdo depois do skeleton |
| `--duration-very-slow` | 500ms | anel e barra de conquistas, momentos de destaque |

Curvas: `--ease-smooth-out: cubic-bezier(0.22, 1, 0.36, 1)` como padrão, `--ease-in-out` para trocas de texto e
ícone, `--ease-linear` para o brilho do skeleton e `--ease-bounce: cubic-bezier(0.34, 1.36, 0.64, 1)` só em entradas
pequenas (selo, favorito). Distâncias de 4, 8 e 12px; escalas de 0.96 (diálogo), 0.97 (menu) e 0.98 (tooltip); desfoque
de 2 ou 3px.

O `--transition-color` atual (250ms) passa a ser `var(--duration-fast)`, e a regra global de cor em
`:where(body *)` continua, com especificidade zero. O teste `src/test/transitions.test.ts` é reescrito no primeiro
passo: em vez de exigir `var(--tx-color)` em todo `transition:`, ele exige que toda duração e toda curva em CSS venha de
um token (`var(--duration-*)`, `var(--ease-*)`) e que a regra global de cor exista. Nas springs do `motion/react`, usar o
equivalente em `duration` e `bounce: 0` (ou a curva acima), para a mesma sensação do CSS.

### Regras
- **Fechar é mais rápido que abrir:** menu e diálogo abrem em 250ms e fecham em 150ms; painel abre em 400ms e fecha em
  350ms. Fechar nunca tem atraso nem quique.
- **Hover:** entra em 250ms e sai em 350ms.
- **Stagger:** 40ms por item, com no máximo 7 itens escalonados (cerca de 300ms no total). Na grade virtualizada, só
  a primeira carga da tela escalona; itens que entram pela rolagem aparecem sem atraso.
- **Nada bloqueia a ação:** um clique durante uma animação vale na hora. Abrir um jogo não espera a animação acabar
  para carregar os dados.
- **Só `transform`, `opacity` e `filter`**, nunca `width`, `height`, `top` ou `left`. A exceção é a barra de progresso,
  que usa `transform: scaleX`.
- **Reduced motion:** `MotionConfig reducedMotion="user"` continua, e no CSS todas as durações viram 0. As trocas de
  cor continuam instantâneas.

### Onde anima (praticamente tudo)
| Elemento | Animação |
|---|---|
| Troca Biblioteca ↔ página do jogo | O `layoutId` continua, mas no **quadro** da arte: a caixa da capa se expande até a área da arte do hero (lado direito), em 250ms com `--ease-smooth-out`. Dentro do quadro, a capa (`object-fit: cover`) faz uma troca cruzada com `art.background` em 250ms quando ele existir; sem background, fica a capa recortada. A máscara horizontal entra por opacidade depois que o quadro chega. O resto da página entra com 8px de deslize, desfoque de 3px e opacidade, em 250ms. Se a capa não estiver visível na grade, só o deslize |
| Troca de jogo no modo Detalhe | O conteúdo da página sai e entra com 8px de deslize lateral e desfoque de 3px, em 250ms |
| Primeira carga da grade e da página | Entrada escalonada (stagger) das capas e das seções, como acima |
| Hover na capa | Um reflexo diagonal atravessa a capa (700ms, uma vez) e o contorno aparece em 250ms. A capa não sobe nem inclina |
| Seleção e foco | O contorno aparece com escala de 0.98 para 1 e opacidade, em 250ms |
| Menu do topo, Grade/Detalhe, segmentados, chips | O indicador ou sublinhado desliza até o item novo, em 250ms |
| Botões | Pressionar com escala 0.97 em 150ms; o Jogar ganha brilho no hover |
| Jogar → jogo rodando | O texto do botão troca ("Jogar" → "Abrindo…" → "Jogando"), com troca de texto de 4px em 150ms |
| Favorito | Ícone com quique pequeno (`--ease-bounce`) ao ativar |
| Diálogos | Fundo escurece por opacidade; a caixa entra com escala de 0.96 e opacidade em 250ms e sai em 150ms |
| Menus suspensos e popover de filtros | Escala de 0.97 a partir do botão e opacidade, em 250ms; fecha com 0.99 em 150ms |
| Tooltips (conquistas) | Atraso de 80ms, escala de 0.98, em 150ms |
| Busca | O ícone se abre em campo; limpar o campo tem troca de texto |
| Números (tempo, sessões, conquistas) | Troca sutil de número, com os dígitos deslizando 4px, ao trocar de jogo |
| Anel e barra de conquistas | Preenchem de 0 até o valor em 500ms |
| Gráfico de sessões | As barras dos dias (que continuam como hoje: secundária, com hoje na primária) crescem de baixo, com `scaleY` e stagger curto (o total fica em ~300ms) |
| Skeleton → conteúdo | O brilho continua linear; o conteúdo revela com 2px de desfoque em 400ms |
| Toasts | Entram de baixo com 8px em 250ms e saem em 350ms; vários se empilham |
| Troca de cor (paleta, cor do jogo, tema) | 250ms em cor, fundo, borda, fill e stroke (como hoje) |
| Erro em campo | Tremor de 6/8px |
| Lista do modo Detalhe | O marcador de seleção desliza entre as linhas |

Os modelos de cada efeito estão na skill `transitions-dev` (sliding tabs, dropdown, modal, toast, tooltip, subtle
number change, text swap, shimmer, skeleton, error shake, like button). O construtor adapta esses modelos aos tokens
acima.

## 8. Restrições

- Tauri 2, React 19, `motion` 12 e CSS puro, como hoje. Nenhuma biblioteca de UI nova. A única dependência nova é
  `@fontsource/sora`.
- A grade continua virtualizada e precisa rolar a 60 quadros com 1000 jogos.
- Os testes existentes (Vitest + Testing Library) continuam passando; os que verificam classes ou textos de HUD que
  saírem são atualizados.
- A única mudança no núcleo Rust desta parte é a cobertura da paleta (seção 5) e a migração que zera as marcas `[]`.
  Com isso, a migração desta parte é a V7 (a V6 é `ach_icon_failures`, f5d9fcd) e a da parte B passa a ser a V9 (a V8 guarda o tempo de jogo da Steam, `steam_playtime_secs`).
- Não há manual do jogador do launcher nem README que descreva a aparência; se algum for criado antes, ele é
  atualizado no mesmo commit.

## 9. Abordagens consideradas

1. **Reescrever a camada visual por tokens e componentes** *(escolhida)*. Primeiro tokens (cores, raios, tipos e
   movimento), depois os componentes base (botão, chip, segmentado, diálogo, toast e tooltip), depois cada tela. Cada
   passo deixa o app funcionando e dá para olhar.
2. **Trocar tela por tela, sem mexer na base.** É mais rápido de ver, mas deixa os chanfros e o estilo antigo
   misturados por várias etapas, e duplica estilos.
3. **Adotar uma biblioteca de componentes** (shadcn, Radix + Tailwind). Traria muita coisa pronta, mas troca o CSS do
   projeto inteiro e soma dependências para um visual que é simples de fazer em CSS.

## 10. Fica para o construtor

- A divisão dos arquivos CSS e os nomes de classe.
- Usar CSS ou `motion` em cada animação, desde que respeite os tokens e as regras.
- O ícone de prisma da marca, desde que siga o traço dos ícones atuais.
- Os detalhes de layout em larguras pequenas (mínimo de 1024x640).

## 11. Chamadas minhas para a autora conferir
1. Geist continua no corpo; Sora entra só nos títulos e números grandes.
2. Os neutros do tema claro (seção 5).
3. A paleta padrão continua com o laranja.
4. Os filtros saem da coluna e viram chips com um painel "Filtros".
5. "Recentes" e "Favoritos" no menu do topo são atalhos de ordenação e filtro.
6. O selo de instalado vira um ponto ao lado das horas.
7. O logo do jogo entra no hero quando existir.
8. A opção de esconder a coluna de filtros sai junto com a coluna.
9. A capa continua "voando" até o hero, mas agora até a arte do lado direito, com troca cruzada para a arte de fundo.
