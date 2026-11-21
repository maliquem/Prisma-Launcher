// Proxy do IGDB para o Prisma Launcher (Cloudflare Worker, sem dependências).
// Guarda as credenciais da Twitch (segredos do Worker) e repassa só as consultas que o launcher faz.

const ROUTES = new Set(['/games', '/external_games']);
const MAX_BODY = 4096; // as consultas do launcher têm menos de 1 KB
const TOKEN_URL = 'https://id.twitch.tv/oauth2/token';
const API_URL = 'https://api.igdb.com/v4';
const LIMIT_PERIOD = 60; // segundos; o mesmo `period` de [[ratelimits]] no wrangler.toml

// shortcut: cache por instância do Worker; cada instância nova pede o próprio token (barato).
let cached = null;

async function token(env, fetchImpl, now, renew) {
  if (!renew && cached && cached.expires > now) return cached.value;
  const url = `${TOKEN_URL}?client_id=${encodeURIComponent(env.TWITCH_CLIENT_ID)}`
    + `&client_secret=${encodeURIComponent(env.TWITCH_CLIENT_SECRET)}&grant_type=client_credentials`;
  const resp = await fetchImpl(url, { method: 'POST' });
  if (!resp.ok) throw new Error(`twitch ${resp.status}`);
  const data = await resp.json();
  cached = { value: data.access_token, expires: now + (data.expires_in - 60) * 1000 };
  return cached.value;
}

function reply(status, text, extra = {}) {
  return new Response(text, { status, headers: { 'content-type': 'text/plain', ...extra } });
}

export async function handle(request, env, fetchImpl = fetch, now = Date.now()) {
  const path = new URL(request.url).pathname;
  if (!ROUTES.has(path)) return reply(404, 'not found');
  if (request.method !== 'POST') return reply(405, 'method not allowed', { allow: 'POST' });
  if (!env.TWITCH_CLIENT_ID || !env.TWITCH_CLIENT_SECRET || !env.LIMITER) return reply(500, 'not configured');
  // Limite por IP antes de qualquer trabalho: sem ele, uma pessoa só esgota os 4 pedidos/s do token de todos.
  const ip = request.headers.get('cf-connecting-ip') ?? 'sem-ip';
  const { success } = await env.LIMITER.limit({ key: ip });
  if (!success) return reply(429, 'too many requests', { 'retry-after': String(LIMIT_PERIOD) });
  if (Number(request.headers.get('content-length')) > MAX_BODY) return reply(413, 'body too large');
  const body = await request.text();
  if (new TextEncoder().encode(body).length > MAX_BODY) return reply(413, 'body too large');

  const call = async (renew) => fetchImpl(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Client-ID': env.TWITCH_CLIENT_ID, Authorization: `Bearer ${await token(env, fetchImpl, now, renew)}` },
    body,
  });
  try {
    let resp = await call(false);
    if (resp.status === 401) resp = await call(true);
    const headers = { 'content-type': resp.headers.get('content-type') ?? 'application/json' };
    const retry = resp.headers.get('retry-after');
    if (retry) headers['retry-after'] = retry;
    return new Response(await resp.text(), { status: resp.status, headers });
  } catch {
    return reply(502, 'upstream error'); // nunca devolve a mensagem: pode citar a URL do token
  }
}

export function resetCache() { cached = null; }

export default { fetch: (request, env) => handle(request, env) };
