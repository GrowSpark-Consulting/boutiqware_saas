'use client';

import Link from 'next/link';
import { AlertTriangle, Calendar, CheckCircle2, Eye, Printer, User, UserPlus, FileText } from 'lucide-react';
import { cn } from '@/lib/utils';
import { fmtDue, PriorityBadge, StageTimeline, type TaskRow } from './shared';

const tone = {
  unassigned: 'border-warning-200/80 bg-warning-50/90',
  assigned: 'border-primary-200/70 bg-primary-50/50',
  completed: 'border-success-200/80 bg-success-50/70',
} as const;

const pill = 'inline-flex items-center justify-center gap-1.5 rounded-xl border-2 px-3 py-2 text-xs font-bold shrink-0';

/** One job on the Tasks list. Same card for all three tabs; the buttons and chips change with the tab. */
export function TaskCard({ job, mode, onAssign }: { job: TaskRow; mode: 'unassigned' | 'assigned' | 'completed'; onAssign: (j: TaskRow) => void }) {
  const due = job.estimatedDelivery ?? job.deliveryDate;
  const href = `/app/tasks/job/${encodeURIComponent(job.code)}`;
  const seen = new Set<string>();
  const assignees = job.stages.filter((s) => s.personName && !seen.has(s.personName) && seen.add(s.personName));
  const label = { unassigned: 'Unassigned', assigned: 'Assigned', completed: 'Completed' }[mode];
  const chip = { unassigned: 'text-warning-800 bg-warning-100', assigned: 'text-primary-800 bg-primary-100', completed: 'text-success-800 bg-success-100' }[mode];

  return (
    <div data-testid="task-card" className={cn('rounded-2xl border p-4 shadow-sm hover:shadow-md transition-shadow', tone[mode])}>
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="font-mono text-xs font-bold text-secondary-700 bg-secondary-50 px-2 py-0.5 rounded-lg" title="Work ID">{job.code}</span>
            <span className={cn('text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full', chip)}>{label}</span>
            <PriorityBadge priority={job.priority} />
            {job.isRush && <span className="text-[10px] font-bold text-warning-700 bg-warning-50 ring-1 ring-warning-100 px-2 py-0.5 rounded-full">Rush</span>}
          </div>
          <h3 className="text-base font-bold text-ink-900 truncate">{job.garmentName}</h3>
          <p className="text-xs text-ink-600 mt-0.5">{job.customerName} · Order <Link href={`/app/orders/${job.orderId}`} className="font-mono font-semibold text-primary-700 hover:underline">#{job.orderCode}</Link></p>
          <div className="flex flex-wrap items-center gap-3 mt-2 text-xs text-ink-500">
            <span className="flex items-center gap-1">
              <Calendar size={14} className="text-success-500" /> Due {fmtDue(due)}
              {job.isOverdue && <span className="inline-flex items-center gap-0.5 text-danger-600 font-bold ml-1"><AlertTriangle size={12} /> Overdue</span>}
            </span>
            {mode === 'completed' ? (
              <span className="inline-flex items-center gap-1 rounded-lg bg-white/80 px-2 py-0.5 font-semibold text-success-700 ring-1 ring-success-100"><CheckCircle2 size={13} /> Finished {fmtDue(job.completedAt)}</span>
            ) : (
              <span className="rounded-lg bg-white/80 px-2 py-0.5 font-semibold text-secondary-800 ring-1 ring-secondary-100">Stage: {job.currentStageLabel}</span>
            )}
          </div>
          {mode !== 'unassigned' && assignees.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-2">
              {assignees.map((s) => (
                <span key={s.personName} className="inline-flex items-center gap-1 bg-ink-100 px-2 py-1 rounded-md border border-ink-200 text-[11px] font-bold text-ink-700"><User size={11} /> {s.personName}{s.assignedAt ? <span className="font-normal text-ink-500 ml-1">{fmtDue(s.assignedAt).slice(0, 6)}</span> : null}</span>
              ))}
            </div>
          )}
        </div>
        <div className="flex shrink-0 gap-2 flex-wrap">
          <Link href={`${href}?action=print`} className={cn(pill, 'border-ink-200 bg-white text-ink-600 hover:bg-ink-50')}><Printer size={14} /> Print</Link>
          <Link href={`${href}?action=pdf`} className={cn(pill, 'border-success-200 bg-success-50 text-success-700 hover:bg-success-100')}><FileText size={14} /> PDF</Link>
          <Link href={href} className={cn(pill, 'border-secondary-200 bg-white text-secondary-700 hover:bg-secondary-50 px-4')}><Eye size={15} /> View</Link>
          {mode !== 'completed' && (
            <button type="button" onClick={() => onAssign(job)} className="inline-flex items-center justify-center gap-2 rounded-xl bg-success-600 px-4 py-2 text-sm font-bold text-white shadow-md hover:opacity-95">
              <UserPlus size={16} /> {mode === 'assigned' ? 'Reassign' : 'Assign'}
            </button>
          )}
        </div>
      </div>
      {mode !== 'unassigned' && <div className="mt-4"><StageTimeline stages={job.stages} /></div>}
    </div>
  );
}
