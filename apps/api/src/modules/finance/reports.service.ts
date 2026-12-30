import { Injectable } from '@nestjs/common';
import { sql, type Tx } from '@bw/db';
import { REPORT_TYPES, TRANSACTION_CATEGORY_LABELS } from '@bw/contracts';
import { DbService } from '../../common/db.service';
import type { TenantContext } from '../../common/context';
import { AppError } from '../../common/errors';
import { camelRow, camelRows, rangeFor } from '../../common/helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
type Range = { from: string; to: string };

/** Value of an order: the final price once locked, otherwise the upper estimate (same as CRM spend). */
const ORDER_VALUE = sql`coalesce(o.final_amount_paise, o.total_max_paise)`;

/**
 * The six reports (spec GET /reports/:type). All money is integer paise summed in SQL;
 * dates are the shop's local dates. The live site shows placeholders for these pages.
 */
@Injectable()
export class ReportsService {
  constructor(private readonly dbs: DbService) {}

  run(ctx: TenantContext, type: string, q: { range?: string; from?: string; to?: string }) {
    if (!(REPORT_TYPES as readonly string[]).includes(type)) throw new AppError('NOT_FOUND', 'Unknown report', 404);
    const kind = q.from && q.to ? 'custom' : (q.range ?? 'month');
    const r = rangeFor(kind, ctx.timezone, q.from, q.to);
    return this.dbs.tx(ctx, async (tx) => {
      // "All time" starts at the shop's first record, not a fixed year, so daily series stay short.
      if (kind === 'all') r.from = await this.firstDay(tx, ctx.timezone, r.to);
      const body =
        type === 'sales'
          ? await this.sales(tx, ctx, r)
          : type === 'production'
            ? await this.production(tx, ctx, r)
            : type === 'staff-performance'
              ? await this.staff(tx, ctx, r)
              : type === 'financial'
                ? await this.financial(tx, ctx, r)
                : type === 'customer-analytics'
                  ? await this.customers(tx, ctx, r)
                  : await this.inventory(tx, ctx, r);
      return { type, from: r.from, to: r.to, generatedAt: new Date().toISOString(), ...body };
    });
  }

  private async firstDay(tx: Tx, tz: string, fallback: string): Promise<string> {
    const [row] = (
      await tx.execute<{ d: string | null }>(sql`
        select to_char(least(
          (select min((order_date at time zone ${tz})::date) from orders where deleted_at is null),
          (select min((occurred_at at time zone ${tz})::date) from transactions),
          (select min((created_at at time zone ${tz})::date) from customers where deleted_at is null),
          (select min((created_at at time zone ${tz})::date) from jobs),
          (select min((created_at at time zone ${tz})::date) from inventory_movements)
        ), 'YYYY-MM-DD') d`)
    ).rows;
    return row?.d && row.d < fallback ? row.d : fallback;
  }

  private day(col: SqlCol, tz: string) {
    return sql`(${col} at time zone ${tz})::date`;
  }

  private async rows(tx: Tx, q: ReturnType<typeof sql>): Promise<Row[]> {
    return camelRows<Row>((await tx.execute(q)).rows);
  }

  private async one(tx: Tx, q: ReturnType<typeof sql>): Promise<Row> {
    return camelRow<Row>((await tx.execute(q)).rows[0] ?? {});
  }

