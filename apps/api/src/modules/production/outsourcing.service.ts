import { Injectable } from '@nestjs/common';
import { eq, sql, outsourcingVendors, outsourcingJobs, sourcingItems, garments, orders, type Tx } from '@bw/db';
import type { vendorInput, outsourcingInput, sourcingInput, z } from '@bw/contracts';
import { DbService } from '../../common/db.service';
import { StorageService } from '../../common/storage.service';
import type { TenantContext } from '../../common/context';
import { AppError, conflict, notFound } from '../../common/errors';
import { audit, camelRow, camelRows, likeTerm, paged, todayInTz } from '../../common/helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

export interface SourcingQuery {
  search?: string;
  status?: string;
  priority?: string;
  type?: string;
  due?: 'overdue' | 'urgent' | 'soon';
}

/** Vendors, outsourcing jobs (garments sent to outside vendors) and sourcing (things to buy per order). */
@Injectable()
export class OutsourcingService {
  constructor(
    private readonly dbs: DbService,
    private readonly storage: StorageService,
  ) {}

  // ---------------- vendors ----------------
  listVendors(ctx: TenantContext, q: { search?: string; active?: string }) {
    return this.dbs.tx(ctx, async (tx) => {
      const r = await tx.execute(sql`
        select v.*, count(j.id)::int total_jobs,
               count(j.id) filter (where j.status not in ('completed','received'))::int active_jobs,
               coalesce(sum(j.amount_paise),0)::bigint total_amount_paise
        from outsourcing_vendors v left join outsourcing_jobs j on j.vendor_id = v.id
        where true ${q.search ? sql`and (v.name ilike ${likeTerm(q.search)} or v.mobile ilike ${likeTerm(q.search)} or v.specialization ilike ${likeTerm(q.search)})` : sql``}
          ${q.active === 'true' ? sql`and v.is_active` : sql``}
        group by v.id order by v.name`);
      return camelRows(r.rows);
    });
  }

  createVendor(ctx: TenantContext, b: z.infer<typeof vendorInput>) {
    return this.dbs.tx(ctx, async (tx) => {
      const [v] = await tx.insert(outsourcingVendors).values({ ...b, organizationId: ctx.orgId }).returning();
      await audit(tx, ctx, 'CREATE', 'vendor', v!.id, { description: `Vendor ${v!.name} added`, after: v });
      return v!;
    });
  }

  updateVendor(ctx: TenantContext, id: string, b: Partial<z.infer<typeof vendorInput>>) {
    return this.dbs.tx(ctx, async (tx) => {
      const [v] = await tx.update(outsourcingVendors).set(b).where(eq(outsourcingVendors.id, id)).returning();
      if (!v) throw notFound('Vendor');
      await audit(tx, ctx, 'UPDATE', 'vendor', id, { description: `Vendor ${v.name} updated`, after: v });
      return v;
    });
  }

