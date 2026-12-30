/**
 * Free trial: no time limit; it covers the shop's first orders. Every order counts once it is taken,
 * including ones later cancelled or deleted (drafts are not orders). After the last free order the
 * shop is view-only until it chooses a plan.
 */
export const TRIAL_ORDER_LIMIT = 50;

export interface TrialUsage {
  orderLimit: number;
  ordersUsed: number;
  ordersLeft: number;
  ended: boolean;
}

export function trialUsage(ordersUsed: number, orderLimit = TRIAL_ORDER_LIMIT): TrialUsage {
  const used = Math.max(0, Math.floor(ordersUsed));
  return { orderLimit, ordersUsed: used, ordersLeft: Math.max(0, orderLimit - used), ended: used >= orderLimit };
}