  // ---------------- sales ----------------
  private async sales(tx: Tx, ctx: TenantContext, r: Range) {
    const od = this.day(sql`o.order_date`, ctx.timezone);
    const pd = this.day(sql`p.paid_at`, ctx.timezone);
    const inRange = sql`o.deleted_at is null and o.status <> 'draft' and ${od} between ${r.from}::date and ${r.to}::date`;
    const totals = await this.one(
      tx,
      sql`select count(*) filter (where o.status <> 'cancelled')::int orders,
                 count(*) filter (where o.status = 'cancelled')::int cancelled_orders,
                 count(*) filter (where o.status = 'delivered')::int delivered_orders,
                 coalesce(sum(${ORDER_VALUE}) filter (where o.status <> 'cancelled'),0)::bigint order_value_paise,
                 coalesce(sum(greatest(${ORDER_VALUE} - o.total_paid_paise, 0)) filter (where o.status <> 'cancelled'),0)::bigint outstanding_paise,
                 coalesce(sum(${ORDER_VALUE}) filter (where o.status <> 'cancelled') / nullif(count(*) filter (where o.status <> 'cancelled'),0),0)::bigint avg_order_value_paise,
                 count(*) filter (where o.is_rush and o.status <> 'cancelled')::int rush_orders
          from orders o where ${inRange}`,
    );
    const collected = await this.one(
      tx,
      sql`select coalesce(sum(p.amount_paise),0)::bigint collected_paise, count(*)::int payments
          from payments p where p.deleted_at is null and ${pd} between ${r.from}::date and ${r.to}::date`,
    );
    const daily = await this.rows(
      tx,
      sql`with d as (select generate_series(${r.from}::date, ${r.to}::date, interval '1 day')::date as day),
          o as (select ${od} as day, count(*)::int orders, sum(${ORDER_VALUE})::bigint value from orders o
                where ${inRange} and o.status <> 'cancelled' group by 1),
          p as (select ${pd} as day, sum(p.amount_paise)::bigint collected from payments p
                where p.deleted_at is null and ${pd} between ${r.from}::date and ${r.to}::date group by 1)
          select to_char(d.day,'YYYY-MM-DD') as date, coalesce(o.orders,0)::int orders, coalesce(o.value,0)::bigint order_value_paise,
                 coalesce(p.collected,0)::bigint collected_paise
          from d left join o on o.day = d.day left join p on p.day = d.day order by d.day`,
    );
    const byMethod = await this.rows(
      tx,
      sql`select p.method, sum(p.amount_paise)::bigint amount_paise, count(*)::int count from payments p
          where p.deleted_at is null and ${pd} between ${r.from}::date and ${r.to}::date group by p.method order by amount_paise desc`,
    );
    const byStatus = await this.rows(
      tx,
      sql`select o.status, count(*)::int count, coalesce(sum(${ORDER_VALUE}),0)::bigint value_paise from orders o where ${inRange} group by o.status order by count desc`,
    );
    const topItems = await this.rows(
      tx,
      sql`select g.name, coalesce(cat.name, 'Uncategorised') category, count(*)::int garments,
                 sum(coalesce(g.final_price_paise, g.total_max_paise))::bigint value_paise
          from garments g join orders o on o.id = g.order_id left join categories cat on cat.id = g.category_id
          where ${inRange} and o.status <> 'cancelled' and g.deleted_at is null
          group by g.name, cat.name order by garments desc, value_paise desc limit 10`,
    );
    const byCategory = await this.rows(
      tx,
      sql`select coalesce(cat.name, 'Uncategorised') category, count(*)::int garments,
                 sum(coalesce(g.final_price_paise, g.total_max_paise))::bigint value_paise
          from garments g join orders o on o.id = g.order_id left join categories cat on cat.id = g.category_id
          where ${inRange} and o.status <> 'cancelled' and g.deleted_at is null
          group by 1 order by value_paise desc`,
    );
    return { totals: { ...totals, ...collected }, daily, byMethod, byStatus, topItems, byCategory };
  }

