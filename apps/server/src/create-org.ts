import { randomUUID } from 'node:crypto';
import { DEFAULT_ROLES } from '@app/shared';
import { db, sql } from './db';
import { invite } from './invitations';
import { products } from './products';
import { orgs, roles } from './schema';

const [product, name] = process.argv.slice(2);
if (!name || !products.some(p => p.id === product)) throw new Error('Supply a registered product ID and a workspace name.');
const orgId = randomUUID();
const link = await db.transaction(async tx => {
  await tx.insert(orgs).values({ id: orgId, name });
  await tx.insert(roles).values(DEFAULT_ROLES.map(role => ({ ...role, orgId })));
  return invite(tx, orgId, product, 'owner', 'bootstrap');
});
console.log('Private owner invitation (single use, expires in 24 hours):', link);
await sql.end();
