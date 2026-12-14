import { createHash, randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from './db.js';
import { activity, members, user } from './schema.js';
import { audit, record } from './audit.js';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, getSignedCookie, setCookie, setSignedCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { createRemoteJWKSet, decodeJwt, jwtVerify } from 'jose';
import { cookieKey, products, webOrigin } from './products.js';

const keys = new Map(products.map(p => [p.id, createRemoteJWKSet(new URL('/api/auth/jwks', p.issuer))]));
const cookie = { httpOnly: true, sameSite: 'Lax', secure: webOrigin.startsWith('https:'), path: '/api' } as const;
const random = () => randomBytes(32).toString('base64url');
const hash = (value: string) => createHash('sha256').update(value).digest('base64url');

export async function identity(token: string, expected?: string) {
  if (!token) return null;
  // The unverified ID can only select a configured verifier. Never fetch a token-supplied URL.
  let id: unknown;
  try { id = decodeJwt(token).product_id; } catch { return null; }
  const product = products.find(p => p.id === id);
  if (!product || (expected && product.id !== expected)) return null;
  const { issuer, audience } = product;
  const verified = await jwtVerify(token, keys.get(product.id)!, {
    issuer, audience, requiredClaims: ['exp', 'sub'], algorithms: ['EdDSA'],
  }).catch(() => null);
  if (!verified?.payload.sub || verified.payload.product_id !== product.id) return null;
  const { sub, exp } = verified.payload;
  // Emails can be released and reused. Only the verified subject binds a local membership.
  return { userId: hash(JSON.stringify([issuer, product.id, sub])), product: product.id, issuer, sub, token, exp: exp! };
}

export function currentIdentity(c: Context) {
  const header = c.req.header('authorization');
  return identity(header === undefined ? getCookie(c, 'app_access') || '' : header.match(/^Bearer (.+)$/i)?.[1] || '');
}

export async function profile(person: NonNullable<Awaited<ReturnType<typeof identity>>>) {
  const res = await fetch(person.issuer + '/api/auth/oauth2/userinfo', {
    headers: { authorization: 'Bearer ' + person.token }, redirect: 'error',
  });
  const info = res.ok && await res.json();
  if (!info || info.sub !== person.sub || info.product_id !== person.product) {
    throw new HTTPException(403, { message: 'Cannot verify your profile.' });
  }
  return {
    name: typeof info.name === 'string' && info.name.trim() ? info.name.trim() : 'Member',
    email: info.email_verified === true && typeof info.email === 'string' ? info.email : null,
  };
}

function registration(id: unknown) {
  const product = products.find(p => p.id === id);
  if (!product) throw new HTTPException(400, { message: 'Unknown product.' });
  return product;
}

async function startSession(c: Context, token: string, product: string) {
  const actor = await identity(token, product);
  if (!actor) throw new HTTPException(401, { message: 'Invalid sign-in for this product.' });
  setCookie(c, 'app_access', token, { ...cookie, expires: new Date(actor.exp * 1000) });
}

export const vertile = new Hono<{ Variables: { requestId: string } }>();

vertile.get('/start', async c => {
  const product = registration(c.req.query('product'));
  const provider = c.req.query('provider');
  const state = random();
  const verifier = random();
  const flow = { state, verifier, product: product.id, expires: Date.now() + 600_000 };
  await setSignedCookie(c, 'app_flow', JSON.stringify(flow), cookieKey, { ...cookie, maxAge: 600 });
  const params = new URLSearchParams({
    client_id: product.webClientId, redirect_uri: product.callback, state, response_type: 'code',
    code_challenge: hash(verifier), code_challenge_method: 'S256', scope: 'openid profile email', resource: product.audience,
  });
  if (provider) params.set('provider', provider);
  return c.redirect(product.issuer + (provider ? '/api/v1/social/authorize?' : '/api/auth/oauth2/authorize?') + params);
});

vertile.get('/callback/:id?', async c => {
  const raw = await getSignedCookie(c, cookieKey, 'app_flow');
  deleteCookie(c, 'app_flow', cookie);
  const flow = raw && JSON.parse(raw);
  const code = c.req.query('code');
  const failed = () => c.redirect(webOrigin + '/?signin=failed');
  if (!flow || !code || flow.expires < Date.now() || flow.state !== c.req.query('state')) return failed();
  const product = registration(flow.product);
  if (webOrigin + c.req.path !== product.callback) return failed();
  const res = await fetch(product.issuer + '/api/auth/oauth2/token', {
    method: 'POST', redirect: 'error',
    body: new URLSearchParams({
      grant_type: 'authorization_code', client_id: product.webClientId, code, code_verifier: flow.verifier,
      redirect_uri: product.callback, resource: product.audience, ...(product.secret && { client_secret: product.secret }),
    }),
  });
  if (!res.ok) return failed();
  const tokens = await res.json();
  try {
    await startSession(c, tokens.access_token, product.id);
  } catch { return failed(); }
  return c.redirect(webOrigin + '/');
});

const actions = ['email-intent', 'send-code', 'sign-in', 'sign-up', 'request-verification', 'verify-email', 'request-password-reset', 'reset-password'];
vertile.post('/email/:action', async c => {
  const action = c.req.param('action');
  if (!actions.includes(action)) return c.json({ error: 'Unknown action' }, 404);
  const body = await c.req.json().catch(() => null);
  const product = registration(body?.product);
  if (!product.secret) return c.json({ error: 'Use hosted sign-in.' }, 403);
  const { name, email, password, otp, token } = body;
  const res = await fetch(product.issuer + '/api/v1/' + action, {
    method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name, email, password, otp, token, resource: product.audience,
      client_id: product.webClientId, client_secret: product.secret }),
  });
  const data = await res.json();
  if (!res.ok) return c.json({ error: data.error || 'Request failed.', code: data.code }, res.status === 429 ? 429 : 400);
  if (action === 'sign-in') await startSession(c, data.access_token, product.id);
  if (action === 'email-intent') return c.json({ methods: data.methods });
  return c.json({ ok: true });
});

