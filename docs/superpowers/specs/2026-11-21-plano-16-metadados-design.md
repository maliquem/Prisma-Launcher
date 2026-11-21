# Plano 16 · Metadados: ordem global e proxy do IGDB (2026-11-21)

Decisões da usuária (2026-11-21): duas listas (texto e arte), editadas com setas subir/descer; proxy no
Cloudflare Workers (ela publica, o código e o passo a passo ficam no repositório); chaves próprias do IGDB vencem o
proxy. Telas seguem `docs/design/GUIA_DESIGN.md` (checklist da seção 3).

## 1. Ordem global de preferência

### O que muda

Hoje a ordem é fixa no código: texto `igdb > steam > gog` (`DEFAULT_TEXT_ORDER`), arte `steam_local > steamgriddb >
igdb` (`DEFAULT_ART_ORDER`), e a fila consulta os provedores na ordem de `build_providers`. A usuária só consegue
mudar por jogo (`pref.text`, `pref.art`).

Passam a existir duas configurações globais, gravadas na tabela `settings`:

| Chave | Valor | Padrão |
|---|---|---|
| `metadata.order.text` | ids separados por vírgula, `-` na frente = desligada | `igdb,steam,gog` |
| `metadata.order.art` | idem | `steam_local,steamgriddb,igdb,xbox_local` |

Exemplo: `steam,-gog,igdb`. O padrão de arte põe `xbox_local` por último para manter o comportamento de hoje (os
provedores fora da lista ficavam depois dos três). Valor ausente, vazio ou ilegível = padrão. Id desconhecido é
ignorado; id conhecido que falta na lista entra no fim, ligado (uma fonte nova não some).

### Regras

1. **Precedência por campo**: arte do usuário (`user`) > preferido do jogo (`pref.text`/`pref.art`) > ordem global >
   o resto em ordem alfabética. A nota da crítica da Steam continua vencendo a do IGDB (`field_rank`).
2. **Fonte desligada** não é consultada pela fila (`process_pending` e `backfill_art`) e o que ela traria não é
   gravado: texto se está desligada em texto, arte e capturas oficiais se está desligada em arte. O que já estava
   gravado não é apagado; fica depois das fontes ligadas, como reserva.
3. **A ordem vale em toda leitura**: `MetadataStore::text`, `source_text`, `values_by_game`, `genres_by_game`
   (texto) e `MediaStore::best` e `list_thumbs` (arte), além da ordem em que `backfill_art` pergunta às fontes.
4. Ações manuais (Escolher metadados, Baixar metadados, lista de candidatos) não são filtradas pelo "desligada": a
   usuária pediu aquela fonte.
5. Mudar a ordem não refaz buscas: só muda qual valor já gravado aparece. Ligar uma fonte que estava desligada
   devolve à fila os jogos sem metadados (`requeue_without_metadata`), como ao salvar uma chave.

### Interface (Configurações > Integrações, grupo novo "Fontes de metadados")

Dois blocos, "Texto" e "Arte", cada um uma lista numerada de fontes. Cada linha: caixa de ligar/desligar, nome
(IGDB, Steam, GOG; Steam (arquivos locais), Xbox (local), SteamGridDB) e dois botões de ícone ↑ ↓ (`aria-label`
"Subir IGDB"/"Descer IGDB"). Ao fim de cada bloco, "Restaurar ordem padrão" (`outline`). Nenhum `solid` (grava ao
mudar, como o resto da página).

- Lista com `role="list"`; os botões do topo e do fim ficam com `aria-disabled` (o foco não se perde) e depois de
  mover o foco acompanha o botão da mesma linha.
- Fonte desligada fica apagada (`data-disabled`), com o nome ainda legível (contraste AA).
- Entra na busca da página como as demais linhas (`Row`/`Opt`); a dica explica a regra 1 em uma frase.
- Não há tela nova: reaproveita `Group`, `Row`, `Button`, `.check`. Sem animação nova (reduced motion não muda).
- Tela cheia/TV: sem opção nova; a ordem vale lá porque é do núcleo.

## 2. Proxy próprio para o IGDB

