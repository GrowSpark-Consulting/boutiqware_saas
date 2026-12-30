'use client';

import { formatRange } from '@bw/domain';
import { ApiError, post } from '@/lib/api';

/**
 * Marks an order delivered. The API refuses while a balance is outstanding; the user can
 * then confirm delivering anyway (recorded in the audit log as delivered with a balance).
 * Returns true when the order was delivered.
 */
export async function deliverOrder(id: string, code: string): Promise<boolean> {
  try {
    await post(`/orders/${id}/deliver`, {});
    return true;
  } catch (e) {
    if (e instanceof ApiError && e.code === 'DELIVERY_BLOCKED_BALANCE') {
      const min = Number(e.details.balanceMinPaise ?? 0);
      const max = Number(e.details.balanceMaxPaise ?? 0);
      const ok = window.confirm(`Order #${code} still has ${formatRange(min, max)} to collect.\n\nDeliver it anyway?`);
      if (!ok) return false;
      await post(`/orders/${id}/deliver`, { force: true });
      return true;
    }
    throw e;
  }
}
