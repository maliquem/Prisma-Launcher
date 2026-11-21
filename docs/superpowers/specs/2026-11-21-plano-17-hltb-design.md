# Plano 17 · How Long to Beat (2026-11-21)

Integração opcional, **desligada por padrão**: mostra a duração estimada e a porcentagem da campanha na página do
jogo e, com a conta ligada, envia cada sessão que o launcher já mede para o perfil da usuária no HLTB.

## Decisões da usuária (2026-11-21)

- **Leitura e envio automáticos**, embora o HLTB não tenha API oficial (ver "Riscos"). Alternativa recusada: IGDB
  para as durações + envio assistido.
- **Bloco novo** na linha de números da página do jogo (não seção própria nem linha no painel de dados).
- **Ligar em Configurações › Integrações** e **também mostrar na TV**.
- Quando o site mudar: a spec decide (abaixo).

## Como o site funciona hoje (conferido no navegador do app em 2026-11-21)

O HLTB pertence à Ziff Davis. O `robots.txt` diz `Disallow: /api` e proíbe acesso automatizado sem permissão
escrita; a usuária sabe e decidiu seguir. O launcher faz o mínimo: poucas requisições, espaçadas, só quando a
integração está ligada, e nunca tenta passar por hCaptcha.

| Uso | Chamada | Observações |
|---|---|---|
| Token de busca | `GET /api/search/site/init?t=<ms>` | `{"token": "..."}`; o token vale para o IP e o User-Agent. |
| Busca | `POST /api/search/site`, header `x-auth-token`, JSON `{searchType:"games", searchTerms:[palavras], searchPage:1, size:20, searchOptions:{games:{userId:0, platform:"", sortCategory:"popular", rangeCategory:"main", rangeTime:{min:null,max:null}, gameplay:{perspective:"", flow:"", genre:"", difficulty:""}, rangeYear:{min:"",max:""}, modifier:""}, users:{sortCategory:"postcount"}, lists:{sortCategory:"follows"}, filter:"", sort:0, randomizer:0}, useCache:true}` | `403` = token vencido (pega outro e repete uma vez); `429` = muitas buscas. Resposta em `data[]`: `game_id`, `game_name`, `game_alias`, `comp_main`, `comp_plus`, `comp_100`, `comp_all` (**segundos**; 0 = sem dado), `release_world`. Fixture gravada: `crates/launcher-core/src/metadata/fixtures/hltb_search.json`. |
| Login | `POST /api/login` `{user_name, password, token}` | `token` é um **hCaptcha**: o launcher não loga sozinho (ver Conta). |
| Sessão | cookie de sessão do site | `GET /api/user` → 401 sem login; com login, `data[0].user_id` e `user_name`. |
| Entrada do jogo na lista | `GET /api/game/<id>/user/<uid>/gameGather`, `POST .../actionAdd` | Cria a entrada do jogo no perfil. |
| Tempo jogado ("progresso") | `POST /api/submit` com o formulário de edição (`userId`, `gameId`, `title`, `general.progress {hours, minutes, seconds}`, `platform`, `storefront`, listas…) | O mesmo formulário do "Progress Timer" do site. O corpo exato é lido do próprio site (`GET /_next/data/<build>/game/<id>/edit/<usuária>.json`) e devolvido com `general.progress` somado. `actionAdd` e `submit` levam `Origin: https://howlongtobeat.com` e `Referer` (`/game/<id>`, `/submit/edit/<id>`), como o site e o plugin do Playnite. Sucesso = JSON sem `error`/`errors`. |

## Conta (login)

A usuária entra numa **janela do próprio launcher** que abre `howlongtobeat.com/login`; ela digita usuário, senha e
resolve o hCaptcha lá. O launcher nunca vê a senha: ao chegar em `/user/<nome>`, lê o cookie de sessão da janela e o
guarda no **cofre do Windows** (`hltb.session`; o nome da conta vai em `settings`, `hltb.user_name`). Guarda primeiro
só os cookies `hltb*` (o cofre aceita ~1280 caracteres) e, se o site não reconhecer, todos; só depois de `/api/user`
confirmar a conta. Falha volta à tela como erro. "Sair" apaga o cofre e mantém a fila. Sessão vencida (401) → estado "Entre de novo", fila parada, nada se perde.

## Dados

Tabelas próprias, criadas no uso (`CREATE TABLE IF NOT EXISTS`), sem migração numerada, para não colidir com os
planos 15, 16 e 18 que também mexem no esquema:

- `hltb_games(game_id PK, hltb_id, name, main, plus, full, all_styles, fetched_at)`: tempos em segundos. Só entra
  com correspondência **segura** (`matching::decide` = `Apply`, ou um único nome idêntico); sem ela fica a linha com
  `hltb_id = 0` (o jogo fica sem bloco, nada é enviado e a busca só se repete depois de 30 dias).
