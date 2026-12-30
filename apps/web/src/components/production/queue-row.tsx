'use client';

import Link from 'next/link';
import { AlertTriangle, CheckSquare, Eye, UserPlus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { fmtDue, type TaskRow } from '@/components/tasks/shared';

const DAY = 86_400_000;

/** Whole days from today to a date-only string (negative = in the past). Compared in the viewer's own calendar. */
export function daysUntil(date: string | null | undefined): number | null {
  const m = date && /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!m) return null;
  const now = new Date();
  const a = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((a - b) / DAY);
}

export function dueText(date: string | null | undefined): { text: string; tone: 'late' | 'soon' | 'ok' | 'none' } {
  const d = daysUntil(date);
  if (d === null) return { text: 'No due date', tone: 'none' };
  if (d < 0) return { text: `Overdue by ${-d} day${d === -1 ? '' : 's'}`, tone: 'late' };
  if (d === 0) return { text: 'Due today', tone: 'soon' };
  if (d === 1) return { text: 'Due tomorrow', tone: 'soon' };
  return { text: `Due ${fmtDue(date)}`, tone: 'ok' };
}

export const dueClass = (tone: ReturnType<typeof dueText>['tone']) =>
  tone === 'late' ? 'text-danger-600 font-bold' : tone === 'soon' ? 'text-warning-700 font-bold' : 'text-ink-500';

/** One open job on the production desk queue: who has it, where it is, when it is due, and the quick actions. */
export function QueueRow({ job, onAssign, onComplete }: { job: TaskRow; onAssign: (j: TaskRow) => void; onComplete: (j: TaskRow) => void }) {
  const due = dueText(job.estimatedDelivery ?? job.deliveryDate);
  const active = job.stages.find((s) => s.state === 'active');
  const done = job.stages.filter((s) => s.state === 'completed').length;
  const pct = job.stages.length ? Math.round((done / job.stages.length) * 100) : 0;
  const href = `/app/tasks/job/${encodeURIComponent(job.code)}`;
  const high = job.priority === 'high';
  return (
    <div data-testid="queue-row" className={cn('rounded-xl border bg-white p-3 sm:p-4 border-l-4 shadow-sm hover:shadow-md transition-shadow', 'border-ink-200', high ? 'border-l-danger-500' : 'border-l-ink-300')}>
      <div className="flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="font-mono text-xs font-bold text-secondary-700 bg-secondary-50 px-2 py-0.5 rounded-lg">{job.code}</span>
            {high && <span className="text-[10px] font-bold text-danger-700 bg-danger-50 ring-1 ring-danger-100 px-2 py-0.5 rounded-full">High priority</span>}
            {job.isRush && <span className="text-[10px] font-bold text-warning-700 bg-warning-50 ring-1 ring-warning-100 px-2 py-0.5 rounded-full">Rush</span>}
            <span className="text-[11px] font-semibold text-secondary-800 bg-secondary-50 ring-1 ring-secondary-100 px-2 py-0.5 rounded-lg">{job.currentStageLabel}</span>
          </div>
          <p className="font-bold text-ink-900 truncate">{job.garmentName}</p>
          <p className="text-xs text-ink-600 mt-0.5 truncate">{job.customerName} · Order <Link href={`/app/orders/${job.orderId}`} className="font-mono font-semibold text-primary-700 hover:underline">#{job.orderCode}</Link></p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs">
            <span className={cn('inline-flex items-center gap-1', dueClass(due.tone))}>{due.tone === 'late' && <AlertTriangle size={12} />}{due.text}</span>
            <span className={active?.personName ? 'text-ink-700 font-semibold' : 'text-warning-700 font-bold'}>{active?.personName ?? 'Unassigned'}</span>
            <span className="flex items-center gap-2 text-ink-500" title={`${done} of ${job.stages.length} stages done`}>
              <span className="h-1.5 w-20 rounded-full bg-ink-200 overflow-hidden"><span className="block h-full bg-success-500" style={{ width: `${pct}%` }} /></span>
              {done}/{job.stages.length}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <Link href={href} className="inline-flex items-center gap-1.5 rounded-xl border-2 border-secondary-200 bg-white px-3 py-2 text-xs font-bold text-secondary-700 hover:bg-secondary-50"><Eye size={14} /> View</Link>
          <button type="button" onClick={() => onAssign(job)} className="inline-flex items-center gap-1.5 rounded-xl border-2 border-success-200 bg-success-50 px-3 py-2 text-xs font-bold text-success-700 hover:bg-success-100"><UserPlus size={14} /> {active?.personName ? 'Reassign' : 'Assign'}</button>
          <button type="button" onClick={() => onComplete(job)} className="inline-flex items-center gap-1.5 rounded-xl bg-secondary-600 hover:bg-secondary-700 px-3 py-2 text-xs font-bold text-white"><CheckSquare size={14} /> Complete {job.currentStageLabel}</button>
        </div>
      </div>
    </div>
  );
}
