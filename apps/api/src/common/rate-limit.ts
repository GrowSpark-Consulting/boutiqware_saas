import { AppError } from './errors';

/** Small fixed-window limiter for public endpoints (per IP and per token). */
const buckets = new Map<string, { count: number; reset: number }>();

export function rateLimit(key: string, limit: number, windowMs = 60_000): void {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    if (buckets.size > 50_000) {
      for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k);
    }
    return;
  }
  b.count++;
  if (b.count > limit) throw new AppError('RATE_LIMITED', 'Too many requests. Please wait a moment.', 429);
}
