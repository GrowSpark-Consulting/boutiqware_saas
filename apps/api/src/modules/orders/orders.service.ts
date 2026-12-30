import { Injectable } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import {
  and, asc, eq, inArray, isNull, sql, nextCounter, onCommit, refreshCustomerMetrics,
  orders, garments, garmentImages, garmentStages, jobs, jobStages, jobHistory, customers, customerSizeProfiles,
  fabrics, items, invoices, branches,
  type Tx,
} from '@bw/db';
import {
  counterKeys, formatOrderCode, formatGarmentCode, formatJobCode, normalizeStageKey, multiplyQty,
  canCancelOrder, canDeliverOrder, IN_PRODUCTION_STATUSES, paymentState, formatINR,
} from '@bw/domain';
import type { orderCreate, orderUpdate, garmentInput, garmentUpdate, garmentImageInput, z } from '@bw/contracts';
import { DbService } from '../../common/db.service';
import { StorageService } from '../../common/storage.service';
import { RealtimeService } from '../../common/realtime.service';
import { TRIAL_ORDER_LIMIT } from '@bw/domain';
import { assertTrialOrderAvailable } from '../../common/limits';
import { invalidateMembership } from '../../common/auth.guard';
import type { TenantContext } from '../../common/context';
import { AppError, conflict, notFound } from '../../common/errors';
import { audit, camelRow, camelRows, emitEvent, likeTerm, newPublicToken, notify, paged, todayInTz } from '../../common/helpers';
import { CustomersService } from '../customers/customers.service';
import { PaymentsService } from './payments.service';
import { effectiveTotals, garmentTotals, orderMoney, PRICE_FIELDS } from './pricing';

type GarmentIn = z.infer<typeof garmentInput>;
type OrderRow = typeof orders.$inferSelect;

export interface OrderListQuery {
  page: number;
  pageSize: number;
  search?: string;
  status?: string;
  paymentStatus?: string;
  timeFilter?: string;
  from?: string;
  to?: string;
  customerId?: string;
}

const IN_PROGRESS_TAB = ['in-progress', 'cutting', 'stitching', 'trial', 'finishing'];
const sqlList = (vals: readonly string[]) => sql.join(vals.map((v) => sql`${v}`), sql`, `);

@Injectable()
export class OrdersService {
  constructor(
    private readonly dbs: DbService,
    private readonly storage: StorageService,
    private readonly realtime: RealtimeService,
    private readonly customers: CustomersService,
    private readonly payments: PaymentsService,
  ) {}

  // =====================================================================
  // shared helpers
  // =====================================================================

  /** Row-locks the order so concurrent payments, locks and edits serialise. */
  async lockOrder(tx: Tx, id: string): Promise<OrderRow> {
    const [o] = await tx.select().from(orders).where(and(eq(orders.id, id), isNull(orders.deletedAt))).for('update');
    if (!o) throw notFound('Order');
    return o;
  }

  private assertOpen(o: OrderRow) {
    if (o.status === 'cancelled' || o.status === 'delivered')
      throw conflict('ORDER_CLOSED', `This order is ${o.status}; it can no longer be changed.`);
  }

  private assertUnlocked(o: OrderRow) {
    if (o.pricingLocked) throw conflict('PRICE_LOCKED', 'The price of this order is locked. Unlock it first.');
  }

  private assertVersion(o: OrderRow, version?: number) {
    if (version !== undefined && version !== o.pricingVersion)
      throw conflict('CONFLICT', 'This order has been modified by another session. Please reload before editing.', { serverVersion: o.pricingVersion });
  }

  /** Re-sum garment totals and payments into the order row; returns the updated row. */
  async recompute(tx: Tx, orderId: string): Promise<OrderRow> {
    const [t] = (
      await tx.execute<{ min: number; max: number; paid: number }>(sql`
        select coalesce((select sum(total_min_paise) from garments where order_id = ${orderId} and deleted_at is null),0)::bigint min,
               coalesce((select sum(total_max_paise) from garments where order_id = ${orderId} and deleted_at is null),0)::bigint max,
               coalesce((select sum(amount_paise) from payments where order_id = ${orderId} and deleted_at is null),0)::bigint paid`)
    ).rows;
    const [cur] = await tx.select().from(orders).where(eq(orders.id, orderId));
    const eff = effectiveTotals({ ...cur!, totalMinPaise: Number(t!.min), totalMaxPaise: Number(t!.max) });
    const st = paymentState(eff.min, eff.max, Number(t!.paid));
    const [row] = await tx
      .update(orders)
      .set({ totalMinPaise: Number(t!.min), totalMaxPaise: Number(t!.max), totalPaidPaise: Number(t!.paid), paymentStatus: st.paymentStatus })
      .where(eq(orders.id, orderId))
      .returning();
    return row!;
  }

  private pushUpdate(ctx: TenantContext, orderId: string, kind = 'order.updated') {
    onCommit(() => this.realtime.toOrg(ctx.orgId, kind, { orderId }));
  }

  /** Fill item price and shop fabric price from the catalog when the client left them empty. */
  private async resolvePricing(tx: Tx, g: Partial<GarmentIn>) {
    const out: Partial<GarmentIn> = { ...g };
    if (g.itemId && !g.priceMinPaise && !g.priceMaxPaise) {
      const [it] = await tx.select({ min: items.priceMinPaise, max: items.priceMaxPaise }).from(items).where(eq(items.id, g.itemId));
      if (it) {
        out.priceMinPaise = Number(it.min);
        out.priceMaxPaise = Number(it.max);
      }
    }
    if (g.fabricSource === 'shop' && g.fabricId && (g.fabricPricePaise === undefined || g.fabricPricePaise === null)) {
      const [f] = await tx.select({ ppm: fabrics.pricePerMeterPaise }).from(fabrics).where(eq(fabrics.id, g.fabricId));
      if (f && g.fabricMeters) out.fabricPricePaise = multiplyQty(Number(f.ppm), Number(g.fabricMeters));
    }
    if (g.fabricSource === 'customer') out.fabricPricePaise = null;
    return out;
  }

