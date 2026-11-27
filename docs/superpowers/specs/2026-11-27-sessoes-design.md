# Sessões de jogo: histórico, AFK, gráficos e CSV

Pedido dela (2026-11-27): registrar todas as sessões (data, início, fim, horas), detectar AFK com opção
configurável, botão de gráfico na página do jogo (janela e tela cheia), exportar CSV (por jogo e de todos em
Configurações) e uma aba nova só de sessões, geral e por jogo, com os períodos semana, mês, 3 meses, 6 meses, 1 ano,
tudo e personalizado. Ela aprovou o mock e **todas** as sugestões (1 a 10) em 2026-11-27.

Mock aprovado: `docs/superpowers/specs/assets/2026-11-27-sessoes-mock.html` (abas 1 a 6). Vale o guia
`docs/design/GUIA_DESIGN.md`; ao terminar, ganha a seção 2.16 do guia.

## 1. O que já existe (não refazer)

- `play_sessions` (`library/migrations.rs` V1): uma linha por sessão com `started_at`, `last_seen_at`, `ended_at`.
  `SessionInfo` e `Sessions` em `library/sessions.rs`. O tempo de uma sessão é `last_seen_at - started_at`.
- Tracker (`launch/tracker.rs`): olha o processo a cada 2 s, `touch` a cada 60 s, fecha 5 s depois de o processo
  sumir; `close_all` ao sair e `Sessions::recover` ao abrir fecham as que ficaram abertas.
- Tempo total do jogo: `games.rs` (`SELECT`), o maior entre a Steam e a soma das sessões; os ajustes à mão
  `stats.playtime` e `stats.sessions` (`edit/mod.rs`) somam as sessões depois do `since`.
- Janela: seção "01 Sessões" com 30 barras (`desktop/game/SessionsChart.tsx`, `sessions.ts`), `StatBlocks`,
  `BandStats`. TV: `BandStats` e a contagem de sessões em `tv/screens/GamePage.tsx`.
- Entrada do jogador: `GetLastInputInfo` (`src-tauri/src/social.rs`, `idle_secs`, o "Ausente" do Social);
  XInput lido a cada ~16 ms (`sys/guide.rs`, `watch_xinput`); controles Sony por HID (`sys/sony_pads.rs`,
  `on_change`); janela em foco (`sys/game_window.rs`, `foreground_pid`).
- Não existe: CSV, página de estatísticas, edição de sessão, AFK.

## 2. Dados

Migração nova (V18):

- `play_sessions` ganha `afk_secs INTEGER NOT NULL DEFAULT 0` (soma dos trechos fechados, para os totais não
  precisarem de subconsulta), `note TEXT`, `manual INTEGER NOT NULL DEFAULT 0`.
- Tabela `play_afk (id, session_id REFERENCES play_sessions ON DELETE CASCADE, started_at, ended_at)`;
  `ended_at` nulo = trecho aberto. Índice por `session_id`.
- Configurações (`Settings`, chave/valor): `sessions.afk` (`on`/`off`, padrão `on`), `sessions.afk_minutes`
  (5, 10, 15, 30; padrão 10), `sessions.afk_mode` (`discount`/`apart`; padrão `discount`), `sessions.afk_background`
  (`on`/`off`; padrão `off`), `sessions.goal_week_secs` (vazio = sem meta).
- **Descontar**: com `afk_mode = discount`, todo tempo jogado (total do jogo, ordenação, faixa, TV, gráficos, CSV
  "jogado") é `last_seen_at - started_at - afk_secs`. A troca de modo vale para o passado também (nada se perde).
  O SQL de `games.rs` lê o modo na tabela de configurações, para não mudar assinaturas.
- Sessões antigas não têm AFK (ficam com 0). Nada que existe muda de valor com o modo "à parte".

## 3. Detecção de AFK

- `launcher-core` ganha um instante global "última entrada" (`sys/input.rs`): `note_input()` e
  `idle_secs(now)` = o menor entre o `GetLastInputInfo` (teclado e mouse) e o último aviso de controle. O `PAD_AT`
  e o `idle_secs` do Social passam a usar esse módulo (uma fonte só).
- Avisam `note_input()`: o laço do XInput quando o `dwPacketNumber` de um controle muda; o `on_change` dos
  controles Sony; o comando `social_input_activity` da tela cheia (como hoje).
