# Proxy do IGDB (Cloudflare Worker)

Deixa o Prisma usar o IGDB sem que cada pessoa precise de uma conta de desenvolvedor na Twitch. O Worker guarda o
Client ID e o Client Secret da Twitch (segredos do Cloudflare, nunca no código) e repassa só `POST /games` e
`POST /external_games`, com corpo de até 4 KB. Quem tem chaves próprias do IGDB no Prisma não passa por aqui.

O código só mora no repositório: **nada foi publicado**. Passo a passo para publicar:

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
6. **Limite por IP** (recomendado, é regra do Cloudflare, não código): no painel, Worker → *Security* →
   *Rate limiting rules* → nova regra: mesma origem (IP), 30 requisições por minuto, ação *Block*.
7. **Usar no Prisma.** Para você, cole o endereço em Configurações → Avançado → Proxy do IGDB. Para todo mundo,
   ponha o endereço na constante `IGDB_PROXY_URL` de `crates/launcher-core/src/lib.rs` e lance uma versão.
8. **Conferir** sem chaves próprias: Configurações → Integrações → Chaves de API → IGDB deve estar vazio, e
   "Baixar metadados" de um jogo traz a descrição do IGDB.

Testes do Worker (sem rede): `npm test` nesta pasta (precisa do Node 20 ou mais novo).

Se a cota do IGDB acabar, o Twitch devolve 429 com `Retry-After` e o Prisma tenta de novo depois, como já faz.
Para trocar as credenciais, repita o passo 4 e o 5.
