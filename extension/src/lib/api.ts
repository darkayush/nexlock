// Talks to the NexLock API as the extension's own session.
//
// - Every request carries `X-NexLock-Client: extension`. The server then returns
//   tokens in the response body instead of setting cookies, so this session is
//   separate from the website's (and they never rotate each other's tokens).
// - Cookies are never sent (credentials: 'omit').
// - An expired access token is refreshed once, then the request is retried.
import { local, session } from './storage.js';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** The login session ended (expired, revoked, or logged out elsewhere). */
export class SessionEndedError extends ApiError {}

export function apiBase(server: string): string {
  return `${server.replace(/\/+$/, '')}/api`;
}

async function send(server: string, method: string, path: string, body?: unknown, accessToken?: string) {
  let res: Response;
  try {
    res = await fetch(apiBase(server) + path, {
      method,
      credentials: 'omit',
      headers: {
        'X-NexLock-Client': 'extension',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(`Can't reach ${new URL(server).host}. Check the address and your connection.`, 0);
  }
  const data = await res.json().catch(() => ({}));
  return { res, data };
}

/** Requests that need no login (salt lookup, login itself). */
export async function publicRequest<T = any>(server: string, method: string, path: string, body?: unknown): Promise<T> {
  const { res, data } = await send(server, method, path, body);
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  return data as T;
}

let refreshing: Promise<string> | null = null;

async function refreshAccessToken(server: string): Promise<string> {
  const { refreshToken } = await local.get();
  if (!refreshToken) throw new SessionEndedError('Signed out. Log in again.', 401);

  const { res, data } = await send(server, 'POST', '/auth/refresh', { refreshToken });
  if (!res.ok || !data.accessToken || !data.refreshToken) {
    // The refresh token was rejected: this session is over
    await local.remove(['refreshToken']);
    await session.clear();
    throw new SessionEndedError(data.error || 'Your session ended. Log in again.', 401);
  }
  await local.set({ refreshToken: data.refreshToken });
  await session.set({ accessToken: data.accessToken });
  return data.accessToken as string;
}

/** Authenticated request; refreshes the access token once if it has expired. */
export async function authedRequest<T = any>(server: string, method: string, path: string, body?: unknown): Promise<T> {
  let { accessToken } = await session.get();
  if (!accessToken) accessToken = await (refreshing ??= refreshAccessToken(server).finally(() => (refreshing = null)));

  let { res, data } = await send(server, method, path, body, accessToken);
  if (res.status === 401) {
    accessToken = await (refreshing ??= refreshAccessToken(server).finally(() => (refreshing = null)));
    ({ res, data } = await send(server, method, path, body, accessToken));
  }
  if (res.status === 401) throw new SessionEndedError(data.error || 'Your session ended. Log in again.', 401);
  if (!res.ok) throw new ApiError(data.error || `Request failed (${res.status})`, res.status);
  return data as T;
}
