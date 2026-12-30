import { AlertTriangle, Bell, IndianRupee, Scissors, ShoppingBag, Wallet, type LucideIcon } from 'lucide-react';
import type { Tone } from '@/lib/theme';

export interface NotificationRow {
  id: string;
  type: string;
  title: string;
  message: string;
  refType: string | null;
  refId: string | null;
  readAt: string | null;
  createdAt: string;
}
export interface NotificationPage {
  data: NotificationRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: { total: number; unread: number; read: number };
  types: { value: string; count: number; unread: number }[];
}

const TYPES: Record<string, { label: string; icon: LucideIcon; tone: Tone }> = {
  order: { label: 'Orders', icon: ShoppingBag, tone: 'primary' },
  payment: { label: 'Payments', icon: IndianRupee, tone: 'success' },
  'work-status-update': { label: 'Production', icon: Scissors, tone: 'accent' },
  overdue: { label: 'Overdue', icon: AlertTriangle, tone: 'danger' },
  payroll: { label: 'Payroll', icon: Wallet, tone: 'warning' },
};
const words = (s: string) => s.replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
export const typeMeta = (type: string) => TYPES[type] ?? { label: words(type), icon: Bell, tone: 'ink' as Tone };

const UUID = /^[0-9a-f-]{36}$/i;
/** Where a notification leads, and what to call it ("Open order"). Null when it points nowhere. */
export function notificationTarget(n: Pick<NotificationRow, 'refType' | 'refId'>): { href: string; noun: string } | null {
  const id = n.refId ?? '';
  switch (n.refType) {
    case 'order': return UUID.test(id) ? { href: `/app/orders/${id}`, noun: 'order' } : null;
    case 'job': return UUID.test(id) ? { href: `/app/tasks/job/${id}`, noun: 'job card' } : null;
    case 'invoice': return UUID.test(id) ? { href: `/app/billing/invoices/${id}`, noun: 'invoice' } : null;
    case 'customer': return UUID.test(id) ? { href: `/app/customers/${id}`, noun: 'customer' } : null;
    case 'orders': return { href: '/app/orders?status=__overdue', noun: 'overdue orders' };
    case 'payroll': {
      const m = /^(\d{4})-(\d{2})$/.exec(id);
      return { href: m ? `/app/payroll?month=${Number(m[2])}&year=${m[1]}` : '/app/payroll', noun: 'payroll' };
    }
    default: return null;
  }
}

/** "Just now", "12 min ago", "3 h ago" within the last day; otherwise the shop-time clock time (the day is the group header). */
export function when(iso: string, tz: string): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60 && new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(iso)) === new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date()))
    return `${Math.floor(mins / 60)} h ago`;
  return new Date(iso).toLocaleTimeString('en-IN', { timeZone: tz, hour: '2-digit', minute: '2-digit' });
}
