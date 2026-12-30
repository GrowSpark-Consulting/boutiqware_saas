'use client';

import { Suspense, use, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, Download, History, Loader2, Printer, QrCode, ScanLine, UserPlus } from 'lucide-react';
import toast from 'react-hot-toast';
import { download, get, post, ApiError } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { AssignWorkersModal } from '@/components/tasks/assign-modal';
import { CompleteStageModal } from '@/components/tasks/complete-stage-modal';
import { JobCardView } from '@/components/tasks/job-card';
import { printElement } from '@/components/tasks/print';
import { fmtDateTime, fmtDue, StageTimeline, useRefreshJobs, type JobCardData } from '@/components/tasks/shared';

interface CompleteResult { message: string; nextStage: string | null; orderStatus: string; job: JobCardData }

function JobScreen({ code }: { code: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const refresh = useRefreshJobs();
  const [confirm, setConfirm] = useState(false);
  const [assign, setAssign] = useState(false);
  const [downloading, setDownloading] = useState(false);

  const q = useQuery({ queryKey: ['job', code], queryFn: () => get<JobCardData>(`/jobs/${encodeURIComponent(code)}`), refetchInterval: 30_000 });
  const job = q.data;
  const open = !!job && job.lifecycleStatus === 'open';
  const idx = job ? job.stages.findIndex((s) => s.state === 'active') : -1;
  const next = idx >= 0 ? job!.stages[idx + 1]?.label ?? null : null;

  const complete = useMutation({
    mutationFn: () => post<CompleteResult>(`/jobs/${job!.id}/complete-stage`, { expectedStage: job!.currentStageKey }),
    onSuccess: (r) => {
      setConfirm(false);
      toast.success(r.message);
      refresh();
    },
    onError: (e) => {
      setConfirm(false);
      // Someone else (or a QR scan) already finished this stage: show the new state, no scary error.
      if (e instanceof ApiError && e.code === 'STAGE_ALREADY_COMPLETED') toast(e.message, { icon: 'ℹ️' });
      else toast.error(errorMessage(e));
      refresh();
    },
  });

  const doPrint = () => { if (!printElement('job-card-print', `Job card ${job?.code ?? ''}`)) toast.error('The job card is not ready yet.'); };
  const doPdf = async () => {
    if (!job?.id) return;
    setDownloading(true);
    try {
      await download(`/jobs/${job.id}/card.pdf`, `JobCard_${job.code}.pdf`);
      toast.success('PDF downloaded');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setDownloading(false);
    }
  };

  // ?action=print or ?action=pdf (from the Tasks list) runs once the card is on screen.
  const ran = useRef(false);
  useEffect(() => {
    const action = params.get('action');
    if (!action || !job || ran.current) return;
    ran.current = true;
    router.replace(`/app/tasks/job/${encodeURIComponent(code)}`, { scroll: false });
    const t = setTimeout(() => (action === 'print' ? doPrint() : action === 'pdf' ? void doPdf() : undefined), 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job, params]);

  if (q.isLoading) return <div className="max-w-4xl mx-auto space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-32 rounded-2xl bg-ink-100 animate-pulse" />)}</div>;
  if (q.isError || !job) {
    return (
      <div className="max-w-md mx-auto text-center py-20">
        <p className="text-ink-700 font-bold">{q.error instanceof ApiError && q.error.status === 404 ? 'Job not found' : errorMessage(q.error)}</p>
        <Link href="/app/tasks" className="text-secondary-600 text-sm font-bold mt-3 inline-block">Back to tasks</Link>
      </div>
    );
  }

  const btn = 'inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed';
  return (
    <div className="max-w-4xl mx-auto">
      <button type="button" onClick={() => router.push('/app/tasks')} className="flex items-center gap-2 text-sm font-semibold text-ink-600 hover:text-secondary-700 mb-5"><ArrowLeft size={16} /> Back to tasks</button>

      <div className="rounded-2xl bg-white border border-ink-200/80 shadow-sm overflow-hidden mb-6">
        <div className="bg-ink-900 px-4 sm:px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-secondary-200 uppercase tracking-wide font-bold">Production job card</p>
            <h1 className="text-xl font-bold text-white truncate">{job.garmentName}</h1>
            <p className="text-sm text-secondary-100">
              <span className="font-mono">{job.code}</span>
              {job.customerName && <> · {job.customerName}</>}
              {job.orderId && <> · <Link href={`/app/orders/${job.orderId}`} className="underline underline-offset-2 hover:text-white">Order #{job.orderCode}</Link></>}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={doPrint} className={`${btn} bg-white/10 text-white ring-1 ring-white/20 hover:bg-white/20`}><Printer size={15} /> Print</button>
            <button type="button" onClick={doPdf} disabled={downloading} className={`${btn} bg-success-600/90 text-white hover:bg-success-600`}>{downloading ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />} PDF</button>
            {open && <button type="button" onClick={() => setAssign(true)} className={`${btn} bg-white/10 text-white ring-1 ring-white/20 hover:bg-white/20`}><UserPlus size={15} /> {job.assignmentStatus === 'assigned' ? 'Reassign' : 'Assign'}</button>}
            {open && <button type="button" onClick={() => setConfirm(true)} disabled={complete.isPending} className={`${btn} bg-secondary-500 text-white hover:bg-secondary-400`}><ScanLine size={15} /> Complete stage</button>}
          </div>
        </div>
        <div className="p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {job.lifecycleStatus === 'completed' ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-success-100 text-success-800 font-bold px-2.5 py-1"><CheckCircle2 size={13} /> Workflow completed</span>
            ) : (
              <span className="rounded-full bg-secondary-100 text-secondary-800 font-bold px-2.5 py-1">Active: {job.currentStageLabel}</span>
            )}
            <span className={job.assignmentStatus === 'assigned' ? 'rounded-full bg-primary-100 text-primary-800 font-bold px-2.5 py-1' : 'rounded-full bg-warning-100 text-warning-800 font-bold px-2.5 py-1'}>{job.lifecycleStatus === 'completed' ? 'Finished' : job.assignmentStatus === 'assigned' ? 'Assigned' : 'Unassigned'}</span>
            <span className="text-ink-500">Due {fmtDue(job.estimatedDelivery ?? job.deliveryDate)}</span>
          </div>
          <StageTimeline stages={job.stages} />
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-ink-200 shadow-sm p-3 sm:p-4 overflow-hidden mb-6">
        <div className="flex items-center gap-2 mb-4 text-sm font-bold text-ink-700"><QrCode size={16} className="text-secondary-600" /> Printable job card (one QR for every stage)</div>
        <JobCardView card={job} />
      </div>

      <div className="grid md:grid-cols-2 gap-4 mb-8">
        <div className="rounded-2xl bg-white border border-ink-200 shadow-sm p-4">
          <h2 className="flex items-center gap-2 text-sm font-bold text-ink-800 mb-3"><History size={16} className="text-secondary-600" /> Activity</h2>
          {(job.history ?? []).length === 0 ? <p className="text-sm text-ink-500">Nothing yet.</p> : (
            <ul className="space-y-2.5 max-h-72 overflow-y-auto">
              {job.history!.map((h, i) => (
                <li key={i} className="text-sm">
                  <p className="text-ink-800 font-medium">{h.details ?? h.action}</p>
                  <p className="text-[11px] text-ink-500">{h.actorName ?? 'System'} · {fmtDateTime(h.createdAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="rounded-2xl bg-white border border-ink-200 shadow-sm p-4">
          <h2 className="flex items-center gap-2 text-sm font-bold text-ink-800 mb-3"><ScanLine size={16} className="text-secondary-600" /> Scan log</h2>
          {(job.scans ?? []).length === 0 ? <p className="text-sm text-ink-500">No stage has been completed yet.</p> : (
            <ul className="space-y-2.5 max-h-72 overflow-y-auto">
              {job.scans!.map((s, i) => (
                <li key={i} className="text-sm flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-ink-800 font-medium">{s.action.replace(/^COMPLETED_/, '').replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())} completed</p>
                    <p className="text-[11px] text-ink-500">{s.scannerName ?? 'QR Scanner'} · {fmtDateTime(s.scannedAt)}</p>
                  </div>
                  <span className="shrink-0 text-[10px] font-bold uppercase rounded-full bg-ink-100 text-ink-500 px-2 py-0.5">{s.source === 'qr' ? 'QR scan' : 'Portal'}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <CompleteStageModal
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => complete.mutate()}
        busy={complete.isPending}
        jobName={job.garmentName}
        workCode={job.code}
        stageLabel={job.currentStageLabel}
        nextLabel={next}
      />
      <AssignWorkersModal
        open={assign}
        onClose={() => setAssign(false)}
        job={{ id: job.id!, code: job.code, garmentName: job.garmentName, orderCode: job.orderCode, customerName: job.customerName, dueDate: job.estimatedDelivery ?? job.deliveryDate ?? null, currentStageLabel: job.currentStageLabel, stages: job.stages }}
      />
    </div>
  );
}

export default function JobPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  return (
    <Suspense fallback={null}>
      <JobScreen code={decodeURIComponent(code)} />
    </Suspense>
  );
}
