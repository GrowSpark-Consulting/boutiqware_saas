import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import {
  and, desc, eq, isNull, sql, nextCounter, refreshCustomerMetrics,
  customers, customerBlacklistEvents, customerSizeProfiles, customerSizeProfileHistory, customerMetrics, orgSettings, users,
  type Tx,
} from '@bw/db';
import { counterKeys, formatCustomerCode, nextTierProgress, OPEN_STATUSES, DEFAULT_CRM_RULES, TIER_DISCOUNT, type Tier } from '@bw/domain';
import type { customerInput, customerUpdate, blacklistInput, sizeProfileInput, sizeProfileUpdate, z } from '@bw/contracts';
import { DbService } from '../../common/db.service';
import type { TenantContext } from '../../common/context';
import { AppError, conflict, notFound } from '../../common/errors';
import { audit, camelRow, camelRows, likeTerm, paged } from '../../common/helpers';

type CustomerInput = z.infer<typeof customerInput>;

/** Phone numbers are compared without spaces, dashes or brackets. */
export function normalizePhone(p: string): string {
  return p.replace(/[\s()-]/g, '');
}

function displayName(salutation: string | null | undefined, first: string, last: string | null | undefined) {
  return [salutation, first, last].map((s) => (s ?? '').trim()).filter(Boolean).join(' ');
}

const blankToNull = (v: unknown) => (v === '' ? null : v);

export interface CustomerListQuery {
  page: number;
  pageSize: number;
  search?: string;
  segment?: string;
  blacklisted?: string;
  sort?: string;
}

@Injectable()
export class CustomersService {
  constructor(private readonly dbs: DbService) {}

  // ---------- list / search ----------
  list(ctx: TenantContext, q: CustomerListQuery) {
    return this.dbs.tx(ctx, async (tx) => {
      const where = sql`c.deleted_at is null
        ${q.search ? sql`and (c.name ilike ${likeTerm(q.search)} or c.phone ilike ${likeTerm(q.search)} or c.code ilike ${likeTerm(q.search)})` : sql``}
        ${q.segment === 'Blacklisted' ? sql`and c.is_blacklisted` : q.segment && q.segment !== 'all' ? sql`and coalesce(m.segment, 'Inactive') = ${q.segment}` : sql``}
        ${q.blacklisted === 'true' ? sql`and c.is_blacklisted` : q.blacklisted === 'false' ? sql`and not c.is_blacklisted` : sql``}`;
      const order =
        q.sort === 'oldest' ? sql`c.created_at asc`
        : q.sort === 'name' ? sql`c.name asc`
        : q.sort === 'spent' ? sql`coalesce(m.total_spent_paise,0) desc, c.created_at desc`
        : sql`c.created_at desc`;
      const rows = await tx.execute(sql`
        select c.id, c.code, c.salutation, c.first_name, c.last_name, c.name, c.phone, c.whatsapp, c.email, c.city,
               c.is_blacklisted, c.created_at, c.address_line1, c.address_line2, c.state, c.pincode,
               coalesce(m.delivered_orders,0)::int delivered_orders,
               coalesce(o.total_orders,0)::int total_orders, coalesce(o.pending_orders,0)::int pending_orders,
               coalesce(p.paid,0)::bigint total_paid_paise, coalesce(p.cnt,0)::int payments_count,
               p.last_payment_at, p.last_payment_paise,
               coalesce(m.segment,'Inactive') segment, coalesce(m.tier,'Member') tier, coalesce(m.loyalty_points,0) loyalty_points,
               coalesce(m.total_spent_paise,0) total_spent_paise
        from customers c
        left join customer_metrics m on m.customer_id = c.id
        left join lateral (
          select count(*) filter (where status <> 'cancelled') total_orders,
                 count(*) filter (where status not in ('delivered','cancelled')) pending_orders
          from orders where customer_id = c.id and deleted_at is null) o on true
        left join lateral (
          select sum(amount_paise) paid, count(*) cnt, max(paid_at) last_payment_at,
                 (array_agg(amount_paise order by paid_at desc))[1] last_payment_paise
          from payments where customer_id = c.id and deleted_at is null) p on true
        where ${where}
        order by ${order}
        limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`);
      const totalRes = await tx.execute<{ total: number }>(sql`
        select count(*)::int total from customers c left join customer_metrics m on m.customer_id = c.id where ${where}`);
      return paged(camelRows(rows.rows), Number(totalRes.rows[0]!.total), q.page, q.pageSize);
    });
  }

