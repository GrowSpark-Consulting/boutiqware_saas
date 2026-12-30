import { AlertTriangle, CheckCircle, Clock, Package, Scissors, Shirt, Star, Truck, XCircle, Zap, type LucideIcon } from 'lucide-react';

import { TONES } from '@/lib/theme';

/** Order status: one calm ladder. Neutral to navy, then warm while in production, teal at finishing, green when ready or delivered. */
export const ORDER_STATUS: Record<string, { label: string; icon: LucideIcon; color: string; bg: string; border: string; text: string }> = {
  draft: { label: 'Draft', icon: Clock, ...TONES.ink },
  confirmed: { label: 'Confirmed', icon: CheckCircle, ...TONES.primary },
  'in-progress': { label: 'In Progress', icon: Scissors, ...TONES.warning },
  cutting: { label: 'Cutting', icon: Scissors, ...TONES.secondary },
  stitching: { label: 'Stitching', icon: Shirt, ...TONES.accent },
  trial: { label: 'Trial', icon: Star, ...TONES.secondary },
  finishing: { label: 'Finishing', icon: Package, ...TONES.accent },
  'ready-to-delivery': { label: 'Ready', icon: Package, ...TONES.success },
  delivered: { label: 'Delivered', icon: Truck, ...TONES.success },
  cancelled: { label: 'Cancelled', icon: XCircle, ...TONES.danger },
};

export const PAYMENT_STATUS: Record<string, { label: string; bg: string; border: string; text: string; dot: string }> = {
  pending: { label: 'Pending', ...TONES.danger },
  partial: { label: 'Partial', ...TONES.warning },
  paid: { label: 'Paid', ...TONES.success },
};

export function OrderStatusBadge({ status, size = 'md' }: { status: string; size?: 'sm' | 'md' }) {
  const c = ORDER_STATUS[status] ?? ORDER_STATUS.draft!;
  const Icon = c.icon;
  return (
    <span
      className="inline-flex items-center gap-[5px] rounded-full font-semibold whitespace-nowrap border"
      style={{ padding: size === 'sm' ? '6px 10px' : '5px 12px', fontSize: size === 'sm' ? 11 : 12, background: c.bg, color: c.text, borderColor: c.border }}
    >
      <Icon size={size === 'sm' ? 10 : 12} color={c.color} />
      {c.label}
    </span>
  );
}

export function PaymentStatusBadge({ status, count }: { status: string; count?: number }) {
  const c = PAYMENT_STATUS[status] ?? PAYMENT_STATUS.pending!;
  return (
    <span className="inline-flex items-center gap-[5px] rounded-full font-semibold whitespace-nowrap border text-xs w-fit"
      style={{ padding: '4px 10px', background: c.bg, color: c.text, borderColor: c.border }}>
      <span className="w-[7px] h-[7px] rounded-full shrink-0" style={{ background: c.dot }} />
      {c.label}
      {!!count && <span className="opacity-65 font-normal text-[10px]">· {count}</span>}
    </span>
  );
}

/** Live DeliveryBadge: date plus Overdue / Today / "Nd left" / "N days". `daysLeft` comes from the API (shop time zone). */
export function DeliveryBadge({ date, daysLeft, done }: { date: string | null; daysLeft: number | null; done?: boolean }) {
  if (!date) return <span className="text-xs text-ink-500">—</span>;
  const label = new Date(date + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  const chip = 'inline-flex items-center gap-[3px] text-[10px] font-bold px-[7px] py-[2px] rounded-lg border w-fit';
  if (done || daysLeft === null) return <span className="text-xs text-ink-500">{label}</span>;
  if (daysLeft < 0)
    return (
      <div className="flex flex-col gap-0.5">
        <span className="text-xs text-ink-500">{label}</span>
        <span className={chip} style={{ color: TONES.danger.color, background: TONES.danger.bg, borderColor: TONES.danger.border }}><AlertTriangle size={9} /> Overdue</span>
      </div>
    );
  if (daysLeft === 0)
    return (
      <div className="flex flex-col gap-0.5">
        <span className="text-xs text-ink-500">{label}</span>
        <span className={chip} style={{ color: TONES.danger.color, background: TONES.danger.bg, borderColor: TONES.danger.border }}><AlertTriangle size={9} /> Today</span>
      </div>
    );
  if (daysLeft <= 3)
    return (
      <div className="flex flex-col gap-0.5">
        <span className="text-xs text-ink-500">{label}</span>
        <span className={chip} style={{ color: TONES.warning.text, background: TONES.warning.bg, borderColor: TONES.warning.border }}><Zap size={9} /> {daysLeft}d left</span>
      </div>
    );
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs text-ink-700 font-medium">{label}</span>
      <span className="text-[11px] text-ink-500">{daysLeft} days</span>
    </div>
  );
}

/** Live getDeliveryUrgency (row tint and the chip under the order id). */
export function urgencyOf(status: string, daysLeft: number | null) {
  if (status === 'delivered' || status === 'cancelled' || daysLeft === null) return null;
  if (daysLeft < 0) return { type: 'overdue', label: 'Overdue', color: TONES.danger.color, bg: TONES.danger.bg, border: TONES.danger.border, row: '#fefafa' };
  if (daysLeft === 0) return { type: 'today', label: 'Due Today', color: TONES.warning.color, bg: TONES.warning.bg, border: TONES.warning.border, row: '#fffdf7' };
  if (daysLeft === 1) return { type: 'tomorrow', label: 'Due Tomorrow', color: TONES.warning.color, bg: TONES.warning.bg, border: TONES.warning.border, row: '#ffffff' };
  if (daysLeft <= 3) return { type: 'rush', label: 'Rush', color: TONES.secondary.color, bg: TONES.secondary.bg, border: TONES.secondary.border, row: '#ffffff' };
  return null;
}
