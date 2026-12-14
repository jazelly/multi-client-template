import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { MOBILE_CLIENT } from '../apps/server/src/auth.ts';
import { server } from '../apps/server/src/listen.ts';
import { sql } from '../apps/server/src/db.ts';

if (!server.listening) await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port;

async function request(path, status, auth = '', body, method = body ? 'POST' : 'GET') {
  const form = body instanceof FormData;
  const response = await fetch(base + path, {
    method,
    headers: { ...(typeof auth === 'string' ? { cookie: auth } : auth),
      origin: process.env.BETTER_AUTH_URL, ...(!form && { 'content-type': 'application/json' }) },
    body: form ? body : JSON.stringify(body),
    redirect: 'manual',
  });
  assert.equal(response.status, status, path + ' returned ' + response.status);
  if (status >= 400 && !path.startsWith('/api/auth/')) {
    const problem = await response.clone().json();
    assert.ok(problem.code && problem.requestId);
    assert.equal(problem.requestId, response.headers.get('x-request-id'));
  }
  return response;
}

async function signIn(role) {
  const response = await request('/api/auth/sign-in/email', 200, '', {
    email: role + '@test.com', password: process.env.TEST_ACCOUNT_PASSWORD,
  });
  const cookies = response.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
  assert.ok(cookies, 'Expected a session cookie');
  return cookies;
}

async function mobileSession(cookie) {
  const verifier = randomBytes(32).toString('base64url');
  const client = { client_id: MOBILE_CLIENT.clientId, redirect_uri: MOBILE_CLIENT.redirectUris[0], resource: process.env.BETTER_AUTH_URL };
  const state = randomBytes(16).toString('hex');
  const params = new URLSearchParams({ ...client, state, response_type: 'code', scope: 'openid profile email offline_access',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
  const redirect = await request('/api/auth/oauth2/authorize?' + params, 200, cookie);
  const callback = new URL((await redirect.json()).url);
  assert.equal(callback.protocol + '//' + callback.host + callback.pathname, client.redirect_uri);
  assert.equal(callback.searchParams.get('state'), state);
  assert.ok(callback.searchParams.get('code'), callback.searchParams.get('error') || 'Expected a PKCE code');
  const res = await fetch(base + '/api/auth/oauth2/token', { method: 'POST', body: new URLSearchParams({
    ...client, grant_type: 'authorization_code', code_verifier: verifier, code: callback.searchParams.get('code'),
  }) });
  assert.equal(res.status, 200, 'Mobile code exchange failed');
  const token = await res.json();
  assert.ok(token.access_token);
  return { authorization: 'Bearer ' + token.access_token };
}

try {
  assert.match(await (await request('/', 200)).text(), /id="root"/);
  await request('/api/me', 401);
  const owner = await signIn('owner');
  const viewer = await signIn('viewer');
  const guest = await signIn('guest');
  const mobile = await mobileSession(viewer);
  const text = 'Hello from the local release check';
  await request('/api/notes', 200, owner, { text });
  const [note] = await (await request('/api/notes', 200, mobile)).json();
  assert.equal(note.text, text);
  const denied = await request('/api/notes', 403, mobile, { text });
  await request('/api/notes', 403, viewer, { text });
  await request('/api/members', 403, viewer);
  assert.equal((await (await request('/api/me', 200, owner)).json()).chatModel, null);
  await request('/api/chat', 503, owner, { messages: [] });
  await request('/api/chat', 403, viewer, { messages: [] });
  const events = await (await request('/api/activity', 200, owner)).json();
  assert.ok(events.some(e => e.outcome === 'denied' && e.requestId === denied.headers.get('x-request-id')));
  assert.ok(events.some(e => e.outcome === 'failed' && e.action === 'ai.chat'));
  assert.ok(events.some(e => e.outcome === 'success' && e.action === 'note.create'));

  const createInvite = async recipient => {
    const { url } = await (await request('/api/invitations', 200, owner, { role: 'viewer', recipient })).json();
    const [pending] = await (await request('/api/invitations', 200, owner)).json();
    assert.equal(pending.recipient, recipient);
    assert.ok(!('digest' in pending));
    return { id: pending.id, code: new URLSearchParams(new URL(url).hash.slice(1)).get('invite') };
  };
  const wrong = await createInvite('another@example.com');
  await request('/api/join', 403, guest, { code: wrong.code });
  await request('/api/invitations/' + wrong.id, 403, viewer, undefined, 'DELETE');
  await request('/api/invitations/' + wrong.id, 200, owner, undefined, 'DELETE');
  await request('/api/join', 403, guest, { code: wrong.code });
  const expired = await createInvite('guest@test.com');
  await sql`update invitations set expires_at = now() - interval '1 hour' where id = ${expired.id}`;
  await request('/api/join', 403, guest, { code: expired.code });
  const invite = await createInvite('guest@test.com');
  await request('/api/join', 200, guest, { code: invite.code });
  await request('/api/join', 403, guest, { code: invite.code });

  const form = new FormData();
  form.set('file', new Blob(['workspace only']), 'example.txt');
  await request('/api/files', 200, owner, form);
  const file = (await (await request('/api/notes', 200, viewer)).json()).find(n => n.fileName);
  await request('/api/files/' + file.id, 200, mobile);
  const { user } = await (await request('/api/me', 200, guest)).json();
  // Give the same session write permission in a different org.
  await sql`insert into orgs (id, name) values ('other', 'Other')`;
  await sql`insert into roles (org_id, key, name, permissions) select 'other', key, name, permissions from roles where org_id = 'demo'`;
  await sql`update members set org_id = 'other', role_key = 'editor' where user_id = ${user.id}`;
  assert.deepEqual(await (await request('/api/notes', 200, guest)).json(), []);
  await request('/api/files/' + file.id, 404, guest);
  await request('/api/notes/' + note.id, 404, guest, undefined, 'DELETE');
  await request('/api/notes', 200, guest, { text: 'other org' });
  assert.equal((await (await request('/api/notes', 200, owner)).json()).length, 2);
  await request('/api/auth/sign-out', 200, viewer, {});
  await request('/api/me', 401, viewer);
  console.log('Passed cookie and PKCE sessions, org/file isolation, invitations, permissions, AI off, audit and sign-out.');
} finally {
  server.close();
  await sql.end();
}
