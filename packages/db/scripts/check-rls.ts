/**
 * CI check: fails if any table with organization_id lacks forced RLS and a tenant policy,
 * then proves isolation end to end (shop A cannot read shop B) as the bw_app role.
 */
import { config } from 'dotenv';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

config({ path: resolve(__dirname, '../../../.env') });

async function main() {
  const admin = new pg.Client({ connectionString: process.env.DATABASE_URL_ADMIN });
  await admin.connect();
  const { rows } = await admin.query<{ table_name: string; rls: boolean; force: boolean; policies: number }>(`
    select c.table_name,
           cl.relrowsecurity as rls, cl.relforcerowsecurity as force,
           (select count(*)::int from pg_policies p where p.tablename = c.table_name and p.policyname = 'tenant_isolation') as policies
    from information_schema.columns c
    join pg_class cl on cl.relname = c.table_name and cl.relnamespace = 'public'::regnamespace
    where c.table_schema = 'public' and c.column_name = 'organization_id'
    group by c.table_name, cl.relrowsecurity, cl.relforcerowsecurity`);
  const bad = rows.filter((r) => !r.rls || !r.force || r.policies < 1);
  if (bad.length) {
    console.error('Tables without RLS policy:', bad.map((b) => b.table_name).join(', '));
    process.exit(1);
  }
  console.log(`RLS present on all ${rows.length} tenant tables`);

  // Isolation: two orgs, one customer each, read back as bw_app with org A selected.
  const a = randomUUID();
  const b = randomUUID();
  await admin.query('begin');
  for (const [id, n] of [[a, 'A'], [b, 'B']] as const) {
    await admin.query(`insert into organizations (id, name, slug, owner_user_id) values ($1, $2, $3, 'rls-check')`, [id, `RLS ${n}`, `rls-${id}`]);
    await admin.query(
      `insert into customers (id, organization_id, code, first_name, name, phone) values (gen_random_uuid(), $1, $2, $3, $3, $4)`,
      [id, `CUST-RLS-${n}`, `Customer ${n}`, `9${Date.now()}`.slice(0, 10) + n],
    );
  }
  await admin.query('commit');

  const app = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await app.connect();
  try {
    await app.query('begin');
    await app.query(`select set_config('app.org_id', $1, true)`, [a]);
    const seen = await app.query(`select organization_id from customers where code like 'CUST-RLS-%'`);
    const leaked = seen.rows.filter((r) => r.organization_id !== a);
    await app.query('rollback');
    await app.query('begin');
    const none = await app.query(`select count(*)::int as n from customers`);
    await app.query('rollback');
    if (leaked.length || seen.rows.length !== 1 || none.rows[0].n !== 0) {
      console.error('RLS isolation FAILED', { seen: seen.rows.length, leaked: leaked.length, withoutOrg: none.rows[0].n });
      process.exitCode = 1;
    } else {
      console.log('RLS isolation OK: org A sees only its own row; no org set sees nothing');
    }
  } finally {
    await app.end();
    await admin.query(`delete from organizations where id in ($1, $2)`, [a, b]);
    await admin.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