  removeVendor(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [{ n }] = (await tx.execute<{ n: number }>(sql`select count(*)::int n from outsourcing_jobs where vendor_id = ${id}`)).rows;
      if (Number(n) > 0) throw conflict('VENDOR_IN_USE', 'This vendor has outsourcing jobs. Mark the vendor inactive instead.');
      const [v] = await tx.delete(outsourcingVendors).where(eq(outsourcingVendors.id, id)).returning();
      if (!v) throw notFound('Vendor');
      await audit(tx, ctx, 'DELETE', 'vendor', id, { description: `Vendor ${v.name} deleted`, before: v });
      return { ok: true };
    });
  }

  // ---------------- outsourcing jobs ----------------
  /** Vendor, order and garment must be this shop's own (RLS hides other shops' rows). */
  private async checkLinks(tx: Tx, b: { orderId?: string | null; garmentId?: string | null; vendorId?: string | null }) {
    if (b.vendorId) {
      const [v] = await tx.select({ id: outsourcingVendors.id }).from(outsourcingVendors).where(eq(outsourcingVendors.id, b.vendorId));
      if (!v) throw new AppError('BAD_VENDOR', 'Vendor not found.', 400);
    }
    if (b.orderId) {
      const [o] = await tx.select({ id: orders.id }).from(orders).where(eq(orders.id, b.orderId));
      if (!o) throw new AppError('BAD_ORDER', 'Order not found.', 400);
    }
    if (b.garmentId) {
      const [g] = await tx.select({ orderId: garments.orderId }).from(garments).where(eq(garments.id, b.garmentId));
      if (!g) throw new AppError('BAD_GARMENT', 'Garment not found.', 400);
      if (b.orderId && g.orderId !== b.orderId) throw new AppError('BAD_GARMENT', 'The garment does not belong to the selected order.', 400);
      return { orderId: g.orderId };
    }
    return {};
  }

  private ownKey(ctx: TenantContext, key?: string | null) {
    if (!key) return key ?? null;
    if (/^https?:\/\//.test(key) || key.startsWith(`org/${ctx.orgId}/`)) return key;
    throw new AppError('BAD_FILE_KEY', 'Invalid file reference.', 400);
  }

  listOutsourcing(ctx: TenantContext, q: { page: number; pageSize: number; search?: string; status?: string; vendorId?: string }) {
    return this.dbs.tx(ctx, async (tx) => {
      const today = todayInTz(ctx.timezone);
      const where = sql`true
        ${q.status && q.status !== 'all' ? (q.status === 'overdue' ? sql`and j.expected_date < ${today}::date and j.status not in ('completed','received')` : sql`and j.status = ${q.status}`) : sql``}
        ${q.vendorId ? sql`and j.vendor_id = ${q.vendorId}` : sql``}
        ${q.search ? sql`and (v.name ilike ${likeTerm(q.search)} or o.code ilike ${likeTerm(q.search)} or g.name ilike ${likeTerm(q.search)} or c.name ilike ${likeTerm(q.search)} or j.description ilike ${likeTerm(q.search)} or j.notes ilike ${likeTerm(q.search)})` : sql``}`;
      const from = sql`from outsourcing_jobs j join outsourcing_vendors v on v.id = j.vendor_id
        left join orders o on o.id = j.order_id left join garments g on g.id = j.garment_id left join customers c on c.id = o.customer_id`;
      const r = await tx.execute(sql`
        select j.*, v.name vendor_name, v.mobile vendor_mobile, v.specialization vendor_specialization,
               o.code order_code, g.name garment_name, c.name customer_name,
               (j.expected_date < ${today}::date and j.status not in ('completed','received')) is_overdue
        ${from} where ${where} order by j.given_date desc, j.created_at desc
        limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`);
      const [{ total }] = (await tx.execute<{ total: number }>(sql`select count(*)::int total ${from} where ${where}`)).rows;
      const [stats] = (
        await tx.execute(sql`
          select count(*)::int total,
                 count(*) filter (where status = 'given')::int given, count(*) filter (where status = 'in_progress')::int in_progress,
                 count(*) filter (where status = 'received')::int received, count(*) filter (where status = 'completed')::int completed,
                 count(*) filter (where status = 'pending')::int pending,
                 count(*) filter (where expected_date < ${today}::date and status not in ('completed','received'))::int overdue,
                 coalesce(sum(amount_paise),0)::bigint total_amount_paise
          from outsourcing_jobs`)
      ).rows;
      const data = await Promise.all(camelRows<Row>(r.rows).map(async (x) => ({ ...x, imageUrl: await this.storage.downloadUrl(x.imageKey) })));
      return { ...paged(data, Number(total), q.page, q.pageSize), stats: camelRow(stats!) };
    });
  }

  createOutsourcing(ctx: TenantContext, b: z.infer<typeof outsourcingInput>) {
    return this.dbs.tx(ctx, async (tx) => {
      const link = await this.checkLinks(tx, b);
      const [row] = await tx
        .insert(outsourcingJobs)
        .values({ ...b, ...link, imageKey: this.ownKey(ctx, b.imageKey), organizationId: ctx.orgId, createdBy: ctx.userId })
        .returning();
      await audit(tx, ctx, 'CREATE', 'outsourcing', row!.id, { description: 'Garment sent to vendor', after: row });
      return row!;
    });
  }

  updateOutsourcing(ctx: TenantContext, id: string, b: Partial<z.infer<typeof outsourcingInput>>) {
    return this.dbs.tx(ctx, async (tx) => {
      const link = await this.checkLinks(tx, b);
      const patch: Row = { ...b, ...link };
      if (b.imageKey !== undefined) patch.imageKey = this.ownKey(ctx, b.imageKey);
      if ((b.status === 'received' || b.status === 'completed') && b.returnedDate === undefined) patch.returnedDate = todayInTz(ctx.timezone);
      else if (b.status && b.status !== 'received' && b.status !== 'completed' && b.returnedDate === undefined) patch.returnedDate = null; // sent back out: no longer returned
      const [row] = await tx.update(outsourcingJobs).set(patch).where(eq(outsourcingJobs.id, id)).returning();
      if (!row) throw notFound('Outsourcing job');
      await audit(tx, ctx, 'UPDATE', 'outsourcing', id, { description: `Outsourcing status ${row.status}`, after: row });
      return row;
    });
  }

  removeOutsourcing(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [row] = await tx.delete(outsourcingJobs).where(eq(outsourcingJobs.id, id)).returning();
      if (!row) throw notFound('Outsourcing job');
      await audit(tx, ctx, 'DELETE', 'outsourcing', id, { before: row });
      return { ok: true };
    });
  }

  // ---------------- sourcing ----------------
  /** Filters shared by the list and the PDF. Due buckets follow the live page: overdue (date passed), urgent (0-2 days), soon (3-5 days); delivered items are never due. */
  private sourcingWhere(q: SourcingQuery, today: string) {
    const open = sql`s.status <> 'delivered' and s.delivery_date is not null`;
    const due =
      q.due === 'overdue' ? sql`and ${open} and s.delivery_date < ${today}::date`
      : q.due === 'urgent' ? sql`and ${open} and s.delivery_date between ${today}::date and ${today}::date + 2`
      : q.due === 'soon' ? sql`and ${open} and s.delivery_date between ${today}::date + 3 and ${today}::date + 5`
      : sql``;
    return sql`where true
      ${q.status ? sql`and s.status = ${q.status}` : sql``}
      ${q.priority ? sql`and s.priority = ${q.priority}` : sql``}
      ${q.type ? sql`and s.type = ${q.type}` : sql``}
      ${due}
      ${q.search ? sql`and (s.product_name ilike ${likeTerm(q.search)} or s.client_label ilike ${likeTerm(q.search)} or s.supplier ilike ${likeTerm(q.search)} or o.code ilike ${likeTerm(q.search)} or c.name ilike ${likeTerm(q.search)})` : sql``}`;
  }

  private readonly sourcingFrom = sql`from sourcing_items s left join orders o on o.id = s.order_id left join customers c on c.id = o.customer_id`;
  private readonly sourcingOrder = sql`order by case s.status when 'delivered' then 1 else 0 end, case s.priority when 'high' then 0 when 'medium' then 1 else 2 end, s.delivery_date asc nulls last, s.created_at desc`;

  listSourcing(ctx: TenantContext, q: SourcingQuery & { page: number; pageSize: number }) {
    const today = todayInTz(ctx.timezone);
    return this.dbs.tx(ctx, async (tx) => {
      const where = this.sourcingWhere(q, today);
      const [rows, count, stats, top] = await Promise.all([
        tx.execute(sql`select s.*, o.code order_code, c.name customer_name, (s.delivery_date - ${today}::date)::int days_left
          ${this.sourcingFrom} ${where} ${this.sourcingOrder} limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`),
        tx.execute(sql`select count(*)::int n ${this.sourcingFrom} ${where}`),
        tx.execute(sql`
          select count(*)::int total, count(*) filter (where status = 'to_start')::int to_start,
                 count(*) filter (where status = 'in_progress')::int in_progress, count(*) filter (where status = 'ordered')::int ordered,
                 count(*) filter (where status = 'delivered')::int delivered, count(*) filter (where status = 'delayed')::int delayed,
                 count(*) filter (where status <> 'delivered' and delivery_date < ${today}::date)::int due_overdue,
                 count(*) filter (where status <> 'delivered' and delivery_date between ${today}::date and ${today}::date + 2)::int due_urgent,
                 count(*) filter (where status <> 'delivered' and delivery_date between ${today}::date + 3 and ${today}::date + 5)::int due_soon,
                 coalesce(sum(amount_paise), 0)::bigint total_amount_paise,
                 coalesce(sum(amount_paise) filter (where status <> 'delivered'), 0)::bigint open_amount_paise
          from sourcing_items`),
        tx.execute(sql`select s.id, s.product_name, s.client_label, s.delivery_date, s.status, s.priority, o.code order_code, c.name customer_name,
                 (s.delivery_date - ${today}::date)::int days_left
          ${this.sourcingFrom}
          where s.status <> 'delivered' and s.delivery_date is not null and s.delivery_date <= ${today}::date + 5
          order by s.delivery_date, case s.priority when 'high' then 0 when 'medium' then 1 else 2 end limit 4`),
      ]);
      return {
        ...paged(camelRows(rows.rows), Number((count.rows[0] as Row).n), q.page, q.pageSize),
        stats: camelRow(stats.rows[0]!),
        dueTop: camelRows(top.rows),
        today,
      };
    });
  }

  /** Everything matching the filters, for the PDF (capped so one export cannot run away). */
  exportSourcing(ctx: TenantContext, q: SourcingQuery) {
    const today = todayInTz(ctx.timezone);
    return this.dbs.tx(ctx, async (tx) => {
      const r = await tx.execute(sql`select s.*, o.code order_code, c.name customer_name ${this.sourcingFrom} ${this.sourcingWhere(q, today)} ${this.sourcingOrder} limit 2000`);
      return camelRows(r.rows);
    });
  }

  /** A linked order must belong to this shop: foreign keys do not see row-level security. */
  private async assertOrder(tx: Tx, orderId: string | null | undefined) {
    if (!orderId) return;
    const r = await tx.execute(sql`select 1 from orders where id = ${orderId} and deleted_at is null`);
    if (!r.rows.length) throw new AppError('ORDER_NOT_FOUND', 'That order was not found', 400);
  }

  createSourcing(ctx: TenantContext, b: z.infer<typeof sourcingInput>) {
    return this.dbs.tx(ctx, async (tx) => {
      await this.assertOrder(tx, b.orderId);
      const [row] = await tx.insert(sourcingItems).values({ ...b, organizationId: ctx.orgId, createdBy: ctx.userId }).returning();
      await audit(tx, ctx, 'CREATE', 'sourcing', row!.id, { description: `Sourcing item ${row!.productName} added`, after: row });
      return row!;
    });
  }

  updateSourcing(ctx: TenantContext, id: string, b: Partial<z.infer<typeof sourcingInput>>) {
    return this.dbs.tx(ctx, async (tx) => {
      await this.assertOrder(tx, b.orderId);
      const [before] = await tx.select().from(sourcingItems).where(eq(sourcingItems.id, id));
      if (!before) throw notFound('Sourcing item');
      const [row] = await tx.update(sourcingItems).set({ ...b, updatedAt: new Date() }).where(eq(sourcingItems.id, id)).returning();
      const what = b.status && b.status !== before.status && Object.keys(b).length === 1 ? `status ${before.status} → ${b.status}` : 'updated';
      await audit(tx, ctx, 'UPDATE', 'sourcing', id, { description: `Sourcing item ${row!.productName} ${what}`, before, after: row });
      return row!;
    });
  }

  removeSourcing(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [row] = await tx.delete(sourcingItems).where(eq(sourcingItems.id, id)).returning();
      if (!row) throw notFound('Sourcing item');
      await audit(tx, ctx, 'DELETE', 'sourcing', id, { description: `Sourcing item ${row.productName} deleted`, before: row });
      return { ok: true };
    });
  }

  async shopName(ctx: TenantContext): Promise<string> {
    return this.dbs.tx(ctx, async (tx) => {
      const r = await tx.execute<{ name: string }>(sql`select name from organizations where id = ${ctx.orgId}`);
      return r.rows[0]?.name ?? '';
    });
  }
}