  /** Small result set for the customer picker in the order form. */
  options(ctx: TenantContext, search?: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const rows = await tx.execute(sql`
        select c.id, c.code, c.name, c.phone, c.whatsapp, c.is_blacklisted, coalesce(m.tier,'Member') tier
        from customers c left join customer_metrics m on m.customer_id = c.id
        where c.deleted_at is null
          ${search ? sql`and (c.name ilike ${likeTerm(search)} or c.phone ilike ${likeTerm(search)} or c.code ilike ${likeTerm(search)})` : sql``}
        order by c.created_at desc limit 20`);
      return camelRows(rows.rows);
    });
  }

  findByPhone(ctx: TenantContext, phone: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [c] = await tx.select().from(customers).where(and(eq(customers.phone, normalizePhone(phone)), isNull(customers.deletedAt)));
      return c ?? null;
    });
  }

  stats(ctx: TenantContext) {
    return this.dbs.tx(ctx, async (tx) => {
      const r = await tx.execute(sql`
        select
          (select count(*)::int from customers where deleted_at is null) total_customers,
          (select count(distinct customer_id)::int from orders where deleted_at is null and status <> 'cancelled') active_customers,
          (select count(*)::int from customers where deleted_at is null
             and date_trunc('month', created_at at time zone ${ctx.timezone}) = date_trunc('month', now() at time zone ${ctx.timezone})) new_this_month,
          (select count(*)::int from customers where deleted_at is null and is_blacklisted) blacklisted,
          (select coalesce(sum(amount_paise),0)::bigint from payments where deleted_at is null) total_payments_paise,
          (select coalesce(round(avg(amount_paise)),0)::bigint from payments where deleted_at is null) average_payment_paise,
          (select count(*)::int from payments where deleted_at is null) payment_count`);
      const segments = await tx.execute<{ segment: string; count: number }>(sql`
        select coalesce(m.segment,'Inactive') segment, count(*)::int count
        from customers c left join customer_metrics m on m.customer_id = c.id
        where c.deleted_at is null group by 1`);
      const top = await tx.execute(sql`
        select c.id, c.code, c.name, c.phone, sum(p.amount_paise)::bigint total_paid_paise, count(*)::int payment_count
        from payments p join customers c on c.id = p.customer_id
        where p.deleted_at is null and c.deleted_at is null
        group by c.id order by 5 desc limit 5`);
      return {
        ...camelRow(r.rows[0]!),
        segments: Object.fromEntries(segments.rows.map((s) => [s.segment, Number(s.count)])),
        topCustomers: camelRows(top.rows),
      };
    });
  }

  // ---------- single customer ----------
  get(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const r = await tx.execute(sql`
        select c.*, b.name branch_name from customers c left join branches b on b.id = c.branch_id
        where c.id = ${id} and c.deleted_at is null`);
      if (!r.rows[0]) throw notFound('Customer');
      const [m] = await tx.select().from(customerMetrics).where(eq(customerMetrics.customerId, id));
      const [settings] = await tx.select({ crmRules: orgSettings.crmRules }).from(orgSettings);
      const rules = { ...DEFAULT_CRM_RULES, ...(settings?.crmRules ?? {}) };
      const blacklistHistory = await tx
        .select({
          id: customerBlacklistEvents.id,
          action: customerBlacklistEvents.action,
          reason: customerBlacklistEvents.reason,
          notes: customerBlacklistEvents.notes,
          createdAt: customerBlacklistEvents.createdAt,
          byName: users.name,
        })
        .from(customerBlacklistEvents)
        .leftJoin(users, eq(users.id, customerBlacklistEvents.byUserId))
        .where(eq(customerBlacklistEvents.customerId, id))
        .orderBy(desc(customerBlacklistEvents.createdAt));
      const points = m?.loyaltyPoints ?? 0;
      const tier = (m?.tier ?? 'Member') as Tier;
      return {
        ...camelRow(r.rows[0]),
        metrics: m ?? null,
        loyalty: { points, tier, discountPercent: TIER_DISCOUNT[tier], progress: nextTierProgress(points, rules) },
        blacklistHistory,
      };
    });
  }

  private values(b: Partial<CustomerInput>) {
    const v: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(b)) if (val !== undefined) v[k] = blankToNull(val);
    if (typeof b.phone === 'string') v.phone = normalizePhone(b.phone);
    if (typeof b.whatsapp === 'string' && b.whatsapp) v.whatsapp = normalizePhone(b.whatsapp);
    return v;
  }

  /** Used by the customers screen, the order form's quick add and import. */
  async createInTx(tx: Tx, ctx: TenantContext, b: CustomerInput) {
    const v = this.values(b);
    const dup = await tx.select({ id: customers.id, name: customers.name, code: customers.code }).from(customers)
      .where(and(eq(customers.phone, v.phone as string), isNull(customers.deletedAt)));
    if (dup[0]) throw conflict('DUPLICATE_PHONE', `${dup[0].name} (${dup[0].code}) already uses this phone number.`, { customerId: dup[0].id });
    const now = new Date();
    const { key, period } = counterKeys.customer(now, ctx.timezone);
    const seq = await nextCounter(tx, ctx.orgId, key, period);
    const [row] = await tx
      .insert(customers)
      .values({
        ...(v as object),
        organizationId: ctx.orgId,
        branchId: (v.branchId as string | null | undefined) ?? ctx.branchId ?? null,
        code: formatCustomerCode(period, seq),
        firstName: b.firstName.trim(),
        phone: v.phone as string,
        name: displayName(b.salutation, b.firstName, b.lastName),
        createdBy: ctx.userId,
      })
      .returning();
    await tx.insert(customerMetrics).values({ organizationId: ctx.orgId, customerId: row!.id, segment: 'Inactive' });
    await audit(tx, ctx, 'CREATE', 'customer', row!.id, { description: `Customer ${row!.name} (${row!.code}) added`, after: row });
    return row!;
  }

  create(ctx: TenantContext, b: CustomerInput) {
    return this.dbs.tx(ctx, (tx) => this.createInTx(tx, ctx, b));
  }

  update(ctx: TenantContext, id: string, b: z.infer<typeof customerUpdate>) {
    return this.dbs.tx(ctx, async (tx) => {
      const [before] = await tx.select().from(customers).where(and(eq(customers.id, id), isNull(customers.deletedAt)));
      if (!before) throw notFound('Customer');
      const v = this.values(b);
      if (v.phone && v.phone !== before.phone) {
        const dup = await tx.select({ id: customers.id, name: customers.name }).from(customers)
          .where(and(eq(customers.phone, v.phone as string), isNull(customers.deletedAt)));
        if (dup[0]) throw conflict('DUPLICATE_PHONE', `${dup[0].name} already uses this phone number.`, { customerId: dup[0].id });
      }
      const merged = { ...before, ...v } as typeof before;
      v.name = displayName(merged.salutation, merged.firstName, merged.lastName);
      const [row] = await tx.update(customers).set(v).where(eq(customers.id, id)).returning();
      await audit(tx, ctx, 'UPDATE', 'customer', id, { description: `Customer ${row!.name} updated`, before, after: row });
      return row!;
    });
  }

  remove(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const open = await tx.execute<{ n: number }>(sql`
        select count(*)::int n from orders where customer_id = ${id} and deleted_at is null
          and status in (${sql.join(OPEN_STATUSES.map((s) => sql`${s}`), sql`, `)})`);
      if (Number(open.rows[0]!.n) > 0)
        throw new AppError('CUSTOMER_HAS_OPEN_ORDERS', 'This customer has open orders. Deliver or cancel them first.', 409);
      const [row] = await tx.update(customers).set({ deletedAt: new Date() }).where(and(eq(customers.id, id), isNull(customers.deletedAt))).returning();
      if (!row) throw notFound('Customer');
      await audit(tx, ctx, 'DELETE', 'customer', id, { description: `Customer ${row.name} (${row.code}) deleted`, before: row });
      return { ok: true };
    });
  }

  setBlacklist(ctx: TenantContext, id: string, blacklisted: boolean, b: Partial<z.infer<typeof blacklistInput>>) {
    return this.dbs.tx(ctx, async (tx) => {
      const [row] = await tx
        .update(customers)
        .set({ isBlacklisted: blacklisted })
        .where(and(eq(customers.id, id), isNull(customers.deletedAt), eq(customers.isBlacklisted, !blacklisted)))
        .returning();
      if (!row) {
        const [exists] = await tx.select({ id: customers.id }).from(customers).where(and(eq(customers.id, id), isNull(customers.deletedAt)));
        if (!exists) throw notFound('Customer');
        throw conflict('NO_CHANGE', blacklisted ? 'Customer is already blacklisted.' : 'Customer is not blacklisted.');
      }
      await tx.insert(customerBlacklistEvents).values({
        organizationId: ctx.orgId,
        customerId: id,
        action: blacklisted ? 'blacklisted' : 'unblacklisted',
        reason: b.reason ?? null,
        notes: b.notes ?? null,
        byUserId: ctx.userId,
      });
      await audit(tx, ctx, blacklisted ? 'BLACKLIST' : 'UNBLACKLIST', 'customer', id, {
        description: `${row.name} ${blacklisted ? 'blacklisted' : 'removed from blacklist'}${b.reason ? `: ${b.reason}` : ''}`,
      });
      return row;
    });
  }

  // ---------- related data ----------
  orders(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const rows = await tx.execute(sql`
        select o.id, o.code, o.order_date, o.delivery_date, o.status, o.payment_status, o.total_min_paise, o.total_max_paise,
               o.final_amount_paise, o.total_paid_paise, o.pricing_locked, o.is_rush,
               (select count(*)::int from garments g where g.order_id = o.id and g.deleted_at is null) garment_count
        from orders o where o.customer_id = ${id} and o.deleted_at is null
        order by o.order_date desc`);
      return camelRows(rows.rows);
    });
  }

  payments(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const rows = await tx.execute(sql`
        select p.*, o.code order_code from payments p join orders o on o.id = p.order_id
        where p.customer_id = ${id} and p.deleted_at is null order by p.paid_at desc`);
      return camelRows(rows.rows);
    });
  }

  paymentStats(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const totals = await tx.execute(sql`
        select coalesce(sum(amount_paise),0)::bigint total_paid_paise, count(*)::int payment_count,
               max(paid_at) last_payment_at, (array_agg(amount_paise order by paid_at desc))[1] last_payment_paise,
               (array_agg(method order by paid_at desc))[1] last_payment_method
        from payments where customer_id = ${id} and deleted_at is null`);
      const byMethod = await tx.execute<{ method: string; amount: number; count: number }>(sql`
        select method, sum(amount_paise)::bigint amount, count(*)::int count
        from payments where customer_id = ${id} and deleted_at is null group by method`);
      const due = await tx.execute(sql`
        select coalesce(sum(greatest(coalesce(final_amount_paise, total_min_paise) - total_paid_paise, 0)),0)::bigint balance_min_paise,
               coalesce(sum(greatest(coalesce(final_amount_paise, total_max_paise) - total_paid_paise, 0)),0)::bigint balance_max_paise
        from orders where customer_id = ${id} and deleted_at is null and status <> 'cancelled'`);
      const trends = await tx.execute(sql`
        select to_char(date_trunc('month', paid_at at time zone ${ctx.timezone}), 'YYYY-MM') as month,
               sum(amount_paise)::bigint amount_paise, count(*)::int count
        from payments where customer_id = ${id} and deleted_at is null
        group by 1 order by 1 desc limit 12`);
      return {
        ...camelRow(totals.rows[0]!),
        ...camelRow(due.rows[0]!),
        byMethod: Object.fromEntries(byMethod.rows.map((m) => [m.method, { amountPaise: Number(m.amount), count: Number(m.count) }])),
        trends: camelRows(trends.rows),
      };
    });
  }

  auditTrail(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const rows = await tx.execute(sql`
        select a.id, a.action, a.entity_type, a.entity_id, a.description, a.user_name, a.created_at
        from audit_logs a
        where (a.entity_type = 'customer' and a.entity_id = ${id})
           or (a.entity_type = 'size_profile' and a.entity_id in (select id::text from customer_size_profiles where customer_id = ${id}))
        order by a.created_at desc limit 200`);
      return camelRows(rows.rows);
    });
  }

  // ---------- CRM ----------
  crm(ctx: TenantContext, q: { segment?: string; search?: string }) {
    return this.dbs.tx(ctx, async (tx) => {
      const rows = await tx.execute(sql`
        select c.id, c.code, c.name, c.phone, c.city, c.address_line1, c.is_blacklisted,
               coalesce(m.segment,'Inactive') segment, coalesce(m.tier,'Member') tier, coalesce(m.loyalty_points,0) loyalty_points,
               coalesce(m.total_orders,0) total_orders, coalesce(m.delivered_orders,0) delivered_orders,
               coalesce(m.total_spent_paise,0) total_spent_paise, coalesce(m.total_paid_paise,0) total_paid_paise,
               m.last_order_at, m.refreshed_at
        from customers c left join customer_metrics m on m.customer_id = c.id
        where c.deleted_at is null
          ${q.segment === 'Blacklisted' ? sql`and c.is_blacklisted` : q.segment && q.segment !== 'all' ? sql`and coalesce(m.segment,'Inactive') = ${q.segment}` : sql``}
          ${q.search ? sql`and (c.name ilike ${likeTerm(q.search)} or c.phone ilike ${likeTerm(q.search)})` : sql``}
        order by coalesce(m.total_spent_paise,0) desc, c.name asc
        limit 1000`);
      const agg = await tx.execute(sql`
        select count(*)::int customers,
               count(*) filter (where coalesce(m.segment,'Inactive') <> 'Inactive')::int active,
               count(*) filter (where coalesce(m.segment,'Inactive') in ('VIP','High value'))::int high_value_vip,
               count(*) filter (where c.is_blacklisted)::int blacklisted,
               count(*) filter (where coalesce(m.segment,'Inactive') = 'VIP')::int vip,
               count(*) filter (where coalesce(m.segment,'Inactive') = 'High value')::int high_value,
               count(*) filter (where coalesce(m.segment,'Inactive') = 'Regular')::int regular,
               count(*) filter (where coalesce(m.segment,'Inactive') = 'New')::int new,
               count(*) filter (where coalesce(m.segment,'Inactive') = 'Inactive')::int inactive,
               coalesce(sum(m.loyalty_points),0)::int total_points,
               coalesce(round(avg(nullif(m.total_spent_paise,0))),0)::bigint avg_spend_paise,
               max(m.refreshed_at) refreshed_at
        from customers c left join customer_metrics m on m.customer_id = c.id where c.deleted_at is null`);
      return { stats: camelRow(agg.rows[0]!), customers: camelRows(rows.rows) };
    });
  }

  refreshCrm(ctx: TenantContext) {
    return this.dbs.tx(ctx, async (tx) => ({ refreshed: await refreshCustomerMetrics(tx, ctx.orgId, null, ctx.timezone) }));
  }

  // ---------- size profiles (versioned) ----------
  sizeProfiles(ctx: TenantContext, customerId: string) {
    return this.dbs.tx(ctx, (tx) =>
      tx
        .select()
        .from(customerSizeProfiles)
        .where(and(eq(customerSizeProfiles.customerId, customerId), isNull(customerSizeProfiles.deletedAt)))
        .orderBy(sql`${customerSizeProfiles.lastUsedAt} desc nulls last`, desc(customerSizeProfiles.updatedAt)),
    );
  }

  /** Every customer's size profiles, newest activity first, for the Measurements screen. */
  listAllSizeProfiles(ctx: TenantContext, q: { search?: string; garmentType?: string; page?: number; pageSize?: number }) {
    return this.dbs.tx(ctx, async (tx) => {
      const page = Math.max(1, Number(q.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(q.pageSize) || 12));
      const where = sql`p.deleted_at is null and c.deleted_at is null
        ${q.search ? sql`and (c.name ilike ${likeTerm(q.search)} or c.phone ilike ${likeTerm(q.search)} or c.code ilike ${likeTerm(q.search)} or p.name ilike ${likeTerm(q.search)})` : sql``}
        ${q.garmentType ? sql`and p.garment_type = ${q.garmentType}` : sql``}`;
      const rows = await tx.execute(sql`
        select p.*, c.name as customer_name, c.code as customer_code, c.phone as customer_phone,
               (select count(*)::int from jsonb_object_keys(p.measurements)) as measurement_count
        from customer_size_profiles p join customers c on c.id = p.customer_id
        where ${where}
        order by p.last_used_at desc nulls last, p.updated_at desc
        limit ${pageSize} offset ${(page - 1) * pageSize}`);
      const [{ total }] = (await tx.execute<{ total: number }>(sql`select count(*)::int total from customer_size_profiles p join customers c on c.id = p.customer_id where ${where}`)).rows;
      const types = await tx.execute<{ garment_type: string }>(sql`select distinct p.garment_type from customer_size_profiles p join customers c on c.id = p.customer_id where p.deleted_at is null and c.deleted_at is null order by 1`);
      return { ...paged(camelRows(rows.rows), Number(total), page, pageSize), garmentTypes: types.rows.map((t) => t.garment_type) };
    });
  }

  getSizeProfile(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [p] = await tx.select().from(customerSizeProfiles).where(and(eq(customerSizeProfiles.id, id), isNull(customerSizeProfiles.deletedAt)));
      if (!p) throw notFound('Size profile');
      const history = await tx
        .select()
        .from(customerSizeProfileHistory)
        .where(eq(customerSizeProfileHistory.profileId, id))
        .orderBy(desc(customerSizeProfileHistory.version));
      return { ...p, history };
    });
  }

  async createSizeProfileInTx(tx: Tx, ctx: TenantContext, customerId: string, b: z.infer<typeof sizeProfileInput>) {
    const [cust] = await tx.select({ id: customers.id }).from(customers).where(and(eq(customers.id, customerId), isNull(customers.deletedAt)));
    if (!cust) throw notFound('Customer');
    const { reason, ...rest } = b;
    const [row] = await tx
      .insert(customerSizeProfiles)
      .values({ ...rest, organizationId: ctx.orgId, customerId, version: 1 })
      .returning();
    await tx.insert(customerSizeProfileHistory).values({
      organizationId: ctx.orgId,
      profileId: row!.id,
      version: 1,
      measurements: row!.measurements,
      changedBy: ctx.userId,
      changedByName: ctx.userName,
      reason: reason ?? 'Created',
    });
    await audit(tx, ctx, 'CREATE', 'size_profile', row!.id, { description: `Size profile "${row!.name}" saved`, after: row });
    return row!;
  }

  createSizeProfile(ctx: TenantContext, customerId: string, b: z.infer<typeof sizeProfileInput>) {
    return this.dbs.tx(ctx, (tx) => this.createSizeProfileInTx(tx, ctx, customerId, b));
  }

  updateSizeProfile(ctx: TenantContext, id: string, b: z.infer<typeof sizeProfileUpdate>) {
    return this.dbs.tx(ctx, async (tx) => {
      const [before] = await tx.select().from(customerSizeProfiles).where(and(eq(customerSizeProfiles.id, id), isNull(customerSizeProfiles.deletedAt)));
      if (!before) throw notFound('Size profile');
      const { reason, ...rest } = b;
      const changed = rest.measurements !== undefined && JSON.stringify(rest.measurements) !== JSON.stringify(before.measurements);
      const [row] = await tx
        .update(customerSizeProfiles)
        .set({ ...rest, ...(changed ? { version: before.version + 1 } : {}) })
        .where(eq(customerSizeProfiles.id, id))
        .returning();
      if (changed)
        await tx.insert(customerSizeProfileHistory).values({
          organizationId: ctx.orgId,
          profileId: id,
          version: row!.version,
          measurements: row!.measurements,
          changedBy: ctx.userId,
          changedByName: ctx.userName,
          reason: reason ?? null,
        });
      await audit(tx, ctx, 'UPDATE', 'size_profile', id, {
        description: `Size profile "${row!.name}" updated${changed ? ` to v${row!.version}` : ''}`,
        before,
        after: row,
      });
      return row!;
    });
  }

  removeSizeProfile(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [row] = await tx
        .update(customerSizeProfiles)
        .set({ deletedAt: new Date() })
        .where(and(eq(customerSizeProfiles.id, id), isNull(customerSizeProfiles.deletedAt)))
        .returning();
      if (!row) throw notFound('Size profile');
      await audit(tx, ctx, 'DELETE', 'size_profile', id, { description: `Size profile "${row.name}" deleted` });
      return { ok: true };
    });
  }

  /** Called when an order garment uses a profile. */
  async markProfileUsed(tx: Tx, id: string) {
    await tx
      .update(customerSizeProfiles)
      .set({ usageCount: sql`${customerSizeProfiles.usageCount} + 1`, lastUsedAt: new Date() })
      .where(eq(customerSizeProfiles.id, id));
  }

  useSizeProfile(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      await this.markProfileUsed(tx, id);
      return { ok: true };
    });
  }

  // ---------- Excel export / import (same columns as the live system) ----------
  async exportXlsx(ctx: TenantContext): Promise<Buffer> {
    const rows = await this.dbs.tx(ctx, async (tx) => {
      const r = await tx.execute(sql`
        select c.*, coalesce(m.total_orders,0) total_orders, coalesce(m.total_spent_paise,0) total_spent_paise,
               coalesce(m.total_paid_paise,0) total_paid_paise, coalesce(m.segment,'Inactive') segment
        from customers c left join customer_metrics m on m.customer_id = c.id
        where c.deleted_at is null order by c.created_at asc`);
      return camelRows<Record<string, any>>(r.rows); // eslint-disable-line @typescript-eslint/no-explicit-any
    });
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Customers');
    ws.columns = [
      { header: 'Customer ID', key: 'code', width: 18 },
      { header: 'Name', key: 'name', width: 26 },
      { header: 'Salutation', key: 'salutation', width: 10 },
      { header: 'First Name', key: 'firstName', width: 16 },
      { header: 'Last Name', key: 'lastName', width: 16 },
      { header: 'Phone', key: 'phone', width: 15 },
      { header: 'WhatsApp', key: 'whatsapp', width: 15 },
      { header: 'Email', key: 'email', width: 24 },
      { header: 'Address Line 1', key: 'addressLine1', width: 28 },
      { header: 'Address Line 2', key: 'addressLine2', width: 20 },
      { header: 'City', key: 'city', width: 14 },
      { header: 'State', key: 'state', width: 14 },
      { header: 'Pincode', key: 'pincode', width: 10 },
      { header: 'Notes', key: 'notes', width: 24 },
      { header: 'Segment', key: 'segment', width: 12 },
      { header: 'Total Orders', key: 'totalOrders', width: 12 },
      { header: 'Total Spent (₹)', key: 'spent', width: 14 },
      { header: 'Total Paid (₹)', key: 'paid', width: 14 },
      { header: 'Created At', key: 'created', width: 14 },
    ];
    ws.getRow(1).font = { bold: true };
    const fmtDate = new Intl.DateTimeFormat('en-IN', { timeZone: ctx.timezone });
    for (const c of rows)
      ws.addRow({
        ...c,
        // paise -> rupees for display in Excel; exact because both are integers (2 decimals at most)
        spent: Number(c.totalSpentPaise) / 100,
        paid: Number(c.totalPaidPaise) / 100,
        created: c.createdAt ? fmtDate.format(new Date(c.createdAt)) : '',
      });
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  async importXlsx(ctx: TenantContext, file: Buffer) {
    if (!file?.length) throw new AppError('NO_FILE', 'Please upload an Excel file.', 400);
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(file as unknown as ArrayBuffer);
    } catch {
      throw new AppError('BAD_FILE', 'That file is not a valid .xlsx workbook.', 400);
    }
    const ws = wb.worksheets[0];
    if (!ws || ws.rowCount < 2) throw new AppError('EMPTY_FILE', 'The Excel file is empty or formatted incorrectly.', 400);
    if (ws.rowCount > 5001) throw new AppError('TOO_MANY_ROWS', 'Import up to 5,000 customers at a time.', 400);

    const headers: Record<string, number> = {};
    ws.getRow(1).eachCell((cell, col) => (headers[String(cell.text).trim().toLowerCase()] = col));
    const cell = (row: ExcelJS.Row, ...names: string[]) => {
      for (const n of names) {
        const col = headers[n.toLowerCase()];
        if (col) {
          const t = String(row.getCell(col).text ?? '').trim();
          if (t) return t;
        }
      }
      return '';
    };

    const imported: { code: string; name: string; phone: string }[] = [];
    const errors: string[] = [];
    for (let i = 2; i <= ws.rowCount; i++) {
      const row = ws.getRow(i);
      if (!row.hasValues) continue;
      const full = cell(row, 'Name');
      const firstName = cell(row, 'First Name', 'firstName') || full.split(' ')[0] || '';
      const phone = cell(row, 'Phone', 'phone').replace(/\D/g, '').slice(-10);
      if (!firstName || !phone) {
        errors.push(`Row ${i}: skipped, missing name or phone.`);
        continue;
      }
      if (phone.length !== 10) {
        errors.push(`Row ${i}: skipped, invalid phone number ${phone} (must be 10 digits).`);
        continue;
      }
      const dob = cell(row, 'DOB', 'Date of Birth');
      const input: CustomerInput = {
        salutation: cell(row, 'Salutation') || null,
        firstName,
        lastName: cell(row, 'Last Name', 'lastName') || null,
        phone,
        whatsapp: cell(row, 'WhatsApp', 'whatsapp').replace(/\D/g, '').slice(-10) || phone,
        email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cell(row, 'Email')) ? cell(row, 'Email') : null,
        dob: /^\d{4}-\d{2}-\d{2}$/.test(dob) ? dob : null,
        addressLine1: cell(row, 'Address Line 1', 'Address') || null,
        addressLine2: cell(row, 'Address Line 2') || null,
        city: cell(row, 'City') || null,
        state: cell(row, 'State') || null,
        pincode: cell(row, 'Pincode', 'zip').replace(/\D/g, '').slice(0, 6) || null,
        notes: cell(row, 'Notes') || 'Imported via Excel',
      };
      try {
        // each row in its own transaction so one bad row does not undo the others
        const c = await this.dbs.tx(ctx, (tx) => this.createInTx(tx, ctx, input));
        imported.push({ code: c.code, name: c.name, phone: c.phone });
      } catch (e) {
        errors.push(`Row ${i}: ${e instanceof AppError && e.code === 'DUPLICATE_PHONE' ? `${firstName} (${phone}) already exists.` : (e as Error).message}`);
      }
    }
    return { importedCount: imported.length, errorCount: errors.length, errors, imported };
  }
}
