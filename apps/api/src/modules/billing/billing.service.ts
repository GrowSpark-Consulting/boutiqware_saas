import { Injectable } from '@nestjs/common';
import {
  and, eq, sql, nextCounter, orgForPublicToken, onCommit,
  invoices, invoiceItems, orders, garments,
  type Tx,
} from '@bw/db';
import {
  counterKeys, formatInvoiceNumber, invoiceTotals, estimatedProfit, canTransitionInvoice, formatINR, stageLabel,
  type DiscountType, type InvoiceStatus,
} from '@bw/domain';
import type { invoiceCreate, invoiceUpdate, paymentInput, z } from '@bw/contracts';
import { DbService } from '../../common/db.service';
import { RealtimeService } from '../../common/realtime.service';
import { StorageService } from '../../common/storage.service';
import type { PublicContext, TenantContext } from '../../common/context';
import { AppError, conflict, notFound } from '../../common/errors';
import { audit, camelRow, camelRows, emitEvent, likeTerm, newPublicToken, paged, todayInTz } from '../../common/helpers';
import { rateLimit } from '../../common/rate-limit';
import { PaymentsService } from '../orders/payments.service';
import { orderMoney } from '../orders/pricing';
import { syncInvoiceForOrder } from './invoice-sync';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

@Injectable()
export class BillingService {
  constructor(
    private readonly dbs: DbService,
    private readonly payments: PaymentsService,
    private readonly realtime: RealtimeService,
    private readonly storage: StorageService,
  ) {}

  private async shop(tx: Tx) {
    const r = await tx.execute(sql`
      select o.name, s.owner_name, s.logo_url, s.address, s.phone, s.email, s.gstin, s.invoice_footer, s.invoice_tax_percent, s.invoice_prefix, s.timezone
      from organizations o left join org_settings s on s.organization_id = o.id
      where o.id = nullif(current_setting('app.org_id', true), '')::uuid`);
    return camelRow<Row>(r.rows[0] ?? {});
  }

  // =====================================================================
  // Create from order (Billing -> Create). Fixes the final bill and locks the order, as live.
  // =====================================================================

  /**
   * Lines and totals for an order's invoice, worked out the same way for the preview and the real
   * invoice. Returns the reasons it cannot be invoiced yet instead of throwing, so the page can show them.
   */
  private async prepare(tx: Tx, orderId: string, b: { discountType: string; discountValue: number; taxPercent?: number }, lock: boolean) {
    const q = tx.select().from(orders).where(and(eq(orders.id, orderId), sql`${orders.deletedAt} is null`));
    const [o] = lock ? await q.for('update') : await q;
    if (!o) throw notFound('Order');
    const blockers: { code: string; message: string }[] = [];
    if (o.status === 'cancelled') blockers.push({ code: 'ORDER_CANCELLED', message: 'Cannot invoice a cancelled order.' });
    const existing = await tx.select({ id: invoices.id, number: invoices.number }).from(invoices).where(and(eq(invoices.orderId, orderId), sql`${invoices.status} <> 'cancelled'`));
    if (existing[0]) blockers.push({ code: 'INVOICE_EXISTS', message: `An active invoice (${existing[0].number}) already exists for this order.` });

    const gs = await tx.execute(sql`
      select g.*, i.name item_name, c.name category_name from garments g
      left join items i on i.id = g.item_id left join categories c on c.id = g.category_id
      where g.order_id = ${orderId} and g.deleted_at is null order by g.position`);
    const list = camelRows<Row>(gs.rows);
    if (!list.length) blockers.push({ code: 'NO_GARMENTS', message: 'This order has no garments to bill.' });
    const isRange = list.some((g) => Number(g.totalMinPaise) !== Number(g.totalMaxPaise));
    if (!o.pricingLocked && isRange)
      blockers.push({ code: 'PRICE_NOT_FINAL', message: 'This order still has a price range. Finalise and lock the price before creating the invoice.' });
    const lineAmount = (g: Row) => Number(o.pricingLocked && g.finalPricePaise != null ? g.finalPricePaise : g.totalMaxPaise);
    const lines = list.map((g) => {
      const qty = Number(g.quantity) || 1;
      const amount = lineAmount(g);
      return { garmentId: g.id, description: [g.name, g.itemName].filter(Boolean).join(' - '), qty, unitPricePaise: Math.round(amount / qty), amountPaise: amount };
    });
    const shop = await this.shop(tx);
    const taxPercent = b.taxPercent ?? Number(shop.invoiceTaxPercent ?? 0);
    const totals = invoiceTotals(lines.map((l) => ({ pricePaise: l.amountPaise, qty: 1 })), b.discountType as DiscountType, b.discountValue, taxPercent);
    if (totals.discount > totals.subtotal)
      blockers.push({ code: 'DISCOUNT_TOO_HIGH', message: `The discount is more than the ${formatINR(totals.subtotal)} subtotal.` });
    const paid = Number(o.totalPaidPaise);
    if (totals.grandTotal < paid)
      blockers.push({ code: 'INVOICE_BELOW_PAID', message: `The invoice total ${formatINR(totals.grandTotal)} is less than the ${formatINR(paid)} already paid.` });
    const [{ outsourcing }] = (
      await tx.execute<{ outsourcing: number }>(sql`select coalesce(sum(amount_paise),0)::bigint outsourcing from outsourcing_jobs where order_id = ${orderId}`)
    ).rows;
    return { o, list, lines, lineAmount, shop, taxPercent, totals, paid, outsourcing: Number(outsourcing), blockers, existing: existing[0] ?? null };
  }

