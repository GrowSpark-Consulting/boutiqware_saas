import { multiplyQty, percentOf, type Paise } from './money';

/**
 * Pricing rules ported from the live pricingEngine.js, billingCalculator.js and
 * payment.controller.js. All inputs and outputs are integer paise.
 */

export type DiscountType = 'none' | 'flat' | 'percentage';

export interface GarmentPricingInput {
  priceMinPaise?: number | null; // from item at the time it was added
  priceMaxPaise?: number | null;
  customMinPaise?: number | null; // optional override range
  customMaxPaise?: number | null;
  fabricPricePaise?: number | null; // per piece, shop-provided fabric only
  additionalChargesPaise?: number | null; // flat, not multiplied by quantity
  quantity?: number | null;
  discountType?: DiscountType | null;
  discountValue?: number | null; // paise when flat, percent when percentage
}

export interface GarmentBreakdown {
  tailoringMin: Paise;
  tailoringMax: Paise;
  fabric: Paise;
  additional: Paise;
  quantity: number;
  discountMin: Paise;
  discountMax: Paise;
  totalMin: Paise;
  totalMax: Paise;
}

function discountAmount(raw: Paise, type: DiscountType | null | undefined, value: number | null | undefined): Paise {
  if (type === 'flat') return Math.round(Number(value) || 0);
  if (type === 'percentage') return percentOf(raw, Number(value) || 0);
  return 0;
}

/** Garment range = (custom range if set, else item range) x qty + fabric x qty + additional - discount. */
export function garmentBreakdown(g: GarmentPricingInput): GarmentBreakdown {
  const qty = Number(g.quantity) || 1;
  const tailMin = g.customMinPaise ?? g.priceMinPaise ?? 0;
  const tailMax = g.customMaxPaise ?? g.priceMaxPaise ?? tailMin;
  const fabric = g.fabricPricePaise ?? 0;
  const additional = g.additionalChargesPaise ?? 0;

  const rawMin = multiplyQty(tailMin, qty) + multiplyQty(fabric, qty) + additional;
  const rawMax = multiplyQty(tailMax, qty) + multiplyQty(fabric, qty) + additional;
  const dMin = discountAmount(rawMin, g.discountType, g.discountValue);
  const dMax = discountAmount(rawMax, g.discountType, g.discountValue);

  return {
    tailoringMin: tailMin,
    tailoringMax: tailMax,
    fabric,
    additional,
    quantity: qty,
    discountMin: dMin,
    discountMax: dMax,
    totalMin: Math.max(0, rawMin - dMin),
    totalMax: Math.max(0, rawMax - dMax),
  };
}

export interface OrderTotals {
  totalMin: Paise;
  totalMax: Paise;
}

export function orderTotals(garments: GarmentPricingInput[]): OrderTotals {
  return garments.reduce<OrderTotals>(
    (acc, g) => {
      const b = garmentBreakdown(g);
      return { totalMin: acc.totalMin + b.totalMin, totalMax: acc.totalMax + b.totalMax };
    },
    { totalMin: 0, totalMax: 0 },
  );
}

export type PaymentStatus = 'pending' | 'partial' | 'paid';

export interface PaymentState {
  totalPaid: Paise;
  balanceMin: Paise;
  balanceMax: Paise;
  isFullyPaid: boolean;
  paymentStatus: PaymentStatus;
}

/** Computed from live totals; never from stored balance fields. */
export function paymentState(totalMin: Paise, totalMax: Paise, totalPaid: Paise): PaymentState {
  const isFullyPaid = totalPaid >= totalMin && totalMin > 0;
  return {
    totalPaid,
    balanceMin: Math.max(0, totalMin - totalPaid),
    balanceMax: Math.max(0, totalMax - totalPaid),
    isFullyPaid,
    paymentStatus: isFullyPaid ? 'paid' : totalPaid > 0 ? 'partial' : 'pending',
  };
}

export type PaymentType = 'advance' | 'full' | 'final_settlement';
export const PAYMENT_METHODS = ['cash', 'upi', 'bank_transfer', 'card'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export type PaymentCheck =
  | { ok: true; type: PaymentType; balanceMinAfter: Paise; balanceMaxAfter: Paise }
  | { ok: false; code: 'ALREADY_PAID' | 'INVALID_AMOUNT' | 'EXCEEDS_BALANCE'; message: string; maxAllowed?: Paise };

/**
 * Detects the payment type and validates the amount, exactly as the live addPayment does:
 *  - blocked when nothing is left to pay (balanceMax <= 0, or paid >= min)
 *  - amount between remaining min and max = full; below remaining min = advance
 *  - "full" when earlier payments exist = final settlement
 *  - more than the remaining max is rejected (no overpayment)
 */
export function checkPayment(totalMin: Paise, totalMax: Paise, alreadyPaid: Paise, amount: Paise): PaymentCheck {
  const remainingMin = Math.max(0, totalMin - alreadyPaid);
  const remainingMax = Math.max(0, totalMax - alreadyPaid);

  if (remainingMax <= 0 || (totalMin > 0 && alreadyPaid >= totalMin)) {
    return {
      ok: false,
      code: 'ALREADY_PAID',
      message: 'Payment already completed. This order has no outstanding balance.',
    };
  }
  if (!Number.isInteger(amount) || amount <= 0) {
    return { ok: false, code: 'INVALID_AMOUNT', message: 'A valid amount is required' };
  }
  if (amount > remainingMax) {
    return {
      ok: false,
      code: 'EXCEEDS_BALANCE',
      message: 'Amount exceeds the maximum remaining balance',
      maxAllowed: remainingMax,
    };
  }

  let type: PaymentType = amount >= remainingMin ? 'full' : 'advance';
  if (type === 'full' && alreadyPaid > 0) type = 'final_settlement';

  return {
    ok: true,
    type,
    balanceMinAfter: Math.max(0, totalMin - alreadyPaid - amount),
    balanceMaxAfter: Math.max(0, totalMax - alreadyPaid - amount),
  };
}

export interface InvoiceLine {
  pricePaise: Paise;
  minPaise?: Paise;
  maxPaise?: Paise;
  qty: number;
}

export interface InvoiceTotals {
  subtotal: Paise;
  discount: Paise;
  tax: Paise;
  grandTotal: Paise;
}

/** Ported from billingCalculator.calculateInvoiceTotals. Discount before tax; never negative. */
export function invoiceTotals(
  lines: InvoiceLine[],
  discountType: DiscountType,
  discountValue: number,
  taxPercent: number,
): InvoiceTotals {
  const subtotal = lines.reduce((s, l) => s + l.pricePaise * (Number(l.qty) || 1), 0);
  const discount =
    discountType === 'flat'
      ? Math.round(discountValue || 0)
      : discountType === 'percentage'
        ? percentOf(subtotal, discountValue)
        : 0;
  const discounted = Math.max(0, subtotal - discount);
  const tax = percentOf(discounted, taxPercent);
  return { subtotal, discount, tax, grandTotal: discounted + tax };
}

export function estimatedProfit(grandTotal: Paise, outsourcingCost: Paise, materialCost: Paise): Paise {
  return Math.max(0, grandTotal - outsourcingCost - materialCost);
}
