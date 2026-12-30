'use client';

import { useQuery } from '@tanstack/react-query';
import { get } from '@/lib/api';
import { cn } from '@/lib/utils';

export const SPECIALIZATIONS = ['Stitching', 'Embroidery', 'Alteration', 'Finishing', 'Other'] as const;

export interface Vendor {
  id: string;
  name: string;
  mobile: string | null;
  specialization: string | null;
  address: string | null;
  notes: string | null;
  isActive: boolean;
  totalJobs: number;
  activeJobs: number;
  totalAmountPaise: number | string;
}

export interface Job {
  id: string;
  orderId: string | null;
  garmentId: string | null;
  vendorId: string;
  description: string | null;
  givenDate: string;
  expectedDate: string | null;
  returnedDate: string | null;
  status: string;
  amountPaise: number | null;
  imageKey: string | null;
  imageUrl: string | null;
  notes: string | null;
  vendorName: string;
  vendorMobile: string | null;
  vendorSpecialization: string | null;
  orderCode: string | null;
  garmentName: string | null;
  customerName: string | null;
  isOverdue: boolean;
}

export interface JobStats {
  total: number;
  given: number;
  inProgress: number;
  received: number;
  completed: number;
  pending: number;
  overdue: number;
  totalAmountPaise: number | string;
}

export const STATUS_LABEL: Record<string, string> = {
  given: 'Given',
  in_progress: 'In Progress',
  received: 'Received',
  completed: 'Completed',
  pending: 'Pending',
};

const TONE: Record<string, { box: string; dot: string }> = {
  given: { box: 'bg-primary-50 text-primary-700 border-primary-200', dot: 'bg-primary-500' },
  in_progress: { box: 'bg-warning-50 text-warning-700 border-warning-200', dot: 'bg-warning-500' },
  received: { box: 'bg-accent-50 text-accent-700 border-accent-200', dot: 'bg-accent-500' },
  completed: { box: 'bg-success-50 text-success-700 border-success-200', dot: 'bg-success-500' },
  pending: { box: 'bg-ink-50 text-ink-600 border-ink-200', dot: 'bg-ink-400' },
};

export function StatusBadge({ status }: { status: string }) {
  const t = TONE[status] ?? TONE.pending!;
  return (
    <span className={cn('inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border whitespace-nowrap', t.box)}>
      <span className={cn('w-1.5 h-1.5 rounded-full', t.dot)} />
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}

/** All vendors (active and inactive). Not paged: a shop has tens of vendors, not thousands. */
export function useVendors() {
  return useQuery({ queryKey: ['vendors'], queryFn: () => get<Vendor[]>('/vendors'), staleTime: 30_000 });
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '-';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '-';
}

export const lbl = 'block text-[10px] sm:text-xs font-bold uppercase text-ink-500 mb-1 tracking-wider';
export const inp = 'w-full px-3 py-2.5 bg-white border rounded-xl focus:ring-2 focus:ring-primary-500 outline-none text-sm';
