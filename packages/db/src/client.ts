import { AsyncLocalStorage } from 'node:async_hooks';
import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema';

// int8 (count(*), bigint sums) as JS numbers. Money stays well below 2^53 paise.
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)));
// numeric as JS numbers for raw SQL aggregates
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type DbOrTx = Db | Tx;

export function createPool(connectionString: string, max = 10): pg.Pool {
  return new pg.Pool({
    connectionString,
    max,
    idleTimeoutMillis: 120_000,
    connectionTimeoutMillis: 15_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
    ssl: /sslmode=require|sslmode=verify-full|neon\.tech/.test(connectionString) ? { rejectUnauthorized: false } : undefined,
  });
}

export function createDb(pool: pg.Pool): Db {
  return drizzle(pool, { schema });
}

export interface TenantScope {
  orgId: string;
  userId?: string | null;
}

interface Store {
  tx: Tx;
  orgId: string;
  afterCommit: Array<() => void | Promise<void>>;
}
const als = new AsyncLocalStorage<Store>();

/**
 * Runs fn inside one transaction with app.org_id set (transaction-scoped, safe with PgBouncer
 * transaction pooling). RLS policies read app.org_id, so a query cannot see another shop's rows
 * even if the code forgets a filter. Nested calls for the same org reuse the outer transaction.
 */
export async function withTenant<T>(db: Db, scope: TenantScope, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const current = als.getStore();
  if (current && current.orgId === scope.orgId) return fn(current.tx);

  const afterCommit: Store['afterCommit'] = [];
  const result = await db.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.org_id', ${scope.orgId}, true), set_config('app.user_id', ${scope.userId ?? ''}, true)`,
    );
    return als.run({ tx, orgId: scope.orgId, afterCommit }, () => fn(tx));
  });
  for (const cb of afterCommit) {
    try {
      await cb();
    } catch (err) {
      console.error('[afterCommit] callback failed', err);
    }
  }
  return result;
}

/** Queue work (socket emits, cache busts) to run only after the surrounding tenant transaction commits. */
export function onCommit(cb: () => void | Promise<void>): void {
  const store = als.getStore();
  if (store) store.afterCommit.push(cb);
  else void Promise.resolve().then(cb);
}

/** Runs fn with only app.user_id set (used before the user's shop is known). */
export async function withUser<T>(db: Db, userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    return fn(tx);
  });
}

/** Atomically increments and returns the next value of an org counter. */
export async function nextCounter(tx: DbOrTx, orgId: string, key: string, period = ''): Promise<number> {
  const res = await tx.execute<{ value: number }>(sql`
    insert into org_counters (id, organization_id, key, period, value)
    values (gen_random_uuid(), ${orgId}, ${key}, ${period}, 1)
    on conflict (organization_id, key, period) do update set value = org_counters.value + 1
    returning value`);
  return Number(res.rows[0]!.value);
}

/** Org id that owns a public token (QR / order card / invoice). SECURITY DEFINER function, see migrate.ts. */
export async function orgForPublicToken(db: Db, kind: 'job' | 'order' | 'invoice', token: string): Promise<string | null> {
  const res = await db.execute<{ org: string | null }>(sql`select bw_org_for_token(${kind}, ${token}) as org`);
  return res.rows[0]?.org ?? null;
}
