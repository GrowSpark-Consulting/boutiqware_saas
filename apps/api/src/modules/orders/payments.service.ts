import { Injectable } from '@nestjs/common';
import { and, eq, isNull, sql, onCommit, refreshCustomerMetrics, orders, payments, transactions, customers, type Tx } from '@bw/db';
import { checkPayment, formatINR, paymentState, PAYMENT_METHOD_LABELS, type PaymentType } from '@bw/domain';
import type { paymentInput, z } from '@bw/contracts';
import { DbService } from '../../common/db.service';
import { RealtimeService } from '../../common/realtime.service';
import type { TenantContext } from '../../common/context';
import { AppError, conflict, notFound } from '../../common/errors';
import { audit, camelRow, camelRows, emitEvent, notify, rangeFor } from '../../common/helpers';
import { effectiveTotals } from './pricing';
import { syncInvoiceForOrder } from '../billing/invoice-sync';

type PaymentIn = z.infer<typeof paymentInput>;

const categoryFor = (t: string) => (t === 'advance' ? 'customer-advance' : 'full-payment');
const accountFor = (m: string) => (m === 'cash' ? 'hand-cash' : 'bank');
const typeLabel: Record<string, string> = { advance: 'Advance', full: 'Full payment', final_settlement: 'Final settlement' };

