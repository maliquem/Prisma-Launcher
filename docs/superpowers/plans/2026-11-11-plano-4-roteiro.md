# Plano 4: roteiro manual da interface desktop

Data: 2026-11-14. Launcher na branch `plano-4-interface`, último commit de código 3a94bb0.

Antes de abrir o app: copiar `%APPDATA%\Prisma Launcher` inteiro para uma pasta de backup. O núcleo não tem
variável para trocar a pasta de dados e o escopo de assets é fixo, então o roteiro roda sobre a pasta real.
Depois, `npm run tauri dev`.

Na primeira rodada o `library.db` apareceu corrompido depois de duas execuções em modo dev (páginas com
referência dupla em `games`, `achievements` e `screenshots`), sem erro no log. Causa achada em 2026-11-28 (`-wal` de
outro banco ao lado do `.db`): spec do Plano 9, seção "Causa achada". O
backup aprovado foi restaurado, e a cópia ruim ficou em `library.db.corrompido`. Desde 8e458ec, um banco
corrompido sai da frente junto com `-wal` e `-shm` e a biblioteca é montada de novo. Por isso o backup
continua obrigatório.

## Checagens

Rodada 1 e 2 foram feitas pela usuária na janela nativa. Os itens 5, 8 e 12 foram conferidos em 2026-11-14 só
pelo código e pelos testes automáticos. Ainda falta ela olhar na janela.

| # | Checagem | Resultado |
|---|---|---|
| 1 | Abre na Grade com capas, sem tela de exemplo | ✅ rodada 1 |
| 2 | Alterna Grade e Detalhe, e a escolha volta ao reabrir | ✅ rodada 1 |
| 3 | Busca, filtros e ordem | ✅ rodada 1 |
| 4 | Página de um jogo Steam com conquistas e capturas | ❌ rodada 2: imagens não carregam (herói de ELDEN RING mostra a capa gerada "ER", 8 capturas em branco) e a seção de conquistas sumiu. A rodada 1 trocou o escopo de assets de `$LOCALAPPDATA` para `$LOCALDATA`, que não resolveu. Refazer depois do item A abaixo |
| 5 | Jogar abre o jogo, a janela vai para a bandeja, e a sessão aparece ao fechar o jogo | código ✅, olho pendente. `launch_game` esconde a janela e marca a volta (`tray::hide_for_launch`), salvo se `tray.on_launch` for diferente de `true`. No fim da sessão, `SessionEnded` traz a janela de volta só se foi o lançamento que a escondeu (`spawn_return_on_session_end`, testes `return_mark_is_consumed_once` e `manual_show_or_hide_clears_the_mark`). O front invalida a lista e a página do jogo no `sessionEnded`. O tracker tem testes de início e fim de sessão. Se o jogo não abrir, `LaunchTimedOut` traz a janela de volta e mostra um aviso (teste em `Shell.test.tsx`) |
| 6 | Cor do jogo em três jogos: 3 cores, 2 e nenhuma | parcial: a paleta aceita 1 cor desde a rodada 1 (a principal vem da arte, o resto da paleta da usuária). ELDEN RING ficou dourado. Falta ver um jogo com 3 cores e um sem cor |
| 7 | Tema claro, escuro e sistema | ✅ rodada 1 |
| 8 | Edição de nome e volta ao importado | código ✅, olho pendente. O diálogo de edição tem o botão "usar o nome original", que remove o override de nome uma vez só e mostra o nome importado. Ele só aparece quando há override. Testes em `Edit.test.tsx` |
| 9 | Fila de "precisa confirmar" | não testável: fila vazia na biblioteca dela |
| 10 | Jogo manual | ✅ rodada 1 |
| 11 | Prisma conectado: barra, convite e replay | ✅ rodada 1 (abre a página do Prisma, conforme a spec) |
| 12 | Prisma fechado: barra some e o rodapé mostra desconectado | código ✅, olho pendente. O núcleo emite `PrismaChanged` quando o estado muda, e o front recarrega o status. A barra do Prisma não aparece sem conexão (teste em `GamePage.test.tsx`). O rodapé mostra "DESCONECTADO" em texto apagado (teste em `Shell.test.tsx`) |

Testes em 2026-11-14, depois de 3a94bb0: `cargo test -j 2` no workspace inteiro com 314 aprovados e 1
ignorado, `npx vitest run` com 227 aprovados em 25 arquivos, e `npm run build` sem erro.

