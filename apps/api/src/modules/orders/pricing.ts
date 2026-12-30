import { garmentBreakdown, paymentState, type DiscountType } from '@bw/domain';

/** Totals used for balances and payment checks: the locked final amount, otherwise the range. */
export function effectiveTotals(o: { pricingLocked: boolean; finalAmountPaise: number | null; totalMinPaise: number; totalMaxPaise: number }) {
  if (o.pricingLocked && o.finalAmountPaise != null) return { min: Number(o.finalAmountPaise), max: Number(o.finalAmountPaise) };
  return { min: Number(o.totalMinPaise), max: Number(o.totalMaxPaise) };
}

export function orderMoney(o: Parameters<typeof effectiveTotals>[0] & { totalPaidPaise: number }) {
  const eff = effectiveTotals(o);
  const st = paymentState(eff.min, eff.max, Number(o.totalPaidPaise));
  return { totalMinPaise: eff.min, totalMaxPaise: eff.max, totalPaidPaise: st.totalPaid, balanceMinPaise: st.balanceMin, balanceMaxPaise: st.balanceMax, paymentStatus: st.paymentStatus, isFullyPaid: st.isFullyPaid };
}

export interface GarmentPriceFields {
  priceMinPaise?: number | null;
  priceMaxPaise?: number | null;
  customMinPaise?: number | null;
  customMaxPaise?: number | null;
  fabricPricePaise?: number | null;
  additionalChargesPaise?: number | null;
  quantity?: number | null;
  discountType?: string | null;
  discountValue?: number | null;
}

export function garmentTotals(g: GarmentPriceFields) {
  const b = garmentBreakdown({
    priceMinPaise: g.priceMinPaise,
    priceMaxPaise: g.priceMaxPaise,
    customMinPaise: g.customMinPaise,
    customMaxPaise: g.customMaxPaise,
    fabricPricePaise: g.fabricPricePaise,
    additionalChargesPaise: g.additionalChargesPaise,
    quantity: g.quantity,
    discountType: (g.discountType ?? 'none') as DiscountType,
    discountValue: g.discountValue,
  });
  return { totalMinPaise: b.totalMin, totalMaxPaise: b.totalMax };
}

export const PRICE_FIELDS = [
  'priceMinPaise', 'priceMaxPaise', 'customMinPaise', 'customMaxPaise', 'fabricPricePaise',
  'additionalChargesPaise', 'quantity', 'discountType', 'discountValue',
] as const;