  // ---------------- production ----------------
  private async production(tx: Tx, ctx: TenantContext, r: Range) {
    const today = sql`(now() at time zone ${ctx.timezone})::date`;
    const jd = this.day(sql`j.created_at`, ctx.timezone);
    const cd = this.day(sql`j.completed_at`, ctx.timezone);
    const totals = await this.one(
      tx,
      sql`select count(*) filter (where ${jd} between ${r.from}::date and ${r.to}::date)::int jobs_created,
                 count(*) filter (where j.overall_status = 'completed' and ${cd} between ${r.from}::date and ${r.to}::date)::int jobs_completed,
                 count(*) filter (where j.overall_status = 'open')::int open_jobs,
                 count(*) filter (where j.overall_status = 'open' and j.estimated_delivery < ${today})::int overdue_jobs,
                 count(*) filter (where j.overall_status = 'completed' and ${cd} between ${r.from}::date and ${r.to}::date
                                   and (j.estimated_delivery is null or ${cd} <= j.estimated_delivery))::int completed_on_time,
                 round(avg(extract(epoch from (j.completed_at - j.created_at)) / 86400)
                   filter (where j.overall_status = 'completed' and ${cd} between ${r.from}::date and ${r.to}::date)::numeric, 1) avg_turnaround_days
          from jobs j where j.is_active`,
    );
    const sd = this.day(sql`s.completed_at`, ctx.timezone);
    const stageCompletions = await this.rows(
      tx,
      sql`select s.stage_key, coalesce(d.label, initcap(s.stage_key)) label, count(*)::int completed,
                 round(avg(extract(epoch from (s.completed_at - coalesce(s.started_at, s.assigned_at, j.created_at))) / 3600)::numeric, 1) avg_hours
          from job_stages s join jobs j on j.id = s.job_id left join workflow_stage_defs d on d.key = s.stage_key
          where s.state = 'completed' and ${sd} between ${r.from}::date and ${r.to}::date
          group by s.stage_key, d.label, d.sort order by min(s.position), d.sort`,
    );
    const queue = await this.rows(
      tx,
      sql`select j.current_stage_key stage_key, coalesce(d.label, initcap(j.current_stage_key)) label, count(*)::int jobs,
                 count(*) filter (where j.estimated_delivery < ${today})::int overdue,
                 count(*) filter (where s.person_id is null)::int unassigned
          from jobs j left join workflow_stage_defs d on d.key = j.current_stage_key
          left join job_stages s on s.job_id = j.id and s.stage_key = j.current_stage_key
          where j.overall_status = 'open' and j.is_active and j.current_stage_key is not null
          group by j.current_stage_key, d.label, d.sort order by d.sort nulls last`,
    );
    const daily = await this.rows(
      tx,
      sql`with d as (select generate_series(${r.from}::date, ${r.to}::date, interval '1 day')::date as day),
          c as (select ${jd} as day, count(*)::int n from jobs j where ${jd} between ${r.from}::date and ${r.to}::date group by 1),
          f as (select ${cd} as day, count(*)::int n from jobs j where j.overall_status = 'completed' and ${cd} between ${r.from}::date and ${r.to}::date group by 1)
          select to_char(d.day,'YYYY-MM-DD') as date, coalesce(c.n,0)::int created, coalesce(f.n,0)::int completed
          from d left join c on c.day = d.day left join f on f.day = d.day order by d.day`,
    );
    const outsourcing = await this.one(
      tx,
      sql`select count(*) filter (where x.given_date between ${r.from}::date and ${r.to}::date)::int given,
                 coalesce(sum(x.amount_paise) filter (where x.given_date between ${r.from}::date and ${r.to}::date),0)::bigint amount_paise,
                 count(*) filter (where x.status in ('given','in_progress','pending'))::int with_vendors,
                 count(*) filter (where x.status in ('given','in_progress','pending') and x.expected_date < ${today})::int overdue
          from outsourcing_jobs x`,
    );
    return { totals, stageCompletions, queue, daily, outsourcing };
  }

