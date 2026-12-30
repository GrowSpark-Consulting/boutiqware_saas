import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { eq, inArray, sql, transactions, orders, customers, people, type Tx, type SQL } from '@bw/db';
import { TRANSACTION_CATEGORY_LABELS, transactionCategoryCheck, type transactionInput, type transactionUpdate, type z } from '@bw/contracts';
import { DbService } from '../../common/db.service';
import type { TenantContext } from '../../common/context';
import { AppError, conflict, notFound } from '../../common/errors';
import { audit, camelRow, camelRows, likeTerm, paged, rangeFor } from '../../common/helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

export interface TxQuery {
  type?: string;
  account?: string;
  category?: string;
  method?: string;
  from?: string;
  to?: string;
  month?: string; // YYYY-MM
  period?: string; // today | week | month | year | all (shop time zone, week from Sunday)
  orderId?: string;
  customerId?: string;
  personId?: string;
  source?: string; // manual | payment | salary
  search?: string;
  sort?: string; // newest | oldest | amount_desc | amount_asc
  page?: string | number;
  pageSize?: string | number;
}

const PAYMENT_CATEGORIES = ['customer-advance', 'full-payment', 'part-payment'];
/** Categories only the order payment and payroll flows may write, so order balances and salary records stay in step with Banking. */
function refuseSystemCategory(type: string, category: string) {
  if (type === 'income' && PAYMENT_CATEGORIES.includes(category))
    throw conflict('USE_ORDER_PAYMENT', 'Record order payments from the order (Add Payment), so the order balance and invoice stay correct.');
  if (type === 'expense' && category === 'salary')
    throw conflict('USE_PAYROLL', 'Pay salaries from Payroll, so the salary record and slip stay correct.');
}
const accountFor = (method: string) => (method === 'cash' ? 'hand-cash' : 'bank');
const labelFor = (category: string, custom?: string | null) =>
  category.startsWith('other-') && custom ? custom : (TRANSACTION_CATEGORY_LABELS[category] ?? category);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;
const DATETIME_TZ_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;

/** Banking ledger (income and expense) and the reports. Payment and salary rows are written by those modules. */
@Injectable()
export class FinanceService {
  constructor(private readonly dbs: DbService) {}

  /**
   * Transaction time from the form, as live: a plain date keeps the current time of day in the shop's
   * time zone; a local date-time is read in the shop's time zone; an ISO time with an offset is used as is.
   */
  private occurredAtSql(v: string | null | undefined, tz: string): SQL {
    if (!v) return sql`now()`;
    if (DATE_RE.test(v) && !Number.isNaN(Date.parse(v)))
      return sql`((${v} || ' ' || to_char(now() at time zone ${tz}, 'HH24:MI:SS'))::timestamp at time zone ${tz})`;
    if (DATETIME_RE.test(v)) return sql`(${v.replace(' ', 'T')}::timestamp at time zone ${tz})`;
    if (DATETIME_TZ_RE.test(v) && !Number.isNaN(Date.parse(v))) return sql`${new Date(v).toISOString()}::timestamptz`;
    throw new AppError('VALIDATION', 'Invalid transaction date', 400, { field: 'occurredAt' });
  }

  private where(ctx: TenantContext, q: TxQuery): SQL {
    if (q.period && q.period !== 'all' && !q.from && !q.to && !q.month) q = { ...q, ...rangeFor(q.period, ctx.timezone, undefined, undefined, { weekStartsSunday: true }) };
    const day = sql`(t.occurred_at at time zone ${ctx.timezone})::date`;
    const parts: SQL[] = [sql`true`];
    if (q.type === 'income' || q.type === 'expense') parts.push(sql`t.type = ${q.type}`);
    if (q.account === 'hand-cash' || q.account === 'bank') parts.push(sql`t.account = ${q.account}`);
    if (q.category) parts.push(sql`t.category = ${q.category}`);
    if (q.method) parts.push(sql`t.method = ${q.method}`);
    if (q.month && /^\d{4}-\d{2}$/.test(q.month)) parts.push(sql`to_char(${day}, 'YYYY-MM') = ${q.month}`);
    if (q.from && DATE_RE.test(q.from)) parts.push(sql`${day} >= ${q.from}::date`);
    if (q.to && DATE_RE.test(q.to)) parts.push(sql`${day} <= ${q.to}::date`);
    if (q.orderId) parts.push(sql`t.order_id = ${q.orderId}::uuid`);
    if (q.customerId) parts.push(sql`t.customer_id = ${q.customerId}::uuid`);
    if (q.personId) parts.push(sql`t.person_id = ${q.personId}::uuid`);
    if (q.source === 'payment') parts.push(sql`t.payment_id is not null`);
    if (q.source === 'salary') parts.push(sql`t.salary_payment_id is not null`);
    if (q.source === 'manual') parts.push(sql`t.payment_id is null and t.salary_payment_id is null`);
    if (q.search?.trim()) {
      const s = likeTerm(q.search.trim());
      parts.push(sql`(t.description ilike ${s} or t.reference_number ilike ${s} or t.category ilike ${s} or t.custom_category ilike ${s}
        or t.method ilike ${s} or t.account ilike ${s} or c.name ilike ${s} or c.phone ilike ${s} or p.name ilike ${s} or o.code ilike ${s})`);
    }
    return sql.join(parts, sql` and `);
  }

