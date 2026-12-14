// Local issuer and streaming provider fixtures. The test runner supplies only a throwaway database.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

const servers = [];
const web = 'http://localhost:5173';
const { publicKey, privateKey } = await generateKeyPair('EdDSA');
const key = await exportJWK(publicKey);
const token = (p, issuer = p.issuer, audience = p.audience) =>
  new SignJWT({ product_id: p.id }).setProtectedHeader({ alg: 'EdDSA' }).setIssuer(issuer)
    .setSubject('same-subject').setAudience(audience).setExpirationTime('5m').sign(privateKey);

let failChat = false;
async function product(id) {
  const server = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/auth/jwks') return res.end(JSON.stringify({ keys: [key] }));
    if (req.url === '/api/auth/oauth2/userinfo') {
      return res.end(JSON.stringify({ sub: 'same-subject', product_id: id, email: 'alice@example.com', email_verified: true, name: 'Alice' }));
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    if (req.url === '/api/auth/oauth2/token') {
      const form = new URLSearchParams(body);
      if (form.get('client_id') !== p.webClientId || form.get('resource') !== p.audience ||
        form.get('redirect_uri') !== p.callback || !form.get('code_verifier')) return res.writeHead(400).end();
      return res.end(JSON.stringify({ access_token: await token(p) }));
    }
    if (req.url === '/v1/chat/completions') {
      if (failChat) return res.writeHead(400).end(JSON.stringify({ error: { message: 'private provider error' } }));
      if (!JSON.parse(body).stream_options?.include_usage) return res.writeHead(400).end();
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const send = data => res.write('data: ' + JSON.stringify(data) + '\n\n');
      send({ choices: [{ index: 0, delta: { role: 'assistant', content: 'private reply' }, finish_reason: null }] });
      send({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 } });
      return res.end('data: [DONE]\n\n');
    }
    res.writeHead(404).end();
  }).listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  const p = { id, name: id, issuer: 'http://127.0.0.1:' + server.address().port, audience: 'https://' + id + '.example.com',
    callback: web + '/api/session/callback/' + id, webClientId: id + '-web', mobileClientId: id + '-mobile' };
  return p;
}

const a = await product('first');
const b = await product('second');
Object.assign(process.env, {
  WEB_ORIGIN: web, VERTILE_PRODUCTS: JSON.stringify([a, b]),
  AI_API_KEY: 'fake-key', AI_MODEL: 'test-model', AI_BASE_URL: a.issuer + '/v1',
  AI_INPUT_USD_PER_MILLION: '2', AI_OUTPUT_USD_PER_MILLION: '4',
});
const { app } = await import('../apps/server/src/app.ts');
const { sql, db } = await import('../apps/server/src/db.ts');
const { invite } = await import('../apps/server/src/invitations.ts');
const me = value => app.request('/api/me', { headers: { authorization: 'Bearer ' + value } });
try {
  for (const p of [a, b]) {
    const start = await app.request('/api/session/start?product=' + p.id);
    const url = new URL(start.headers.get('location'));
    assert.equal(url.origin, p.issuer);
    assert.equal(url.searchParams.get('resource'), p.audience);
    assert.equal(url.searchParams.get('redirect_uri'), p.callback);
    assert.equal(url.searchParams.get('client_id'), p.webClientId);
    const headers = { cookie: start.headers.get('set-cookie').split(';')[0] };
    const query = '?code=test&state=' + url.searchParams.get('state');
    const wrong = await app.request((p === a ? b : a).callback + query, { headers });
    assert.match(wrong.headers.get('location'), /signin=failed/);
    const callback = await app.request(p.callback + query, { headers });
    assert.equal(callback.headers.get('location'), web + '/');
    assert.ok(callback.headers.getSetCookie().some(c => c.startsWith('app_access=')));
  }
  const access = await token(a);
  const headers = { authorization: 'Bearer ' + access, 'content-type': 'application/json' };
  const url = await db.transaction(tx => invite(tx, 'demo', a.id, 'owner', 'bootstrap', 'alice@example.com'));
  const code = new URLSearchParams(new URL(url).hash.slice(1)).get('invite');
  const joined = await app.request('/api/join', { method: 'POST', headers, body: JSON.stringify({ code }) });
  assert.equal(joined.status, 200);
  assert.equal((await me(access)).status, 200);
  assert.equal((await me(await token(b))).status, 403);
  assert.equal((await me(await token(a, b.issuer))).status, 401);
  assert.equal((await me(await token(a, a.issuer, b.audience))).status, 401);
  const ownerDelete = await app.request('/api/session/delete-account', { method: 'POST', headers, body: '{"confirm":true}' });
  assert.equal(ownerDelete.status, 409);
  const [last] = await (await app.request('/api/activity', { headers })).json();
  assert.equal(last.action, 'account.delete');
  assert.equal(last.outcome, 'denied');
  for (failChat of [false, true]) {
    const response = await app.request('/api/chat', { method: 'POST', headers,
      body: JSON.stringify({ messages: [{ role: 'user', content: 'private prompt' }] }) });
    const stream = await response.text();
    assert.match(stream, failChat ? /could not answer/ : /private reply/);
    assert.doesNotMatch(stream, /private provider error/);
    const events = await (await app.request('/api/activity', { headers })).json();
    const matches = events.filter(e => e.requestId === response.headers.get('x-request-id'));
    assert.equal(matches.length, 1);
    const [event] = matches;
    assert.equal(event.actor, 'Alice');
    assert.equal(event.outcome, failChat ? 'failed' : 'success');
    assert.deepEqual(event.usage, { model: 'test-model', inputTokens: failChat ? null : 7,
      outputTokens: failChat ? null : 3, costUsd: failChat ? null : 0.000026 });
    assert.doesNotMatch(JSON.stringify(events), /private prompt|private reply|fake-key|private provider error/);
  }
  console.log('Passed product-specific callbacks, issuer and audience isolation, AI usage, failure and privacy checks.');
} finally {
  for (const server of servers) server.close();
  await sql.end();
}
