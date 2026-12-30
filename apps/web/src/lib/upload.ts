'use client';

import { ApiError, get, post } from './api';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const ALLOWED = /^(image\/(png|jpe?g|webp|gif)|application\/pdf)$/;

/**
 * Uploads one file to storage. The API signs a short-lived upload URL for this shop
 * (R2 in production, a signed local endpoint in development); the bytes go straight there.
 * Returns the storage key, which is what we save on records.
 */
export async function uploadFile(file: File, entityType?: string): Promise<{ key: string }> {
  if (!ALLOWED.test(file.type)) throw new ApiError(400, 'VALIDATION', 'Only images (PNG, JPG, WEBP, GIF) and PDFs are allowed.');
  if (file.size > MAX_UPLOAD_BYTES) throw new ApiError(400, 'VALIDATION', `${file.name} is larger than 10 MB.`);
  const up = await post<{ key: string; uploadUrl: string; method: string; headers: Record<string, string> }>('/files/upload-url', {
    fileName: file.name,
    mime: file.type,
    size: file.size,
    entityType: entityType ?? null,
  });
  const res = await fetch(up.uploadUrl, { method: up.method || 'PUT', headers: up.headers, body: file });
  if (!res.ok) throw new ApiError(res.status, 'UPLOAD_FAILED', `Could not upload ${file.name}. Please try again.`);
  return { key: up.key };
}

/** Signed, short-lived URL to show a stored file. */
export async function fileUrl(key: string): Promise<string | null> {
  try {
    const r = await get<{ url: string | null }>('/files/url', { key });
    return r.url;
  } catch {
    return null;
  }
}