  private readonly fromSql = sql`from transactions t
      left join customers c on c.id = t.customer_id
      left join orders o on o.id = t.order_id
      left join people p on p.id = t.person_id`;

  private shape(r: Row): Row {
    return {
      ...r,
      categoryLabel: labelFor(r.category, r.customCategory),
      isSystemGenerated: !!(r.paymentId || r.salaryPaymentId),
      sourceType: r.paymentId ? 'payment' : r.salaryPaymentId ? 'salary' : 'manual',
    };
  }

  private async summaryFor(tx: Tx, where: SQL): Promise<Row> {
    const [s] = (
      await tx.execute(sql`
        select coalesce(sum(t.amount_paise) filter (where t.type='income'),0)::bigint total_income,
               coalesce(sum(t.amount_paise) filter (where t.type='expense'),0)::bigint total_expense,
               coalesce(sum(t.amount_paise) filter (where t.type='income' and t.account='hand-cash'),0)::bigint hc_income,
               coalesce(sum(t.amount_paise) filter (where t.type='expense' and t.account='hand-cash'),0)::bigint hc_expense,
               coalesce(sum(t.amount_paise) filter (where t.type='income' and t.account='bank'),0)::bigint bank_income,
               coalesce(sum(t.amount_paise) filter (where t.type='expense' and t.account='bank'),0)::bigint bank_expense,
               count(*) filter (where t.account='hand-cash')::int hc_count,
               count(*) filter (where t.account='bank')::int bank_count
        ${this.fromSql} where ${where}`)
    ).rows as Row[];
    const n = (k: string) => Number(s![k]);
    const handCash = { incomePaise: n('hc_income'), expensePaise: n('hc_expense'), balancePaise: n('hc_income') - n('hc_expense'), count: n('hc_count') };
    const bank = { incomePaise: n('bank_income'), expensePaise: n('bank_expense'), balancePaise: n('bank_income') - n('bank_expense'), count: n('bank_count') };
    return {
      totalIncomePaise: n('total_income'),
      totalExpensePaise: n('total_expense'),
      netBalancePaise: n('total_income') - n('total_expense'),
      handCash,
      bank,
      totalBalancePaise: handCash.balancePaise + bank.balancePaise,
    };
  }

  list(ctx: TenantContext, q: TxQuery) {
    return this.dbs.tx(ctx, async (tx) => {
      const page = Math.max(1, Number(q.page) || 1);
      const pageSize = Math.min(500, Math.max(1, Number(q.pageSize) || 20));
      const where = this.where(ctx, q);
      const order =
        q.sort === 'oldest'
          ? sql`t.occurred_at asc, t.id asc`
          : q.sort === 'amount_desc'
            ? sql`t.amount_paise desc, t.occurred_at desc`
            : q.sort === 'amount_asc'
              ? sql`t.amount_paise asc, t.occurred_at desc`
              : sql`t.occurred_at desc, t.id desc`;
      const rows = await tx.execute(sql`
        select t.*, c.name customer_name, c.phone customer_phone, c.code customer_code, o.code order_code, o.status order_status,
               p.name person_name, p.code person_code
        ${this.fromSql} where ${where} order by ${order} limit ${pageSize} offset ${(page - 1) * pageSize}`);
      const [{ total }] = (await tx.execute<{ total: number }>(sql`select count(*)::int total ${this.fromSql} where ${where}`)).rows;
      const summary = await this.summaryFor(tx, where);
      return { ...paged(camelRows<Row>(rows.rows).map((r) => this.shape(r)), Number(total), page, pageSize), summary };
    });
  }

