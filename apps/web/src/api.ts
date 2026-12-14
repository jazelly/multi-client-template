import { createApi, readResponse } from '@app/shared';

export { SignedOut, NeedsInvitation } from '@app/shared';

export async function request<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const body = init?.body;
  const form = body instanceof FormData;
  const res = await fetch(path, {
    method: init?.method ?? (body ? 'POST' : 'GET'),
    headers: body && !form ? { 'content-type': 'application/json' } : undefined,
    body: form ? body : JSON.stringify(body),
  });
  return readResponse<T>(res);
}

export const api = createApi(request);