## A. Arte por provedor (`art_attempts`)

A biblioteca dela tem 77 jogos sem ícone. A atualização da biblioteca chama `backfill_art` depois de
`process_metadata`. Para cada jogo e cada tipo de arte que falta (capa, fundo, logo, ícone), ele pergunta
os provedores na ordem `steam_local`, `steamgriddb` e `igdb`. Cada provedor é perguntado uma vez por jogo e
por tipo. A pergunta fica anotada em `art_attempts (game_id, kind, provider, tried_at)` (migração V5), e o
que um provedor não tem passa para o próximo. Falha passageira (rede, 5xx, limite, chave ausente) não
anota nada, e aquele provedor é perguntado de novo na próxima atualização. O IGDB só dá capa e fundo. Ícone
vem do `steam_local` ou da SteamGridDB.

1. Com o backup feito, abrir `library.db` numa ferramenta SQLite só de leitura e contar os jogos sem ícone:
   `SELECT COUNT(*) FROM games g WHERE NOT EXISTS (SELECT 1 FROM media m WHERE m.game_id = g.id AND m.kind = 'icon');`
   O esperado é 77.
2. A chave da SteamGridDB deve estar salva em Configurações → Chaves. Quem digita a chave é a usuária.
3. Abrir o app e clicar em Atualizar biblioteca. No log deve aparecer `artes completadas: N`.
4. Contar de novo. O esperado é que o número caia perto de zero. O que sobrar deve ter linha em
   `art_attempts` para `steam_local` e para `steamgriddb` no tipo `icon`:
   `SELECT game_id, provider FROM art_attempts WHERE kind = 'icon' ORDER BY game_id;`
5. Clicar em Atualizar de novo. Nenhum provedor deve ser perguntado outra vez pelos mesmos jogos e tipos, e
   o log não deve repetir `artes completadas`.
6. Na Grade e no Detalhe, os ícones novos devem aparecer na lista e na barra de "continuar".

Se sobrar muito no passo 4, olhar no log as linhas `arte: <provedor> falhou no jogo`. Elas indicam falha
passageira, que não foi anotada e será tentada de novo.

## B. Ícones de conquista que dão 404

79 ícones de conquista dão 404 no CDN da Steam. `download_achievement_icons` lista em `missing_icons` os
itens com URL e sem arquivo, tenta baixar, e no erro só registra no log `falha ao baixar ícone de
conquista` e segue. Não há marca de tentativa. Assim, os mesmos 79 são pedidos de novo a cada atualização
de conquistas, o que gasta rede e enche o log.

1. Contar os que faltam:
   `SELECT SUM(icon_url IS NOT NULL AND icon_path IS NULL) + SUM(icon_locked_url IS NOT NULL AND icon_locked_path IS NULL) FROM achievements;`
   Cada conquista tem dois ícones (liberado e bloqueado), e a conta é por ícone.
2. Atualizar conquistas duas vezes e contar as linhas `falha ao baixar ícone de conquista` no log de cada
   passada. Antes da correção o número se repetia, perto de 79; agora a segunda passada não pede de novo
   os que deram 404. `SELECT COUNT(*) FROM ach_icon_failures;` mostra quantos foram guardados.
3. Na página do jogo, uma conquista sem ícone deve mostrar o espaço vazio sem quebrar a grade.

Corrigido: a migração V6 cria `ach_icon_failures` (url, failed_at). Um 404 ou 410 grava a URL ali e
`missing_icons` deixa de listá-la. Se a Steam trocar a URL do ícone, ele volta para a fila. Erro de rede,
429 e 5xx não são guardados e tentam de novo na próxima atualização.

## Fica para depois

- Olhar na janela os itens 5, 8 e 12. Para o 5, abrir um jogo pelo launcher e fechar o jogo.
- Item 4: descobrir por que as imagens não carregam pelo protocolo de assets mesmo com `$LOCALDATA`, e
  por que a seção de conquistas sumiu depois da restauração do banco (talvez só falte atualizar as
  conquistas).
- Item 6: um jogo com 3 cores e um sem cor.
- O rodapé mostrava METADADOS 78/84 na rodada 2. Ver se o item A fecha a diferença.
- A corrupção do `library.db` na rodada 1, com causa desconhecida.
- Logo da SteamGridDB: Plano 5.