  /** What the invoice would be, without writing anything (Billing -> Create page). */
  preview(ctx: TenantContext, orderId: string, b: { discountType: string; discountValue: number; taxPercent?: number }) {
    return this.dbs.tx(ctx, async (tx) => {
      const p = await this.prepare(tx, orderId, b, false);
      const cust = camelRow<Row>((await tx.execute(sql`select id, name, code, phone, whatsapp from customers where id = ${p.o.customerId}`)).rows[0] ?? {});
      return {
        order: {
          id: p.o.id, code: p.o.code, status: p.o.status, orderDate: p.o.orderDate, deliveryDate: p.o.deliveryDate, isRush: p.o.isRush,
          pricingLocked: p.o.pricingLocked, ...orderMoney(p.o),
        },
        customer: cust,
        lines: p.lines.map((l, i) => ({
          ...l, code: p.list[i]!.code, categoryName: p.list[i]!.categoryName, itemName: p.list[i]!.itemName,
          fabricPricePaise: Number(p.list[i]!.fabricPricePaise ?? 0), additionalChargesPaise: Number(p.list[i]!.additionalChargesPaise ?? 0),
        })),
        subtotalPaise: p.totals.subtotal,
        discountPaise: p.totals.discount,
        taxPaise: p.totals.tax,
        grandTotalPaise: p.totals.grandTotal,
        taxPercent: p.taxPercent,
        defaultTaxPercent: Number(p.shop.invoiceTaxPercent ?? 0),
        paidPaise: p.paid,
        duePaise: Math.max(0, p.totals.grandTotal - p.paid),
        outsourcingCostPaise: p.outsourcing,
        existingInvoice: p.existing,
        blockers: p.blockers,
      };
    });
  }

