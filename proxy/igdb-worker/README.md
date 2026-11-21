# Proxy do IGDB (Cloudflare Worker)

Deixa o Prisma usar o IGDB sem que cada pessoa precise de uma conta de desenvolvedor na Twitch. O Worker guarda o
Client ID e o Client Secret da Twitch (segredos do Cloudflare, nunca no código) e repassa só `POST /games` e
`POST /external_games`, com corpo de até 4 KB. Quem tem chaves próprias do IGDB no Prisma não passa por aqui.

O código só mora no repositório: **nada foi publicado**.

## Quem pode usar e o que protege a cota

O endereço do Worker é público e não há senha possível: o launcher é distribuído, então qualquer chave embutida nele
seria lida por quem quisesse. Qualquer pessoa que descubra o endereço consegue usar o proxy. O que impede que uma só
pessoa esgote a cota de todos (o IGDB aceita 4 pedidos por segundo por token):

- **Limite por IP no próprio código**: 60 pedidos por minuto por IP (`[[ratelimits]]` no `wrangler.toml`). Acima
  disso o Worker responde 429 com `Retry-After: 60` antes de falar com a Twitch, e o Prisma tenta de novo depois. O
  Cloudflare conta por local (data center), de forma aproximada: é um freio, não uma contagem exata. Sem esse
  limitador configurado o Worker responde 500 e não repassa nada.
- Só as duas rotas que o launcher usa, só `POST`, corpo de até 4 KB.
- Se mesmo assim houver abuso (muitos IPs): baixe o `limit`, troque o Client Secret na Twitch (passo 4 e 5) ou tire o
  Worker do ar com `npx wrangler delete`. O Prisma volta a precisar de chaves próprias, e nada quebra.

## Passo a passo para publicar

1. **Credenciais da Twitch.** Em <https://dev.twitch.tv/console/apps> crie um aplicativo (categoria "Application
   Integration", URL de redirecionamento `http://localhost`) e anote o Client ID e o Client Secret.
2. **Conta do Cloudflare** (gratuita) em <https://dash.cloudflare.com/sign-up>. O plano grátis dá 100 mil
   requisições por dia.
3. **Entrar pelo terminal**, nesta pasta (`proxy/igdb-worker`):
   ```
   npx wrangler login
   ```
4. **Guardar os segredos** (o `wrangler` pergunta o valor; nada vai para o repositório):
   ```
   npx wrangler secret put TWITCH_CLIENT_ID
   npx wrangler secret put TWITCH_CLIENT_SECRET
   ```
5. **Publicar:**
   ```
   npx wrangler deploy
   ```
   O comando mostra o endereço, algo como `https://prisma-igdb-proxy.SEU-USUARIO.workers.dev`.
   O limite por IP já vai junto (precisa do Wrangler 4.36 ou mais novo; o `npx` baixa um atual).
6. **Usar no Prisma.** Para você, cole o endereço em Configurações → Avançado → Proxy do IGDB. Para todo mundo,
   ponha o endereço na constante `IGDB_PROXY_URL` de `crates/launcher-core/src/lib.rs` e lance uma versão. No mesmo
   commit, ajuste os textos que hoje dizem que sem chaves o IGDB precisa de um proxy informado à mão:
   `settings.key.igdbId.steps` e `settings.igdbProxy.hint` (`src/data/i18n/pt-BR.json` e `en.json`) e as seções
   Chaves de API e Avançado de `docs/guide/GUIA.md` e `docs/guide/GUIDE.md`.
7. **Conferir** sem chaves próprias: Configurações → Integrações → Chaves de API → IGDB deve estar vazio, e
   "Baixar metadados" de um jogo traz a descrição do IGDB.

Testes do Worker (sem rede): `npm test` nesta pasta (precisa do Node 20 ou mais novo).

Se a cota do IGDB acabar, o Twitch devolve 429 com `Retry-After` e o Prisma tenta de novo depois, como já faz.
Para trocar as credenciais, repita o passo 4 e o 5.
