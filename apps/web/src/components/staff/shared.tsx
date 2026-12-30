'use client';

import { useQueryClient } from '@tanstack/react-query';
import { STAFF_TYPE_LABEL, STAFF_TYPES, type StaffType } from '@bw/domain';
import { cn } from '@/lib/utils';

export interface Person {
  id: string;
  type: StaffType;
  code: string;
  name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  specialization: string | null;
  experienceYears: number | string | null;
  joiningDate: string | null;
  basicSalaryPaise: number;
  isActive: boolean;
  isAvailable: boolean;
  leaveCasual: number;
  leaveSick: number;
  leavePaid: number;
  notes: string | null;
  branchId: string | null;
  createdAt: string;
  assigned?: number;
  completed?: number;
  pending?: number;
  activeNow?: number;
  onLeaveToday?: boolean;
}

export interface StaffStats {
  total: number; active: number; available: number; onLeave: number;
  byType: Record<string, { total: number; active: number; available: number; on_leave: number }>;
}

/** URL segment for each staff type (sidebar: /app/staff/tailors ...). */
export const TYPE_SEGMENT: Record<StaffType, string> = {
  tailor: 'tailors', cutting_master: 'cutting-masters', aari: 'aari-workers', embroidery: 'embroidery-workers',
  helper: 'helpers', store_keeper: 'store-keepers', staff: 'general-staff',
};
export const SEGMENT_TYPE: Record<string, StaffType> = Object.fromEntries(Object.entries(TYPE_SEGMENT).map(([t, s]) => [s, t as StaffType]));
export const PLURAL: Record<StaffType, string> = {
  tailor: 'Tailors', cutting_master: 'Cutting Masters', aari: 'Aari Workers', embroidery: 'Embroidery Workers',
  helper: 'Helpers', store_keeper: 'Store Keepers', staff: 'General Staff',
};
export const typeLabel = (t: string) => STAFF_TYPE_LABEL[t as StaffType] ?? t;
export { STAFF_TYPES };

export type Availability = 'inactive' | 'leave' | 'busy' | 'available';
export function availabilityOf(p: Pick<Person, 'isActive' | 'isAvailable' | 'onLeaveToday'>): Availability {
  if (!p.isActive) return 'inactive';
  if (p.onLeaveToday) return 'leave';
  return p.isAvailable ? 'available' : 'busy';
}
const AVAIL: Record<Availability, { label: string; cls: string }> = {
  available: { label: 'Available', cls: 'border-success-200 bg-success-50 text-success-800' },
  busy: { label: 'Not available', cls: 'border-warning-200 bg-warning-50 text-warning-800' },
  leave: { label: 'On leave today', cls: 'border-secondary-200 bg-secondary-50 text-secondary-800' },
  inactive: { label: 'Inactive', cls: 'border-ink-200 bg-ink-100 text-ink-600' },
};
export function AvailabilityBadge({ p }: { p: Pick<Person, 'isActive' | 'isAvailable' | 'onLeaveToday'> }) {
  const a = AVAIL[availabilityOf(p)];
  return <span className={cn('inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold', a.cls)}>{a.label}</span>;
}

export const fmtDate = (d: string | null | undefined) =>
  d ? new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

/** Everything that shows staff: lists, pickers, attendance, leave, payroll and production. */
export function useRefreshStaff() {
  const qc = useQueryClient();
  return () =>
    Promise.all(['people', 'attendance', 'leaves', 'payroll', 'production', 'tasks'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
}
