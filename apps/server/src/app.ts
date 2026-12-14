import { randomUUID } from 'node:crypto';
import type { Permission, Me, MemberSummary, Note } from '@app/shared';
// The Vercel Node build emits JavaScript while the workspace export points to TypeScript source.
import { can } from '../../../packages/shared/src/access.js';
import { verifyJwsAccessToken } from '@better-auth/core/oauth2';
import { oauthProviderAuthServerMetadata } from '@better-auth/oauth-provider';
import { and, desc, eq, gt } from 'drizzle-orm';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { AUTH_URL, CLIENT_ORIGINS, auth } from './auth.js';
import { flag } from './flags.js';
import { chat, chatModel } from './chat.js';
import { db, sql } from './db.js';
import { signInPage } from './pages.js';
import { activity, attachments, invitations, members, notes, orgs, roles, user } from './schema.js';
import { z } from 'zod';
import { audit, record } from './audit.js';
import { invite, join } from './invitations.js';
import { hosted, publicProducts, webOrigin } from './products.js';
import { currentIdentity, profile, vertile } from './vertile.js';

// Leave room for multipart headers below the default Vercel Function payload limit.
const uploadLimitMiB = process.env.VERCEL === '1' ? 4 : 5;
const uploadBytes = uploadLimitMiB * 1024 * 1024;
const tooLarge = `File exceeds ${uploadLimitMiB} MiB.`;

type Member = Omit<Me, 'chatModel'> & { orgId: string; product: string };
export const app = new Hono<{ Variables: { member: Member; requestId: string } }>();

// Expo web runs on its own origin and calls the API (and the OAuth token endpoint) with a bearer token.
app.use('/api/*', cors({ origin: CLIENT_ORIGINS, allowHeaders: ['authorization', 'content-type'], exposeHeaders: ['x-request-id'], credentials: true }));

const errorCodes: Record<number, string> = {
  400: 'invalid_request', 401: 'signed_out', 403: 'forbidden', 404: 'not_found',
  409: 'conflict', 413: 'too_large', 429: 'rate_limited', 503: 'unavailable',
};
const changes: Record<string, string> = {
  'POST /api/invitations': 'invite.create', 'DELETE /api/invitations/:id': 'invite.revoke',
  'POST /api/transfer': 'owner.transfer', 'POST /api/notes': 'note.create',
  'DELETE /api/notes/:id': 'note.delete', 'POST /api/files': 'file.upload',
  'GET /api/files/:id': 'file.download', 'POST /api/chat': 'ai.chat',
};

app.use('/api/*', async (c, next) => {
  const requestId = randomUUID();
  c.set('requestId', requestId);
  await next();
  const status = c.res.status;
  // Keep OAuth and better-auth wire responses intact.
  if (status >= 400 && !c.req.path.startsWith('/api/auth/') && !c.req.path.startsWith('/api/session/mobile/')) {
    const data = await c.res.json().catch(() => ({}));
    c.res = Response.json({
      ...data, error: data.error || 'Request failed',
      code: data.code || errorCodes[status] || 'server_error', requestId,
    }, { status, headers: { 'Cache-Control': 'no-store' } });
    const member = c.get('member');
    const action = changes[c.req.method + ' ' + c.req.routePath];
    if (member && action) {
      await record(audit(member.orgId, member.user.id, action, c.req.param('id') || member.product,
        requestId, status === 403 ? 'denied' : 'failed'));
    }
  }
  c.header('x-request-id', requestId);
});

app.use('/api/*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  const origin = c.req.header('origin');
  if (c.req.method !== 'GET' && origin && ![webOrigin, AUTH_URL, ...CLIENT_ORIGINS].includes(origin)) {
    return c.json({ error: 'Untrusted origin' }, 403);
  }
  await next();
});
app.get('/api/session/config', c => c.json({ hosted, audience: AUTH_URL, products: publicProducts, uploadLimitMiB }));
if (!auth) {
  app.route('/api/session', vertile);
} else {
  const { handler } = auth;
  app.on(['GET', 'POST'], '/api/auth/*', (c) => handler(c.req.raw));
  app.get('/sign-in', (c) => c.html(signInPage()));
  const authServerMetadata = oauthProviderAuthServerMetadata(auth);
  app.get('/.well-known/oauth-authorization-server/api/auth', (c) => authServerMetadata(c.req.raw));
}

// Public readiness probe for hosts that route traffic to this API.
app.get('/api/health', async (c) => {
  try {
    await sql`select 1`;
    return c.json({ ok: true, revision: process.env.RELEASE_SHA });
  } catch {
    return c.json({ ok: false }, 503);
  }
});

/** The user behind an OAuth access token from the phone app, or null when the request has none. */
async function bearerUser(req: Request): Promise<string | null> {
  const token = req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!token || !auth) return null;
  const { api } = auth;
  const payload = await verifyJwsAccessToken(token, {
    jwksFetch: async () => (await api.getJwks()) as never,
    jwksCacheKey: auth,
    verifyOptions: { issuer: AUTH_URL, audience: AUTH_URL },
  }).catch(() => null);
  return payload?.sub ?? null;
}

