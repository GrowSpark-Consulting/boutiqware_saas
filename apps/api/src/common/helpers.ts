import { randomBytes, createHash } from 'node:crypto';
import { auditLogs, outboxEvents, notifications, type DbOrTx } from '@bw/db';

/** 32 random bytes, base64url. Public tokens are never ids or codes. */
export function newPublicToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Socket room for a public QR page (the token itself never travels as a room name). */
export function tokenRoom(token: string): string {
  return 'job:' + createHash('sha256').update(token).digest('hex').slice(0, 32);
}

export function hashPin(orgId: string, pin: string): string {
  return createHash('sha256').update(`${orgId}:${pin}`).digest('hex');
}

/** Domain event written in the same transaction as the change; the worker relays it. */
export async function emitEvent(
  tx: DbOrTx,
  ctx: { orgId: string },
  type: string,
  payload: Record<string, unknown>,
  opts: { delaySec?: number } = {},
): Promise<void> {
  const availableAt = opts.delaySec ? new Date(Date.now() + opts.delaySec * 1000) : undefined;
  await tx.insert(outboxEvents).values({ organizationId: ctx.orgId, type, payload, ...(availableAt ? { availableAt } : {}) });
}

export interface AuditActor {
  orgId: string;
  userId: string | null;
  userName: string;
  ip?: string;
  userAgent?: string;
}

/** Keys never kept or shown in the activity log: share-link tokens, PIN and password hashes, secrets. */
const SECRET_KEY = /(token|secret|password|hash|apikey|api_key)$|^(pin|scanpin)$/i;

/** Copy of a before/after value with secret-looking keys removed, at any depth. */
export function redactSecrets(v: unknown, depth = 0): unknown {
  if (v === null || typeof v !== 'object' || depth > 6) return v;
  if (Array.isArray(v)) return v.map((x) => redactSecrets(x, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (!SECRET_KEY.test(k)) out[k] = redactSecrets(x, depth + 1);
  return out;
}

export async function audit(
  tx: DbOrTx,
  ctx: AuditActor,
  action: string,
  entityType: string,
  entityId: string | null,
  opts: { description?: string; before?: unknown; after?: unknown } = {},
): Promise<void> {
  await tx.insert(auditLogs).values({
    organizationId: ctx.orgId,
    userId: ctx.userId,
    userName: ctx.userName,
    action,
    entityType,
    entityId,
    description: opts.description ?? null,
    before: (redactSecrets(opts.before ?? null) ?? null) as never,
    after: (redactSecrets(opts.after ?? null) ?? null) as never,
    ip: ctx.ip ?? null,
    userAgent: ctx.userAgent ?? null,
  });
}

export async function notify(
  tx: DbOrTx,
  orgId: string,
  n: { type: string; title: string; message: string; refType?: string; refId?: string; userId?: string | null },
) {
  const [row] = await tx
    .insert(notifications)
    .values({ organizationId: orgId, userId: n.userId ?? null, type: n.type, title: n.title, message: n.message, refType: n.refType ?? null, refId: n.refId ?? null })
    .returning();
  return row!;
}

export interface Paged<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
}

export function paged<T>(data: T[], total: number, page: number, pageSize: number): Paged<T> {
  return { data, total, page, pageSize };
}

/** Escape LIKE wildcards in user search text. */
export function likeTerm(s: string): string {
  return `%${s.replace(/[\\%_]/g, (m) => '\\' + m)}%`;
}

export function todayInTz(tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** Inclusive date range for dashboard filters (today, week, month, custom). */
export function rangeFor(
  range: string | undefined,
  tz: string,
  from?: string,
  to?: string,
  opts: { weekStartsSunday?: boolean } = {},
): { from: string; to: string } {
  const today = todayInTz(tz);
  const d = new Date(today + 'T00:00:00Z');
  const isDate = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
  if ((range === 'custom' || !range) && isDate(from) && isDate(to)) return from! <= to! ? { from: from!, to: to! } : { from: to!, to: from! };
  if (range === 'week') {
    const day = d.getUTCDay();
    const start = new Date(d);
    start.setUTCDate(d.getUTCDate() - (opts.weekStartsSunday ? day : (day + 6) % 7));
    return { from: start.toISOString().slice(0, 10), to: today };
  }
  if (range === 'month') return { from: today.slice(0, 8) + '01', to: today };
  if (range === 'year') return { from: today.slice(0, 5) + '01-01', to: today };
  if (range === 'all') return { from: '2000-01-01', to: today };
  return { from: today, to: today };
}

/** snake_case row from raw SQL -> camelCase */
const PG_TS = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?[+-]\d{2}(:\d{2})?$/;

/** Postgres text timestamp ("2026-12-14 11:24:17.73+00") -> ISO string */
export function pgTs(v: unknown): unknown {
  if (typeof v === 'string' && PG_TS.test(v)) return new Date(v.replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00')).toISOString();
  return v;
}

export function camelRow<T = Record<string, unknown>>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase())] = pgTs(v);
  return out as T;
}

export function camelRows<T = Record<string, unknown>>(rows: Record<string, unknown>[]): T[] {
  return rows.map((r) => camelRow<T>(r));
}