  createForOrder(ctx: TenantContext, orderId: string, b: Omit<z.infer<typeof invoiceCreate>, 'orderId'>) {
    return this.dbs.tx(ctx, async (tx) => {
      const { o, list, lines, lineAmount, shop, taxPercent, totals, paid, outsourcing, blockers } = await this.prepare(tx, orderId, b, true);
      const block = blockers[0];
      if (block) throw new AppError(block.code, block.message, ['ORDER_CANCELLED', 'INVOICE_EXISTS', 'PRICE_NOT_FINAL'].includes(block.code) ? 409 : 400);

      const costs = {
        materialCostPaise: b.materialCostPaise ?? 0,
        labourCostPaise: b.labourCostPaise ?? 0,
        outsourcingCostPaise: b.outsourcingCostPaise ?? outsourcing,
      };
      const profit = estimatedProfit(totals.grandTotal, costs.outsourcingCostPaise + costs.labourCostPaise, costs.materialCostPaise);
      const pays = camelRows<Row>((await tx.execute(sql`select amount_paise, method, type, paid_at from payments where order_id = ${orderId} and deleted_at is null order by paid_at`)).rows);
      const cust = camelRow<Row>((await tx.execute(sql`select name, code, phone, address_line1, address_line2, city, state, pincode from customers where id = ${o.customerId}`)).rows[0]!);

      const now = new Date();
      const { key, period } = counterKeys.invoice(now, ctx.timezone);
      const seq = await nextCounter(tx, ctx.orgId, key, period);
      const number = shop.invoicePrefix ? `${shop.invoicePrefix}-${period}-${String(seq).padStart(4, '0')}` : formatInvoiceNumber(period, seq);
      const due = Math.max(0, totals.grandTotal - paid);
      const status: InvoiceStatus = !b.issue ? 'draft' : due === 0 ? 'paid' : 'issued';
      const snapshot = {
        shop,
        customer: cust,
        order: { code: o.code, orderDate: o.orderDate, deliveryDate: o.deliveryDate, totalMinPaise: o.totalMinPaise, totalMaxPaise: o.totalMaxPaise, finalAmountPaise: o.finalAmountPaise },
        garments: list.map((g) => ({
          garmentId: g.id, code: g.code, name: g.name, itemName: g.itemName, categoryName: g.categoryName, quantity: g.quantity,
          priceMinPaise: g.priceMinPaise, priceMaxPaise: g.priceMaxPaise, customMinPaise: g.customMinPaise, customMaxPaise: g.customMaxPaise,
          fabricPricePaise: g.fabricPricePaise, additionalChargesPaise: g.additionalChargesPaise, discountType: g.discountType, discountValue: g.discountValue,
          totalMinPaise: g.totalMinPaise, totalMaxPaise: g.totalMaxPaise, finalPricePaise: g.finalPricePaise,
        })),
        payments: pays,
        invoiceTotals: { subtotalPaise: totals.subtotal, discountPaise: totals.discount, taxPaise: totals.tax, grandTotalPaise: totals.grandTotal },
        costs,
        estimatedProfitPaise: profit,
        snapshotAt: now.toISOString(),
      };
      const [inv] = await tx
        .insert(invoices)
        .values({
          organizationId: ctx.orgId,
          number,
          orderId,
          customerId: o.customerId,
          status,
          subtotalPaise: totals.subtotal,
          discountType: b.discountType,
          discountValue: b.discountValue,
          discountPaise: totals.discount,
          taxPercent,
          taxPaise: totals.tax,
          grandTotalPaise: totals.grandTotal,
          paidPaise: paid,
          duePaise: due,
          dueDate: b.dueDate ?? new Date(now.getTime() + 7 * 86_400_000).toISOString().slice(0, 10),
          notes: b.notes ?? null,
          snapshot,
          publicToken: newPublicToken(),
          issuedAt: b.issue ? now : null,
          paidAt: status === 'paid' ? now : null,
          createdBy: ctx.userId,
        })
        .returning();
      await tx.insert(invoiceItems).values(lines.map((l) => ({ ...l, organizationId: ctx.orgId, invoiceId: inv!.id })));

      // Final bill: the order's amount becomes the invoice total and the price is locked (live FINAL_BILL_GENERATED).
      for (const g of list) if (g.finalPricePaise == null) await tx.update(garments).set({ finalPricePaise: lineAmount(g) }).where(eq(garments.id, g.id));
      await tx
        .update(orders)
        .set({ pricingLocked: true, lockedAt: now, lockedBy: ctx.userName, lockReason: 'FINAL_BILL_GENERATED', finalAmountPaise: totals.grandTotal, pricingVersion: o.pricingVersion + 1 })
        .where(eq(orders.id, orderId));
      await tx.execute(sql`
        update orders set payment_status = case when total_paid_paise >= ${totals.grandTotal} and ${totals.grandTotal} > 0 then 'paid' when total_paid_paise > 0 then 'partial' else 'pending' end
        where id = ${orderId}`);
      await syncInvoiceForOrder(tx, orderId);
      await audit(tx, ctx, 'FINAL_BILL_GENERATED', 'invoice', inv!.id, {
        description: `Final bill ${number} generated for order #${o.code} (${formatINR(totals.grandTotal)}). Order locked.`,
        after: { number, grandTotalPaise: totals.grandTotal },
      });
      await emitEvent(tx, ctx, 'invoice.created', { invoiceId: inv!.id, orderId, number });
      onCommit(() => this.realtime.toOrg(ctx.orgId, 'order.updated', { orderId }));
      return this.detailInTx(tx, inv!.id);
    });
  }

