# Plano 17 · Backloggd: registrar o jogo na conta (spec)

Data: 2026-11-21. Segunda parte do Plano 17, ao lado do How Long to Beat
(`2026-11-21-plano-17-hltb-design.md`). Pedida pela usuária; método igual ao do HLTB.

## O que é

Integração **opcional, desligada por padrão**. Ligada e com a conta ligada, o Prisma registra no Backloggd da pessoa:

- **Jogando** quando uma sessão começa (o jogo vai para "Playing", se ainda não estiver);
- **Jogado/zerado** quando a pessoa marca na página do jogo (decisão de tela dela; ver "Em aberto");
- nada de nota nem review: isso é da pessoa.

Sem a integração ligada nada muda: nenhuma chamada de rede, nenhuma tabela escrita.

## Decisão dela e riscos (registrados)

- Em 2026-11-21 ela foi avisada dos riscos abaixo e decidiu seguir ("Pode fazer, mas deixe um aviso dos riscos no
  launcher"). O aviso vai nas Configurações, na primeira vez que liga e nos dois manuais.
- **robots.txt** (`User-agent: *`) proíbe `/api/*` ("Internal API use"), `/logs/*`, `/u/*/logs/*`, `/u/*/games/*`,
  `/u/*/plays/*`, `/games/*/*/`, `/lists/*`; bloqueia ClaudeBot/anthropic-ai por inteiro. O envio usa justamente
  caminhos desse tipo.
- **Termos** (04/04/2023): "acessar o site pela interface que oferecemos"; a conta pode ser encerrada se violar;
  vedado "game the Website's mechanics" e várias contas. Sem menção a raspagem/bot/API pública.
- Sem API oficial; o site é Rails + Turbo, com token CSRF (`csrf-token`) em cada página.
- Texto do aviso (PT): "O Backloggd não tem API e o robots.txt dele proíbe acesso automático às páginas de registro.
  O Prisma imita o que o site faz com o seu login; o Backloggd pode encerrar a sua conta e o envio pode parar de
  funcionar quando o site mudar. Use por sua conta e risco."

## Achar o jogo

- O Backloggd usa o **slug do IGDB** no endereço: `https://www.backloggd.com/games/<slug>/` (conferido:
  `hades--1` abre "Hades (2020)", `hades` abre "Hades (1995)"; a página tem o id interno do Backloggd em
  `#game-page-meta[data-game-id]` e a capa vem de `images.igdb.com`).
- O launcher guarda o **id** do IGDB, não o slug. Passo: id do IGDB → slug pela API do IGDB
  (`fields slug; where id = N;`, com as chaves IGDB que ela já tem no cofre), guardado por jogo.
  Sem chave do IGDB ou sem id, o jogo não é enviado (sem adivinhar por nome).
- Conferir antes de registrar: `GET /games/<slug>/` responde 200 e o `data-name` bate com o nome guardado. Senão,
  "sem correspondência", lembrado por 30 dias, como no HLTB.

## Login

- Não vi captcha nem Cloudflare na página de login. Mesmo assim o Prisma **não digita senha**: a pessoa entra numa
  janela do launcher (a mesma ideia do HLTB), o Prisma lê só o cookie de sessão (`_backloggd_session` ou o que o
  Rails usar; confirmar com a conta dela) e guarda no cofre do Windows (`backloggd.session`). Só os cookies de
  sessão, para caber no cofre (limite ~1280 caracteres).
- Sessão vencida (redireciona para `/users/sign_in`): estado `sign_in`, mesmo tratamento do HLTB.

## Como registrar (descoberto em 2026-11-21, lendo o JS público do site com ela logada; nada foi enviado)

Todos os pedidos levam o cookie de sessão dela e o cabeçalho `X-CSRF-Token` (valor de `meta[name=csrf-token]` da
página do jogo). O id interno do jogo vem de `#game-page-meta[data-game-id]` (Hades: `113112`).

- **Estado atual:** `POST /api/user/games/logs` com `ids=[<game_id>]` devolve, por jogo, `is_play`, `is_playing`,
  `is_backlog`, `is_wishlist`, `game_log_id`, `status_title`. Sempre ler antes de escrever.
- **Jogando:** `POST /log/` com `type=playing&game_id=<id>`. É um **liga/desliga**: se já está "playing", desliga.
  Por isso só envia quando `is_playing` é falso.
- **Jogado/zerado:** `POST /log/` com `type=play&game_id=<id>` marca como jogado (só se `is_play` falso); depois
  `PATCH /log/status/` com `game_id=<id>&status_id=<n>`: 5 Played, 0 Completed, 3 Retired, 4 Shelved, 2 Abandoned.
- **Tempo:** NÃO entra na primeira versão. O site salva o tempo pelo editor completo (`POST /native/log/<id>` com
  `playthroughs`, `dates`, `log`, vários `deleted_*`), um corpo grande que depende do estado da conta; sem a conta
  para testar, errar aqui pode apagar registros dela. Fica como evolução, só depois de verificado.
- O cookie de sessão é HttpOnly (não aparece em `document.cookie`): o Prisma lê pela janela de login do launcher.
- Corpo e respostas acima vêm do código do site, **não verificados com um envio real**. O primeiro envio de verdade
  só com o OK dela naquele momento.

## Reuso do HLTB

Mesma estrutura, outro módulo: `crates/launcher-core/src/backloggd/` (`mod`, `store`, `work`, `glue`, `tests`),
fila com a mesma espera crescente, estados `ok`/`sign_in`/`site_changed`, travas de envio simultâneo e as correções
da revisão do HLTB (ver `plano-17-revisao-e-backloggd.md`). Só vale a pena extrair o que for idêntico (fila,
espera) quando a segunda cópia existir; não antes.

## Em aberto (decisões de tela dela)

- Onde aparece na página do jogo (um botão "Backloggd" que abre a página do jogo, mais o estado "Registrado"?).
- Quando marcar "zerado": por botão na página do jogo, ou nunca automático (só "jogando").
- Configurações › Integrações: grupo "Backloggd" ao lado do HLTB, com o aviso de risco.

## Testes (sem rede)

Páginas do Backloggd gravadas como fixtures (jogo, login), `wiremock`; slug do IGDB; "sem correspondência";
fila e espera; `sign_in`; integração desligada não escreve nada.