  // ---------------- staff performance ----------------
  private async staff(tx: Tx, ctx: TenantContext, r: Range) {
    const sd = this.day(sql`s.completed_at`, ctx.timezone);
    const people = await this.rows(
      tx,
      sql`select p.id, p.code, p.name, p.type, p.specialization, p.is_available,
                 coalesce(st.completed,0)::int stages_completed,
                 coalesce(st.jobs,0)::int jobs_worked,
                 st.avg_hours,
                 coalesce(st.on_time,0)::int completed_on_time,
                 coalesce(op.open_stages,0)::int open_stages,
                 coalesce(op.overdue,0)::int overdue_stages,
                 coalesce(a.present,0)::int present_days, coalesce(a.absent,0)::int absent_days,
                 coalesce(a.half_days,0)::int half_days, coalesce(a.leave_days,0)::int leave_days,
                 coalesce(a.late,0)::int late_days, coalesce(a.overtime,0)::numeric overtime_hours
          from people p
          left join lateral (
            select count(*) completed, count(distinct s.job_id) jobs,
                   round(avg(extract(epoch from (s.completed_at - coalesce(s.started_at, s.assigned_at))) / 3600)::numeric, 1) avg_hours,
                   count(*) filter (where j.estimated_delivery is null or ${sd} <= j.estimated_delivery) on_time
            from job_stages s join jobs j on j.id = s.job_id
            where s.person_id = p.id and s.state = 'completed' and ${sd} between ${r.from}::date and ${r.to}::date) st on true
          left join lateral (
            select count(*) open_stages, count(*) filter (where j.estimated_delivery < (now() at time zone ${ctx.timezone})::date) overdue
            from job_stages s join jobs j on j.id = s.job_id
            where s.person_id = p.id and s.state <> 'completed' and j.overall_status = 'open') op on true
          left join lateral (
            select count(*) filter (where status in ('present','late')) present, count(*) filter (where status = 'absent') absent,
                   count(*) filter (where status = 'half_day') half_days, count(*) filter (where status = 'leave') leave_days,
                   count(*) filter (where status = 'late') late, sum(overtime_hours) overtime
            from attendance at where at.person_id = p.id and at.date between ${r.from}::date and ${r.to}::date) a on true
          where p.deleted_at is null and p.is_active
          order by stages_completed desc, p.name`,
    );
    const totals = {
      staff: people.length,
      stagesCompleted: people.reduce((s, p) => s + p.stagesCompleted, 0),
      openStages: people.reduce((s, p) => s + p.openStages, 0),
      overdueStages: people.reduce((s, p) => s + p.overdueStages, 0),
    };
    const byType = Object.values(
      people.reduce<Record<string, Row>>((acc, p) => {
        const t = (acc[p.type] ??= { type: p.type, staff: 0, stagesCompleted: 0, openStages: 0 });
        t.staff += 1;
        t.stagesCompleted += p.stagesCompleted;
        t.openStages += p.openStages;
        return acc;
      }, {}),
    );
    return { totals, byType, people };
  }