  /**
   * Inserts garments with their planned stages and images, and creates one job per garment
   * (code <order>.<NN>, random QR token, first stage active). Same transaction as the order.
   */
  async insertGarments(tx: Tx, ctx: TenantContext, order: OrderRow, list: GarmentIn[]) {
    const [{ maxPos }] = (
      await tx.execute<{ maxPos: number }>(sql`select coalesce(max(position),0)::int "maxPos" from garments where order_id = ${order.id}`)
    ).rows as { maxPos: number }[];
    const now = new Date();
    const created: (typeof garments.$inferSelect)[] = [];
    let position = Number(maxPos);
    for (const raw of list) {
      position++;
      const g = (await this.resolvePricing(tx, raw)) as GarmentIn;
      const stages = g.stages.map(normalizeStageKey).filter(Boolean);
      if (!stages.length) throw new AppError('NO_STAGES', `Garment "${g.name}" needs at least one workflow stage.`, 400);

      let measurements = g.measurements ?? null;
      if (g.measurementSource === 'profile' && g.sizeProfileId) {
        const [p] = await tx
          .select()
          .from(customerSizeProfiles)
          .where(and(eq(customerSizeProfiles.id, g.sizeProfileId), eq(customerSizeProfiles.customerId, order.customerId)));
        if (!p) throw new AppError('BAD_PROFILE', 'The selected size profile does not belong to this customer.', 400);
        measurements = measurements && Object.keys(measurements).length ? measurements : p.measurements;
        await this.customers.markProfileUsed(tx, p.id);
      }

      const { key, period } = counterKeys.garment(now, ctx.timezone);
      const seq = await nextCounter(tx, ctx.orgId, key, period);
      const totals = garmentTotals(g);
      const { stages: _s, images, ...fields } = g;
      const [row] = await tx
        .insert(garments)
        .values({
          ...fields,
          measurements,
          organizationId: ctx.orgId,
          orderId: order.id,
          code: formatGarmentCode(now, seq, randomInt(10000), ctx.timezone),
          position,
          estimatedDelivery: g.estimatedDelivery || order.deliveryDate,
          ...totals,
          createdBy: ctx.userId,
        })
        .returning();
      await tx.insert(garmentStages).values(stages.map((k, i) => ({ organizationId: ctx.orgId, garmentId: row!.id, stageKey: k, position: i + 1 })));
      if (images?.length) await tx.insert(garmentImages).values(images.map((im) => ({ organizationId: ctx.orgId, garmentId: row!.id, kind: im.kind, key: this.ownKey(ctx, im.key) })));
      await this.createJob(tx, ctx, order, row!, stages);
      created.push(row!);
    }
    return created;
  }

  async createJob(tx: Tx, ctx: TenantContext, order: OrderRow, garment: typeof garments.$inferSelect, stages: string[]) {
    const [job] = await tx
      .insert(jobs)
      .values({
        organizationId: ctx.orgId,
        code: formatJobCode(order.code, garment.position),
        orderId: order.id,
        garmentId: garment.id,
        qrToken: newPublicToken(),
        currentStageKey: stages[0]!,
        overallStatus: 'open',
        estimatedDelivery: garment.estimatedDelivery ?? order.deliveryDate,
        createdBy: ctx.userId,
      })
      .returning();
    const now = new Date();
    await tx.insert(jobStages).values(
      stages.map((k, i) => ({
        organizationId: ctx.orgId,
        jobId: job!.id,
        stageKey: k,
        position: i + 1,
        state: i === 0 ? 'active' : 'pending',
        startedAt: i === 0 ? now : null,
      })),
    );
    await tx.insert(jobHistory).values({ organizationId: ctx.orgId, jobId: job!.id, action: 'JOB_CREATED', details: `Job ${job!.code} created`, actorName: ctx.userName, actorUserId: ctx.userId });
    return job!;
  }