  // =====================================================================
  // Read
  // =====================================================================

  list(ctx: TenantContext, q: { page: number; pageSize: number; search?: string; status?: string; paymentStatus?: string; from?: string; to?: string }) {
    return this.dbs.tx(ctx, async (tx) => {
      const today = todayInTz(ctx.timezone);
      const pay = q.paymentStatus;
      const where = sql`true
        ${q.status && q.status !== 'all' ? sql`and i.status = ${q.status}` : sql``}
        ${pay === 'paid' ? sql`and i.status <> 'cancelled' and i.due_paise = 0` : sql``}
        ${pay === 'partial' ? sql`and i.status <> 'cancelled' and i.paid_paise > 0 and i.due_paise > 0` : sql``}
        ${pay === 'pending' ? sql`and i.status <> 'cancelled' and i.paid_paise = 0 and i.due_paise > 0` : sql``}
        ${pay === 'overdue' ? sql`and i.status <> 'cancelled' and i.due_paise > 0 and i.due_date < ${today}::date` : sql``}
        ${q.search ? sql`and (i.number ilike ${likeTerm(q.search)} or o.code ilike ${likeTerm(q.search)} or c.name ilike ${likeTerm(q.search)} or c.phone ilike ${likeTerm(q.search)})` : sql``}
        ${q.from ? sql`and (i.created_at at time zone ${ctx.timezone})::date >= ${q.from}::date` : sql``}
        ${q.to ? sql`and (i.created_at at time zone ${ctx.timezone})::date <= ${q.to}::date` : sql``}`;
      const from = sql`from invoices i join orders o on o.id = i.order_id join customers c on c.id = i.customer_id`;
      const r = await tx.execute(sql`
        select i.id, i.number, i.status, i.grand_total_paise, i.paid_paise, i.due_paise, i.due_date, i.created_at, i.issued_at, i.public_token,
               i.status <> 'cancelled' and i.due_paise > 0 and i.due_date < ${today}::date overdue,
               o.id order_id, o.code order_code, c.id customer_id, c.name customer_name, c.phone customer_phone, c.whatsapp customer_whatsapp
        ${from} where ${where} order by i.created_at desc, i.number desc limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`);
      const [{ total }] = (await tx.execute<{ total: number }>(sql`select count(*)::int total ${from} where ${where}`)).rows;
      return paged(camelRows(r.rows), Number(total), q.page, q.pageSize);
    });
  }

  /**
   * Orders that can be invoiced: not cancelled or draft and without an active invoice.
   * scope=ready (default) keeps those ready for delivery or delivered; scope=all lists every open order.
   */
  billable(ctx: TenantContext, q: { page: number; pageSize: number; search?: string; scope?: string }) {
    return this.dbs.tx(ctx, async (tx) => {
      const where = sql`o.deleted_at is null and o.status not in ('cancelled', 'draft')
        and not exists (select 1 from invoices i where i.order_id = o.id and i.status <> 'cancelled')
        ${q.scope === 'all' ? sql`` : sql`and o.status in ('ready-to-delivery', 'delivered')`}
        ${q.search ? sql`and (o.code ilike ${likeTerm(q.search)} or c.name ilike ${likeTerm(q.search)} or c.phone ilike ${likeTerm(q.search)})` : sql``}`;
      const from = sql`from orders o join customers c on c.id = o.customer_id`;
      const r = await tx.execute(sql`
        select o.id, o.code, o.status, o.delivery_date, o.is_rush, o.pricing_locked, o.total_min_paise, o.total_max_paise, o.final_amount_paise, o.total_paid_paise,
               c.name customer_name, c.phone customer_phone,
               (select count(*)::int from garments g where g.order_id = o.id and g.deleted_at is null) garments
        ${from} where ${where}
        order by case o.status when 'ready-to-delivery' then 0 when 'delivered' then 1 else 2 end, o.delivery_date nulls last, o.code
        limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`);
      const [{ total }] = (await tx.execute<{ total: number }>(sql`select count(*)::int total ${from} where ${where}`)).rows;
      const rows = camelRows<Row>(r.rows).map((o) => ({ ...o, ...orderMoney(o as never) }));
      return paged(rows, Number(total), q.page, q.pageSize);
    });
  }

