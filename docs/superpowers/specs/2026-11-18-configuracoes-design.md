# Configurações da janela: página única com índice (2026-11-18)

Mock: `docs/superpowers/specs/assets/2026-11-18-configuracoes-mock.html`, **aba C** (escolhida pela usuária; A e B
ficaram de fora). Vale o guia `docs/design/GUIA_DESIGN.md`.

## Problema

A página era uma coluna longa de oito seções sem índice nem busca; opções parecidas ficavam longe (animações e pasta
de capturas em Geral, relay no meio do Social) e rótulos em caixa alta pequena (10px).

## Estrutura

Uma página só, com rolagem, em duas colunas:

- **Índice fixo à esquerda** (248px, `position: sticky`): título "Configurações" em Sora 200 26px, campo de busca e a
  lista numerada das categorias (`01 Geral` …). O item da categoria visível leva `aria-current` e barra de 2px na
  primária; acompanha a rolagem.
- **Conteúdo à direita** (até 820px): as categorias em sequência, cada uma com `h2` em Sora 200 32px e o número em
  mono na primária; grupos com rótulo mono 11px em caixa alta sobre linha de 1px; linhas de opção.

### Categorias e grupos (nenhuma opção some)

| Categoria | Grupos → opções |
|---|---|
| 01 Geral | Idioma → idioma · Abrir e fechar → ao abrir o launcher, abrir com o Windows (+ escondido na bandeja), ao fechar a janela, bandeja ao iniciar o jogo · Atualizações → procurar sozinho, procurar agora · Ajuda → boas-vindas, Guia |
| 02 Aparência | Tema e cores → tema, paleta (+ três cores personalizadas), tom dos neutros · Cor do jogo → cor do jogo, colorir as barras · Movimento → animação de abertura, animações da tela cheia |
| 03 Biblioteca | Exibição → modo · Atualizar → biblioteca, conquistas · Capturas → pasta extra |
| 04 Emuladores | linha com "Gerenciar emuladores", que abre a subpágina aprovada em 2026-11-17 (igual a antes) |
| 05 Integrações | Prisma → estado e recursos (ou "Conhecer o Prisma") · Chaves de API → as seis chaves, agrupadas por serviço (SteamGridDB, IGDB, Steam, RetroAchievements) |
| 06 Social | Presença → mostrar o que estou jogando · Avisos → cinco tipos + não perturbe · Voz → microfone, saída, modo, tecla, quem fala, canto, volumes · Desligar → desligar o social |
| 07 Avançado | Scripts globais → antes de iniciar, depois de iniciar, depois de sair · Relay do Social → padrão/próprio + endereço |

Movidos: animações (Geral → Aparência), pasta de capturas (Geral → Biblioteca), Prisma + Chaves (→ Integrações),
relay (Social → Avançado). A tela cheia/TV mantém as mesmas opções e o visual atual.

### Linha de opção

- Escolha (segmentado), seleção e ação: nome (14px, `--text`) e dica (12px, `--text-dim`) à esquerda, controle à
  direita; quando o controle é largo (canto da tela, caminhos, scripts, chaves) ele desce para baixo do nome.
- Caixa de seleção: `.check` à esquerda do nome; dependente recuada 28px e apagada com `data-disabled`.
- Um `solid` por área: nenhum aqui (tudo `outline`/`ghost`); as opções gravam ao mudar, como antes.

## Busca

- Campo "Buscar" no índice; **Ctrl+F** leva a ele (fora de diálogo e fora da subpágina).
- Filtra na própria página: some a linha que não bate (nome, dica, rótulos das escolhas, grupo e categoria; sem
  acento e sem caixa); grupo e categoria sem linha visível somem também.
- Nada encontrado: "Nada encontrado para "x"." com "Limpar busca". Esc no campo limpa; com o campo vazio, Esc não
  sai da página (o foco está num campo, como antes).

## Teclado e foco

- Índice: botões numa lista; ↑/↓/Home/End andam (um só com `tabIndex=0`); Enter rola até a categoria e põe o foco no
  `h2` dela.
- Esc fora de campo volta à biblioteca (ou sai da subpágina, perguntando se houver rascunho); foco ao abrir na página.
- Alvos ≥ 24px; foco 2px na primária.

## Movimento

Rolagem do índice suave (`behavior: smooth`, `auto` com reduced motion); barra do item ativo troca de cor em
`--tx-color`; categorias entram escalonadas com o `ViewSwap` da página. Nada além dos tokens.