  /** Uploaded file keys must live under this shop's prefix. */
  private ownKey(ctx: TenantContext, key: string) {
    if (/^https?:\/\//.test(key)) return key; // migrated legacy URLs
    if (!key.startsWith(`org/${ctx.orgId}/`)) throw new AppError('BAD_FILE_KEY', 'Invalid file reference.', 400);
    return key;
  }

  // =====================================================================
  // create
  // =====================================================================

  async createInTx(tx: Tx, ctx: TenantContext, b: z.infer<typeof orderCreate>) {
    const [cust] = await tx.select().from(customers).where(and(eq(customers.id, b.customerId), isNull(customers.deletedAt)));
    if (!cust) throw notFound('Customer');
    const trialUsed = await assertTrialOrderAvailable(tx, ctx.orgId);
    if (trialUsed !== null && trialUsed >= TRIAL_ORDER_LIMIT) onCommit(() => invalidateMembership(ctx.orgId));
    const now = new Date();
    const { key, period } = counterKeys.order(now, ctx.timezone);
    const seq = await nextCounter(tx, ctx.orgId, key, period);
    const [order] = await tx
      .insert(orders)
      .values({
        organizationId: ctx.orgId,
        branchId: b.branchId ?? ctx.branchId ?? cust.branchId ?? null,
        code: formatOrderCode(now, seq, ctx.timezone),
        customerId: cust.id,
        orderDate: now,
        deliveryDate: b.deliveryDate,
        status: 'confirmed',
        billNotes: b.billNotes ?? null,
        isRush: b.isRush ?? false,
        publicToken: newPublicToken(),
        createdBy: ctx.userId,
      })
      .returning();
    await this.insertGarments(tx, ctx, order!, b.garments);
    let row = await this.recompute(tx, order!.id);
    for (const p of b.payments ?? []) await this.payments.addInTx(tx, ctx, row.id, p, { skipMetrics: true, withNewOrder: true });
    row = (await tx.select().from(orders).where(eq(orders.id, row.id)))[0]!;

    await emitEvent(tx, ctx, 'order.created', { orderId: row.id, customerId: cust.id, code: row.code });
    await audit(tx, ctx, 'CREATE', 'order', row.id, { description: `Order #${row.code} created for ${cust.name}`, after: row });
    await notify(tx, ctx.orgId, { type: 'order', title: 'New order', message: `Order #${row.code} created for ${cust.name}`, refType: 'order', refId: row.id });
    onCommit(() => this.realtime.toOrg(ctx.orgId, 'notification.new', {}));
    await refreshCustomerMetrics(tx, ctx.orgId, [cust.id], ctx.timezone);
    this.pushUpdate(ctx, row.id, 'order.created');
    return row;
  }

  create(ctx: TenantContext, b: z.infer<typeof orderCreate>) {
    return this.dbs.tx(ctx, async (tx) => {
      const o = await this.createInTx(tx, ctx, b);
      if (b.draftId) await tx.execute(sql`delete from order_drafts where id = ${b.draftId}`);
      return this.detailInTx(tx, o.id);
    });
  }

  // =====================================================================
  // read
  // =====================================================================

  private listWhere(ctx: TenantContext, q: Omit<OrderListQuery, 'page' | 'pageSize'>, withTab: boolean) {
    const today = todayInTz(ctx.timezone);
    const parts = [sql`o.deleted_at is null`];
    if (ctx.branchId) parts.push(sql`(o.branch_id = ${ctx.branchId} or o.branch_id is null)`);
    if (q.customerId) parts.push(sql`o.customer_id = ${q.customerId}`);
    if (q.search) {
      const t = likeTerm(q.search);
      parts.push(sql`(o.code ilike ${t} or o.status ilike ${t} or c.name ilike ${t} or c.code ilike ${t} or c.phone ilike ${t}
        or exists (select 1 from garments g where g.order_id = o.id and g.deleted_at is null and g.name ilike ${t}))`);
    }
    if (q.paymentStatus && q.paymentStatus !== 'all') parts.push(sql`o.payment_status = ${q.paymentStatus}`);
    if (q.timeFilter === 'week') parts.push(sql`o.created_at >= now() - interval '7 days'`);
    else if (q.timeFilter === 'month') parts.push(sql`o.created_at >= now() - interval '1 month'`);
    else if (q.timeFilter === '3m') parts.push(sql`o.created_at >= now() - interval '3 months'`);
    if (q.from && q.to) parts.push(sql`(o.order_date at time zone ${ctx.timezone})::date between ${q.from}::date and ${q.to}::date`);
    if (withTab && q.status && q.status !== 'all') {
      if (q.status === 'in-progress') parts.push(sql`o.status in (${sqlList(IN_PROGRESS_TAB)})`);
      else if (q.status === '__overdue') parts.push(sql`o.delivery_date < ${today}::date and o.status not in ('delivered','cancelled')`);
      else parts.push(sql`o.status = ${q.status}`);
    }
    return sql.join(parts, sql` and `);
  }

  list(ctx: TenantContext, q: OrderListQuery) {
    return this.dbs.tx(ctx, async (tx) => {
      const today = todayInTz(ctx.timezone);
      const where = this.listWhere(ctx, q, true);
      const rows = await tx.execute(sql`
        select o.id, o.code, o.order_date, o.delivery_date, o.status, o.payment_status, o.total_min_paise, o.total_max_paise,
               o.final_amount_paise, o.total_paid_paise, o.pricing_locked, o.pricing_version, o.is_rush, o.created_at,
               c.id customer_id, c.name customer_name, c.phone customer_phone, c.code customer_code, c.is_blacklisted customer_blacklisted,
               g.garment_count, g.first_garment_name, g.first_item_name, img.key first_image_key,
               (o.delivery_date - ${today}::date) days_left,
               exists (select 1 from jobs j join job_stages s on s.job_id = j.id
                       where j.order_id = o.id and j.is_active and s.person_id is not null) is_assigned
        from orders o
        join customers c on c.id = o.customer_id
        left join lateral (
          select count(*)::int garment_count,
                 (array_agg(g.name order by g.position))[1] first_garment_name,
                 (array_agg(i.name order by g.position))[1] first_item_name
          from garments g left join items i on i.id = g.item_id
          where g.order_id = o.id and g.deleted_at is null) g on true
        left join lateral (
          select gi.key from garment_images gi join garments g2 on g2.id = gi.garment_id
          where g2.order_id = o.id and g2.deleted_at is null order by g2.position, gi.created_at limit 1) img on true
        where ${where}
        order by o.created_at desc
        limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`);
      const [{ total }] = (
        await tx.execute<{ total: number }>(sql`select count(*)::int total from orders o join customers c on c.id = o.customer_id where ${where}`)
      ).rows;
      const data = await Promise.all(
        camelRows<Record<string, any>>(rows.rows).map(async (r) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
          ...r,
          ...orderMoney(r as never),
          firstImageUrl: await this.storage.downloadUrl(r.firstImageKey),
        })),
      );
      return paged(data, Number(total), q.page, q.pageSize);
    });
  }

  /** KPI cards and tab counts; same search and filters as the list, ignoring the status tab (as live). */
  kpis(ctx: TenantContext, q: Omit<OrderListQuery, 'page' | 'pageSize'>) {
    return this.dbs.tx(ctx, async (tx) => {
      const today = todayInTz(ctx.timezone);
      const where = this.listWhere(ctx, q, false);
      const [r] = (
        await tx.execute(sql`
          select count(*)::int "all",
            count(*) filter (where o.status = 'draft')::int "draft",
            count(*) filter (where o.status = 'confirmed')::int "confirmed",
            count(*) filter (where o.status in (${sqlList(IN_PROGRESS_TAB)}))::int "inProgress",
            count(*) filter (where o.status = 'cutting')::int "cutting",
            count(*) filter (where o.status = 'stitching')::int "stitching",
            count(*) filter (where o.status = 'trial')::int "trial",
            count(*) filter (where o.status = 'finishing')::int "finishing",
            count(*) filter (where o.status = 'ready-to-delivery')::int "ready",
            count(*) filter (where o.status = 'delivered')::int "delivered",
            count(*) filter (where o.status = 'cancelled')::int "cancelled",
            count(*) filter (where o.delivery_date < ${today}::date and o.status not in ('delivered','cancelled'))::int "overdue",
            count(*) filter (where o.status in (${sqlList(IN_PRODUCTION_STATUSES)}))::int "inProduction",
            count(*) filter (where o.payment_status = 'pending' and o.status <> 'cancelled')::int "pendingPayment",
            count(*) filter (where (o.order_date at time zone ${ctx.timezone})::date = ${today}::date)::int "today",
            count(*) filter (where o.delivery_date = ${today}::date + 1 and o.status not in ('delivered','cancelled'))::int "dueTomorrow"
          from orders o join customers c on c.id = o.customer_id where ${where}`)
      ).rows as Record<string, number>[];
      const [{ drafts }] = (await tx.execute<{ drafts: number }>(sql`select count(*)::int drafts from order_drafts`)).rows;
      return {
        total: r!.all,
        inProduction: r!.inProduction,
        ready: r!.ready,
        overdue: r!.overdue,
        pendingPayment: r!.pendingPayment,
        today: r!.today,
        dueTomorrow: r!.dueTomorrow,
        tabs: {
          all: r!.all,
          draft: r!.draft,
          __drafts: Number(drafts),
          confirmed: r!.confirmed,
          'in-progress': r!.inProgress,
          cutting: r!.cutting,
          stitching: r!.stitching,
          trial: r!.trial,
          finishing: r!.finishing,
          'ready-to-delivery': r!.ready,
          delivered: r!.delivered,
          cancelled: r!.cancelled,
          __overdue: r!.overdue,
        },
      };
    });
  }

  async detailInTx(tx: Tx, id: string) {
    const r = await tx.execute(sql`
      select o.*, b.name branch_name,
             json_build_object('id', c.id, 'code', c.code, 'name', c.name, 'phone', c.phone, 'whatsapp', c.whatsapp, 'email', c.email,
               'addressLine1', c.address_line1, 'addressLine2', c.address_line2, 'city', c.city, 'state', c.state, 'pincode', c.pincode,
               'isBlacklisted', c.is_blacklisted) customer
      from orders o join customers c on c.id = o.customer_id left join branches b on b.id = o.branch_id
      where o.id = ${id} and o.deleted_at is null`);
    if (!r.rows[0]) throw notFound('Order');
    const order = camelRow<Record<string, any>>(r.rows[0]); // eslint-disable-line @typescript-eslint/no-explicit-any
    const gs = await this.garmentsWithDetails(tx, [id]);
    const pays = await tx.execute(sql`select * from payments where order_id = ${id} and deleted_at is null order by paid_at desc`);
    const [inv] = await tx.select({ id: invoices.id, number: invoices.number, status: invoices.status }).from(invoices)
      .where(and(eq(invoices.orderId, id), sql`${invoices.status} <> 'cancelled'`)).limit(1);
    return { ...order, ...orderMoney(order as never), rangeMinPaise: order.totalMinPaise, rangeMaxPaise: order.totalMaxPaise, garments: gs, payments: camelRows(pays.rows), invoice: inv ?? null };
  }

  get(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, (tx) => this.detailInTx(tx, id));
  }

  /** Garments with names, signed images, planned stages and their job (stages + assigned people). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async garmentsWithDetails(tx: Tx, orderIds: string[], garmentId?: string): Promise<Record<string, any>[]> {
    const gRows = await tx.execute(sql`
      select g.*, cat.name category_name, it.name item_name, f.name fabric_name, f.color fabric_color
      from garments g left join categories cat on cat.id = g.category_id left join items it on it.id = g.item_id
      left join fabrics f on f.id = g.fabric_id
      where g.deleted_at is null ${garmentId ? sql`and g.id = ${garmentId}` : sql`and g.order_id in (${sqlList(orderIds)})`}
      order by g.position`);
    const list = camelRows<Record<string, any>>(gRows.rows); // eslint-disable-line @typescript-eslint/no-explicit-any
    if (!list.length) return [];
    const ids = list.map((g) => g.id as string);
    const [imgs, stages, jobRows] = await Promise.all([
      tx.select().from(garmentImages).where(inArray(garmentImages.garmentId, ids)).orderBy(asc(garmentImages.createdAt)),
      tx.select().from(garmentStages).where(inArray(garmentStages.garmentId, ids)).orderBy(asc(garmentStages.position)),
      tx.execute(sql`
        select j.id, j.code, j.garment_id, j.current_stage_key, j.overall_status, j.status_text, j.is_active, j.completed_at, j.estimated_delivery,
          coalesce(json_agg(json_build_object('id', s.id, 'stageKey', s.stage_key, 'position', s.position, 'state', s.state,
            'personId', s.person_id, 'personName', p.name, 'personType', p.type, 'assignedAt', s.assigned_at,
            'startedAt', s.started_at, 'completedAt', s.completed_at, 'completedByName', s.completed_by_name) order by s.position)
            filter (where s.id is not null), '[]') stages
        from jobs j left join job_stages s on s.job_id = j.id left join people p on p.id = s.person_id
        where j.garment_id in (${sqlList(ids)}) group by j.id`),
    ]);
    const signed = await this.storage.signMany(imgs);
    const jobsBy = new Map(camelRows<Record<string, any>>(jobRows.rows).map((j) => [j.garmentId, j])); // eslint-disable-line @typescript-eslint/no-explicit-any
    return list.map((g) => ({
      ...g,
      images: signed.filter((i) => i.garmentId === g.id),
      stages: stages.filter((s) => s.garmentId === g.id).map((s) => s.stageKey),
      job: jobsBy.get(g.id) ?? null,
    }));
  }

  // =====================================================================
  // update / delete / cancel / deliver / lock
  // =====================================================================

  update(ctx: TenantContext, id: string, b: z.infer<typeof orderUpdate> & { pricingVersion?: number }) {
    return this.dbs.tx(ctx, async (tx) => {
      const o = await this.lockOrder(tx, id);
      this.assertOpen(o);
      this.assertVersion(o, b.pricingVersion);
      const { pricingVersion: _v, ...patch } = b;
      const [row] = await tx.update(orders).set(patch).where(eq(orders.id, id)).returning();
      if (patch.deliveryDate && patch.deliveryDate !== o.deliveryDate)
        await tx.update(jobs).set({ estimatedDelivery: patch.deliveryDate }).where(and(eq(jobs.orderId, id), sql`${jobs.estimatedDelivery} is null or ${jobs.estimatedDelivery} = ${o.deliveryDate}`));
      await audit(tx, ctx, 'UPDATE', 'order', id, { description: `Order #${o.code} updated`, before: o, after: row });
      this.pushUpdate(ctx, id);
      return this.detailInTx(tx, id);
    });
  }

  /** Live rules: delivered, assigned/started or invoiced orders cannot be deleted; cancel them instead. */
  remove(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const o = await this.lockOrder(tx, id);
      if (o.status === 'delivered') throw conflict('ORDER_DELIVERED', 'Delivered orders cannot be deleted.');
      const [{ started }] = (
        await tx.execute<{ started: boolean }>(sql`
          select exists (select 1 from jobs j join job_stages s on s.job_id = j.id
            where j.order_id = ${id} and (s.person_id is not null or s.state = 'completed')) started`)
      ).rows;
      if (started) throw conflict('ORDER_IN_PRODUCTION', 'This order has been assigned to production or a worker. It cannot be deleted. Cancel it instead.');
      const [inv] = await tx.select({ id: invoices.id }).from(invoices).where(and(eq(invoices.orderId, id), sql`${invoices.status} <> 'cancelled'`)).limit(1);
      if (inv) throw conflict('ORDER_INVOICED', 'This order has an active invoice and cannot be deleted. Cancel the invoice first.');
      const now = new Date();
      await tx.update(garments).set({ deletedAt: now }).where(eq(garments.orderId, id));
      await tx.update(jobs).set({ isActive: false, overallStatus: 'cancelled' }).where(eq(jobs.orderId, id));
      await tx.update(orders).set({ deletedAt: now }).where(eq(orders.id, id));
      await audit(tx, ctx, 'DELETE', 'order', id, { description: `Order #${o.code} deleted`, before: o });
      await refreshCustomerMetrics(tx, ctx.orgId, [o.customerId], ctx.timezone);
      this.pushUpdate(ctx, id);
      return { ok: true };
    });
  }

  cancel(ctx: TenantContext, id: string, reason: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const o = await this.lockOrder(tx, id);
      if (!canCancelOrder(o.status as never)) throw conflict('ORDER_CLOSED', `Cannot cancel a ${o.status} order.`);
      const [row] = await tx
        .update(orders)
        .set({ status: 'cancelled', cancelReason: reason.trim(), cancelledAt: new Date() })
        .where(eq(orders.id, id))
        .returning();
      const js = await tx
        .update(jobs)
        .set({ overallStatus: 'cancelled', isActive: false, statusText: 'Order cancelled' })
        .where(and(eq(jobs.orderId, id), sql`${jobs.overallStatus} <> 'completed'`))
        .returning({ id: jobs.id });
      if (js.length)
        await tx.insert(jobHistory).values(js.map((j) => ({ organizationId: ctx.orgId, jobId: j.id, action: 'ORDER_CANCELLED', details: reason, actorName: ctx.userName, actorUserId: ctx.userId })));
      await emitEvent(tx, ctx, 'order.cancelled', { orderId: id, customerId: o.customerId, code: o.code });
      await audit(tx, ctx, 'CANCEL', 'order', id, { description: `Order #${o.code} cancelled: ${reason}`, before: o, after: row });
      await refreshCustomerMetrics(tx, ctx.orgId, [o.customerId], ctx.timezone);
      this.pushUpdate(ctx, id);
      return this.detailInTx(tx, id);
    });
  }

  /** Mark as Delivered. Blocked while a balance is outstanding unless force (live bypassDeliveryLock). */
  deliver(ctx: TenantContext, id: string, force = false) {
    return this.dbs.tx(ctx, async (tx) => {
      const o = await this.lockOrder(tx, id);
      if (!canDeliverOrder(o.status as never)) throw conflict('ORDER_CLOSED', `Cannot deliver a ${o.status} order.`);
      const m = orderMoney(o);
      if (m.balanceMaxPaise > 0 && !force)
        throw new AppError('DELIVERY_BLOCKED_BALANCE', 'Delivery blocked: outstanding balance.', 409, {
          balanceMinPaise: m.balanceMinPaise,
          balanceMaxPaise: m.balanceMaxPaise,
        });
      const now = new Date();
      const [row] = await tx.update(orders).set({ status: 'delivered', deliveredAt: now }).where(eq(orders.id, id)).returning();
      const js = await tx
        .update(jobs)
        .set({ overallStatus: 'completed', completedAt: now, statusText: 'Delivered' })
        .where(and(eq(jobs.orderId, id), eq(jobs.overallStatus, 'open')))
        .returning({ id: jobs.id });
      if (js.length)
        await tx.insert(jobHistory).values(js.map((j) => ({ organizationId: ctx.orgId, jobId: j.id, action: 'ORDER_DELIVERED', details: null, actorName: ctx.userName, actorUserId: ctx.userId })));
      await emitEvent(tx, ctx, 'order.delivered', { orderId: id, customerId: o.customerId, code: o.code });
      await audit(tx, ctx, 'DELIVER', 'order', id, {
        description: `Order #${o.code} delivered${m.balanceMaxPaise > 0 ? ' with an outstanding balance' : ''}`,
        before: o,
        after: row,
      });
      await refreshCustomerMetrics(tx, ctx.orgId, [o.customerId], ctx.timezone);
      this.pushUpdate(ctx, id);
      return this.detailInTx(tx, id);
    });
  }

  /** Price lock: final price per garment, final amount = sum, version + 1. */
  lockPrice(ctx: TenantContext, id: string, b: { garments: { garmentId: string; finalPricePaise: number }[]; reason?: string | null; pricingVersion?: number }) {
    return this.dbs.tx(ctx, async (tx) => {
      const o = await this.lockOrder(tx, id);
      this.assertOpen(o);
      this.assertVersion(o, b.pricingVersion);
      if (o.pricingLocked) throw conflict('ALREADY_LOCKED', 'The price is already locked.');
      const gs = await tx.select({ id: garments.id, name: garments.name }).from(garments).where(and(eq(garments.orderId, id), isNull(garments.deletedAt)));
      const prices = new Map(b.garments.map((g) => [g.garmentId, g.finalPricePaise]));
      const missing = gs.filter((g) => !prices.has(g.id));
      if (missing.length) throw new AppError('MISSING_GARMENT_PRICES', `Enter a final price for ${missing.map((g) => g.name).join(', ')}.`, 400);
      if (b.garments.some((g) => !gs.find((x) => x.id === g.garmentId))) throw new AppError('BAD_GARMENT', 'A garment does not belong to this order.', 400);
      const finalAmount = gs.reduce((s, g) => s + prices.get(g.id)!, 0);
      if (finalAmount < Number(o.totalPaidPaise))
        throw new AppError('FINAL_BELOW_PAID', 'The final amount cannot be less than the amount already paid.', 400, { totalPaidPaise: o.totalPaidPaise });
      for (const g of gs) await tx.update(garments).set({ finalPricePaise: prices.get(g.id)! }).where(eq(garments.id, g.id));
      await tx
        .update(orders)
        .set({ pricingLocked: true, lockedAt: new Date(), lockedBy: ctx.userName, lockReason: b.reason ?? null, finalAmountPaise: finalAmount, pricingVersion: o.pricingVersion + 1 })
        .where(eq(orders.id, id));
      const row = await this.recompute(tx, id);
      await audit(tx, ctx, 'PRICE_LOCK', 'order', id, {
        description: `Price locked for order #${o.code} at ${formatINR(finalAmount)} (version ${row.pricingVersion})`,
        before: { totalMinPaise: o.totalMinPaise, totalMaxPaise: o.totalMaxPaise },
        after: { finalAmountPaise: finalAmount, garments: b.garments },
      });
      this.pushUpdate(ctx, id);
      return this.detailInTx(tx, id);
    });
  }

  unlockPrice(ctx: TenantContext, id: string, b: { reason?: string | null; pricingVersion?: number }) {
    return this.dbs.tx(ctx, async (tx) => {
      const o = await this.lockOrder(tx, id);
      this.assertOpen(o);
      this.assertVersion(o, b.pricingVersion);
      if (!o.pricingLocked) throw conflict('NOT_LOCKED', 'The price is not locked.');
      const [inv] = await tx.select({ number: invoices.number }).from(invoices).where(and(eq(invoices.orderId, id), sql`${invoices.status} <> 'cancelled'`)).limit(1);
      if (inv) throw conflict('ORDER_INVOICED', `Invoice ${inv.number} fixes this price. Cancel the invoice to unlock it.`);
      await tx.update(garments).set({ finalPricePaise: null }).where(eq(garments.orderId, id));
      await tx
        .update(orders)
        .set({ pricingLocked: false, lockedAt: null, lockedBy: null, lockReason: b.reason ?? null, finalAmountPaise: null, pricingVersion: o.pricingVersion + 1 })
        .where(eq(orders.id, id));
      await this.recompute(tx, id);
      await audit(tx, ctx, 'PRICE_UNLOCK', 'order', id, { description: `Price unlocked for order #${o.code}${b.reason ? `: ${b.reason}` : ''}`, before: { finalAmountPaise: o.finalAmountPaise } });
      this.pushUpdate(ctx, id);
      return this.detailInTx(tx, id);
    });
  }

  // =====================================================================
  // garments
  // =====================================================================

  addGarments(ctx: TenantContext, orderId: string, list: GarmentIn[]) {
    return this.dbs.tx(ctx, async (tx) => {
      const o = await this.lockOrder(tx, orderId);
      this.assertOpen(o);
      this.assertUnlocked(o);
      const created = await this.insertGarments(tx, ctx, o, list);
      await this.recompute(tx, orderId);
      await audit(tx, ctx, 'ADD_GARMENT', 'order', orderId, { description: `${created.map((g) => g.name).join(', ')} added to order #${o.code}` });
      await refreshCustomerMetrics(tx, ctx.orgId, [o.customerId], ctx.timezone);
      this.pushUpdate(ctx, orderId);
      return this.detailInTx(tx, orderId);
    });
  }

  getGarment(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [g] = await this.garmentsWithDetails(tx, [], id);
      if (!g) throw notFound('Garment');
      const r = await tx.execute(sql`
        select o.id, o.code, o.status, o.delivery_date, o.pricing_locked, c.id customer_id, c.name customer_name, c.phone customer_phone
        from orders o join customers c on c.id = o.customer_id where o.id = ${g.orderId}`);
      return { ...g, order: camelRow(r.rows[0]!) };
    });
  }

  private async garmentForUpdate(tx: Tx, id: string) {
    const [g] = await tx.select().from(garments).where(and(eq(garments.id, id), isNull(garments.deletedAt)));
    if (!g) throw notFound('Garment');
    const o = await this.lockOrder(tx, g.orderId);
    return { g, o };
  }

  updateGarment(ctx: TenantContext, id: string, b: z.infer<typeof garmentUpdate>) {
    return this.dbs.tx(ctx, async (tx) => {
      const { g, o } = await this.garmentForUpdate(tx, id);
      this.assertOpen(o);
      const pricingChanged = PRICE_FIELDS.some((k) => b[k] !== undefined && b[k] !== (g as Record<string, unknown>)[k]);
      if (pricingChanged) this.assertUnlocked(o);
      const { stages: wanted, images: _i, ...rest } = b;
      // Fabric or metres changed without an explicit price: re-price shop fabric from the catalog.
      const fabricChanged = (['fabricId', 'fabricMeters', 'fabricSource'] as const).some((k) => rest[k] !== undefined && rest[k] !== g[k]);
      const resolved = await this.resolvePricing(tx, {
        ...g,
        ...rest,
        ...(fabricChanged && rest.fabricPricePaise === undefined ? { fabricPricePaise: null } : {}),
      } as Partial<GarmentIn>);
      const patch: Record<string, unknown> = { ...rest };
      if (resolved.fabricPricePaise !== g.fabricPricePaise) patch.fabricPricePaise = resolved.fabricPricePaise ?? null;
      Object.assign(patch, garmentTotals({ ...g, ...patch } as never));
      const [row] = await tx.update(garments).set(patch).where(eq(garments.id, id)).returning();

      // Only rebuild the job's stages when the sequence really changed (keeps assignments).
      const current = (await tx.select({ k: garmentStages.stageKey }).from(garmentStages).where(eq(garmentStages.garmentId, id)).orderBy(asc(garmentStages.position))).map((r) => r.k);
      const stages = wanted && wanted.map(normalizeStageKey).join('|') !== current.join('|') ? wanted : undefined;
      if (stages) {
        const keys = stages.map(normalizeStageKey).filter(Boolean);
        if (!keys.length) throw new AppError('NO_STAGES', 'Add at least one workflow stage.', 400);
        const [job] = await tx.select().from(jobs).where(eq(jobs.garmentId, id));
        if (job) {
          const done = await tx.select({ id: jobStages.id }).from(jobStages).where(and(eq(jobStages.jobId, job.id), eq(jobStages.state, 'completed'))).limit(1);
          if (done.length) throw conflict('STAGES_IN_PROGRESS', 'Stages cannot be changed after production has completed a stage.');
          await tx.delete(jobStages).where(eq(jobStages.jobId, job.id));
          const now = new Date();
          await tx.insert(jobStages).values(keys.map((k, i) => ({ organizationId: ctx.orgId, jobId: job.id, stageKey: k, position: i + 1, state: i === 0 ? 'active' : 'pending', startedAt: i === 0 ? now : null })));
          await tx.update(jobs).set({ currentStageKey: keys[0]! }).where(eq(jobs.id, job.id));
          await tx.insert(jobHistory).values({ organizationId: ctx.orgId, jobId: job.id, action: 'STAGES_CHANGED', details: keys.join(' → '), actorName: ctx.userName, actorUserId: ctx.userId });
        }
        await tx.delete(garmentStages).where(eq(garmentStages.garmentId, id));
        await tx.insert(garmentStages).values(keys.map((k, i) => ({ organizationId: ctx.orgId, garmentId: id, stageKey: k, position: i + 1 })));
      }
      if (b.estimatedDelivery !== undefined) await tx.update(jobs).set({ estimatedDelivery: b.estimatedDelivery || o.deliveryDate }).where(eq(jobs.garmentId, id));
      await this.recompute(tx, o.id);
      await audit(tx, ctx, 'UPDATE', 'garment', id, { description: `Garment ${row!.name} (${row!.code}) updated`, before: g, after: row });
      this.pushUpdate(ctx, o.id);
      return this.getGarment(ctx, id);
    });
  }

  removeGarment(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const { g, o } = await this.garmentForUpdate(tx, id);
      this.assertOpen(o);
      this.assertUnlocked(o);
      const [{ n }] = (await tx.execute<{ n: number }>(sql`select count(*)::int n from garments where order_id = ${o.id} and deleted_at is null`)).rows;
      if (Number(n) <= 1) throw conflict('LAST_GARMENT', 'An order needs at least one garment. Cancel the order instead.');
      const [job] = await tx.select().from(jobs).where(eq(jobs.garmentId, id));
      if (job) {
        const done = await tx.select({ id: jobStages.id }).from(jobStages).where(and(eq(jobStages.jobId, job.id), eq(jobStages.state, 'completed'))).limit(1);
        if (done.length) throw conflict('GARMENT_IN_PRODUCTION', 'This garment is already in production and cannot be removed.');
        await tx.update(jobs).set({ isActive: false, overallStatus: 'cancelled', statusText: 'Garment removed' }).where(eq(jobs.id, job.id));
      }
      await tx.update(garments).set({ deletedAt: new Date() }).where(eq(garments.id, id));
      await this.recompute(tx, o.id);
      await audit(tx, ctx, 'DELETE', 'garment', id, { description: `Garment ${g.name} removed from order #${o.code}`, before: g });
      this.pushUpdate(ctx, o.id);
      return { ok: true };
    });
  }

  addGarmentImage(ctx: TenantContext, id: string, b: z.infer<typeof garmentImageInput>) {
    return this.dbs.tx(ctx, async (tx) => {
      const [g] = await tx.select({ id: garments.id }).from(garments).where(and(eq(garments.id, id), isNull(garments.deletedAt)));
      if (!g) throw notFound('Garment');
      const [img] = await tx.insert(garmentImages).values({ organizationId: ctx.orgId, garmentId: id, kind: b.kind, key: this.ownKey(ctx, b.key) }).returning();
      await audit(tx, ctx, 'ADD_IMAGE', 'garment', id, { description: `${b.kind} image added` });
      return { ...img!, url: await this.storage.downloadUrl(img!.key) };
    });
  }

  removeGarmentImage(ctx: TenantContext, id: string, imageId: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [img] = await tx.delete(garmentImages).where(and(eq(garmentImages.id, imageId), eq(garmentImages.garmentId, id))).returning();
      if (!img) throw notFound('Image');
      await audit(tx, ctx, 'DELETE_IMAGE', 'garment', id, { description: `${img.kind} image removed` });
      return { ok: true };
    });
  }

  // =====================================================================
  // delivery calendar and availability
  // =====================================================================

  private async capacity(tx: Tx, ctx: TenantContext): Promise<number> {
    const [b] = await tx
      .select({ cap: branches.maxOrdersPerDay })
      .from(branches)
      .where(ctx.branchId ? eq(branches.id, ctx.branchId) : eq(branches.isDefault, true))
      .limit(1);
    return Number(b?.cap ?? 10);
  }

  deliveryCalendar(ctx: TenantContext, from: string, to: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const cap = await this.capacity(tx, ctx);
      const rows = await tx.execute(sql`
        select to_char(o.delivery_date, 'YYYY-MM-DD') date, count(*)::int orders,
               coalesce(sum((select count(*) from garments g where g.order_id = o.id and g.deleted_at is null)),0)::int garments,
               count(*) filter (where o.is_rush)::int rush
        from orders o
        where o.deleted_at is null and o.status not in ('delivered','cancelled') and o.delivery_date between ${from}::date and ${to}::date
          ${ctx.branchId ? sql`and (o.branch_id = ${ctx.branchId} or o.branch_id is null)` : sql``}
        group by o.delivery_date order by o.delivery_date`);
      return {
        capacity: cap,
        days: camelRows<{ date: string; orders: number; garments: number; rush: number }>(rows.rows).map((d) => ({ ...d, isBusy: d.orders >= cap })),
      };
    });
  }

  availability(ctx: TenantContext, date: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const cap = await this.capacity(tx, ctx);
      const rows = await tx.execute(sql`
        select o.id, o.code, o.status, o.is_rush, o.payment_status, c.name customer_name, c.phone customer_phone,
               (select count(*)::int from garments g where g.order_id = o.id and g.deleted_at is null) garment_count,
               (select string_agg(g.name, ', ' order by g.position) from garments g where g.order_id = o.id and g.deleted_at is null) garment_names
        from orders o join customers c on c.id = o.customer_id
        where o.deleted_at is null and o.status not in ('delivered','cancelled') and o.delivery_date = ${date}::date
          ${ctx.branchId ? sql`and (o.branch_id = ${ctx.branchId} or o.branch_id is null)` : sql``}
        order by o.is_rush desc, o.created_at`);
      const list = camelRows(rows.rows);
      return { date, capacity: cap, booked: list.length, available: Math.max(0, cap - list.length), isBusy: list.length >= cap, orders: list };
    });
  }
}
