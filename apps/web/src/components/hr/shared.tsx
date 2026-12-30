'use client';

import { cn } from '@/lib/utils';

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export type MarkStatus = 'present' | 'absent' | 'leave' | 'half_day' | 'late';
export const MARKS: { id: MarkStatus; label: string; short: string; cls: string; on: string }[] = [
  { id: 'present', label: 'Present', short: 'P', cls: 'border-success-200 bg-success-50 text-success-800', on: 'bg-success-600 text-white border-success-600' },
  { id: 'absent', label: 'Absent', short: 'A', cls: 'border-danger-200 bg-danger-50 text-danger-800', on: 'bg-danger-600 text-white border-danger-600' },
  { id: 'half_day', label: 'Half day', short: 'H', cls: 'border-warning-200 bg-warning-50 text-warning-800', on: 'bg-warning-600 text-white border-warning-600' },
  { id: 'late', label: 'Late', short: 'L', cls: 'border-accent-200 bg-accent-50 text-accent-800', on: 'bg-accent-600 text-white border-accent-600' },
  { id: 'leave', label: 'Leave', short: 'LV', cls: 'border-secondary-200 bg-secondary-50 text-secondary-800', on: 'bg-secondary-600 text-white border-secondary-600' },
];
export const markOf = (s: string) => MARKS.find((m) => m.id === s);
export function MarkBadge({ status }: { status: string }) {
  const m = markOf(status);
  if (!m) return <span className="inline-flex rounded-full border border-dashed border-ink-300 px-2 py-0.5 text-[11px] font-semibold text-ink-500">Not marked</span>;
  return <span className={cn('inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold', m.cls)}>{m.label}</span>;
}

export const LEAVE_TYPES = [
  { id: 'casual', label: 'Casual' }, { id: 'sick', label: 'Sick' }, { id: 'paid', label: 'Paid' }, { id: 'emergency', label: 'Emergency' }, { id: 'half_day', label: 'Half day' },
] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number]['id'];
/** Leave types that use up a yearly balance. */
export const BALANCE_KEY: Partial<Record<LeaveType, 'leaveCasual' | 'leaveSick' | 'leavePaid'>> = { casual: 'leaveCasual', sick: 'leaveSick', paid: 'leavePaid' };

export const LEAVE_STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: 'Pending', cls: 'border-warning-200 bg-warning-50 text-warning-800' },
  approved: { label: 'Approved', cls: 'border-success-200 bg-success-50 text-success-800' },
  rejected: { label: 'Rejected', cls: 'border-danger-200 bg-danger-50 text-danger-800' },
  cancelled: { label: 'Cancelled', cls: 'border-ink-200 bg-ink-100 text-ink-600' },
};
export function LeaveStatusBadge({ status }: { status: string }) {
  const s = LEAVE_STATUS[status] ?? { label: status, cls: 'border-ink-200 bg-ink-100 text-ink-600' };
  return <span className={cn('inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold', s.cls)}>{s.label}</span>;
}

/** Inclusive day count between two YYYY-MM-DD dates (as the server counts leave days). */
export function dayCount(from: string, to: string): number {
  if (!from || !to || to < from) return 0;
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

export interface HrEmployee {
  personId: string; personCode: string; personName: string; personType: string; department: string; typeLabel: string;
  phone: string | null; basicSalaryPaise: number; leaveCasual: number; leaveSick: number; leavePaid: number;
}
