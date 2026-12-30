/** CRM segments and loyalty (replaces crmLogic.js). Thresholds come from org_settings.crm_rules. */

export const SEGMENTS = ['VIP', 'High value', 'Regular', 'New', 'Inactive'] as const;
export type Segment = (typeof SEGMENTS)[number];

export interface CrmRules {
  inactiveDays: number;
  vipDeliveredIn30d: number;
  vipSpendPaise: number;
  highValueSpendPaise: number;
  highValueOrders: number;
  newDays: number;
  loyaltyRupeesPerPoint: number;
  silverPoints: number;
  goldPoints: number;
}

export const DEFAULT_CRM_RULES: CrmRules = {
  inactiveDays: 90,
  vipDeliveredIn30d: 3,
  vipSpendPaise: 50_000_00,
  highValueSpendPaise: 30_000_00,
  highValueOrders: 5,
  newDays: 45,
  loyaltyRupeesPerPoint: 500,
  silverPoints: 100,
  goldPoints: 250,
};

export interface CustomerMetricsInput {
  totalOrders: number;
  deliveredOrders: number;
  deliveredLast30d: number;
  totalSpentPaise: number;
  firstOrderAt: Date | null;
  lastOrderAt: Date | null;
}

function daysSince(d: Date | null, now: Date): number {
  if (!d) return Number.POSITIVE_INFINITY;
  return Math.floor((now.getTime() - d.getTime()) / 86_400_000);
}

export function computeSegment(m: CustomerMetricsInput, rules: Partial<CrmRules> = {}, now = new Date()): Segment {
  const r = { ...DEFAULT_CRM_RULES, ...rules };
  // Checked first, as in the spec and the live classifyCustomer: no order in the window
  // (including never ordered) is Inactive.
  if (daysSince(m.lastOrderAt, now) > r.inactiveDays) return 'Inactive';
  if (m.deliveredLast30d >= r.vipDeliveredIn30d || m.totalSpentPaise >= r.vipSpendPaise) return 'VIP';
  if (m.totalSpentPaise >= r.highValueSpendPaise || m.deliveredOrders >= r.highValueOrders) return 'High value';
  if (m.totalOrders <= 1 && daysSince(m.firstOrderAt, now) < r.newDays) return 'New';
  if (m.deliveredOrders >= 2) return 'Regular';
  return 'New';
}

export type Tier = 'Member' | 'Silver' | 'Gold';

/** points = floor(delivered order value / Rs.500) (open decision in the spec; configurable). */
export function loyaltyPoints(deliveredValuePaise: number, rules: Partial<CrmRules> = {}): number {
  const r = { ...DEFAULT_CRM_RULES, ...rules };
  return Math.floor(deliveredValuePaise / (r.loyaltyRupeesPerPoint * 100));
}

export function loyaltyTier(points: number, rules: Partial<CrmRules> = {}): Tier {
  const r = { ...DEFAULT_CRM_RULES, ...rules };
  if (points >= r.goldPoints) return 'Gold';
  if (points >= r.silverPoints) return 'Silver';
  return 'Member';
}

export const TIER_DISCOUNT: Record<Tier, number> = { Member: 0, Silver: 5, Gold: 10 };

export function nextTierProgress(points: number, rules: Partial<CrmRules> = {}) {
  const r = { ...DEFAULT_CRM_RULES, ...rules };
  if (points >= r.goldPoints) return { next: null, needed: 0, percent: 100 };
  const target = points >= r.silverPoints ? r.goldPoints : r.silverPoints;
  const base = points >= r.silverPoints ? r.silverPoints : 0;
  return {
    next: (points >= r.silverPoints ? 'Gold' : 'Silver') as Tier,
    needed: target - points,
    percent: Math.min(100, Math.round(((points - base) / (target - base)) * 100)),
  };
}