  /** Months that have transactions (newest first), for the month filter. */
  months(ctx: TenantContext, q: { type?: string; account?: string }) {
    return this.dbs.tx(ctx, async (tx) => {
      const r = await tx.execute<{ ym: string }>(sql`
        select distinct to_char(t.occurred_at at time zone ${ctx.timezone}, 'YYYY-MM') ym from transactions t
        where ${this.where(ctx, { type: q.type, account: q.account })} order by ym desc`);
      const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
      return r.rows.map(({ ym }) => {
        const [y, m] = ym.split('-').map(Number) as [number, number];
        const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
        return { year: y, month: m, value: ym, label: `${names[m - 1]} ${y}`, startDate: `${ym}-01`, endDate: `${ym}-${String(last).padStart(2, '0')}` };
      });
    });
  }

  private async detail(tx: Tx, ctx: TenantContext, id: string): Promise<Row> {
    const r = await tx.execute(sql`
      select t.*, c.name customer_name, c.phone customer_phone, c.code customer_code, o.code order_code, o.status order_status,
             o.delivery_date order_delivery_date, p.name person_name, p.code person_code, p.type person_type
      ${this.fromSql} where t.id = ${id}::uuid`);
    if (!r.rows[0]) throw notFound('Transaction');
    return this.shape(camelRow<Row>(r.rows[0]));
  }

