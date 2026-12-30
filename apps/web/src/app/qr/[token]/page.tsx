'use client';

import { use, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, CheckSquare, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { ApiError, get, post } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { useJobRealtime } from '@/lib/realtime';
import { CompleteStageModal } from '@/components/tasks/complete-stage-modal';
import { JobCardView } from '@/components/tasks/job-card';
import type { JobCardData } from '@/components/tasks/shared';

interface ScanResult { message: string; nextStage: string | null; job: JobCardData }

/** Public page a worker lands on by scanning the job card. No sign-in: the secret token in the link is the key. */
export default function QrPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [confirm, setConfirm] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ['public-qr', token],
    queryFn: () => get<JobCardData>(`/public/qr/${encodeURIComponent(token)}`),
    retry: false,
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  });
  const job = q.data;
  useJobRealtime(token, !!job);
  const finished = job?.lifecycleStatus === 'completed';
  const cancelled = job?.lifecycleStatus === 'cancelled';

  const scan = useMutation({
    // Tell the server which stage this page was showing: a double tap or a stale page then gets a clear "already done" instead of finishing the next stage by mistake.
    mutationFn: (pin: string) => post<ScanResult>(`/public/qr/${encodeURIComponent(token)}/scan`, { expectedStage: job!.currentStageKey, pin: pin || undefined }),
    onSuccess: (r) => {
      setConfirm(false);
      setPinError(null);
      setDone(r.message);
      q.refetch();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'INVALID_PIN') { setPinError(e.message); return; }
      setConfirm(false);
      if (e instanceof ApiError && e.code === 'STAGE_ALREADY_COMPLETED') { toast(e.message, { icon: 'ℹ️' }); q.refetch(); return; }
      toast.error(errorMessage(e));
    },
  });

  if (q.isLoading) return <div className="min-h-screen flex items-center justify-center bg-ink-100"><Loader2 className="h-10 w-10 text-secondary-600 animate-spin" aria-label="Loading" /></div>;
  if (q.isError || !job) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-ink-100 p-4">
        <div className="bg-white p-8 rounded-2xl shadow-xl max-w-md w-full text-center">
          <div className="bg-danger-100 text-danger-600 p-4 rounded-full w-20 h-20 flex items-center justify-center mx-auto mb-4"><AlertCircle size={36} /></div>
          <h1 className="text-2xl font-bold text-ink-800 mb-2">Job not found</h1>
          <p className="text-ink-600">{q.error instanceof ApiError && q.error.status === 429 ? 'Too many tries. Please wait a minute and scan again.' : 'This QR code is not valid. Ask the shop for a fresh job card.'}</p>
        </div>
      </div>
    );
  }

  const idx = job.stages.findIndex((s) => s.state === 'active');
  const next = idx >= 0 ? job.stages[idx + 1]?.label ?? null : null;
  return (
    <div className="min-h-screen bg-ink-100 pb-16 pt-5 px-3 sm:px-4">
      <div className="max-w-2xl mx-auto">
        <div className="bg-white rounded-t-2xl shadow-sm border-b border-ink-100 p-4 flex flex-col sm:flex-row justify-between items-center gap-4">
          <div className="text-center sm:text-left">
            <p className="text-xs font-bold text-ink-500 uppercase tracking-widest">{job.shop.name}</p>
            {finished ? <p className="text-lg font-bold text-success-600">Workflow completed</p> : cancelled ? <p className="text-lg font-bold text-danger-600">Job cancelled</p> : <p className="text-lg font-bold text-secondary-700">Update status</p>}
          </div>
          {!finished && !cancelled && (
            <button
              type="button"
              onClick={() => { setPinError(null); setConfirm(true); }}
              disabled={scan.isPending}
              className="w-full sm:w-auto px-8 py-3 rounded-xl text-white font-bold text-sm shadow-md bg-secondary-600 hover:bg-secondary-700 active:scale-95 disabled:bg-secondary-400 flex justify-center items-center gap-2"
            >
              <CheckSquare size={18} /> Complete {job.currentStageLabel}
            </button>
          )}
        </div>
        {done && (
          <div role="status" className="bg-success-50 border-b border-success-100 px-4 py-3 flex items-start gap-2 text-sm font-semibold text-success-800">
            <CheckCircle2 size={18} className="shrink-0 mt-0.5" /> {done}
          </div>
        )}
        <div className="shadow-2xl rounded-b-2xl overflow-hidden"><JobCardView card={job} showQr={false} /></div>
      </div>
      <CompleteStageModal
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={(pin) => scan.mutate(pin)}
        busy={scan.isPending}
        jobName={job.garmentName}
        workCode={job.code}
        stageLabel={job.currentStageLabel}
        nextLabel={next}
        pinRequired={!!job.shop.scanPinRequired}
        error={pinError}
      />
    </div>
  );
}