- Tracker, a cada tick com sessão aberta e `sessions.afk = on`:
  - `idle >= limite` e sem trecho aberto → abre trecho em `agora - idle` (o AFK começa na última entrada);
  - trecho aberto e `idle < limite` → fecha em `agora - idle` (a hora em que a pessoa mexeu) e soma em `afk_secs`;
  - com `sessions.afk_background = on`, jogo fora da frente (`foreground_pid` não é do jogo) conta como sem
    entrada;
  - sessão fecha com trecho aberto → o trecho fecha no fim da sessão; `recover` fecha trechos abertos no
    `last_seen_at` da sessão.
- A regra vira uma função pura (`afk_step(aberto, idle, limite, agora) -> Ação`) com testes; o tracker só aplica.
- Limite conhecido: controle em DirectInput puro (volantes, alguns 8BitDo) não é visto. A dica da opção diz para
  desligar o AFK nesse caso.

## 4. Comandos (Tauri)

- `sessions_list(from, to, game_id?)` → sessões com `id, gameId, startedAt, endedAt, seconds, afkSecs, note,
  manual, afk: [[início, fim]]`. "Tudo" passa `from = 0`. Volume pequeno (milhares de linhas): a agregação é no front.
- `session_add(game_id, started_at, ended_at, note)` (manual), `session_edit(id, started_at, ended_at, note)`,
  `session_delete(id)`. Validação no Rust: fim depois do início, sem sobrepor outra sessão do mesmo jogo, não no
  futuro; erro com código para `errorText()`.
- `session_events(game_id, from, to)` → capturas do jogador (`taken_at`) e conquistas (`unlocked_at`) no intervalo,
  para a linha do tempo (sugestão 9).
- `save_csv(path?, name, contents)` → grava o texto. Com `path` (vindo do diálogo de salvar do plugin-dialog), só
  aceita extensão `.csv`; sem `path` (TV), grava em `Documentos\Prisma Launcher\<name>` e devolve o caminho.
- Eventos: `session-changed` quando uma sessão abre, fecha, ganha AFK ou é editada (o front invalida a consulta).

## 5. Front: peças comuns (`src/data/sessions.ts`, testadas com vitest)

- `buckets(período, hoje)`: Semana e Mês em dias, 3 e 6 meses em semanas, 1 ano em meses, Tudo em meses (anos se
  passar de 36 meses), Personalizado pelo tamanho (≤ 31 dias: dias; ≤ 26 semanas: semanas; senão meses). Fuso
  local (as sessões vêm em segundos UTC).
- `played(s, modo)`, totais, média, dias jogados, ausente; ranking por jogo.
- Sugestões: `streak` (atual e recorde; dia conta se tiver sessão começando nele), `records` (sessão mais longa,
  dia com mais horas, mês mais jogado), `heatmap` (7 × 24, minutos por hora local), `weekGoal`, `yearReview`.
- `toCsv(sessões, jogos)`: `;`, UTF-8 com BOM, cabeçalho
  `jogo;plataforma;data;inicio;fim;duracao_min;ausente_min;jogado_min;manual;nota` (EN: `game;platform;date;start;
  end;duration_min;afk_min;played_min;manual;note`), data ISO local, minutos inteiros, aspas quando o texto tem `;`,
  aspas ou quebra.
- Nome do arquivo: `<nome-do-jogo>-sessoes.csv`, `sessoes-<período>.csv`, `sessoes-prisma-<AAAA-MM-DD>.csv`.

## 6. Janela

- **Página do jogo** (mock aba 1): a seção "01 Sessões" aparece sempre que o jogo tem alguma sessão (vazio do mês:
  "Nenhuma sessão nos últimos 30 dias"), com **Ver sessões** (`Button outline sm`) no título; o "Tempo total" da
  faixa também abre. Diálogo em `DialogFrame` (980 px): período (`Segmented`), números, gráfico, lista e linha do
  tempo da sessão escolhida; rodapé "Abrir na aba Sessões" (ghost), Fechar (outline), **Exportar CSV** (solid).
  O conteúdo é a mesma peça `SessionsView` da aba, com o jogo fixo.
- **Aba Sessões** (aba 3): item no menu de cima depois de Conquistas (`ShellPage = "sessions"`, ícone de barras).
  Mestre-detalhe: coluna de 280 px com busca, "Todos os jogos", "Jogados no período" (tempo e barrinha na cor do
  jogo) e "Sem sessões no período"; à direita título, período, números, gráfico (em Todos, barras empilhadas com a
  cor de cada jogo, `palette` da arte; sem cor, `--text-2`), "Por jogo" (só em Todos), lista e linha do tempo.
  **Exportar CSV** (solid) exporta o filtro atual. Personalizado mostra dois campos de data.
