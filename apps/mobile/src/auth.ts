import { createApi, readResponse, SignedOut, type AuthConfig } from '@app/shared';
import { AuthRequest, type DiscoveryDocument, ResponseType, TokenResponse, exchangeCodeAsync, makeRedirectUri, refreshAsync, revokeAsync } from 'expo-auth-session';
import appConfig from '../app.json';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

// Sign-in happens on the server's hosted page (OAuth authorization code with PKCE). The app keeps only the tokens:
// in the device keychain, or in local storage when it runs as a website (Expo web).
const WEB = Platform.OS === 'web';
/** The server: its API, and the OAuth issuer whose tokens it accepts. On a real phone, set EXPO_PUBLIC_API_URL to an
 *  address the phone can reach (localhost is the phone itself). */
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3100';
const SCOPES = ['openid', 'profile', 'email', 'offline_access'];
let clientId: string;
let discovery: DiscoveryDocument;
let resource: string;
let storageKey: string;

// Register the exact URI on the Vertile mobile client or the local demo issuer.
const redirectUri = WEB ? `${location.origin}/auth/callback` : makeRedirectUri({ scheme: appConfig.expo.scheme, path: 'auth/callback' });

const saved = WEB
  ? { get: async () => localStorage.getItem(storageKey), set: async (v: string) => localStorage.setItem(storageKey, v), clear: async () => localStorage.removeItem(storageKey) }
  : { get: () => SecureStore.getItemAsync(storageKey), set: (v: string) => SecureStore.setItemAsync(storageKey, v), clear: () => SecureStore.deleteItemAsync(storageKey) };

let tokens: TokenResponse | null = null;

export async function loadTokens() {
  const response = await fetch(API_URL + '/api/session/config');
  if (!response.ok) throw new Error('Cannot load sign-in settings.');
  const config: AuthConfig = await response.json();
  const available = config.products.filter(p => p.mobileClientId);
  const product = process.env.EXPO_PUBLIC_PRODUCT_ID
    ? available.find(p => p.id === process.env.EXPO_PUBLIC_PRODUCT_ID)
    : available.length === 1 ? available[0] : undefined;
  if (config.hosted && !product) throw new Error('Set EXPO_PUBLIC_PRODUCT_ID to a registered mobile product.');
  clientId = product?.mobileClientId ?? 'mobile';
  resource = product?.audience ?? config.audience;
  storageKey = 'multiclient.' + clientId + '.tokens';
  const oauth = (product?.issuer ?? API_URL) + '/api/auth/oauth2';
  const exchange = WEB && config.hosted ? API_URL + '/api/session/mobile' : oauth;
  discovery = { authorizationEndpoint: oauth + '/authorize', tokenEndpoint: exchange + '/token', revocationEndpoint: exchange + '/revoke' };
  const t = await saved.get();
  tokens = t ? new TokenResponse(JSON.parse(t)) : null;
  return !!tokens;
}

async function save(t: TokenResponse | null) {
  tokens = t;
  if (t) await saved.set(JSON.stringify(t.getRequestConfig()));
  else await saved.clear();
}

/** Opens the hosted sign-in page in the browser; resolves true once the person is back with tokens, false when they
 *  closed the page. */
export async function signIn() {
  // Tokens are issued for the server's API; the resource sets their audience.
  const request = new AuthRequest({ clientId, redirectUri, responseType: ResponseType.Code, scopes: SCOPES, usePKCE: true, extraParams: { resource } });
  const result = await request.promptAsync(discovery);
  if (result.type === 'error') throw new Error(result.params.error_description ?? result.error?.message ?? 'Sign-in failed');
  if (result.type !== 'success') return false;
  await save(await exchangeCodeAsync({ clientId, code: result.params.code, redirectUri, extraParams: { code_verifier: request.codeVerifier!, resource } }, discovery));
  return true;
}

/** A current access token, refreshed when it is about to expire; null when signed out. */
async function accessToken(): Promise<string | null> {
  if (!tokens) return null;
  if (!tokens.shouldRefresh()) return tokens.accessToken;
  if (!tokens.refreshToken) return null;
  const session = tokens;
  try {
    const fresh = await refreshAsync({ clientId, refreshToken: tokens.refreshToken, extraParams: { resource } }, discovery);
    if (tokens !== session) return null;
    await save(fresh);
  } catch {
    if (tokens === session) await save(null);
    return null;
  }
  return tokens?.accessToken ?? null;
}

export async function signOut() {
  const refreshToken = tokens?.refreshToken;
  await save(null);
  if (refreshToken) await revokeAsync({ clientId, token: refreshToken }, discovery).catch(() => {});
}

export { SignedOut };

export async function bearerHeaders() {
  const token = await accessToken();
  if (!token) throw new SignedOut();
  return { authorization: `Bearer ${token}` };
}

async function request<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const auth = await bearerHeaders();
  const session = tokens;
  const res = await fetch(`${API_URL}${path}`, {
    method: init?.method ?? (init?.body ? 'POST' : 'GET'),
    headers: { ...auth, ...(init?.body ? { 'content-type': 'application/json' } : {}) },
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  if (res.status === 401 && tokens === session) await save(null);
  return readResponse<T>(res);
}

export const api = createApi(request);
