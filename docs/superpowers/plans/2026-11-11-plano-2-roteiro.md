# Plano 2: roteiro manual da ponte com o Prisma

Data: 2026-11-11. Launcher na branch `plano-2-ponte`. O Prisma usado foi o build de desenvolvimento da
worktree `K:\src\Prisma-link`, branch `prisma-link`, com o mutex `Local\PrismaAppDev`. Ele rodou ao lado do
Prisma instalado, que ficou intocado.

Para os testes diretos no pipe usei uma sonda temporária (`crates/prisma-link/examples/sonda.rs`, não
commitada). Ela conecta pelo `Client`, mostra as capacidades e envia os pedidos um a um.

| # | Checagem | Resultado |
|---|---|---|
| 1 | Sonda sem nenhum Prisma de desenvolvimento aberto | ✅ Falha de conexão com erro 2, como esperado |
| 2 | Handshake com o Prisma sem elevação | ✅ 20 ms. Capacidades: `game_events`, `page.meter`, `page.share`, `save_replay`, `share_invite`. Sem `page.game_profile`, como previsto |
| 3 | `OpenPage{game_profile}` sem a capacidade | ✅ Ignorado sem erro |
| 4 | `OpenPage{meter}` | ✅ O Prisma veio para a frente (virou o processo em primeiro plano). A página aberta não foi conferida na tela |
| 5 | `SaveReplay` sem jogo aberto | ✅ Enviado sem erro. O aviso do Prisma não foi conferido na tela |
| 6 | `ShareInvite` | ✅ Código e link chegaram em 8,3 s, depois da publicação. Isso ligou o Compartilhar tela do Prisma de desenvolvimento |
| 7 | Launcher (`npm run tauri dev`) com o Prisma aberto | ✅ Registro "conectado ao Prisma" com as mesmas capacidades |
| 8 | Prisma fechado à força | ✅ O launcher registrou "conexão com o Prisma encerrada" 7,8 s depois |
| 9 | Prisma reaberto | ✅ O launcher reconectou sozinho 10 s depois, no ciclo normal de tentativa |
| 10 | Prisma aberto como administrador, launcher sem elevação | ✅ Conectou 10 s depois de abrir. O rótulo de integridade do pipe deixa um processo comum falar com um Prisma elevado |

## Fica para o Plano 3 (interface)

Estes itens não foram verificados e precisam da tela do launcher:

- Abrir um jogo de verdade pelo launcher e ver o Prisma entrar no modo jogo: plano de energia e dica de
  jogo, inclusive com stub launcher, em que o processo vivo troca de pid.
- Salvar replay com o jogo aberto e conferir o mp4.
- Conferir na tela a página do medidor, o aviso de replay e o aviso de convite criado pelo launcher.
- `prisma_learn_more` com o Prisma não instalado.