vertile.post('/sign-out', c => {
  deleteCookie(c, 'app_access', cookie);
  return c.json({ ok: true });
});

vertile.post('/account', async c => {
  const actor = await currentIdentity(c);
  if (!actor) return c.json({ error: 'Sign in again.' }, 401);
  const res = await fetch(actor.issuer + '/api/v1/account/handoff', {
    method: 'POST', redirect: 'error', headers: { authorization: 'Bearer ' + actor.token }, body: '{}',
  });
  if (!res.ok) return c.json({ error: 'Sign out and sign in again to manage email addresses.' }, 403);
  const url = new URL((await res.json()).url);
  if (url.origin !== actor.issuer || url.pathname !== '/account/handoff') throw new Error('Invalid account link');
  return c.json({ url: url.href });
});

// Expo web cannot depend on cross-origin token endpoints. Only forward public mobile client grants.
vertile.post('/mobile/:action', async c => {
  const action = c.req.param('action');
  if (action !== 'token' && action !== 'revoke') return c.json({ error: 'Unknown action' }, 404);
  const form = new URLSearchParams(await c.req.text());
  const client = form.get('client_id');
  const product = products.find(p => p.mobileClientId === client);
  if (!client || !product) return c.json({ error: 'Unknown mobile client' }, 400);
  const body = new URLSearchParams({ client_id: client });
  const fields = action === 'revoke' ? ['token', 'token_type_hint'] : ['grant_type', 'code', 'redirect_uri', 'code_verifier', 'refresh_token'];
  for (const field of fields) if (form.has(field)) body.set(field, form.get(field)!);
  if (action === 'token') body.set('resource', product.audience);
  const response = await fetch(product.issuer + '/api/auth/oauth2/' + action, { method: 'POST', body, redirect: 'error' });
  return new Response(response.body, { status: response.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
});

vertile.post('/delete-account', async c => {
  const actor = await currentIdentity(c);
  if (!actor) return c.json({ error: 'Sign in again.' }, 401);
  if (c.req.header('content-type') !== 'application/json' || (await c.req.json().catch(() => null))?.confirm !== true) {
    return c.json({ error: 'Confirm account deletion.' }, 400);
  }
  // Keep an ownership transfer from making this account the owner during deletion.
  let orgId: string | undefined;
  await db.transaction(async tx => {
    const [member] = await tx.select().from(members).where(eq(members.userId, actor.userId)).for('update');
    orgId = member?.orgId;
    if (member?.roleKey === 'owner') {
      throw new HTTPException(409, { message: 'Transfer workspace ownership before deleting this account.' });
    }
    const res = await fetch(actor.issuer + '/api/v1/delete-account', {
      method: 'POST', redirect: 'error', headers: { authorization: 'Bearer ' + actor.token }, body: '{}',
    });
    if (!res.ok) throw new HTTPException(403, { message: 'Account deletion failed. Sign in again.' });
    if (member) {
      await tx.delete(members).where(eq(members.userId, actor.userId));
      await tx.update(user).set({ name: 'Deleted member' }).where(eq(user.id, actor.userId));
      await tx.insert(activity).values(audit(member.orgId, actor.userId, 'account.delete', actor.userId, c.get('requestId')));
    }
  }).catch(async error => {
    if (orgId) await record(audit(orgId, actor.userId, 'account.delete', actor.userId, c.get('requestId'),
      error instanceof HTTPException && error.status === 409 ? 'denied' : 'failed'));
    throw error;
  });
  deleteCookie(c, 'app_access', cookie);
  return c.json({ ok: true });
});
