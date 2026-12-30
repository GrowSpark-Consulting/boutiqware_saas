'use client';

import { cn } from '@/lib/utils';

export const SOURCING_STATUS = [
  ['to_start', 'To start'],
  ['in_progress', 'In progress'],
  ['ordered', 'Ordered'],
  ['delivered', 'Delivered'],
  ['delayed', 'Delayed'],
] as const;
export const SOURCING_TYPE = [
  ['fabrics', 'Fabrics'],
  ['trims', 'Trims'],
  ['accessories', 'Accessories'],
  ['embroidery', 'Embroidery'],
] as const;
export const SOURCING_PRIORITY = [
  ['high', 'High'],
  ['medium', 'Medium'],
  ['low', 'Low'],
] as const;

export type SourcingStatus = (typeof SOURCING_STATUS)[number][0];
export type SourcingType = (typeof SOURCING_TYPE)[number][0];
export type SourcingPriority = (typeof SOURCING_PRIORITY)[number][0];

export const label = (list: readonly (readonly [string, string])[], v: string | null | undefined) => list.find(([k]) => k === v)?.[1] ?? v ?? '-';

export interface SourcingItem {
  id: string;
  orderId: string | null;
  clientLabel: string | null;
  productName: string;
  type: SourcingType;
  quantity: number | string;
  unit: string | null;
  amountPaise: number | string | null;
  status: SourcingStatus;
  priority: SourcingPriority;
  supplier: string | null;
  deliveryDate: string | null;
  notes: string | null;
  orderCode: string | null;
  customerName: string | null;
  daysLeft: number | null;
}

export interface SourcingList {
  data: SourcingItem[];
  total: number;
  page: number;
  pageSize: number;
  today: string;
  stats: {
    total: number; toStart: number; inProgress: number; ordered: number; delivered: number; delayed: number;
    dueOverdue: number; dueUrgent: number; dueSoon: number; totalAmountPaise: number | string; openAmountPaise: number | string;
  };
  dueTop: Pick<SourcingItem, 'id' | 'productName' | 'clientLabel' | 'deliveryDate' | 'status' | 'priority' | 'orderCode' | 'customerName' | 'daysLeft'>[];
}

/** Live urgency: delivered items are never due; overdue when the date passed, urgent within 2 days, due soon within 5. */
export function urgencyOf(status: string, daysLeft: number | null | undefined): 'overdue' | 'urgent' | 'soon' | null {
  if (status === 'delivered' || daysLeft === null || daysLeft === undefined) return null;
  if (daysLeft < 0) return 'overdue';
  if (daysLeft <= 2) return 'urgent';
  if (daysLeft <= 5) return 'soon';
  return null;
}

const URGENCY = {
  overdue: { text: 'Overdue', cls: 'bg-danger-50 text-danger-700 ring-danger-200' },
  urgent: { text: 'Urgent', cls: 'bg-warning-50 text-warning-800 ring-warning-200' },
  soon: { text: 'Due soon', cls: 'bg-primary-50 text-primary-700 ring-primary-200' },
} as const;

export function UrgencyBadge({ value }: { value: 'overdue' | 'urgent' | 'soon' | null }) {
  if (!value) return null;
  const u = URGENCY[value];
  return <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1', u.cls)}>{u.text}</span>;
}

const PRIORITY_CLS: Record<string, string> = {
  high: 'bg-danger-50 text-danger-700 ring-danger-200',
  medium: 'bg-warning-50 text-warning-800 ring-warning-200',
  low: 'bg-ink-100 text-ink-600 ring-ink-200',
};

export function PriorityBadge({ value }: { value: string }) {
  return <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1', PRIORITY_CLS[value] ?? PRIORITY_CLS.low)}>{label(SOURCING_PRIORITY, value)}</span>;
}

export const STATUS_CLS: Record<string, string> = {
  to_start: 'border-ink-200 bg-white text-ink-700',
  in_progress: 'border-warning-200 bg-warning-50 text-warning-800',
  ordered: 'border-primary-200 bg-primary-50 text-primary-700',
  delivered: 'border-success-200 bg-success-50 text-success-700',
  delayed: 'border-danger-200 bg-danger-50 text-danger-700',
};

export function fmtDay(iso: string | null | undefined) {
  if (!iso) return '-';
  return new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}
