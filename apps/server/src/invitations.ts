import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt } from 'drizzle-orm';
import { HTTPException } from 'hono/http-exception';
import { db } from './db.js';
import { webOrigin } from './products.js';
import { activity, invitations, members, user } from './schema.js';
import { audit, record } from './audit.js';

const digest = (code: string) => createHash('sha256').update(code).digest('hex');
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function invite(tx: Transaction, orgId: string, product: string, roleKey: string, actorId: string,
  recipient?: string, requestId?: string) {
  const code = randomBytes(32).toString('base64url');
  const [link] = await tx.insert(invitations).values({
    digest: digest(code), orgId, product, roleKey, recipient, expiresAt: new Date(Date.now() + 86_400_000),
  }).returning({ id: invitations.id });
  await tx.insert(activity).values(audit(orgId, actorId, 'invite.create', link.id, requestId));
  return webOrigin + '/?product=' + encodeURIComponent(product) + '#invite=' + code;
}

export async function join(code: string, userId: string, product: string, requestId: string,
  external?: { name: string; email: string | null }) {
  const local = !external && (await db.select({ email: user.email, verified: user.emailVerified })
    .from(user).where(eq(user.id, userId)))[0];
  const email = external?.email ?? (local && local.verified ? local.email : null);
  const [link] = await db.select().from(invitations).where(and(
    eq(invitations.digest, digest(code)), eq(invitations.product, product), gt(invitations.expiresAt, new Date()),
  ));
  if (!link) throw new HTTPException(403, { message: 'Invitation unavailable for this account.' });
  if (link.recipient && link.recipient !== email?.trim().toLowerCase()) {
    await record(audit(link.orgId, userId, 'invite.accept', link.id, requestId, 'denied'));
    throw new HTTPException(403, { message: 'Sign in with the verified address that received this invitation.' });
  }
  await db.transaction(async tx => {
    const [claimed] = await tx.delete(invitations).where(and(eq(invitations.id, link.id),
      gt(invitations.expiresAt, new Date()))).returning();
    if (!claimed) throw new HTTPException(403, { message: 'Invitation no longer available.' });
    if (external) await tx.insert(user).values({ id: userId, name: external.name }).onConflictDoNothing();
    const [added] = await tx.insert(members).values({ userId, orgId: link.orgId, roleKey: link.roleKey }).onConflictDoNothing().returning();
    if (!added) throw new HTTPException(409, { message: 'This account already belongs to a workspace.' });
    await tx.insert(activity).values(audit(link.orgId, userId, 'invite.accept', link.id, requestId));
  }).catch(async error => {
    await record(audit(link.orgId, userId, 'invite.accept', link.id, requestId,
      error instanceof HTTPException ? 'denied' : 'failed'));
    throw error;
  });
}