  /** Billing Hub cards: total sales, today's collections, outstanding dues, split by method. */
  stats(ctx: TenantContext) {
    return this.dbs.tx(ctx, async (tx) => {
      const today = todayInTz(ctx.timezone);
      const [inv] = (
        await tx.execute(sql`
          select coalesce(sum(grand_total_paise) filter (where status <> 'cancelled'),0)::bigint total_sales_paise,
                 coalesce(sum(due_paise) filter (where status <> 'cancelled'),0)::bigint outstanding_paise,
                 count(*)::int invoices, count(*) filter (where status = 'paid')::int paid,
                 count(*) filter (where status = 'issued')::int issued, count(*) filter (where status = 'draft')::int draft,
                 count(*) filter (where status = 'cancelled')::int cancelled,
                 count(*) filter (where status <> 'cancelled' and due_paise > 0)::int unpaid,
                 count(*) filter (where status <> 'cancelled' and due_paise > 0 and due_date < ${today}::date)::int overdue,
                 coalesce(sum(due_paise) filter (where status <> 'cancelled' and due_paise > 0 and due_date < ${today}::date),0)::bigint overdue_paise,
                 coalesce(sum(paid_paise) filter (where status <> 'cancelled'),0)::bigint settled_paise
          from invoices`)
      ).rows;
      const [col] = (
        await tx.execute(sql`
          select coalesce(sum(amount_paise) filter (where (occurred_at at time zone ${ctx.timezone})::date = ${today}::date),0)::bigint today_collection_paise,
                 coalesce(sum(amount_paise) filter (where method = 'cash'),0)::bigint cash_paise,
                 coalesce(sum(amount_paise) filter (where method = 'upi'),0)::bigint upi_paise,
                 coalesce(sum(amount_paise) filter (where method = 'bank_transfer'),0)::bigint bank_transfer_paise,
                 coalesce(sum(amount_paise) filter (where method = 'card'),0)::bigint card_paise
          from transactions where type = 'income'`)
      ).rows;
      const [ready] = (
        await tx.execute<{ ready: number }>(sql`
          select count(*)::int ready from orders o
          where o.deleted_at is null and o.status in ('ready-to-delivery', 'delivered')
            and not exists (select 1 from invoices i where i.order_id = o.id and i.status <> 'cancelled')`)
      ).rows;
      return { ...camelRow(inv!), ...camelRow(col!), readyToBill: Number(ready!.ready) };
    });
  }

  async detailInTx(tx: Tx, id: string): Promise<Row> {
    const r = await tx.execute(sql`
      select i.*, o.code order_code, o.status order_status, o.public_token order_token, o.order_date, o.delivery_date,
             c.name customer_name, c.phone customer_phone, c.whatsapp customer_whatsapp, c.code customer_code,
             i.status <> 'cancelled' and i.due_paise > 0 and i.due_date < (now() at time zone coalesce((select timezone from org_settings limit 1), 'Asia/Kolkata'))::date overdue
      from invoices i join orders o on o.id = i.order_id join customers c on c.id = i.customer_id where i.id = ${id}`);
    if (!r.rows[0]) throw notFound('Invoice');
    const inv = camelRow<Row>(r.rows[0]);
    const items = await tx.select().from(invoiceItems).where(eq(invoiceItems.invoiceId, id));
    const pays = await tx.execute(sql`select p.id, p.amount_paise, p.method, p.type, p.paid_at, p.reference_number from payments p where p.invoice_id = ${id} and p.deleted_at is null order by p.paid_at`);
    return { ...inv, items, payments: camelRows(pays.rows) };
  }

