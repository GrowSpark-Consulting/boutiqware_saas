import { and, count, eq, isNull, organizations, planLimits, branches, people, sql, type Tx } from '@bw/db';
import { TRIAL_ORDER_LIMIT } from '@bw/domain';
import { AppError } from './errors';

/** Orders a shop has taken: every order row counts, cancelled and deleted ones too (drafts live elsewhere). */
export async function ordersTaken(tx: Tx, orgId: string): Promise<number> {
  const r = await tx.execute<{ n: number }>(sql`select count(*)::int n from orders where organization_id = ${orgId}`);
  return Number(r.rows[0]?.n ?? 0);
}

/**
 * Before a new order: a shop on the free trial may take TRIAL_ORDER_LIMIT orders. The per-shop lock makes
 * two orders sent at the same moment queue, so neither can slip past the limit. Returns the count after
 * this order (null when not on the trial).
 */
export async function assertTrialOrderAvailable(tx: Tx, orgId: string): Promise<number | null> {
  const [org] = await tx.select({ plan: organizations.plan }).from(organizations).where(eq(organizations.id, orgId));
  if (org?.plan !== 'trial') return null;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`trial-orders:${orgId}`}))`);
  const used = await ordersTaken(tx, orgId);
  if (used >= TRIAL_ORDER_LIMIT)
    throw new AppError('TRIAL_EXPIRED', `Your ${TRIAL_ORDER_LIMIT} free orders are used up. Choose a plan to keep taking orders.`, 402, { limit: TRIAL_ORDER_LIMIT, used });
  return used + 1;
}

/** Blocks extra branches or staff beyond the shop's plan. Trial = trial limits. */
export async function assertWithinPlan(tx: Tx, orgId: string, what: 'branches' | 'staff'): Promise<void> {
  const [org] = await tx.select({ plan: organizations.plan }).from(organizations).where(eq(organizations.id, orgId));
  if (!org) return;
  const [limits] = await tx.select().from(planLimits).where(eq(planLimits.plan, org.plan));
  if (!limits) return;
  if (what === 'branches') {
    const [{ n }] = await tx.select({ n: count() }).from(branches).where(and(eq(branches.organizationId, orgId), eq(branches.isActive, true)));
    if (n >= limits.maxBranches)
      throw new AppError('PLAN_LIMIT', `Your ${limits.label} plan allows ${limits.maxBranches} branch(es). Upgrade to add more.`, 402, { limit: limits.maxBranches });
  } else {
    const [{ n }] = await tx.select({ n: count() }).from(people).where(and(eq(people.organizationId, orgId), isNull(people.deletedAt)));
    if (n >= limits.maxStaff)
      throw new AppError('PLAN_LIMIT', `Your ${limits.label} plan allows ${limits.maxStaff} staff. Upgrade to add more.`, 402, { limit: limits.maxStaff });
  }
}
