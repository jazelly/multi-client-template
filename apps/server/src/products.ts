import type { Product } from '@app/shared';
import { z } from 'zod';

export const webOrigin = process.env.WEB_ORIGIN || 'http://localhost:5173';
export const apiOrigin = process.env.BETTER_AUTH_URL!;
export const cookieKey = process.env.BETTER_AUTH_SECRET!;
const production = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';

function checkOrigin(value: string) {
  const url = new URL(value);
  const local = !production && url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.origin !== value || (!local && url.protocol !== 'https:')) throw new Error('Use exact HTTPS origins or local development URLs.');
}

const registrations = z.array(z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/).refine(id => id !== 'local'),
  name: z.string().trim().min(1),
  webClientId: z.string().trim().min(1),
  mobileClientId: z.string().trim().min(1).optional(),
  issuer: z.string(),
  audience: z.string().optional(),
  callback: z.string().optional(),
  secretEnv: z.string().optional(),
})).parse(JSON.parse(process.env.VERTILE_PRODUCTS || '[]'));

export const hosted = registrations.length > 0;
if (!hosted && (production || process.env.VERTILE_AUTH_URL)) throw new Error('Configure VERTILE_PRODUCTS for Vertile Auth.');
if (hosted) {
  checkOrigin(webOrigin);
  checkOrigin(apiOrigin);
  if (!process.env.WEB_ORIGIN || !cookieKey || cookieKey.length < 32 || (production && cookieKey.startsWith('dev-only-'))) {
    throw new Error('Set WEB_ORIGIN and a private BETTER_AUTH_SECRET (32+ characters).');
  }
}

const clients = new Set<string>();
export const products = registrations.map(p => {
  const { issuer } = p;
  if (registrations.filter(other => other.issuer === issuer).length !== 1) {
    throw new Error('Register a separate Vertile issuer for each product.');
  }
  checkOrigin(issuer);
  const audience = p.audience ?? apiOrigin;
  checkOrigin(audience);
  const base = webOrigin + '/api/session/callback';
  const callback = p.callback ?? base + '/' + p.id;
  if (callback !== base && callback !== base + '/' + p.id) throw new Error('Invalid callback for ' + p.id);
  for (const id of [p.webClientId, p.mobileClientId]) {
    if (!id) continue;
    if (clients.has(id)) throw new Error('Use unique client IDs across registered products.');
    clients.add(id);
  }
  const secret = p.secretEnv && process.env[p.secretEnv];
  if ((p.secretEnv && !secret) || registrations.filter(other => other.id === p.id).length !== 1) {
    throw new Error('Check product IDs and client secrets.');
  }
  return { id: p.id, name: p.name, webClientId: p.webClientId, mobileClientId: p.mobileClientId, issuer, audience, callback, secret };
});
export const publicProducts: Product[] = products.map(({ secret, ...product }) => ({ ...product, headless: !!secret }));
