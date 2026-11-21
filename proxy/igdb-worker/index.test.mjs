import test from 'node:test';
import assert from 'node:assert/strict';
import { handle, resetCache } from './src/index.js';

// Limitador falso: deixa passar `max` pedidos por chave (IP).
function limiter(max = Infinity) {
  const seen = new Map();
  return {
    keys: seen,
    async limit({ key }) {
      seen.set(key, (seen.get(key) ?? 0) + 1);
      return { success: seen.get(key) <= max };
    },
  };
}
const env = { TWITCH_CLIENT_ID: 'cid', TWITCH_CLIENT_SECRET: 'sec', LIMITER: limiter() };
const post = (path, body = 'fields name;', ip = '1.1.1.1') =>
  new Request(`https://p.test${path}`, { method: 'POST', body, headers: { 'cf-connecting-ip': ip } });

// IGDB falso: conta chamadas e responde `igdb(status)`; a Twitch devolve um token novo a cada pedido.
function fake({ igdb = () => new Response('[{"id":1}]', { status: 200 }) } = {}) {
  const calls = { token: 0, api: [] };
  const impl = async (url, init) => {
    if (String(url).startsWith('https://id.twitch.tv/')) {
      calls.token += 1;
      return Response.json({ access_token: `tok${calls.token}`, expires_in: 3600 });
    }
    calls.api.push({ url: String(url), headers: init.headers, body: init.body });
    return igdb(calls.api.length);
  };
  return { impl, calls };
}

test.beforeEach(resetCache);

test('só POST /games e /external_games passam', async () => {
  const { impl } = fake();
  assert.equal((await handle(post('/outra'), env, impl, 0)).status, 404);
  assert.equal((await handle(new Request('https://p.test/games'), env, impl, 0)).status, 405);
  assert.equal((await handle(post('/games'), env, impl, 0)).status, 200);
  assert.equal((await handle(post('/external_games'), env, impl, 0)).status, 200);
});

test('repassa o corpo com as credenciais e não vaza o segredo', async () => {
  const { impl, calls } = fake();
  const r = await handle(post('/games', 'fields name; limit 1;'), env, impl, 0);
  assert.equal(await r.text(), '[{"id":1}]');
  assert.equal(calls.api[0].url, 'https://api.igdb.com/v4/games');
  assert.equal(calls.api[0].body, 'fields name; limit 1;');
  assert.equal(calls.api[0].headers.Authorization, 'Bearer tok1');
  assert.ok(![...r.headers.values()].some((v) => v.includes('sec')));
});

test('corpo acima de 4 KB dá 413 sem chamar ninguém', async () => {
  const { impl, calls } = fake();
  const r = await handle(post('/games', 'x'.repeat(4097)), env, impl, 0);
  assert.equal(r.status, 413);
  assert.equal(calls.token + calls.api.length, 0);
});

test('o token é guardado e renovado perto de vencer', async () => {
  const { impl, calls } = fake();
  await handle(post('/games'), env, impl, 0);
  await handle(post('/games'), env, impl, 1000);
  assert.equal(calls.token, 1);
  await handle(post('/games'), env, impl, 3_600_000); // passou do vencimento menos um minuto
  assert.equal(calls.token, 2);
});

test('401 renova o token uma vez e repete', async () => {
  const { impl, calls } = fake({ igdb: (n) => new Response('[]', { status: n === 1 ? 401 : 200 }) });
  const r = await handle(post('/games'), env, impl, 0);
  assert.equal(r.status, 200);
  assert.equal(calls.token, 2);
  assert.equal(calls.api[1].headers.Authorization, 'Bearer tok2');
});

test('429 passa com Retry-After', async () => {
  const { impl } = fake({ igdb: () => new Response('slow', { status: 429, headers: { 'retry-after': '3' } }) });
  const r = await handle(post('/games'), env, impl, 0);
  assert.equal(r.status, 429);
  assert.equal(r.headers.get('retry-after'), '3');
});

test('acima do limite por IP dá 429 sem chamar ninguém; outro IP passa', async () => {
  const { impl, calls } = fake();
  const e = { ...env, LIMITER: limiter(2) };
  for (let i = 0; i < 2; i++) assert.equal((await handle(post('/games'), e, impl, 0)).status, 200);
  const r = await handle(post('/games'), e, impl, 0);
  assert.equal(r.status, 429);
  assert.equal(r.headers.get('retry-after'), '60');
  assert.equal(calls.api.length, 2);
  assert.equal((await handle(post('/games', 'fields name;', '2.2.2.2'), e, impl, 0)).status, 200);
});

test('content-length acima de 4 KB dá 413 antes de ler o corpo', async () => {
  const { impl, calls } = fake();
  const req = post('/games');
  req.headers.set('content-length', '999999');
  assert.equal((await handle(req, env, impl, 0)).status, 413);
  assert.equal(calls.api.length, 0);
});

test('sem o limitador configurado dá 500', async () => {
  const { impl } = fake();
  const { LIMITER, ...semLimite } = env;
  assert.equal((await handle(post('/games'), semLimite, impl, 0)).status, 500);
});

test('sem segredos configurados dá 500 e falha na Twitch dá 502', async () => {
  const { impl } = fake();
  assert.equal((await handle(post('/games'), {}, impl, 0)).status, 500);
  const down = async () => new Response('no', { status: 500 });
  assert.equal((await handle(post('/games'), env, down, 0)).status, 502);
});
