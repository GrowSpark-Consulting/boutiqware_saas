/** Shared form and button classes (token colours only). */
export const inp = 'w-full rounded-lg border border-ink-200 bg-white px-3 py-2.5 text-sm text-ink-800 outline-none transition focus:border-primary-500 focus:ring-2 focus:ring-primary-500/15 disabled:bg-ink-50 disabled:text-ink-500';
export const lbl = 'mb-1 block text-xs font-semibold text-ink-600';
export const btnPrimary = 'inline-flex items-center justify-center gap-2 rounded-lg bg-primary-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-primary-800 disabled:opacity-60';
export const btnSecondary = 'inline-flex items-center justify-center gap-2 rounded-lg border border-ink-200 bg-white px-4 py-2.5 text-sm font-semibold text-ink-700 transition hover:border-primary-300 hover:text-primary-700 disabled:opacity-50';
export const btnDanger = 'inline-flex items-center justify-center gap-2 rounded-lg bg-danger-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-danger-700 disabled:opacity-60';
export const selectCls = 'rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-700 outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/15';
export const card = 'rounded-2xl border border-ink-200 bg-white shadow-sm';
export const iconBtn = 'rounded-lg p-2 text-ink-500 transition hover:bg-ink-100 hover:text-primary-700';

/** "1500" or "1500.50" -> paise without floating point; null when not a valid amount. */
export function toPaise(text: string): number | null {
  const t = text.trim().replace(/,/g, '');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(t)) return null;
  const [r, p = ''] = t.split('.');
  return Number(r) * 100 + Number((p + '00').slice(0, 2));
}
/** Paise -> "1250.5" for an input box. */
export const paiseInput = (p: number) => (p % 100 === 0 ? String(p / 100) : `${Math.floor(p / 100)}.${String(p % 100).padStart(2, '0')}`);
