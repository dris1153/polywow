export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export const UNAUTHORIZED_EVENT = 'polywow:unauthorized';

/** JSON request to our own server. A 401 tells the app to show the login form again. */
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (res.status === 401) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, (body as { error?: string } | null)?.error ?? `HTTP ${res.status}`);
  return body as T;
}

export const post = <T = { ok: boolean }>(path: string, body: object = {}) =>
  api<T>(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