- `hltb_queue(session_id PK, game_id, seconds, tries, next_try, target)`: sessões a enviar. `target` é o total que o
  perfil teria depois de um envio cuja resposta não deu para entender; a próxima tentativa lê o perfil e, se ele já
  tem esse total (folga de 59 s), dá as sessões por enviadas em vez de somar de novo.
- O estado (`ok`, `sign_in`, `site_changed`) fica em `settings` (`hltb.state`, `hltb.state_at`), não na fila.

Atualização dos tempos: ao abrir a página do jogo (janela ou TV), se a linha não existe ou passaram 30 dias. Sem
varredura da biblioteca toda: cada jogo é buscado só quando a pessoa o abre.

## Envio das sessões

1. O evento `SessionEnded` (já existente) grava a sessão na fila na hora, só no banco (vale também quando o launcher
   fecha as sessões abertas ao sair), se a integração está ligada, há conta e a sessão tem ≥ 60 s.
2. O trabalhador envia um jogo por vez, um envio por vez no processo (fim de sessão, envio de hora em hora, botões
   e login nunca mandam a mesma sessão duas vezes). Busca o jogo no site (cópia de 30 dias); sem correspondência
   segura as sessões são descartadas; sem rede, esperam. Lê o formulário de edição do jogo (cria a entrada com `actionAdd` se não
   existir), soma os segundos em `general.progress`, `POST /api/submit`. Sucesso → remove da fila.
3. Falha de rede ou 5xx/429 → tenta de novo com espera crescente (1 min, 5 min, 30 min, 3 h; depois a cada 6 h).
   401 → "Entre de novo". Resposta que não bate com o esperado (campo faltando, `error` no corpo) → **"site mudou"**.
4. O launcher soma sessões do mesmo jogo na fila antes de enviar (menos requisições).

## Quando a página mudar

Toda leitura passa por um parser que valida os campos obrigatórios; falha vira `SiteChanged` (nunca pânico).
Efeitos: o bloco de duração some da página do jogo (os tempos já guardados continuam aparecendo, com a data da
última atualização); a fila **para** (nada é descartado); em Integrações aparece o aviso "O How Long to Beat mudou e
o Prisma não consegue ler/enviar agora. Suas sessões continuam guardadas." com **Tentar de novo**. Uma nova tentativa
automática por dia, para voltar sozinho quando o Prisma for atualizado ou o site voltar. Desligar só para (fila e tempos ficam);
**Sair** apaga o cookie e mantém a fila (sai quando a pessoa entrar de novo); **Limpar dados do HLTB** apaga
tempos e fila.

## Interface (guia `docs/design/GUIA_DESIGN.md`, checklist da seção 3)

- **Página do jogo (janela):** novo `Block` em `StatBlocks` (mesma linha de Total/Sessões/Média/Conquistas, que
  passa a ter cinco colunas quando o HLTB está ligado): rótulo mono "HISTÓRIA · HLTB", valor "23 h" em Sora, barra
  fina de 2px em `--primary` com a porcentagem "jogado ÷ história" (limitada a 100% na barra, o texto pode passar
  de 100%). Passar o mouse/foco mostra Extras e 100% (`Tooltip`). Clicar abre a página do jogo no HLTB. Estados:
  carregando (`Skeleton`), sem dados (some), site mudou (some, com os guardados em `--text-dim` e a data).
- **TV:** na página do jogo da tela cheia, a mesma informação como uma linha ao lado das estatísticas (texto
  "História 23 h · 76%"), sem foco próprio (só leitura).
- **Configurações › 05 Integrações**, novo grupo "How Long to Beat" (nome da marca fica em inglês), com `Row`/`Check`:
  - `Check` **Ligar o How Long to Beat** (dica: "Mostra a duração e a porcentagem da campanha. Desligado por
    padrão.").
  - `Row` **Conta** (só com ligado, `sub`): "Entrar" (abre a janela de login; `outline`; aparece também em "Entre de
    novo") / "Sair" e o nome da conta;
    dica "Com a conta, cada sessão de jogo vai para o seu perfil. Você digita o login no site, o Prisma não vê a
    senha."
  - `Row` **Estado** (só com ligado): "Tudo certo", "N sessões na fila", "Entre de novo", "O site mudou" + **Tentar
    de novo** / **Enviar agora**.
  - Aviso curto de risco abaixo do grupo: "O How Long to Beat não tem API oficial e os termos dele restringem acesso
    automático. Use por sua conta." (texto da usuária fica no manual).
- Nenhum botão `solid`; foco, rótulos e PT/EN pelas chaves do `i18n`.

## Riscos e o que ficou de fora

- Termos do site proíbem acesso automatizado; bloqueio de IP/conta é possível. Mitigação: espaçamento, só ligado,
  sem passar por captcha.
- O corpo do `/api/submit` foi lido do código do site, **não enviado de verdade** nesta sessão; a primeira sessão
  enviada precisa ser conferida pela usuária no perfil. Os testes usam respostas gravadas/montadas a partir do site.
- Fora: escolher manualmente outro jogo do HLTB quando a correspondência não é segura; importar as listas dela;
  editar notas, plataforma e conclusão.
