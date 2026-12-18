// Cloudflare Pages Function: the hosted web app's sync, without a GitHub token in the browser.
// The token is a secret of the Pages project (Settings → Variables and Secrets → GIST_TOKEN, type Secret) and never
// leaves the server. The browser asks /api/gh/gists/... and this adds the token and passes the request on to GitHub.
// Only gist requests (read, create, update; never delete), and only behind the Cloudflare Access login.
//   GET /api/gh/status          → { ok: true } when a token is set (the app then syncs without its own token)
//   /api/gh/gists[/<id>][?...]  → the same request on https://api.github.com/gists...
const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

export async function onRequest({ request, env, params }) {
  // Cloudflare Access puts this on every request it let through; without it the request did not pass the login
  // (e.g. the Access application was removed): then nothing is done with the token
  if (!request.headers.get('Cf-Access-Jwt-Assertion')) return json(403, { message: 'Niet via de Cloudflare-inlog' });
  const parts = [].concat(params.path || []);
  if (parts.length === 1 && parts[0] === 'status') return json(200, { ok: !!env.GIST_TOKEN });
  if (!env.GIST_TOKEN) return json(503, { message: 'Geen GIST_TOKEN ingesteld bij de site' });
  const okPath = parts[0] === 'gists' && parts.length <= 2 && parts.every((x) => /^[\w-]+$/.test(x));
  const method = request.method;
  if (!okPath || !['GET', 'POST', 'PATCH'].includes(method) || (method === 'POST' && parts.length !== 1) || (method === 'PATCH' && parts.length !== 2)) {
    return json(404, { message: 'Niet toegestaan' });
  }
  const url = new URL(request.url);
  const res = await fetch(`https://api.github.com/${parts.join('/')}${url.search}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.GIST_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'murdoku-scanner',
      ...(method !== 'GET' ? { 'Content-Type': 'application/json' } : {}),
      // (unchanged since the app's last read: GitHub answers 304, which costs nothing of the rate limit)
      ...(request.headers.get('If-None-Match') ? { 'If-None-Match': request.headers.get('If-None-Match') } : {}),
    },
    body: method !== 'GET' ? await request.text() : undefined,
  });
  const headers = { 'Content-Type': res.headers.get('Content-Type') || 'application/json', 'Cache-Control': 'no-store' };
  // (and GitHub's limit headers, so the app knows how long to wait after hitting one)
  for (const k of ['ETag', 'Retry-After', 'X-RateLimit-Reset', 'X-RateLimit-Remaining']) if (res.headers.get(k)) headers[k] = res.headers.get(k);
  return new Response(res.status === 304 ? null : res.body, { status: res.status, headers });
}