### Problema

O IGDB exige uma conta de desenvolvedor na Twitch (Client ID e Secret). O proxy guarda essas credenciais e deixa
qualquer pessoa usar o IGDB sem criar conta.

### Fluxo no launcher (`Igdb`)

Ordem de decisão a cada consulta:

1. Credenciais próprias no cofre (Client ID + Secret) → como hoje: token da Twitch, cabeçalhos `Client-ID` e
   `Authorization`, API oficial.
2. Sem credenciais e com endereço de proxy → `POST {proxy}/{endpoint}` com o mesmo corpo Apicalypse, sem
   cabeçalhos de autenticação. Erros 401/429/5xx seguem o mapeamento de `Http` (retentativas da fila iguais).
3. Nenhum dos dois → `NoCredentials` (o jogo fica `Pending`, como hoje).

Endereço do proxy: a configuração `igdb.proxy_url`; vazia = a constante `IGDB_PROXY_URL` do código (vazia até a
usuária publicar e preencher). Só `http`/`https` valem; o campo da interface exige `https`.

Com chaves próprias, o proxy não é usado nem como reserva (as chaves são da pessoa, a cota é dela). Isso é a
decisão "chaves próprias primeiro".

### Interface

- **Avançado → grupo "Proxy do IGDB"**: um campo de endereço (`type=url`, placeholder `https://`) com **Salvar**;
  vazio e salvo volta ao padrão. Erro `Use um endereço https.` com `role="alert"`. Dica: "Deixe vazio para usar o
  do Prisma. Só vale quando você não salvou chaves próprias do IGDB."
- **Integrações → Chaves de API → IGDB**: a dica ganha uma frase: sem chaves, o IGDB usa o proxy.

### O proxy (`proxy/igdb-worker/`)

Cloudflare Worker em JS, sem dependências:

- Só `POST /games` e `POST /external_games` (lista fixa); qualquer outra rota/método → 404/405.
- Corpo de até 4 KB (as consultas do launcher têm menos de 1 KB).
- Pega o token da Twitch com `TWITCH_CLIENT_ID`/`TWITCH_CLIENT_SECRET` (segredos do Worker), guarda em memória até
  um minuto antes de vencer e pede outro em 401.
- Repassa status e corpo do IGDB (inclusive 429 com `Retry-After`).
- Nunca devolve nem registra as credenciais.
- Limite por IP e por minuto no código (binding `[[ratelimits]]`, 60/min; 429 com `Retry-After`). Revisão de
  2026-11-21: a regra manual do painel saiu, o Worker não repassa nada sem o limitador.
- **A usuária publica.** O README tem o passo a passo (conta, `wrangler login`, segredos, `wrangler deploy`, onde
  colar o endereço). Nada é publicado por este plano.

## 3. Fora do escopo

- Ordem por campo (descrição de uma fonte, nota de outra). A ordem é por fonte.
- Proxy para SteamGridDB, Steam e GOG (não pedem conta).
- Medir ou limitar o uso do proxy dentro do launcher.
- Mudar `pref.text`/`pref.art` por jogo (continuam mandando por cima).

## 4. Testes (sem rede, sem registro do Windows, sem as pastas dela)

- Núcleo: leitura/serialização da ordem (padrão, `-`, ids desconhecidos, ids que faltam); `text`/`best` seguem a
  ordem; fonte desligada não é consultada nem grava; `backfill_art` pergunta na ordem; IGDB: chaves próprias vencem
  o proxy, proxy sem chaves usa o endereço (wiremock), sem nenhum dos dois é `NoCredentials`.
- Interface (vitest): mover com os botões grava a chave; desligar grava `-`; restaurar apaga o valor; campo do proxy
  valida https.
- Worker (`node --test`): rotas, limite de corpo, cache e renovação do token, repasse do 429.

## 5. Manuais

`docs/guide/GUIA.md` (PT) e `docs/guide/GUIDE.md` (EN): seção Configurações > Integrações (ordem das fontes, IGDB sem
chaves) e Avançado (proxy do IGDB), no mesmo commit da interface.
