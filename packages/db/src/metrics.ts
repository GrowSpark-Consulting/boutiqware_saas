import { sql } from 'drizzle-orm';
import { uuidv7 } from 'uuidv7';
import { computeSegment, loyaltyPoints, loyaltyTier, type CrmRules } from '@bw/domain';
import type { DbOrTx } from './client';

/**
 * Recompute customer_metrics (CRM segment, loyalty) for some or all customers of the
 * current tenant. Runs inside withTenant (RLS scopes it to app.org_id). Order value is
 * the locked final amount when present, otherwise the upper estimate.
 */
export async function refreshCustomerMetrics(
  tx: DbOrTx,
  orgId: string,
  customerIds: string[] | null,
  tz = 'Asia/Kolkata',
): Promise<number> {
  const rulesRow = await tx.execute<{ crm_rules: Partial<CrmRules> | null }>(
    sql`select crm_rules from org_settings where organization_id = ${orgId}`,
  );
  const rules = rulesRow.rows[0]?.crm_rules ?? {};
  const filter = customerIds
    ? customerIds.length
      ? sql`and c.id in (${sql.join(customerIds.map((id) => sql`${id}::uuid`), sql`, `)})`
      : sql`and false`
    : sql``;
  const res = await tx.execute<{
    id: string;
    total_orders: number;
    delivered_orders: number;
    delivered_30d: number;
    delivered_month: number;
    spent: number;
    delivered_value: number;
    paid: number;
    payments_count: number;
    first_order_at: string | null;
    last_order_at: string | null;
    last_payment_at: string | null;
    last_payment: number | null;
  }>(sql`
    select c.id,
      coalesce(o.total_orders,0)::int total_orders,
      coalesce(o.delivered_orders,0)::int delivered_orders,
      coalesce(o.delivered_30d,0)::int delivered_30d,
      coalesce(o.delivered_month,0)::int delivered_month,
      coalesce(o.spent,0)::bigint spent,
      coalesce(o.delivered_value,0)::bigint delivered_value,
      coalesce(p.paid,0)::bigint paid,
      coalesce(p.cnt,0)::int payments_count,
      o.first_order_at, o.last_order_at, p.last_payment_at, p.last_payment
    from customers c
    left join lateral (
      select count(*) filter (where status <> 'cancelled') total_orders,
        count(*) filter (where status = 'delivered') delivered_orders,
        count(*) filter (where status = 'delivered' and delivered_at >= now() - interval '30 days') delivered_30d,
        count(*) filter (where status = 'delivered'
          and date_trunc('month', delivered_at at time zone ${tz}) = date_trunc('month', now() at time zone ${tz})) delivered_month,
        sum(coalesce(final_amount_paise, total_max_paise)) filter (where status <> 'cancelled') spent,
        sum(coalesce(final_amount_paise, total_max_paise)) filter (where status = 'delivered') delivered_value,
        min(order_date) filter (where status <> 'cancelled') first_order_at,
        max(order_date) filter (where status <> 'cancelled') last_order_at
      from orders where customer_id = c.id and deleted_at is null
    ) o on true
    left join lateral (
      select sum(amount_paise) paid, count(*) cnt, max(paid_at) last_payment_at,
        (array_agg(amount_paise order by paid_at desc))[1] last_payment
      from payments where customer_id = c.id and deleted_at is null
    ) p on true
    where c.deleted_at is null ${filter}`);

  const now = new Date();
  for (const r of res.rows) {
    const total = Number(r.total_orders);
    const spent = Number(r.spent);
    const segment = computeSegment(
      {
        totalOrders: total,
        deliveredOrders: Number(r.delivered_orders),
        deliveredLast30d: Number(r.delivered_30d),
        totalSpentPaise: spent,
        firstOrderAt: r.first_order_at ? new Date(r.first_order_at) : null,
        lastOrderAt: r.last_order_at ? new Date(r.last_order_at) : null,
      },
      rules,
      now,
    );
    const points = loyaltyPoints(Number(r.delivered_value), rules);
    const tier = loyaltyTier(points, rules);
    await tx.execute(sql`
      insert into customer_metrics (id, organization_id, customer_id, total_orders, delivered_orders, delivered_last_30d,
        delivered_this_month, total_spent_paise, total_paid_paise, payments_count, first_order_at, last_order_at,
        last_payment_at, last_payment_paise, segment, loyalty_points, tier, refreshed_at)
      values (${uuidv7()}, ${orgId}, ${r.id}, ${total}, ${r.delivered_orders}, ${r.delivered_30d}, ${r.delivered_month},
        ${spent}, ${r.paid}, ${r.payments_count}, ${r.first_order_at}, ${r.last_order_at}, ${r.last_payment_at},
        ${r.last_payment}, ${segment}, ${points}, ${tier}, now())
      on conflict (customer_id) do update set
        total_orders = excluded.total_orders, delivered_orders = excluded.delivered_orders,
        delivered_last_30d = excluded.delivered_last_30d, delivered_this_month = excluded.delivered_this_month,
        total_spent_paise = excluded.total_spent_paise, total_paid_paise = excluded.total_paid_paise,
        payments_count = excluded.payments_count, first_order_at = excluded.first_order_at,
        last_order_at = excluded.last_order_at, last_payment_at = excluded.last_payment_at,
        last_payment_paise = excluded.last_payment_paise, segment = excluded.segment,
        loyalty_points = excluded.loyalty_points, tier = excluded.tier, refreshed_at = now()`);
  }
  return res.rows.length;
}
