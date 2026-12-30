/**
 * Runs drizzle migrations, then (idempotently) the security layer drizzle-kit cannot express:
 *  - roles: bw_app (API login, RLS enforced) and bw_service (NOLOGIN, granted to the migration owner)
 *  - ENABLE + FORCE row level security and a tenant_isolation policy on EVERY table with organization_id
 *  - bw_org_for_token(): SECURITY DEFINER lookup used by public QR / invoice / order-card pages
 *  - plan_limits rows
 * Connects with DATABASE_URL_ADMIN (the database owner).
 */
import { config } from 'dotenv';
import { resolve } from 'node:path';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { PLAN_LIMITS } from '../src/seed';

config({ path: resolve(__dirname, '../../../.env') });

const adminUrl = process.env.DATABASE_URL_ADMIN;
if (!adminUrl) throw new Error('DATABASE_URL_ADMIN is not set');
const appPassword = process.env.BW_APP_DB_PASSWORD;

const ORG = `nullif(current_setting('app.org_id', true), '')::uuid`;
const USER = `nullif(current_setting('app.user_id', true), '')`;

async function main() {
  const pool = new pg.Pool({
    connectionString: adminUrl,
    ssl: /sslmode=require|neon\.tech/.test(adminUrl!) ? { rejectUnauthorized: false } : undefined,
  });
  const db = drizzle(pool);
  console.log('> running drizzle migrations');
  await migrate(db, { migrationsFolder: resolve(__dirname, '../migrations') });

  const c = await pool.connect();
  try {
    await c.query('begin');
    console.log('> roles');
    await c.query(`do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'bw_service') then create role bw_service nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'bw_app') then create role bw_app login; end if;
    end $$;`);
    await c.query(`grant bw_service to current_user`);
    if (appPassword) {
      await c.query(`alter role bw_app with login password ${pg.escapeLiteral(appPassword)} nobypassrls`);
    }
    await c.query(`grant usage on schema public to bw_app`);
    await c.query(`grant select, insert, update, delete on all tables in schema public to bw_app`);
    await c.query(`grant usage, select on all sequences in schema public to bw_app`);
    await c.query(`alter default privileges in schema public grant select, insert, update, delete on tables to bw_app`);
    await c.query(`revoke all on table plan_limits from bw_app`);
    await c.query(`grant select on table plan_limits to bw_app`);

    console.log('> row level security');
    const { rows } = await c.query<{ table_name: string }>(`
      select table_name from information_schema.columns
      where table_schema = 'public' and column_name = 'organization_id'
      group by table_name order by table_name`);
    const tenantTables = rows.map((r) => r.table_name);
    for (const t of tenantTables) {
      const q = pg.escapeIdentifier(t);
      await c.query(`alter table ${q} enable row level security`);
      await c.query(`alter table ${q} force row level security`);
      await c.query(`drop policy if exists tenant_isolation on ${q}`);
      await c.query(`drop policy if exists service_access on ${q}`);
      if (t === 'memberships') {
        // a user's own memberships are readable before the shop is known (login)
        await c.query(`create policy tenant_isolation on ${q}
          using (organization_id = ${ORG} or user_id = ${USER})
          with check (organization_id = ${ORG})`);
      } else {
        await c.query(`create policy tenant_isolation on ${q}
          using (organization_id = ${ORG}) with check (organization_id = ${ORG})`);
      }
      await c.query(`create policy service_access on ${q} to bw_service using (true) with check (true)`);
    }
    // organizations: the row's own id is the tenant key
    await c.query(`alter table organizations enable row level security`);
    await c.query(`alter table organizations force row level security`);
    await c.query(`drop policy if exists tenant_isolation on organizations`);
    await c.query(`drop policy if exists service_access on organizations`);
    await c.query(`create policy tenant_isolation on organizations
      using (id = ${ORG} or id in (select organization_id from memberships where user_id = ${USER}))
      with check (id = ${ORG})`);
    await c.query(`create policy service_access on organizations to bw_service using (true) with check (true)`);

    console.log('> public token lookup');
    await c.query(`create or replace function bw_org_for_token(p_kind text, p_token text) returns uuid
      language sql stable security definer set search_path = public as $fn$
        select case p_kind
          when 'job' then (select organization_id from jobs where qr_token = p_token limit 1)
          when 'order' then (select organization_id from orders where public_token = p_token limit 1)
          when 'invoice' then (select organization_id from invoices where public_token = p_token limit 1)
        end
      $fn$`);
    await c.query(`revoke all on function bw_org_for_token(text, text) from public`);
    await c.query(`grant execute on function bw_org_for_token(text, text) to bw_app`);

    console.log('> plan limits');
    for (const p of PLAN_LIMITS) {
      await c.query(
        `insert into plan_limits (plan, label, price_paise, max_branches, max_staff, whatsapp_per_month, features)
         values ($1,$2,$3,$4,$5,$6,$7)
         on conflict (plan) do update set label = excluded.label, price_paise = excluded.price_paise,
           max_branches = excluded.max_branches, max_staff = excluded.max_staff,
           whatsapp_per_month = excluded.whatsapp_per_month, features = excluded.features`,
        [p.plan, p.label, p.pricePaise, p.maxBranches, p.maxStaff, p.whatsappPerMonth, JSON.stringify(p.features)],
      );
    }
    await c.query('commit');
    console.log(`> done: ${tenantTables.length} tenant tables protected by RLS`);
  } catch (err) {
    await c.query('rollback');
    throw err;
  } finally {
    c.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