function parsePaidAt(v?: string | null): Date {
  if (!v) return new Date();
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new AppError('BAD_DATE', 'Invalid payment date.', 400);
  if (d.getTime() > Date.now() + 24 * 3600_000) throw new AppError('BAD_DATE', 'Payment date cannot be in the future.', 400);
  return d;
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly dbs: DbService,
    private readonly realtime: RealtimeService,
  ) {}

  private async lockOrder(tx: Tx, id: string) {
    const [o] = await tx.select().from(orders).where(and(eq(orders.id, id), isNull(orders.deletedAt))).for('update');
    if (!o) throw notFound('Order');
    return o;
  }

  private async syncOrder(tx: Tx, orderId: string) {
    const [{ paid }] = (
      await tx.execute<{ paid: number }>(sql`select coalesce(sum(amount_paise),0)::bigint paid from payments where order_id = ${orderId} and deleted_at is null`)
    ).rows;
    const [o] = await tx.select().from(orders).where(eq(orders.id, orderId));
    const eff = effectiveTotals(o!);
    const st = paymentState(eff.min, eff.max, Number(paid));
    await tx.update(orders).set({ totalPaidPaise: Number(paid), paymentStatus: st.paymentStatus }).where(eq(orders.id, orderId));
    return st;
  }

  /**
   * Adds a payment with the live rules (type detection, no overpayment, nothing to pay = blocked),
   * posts the banking income entry and the payment.received event, all in the caller's transaction.
   */
  async addInTx(tx: Tx, ctx: TenantContext, orderId: string, p: PaymentIn, opts: { skipMetrics?: boolean; withNewOrder?: boolean } = {}) {
    const o = await this.lockOrder(tx, orderId);
    if (o.status === 'cancelled') throw conflict('ORDER_CANCELLED', 'Payments cannot be added to a cancelled order.');
    const eff = effectiveTotals(o);
    const check = checkPayment(eff.min, eff.max, Number(o.totalPaidPaise), p.amountPaise);
    if (!check.ok) {
      const status = check.code === 'ALREADY_PAID' ? 409 : 400;
      throw new AppError(check.code, check.message, status, check.maxAllowed !== undefined ? { maxAllowedPaise: check.maxAllowed } : {});
    }
    const [cust] = await tx.select({ name: customers.name }).from(customers).where(eq(customers.id, o.customerId));
    const paidAt = parsePaidAt(p.paidAt);
    const [pay] = await tx
      .insert(payments)
      .values({
        organizationId: ctx.orgId,
        orderId,
        customerId: o.customerId,
        amountPaise: p.amountPaise,
        type: check.type,
        method: p.method,
        referenceNumber: p.referenceNumber ?? null,
        paidAt,
        receivedBy: ctx.userId,
        receivedByName: ctx.userName,
        notes: p.notes ?? null,
        balanceMinAfter: check.balanceMinAfter,
        balanceMaxAfter: check.balanceMaxAfter,
      })
      .returning();
    await tx.insert(transactions).values({
      organizationId: ctx.orgId,
      type: 'income',
      category: categoryFor(check.type),
      amountPaise: p.amountPaise,
      method: p.method,
      account: accountFor(p.method),
      orderId,
      customerId: o.customerId,
      paymentId: pay!.id,
      referenceNumber: p.referenceNumber ?? null,
      occurredAt: paidAt,
      description: `${typeLabel[check.type]} for order #${o.code} (${cust?.name ?? ''})`,
      createdBy: ctx.userId,
    });
    await this.syncOrder(tx, orderId);
    await syncInvoiceForOrder(tx, orderId);
    // An advance taken with a new order is announced after the order confirmation message.
    await emitEvent(tx, ctx, 'payment.received', { orderId, paymentId: pay!.id, customerId: o.customerId, amountPaise: p.amountPaise, code: o.code }, { delaySec: opts.withNewOrder ? 15 : 0 });
    await notify(tx, ctx.orgId, {
      type: 'payment',
      title: 'Payment received',
      message: `${formatINR(p.amountPaise)} ${typeLabel[check.type]!.toLowerCase()} received for order #${o.code} from ${cust?.name ?? 'customer'}`,
      refType: 'order',
      refId: orderId,
    });
    await audit(tx, ctx, 'PAYMENT_ADD', 'order', orderId, { description: `${formatINR(p.amountPaise)} ${typeLabel[check.type]?.toLowerCase() ?? 'payment'} by ${PAYMENT_METHOD_LABELS[p.method] ?? p.method} for order #${o.code}`, after: pay });
    if (!opts.skipMetrics) await refreshCustomerMetrics(tx, ctx.orgId, [o.customerId], ctx.timezone);
    onCommit(() => this.realtime.toOrg(ctx.orgId, 'notification.new', {}));
    onCommit(() => this.realtime.toOrg(ctx.orgId, 'order.updated', { orderId }));
    return pay!;
  }

  add(ctx: TenantContext, orderId: string, p: PaymentIn) {
    return this.dbs.tx(ctx, (tx) => this.addInTx(tx, ctx, orderId, p));
  }

  listForOrder(ctx: TenantContext, orderId: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [o] = await tx.select().from(orders).where(and(eq(orders.id, orderId), isNull(orders.deletedAt)));
      if (!o) throw notFound('Order');
      const rows = await tx.select().from(payments).where(and(eq(payments.orderId, orderId), isNull(payments.deletedAt))).orderBy(sql`${payments.paidAt} desc`);
      const eff = effectiveTotals(o);
      return { payments: rows, summary: paymentState(eff.min, eff.max, Number(o.totalPaidPaise)) };
    });
  }

  get(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const r = await tx.execute(sql`
        select p.*, o.code order_code, c.name customer_name, c.phone customer_phone
        from payments p join orders o on o.id = p.order_id join customers c on c.id = p.customer_id
        where p.id = ${id} and p.deleted_at is null`);
      if (!r.rows[0]) throw notFound('Payment');
      return camelRow(r.rows[0]);
    });
  }

  /** Edit amount, method, date, reference or notes. The type is re-detected against the other payments. */
  update(ctx: TenantContext, id: string, b: Partial<PaymentIn>) {
    return this.dbs.tx(ctx, async (tx) => {
      const [before] = await tx.select().from(payments).where(and(eq(payments.id, id), isNull(payments.deletedAt)));
      if (!before) throw notFound('Payment');
      const o = await this.lockOrder(tx, before.orderId);
      if (o.status === 'cancelled') throw conflict('ORDER_CANCELLED', 'Payments of a cancelled order cannot be changed.');
      const amount = b.amountPaise ?? Number(before.amountPaise);
      const others = Number(o.totalPaidPaise) - Number(before.amountPaise);
      const eff = effectiveTotals(o);
      const remainingMax = Math.max(0, eff.max - others);
      const remainingMin = Math.max(0, eff.min - others);
      if (amount > remainingMax)
        throw new AppError('EXCEEDS_BALANCE', 'Amount exceeds the maximum remaining balance', 400, { maxAllowedPaise: remainingMax });
      let type: PaymentType = amount >= remainingMin ? 'full' : 'advance';
      if (type === 'full' && others > 0) type = 'final_settlement';
      const paidAt = b.paidAt !== undefined ? parsePaidAt(b.paidAt) : before.paidAt;
      const [row] = await tx
        .update(payments)
        .set({
          amountPaise: amount,
          type,
          method: b.method ?? before.method,
          referenceNumber: b.referenceNumber !== undefined ? b.referenceNumber : before.referenceNumber,
          notes: b.notes !== undefined ? b.notes : before.notes,
          paidAt,
          balanceMinAfter: Math.max(0, eff.min - others - amount),
          balanceMaxAfter: Math.max(0, eff.max - others - amount),
        })
        .where(eq(payments.id, id))
        .returning();
      await tx
        .update(transactions)
        .set({ amountPaise: amount, method: row!.method, account: accountFor(row!.method), category: categoryFor(type), occurredAt: paidAt, referenceNumber: row!.referenceNumber })
        .where(eq(transactions.paymentId, id));
      await this.syncOrder(tx, o.id);
      await syncInvoiceForOrder(tx, o.id);
      await audit(tx, ctx, 'PAYMENT_EDIT', 'order', o.id, { description: `Payment on order #${o.code} edited`, before, after: row });
      await refreshCustomerMetrics(tx, ctx.orgId, [o.customerId], ctx.timezone);
      onCommit(() => this.realtime.toOrg(ctx.orgId, 'order.updated', { orderId: o.id }));
      return row!;
    });
  }

  remove(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [before] = await tx.select().from(payments).where(and(eq(payments.id, id), isNull(payments.deletedAt)));
      if (!before) throw notFound('Payment');
      const o = await this.lockOrder(tx, before.orderId);
      await tx.update(payments).set({ deletedAt: new Date() }).where(eq(payments.id, id));
      await tx.delete(transactions).where(eq(transactions.paymentId, id));
      await this.syncOrder(tx, o.id);
      await syncInvoiceForOrder(tx, o.id);
      await audit(tx, ctx, 'PAYMENT_DELETE', 'order', o.id, { description: `${formatINR(Number(before.amountPaise))} payment on order #${o.code} deleted`, before });
      await refreshCustomerMetrics(tx, ctx.orgId, [o.customerId], ctx.timezone);
      onCommit(() => this.realtime.toOrg(ctx.orgId, 'order.updated', { orderId: o.id }));
      return { ok: true };
    });
  }

  stats(ctx: TenantContext, q: { range?: string; from?: string; to?: string }) {
    return this.dbs.tx(ctx, async (tx) => {
      const { from, to } = rangeFor(q.range ?? 'month', ctx.timezone, q.from, q.to);
      const day = sql`(p.paid_at at time zone ${ctx.timezone})::date`;
      const [tot] = (
        await tx.execute(sql`
          select coalesce(sum(amount_paise),0)::bigint total_paise, count(*)::int count,
                 coalesce(sum(amount_paise) filter (where ${day} = (now() at time zone ${ctx.timezone})::date),0)::bigint today_paise,
                 coalesce(sum(amount_paise) filter (where type = 'advance'),0)::bigint advance_paise,
                 coalesce(sum(amount_paise) filter (where type <> 'advance'),0)::bigint settlement_paise
          from payments p where p.deleted_at is null and ${day} between ${from}::date and ${to}::date`)
      ).rows;
      const byMethod = await tx.execute<{ method: string; amount: number; count: number }>(sql`
        select method, sum(amount_paise)::bigint amount, count(*)::int count from payments p
        where p.deleted_at is null and ${day} between ${from}::date and ${to}::date group by method`);
      const [due] = (
        await tx.execute(sql`
          select coalesce(sum(greatest(coalesce(final_amount_paise, total_min_paise) - total_paid_paise, 0)),0)::bigint outstanding_min_paise,
                 coalesce(sum(greatest(coalesce(final_amount_paise, total_max_paise) - total_paid_paise, 0)),0)::bigint outstanding_max_paise
          from orders where deleted_at is null and status <> 'cancelled'`)
      ).rows;
      const recent = await tx.execute(sql`
        select p.id, p.amount_paise, p.type, p.method, p.paid_at, o.code order_code, o.id order_id, c.name customer_name
        from payments p join orders o on o.id = p.order_id join customers c on c.id = p.customer_id
        where p.deleted_at is null order by p.paid_at desc limit 10`);
      return {
        from,
        to,
        ...camelRow(tot!),
        ...camelRow(due!),
        byMethod: Object.fromEntries(byMethod.rows.map((m) => [m.method, { amountPaise: Number(m.amount), count: Number(m.count) }])),
        recent: camelRows(recent.rows),
      };
    });
  }
}
