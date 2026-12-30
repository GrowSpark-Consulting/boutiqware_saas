import { formatINR, formatRange, ORDER_STATUS_LABEL, type OrderStatus } from '@bw/domain';

export { formatINR, formatRange };

/** Whole rupees for display only (charts, counters). Money maths stays in paise. */
export const inr = (paise: number | null | undefined) => formatINR(paise ?? 0);

/** Shows the paise when there are any (₹1,500.50), so small amounts are never rounded. */
export const inrExact = (paise: number | null | undefined) => formatINR(paise ?? 0, { decimals: (paise ?? 0) % 100 !== 0 });

/** "₹650 – ₹1,000", or one amount when both ends are equal (fixed pricing). */
export const inrExactRange = (min: number, max: number) => (min === max ? inrExact(max) : `${inrExact(min)} – ${inrExact(max)}`);

/** Short axis label: ₹950, ₹1.2k, ₹3.4L. */
export function inrCompact(paise: number): string {
  const r = Math.round(paise / 100);
  if (Math.abs(r) >= 1_00_000) return `₹${(r / 1_00_000).toFixed(1).replace(/\.0$/, '')}L`;
  if (Math.abs(r) >= 1000) return `₹${(r / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `₹${r}`;
}

/** Live STATUS_CONFIG badge colours (AdminDashboard / Orders). */
export const ORDER_STATUS_BG: Record<string, string> = {
  draft: 'bg-ink-100 text-ink-700',
  confirmed: 'bg-warning-100 text-warning-800',
  'in-progress': 'bg-primary-100 text-primary-800',
  cutting: 'bg-secondary-100 text-secondary-800',
  stitching: 'bg-secondary-100 text-secondary-800',
  trial: 'bg-accent-100 text-accent-800',
  finishing: 'bg-accent-100 text-accent-800',
  'ready-to-delivery': 'bg-success-100 text-success-800',
  delivered: 'bg-ink-100 text-ink-700',
  cancelled: 'bg-danger-100 text-danger-700',
};

export const statusLabel = (s: string) => ORDER_STATUS_LABEL[s as OrderStatus] ?? s;

/** "20 Dec 2026" from YYYY-MM-DD or an ISO timestamp. */
export function dateShort(v: string | null | undefined, withYear = true): string {
  if (!v) return '—';
  const d = new Date(v.length === 10 ? v + 'T00:00:00' : v);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', ...(withYear ? { year: 'numeric' } : {}) });
}

export const PAYMENT_BADGE: Record<string, { label: string; cls: string }> = {
  pending: { label: 'Pending', cls: 'bg-danger-100 text-danger-800' },
  partial: { label: 'Partial', cls: 'bg-warning-100 text-warning-800' },
  paid: { label: 'Paid', cls: 'bg-success-100 text-success-800' },
};

/** Paise as a plain decimal string for files (CSV): 12345 -> "123.45". Integer maths only. */
export function paiseDecimal(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(paise));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Saves rows as a CSV file in the browser. */
export function saveCsv(filename: string, header: string[], rows: (string | number | null | undefined)[][]) {
  const cell = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? '' : String(v);
    // Quote every cell; neutralise spreadsheet formulas (but keep plain negative numbers).
    const risky = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s);
    return `"${(risky ? `'${s}` : s).replace(/"/g, '""')}"`;
  };
  const csv = [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([String.fromCharCode(0xfeff) + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "14 Dec 2026, 05:33 pm" in the viewer's time. */
export function dateTime(v: string | null | undefined): string {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`;
}

/** Groups newest-first rows by the shop's calendar day, titled Today / Yesterday / "Mon, 14 Dec 2026". */
export function groupByDay<T>(items: T[], at: (item: T) => string, tz: string): { key: string; title: string; items: T[] }[] {
  const dayKey = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(iso));
  const today = dayKey(new Date().toISOString());
  const yesterday = dayKey(new Date(Date.now() - 86_400_000).toISOString());
  const title = (k: string) =>
    k === today ? 'Today' : k === yesterday ? 'Yesterday' : new Date(`${k}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  const out: { key: string; title: string; items: T[] }[] = [];
  for (const item of items) {
    const k = dayKey(at(item));
    const g = out[out.length - 1];
    if (g && g.key === k) g.items.push(item);
    else out.push({ key: k, title: title(k), items: [item] });
  }
  return out;
}
