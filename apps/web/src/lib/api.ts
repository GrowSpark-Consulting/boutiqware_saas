'use client';

import { useAppStore } from './store';

/** Error from the API: { error: { code, message, details } } (or Better Auth's { code, message }). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

type Query = Record<string, string | number | boolean | null | undefined>;

function qs(q?: Query): string {
  if (!q) return '';
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

async function parse<T>(res: Response): Promise<T> {
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const e = body?.error ?? body ?? {};
    const err = new ApiError(res.status, e.code ?? `HTTP_${res.status}`, e.message ?? 'Something went wrong. Please try again.', e.details ?? {});
    if (res.status === 401 && typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
    }
    throw err;
  }
  return body as T;
}

/**
 * Calls /api/v1 through the web app's proxy (same origin, so the HTTP-only session cookie is
 * sent automatically). The shop is never sent from here: the API takes it from the session.
 * Only the chosen branch travels as a header, and the API checks it belongs to the shop.
 */
export async function api<T = unknown>(method: string, path: string, opts: { query?: Query; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const branchId = useAppStore.getState().branchId;
  if (branchId) headers['x-branch-id'] = branchId;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`/api/v1${path}${qs(opts.query)}`, {
    method,
    headers,
    credentials: 'same-origin',
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  return parse<T>(res);
}

export const get = <T>(path: string, query?: Query) => api<T>('GET', path, { query });
export const post = <T>(path: string, body?: unknown) => api<T>('POST', path, { body: body ?? {} });
export const patch = <T>(path: string, body?: unknown) => api<T>('PATCH', path, { body: body ?? {} });
export const put = <T>(path: string, body?: unknown) => api<T>('PUT', path, { body: body ?? {} });
export const del = <T>(path: string) => api<T>('DELETE', path);

function branchHeaders(): Record<string, string> {
  const branchId = useAppStore.getState().branchId;
  return branchId ? { 'x-branch-id': branchId } : {};
}

/** Sends a file as the raw request body (e.g. the customers .xlsx import). */
export async function uploadRaw<T>(path: string, file: File): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method: 'POST',
    headers: { ...branchHeaders(), 'content-type': file.type || 'application/octet-stream' },
    credentials: 'same-origin',
    body: file,
  });
  return parse<T>(res);
}

/** Downloads a file response (e.g. an Excel export or a PDF) and saves it with the given name. */
export async function download(path: string, filename: string, query?: Query): Promise<void> {
  const res = await fetch(`/api/v1${path}${qs(query)}`, { headers: branchHeaders(), credentials: 'same-origin' });
  if (!res.ok) await parse(res);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Better Auth endpoints (cookie session). */
export async function authCall<T = unknown>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`/api/auth${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  });
  return parse<T>(res);
}