- **Sugestões na aba** (aba 3): sequência, recordes, meta da semana (anel `ProgressRing`; "Definir meta" quando
  vazia) e mapa de calor, num bloco abaixo da lista em Todos e no jogo.
- **Linha do tempo** (aba 5): barra secundária, ausente listrado na terciária com hora e duração; capturas e
  conquistas como marcas acima (A/clique abre a captura ou a conquista); sessão aberta termina em "agora". Leitor de
  tela recebe a lista dos trechos.
- **Lista**: com "Descontar", a coluna AFK mostra `(−19 min)` e "Jogado" já vem descontado; com "À parte", "Jogado"
  é o tempo de relógio e AFK aparece cheio. Sessão manual leva o rótulo mono "MANUAL".
- **Editar, apagar, nota, sessão à mão** (abas 5 e 6): "Adicionar sessão" (outline) no título da lista de um jogo;
  "Editar sessão" e "Apagar" na sessão escolhida. Diálogo de 460 px com Data, Início, Fim e Nota; erro embaixo do
  campo (`aria-invalid`), Apagar confirma com `useConfirm`. Nota aparece embaixo da linha do tempo.
- **HLTB** (aba 6): na visão de um jogo com tempos do HowLongToBeat, o número "Principal (HLTB) 62%" com "de 38 h ·
  faltam ~14 h" (usa o tempo jogado no modo atual). Sem HLTB, some.
- **Retrospectiva** (aba 6): botão ghost "Retrospectiva <ano>" no título de Todos os jogos (ano atual; anos
  anteriores quando houver sessões neles). Página que rola dentro da aba: total do ano em Sora 200 96 px, frase com
  sessões, jogos, dias, mês e hora; os 5 mais jogados com a arte; recordes (sessão mais longa, maior sequência,
  conquistas do ano, jogos novos, ausente). "← Sessões" volta.
- **Configurações** (aba 4): grupo **Sessões de jogo** em 03 Biblioteca: `Check` AFK; `sub` limite (`Segmented`),
  modo (`Segmented` Descontar / Mostrar à parte), fora da frente (`Check`); linha **Exportar sessões de todos os
  jogos** com "Exportar CSV…" (outline). As `sub` apagam com o AFK desligado.

## 7. Tela cheia / TV (aba 2)

- Página do jogo: bloco **Sessões** na fileira (tempo total, "N sessões · A para ver", minibarras de 30 dias); A
  abre a tela Sessões já no jogo; B volta ao bloco.
- Seção nova **Sessões** no topo, entre Conquistas e Capturas (`SECTIONS`). Coluna de jogos (78 px por linha,
  "Todos os jogos" primeiro), título Sora 200 72 px, pílulas de período focáveis, números, gráfico e as últimas
  sessões com a minilinha do tempo. Dicas: Y Período, A Ver sessão, X Exportar CSV, B Voltar.
- X exporta para Documentos\Prisma Launcher e mostra o aviso com o caminho. Personalizado abre a gaveta direita com
  duas datas em ciclo ‹ 01 set 2026 ›. A na sessão abre a linha do tempo grande. Retrospectiva: linha "Retrospectiva
  <ano>" na coluna, página que rola com o direcional.
- Configurações da TV: as quatro opções como `OptionRow` em Biblioteca, e "Exportar sessões de todos os jogos"
  (grava em Documentos, com aviso). Editar, apagar e sessão à mão ficam só na janela.

## 8. Movimento, textos, manuais

- Barras crescem de baixo, escalonadas (`--duration-stagger`, máx. 10); troca de período refaz em
  `--duration-fast`; Retrospectiva entra com 8 px + 3 px de desfoque escalonado; tudo parado com movimento reduzido.
- Chaves novas em `pt-BR.json` e `en.json`; datas, horas e números por `Intl`.
- Manuais `docs/guide/GUIA.md` e `GUIDE.md`: seção nova "Sessões" (aba, diálogo, AFK, CSV, retrospectiva).

## 9. Fora

- Importar sessões antigas da Steam (a Steam só dá o total).
- Editar e apagar sessões na TV.
- Ver o AFK de controle DirectInput.