// Web and desktop send the session cookie; the phone app sends an OAuth access token. Either way the request gets
// the person's org and role, which every handler below checks against.
app.use('/api/*', async (c, next) => {
  const actor = hosted ? await currentIdentity(c) : null;
  const userId = hosted ? actor?.userId : c.req.header('authorization') !== undefined
    ? await bearerUser(c.req.raw)
    : (await auth?.api.getSession({ headers: c.req.raw.headers }))?.user.id;
  if (!userId) return c.json({ error: 'Signed out' }, 401);
  const product = actor?.product ?? 'local';
  if (c.req.path === '/api/join' && c.req.method === 'POST') {
    const body = await c.req.json().catch(() => null);
    if (typeof body?.code !== 'string') return c.json({ error: 'Invitation required' }, 400);
    await join(body.code, userId, product, c.get('requestId'), actor ? await profile(actor) : undefined);
    return c.json({ ok: true });
  }
  const [row] = await db
    .select({ user, org: orgs, role: roles })
    .from(members)
    .innerJoin(user, eq(user.id, members.userId))
    .innerJoin(orgs, eq(orgs.id, members.orgId))
    .innerJoin(roles, and(eq(roles.orgId, members.orgId), eq(roles.key, members.roleKey)))
    .where(eq(members.userId, userId));
  if (!row) return c.json({ error: 'An invitation is required.', code: 'membership_required' }, 403);
  const { id, name, email } = row.user;
  c.set('member', { product, user: { id, name, email }, org: row.org, role: { key: row.role.key, name: row.role.name, permissions: row.role.permissions }, orgId: row.org.id });
  await next();
});

const requirePermission = (m: Member, p: Permission) => {
  if (!can(m.role, p)) throw new HTTPException(403, { message: `Your role (${m.role.name}) cannot do this` });
};

app.get('/api/me', async (c) => {
  const { orgId, product, ...me } = c.get('member');
  return c.json<Me>({ ...me, chatModel: can(me.role, 'ai.chat') && chatModel && await flag('ai.chat', true) ? chatModel : null });
});

app.post('/api/chat', bodyLimit({ maxSize: 128 * 1024 }), async c => {
  requirePermission(c.get('member'), 'ai.chat');
  if (!await flag('ai.chat', true)) throw new HTTPException(503, { message: 'AI chat is temporarily unavailable.' });
  const m = c.get('member');
  const requestId = c.get('requestId');
  return chat(await c.req.json().catch(() => null), c.req.raw.signal, (outcome, usage) =>
    record(audit(m.orgId, m.user.id, 'ai.chat', m.product, requestId, outcome, usage)));
});

app.get('/api/members', async (c) => {
  const m = c.get('member');
  requirePermission(m, 'members.manage');
  const rows = await db
    .select({ id: user.id, name: user.name, roleKey: members.roleKey })
    .from(members)
    .innerJoin(user, eq(user.id, members.userId))
    .where(eq(members.orgId, m.orgId))
    .orderBy(user.name);
  return c.json<MemberSummary[]>(rows);
});

app.post('/api/invitations', async c => {
  const m = c.get('member');
  requirePermission(m, 'members.manage');
  const parsed = z.object({
    role: z.enum(['editor', 'viewer']),
    recipient: z.string().trim().toLowerCase().pipe(z.email()).optional(),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw new HTTPException(400, { message: 'Choose a role and a valid recipient email.' });
  const { role, recipient } = parsed.data;
  const url = await db.transaction(tx => invite(tx, m.orgId, m.product, role, m.user.id, recipient, c.get('requestId')));
  return c.json({ url });
});

const pending = (m: Member) => and(eq(invitations.orgId, m.orgId), eq(invitations.product, m.product),
  gt(invitations.expiresAt, new Date()));
app.get('/api/invitations', async c => {
  const m = c.get('member');
  requirePermission(m, 'members.manage');
  const { id, roleKey, recipient, expiresAt } = invitations;
  return c.json(await db.select({ id, roleKey, recipient, expiresAt }).from(invitations)
    .where(pending(m)).orderBy(desc(expiresAt)));
});

app.delete('/api/invitations/:id', async c => {
  const m = c.get('member');
  requirePermission(m, 'members.manage');
  const id = c.req.param('id');
  await db.transaction(async tx => {
    const [revoked] = await tx.delete(invitations).where(and(pending(m), eq(invitations.id, id))).returning();
    if (!revoked) throw new HTTPException(404, { message: 'Pending invitation not found.' });
    await tx.insert(activity).values(audit(m.orgId, m.user.id, 'invite.revoke', id, c.get('requestId')));
  });
  return c.json({ ok: true });
});

app.post('/api/transfer', async c => {
  const m = c.get('member');
  requirePermission(m, 'members.manage');
  const id = (await c.req.json().catch(() => null))?.userId;
  if (typeof id !== 'string' || id === m.user.id) return c.json({ error: 'Choose another member.' }, 400);
  await db.transaction(async tx => {
    const [owner] = await tx.update(members).set({ roleKey: 'editor' })
      .where(and(eq(members.orgId, m.orgId), eq(members.userId, m.user.id), eq(members.roleKey, 'owner'))).returning();
    if (!owner) throw new HTTPException(403, { message: 'Only the owner can transfer ownership.' });
    const [next] = await tx.update(members).set({ roleKey: 'owner' })
      .where(and(eq(members.orgId, m.orgId), eq(members.userId, id))).returning();
    if (!next) throw new HTTPException(404, { message: 'Member not found.' });
    await tx.insert(activity).values(audit(m.orgId, m.user.id, 'owner.transfer', id, c.get('requestId')));
  });
  return c.json({ ok: true });
});

app.get('/api/activity', async c => {
  const m = c.get('member');
  requirePermission(m, 'members.manage');
  const rows = await db.select({ actor: user.name, actorId: activity.actorId, action: activity.action, target: activity.target, createdAt: activity.createdAt,
    outcome: activity.outcome, usage: activity.usage, requestId: activity.requestId })
    .from(activity).leftJoin(user, eq(user.id, activity.actorId))
    .where(eq(activity.orgId, m.orgId)).orderBy(desc(activity.createdAt)).limit(50);
  return c.json(rows.map(r => ({ ...r, actor: r.actor ?? (r.actorId === 'bootstrap' ? 'Setup' : 'Unknown account'), createdAt: r.createdAt.toISOString() })));
});

app.get('/api/notes', async (c) => {
  const rows = await db
    .select({ id: notes.id, text: notes.text, authorName: user.name, createdAt: notes.createdAt, fileName: attachments.name })
    .from(notes)
    .innerJoin(user, eq(user.id, notes.authorId))
    .leftJoin(attachments, eq(attachments.noteId, notes.id))
    .where(eq(notes.orgId, c.get('member').orgId))
    .orderBy(desc(notes.createdAt));
  return c.json<Note[]>(rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })));
});

