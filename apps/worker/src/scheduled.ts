import { notifications, refreshCustomerMetrics, sql } from '@bw/db';
import { adminDb, listShops, tenant } from './db';
import { refreshPersonStats } from './handlers/stats';
import { log } from './log';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export type ScheduledKind = 'crm-nightly' | 'overdue-alert' | 'payroll-reminder' | 'hourly';

/** Runs one scheduled job for every shop in a time zone (or all shops for 'hourly'). One shop failing does not stop the rest. */
export async function runScheduled(kind: ScheduledKind, tz?: string): Promise<string> {
  if (kind === 'hourly') await maintenance();
  const shops = await listShops(kind === 'hourly' ? undefined : tz);
  let ok = 0;
  for (const shop of shops) {
    try {
      if (kind === 'crm-nightly') await tenant(shop.id, (tx) => refreshCustomerMetrics(tx, shop.id, null, shop.timezone));
      else if (kind === 'overdue-alert') await overdueAlert(shop.id, shop.timezone);
      else if (kind === 'payroll-reminder') await payrollReminder(shop.id, shop.timezone);
      else await refreshPersonStats(shop.id);
      ok++;
    } catch (err) {
      log.error(`scheduled ${kind} failed`, err, { orgId: shop.id });
    }
  }
  return `${kind}${tz ? ` (${tz})` : ''}: ${ok}/${shops.length} shops`;
}

/** 08:00: one notification per shop per day listing orders past their delivery date (same rule as the Overdue tab). */
export async function overdueAlert(orgId: string, tz: string): Promise<boolean> {
  return tenant(orgId, async (tx) => {
    const today = sql`(now() at time zone ${tz})::date`;
    const already = await tx.execute(sql`
      select 1 from notifications where type = 'overdue' and (created_at at time zone ${tz})::date = ${today} limit 1`);
    if (already.rows.length) return false;
    const res = await tx.execute<{ n: number; codes: string[] | null }>(sql`
      select count(*)::int as n, (array_agg(code order by delivery_date, code))[1:5] as codes
      from orders where deleted_at is null and status not in ('delivered', 'cancelled') and delivery_date < ${today}`);
    const n = Number(res.rows[0]?.n ?? 0);
    if (!n) return false;
    const codes = (res.rows[0]?.codes ?? []).map((c) => `#${c}`);
    const more = n > codes.length ? ` and ${n - codes.length} more` : '';
    await tx.insert(notifications).values({
      organizationId: orgId,
      userId: null,
      type: 'overdue',
      title: 'Overdue orders',
      message: `${n} order${n === 1 ? ' is' : 's are'} past the delivery date: ${codes.join(', ')}${more}.`,
      refType: 'orders',
      refId: '__overdue',
    });
    return true;
  });
}

/** Monthly: remind the owner when last month's payroll is not generated for every active staff member. */
export async function payrollReminder(orgId: string, tz: string): Promise<boolean> {
  return tenant(orgId, async (tx) => {
    const p = await tx.execute<{ y: number; m: number }>(sql`
      select extract(year from d)::int as y, extract(month from d)::int as m
      from (select ((now() at time zone ${tz})::date - interval '1 month') as d) x`);
    const y = Number(p.rows[0]!.y);
    const m = Number(p.rows[0]!.m);
    const refId = `${y}-${String(m).padStart(2, '0')}`;
    const already = await tx.execute(sql`select 1 from notifications where type = 'payroll' and ref_id = ${refId} limit 1`);
    if (already.rows.length) return false;
    const res = await tx.execute<{ missing: number }>(sql`
      select count(*)::int as missing from people p
      where p.deleted_at is null and p.is_active
        and not exists (select 1 from salaries s where s.person_id = p.id and s.year = ${y} and s.month = ${m})`);
    const missing = Number(res.rows[0]?.missing ?? 0);
    if (!missing) return false;
    await tx.insert(notifications).values({
      organizationId: orgId,
      userId: null,
      type: 'payroll',
      title: 'Payroll reminder',
      message: `Payroll for ${MONTHS[m - 1]} ${y} is not generated yet for ${missing} staff member${missing === 1 ? '' : 's'}.`,
      refType: 'payroll',
      refId,
    });
    return true;
  });
}

/**
 * Hourly bookkeeping on the outbox (owner connection, no shop data read): events stuck in
 * 'processing' for 15 minutes (a worker died mid-event) go back to pending; finished events
 * older than 14 days are deleted. Public links are signed with an expiry, so nothing to expire.
 */
export async function maintenance(): Promise<void> {
  const stuck = await adminDb.execute(sql`
    update outbox_events set status = 'pending', updated_at = now()
    where status = 'processing' and updated_at < now() - interval '15 minutes'`);
  const old = await adminDb.execute(sql`
    delete from outbox_events where status = 'done' and processed_at < now() - interval '14 days'`);
  if (stuck.rowCount || old.rowCount) log.info('outbox maintenance', { requeued: stuck.rowCount, deleted: old.rowCount });
}
