# Plano 6: animações de troca, menu de filtros e busca avançada (rascunho)

Status: só o plano, nada começado. Vem depois da Parte B do Plano 5 (edição), porque a
plataforma do jogo também é editável no diálogo novo.

Referência: o RecompLauncher (elripalda/RecompLauncher). Copiamos o **tipo** de animação e o
jeito do menu de filtros, não o visual. O estudo do código dele está em
`side-session-notes/.../recomplauncher-animacoes-filtros.md`.

## Parte A: animações de troca

O que ele faz (JS puro, Web Animations API e View Transitions):
- **Troca de página:** a página atual sai em cerca de 160 ms e a nova entra subindo e
  aparecendo (~420 ms), com atraso de 40 ms entre um bloco e o próximo (até ~200 ms).
- **Filtro, ordem e busca:** a lista *morfa* em vez de redesenhar.
  - Quem sai encolhe para 0,94 e some (200 ms, no máximo 24 itens).
  - Quem entra aparece em 280 ms, cada um com atraso de `min(i,10) × 14 ms`.
  - Quem só trocou de lugar desliza até a posição nova (FLIP, 300 ms).
- Tudo usa uma curva só.

Como fazer no Prisma (já temos `motion/react` e tokens de movimento):
1. **Tokens:** `--duration-exit` (160 ms), `--duration-enter` (280 ms), `--duration-glide`
   (300 ms) e `--stagger-step` (14 ms, teto de 10 passos). Espelhar em `DUR` e `EASE_SMOOTH`
   de `src/ui/motion.ts`.
2. **Troca de aba e página** (Biblioteca, Grade ↔ página aberta, Configurações):
   - `AnimatePresence mode="wait"` em volta do corpo de `LibraryArea`.
   - Saída curta (opacidade e 4 px para cima), entrada com stagger nos blocos da página
     (hero, ações, seções).
   - O `layoutId` da capa (Grade → hero) continua como está.
3. **Lista e Grade ao filtrar:** um hook `useMorph(ids)` compara os ids visíveis antes e
   depois e devolve, para cada item, se ele entrou, ficou ou saiu.
   - Os itens usam `motion.div` com `layout="position"` (o deslize do FLIP) e
     `initial`/`exit` (entrada e saída).
   - Grade e lista são virtualizadas (`@tanstack/react-virtual`). Só animam os itens
     **visíveis**, e quem sai fica como "fantasma" na posição antiga até a animação terminar
     (como o teto de 24 dele).
   - Se o filtro mudar mais de ~60 itens de uma vez, cai para um crossfade simples.
4. **Movimento reduzido** (sistema ou opção do launcher): tudo vira troca imediata. Já
   seguimos isso hoje; estender aos hooks novos.
5. **Testes:** o `useMorph` (entrou, ficou, saiu), o caminho do movimento reduzido e o teste
   de transições, que continua exigindo `var(--tx-color)`.

## Parte B: menu de filtros novo

O que ele faz de bom:
- Um select próprio em pílula (`ui/drops.js`), com busca dentro da lista quando passa de 10
  opções.
- Teclado completo: setas, Home/End, Enter, Esc e letra inicial.
- Abre com animação de 160 ms e fecha com 120 ms.
- Segmentos (radiogroup) para Mostrar e Ordenar.

O que ele não tem e nós já temos ou vamos ter: contagem por opção, várias escolhas por grupo
e "Limpar tudo".

Desenho no Prisma:
1. **Barra de filtros** no cabeçalho, no lugar do painel lateral. Cada grupo vira uma
   **pílula-menu**: Fonte, Plataforma, Gênero, Tags, Coleções, Estado
   (instalado/favorito/oculto/precisa confirmar).
   - A pílula mostra o resumo ("Gênero: JRPG +1").
   - Abre um `FilterMenu` (Popover) com busca (acima de 8 opções), caixas de marcar com a
     contagem e "Só estes / Limpar grupo".
2. **Fileira de filtros ativos** abaixo, em chips removíveis (×) e com "Limpar tudo". Cada
   chip entra e sai com a animação da Parte A.
3. **Lógica:**
   - Entre grupos é sempre E.
   - Dentro do grupo é OU por padrão (Fonte, Plataforma e Gênero). Tags ganham uma chave
     "qualquer / todas"; hoje é sempre "todas".
4. **Teclado:** setas, Home/End, Enter/Espaço para marcar, Esc fecha e devolve o foco à
   pílula, e as letras digitadas vão para a busca.
5. No modo Detalhe (coluna estreita) as pílulas quebram de linha. Se passar de duas linhas,
   vira um botão "Filtros" que abre o mesmo conteúdo empilhado.
6. **Testes:** o `FilterMenu` (busca, teclado, contagem) e a lógica E/OU em `library.ts`.

## Parte C: plataforma do jogo (dado novo)

Para "jogos de PS1" o launcher precisa saber a plataforma. Hoje não sabe.
1. **Core (IGDB):** pedir `platforms.abbreviation` nos `fields` de `igdb.rs` e gravar como o
   campo de texto `platforms` dos metadados ("PS1, PC"), com a preferência de provedor que o
   gênero já usa.
2. **Plataforma de origem:** a edição `pref`/override `platform` no diálogo de edição (Parte B
   do Plano 5). Um recomp de PS1 roda no PC, mas a usuária quer achá-lo como PS1. O filtro
   usa a edição se houver, senão a lista do IGDB.
3. **Padrão sem metadados:** jogos da Steam, GOG e Epic contam como "PC".
4. `GameSummary` ganha `platforms: string[]`, preenchido em `list_games` como os gêneros
   (`MetadataStore::platforms_by_game`, uma consulta só).