app.post('/api/notes', async (c) => {
  const m = c.get('member');
  requirePermission(m, 'notes.write');
  if (!await flag('notes.create', true)) throw new HTTPException(503, { message: 'Creating notes is temporarily unavailable.' });
  const body: unknown = await c.req.json().catch(() => null);
  const text = body && typeof body === 'object' && 'text' in body ? body.text : null;
  if (typeof text !== 'string' || !text.trim()) throw new HTTPException(400, { message: 'Text is required' });
  await addNote(m, text.trim(), c.get('requestId'));
  return c.json({ ok: true });
});

async function addNote(m: Member, text: string, requestId: string, file?: File) {
  const id = randomUUID();
  const bytes = file && Buffer.from(await file.arrayBuffer());
  await db.transaction(async tx => {
    await tx.insert(notes).values({ id, orgId: m.orgId, authorId: m.user.id, text });
    if (bytes) await tx.insert(attachments).values({ noteId: id, name: text, bytes });
    await tx.insert(activity).values(audit(m.orgId, m.user.id, file ? 'file.upload' : 'note.create', id, requestId));
  });
}

app.post('/api/files', bodyLimit({
  maxSize: uploadBytes + 8192,
  onError: c => c.json({ error: tooLarge }, 413),
}), async c => {
  const m = c.get('member');
  requirePermission(m, 'notes.write');
  const file = (await c.req.formData().catch(() => null))?.get('file');
  if (!(file instanceof File) || !file.name) return c.json({ error: 'Choose a file.' }, 400);
  if (file.size > uploadBytes) return c.json({ error: tooLarge }, 413);
  await addNote(m, file.name, c.get('requestId'), file);
  return c.json({ ok: true });
});

app.get('/api/files/:id', async c => {
  const m = c.get('member');
  const [file] = await db.select({ name: attachments.name, bytes: attachments.bytes }).from(attachments)
    .innerJoin(notes, eq(notes.id, attachments.noteId))
    .where(and(eq(notes.orgId, m.orgId), eq(notes.id, c.req.param('id'))));
  if (!file) return c.json({ error: 'File not found' }, 404);
  await db.insert(activity).values(audit(m.orgId, m.user.id, 'file.download', c.req.param('id'), c.get('requestId')));
  return c.body(new Uint8Array(file.bytes), 200, {
    'Content-Type': 'application/octet-stream', 'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(file.name),
  });
});

app.delete('/api/notes/:id', async (c) => {
  const m = c.get('member');
  requirePermission(m, 'notes.write');
  await db.transaction(async tx => {
    const [removed] = await tx.delete(notes).where(and(eq(notes.id, c.req.param('id')), eq(notes.orgId, m.orgId))).returning();
    if (!removed) throw new HTTPException(404, { message: 'Note not found.' });
    await tx.insert(activity).values(audit(m.orgId, m.user.id, 'note.delete', removed.id, c.get('requestId')));
  });
  return c.json({ ok: true });
});

// Do not let a misspelled API URL fall through to the web app's HTML.
app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404));

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
  console.error('Unhandled API error', c.get('requestId'));
  return c.json({ error: 'Server error' }, 500);
});

// Vercel discovers src/app.ts. Only the standalone listener serves static files.
export default app;
