import { createDb, createPool, withTenant, sql, type Db, type Tx } from '@bw/db';
import { env } from './env';

/** bw_app (RLS enforced). Every read and write for a shop goes through tenant(). */
export const appPool = createPool(env.databaseUrl, 5);
export const appDb: Db = createDb(appPool);

/** Owner connection: claims outbox rows and lists shops. Never used to read or change shop data. */
export const adminPool = createPool(env.databaseUrlAdmin, 2);
export const adminDb: Db = createDb(adminPool);

export function tenant<T>(orgId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withTenant(appDb, { orgId, userId: null }, fn);
}

export interface ShopRef {
  id: string;
  timezone: string;
  plan: string;
}

/** Shops that should get scheduled work (not suspended), optionally only those in one time zone. */
export async function listShops(timezone?: string): Promise<ShopRef[]> {
  const res = await adminDb.execute<{ id: string; timezone: string; plan: string }>(sql`
    select o.id, coalesce(s.timezone, 'Asia/Kolkata') as timezone, o.plan
    from organizations o left join org_settings s on s.organization_id = o.id
    where o.status <> 'suspended' ${timezone ? sql`and coalesce(s.timezone, 'Asia/Kolkata') = ${timezone}` : sql``}
    order by o.created_at`);
  return res.rows;
}

export async function listTimezones(): Promise<string[]> {
  const res = await adminDb.execute<{ tz: string }>(sql`
    select distinct coalesce(s.timezone, 'Asia/Kolkata') as tz
    from organizations o left join org_settings s on s.organization_id = o.id where o.status <> 'suspended'`);
  const tzs = res.rows.map((r) => r.tz);
  return tzs.length ? tzs : ['Asia/Kolkata'];
}

export async function closeDb(): Promise<void> {
  await Promise.allSettled([appPool.end(), adminPool.end()]);
}
