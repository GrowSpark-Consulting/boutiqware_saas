import { Injectable } from '@nestjs/common';
import { sql, type Tx, type SQL } from '@bw/db';
import { DbService } from '../../common/db.service';
import type { TenantContext } from '../../common/context';
import { camelRow, camelRows, todayInTz } from '../../common/helpers';
import { orderMoney } from '../orders/pricing';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Dashboard ranges as the live AdminDashboard uses them: today; week = Sunday to Saturday;
 * month = the whole calendar month; year = the whole year; or custom from/to.
 */
export function dashboardRange(range: string | undefined, tz: string, from?: string, to?: string) {
  const today = todayInTz(tz);
  const d = new Date(today + 'T00:00:00Z');
  if (from && to && DATE_RE.test(from) && DATE_RE.test(to)) return { range: 'custom', from: from <= to ? from : to, to: from <= to ? to : from };
  if (range === 'today') return { range, from: today, to: today };
  if (range === 'week') {
    const start = new Date(d);
    start.setUTCDate(d.getUTCDate() - d.getUTCDay());
    const end = new Date(start);
    end.setUTCDate(start.getUTCDate() + 6);
    return { range, from: iso(start), to: iso(end) };
  }
  if (range === 'year') return { range, from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` };
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
  return { range: 'month', from: today.slice(0, 8) + '01', to: iso(last) };
}

/** Home dashboard (spec GET /dashboard/*). Every figure comes from orders, jobs and the banking ledger. */
@Injectable()
export class DashboardService {
  constructor(private readonly dbs: DbService) {}

  private branch(ctx: TenantContext, alias = 'o'): SQL {
    return ctx.branchId ? sql`and (${sql.raw(alias)}.branch_id = ${ctx.branchId} or ${sql.raw(alias)}.branch_id is null)` : sql``;
  }

  private async moneySummary(tx: Tx, ctx: TenantContext, from: string, to: string, today: string) {
    const day = sql`(t.occurred_at at time zone ${ctx.timezone})::date`;
    const inRange = sql`${day} between ${from}::date and ${to}::date`;
    const isToday = sql`${day} = ${today}::date`;
    const [r] = (
      await tx.execute(sql`
        select
          coalesce(sum(amount_paise) filter (where type='income' and ${inRange}),0)::bigint r_income,
          coalesce(sum(amount_paise) filter (where type='expense' and ${inRange}),0)::bigint r_expense,
          coalesce(sum(amount_paise) filter (where type='income' and ${isToday}),0)::bigint t_income,
          coalesce(sum(amount_paise) filter (where type='expense' and ${isToday}),0)::bigint t_expense,
          coalesce(sum(amount_paise) filter (where type='income' and account='hand-cash' and ${isToday}),0)::bigint t_hc_income,
          coalesce(sum(amount_paise) filter (where type='expense' and account='hand-cash' and ${isToday}),0)::bigint t_hc_expense,
          coalesce(sum(amount_paise) filter (where type='income' and account='bank' and ${isToday}),0)::bigint t_bank_income,
          coalesce(sum(amount_paise) filter (where type='expense' and account='bank' and ${isToday}),0)::bigint t_bank_expense,
          count(*) filter (where ${isToday})::int t_count,
          coalesce(sum(case when type='income' then amount_paise else -amount_paise end) filter (where account='hand-cash'),0)::bigint hand_cash,
          coalesce(sum(case when type='income' then amount_paise else -amount_paise end) filter (where account='bank'),0)::bigint bank
        from transactions t`)
    ).rows as Row[];
    const n = (k: string) => Number(r![k]);
    return {
      revenue: {
        totalRevenuePaise: n('r_income'),
        totalExpensePaise: n('r_expense'),
        netProfitPaise: n('r_income') - n('r_expense'),
      },
      today: {
        date: today,
        totalIncomePaise: n('t_income'),
        totalExpensePaise: n('t_expense'),
        netAmountPaise: n('t_income') - n('t_expense'),
        count: n('t_count'),
        handCash: { incomePaise: n('t_hc_income'), expensePaise: n('t_hc_expense'), balancePaise: n('t_hc_income') - n('t_hc_expense') },
        bank: { incomePaise: n('t_bank_income'), expensePaise: n('t_bank_expense'), balancePaise: n('t_bank_income') - n('t_bank_expense') },
      },
      balances: { handCashPaise: n('hand_cash'), bankPaise: n('bank'), totalPaise: n('hand_cash') + n('bank') },
    };
  }

  /** Cards: revenue for the range, order counts (all time, as live), today's cash and bank, running balances. */
  summary(ctx: TenantContext, q: { range?: string; from?: string; to?: string }) {
    return this.dbs.tx(ctx, async (tx) => {
      const r = dashboardRange(q.range, ctx.timezone, q.from, q.to);
      const today = todayInTz(ctx.timezone);
      const od = sql`(o.order_date at time zone ${ctx.timezone})::date`;
      const td = sql`(now() at time zone ${ctx.timezone})::date`;
      const [ordRow] = (
        await tx.execute(sql`
          with ord as (
            select count(*)::int total,
                   count(*) filter (where ${od} = ${td})::int today,
                   count(*) filter (where ${od} >= ${td} - extract(dow from ${td})::int)::int this_week,
                   count(*) filter (where date_trunc('month', ${od}) = date_trunc('month', ${td}))::int this_month,
                   count(*) filter (where ${od} between ${r.from}::date and ${r.to}::date)::int in_range,
                   count(*) filter (where o.delivery_date < ${td} and o.status not in ('delivered','cancelled','draft'))::int overdue,
                   count(*) filter (where o.delivery_date = ${td} and o.status not in ('delivered','cancelled','draft'))::int due_today,
                   count(*) filter (where o.delivery_date = ${td} + 1 and o.status not in ('delivered','cancelled','draft'))::int due_tomorrow,
                   count(*) filter (where o.status = 'confirmed')::int confirmed,
                   count(*) filter (where o.status in ('in-progress','cutting','stitching','trial','finishing'))::int in_progress,
                   count(*) filter (where o.status = 'ready-to-delivery')::int ready,
                   count(*) filter (where o.status = 'delivered')::int delivered,
                   count(*) filter (where o.status = 'cancelled')::int cancelled,
                   count(*) filter (where o.status = 'draft')::int draft,
                   count(*) filter (where o.payment_status = 'pending' and o.status <> 'cancelled')::int payment_pending,
                   count(*) filter (where ${od} between ${r.from}::date and ${r.to}::date and o.status in ('confirmed','draft'))::int range_pending,
                   count(*) filter (where ${od} between ${r.from}::date and ${r.to}::date and o.status in ('in-progress','cutting','stitching','trial','finishing'))::int range_progress,
                   count(*) filter (where ${od} between ${r.from}::date and ${r.to}::date and o.status = 'ready-to-delivery')::int range_ready,
                   count(*) filter (where ${od} between ${r.from}::date and ${r.to}::date and o.status = 'delivered')::int range_delivered,
                   coalesce(sum(greatest(coalesce(o.final_amount_paise, o.total_min_paise) - o.total_paid_paise, 0)) filter (where o.status not in ('cancelled','draft')),0)::bigint outstanding_min_paise,
                   coalesce(sum(greatest(coalesce(o.final_amount_paise, o.total_max_paise) - o.total_paid_paise, 0)) filter (where o.status not in ('cancelled','draft')),0)::bigint outstanding_max_paise
            from orders o where o.deleted_at is null ${this.branch(ctx)}
          )
          select
            row_to_json(ord) as ord,
            (select count(*)::int from order_drafts) as drafts,
            coalesce((select json_agg(p) from (
              select o.payment_status status, count(*)::int count,
                     coalesce(sum(coalesce(o.final_amount_paise, o.total_max_paise)),0)::bigint total_amount_paise,
                     coalesce(sum(o.total_paid_paise),0)::bigint total_paid_paise
              from orders o where o.deleted_at is null and o.status not in ('cancelled','draft') ${this.branch(ctx)} group by 1
            ) p), '[]'::json) as pay
          from ord`)
      ).rows as Row[];
      const ord = (ordRow!.ord ?? {}) as Row;
      const outstanding = {
        outstandingMinPaise: Number(ord.outstanding_min_paise ?? 0),
        outstandingMaxPaise: Number(ord.outstanding_max_paise ?? 0),
      };
      delete ord.outstanding_min_paise;
      delete ord.outstanding_max_paise;
      const money = await this.moneySummary(tx, ctx, r.from, r.to, today);
      return {
        ...r,
        revenue: money.revenue,
        orders: { ...camelRow<Row>(ord), savedDrafts: Number(ordRow!.drafts ?? 0), paymentBreakdown: camelRows<Row>((ordRow!.pay ?? []) as Row[]) },
        receivables: outstanding,
        today: money.today,
        balances: money.balances,
      };
    });
  }

  /** Income and expense per day (per hour for today, 9 AM to 8 PM plus any other hour with entries), as the live chart. */
  revenueTrend(ctx: TenantContext, q: { range?: string; from?: string; to?: string }) {
    return this.dbs.tx(ctx, async (tx) => {
      const r = dashboardRange(q.range, ctx.timezone, q.from, q.to);
      const local = sql`(t.occurred_at at time zone ${ctx.timezone})`;
      if (r.range === 'today') {
        const rows = await tx.execute<{ h: number; income: number; expense: number }>(sql`
          select extract(hour from ${local})::int h,
                 coalesce(sum(amount_paise) filter (where type='income'),0)::bigint income,
                 coalesce(sum(amount_paise) filter (where type='expense'),0)::bigint expense
          from transactions t where ${local}::date = ${r.from}::date group by 1`);
        const byHour = new Map(rows.rows.map((x) => [Number(x.h), x]));
        const hours = [...new Set([...Array.from({ length: 12 }, (_, i) => i + 9), ...byHour.keys()])].sort((a, b) => a - b);
        const chartData = hours.map((h) => ({
          key: `${String(h).padStart(2, '0')}:00`,
          label: h === 0 ? '12 AM' : h < 12 ? `${h} AM` : h === 12 ? '12 PM' : `${h - 12} PM`,
          revenuePaise: Number(byHour.get(h)?.income ?? 0),
          expensePaise: Number(byHour.get(h)?.expense ?? 0),
        }));
        return { ...r, chartData, summary: this.trendSummary(chartData) };
      }
      const rows = await tx.execute(sql`
        with d as (select generate_series(${r.from}::date, ${r.to}::date, interval '1 day')::date as day),
        t as (select ${local}::date as day,
                     coalesce(sum(amount_paise) filter (where type='income'),0)::bigint income,
                     coalesce(sum(amount_paise) filter (where type='expense'),0)::bigint expense
              from transactions t where ${local}::date between ${r.from}::date and ${r.to}::date group by 1)
        select to_char(d.day,'YYYY-MM-DD') as key, coalesce(t.income,0)::bigint income, coalesce(t.expense,0)::bigint expense
        from d left join t on t.day = d.day order by d.day`);
      const fmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
      const chartData = (rows.rows as Row[]).map((x) => ({
        key: x.key,
        label: fmt.format(new Date(x.key + 'T00:00:00Z')),
        revenuePaise: Number(x.income),
        expensePaise: Number(x.expense),
      }));
      return { ...r, chartData, summary: this.trendSummary(chartData) };
    });
  }

  private trendSummary(points: { revenuePaise: number; expensePaise: number }[]) {
    const totalRevenuePaise = points.reduce((a, p) => a + p.revenuePaise, 0);
    const totalExpensePaise = points.reduce((a, p) => a + p.expensePaise, 0);
    return { totalRevenuePaise, totalExpensePaise, netProfitPaise: totalRevenuePaise - totalExpensePaise };
  }

  private orderCols = sql`o.id, o.code, o.status, o.payment_status, o.order_date, o.delivery_date, o.is_rush, o.pricing_locked,
      o.final_amount_paise, o.total_min_paise, o.total_max_paise, o.total_paid_paise,
      c.id customer_id, c.code customer_code, c.name customer_name, c.phone customer_phone,
      (select coalesce(json_agg(json_build_object('id', g.id, 'name', g.name, 'quantity', g.quantity) order by g.position), '[]')
         from garments g where g.order_id = o.id and g.deleted_at is null) garments,
      exists (select 1 from jobs j join job_stages s on s.job_id = j.id where j.order_id = o.id and s.person_id is not null) is_assigned`;

  private shapeOrder(ctx: TenantContext, r: Row): Row {
    const today = todayInTz(ctx.timezone);
    const daysLeft = r.deliveryDate ? Math.round((Date.parse(r.deliveryDate) - Date.parse(today)) / 86_400_000) : null;
    return { ...r, ...orderMoney(r as never), daysLeft, dueLabel: dueLabel(daysLeft) };
  }

  /** Live getRecentOrders: last 30 days unless a range is given. */
  recentOrders(ctx: TenantContext, q: { limit?: string; from?: string; to?: string }) {
    return this.dbs.tx(ctx, async (tx) => {
      const limit = Math.min(50, Math.max(1, Number(q.limit) || 10));
      const od = sql`(o.order_date at time zone ${ctx.timezone})::date`;
      const range =
        q.from && q.to && DATE_RE.test(q.from) && DATE_RE.test(q.to)
          ? sql`${od} between ${q.from}::date and ${q.to}::date`
          : sql`${od} >= (now() at time zone ${ctx.timezone})::date - 30`;
      const r = await tx.execute(sql`
        select ${this.orderCols} from orders o join customers c on c.id = o.customer_id
        where o.deleted_at is null and o.status <> 'draft' and ${range} ${this.branch(ctx)}
        order by o.order_date desc limit ${limit}`);
      return camelRows<Row>(r.rows).map((x) => this.shapeOrder(ctx, x));
    });
  }

  /**
   * Live getOrdersPipeline: open orders overdue or due within 3 days, each with its merged
   * production stages (COMPLETED / IN_PROGRESS / DELAYED / NOT_STARTED), current stage,
   * garments and the workers on unfinished stages. Priority orders first, then by due date.
   */
  deliveryPipeline(ctx: TenantContext, _q: { limit?: string }) {
    return this.dbs.tx(ctx, async (tx) => {
      const today = todayInTz(ctx.timezone);
      const orders = camelRows<Row>(
        (
          await tx.execute(sql`
            select o.id, o.code, o.status, o.is_rush, to_char(o.delivery_date,'YYYY-MM-DD') delivery_date,
                   c.name customer_name,
                   (select count(*)::int from garments g where g.order_id = o.id and g.deleted_at is null) garment_rows
            from orders o join customers c on c.id = o.customer_id
            where o.deleted_at is null and o.status not in ('delivered','cancelled','draft') and o.delivery_date is not null
              and o.delivery_date <= ${today}::date + 3 ${this.branch(ctx)}`)
        ).rows,
      );
      if (!orders.length) return { total: 0, upcoming: 0, overdue: 0, orders: [] };
      const ids = orders.map((o) => o.id as string);
      const stageRows = camelRows<Row>(
        (
          await tx.execute(sql`
            select j.id job_id, j.order_id, to_char(j.estimated_delivery,'YYYY-MM-DD') estimated_delivery,
                   g.name garment_name, g.priority,
                   s.stage_key, s.position, s.state, s.assigned_at, p.name worker_name,
                   coalesce(d.label, initcap(replace(s.stage_key,'-',' '))) label,
                   coalesce(d.short_label, upper(left(s.stage_key, 2))) short_label, d.sort
            from jobs j join garments g on g.id = j.garment_id
            left join job_stages s on s.job_id = j.id
            left join people p on p.id = s.person_id
            left join workflow_stage_defs d on d.key = s.stage_key
            where j.is_active and j.overall_status <> 'cancelled'
              and j.order_id in (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})
            order by j.order_id, j.id, s.position`)
        ).rows,
      );
      const byOrder = new Map<string, Row[]>();
      for (const r of stageRows) byOrder.set(r.orderId, [...(byOrder.get(r.orderId) ?? []), r]);

      const entries = orders.map((o) => {
        const rows = byOrder.get(o.id) ?? [];
        const delayDays = Math.max(0, Math.round((Date.parse(today) - Date.parse(o.deliveryDate)) / 86_400_000));
        const category = o.deliveryDate < today ? 'overdue' : 'upcoming';
        const jobs = new Map<string, Row[]>();
        for (const r of rows) jobs.set(r.jobId, [...(jobs.get(r.jobId) ?? []), r]);
        // Merge stage keys across garments by the shop's stage order, then by first appearance.
        const rank = new Map<string, number>();
        let seq = 0;
        for (const r of rows) if (r.stageKey && !rank.has(r.stageKey)) rank.set(r.stageKey, (r.sort ?? 1000) * 10_000 + seq++);
        const keys = [...rank.keys()].sort((a, b) => rank.get(a)! - rank.get(b)!);
        const stages = keys.map((key) => {
          const relevant = [...jobs.values()].map((js) => js.find((s) => s.stageKey === key)).filter(Boolean) as Row[];
          const done = relevant.filter((s) => s.state === 'completed').length;
          const started = relevant.some((s) => s.state === 'active' || s.workerName);
          const late = relevant.some((s) => s.state !== 'completed' && (s.estimatedDelivery ?? o.deliveryDate) < today);
          const status = done === relevant.length ? 'COMPLETED' : late ? 'DELAYED' : started || done > 0 ? 'IN_PROGRESS' : 'NOT_STARTED';
          return { key, label: relevant[0]!.label as string, shortLabel: relevant[0]!.shortLabel as string, status };
        });
        const current = stages.find((s) => s.status !== 'COMPLETED');
        const seen = new Set<string>();
        const assignments = rows
          .filter((r) => r.workerName && r.state !== 'completed')
          .filter((r) => (seen.has(r.workerName) ? false : (seen.add(r.workerName), true)))
          .map((r) => ({ workerName: r.workerName as string, stage: r.label as string, assignedAt: r.assignedAt as string | null }));
        const garmentNames = [...new Set([...jobs.values()].map((js) => js[0]!.garmentName as string))];
        return {
          orderId: o.id,
          code: o.code,
          customerName: o.customerName,
          status: o.status,
          garmentNames,
          garmentCount: jobs.size || Number(o.garmentRows) || 0,
          dueDate: o.deliveryDate,
          category,
          delayDays: category === 'overdue' ? Math.max(1, delayDays) : 0,
          isHighPriority: !!o.isRush || rows.some((r) => r.priority === 'high' || r.priority === 'urgent'),
          currentStageLabel: current ? current.label : stages.length ? 'Ready for delivery' : 'No production started',
          stages,
          assignments,
        };
      });
      entries.sort((a, b) => Number(b.isHighPriority) - Number(a.isHighPriority) || a.dueDate.localeCompare(b.dueDate));
      return {
        total: entries.length,
        upcoming: entries.filter((e) => e.category === 'upcoming').length,
        overdue: entries.filter((e) => e.category === 'overdue').length,
        orders: entries,
      };
    });
  }

  /** Worker Assignment Summary: open jobs assigned or waiting, finished work, queue per stage, and each worker's load. */
  workerSummary(ctx: TenantContext, q: { range?: string; from?: string; to?: string }) {
    return this.dbs.tx(ctx, async (tx) => {
      const r = dashboardRange(q.range, ctx.timezone, q.from, q.to);
      const cd = sql`(j.completed_at at time zone ${ctx.timezone})::date`;
      const sd = sql`(s.completed_at at time zone ${ctx.timezone})::date`;
      const [row] = (
        await tx.execute(sql`
          select
            (select row_to_json(jb) from (
              select count(*) filter (where j.overall_status = 'open')::int open,
                     count(*) filter (where j.overall_status = 'open' and s.person_id is not null)::int assigned,
                     count(*) filter (where j.overall_status = 'open' and s.person_id is null)::int pending,
                     count(*) filter (where j.overall_status = 'completed' and ${cd} between ${r.from}::date and ${r.to}::date)::int done,
                     count(*) filter (where j.overall_status = 'open' and j.estimated_delivery < (now() at time zone ${ctx.timezone})::date)::int overdue
              from jobs j left join job_stages s on s.job_id = j.id and s.stage_key = j.current_stage_key
              where j.is_active
            ) jb) as jobs,
            coalesce((select json_agg(st) from (
              select j.current_stage_key stage_key, coalesce(d.label, initcap(j.current_stage_key)) label, count(*)::int jobs,
                     count(*) filter (where s.person_id is null)::int unassigned
              from jobs j left join workflow_stage_defs d on d.key = j.current_stage_key
              left join job_stages s on s.job_id = j.id and s.stage_key = j.current_stage_key
              where j.overall_status = 'open' and j.is_active and j.current_stage_key is not null
              group by 1, 2, d.sort order by d.sort nulls last
            ) st), '[]'::json) as stages,
            coalesce((select json_agg(wk) from (
              select p.id, p.code, p.name, p.type, p.is_available,
                     count(s.id) filter (where s.state <> 'completed' and j.overall_status = 'open')::int open_stages,
                     count(s.id) filter (where s.state = 'completed' and ${sd} between ${r.from}::date and ${r.to}::date)::int completed_in_range
              from people p left join job_stages s on s.person_id = p.id left join jobs j on j.id = s.job_id
              where p.deleted_at is null and p.is_active
              group by p.id order by open_stages desc, completed_in_range desc, p.name
            ) wk), '[]'::json) as workers`)
      ).rows as Row[];
      const w = camelRows<Row>((row?.workers ?? []) as Row[]);
      return {
        ...r,
        jobs: camelRow<Row>((row?.jobs ?? {}) as Row),
        stages: camelRows<Row>((row?.stages ?? []) as Row[]),
        staff: { total: w.length, available: w.filter((x) => x.isAvailable).length, busy: w.filter((x) => x.openStages > 0).length },
        workers: w,
      };
    });
  }

  /** Live getReadyToDeliveryOrders, with the balance to collect on each. */
  readyToDeliver(ctx: TenantContext, q: { limit?: string }) {
    return this.dbs.tx(ctx, async (tx) => {
      const limit = Math.min(100, Math.max(1, Number(q.limit) || 50));
      const r = await tx.execute(sql`
        select ${this.orderCols} from orders o join customers c on c.id = o.customer_id
        where o.deleted_at is null and o.status = 'ready-to-delivery' ${this.branch(ctx)}
        order by o.delivery_date asc nulls last limit ${limit}`);
      const rows = camelRows<Row>(r.rows).map((x) => this.shapeOrder(ctx, x));
      return { count: rows.length, toCollectMaxPaise: rows.reduce((a, o) => a + Number(o.balanceMaxPaise ?? 0), 0), orders: rows };
    });
  }
}

/** Live getDueStatus labels. */
export function dueLabel(days: number | null): string {
  if (days === null) return 'No due date';
  if (days === 0) return 'Due Today';
  if (days < 0) return `Overdue by ${Math.abs(days)} day${days === -1 ? '' : 's'}`;
  if (days === 1) return 'Due Tomorrow';
  return `Due in ${days} days`;
}
