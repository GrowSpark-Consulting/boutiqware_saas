import { sql } from '@bw/db';
import { adminDb } from './db';
import type { OutboxEvent } from './events';

export interface ClaimedEvent extends OutboxEvent {
  attempts: number;
}

/**
 * Claims up to `limit` due events. SKIP LOCKED lets several workers poll at once without taking
 * the same event. Runs on the owner connection because events of every shop are claimed here;
 * the events are then handled inside each shop's own RLS transaction.
 */
export async function claimEvents(limit: number): Promise<ClaimedEvent[]> {
  const res = await adminDb.execute<{ id: string; organization_id: string; type: string; payload: Record<string, unknown>; attempts: number }>(sql`
    update outbox_events set status = 'processing', attempts = attempts + 1, updated_at = now()
    where id in (
      select id from outbox_events
      where status = 'pending' and available_at <= now()
      order by available_at, id
      limit ${limit}
      for update skip locked)
    returning id, organization_id, type, payload, attempts`);
  return res.rows.map((r) => ({ id: r.id, organizationId: r.organization_id, type: r.type, payload: r.payload ?? {}, attempts: Number(r.attempts) }));
}

export async function markDone(id: string): Promise<void> {
  await adminDb.execute(sql`
    update outbox_events set status = 'done', processed_at = now(), last_error = null, updated_at = now() where id = ${id}`);
}

export async function markFailed(id: string, error: string): Promise<void> {
  await adminDb.execute(sql`
    update outbox_events set status = 'failed', last_error = ${error.slice(0, 1000)}, updated_at = now() where id = ${id}`);
}

/** Back to pending after a failure: retried after 30 s, 2 min, 4.5 min, 8 min (attempts² x 30 s). */
export async function markRetry(id: string, attempts: number, error: string): Promise<void> {
  await adminDb.execute(sql`
    update outbox_events
    set status = 'pending', last_error = ${error.slice(0, 1000)}, updated_at = now(),
        available_at = now() + make_interval(secs => ${attempts * attempts * 30})
    where id = ${id}`);
}

/** Return claimed events untouched (the queue could not take them). */
export async function release(ids: string[]): Promise<void> {
  if (!ids.length) return;
  await adminDb.execute(sql`
    update outbox_events set status = 'pending', attempts = greatest(attempts - 1, 0), updated_at = now()
    where id in (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})`);
}
