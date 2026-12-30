'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, ScanLine, Search, User } from 'lucide-react';
import toast from 'react-hot-toast';
import { ApiError, get, post } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { CompleteStageModal } from '@/components/tasks/complete-stage-modal';
import { fmtDateTime, StageList, useRefreshJobs, type JobCardData } from '@/components/tasks/shared';

/** Opens a job from a work ID, a pasted QR link or a QR token (?wf= is what a scanned link carries). */
function ScanScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const wf = params.get('wf')?.trim() ?? '';
  const [input, setInput] = useState('');
  const [confirm, setConfirm] = useState(false);
  const refresh = useRefreshJobs();

  const q = useQuery({ queryKey: ['job', wf], queryFn: () => get<JobCardData>(`/jobs/${encodeURIComponent(wf)}`), enabled: !!wf, retry: false });
  const job = q.data;
  const open = !!job && job.lifecycleStatus === 'open';
  const idx = job ? job.stages.findIndex((s) => s.state === 'active') : -1;
  const active = idx >= 0 ? job!.stages[idx] : null;

  const complete = useMutation({
    mutationFn: () => post<{ message: string }>(`/jobs/${job!.id}/complete-stage`, { expectedStage: job!.currentStageKey }),
    onSuccess: (r) => { setConfirm(false); toast.success(r.message); refresh(); q.refetch(); },
    onError: (e) => {
      setConfirm(false);
      if (e instanceof ApiError && e.code === 'STAGE_ALREADY_COMPLETED') toast(e.message, { icon: 'ℹ️' });
      else toast.error(errorMessage(e));
      refresh(); q.refetch();
    },
  });

  const lookup = (e: React.FormEvent) => {
    e.preventDefault();
    const v = input.trim();
    if (v) router.replace(`/app/tasks/scan?wf=${encodeURIComponent(v)}`);
  };

  const done = job?.stages.filter((s) => s.state === 'completed' && s.completedAt) ?? [];
  return (
    <div className="max-w-md mx-auto">
      <button type="button" onClick={() => router.push('/app/tasks')} className="flex items-center gap-2 text-sm font-semibold text-ink-600 hover:text-secondary-700 mb-4"><ArrowLeft size={16} /> Back to tasks</button>
      <div className="rounded-2xl bg-white shadow-sm border border-ink-100 p-5 sm:p-6">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-secondary-100 flex items-center justify-center mb-4">
          {q.isLoading ? <Loader2 className="h-8 w-8 text-secondary-600 animate-spin" /> : q.isError ? <AlertCircle className="h-8 w-8 text-danger-500" /> : <ScanLine className="h-8 w-8 text-secondary-600" />}
        </div>
        <h1 className="text-lg font-bold text-ink-900 text-center">{q.isError ? 'Job not found' : job ? 'Production workflow' : 'Find a job'}</h1>

        <form onSubmit={lookup} className="mt-4 flex gap-2" noValidate>
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
            <input value={input} onChange={(e) => setInput(e.target.value)} aria-label="Work ID or QR link" placeholder="Work ID or QR link" className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-ink-200 text-sm focus:ring-2 focus:ring-secondary-500/20 focus:border-secondary-500 outline-none" />
          </div>
          <button type="submit" className="px-4 rounded-xl bg-secondary-600 hover:bg-secondary-700 text-white text-sm font-bold">Open</button>
        </form>
        {!wf && <p className="text-xs text-ink-500 mt-3 text-center">Type the Work ID printed on the job card (like 14122026-0001.01), or paste the link from its QR code.</p>}
        {q.isError && <p className="text-sm text-ink-500 mt-4 text-center">{q.error instanceof ApiError && q.error.status === 404 ? 'No job matches that Work ID or QR code.' : errorMessage(q.error)}</p>}

        {job && (
          <div className="mt-5 text-ink-700">
            <div className="text-center">
              <h2 className="text-base font-bold text-ink-900 leading-tight">{job.garmentName}</h2>
              <p className="text-xs text-ink-500 font-mono mt-0.5">Order #{job.orderCode} · {job.code}</p>
              {job.customerName && <p className="text-xs text-ink-600 mt-1">{job.customerName}</p>}
              <div className="mt-3">
                {open && active ? <span className="inline-flex px-2.5 py-1 rounded-full bg-secondary-100 text-secondary-800 text-xs font-bold">Active: {active.label}</span>
                  : <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-success-100 text-success-800 text-xs font-bold"><CheckCircle2 size={13} /> Workflow complete</span>}
              </div>
            </div>
            <div className="mt-3 rounded-xl bg-ink-50 border border-ink-100 px-3 py-2.5 flex items-center gap-2">
              <User size={16} className="text-ink-500 shrink-0" />
              <div className="min-w-0"><p className="text-[10px] font-bold text-ink-500 uppercase tracking-wide">Assigned to</p><p className="text-sm font-semibold text-ink-800 truncate">{active?.personName ?? 'Unassigned'}</p></div>
            </div>
            <div className="mt-4 border-t border-ink-100 pt-4">
              <p className="text-[10px] font-bold text-ink-500 uppercase tracking-wider mb-3">Workflow timeline</p>
              <StageList stages={job.stages} />
            </div>
            {done.length > 0 && (
              <div className="mt-4 border-t border-ink-100 pt-4">
                <p className="text-[10px] font-bold text-ink-500 uppercase tracking-wider mb-2">Completion history</p>
                <ul className="space-y-1 text-xs text-ink-600">
                  {done.map((s, i) => <li key={i} className="flex justify-between gap-2"><span className="font-medium text-success-700">✓ {s.label}</span><span className="text-ink-500 shrink-0">{fmtDateTime(s.completedAt)}</span></li>)}
                </ul>
              </div>
            )}
            <div className="flex flex-col gap-2 mt-6">
              {open && active && (
                <button type="button" onClick={() => setConfirm(true)} disabled={complete.isPending} className="w-full rounded-xl bg-secondary-600 hover:bg-secondary-700 py-3.5 text-base font-bold text-white shadow-lg disabled:opacity-60">
                  {active.label} finished
                </button>
              )}
              <Link href={`/app/tasks/job/${encodeURIComponent(job.code)}`} className="rounded-xl bg-secondary-50 hover:bg-secondary-100 py-2.5 text-sm font-bold text-secondary-700 text-center">View full job card</Link>
            </div>
          </div>
        )}
      </div>
      {job && active && (
        <CompleteStageModal
          open={confirm}
          onClose={() => setConfirm(false)}
          onConfirm={() => complete.mutate()}
          busy={complete.isPending}
          jobName={job.garmentName}
          workCode={job.code}
          stageLabel={active.label}
          nextLabel={job.stages[idx + 1]?.label ?? null}
        />
      )}
    </div>
  );
}

export default function ScanPage() {
  return (
    <Suspense fallback={null}>
      <ScanScreen />
    </Suspense>
  );
}