  // ---------------- financial ----------------
  private async financial(tx: Tx, ctx: TenantContext, r: Range) {
    const td = this.day(sql`t.occurred_at`, ctx.timezone);
    const tr = sql`${td} between ${r.from}::date and ${r.to}::date`;
    const totals = await this.one(
      tx,
      sql`select coalesce(sum(amount_paise) filter (where type='income'),0)::bigint income_paise,
                 coalesce(sum(amount_paise) filter (where type='expense'),0)::bigint expense_paise,
                 coalesce(sum(amount_paise) filter (where type='income' and account='hand-cash'),0)::bigint cash_income_paise,
                 coalesce(sum(amount_paise) filter (where type='income' and account='bank'),0)::bigint bank_income_paise,
                 coalesce(sum(amount_paise) filter (where type='expense' and account='hand-cash'),0)::bigint cash_expense_paise,
                 coalesce(sum(amount_paise) filter (where type='expense' and account='bank'),0)::bigint bank_expense_paise,
                 coalesce(sum(amount_paise) filter (where type='expense' and category='salary'),0)::bigint salary_paise
          from transactions t where ${tr}`,
    );
    totals.netPaise = Number(totals.incomePaise) - Number(totals.expensePaise);
    const byCategory = (
      await this.rows(
        tx,
        sql`select type, category, custom_category, sum(amount_paise)::bigint amount_paise, count(*)::int count
            from transactions t where ${tr} group by type, category, custom_category order by type, amount_paise desc`,
      )
    ).map((c) => ({
      ...c,
      label: c.category.startsWith('other-') && c.customCategory ? c.customCategory : (TRANSACTION_CATEGORY_LABELS[c.category] ?? c.category),
    }));
    const monthly = await this.rows(
      tx,
      sql`select to_char(${td}, 'YYYY-MM') as month,
                 coalesce(sum(amount_paise) filter (where type='income'),0)::bigint income_paise,
                 coalesce(sum(amount_paise) filter (where type='expense'),0)::bigint expense_paise
          from transactions t where ${tr} group by 1 order by 1`,
    );
    for (const m of monthly) m.netPaise = Number(m.incomePaise) - Number(m.expensePaise);
    const id = this.day(sql`coalesce(i.issued_at, i.created_at)`, ctx.timezone);
    const invoices = await this.one(
      tx,
      sql`select count(*)::int invoices, coalesce(sum(grand_total_paise),0)::bigint billed_paise,
                 coalesce(sum(subtotal_paise),0)::bigint subtotal_paise, coalesce(sum(discount_paise),0)::bigint discount_paise,
                 coalesce(sum(tax_paise),0)::bigint tax_paise, coalesce(sum(due_paise),0)::bigint due_paise,
                 count(*) filter (where status = 'paid')::int paid_invoices
          from invoices i where i.status <> 'cancelled' and ${id} between ${r.from}::date and ${r.to}::date`,
    );
    const receivables = await this.one(
      tx,
      sql`select count(*) filter (where coalesce(final_amount_paise, total_min_paise) > total_paid_paise)::int orders_with_balance,
                 coalesce(sum(greatest(coalesce(final_amount_paise, total_min_paise) - total_paid_paise, 0)),0)::bigint outstanding_min_paise,
                 coalesce(sum(greatest(coalesce(final_amount_paise, total_max_paise) - total_paid_paise, 0)),0)::bigint outstanding_max_paise
          from orders where deleted_at is null and status not in ('cancelled','draft')`,
    );
    return { totals, byCategory, monthly, invoices, receivables };
  }

  // ---------------- customer analytics ----------------
  private async customers(tx: Tx, ctx: TenantContext, r: Range) {
    const cd = this.day(sql`c.created_at`, ctx.timezone);
    const od = this.day(sql`o.order_date`, ctx.timezone);
    const totals = await this.one(
      tx,
      sql`select count(*)::int customers,
                 count(*) filter (where ${cd} between ${r.from}::date and ${r.to}::date)::int new_customers,
                 count(*) filter (where c.is_blacklisted)::int blacklisted,
                 count(*) filter (where coalesce(m.total_orders,0) > 1)::int repeat_customers,
                 count(*) filter (where coalesce(m.total_orders,0) >= 1)::int customers_with_orders,
                 coalesce(sum(m.total_spent_paise),0)::bigint lifetime_value_paise
          from customers c left join customer_metrics m on m.customer_id = c.id where c.deleted_at is null`,
    );
    totals.repeatRatePercent = totals.customersWithOrders ? Math.round((totals.repeatCustomers * 1000) / totals.customersWithOrders) / 10 : 0;
    totals.avgLifetimeValuePaise = totals.customersWithOrders ? Math.floor(Number(totals.lifetimeValuePaise) / totals.customersWithOrders) : 0;
    const active = await this.one(
      tx,
      sql`select count(distinct o.customer_id)::int ordering_customers,
                 count(distinct o.customer_id) filter (where ${cd} between ${r.from}::date and ${r.to}::date)::int first_time_in_range
          from orders o join customers c on c.id = o.customer_id
          where o.deleted_at is null and o.status not in ('cancelled','draft') and ${od} between ${r.from}::date and ${r.to}::date`,
    );
    const segments = await this.rows(
      tx,
      sql`select coalesce(m.segment,'Inactive') segment, count(*)::int customers, coalesce(sum(m.total_spent_paise),0)::bigint spent_paise
          from customers c left join customer_metrics m on m.customer_id = c.id where c.deleted_at is null and not c.is_blacklisted
          group by 1 order by spent_paise desc`,
    );
    const tiers = await this.rows(
      tx,
      sql`select coalesce(m.tier,'Member') tier, count(*)::int customers from customers c left join customer_metrics m on m.customer_id = c.id
          where c.deleted_at is null group by 1 order by customers desc`,
    );
    const topCustomers = await this.rows(
      tx,
      sql`select c.id, c.code, c.name, c.phone, c.city, m.total_orders, m.total_spent_paise, m.total_paid_paise, m.segment, m.tier, m.last_order_at
          from customers c join customer_metrics m on m.customer_id = c.id where c.deleted_at is null and m.total_orders > 0
          order by m.total_spent_paise desc, m.total_orders desc limit 10`,
    );
    const byCity = await this.rows(
      tx,
      sql`select coalesce(nullif(trim(c.city),''),'Not set') city, count(*)::int customers from customers c where c.deleted_at is null
          group by 1 order by customers desc limit 10`,
    );
    const newByMonth = await this.rows(
      tx,
      sql`select to_char(${cd}, 'YYYY-MM') as month, count(*)::int customers from customers c
          where c.deleted_at is null and ${cd} between ${r.from}::date and ${r.to}::date group by 1 order by 1`,
    );
    return { totals: { ...totals, ...active }, segments, tiers, topCustomers, byCity, newByMonth };
  }

