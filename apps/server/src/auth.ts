import { oauthProvider } from '@better-auth/oauth-provider';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { jwt } from 'better-auth/plugins';
import { hosted } from './products.js';
import { db } from './db.js';
import * as schema from './schema.js';

export const AUTH_URL = process.env.BETTER_AUTH_URL!;
export const CLIENT_ORIGINS = (process.env.CLIENT_ORIGINS ?? '').split(',').filter(Boolean);

/** The phone app (native and Expo web): a public OAuth client (PKCE, no secret) that skips the consent screen.
 *  Registered by seed.ts. */
export const MOBILE_CLIENT = {
  clientId: 'mobile',
  redirectUris: ['multiclient://auth/callback', 'exp://localhost:8081/--/auth/callback', 'http://localhost:8081/auth/callback'],
};

// The demo provider seeds OAuth resources on construction. Never start it on a Vertile server.
export const auth = hosted ? undefined : betterAuth({
  database: drizzleAdapter(db, { provider: 'pg', schema }),
  // The jwt plugin signs OAuth access tokens; its own /token endpoint is off because OAuth issues the tokens.
  disabledPaths: ['/token'],
  // Sign-ins are created by seed.ts (or your own admin screen), never self-registered.
  emailAndPassword: { enabled: true, disableSignUp: true },
  trustedOrigins: CLIENT_ORIGINS,
  plugins: [
    jwt({ disableSettingJwtHeader: true, jwt: { issuer: AUTH_URL } }),
    // Web and desktop use the session cookie. The phone app opens /sign-in in the browser and gets tokens back
    // through OAuth with PKCE.
    oauthProvider({
      loginPage: '/sign-in',
      consentPage: '/sign-in',
      // The API is the one protected resource (RFC 8707): the phone app sends it as `resource`, and its access
      // tokens carry it as the audience. Clients must be linked to it in oauth_client_resource (seed.ts does that).
      resources: [{ identifier: AUTH_URL, name: 'API' }],
    }),
  ],
});

/** Create a sign-in for an email and password; sign-up is closed, so this goes through the internal adapter. */
export async function createLogin(email: string, name: string, password: string) {
  if (!auth) throw new Error('Local credentials are disabled with Vertile.');
  const ctx = await auth.$context;
  const u = await ctx.internalAdapter.createUser(
    { email: email.toLowerCase(), name, emailVerified: true },
    { method: 'admin' },
  );
  await ctx.internalAdapter.linkAccount({ userId: u.id, providerId: 'credential', accountId: u.id, password: await ctx.password.hash(password) });
  return u.id;
}
