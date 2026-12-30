/**
 * Money is always integer paise. Never do arithmetic on rupee floats.
 * Ported from the live precision.js (toPaise / toRupees).
 */
export type Paise = number;

export function rupeesToPaise(rupees: unknown): Paise {
  if (rupees === null || rupees === undefined || rupees === '') return 0;
  const n = Number(rupees);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function paiseToRupees(paise: Paise | null | undefined): number {
  if (paise === null || paise === undefined || !Number.isFinite(paise)) return 0;
  return Math.round(paise) / 100;
}

/** Percentage of an amount, rounded to the nearest paisa. pct may be fractional (2.5). */
export function percentOf(paise: Paise, pct: number): Paise {
  const p = Number(pct) || 0;
  return Math.round((paise * p) / 100);
}

/** Multiply a paise amount by a (possibly fractional) quantity, as the live engine does. */
export function multiplyQty(paise: Paise, qty: number): Paise {
  const q = Math.round((Number(qty) || 0) * 100);
  return Math.round((paise * q) / 100);
}

export function formatINR(paise: Paise | null | undefined, opts: { decimals?: boolean } = {}): string {
  const rupees = paiseToRupees(paise ?? 0);
  return (
    (rupees < 0 ? '-₹' : '₹') +
    Math.abs(rupees).toLocaleString('en-IN', {
      minimumFractionDigits: opts.decimals ? 2 : 0,
      maximumFractionDigits: 2,
    })
  );
}

export function formatRange(min: Paise, max: Paise): string {
  if (min === max) return formatINR(min);
  return `${formatINR(min)} – ${formatINR(max)}`;
}
