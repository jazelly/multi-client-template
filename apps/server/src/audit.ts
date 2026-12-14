import { randomUUID } from 'node:crypto';
import { db } from './db.js';
import { activity } from './schema.js';

export type Outcome = 'success' | 'denied' | 'failed' | 'cancelled';
export type Usage = NonNullable<typeof activity.$inferInsert.usage>;

export function audit(orgId: string, actorId: string, action: string, target: string, requestId?: string,
  outcome: Outcome = 'success', usage?: Usage) {
  return { id: randomUUID(), orgId, actorId, action, target, requestId, outcome, usage };
}

// Successful mutations write inside their transaction. A diagnostic failure must not mask a rejected request.
export async function record(event: ReturnType<typeof audit>) {
  try { await db.insert(activity).values(event); }
  catch { console.error('Activity write failed', event.requestId, event.action); }
}