  get(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, (tx) => this.detailInTx(tx, id));
  }

  update(ctx: TenantContext, id: string, b: z.infer<typeof invoiceUpdate>) {
    return this.dbs.tx(ctx, async (tx) => {
      const [inv] = await tx.select().from(invoices).where(eq(invoices.id, id)).for('update');
      if (!inv) throw notFound('Invoice');
      if (inv.status === 'cancelled') throw conflict('INVOICE_CANCELLED', 'A cancelled invoice cannot be changed.');
      const patch: Row = {};
      if (b.notes !== undefined) patch.notes = b.notes;
      if (b.dueDate !== undefined) patch.dueDate = b.dueDate;
      if (b.status === 'issued') {
        // Only a draft is issued; re-issuing would reset its issue date.
        if (inv.status !== 'draft' || !canTransitionInvoice('draft', 'issued')) throw conflict('BAD_TRANSITION', `Cannot issue a ${inv.status} invoice.`);
        patch.status = Number(inv.duePaise) === 0 ? 'paid' : 'issued';
        patch.issuedAt = new Date();
      }
      await tx.update(invoices).set(patch).where(eq(invoices.id, id));
      await audit(tx, ctx, 'UPDATE', 'invoice', id, { description: `Invoice ${inv.number} updated`, after: patch });
      return this.detailInTx(tx, id);
    });
  }

  /** Collect a payment against the invoice: recorded on the order (banking entry included), never above the due amount. */
  collect(ctx: TenantContext, id: string, p: z.infer<typeof paymentInput>) {
    return this.dbs.tx(ctx, async (tx) => {
      const [inv] = await tx.select().from(invoices).where(eq(invoices.id, id)).for('update');
      if (!inv) throw notFound('Invoice');
      if (inv.status === 'cancelled') throw conflict('INVOICE_CANCELLED', 'Cannot collect payments against a cancelled invoice.');
      if (p.amountPaise > Number(inv.duePaise))
        throw new AppError('OVERPAYMENT', `Overpayment blocked. Outstanding invoice balance is ${formatINR(Number(inv.duePaise))}.`, 400, { duePaise: inv.duePaise });
      await this.payments.addInTx(tx, ctx, inv.orderId, { ...p, notes: p.notes || `Invoice payment - ${inv.number}` });
      await audit(tx, ctx, 'COLLECT_PAYMENT', 'invoice', id, { description: `${formatINR(p.amountPaise)} via ${p.method} for invoice ${inv.number}` });
      return this.detailInTx(tx, id);
    });
  }

  /** Cancel with a reason; the order is unlocked again (live cancelInvoiceService). Payments stay on the order. */
  cancel(ctx: TenantContext, id: string, reason: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [inv] = await tx.select().from(invoices).where(eq(invoices.id, id)).for('update');
      if (!inv) throw notFound('Invoice');
      // Cancelling twice would unlock the order again even if a newer invoice now fixes its price.
      if (inv.status === 'cancelled') throw conflict('INVOICE_CANCELLED', 'This invoice is already cancelled.');
      if (!canTransitionInvoice(inv.status as InvoiceStatus, 'cancelled')) throw conflict('BAD_TRANSITION', `Transition from '${inv.status}' to 'cancelled' is not allowed.`);
      await tx.update(invoices).set({ status: 'cancelled', cancelledAt: new Date(), cancelReason: reason, duePaise: 0 }).where(eq(invoices.id, id));
      await tx.execute(sql`update payments set invoice_id = null where invoice_id = ${id}`);
      const [o] = await tx.select().from(orders).where(eq(orders.id, inv.orderId)).for('update');
      if (o && o.status !== 'delivered') {
        await tx.update(garments).set({ finalPricePaise: null }).where(eq(garments.orderId, o.id));
        await tx
          .update(orders)
          .set({ pricingLocked: false, lockedAt: null, lockedBy: null, lockReason: null, finalAmountPaise: null, pricingVersion: o.pricingVersion + 1 })
          .where(eq(orders.id, o.id));
        await tx.execute(sql`
          update orders set payment_status = case when total_paid_paise >= total_min_paise and total_min_paise > 0 then 'paid' when total_paid_paise > 0 then 'partial' else 'pending' end
          where id = ${o.id}`);
        await audit(tx, ctx, 'ORDER_UNLOCKED', 'order', o.id, { description: `Order #${o.code} unlocked after invoice ${inv.number} cancellation.` });
      }
      await audit(tx, ctx, 'CANCEL_INVOICE', 'invoice', id, { description: `Invoice ${inv.number} cancelled: ${reason}` });
      onCommit(() => this.realtime.toOrg(ctx.orgId, 'order.updated', { orderId: inv.orderId }));
      return this.detailInTx(tx, id);
    });
  }

  // =====================================================================
  // Public invoice and order card (no session; tenant from the token)
  // =====================================================================

  private async publicCtx(kind: 'invoice' | 'order', token: string, ip: string): Promise<PublicContext | null> {
    rateLimit(`pub-ip:${ip}`, 120);
    rateLimit(`pub-token:${token}`, 60);
    if (!token || token.length < 20 || token.length > 100) return null;
    const orgId = await orgForPublicToken(this.dbs.db, kind, token);
    return orgId ? { orgId, userId: null, userName: 'Public', timezone: 'Asia/Kolkata' } : null;
  }

  /** Invoice and receipt view. Accepts an invoice token, or an order token (shows its active invoice or a receipt). */
  async publicInvoice(token: string, ip: string) {
    let pctx = await this.publicCtx('invoice', token, ip);
    let byOrder = false;
    if (!pctx) {
      pctx = await this.publicCtx('order', token, ip);
      byOrder = true;
    }
    if (!pctx) throw notFound('Invoice');
    return this.dbs.publicTx(pctx, async (tx) => {
      const shop = await this.shop(tx);
      const [o] = byOrder
        ? await tx.select().from(orders).where(sql`${orders.publicToken} = ${token} and ${orders.deletedAt} is null`)
        : await tx.select().from(orders).where(sql`${orders.id} = (select order_id from invoices where public_token = ${token})`);
      if (!o) throw notFound('Invoice');
      const [inv] = byOrder
        ? await tx.select().from(invoices).where(and(eq(invoices.orderId, o.id), sql`${invoices.status} <> 'cancelled'`))
        : await tx.select().from(invoices).where(eq(invoices.publicToken, token));
      const cust = camelRow<Row>((await tx.execute(sql`select name, phone, address_line1, address_line2, city, state, pincode from customers where id = ${o.customerId}`)).rows[0]!);
      const gs = camelRows<Row>((await tx.execute(sql`select name, quantity, total_min_paise, total_max_paise, final_price_paise from garments where order_id = ${o.id} and deleted_at is null order by position`)).rows);
      const pays = camelRows<Row>((await tx.execute(sql`select amount_paise, method, type, paid_at from payments where order_id = ${o.id} and deleted_at is null order by paid_at`)).rows);
      const items = inv ? await tx.select({ description: invoiceItems.description, qty: invoiceItems.qty, unitPricePaise: invoiceItems.unitPricePaise, amountPaise: invoiceItems.amountPaise }).from(invoiceItems).where(eq(invoiceItems.invoiceId, inv.id)) : [];
      const { publicToken: _t, snapshot: _s, createdBy: _c, organizationId: _o, ...safeInv } = inv ?? ({} as Row);
      return {
        shop: { name: shop.name, logoUrl: await this.storage.downloadUrl(shop.logoUrl), address: shop.address, phone: shop.phone, email: shop.email, gstin: shop.gstin, invoiceFooter: shop.invoiceFooter },
        customer: cust,
        order: { code: o.code, orderDate: o.orderDate, deliveryDate: o.deliveryDate, status: o.status, ...orderMoney(o) },
        invoice: inv ? { ...safeInv, items } : null,
        garments: gs,
        payments: pays,
      };
    });
  }

  /**
   * Customer order card (public, by order token), as live: order, garments with measurements, fabric, notes,
   * photos and stage progress. Like live it carries no prices; it also leaves out staff names and internal costs.
   */
  async publicOrderCard(token: string, ip: string) {
    const pctx = await this.publicCtx('order', token, ip);
    if (!pctx) throw notFound('Order');
    return this.dbs.publicTx(pctx, async (tx) => {
      const shop = await this.shop(tx);
      const [o] = await tx.select().from(orders).where(sql`${orders.publicToken} = ${token} and ${orders.deletedAt} is null`);
      if (!o) throw notFound('Order');
      const defs = await tx.execute<{ key: string; label: string }>(sql`select key, label from workflow_stage_defs`);
      const [cust] = (await tx.execute<{ name: string; code: string }>(sql`select name, code from customers where id = ${o.customerId}`)).rows;
      const gs = camelRows<Row>(
        (
          await tx.execute(sql`
            select g.id, g.code, g.name, g.quantity, g.priority, g.estimated_delivery, g.measurements,
              g.fabric_source, g.fabric_meters, g.fabric_sufficiency, g.fabric_notes, g.additional_info,
              cat.name category_name, it.name item_name, f.name fabric_name, f.color fabric_color,
              j.code work_id, j.overall_status, j.current_stage_key,
              coalesce((select json_agg(json_build_object('stageKey', s.stage_key, 'state', s.state, 'completedAt', s.completed_at) order by s.position)
                from job_stages s where s.job_id = j.id), '[]') stages
            from garments g
              left join categories cat on cat.id = g.category_id
              left join items it on it.id = g.item_id
              left join fabrics f on f.id = g.fabric_id
              left join jobs j on j.garment_id = g.id and j.is_active
            where g.order_id = ${o.id} and g.deleted_at is null order by g.position`)
        ).rows,
      );
      const imgs = gs.length
        ? await this.storage.signMany(
            camelRows<{ garmentId: string; kind: string; key: string }>(
              (await tx.execute(sql`select garment_id, kind, key from garment_images where garment_id in (${sql.join(gs.map((g) => sql`${g.id}::uuid`), sql`, `)}) order by created_at`)).rows,
            ),
          )
        : [];
      const label = (k: string | null) => (k ? stageLabel(k, defs.rows) : null);
      return {
        shop: { name: shop.name, logoUrl: await this.storage.downloadUrl(shop.logoUrl), address: shop.address, phone: shop.phone },
        timezone: (shop.timezone as string | null) ?? 'Asia/Kolkata',
        order: { code: o.code, orderDate: o.orderDate, deliveryDate: o.deliveryDate, status: o.status, isRush: o.isRush, notes: o.billNotes },
        customer: { name: cust?.name ?? '', code: cust?.code ?? '' },
        garments: gs.map((g) => ({
          code: g.code,
          name: g.name,
          quantity: Number(g.quantity),
          categoryName: g.categoryName,
          itemName: g.itemName,
          priority: g.priority,
          estimatedDelivery: g.estimatedDelivery,
          measurements: (g.measurements as Record<string, unknown> | null) ?? {},
          fabric: {
            source: g.fabricSource,
            name: g.fabricName,
            color: g.fabricColor,
            meters: g.fabricMeters == null ? null : Number(g.fabricMeters),
            sufficiency: g.fabricSufficiency,
            notes: g.fabricNotes,
          },
          notes: g.additionalInfo,
          images: imgs.filter((i) => i.garmentId === g.id && i.url).map((i) => ({ kind: i.kind, url: i.url })),
          work: g.workId
            ? {
                code: g.workId,
                status: g.overallStatus,
                currentStage: label(g.currentStageKey as string | null),
                stages: (g.stages as Row[]).map((st) => ({ label: label(st.stageKey as string), state: st.state, completedAt: st.completedAt })),
              }
            : null,
        })),
      };
    });
  }

  /** Data for the A4 invoice PDF. */
  async pdfData(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const inv = await this.detailInTx(tx, id);
      const shop = await this.shop(tx);
      const cust = camelRow<Row>((await tx.execute(sql`select name, phone, address_line1, address_line2, city, state, pincode, code from customers where id = ${inv.customerId}`)).rows[0]!);
      return { inv, shop: { ...shop, logo: await this.storage.downloadUrl(shop.logoUrl).catch(() => null) }, cust };
    });
  }
}

