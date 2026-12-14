// Types and rules every client and the server share. Source is imported directly (no build step): Vite, Metro and
// tsx all compile TypeScript from the workspace.

export * from './access';

export interface Note {
  id: string;
  text: string;
  authorName: string;
  fileName: string | null;
  createdAt: string;
}

/** GET /api/me */
export interface Me {
  chatModel: string | null;
  user: { id: string; name: string; email: string | null };
  org: { id: string; name: string };
  role: { key: string; name: string; permissions: string[] };
}

export interface MemberSummary {
  id: string;
  name: string;
  roleKey: string;
}

export interface Product {
  id: string;
  name: string;
  webClientId: string;
  mobileClientId?: string;
  headless: boolean;
  issuer: string;
  audience: string;
  callback: string;
}

export interface AuthConfig {
  hosted: boolean;
  audience: string;
  products: Product[];
  uploadLimitMiB: number;
}

export interface PendingInvite {
  id: string;
  roleKey: string;
  recipient: string | null;
  expiresAt: string;
}

export interface Activity {
  requestId: string | null;
  outcome: string;
  usage: { model: string; inputTokens: number | null; outputTokens: number | null; costUsd: number | null } | null;
  actor: string;
  actorId: string;
  action: string;
  target: string;
  createdAt: string;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code: string, readonly requestId?: string) {
    super(message);
  }
}
export class SignedOut extends ApiError {
  constructor(message = 'Sign in again.', requestId?: string) { super(message, 401, 'signed_out', requestId); }
}
export class NeedsInvitation extends ApiError {}

export async function readResponse<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => null);
  const requestId = response.headers.get('x-request-id') ?? data?.requestId;
  if (response.ok && data !== null) return data as T;
  const message = data?.message ?? data?.error ?? 'Request failed (' + response.status + ')';
  if (response.status === 401) throw new SignedOut(message, requestId);
  const Failure = data?.code === 'membership_required' ? NeedsInvitation : ApiError;
  const detail = response.status >= 500 && requestId ? message + ' (Request ' + requestId + ')' : message;
  throw new Failure(detail, response.status, data?.code ?? 'invalid_response', requestId);
}

type Request = <T>(path: string, init?: { method?: string; body?: unknown }) => Promise<T>;

/** Clients supply their own session cookie or bearer token. */
export const createApi = (request: Request) => ({
  config: () => request<AuthConfig>('/api/session/config'),
  join: (code: string) => request('/api/join', { body: { code } }),
  invite: (role: string, recipient?: string) => request<{ url: string }>('/api/invitations', { body: { role, recipient } }),
  invitations: () => request<PendingInvite[]>('/api/invitations'),
  revoke: (id: string) => request('/api/invitations/' + encodeURIComponent(id), { method: 'DELETE' }),
  activity: () => request<Activity[]>('/api/activity'),
  me: () => request<Me>('/api/me'),
  members: () => request<MemberSummary[]>('/api/members'),
  notes: () => request<Note[]>('/api/notes'),
  addNote: (text: string) => request<{ ok: true }>('/api/notes', { method: 'POST', body: { text } }),
  deleteNote: (id: string) => request<{ ok: true }>(`/api/notes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
});