  get(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, (tx) => this.detail(tx, ctx, id));
  }

  private async checkLinks(tx: Tx, b: { type: string; category: string; orderId?: string | null; customerId?: string | null; personId?: string | null }) {
    let customerId = b.customerId ?? null;
    refuseSystemCategory(b.type, b.category);
    if (b.orderId) {
      const [o] = await tx.select({ id: orders.id, customerId: orders.customerId }).from(orders).where(eq(orders.id, b.orderId));
      if (!o) throw new AppError('BAD_ORDER', 'Order not found', 400);
      if (customerId && customerId !== o.customerId) throw new AppError('BAD_CUSTOMER', 'This customer does not own the selected order', 400);
      customerId = o.customerId;
    }
    if (customerId) {
      const [c] = await tx.select({ id: customers.id }).from(customers).where(eq(customers.id, customerId));
      if (!c) throw new AppError('BAD_CUSTOMER', 'Customer not found', 400);
    }
    if (b.personId) {
      const [p] = await tx.select({ id: people.id }).from(people).where(eq(people.id, b.personId));
      if (!p) throw new AppError('BAD_PERSON', 'Staff member not found', 400);
    }
    return customerId;
  }

  create(ctx: TenantContext, b: z.infer<typeof transactionInput>) {
    return this.dbs.tx(ctx, async (tx) => {
      const customerId = await this.checkLinks(tx, b);
      const [row] = await tx
        .insert(transactions)
        .values({
          organizationId: ctx.orgId,
          type: b.type,
          category: b.category,
          customCategory: b.category.startsWith('other-') ? b.customCategory!.trim() : null,
          amountPaise: b.amountPaise,
          method: b.method,
          account: accountFor(b.method),
          orderId: b.orderId ?? null,
          customerId,
          personId: b.personId ?? null,
          referenceNumber: b.referenceNumber || null,
          description: b.description?.trim() || null,
          occurredAt: this.occurredAtSql(b.occurredAt, ctx.timezone),
          createdBy: ctx.userId,
        })
        .returning();
      const label = labelFor(row!.category, row!.customCategory);
      await audit(tx, ctx, 'CREATE', 'transaction', row!.id, {
        description: `${b.type === 'income' ? 'Income' : 'Expense'} ₹${(b.amountPaise / 100).toFixed(2)} added (${label})`,
        after: row,
      });
      return this.detail(tx, ctx, row!.id);
    });
  }

  private async lockManual(tx: Tx, id: string) {
    const [t] = await tx.select().from(transactions).where(eq(transactions.id, id)).for('update');
    if (!t) throw notFound('Transaction');
    if (t.paymentId)
      throw conflict('LINKED_TRANSACTION', 'This entry was created by an order payment. Edit or delete the payment from the order instead.', {
        paymentId: t.paymentId,
        orderId: t.orderId,
      });
    if (t.salaryPaymentId)
      throw conflict('LINKED_TRANSACTION', 'This entry was created by a salary payment. Change it from Payroll instead.', { salaryPaymentId: t.salaryPaymentId });
    return t;
  }

  update(ctx: TenantContext, id: string, b: z.infer<typeof transactionUpdate>) {
    return this.dbs.tx(ctx, async (tx) => {
      const before = await this.lockManual(tx, id);
      const category = b.category ?? before.category;
      const custom = b.customCategory !== undefined ? b.customCategory : before.customCategory;
      const issues: string[] = [];
      transactionCategoryCheck(before.type as 'income' | 'expense', { category, customCategory: custom }, {
        addIssue: (i: { message?: string }) => issues.push(i.message ?? 'Invalid category'),
      } as never);
      if (issues.length) throw new AppError('VALIDATION', issues[0]!, 400, { field: 'category' });
      if (b.category && b.category !== before.category) refuseSystemCategory(before.type, category);
      const set: Record<string, unknown> = {
        category,
        customCategory: category.startsWith('other-') ? (custom ?? '').trim() || null : null,
      };
      if (b.amountPaise !== undefined) set.amountPaise = b.amountPaise;
      if (b.method) {
        set.method = b.method;
        set.account = accountFor(b.method);
      }
      if (b.description !== undefined) set.description = b.description?.trim() || null;
      if (b.referenceNumber !== undefined) set.referenceNumber = b.referenceNumber || null;
      if (b.occurredAt) set.occurredAt = this.occurredAtSql(b.occurredAt, ctx.timezone);
      const [after] = await tx.update(transactions).set(set).where(eq(transactions.id, id)).returning();
      await audit(tx, ctx, 'UPDATE', 'transaction', id, { description: `${before.type === 'income' ? 'Income' : 'Expense'} entry updated`, before, after });
      return this.detail(tx, ctx, id);
    });
  }

  remove(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const before = await this.lockManual(tx, id);
      await tx.delete(transactions).where(eq(transactions.id, id));
      await audit(tx, ctx, 'DELETE', 'transaction', id, {
        description: `${before.type === 'income' ? 'Income' : 'Expense'} ₹${(before.amountPaise / 100).toFixed(2)} deleted (${labelFor(before.category, before.customCategory)})`,
        before,
      });
      return { ok: true };
    });
  }

  /** Live: refuses the whole batch when any entry is linked to an order; here, when any came from a payment or salary. */
  bulkRemove(ctx: TenantContext, ids: string[]) {
    return this.dbs.tx(ctx, async (tx) => {
      const rows = await tx.select().from(transactions).where(inArray(transactions.id, ids)).for('update');
      const linked = rows.filter((t) => t.paymentId || t.salaryPaymentId || t.orderId).map((t) => t.id);
      if (linked.length) throw conflict('LINKED_TRANSACTION', 'Cannot delete transactions linked to orders, payments or salaries.', { linked });
      if (!rows.length) return { deletedCount: 0 };
      await tx.delete(transactions).where(inArray(transactions.id, rows.map((t) => t.id)));
      for (const t of rows) await audit(tx, ctx, 'DELETE', 'transaction', t.id, { description: 'Bulk delete', before: t });
      return { deletedCount: rows.length };
    });
  }

  /** Banking overview: period totals (week starts Sunday, as live), auto income, category breakdown, recent rows, running balances. */
  summary(ctx: TenantContext, q: { period?: string; from?: string; to?: string }) {
    return this.dbs.tx(ctx, async (tx) => {
      const period = q.period ?? 'month';
      const { from, to } = rangeFor(q.from && q.to ? 'custom' : period, ctx.timezone, q.from, q.to, { weekStartsSunday: true });
      const where = period === 'all' && !(q.from && q.to) ? sql`true` : this.where(ctx, { from, to });
      const [s] = (
        await tx.execute(sql`
          select coalesce(sum(amount_paise) filter (where type='income' and account='hand-cash'),0)::bigint inc_hc,
                 coalesce(sum(amount_paise) filter (where type='income' and account='bank'),0)::bigint inc_bank,
                 count(*) filter (where type='income')::int inc_count,
                 coalesce(sum(amount_paise) filter (where type='income' and order_id is not null and account='hand-cash'),0)::bigint auto_hc,
                 coalesce(sum(amount_paise) filter (where type='income' and order_id is not null and account='bank'),0)::bigint auto_bank,
                 count(*) filter (where type='income' and order_id is not null)::int auto_count,
                 coalesce(sum(amount_paise) filter (where type='expense' and account='hand-cash'),0)::bigint exp_hc,
                 coalesce(sum(amount_paise) filter (where type='expense' and account='bank'),0)::bigint exp_bank,
                 count(*) filter (where type='expense')::int exp_count
          from transactions t where ${where}`)
      ).rows as Row[];
      const n = (k: string) => Number(s![k]);
      const income = {
        handCashPaise: n('inc_hc'),
        bankPaise: n('inc_bank'),
        totalPaise: n('inc_hc') + n('inc_bank'),
        count: n('inc_count'),
        autoIncomePaise: n('auto_hc') + n('auto_bank'),
        autoHandCashPaise: n('auto_hc'),
        autoBankPaise: n('auto_bank'),
        autoCount: n('auto_count'),
      };
      const expense = { handCashPaise: n('exp_hc'), bankPaise: n('exp_bank'), totalPaise: n('exp_hc') + n('exp_bank'), count: n('exp_count') };
      const cats = await tx.execute(sql`
        select type, category, custom_category, sum(amount_paise)::bigint total_paise, count(*)::int count
        from transactions t where ${where} group by type, category, custom_category order by total_paise desc`);
      const recent = (cond: SQL) =>
        tx.execute(sql`
          select t.*, c.name customer_name, o.code order_code, p.name person_name
          ${this.fromSql} where ${where} and ${cond} order by t.occurred_at desc limit 5`);
      const [ai, ex] = await Promise.all([recent(sql`t.type='income' and t.order_id is not null`), recent(sql`t.type='expense'`)]);
      const balances = await this.summaryFor(tx, sql`true`);
      return {
        period,
        from: period === 'all' && !(q.from && q.to) ? null : from,
        to,
        income,
        expense,
        netAmountPaise: income.totalPaise - expense.totalPaise,
        categoryBreakdown: camelRows<Row>(cats.rows).map((r) => ({ ...r, label: labelFor(r.category, r.customCategory) })),
        recentAutoIncome: camelRows<Row>(ai.rows).map((r) => this.shape(r)),
        recentExpense: camelRows<Row>(ex.rows).map((r) => this.shape(r)),
        balances: { handCashPaise: balances.handCash.balancePaise, bankPaise: balances.bank.balancePaise, totalPaise: balances.totalBalancePaise },
      };
    });
  }

  async exportXlsx(ctx: TenantContext, q: TxQuery): Promise<Buffer> {
    const rows = await this.dbs.tx(ctx, async (tx) => {
      const r = await tx.execute(sql`
        select t.*, c.name customer_name, c.phone customer_phone, o.code order_code, p.name person_name
        ${this.fromSql} where ${this.where(ctx, q)} order by t.occurred_at desc limit 50000`);
      return camelRows<Row>(r.rows);
    });
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Transactions');
    ws.columns = [
      { header: 'Date', key: 'date', width: 12 },
      { header: 'Time', key: 'time', width: 10 },
      { header: 'Type', key: 'type', width: 9 },
      { header: 'Category', key: 'categoryLabel', width: 22 },
      { header: 'Amount (₹)', key: 'amount', width: 13 },
      { header: 'Payment Method', key: 'method', width: 15 },
      { header: 'Account', key: 'accountLabel', width: 11 },
      { header: 'Customer Name', key: 'customerName', width: 22 },
      { header: 'Customer Phone', key: 'customerPhone', width: 15 },
      { header: 'Order ID', key: 'orderCode', width: 16 },
      { header: 'Staff', key: 'personName', width: 18 },
      { header: 'Description', key: 'description', width: 30 },
      { header: 'Reference Number', key: 'referenceNumber', width: 18 },
    ];
    ws.getRow(1).font = { bold: true };
    const fDate = new Intl.DateTimeFormat('en-IN', { timeZone: ctx.timezone, day: '2-digit', month: '2-digit', year: 'numeric' });
    const fTime = new Intl.DateTimeFormat('en-IN', { timeZone: ctx.timezone, hour: '2-digit', minute: '2-digit', hour12: true });
    for (const t of rows) {
      const at = new Date(t.occurredAt);
      ws.addRow({
        ...t,
        date: fDate.format(at),
        time: fTime.format(at),
        categoryLabel: labelFor(t.category, t.customCategory),
        amount: Number(t.amountPaise) / 100,
        accountLabel: t.account === 'hand-cash' ? 'Hand Cash' : 'Bank',
      });
    }
    ws.getColumn('amount').numFmt = '#,##0.00';
    return Buffer.from(await wb.xlsx.writeBuffer());
  }
}