  // ---------------- inventory ----------------
  private async inventory(tx: Tx, ctx: TenantContext, r: Range) {
    const totals = await this.one(
      tx,
      sql`select count(*)::int items,
                 count(*) filter (where qty <= 0)::int out_of_stock,
                 count(*) filter (where reorder_level is not null and qty > 0 and qty <= reorder_level)::int low_stock,
                 coalesce(sum(round(greatest(qty,0) * coalesce(unit_cost_paise,0))),0)::bigint stock_value_paise
          from inventory_items where is_active`,
    );
    const lowStock = await this.rows(
      tx,
      sql`select id, name, unit, qty, reorder_level, unit_cost_paise from inventory_items
          where is_active and (qty <= 0 or (reorder_level is not null and qty <= reorder_level)) order by qty asc, name limit 50`,
    );
    const md = this.day(sql`m.created_at`, ctx.timezone);
    const movements = await this.rows(
      tx,
      sql`select i.id, i.name, i.unit, i.qty current_qty,
                 coalesce(sum(m.qty) filter (where m.qty > 0),0) qty_in, coalesce(-sum(m.qty) filter (where m.qty < 0),0) qty_out, count(m.id)::int movements
          from inventory_items i join inventory_movements m on m.item_id = i.id
          where ${md} between ${r.from}::date and ${r.to}::date group by i.id order by movements desc, i.name limit 50`,
    );
    const bySource = await this.rows(
      tx,
      sql`select m.source, count(*)::int movements, coalesce(sum(m.qty) filter (where m.qty > 0),0) qty_in, coalesce(-sum(m.qty) filter (where m.qty < 0),0) qty_out
          from inventory_movements m where ${md} between ${r.from}::date and ${r.to}::date group by m.source order by movements desc`,
    );
    const od = this.day(sql`o.order_date`, ctx.timezone);
    const fabricUse = await this.rows(
      tx,
      sql`select f.id, f.name, f.color, count(g.id)::int garments, coalesce(sum(g.fabric_meters),0) meters,
                 coalesce(sum(g.fabric_price_paise),0)::bigint value_paise
          from garments g join fabrics f on f.id = g.fabric_id join orders o on o.id = g.order_id
          where g.deleted_at is null and g.fabric_source = 'shop' and o.deleted_at is null and o.status <> 'cancelled'
            and ${od} between ${r.from}::date and ${r.to}::date
          group by f.id order by meters desc limit 20`,
    );
    return { totals, lowStock, movements, bySource, fabricUse };
  }
}

type SqlCol = ReturnType<typeof sql>;