5. Nomes curtos e iguais para todos ("PS1", "PS2", "SNES", "N64", "PC"), por uma tabela de
   apelidos no core.
6. **Testes:** Rust (consulta e apelidos) e o filtro no front.

## Parte D: busca avançada e listas inteligentes

A ideia dela: montar uma busca com os filtros e guardar o resultado como uma **lista** (ex.:
"JRPGs de PS1").
1. **Tela Busca avançada:** abre pelo botão com lupa e "+" da barra de busca. O arranjo está
   em "Decisões dela". O resultado aparece ao vivo, com a morfose da Parte A a cada regra mudada.
2. **Salvar como lista:** nome e ordem. A lista é **inteligente**: guarda as regras, não os
   jogos, e se atualiza sozinha quando um jogo novo combina.
   - Opção "Congelar em coleção" copia os jogos de hoje para uma coleção comum.
3. **Onde as listas aparecem:** no dropdown "Listas" da Biblioteca, com um "+" por lista (ver
   "Decisões dela"). Editar uma lista reabre a Busca avançada com as regras dela.
4. **Core:**
   - Migração V9 (decisão dela: a V9 é das listas; a Parte B do Plano 5 passa para a V10):
     `smart_lists(id, name, rules TEXT /*JSON*/, sort TEXT, created_at)`.
   - Comandos `list_smart_lists`, `save_smart_list`, `delete_smart_list`.
   - As regras são validadas no core (versão do formato, chaves conhecidas). O filtro em si
     roda no front, que já tem todos os `GameSummary`.
5. **Formato das regras:** `{ v: 1, text?, groups: { platform?: {any: [...]}, genre?, tag?:
   {all|any}, source?, collection?, state? }, playtime?: [min,max], year?: [min,max],
   playedWithinDays? }`. Uma função só, `matchRules(game, rules)`, é a mesma dos filtros
   rápidos: os filtros da Parte B viram regras sem nome.
6. **Testes:** `matchRules` (tabela de casos), migração V9, os comandos e um teste da tela
   (montar, salvar e reabrir).

## Ordem e entrega

1. A (animações): independente, dá para fazer primeiro.
2. C (plataforma): core e dado, sem tela nova.
3. B (menu de filtros): já usa a Plataforma.
4. D (busca avançada e listas): usa B e C.

Cada parte é um commit (ou poucos), com `npx vitest run` e `npm run build` passando, os textos
novos em pt-BR e o inglês pelo `tradutor`.

## Decisões dela (2026-11-15)

### Entrada da busca avançada
- **Barra de busca no menu de cima.** Ela busca no nome, desenvolvedora e gênero e filtra na
  hora.
- **Dentro da barra, à direita,** fica um botão com lupa e "+", que leva à tela Busca avançada.
- **A tela** segue o *arranjo* da foto de referência (ver a seção abaixo), com o visual do
  Prisma.

### Arranjo da tela Busca avançada (de cima para baixo)
1. **Campo de busca grande e centrado** (o mesmo texto da barra de cima, que vem junto).
2. **Uma fileira de segmentos:**
   - **Mostrar:** Todos, Instalados, Favoritos.
   - **Ordem:** Último jogado, Mais jogado, Adicionados, A a Z.
   - O segmento ativo desliza de uma opção para a outra.
3. **Uma fileira de pílulas-menu** com o rótulo e o valor: "Plataforma Qualquer", "Gênero
   Qualquer", "Fonte Qualquer", "Tag Qualquer" e "Coleção Qualquer". Cada uma abre o
   `FilterMenu` da Parte B.
4. **Uma fileira de pílulas com chave liga/desliga:**
   - "Só instalados", "Mostrar ocultos", "Precisa confirmar" e "Já jogado".
   - A faixa de tempo jogado e a de ano ficam em "Mais filtros".
5. **Contagem centrada** ("12 jogos"), com número animado.
6. **Botão "Salvar como lista"** ao lado da contagem.
7. **Grade de capas** com a morfose da Parte A.

### Listas na Biblioteca
- O cabeçalho ganha um **dropdown "Listas"**. Cada lista tem um **+** ao lado.
- **Clicar no +** inclui a lista no que a Biblioteca mostra; **clicar de novo** tira.
- **Várias listas marcadas** se somam (o jogo aparece se estiver em qualquer uma delas).
- **Nenhuma marcada** mostra a biblioteca inteira.
- **As marcadas ficam salvas** (configuração `ui.library_lists`) e são a tela inicial da
  Biblioteca.
- **Título:** o cabeçalho mostra os nomes das listas marcadas ("JRPGs de PS1 + Recomps ·
  18 jogos"). Os filtros rápidos continuam valendo por cima.

### Plataforma automática dos recomps de PS1
1. **Marca do recomp:** ao importar ou adicionar o jogo, o core procura um `recomp.json` ao lado
   do executável ou na pasta acima, com `{"platform": "PS1", "original": "Breath of Fire
   IV"}`.
   - A plataforma dele vira a de origem.
   - O `original` serve de nome na busca de metadados.
   - Os recomps passam a gravar esse arquivo: anotar no `GUIA_RECOMP_PS1.md` (seção do
     launcher) e no pacote de cada recomp.
2. **Sem a marca:** jogo manual cujo nome ou pasta tem "Recomp" usa a plataforma do **primeiro
   lançamento** no IGDB (`release_dates.platform` mais antigo), não "PC".
3. **A edição manual** da plataforma vence as duas regras acima.
4. **Testes:** core com uma pasta temporária com o `recomp.json`, outra sem ele, e a edição
   que vence.
