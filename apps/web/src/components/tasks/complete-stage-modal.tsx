'use client';

import { useEffect, useState } from 'react';
import { ArrowRight, CheckSquare, Loader2 } from 'lucide-react';
import { Modal } from '@/components/ui/modal';

/**
 * "Complete <stage>?" confirmation. On the public scan page it also asks for the worker PIN when the shop turned that on.
 */
export function CompleteStageModal({
  open,
  onClose,
  onConfirm,
  busy,
  jobName,
  workCode,
  stageLabel,
  nextLabel,
  pinRequired = false,
  error,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: (pin: string) => void;
  busy: boolean;
  jobName: string;
  workCode: string;
  stageLabel: string;
  nextLabel: string | null;
  pinRequired?: boolean;
  error?: string | null;
}) {
  const [pin, setPin] = useState('');
  useEffect(() => { if (!open) setPin(''); }, [open]);
  return (
    <Modal open={open} onClose={() => !busy && onClose()} title={`Complete ${stageLabel} stage?`} icon={<CheckSquare size={18} className="text-secondary-600" />} size="sm">
      <form
        noValidate
        onSubmit={(e) => { e.preventDefault(); if (!busy) onConfirm(pin.trim()); }}
        className="p-5 space-y-4"
      >
        <p className="text-sm text-ink-500">This will mark the stage as done and move the job to the next stage.</p>
        <div className="rounded-xl bg-ink-50 border border-ink-100 p-3.5 space-y-2 text-sm">
          <div className="flex justify-between gap-3"><span className="text-ink-500 font-medium">Job</span><span className="font-semibold text-ink-800 truncate">{jobName}</span></div>
          <div className="flex justify-between gap-3"><span className="text-ink-500 font-medium">Work ID</span><span className="font-mono text-xs text-ink-700">{workCode}</span></div>
          <div className="flex justify-between gap-3 items-center"><span className="text-ink-500 font-medium">Current stage</span><span className="rounded-full bg-secondary-100 text-secondary-700 px-2.5 py-0.5 text-xs font-bold">{stageLabel}</span></div>
          <div className="flex justify-between gap-3 items-center">
            <span className="text-ink-500 font-medium">Next stage</span>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-ink-600">{nextLabel ? <><ArrowRight size={12} className="text-success-500" />{nextLabel}</> : 'None — job will be finished'}</span>
          </div>
        </div>
        {pinRequired && (
          <div>
            <label htmlFor="scan-pin" className="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1.5">Worker PIN</label>
            <input
              id="scan-pin"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              inputMode="numeric"
              autoComplete="off"
              placeholder="4-digit PIN"
              className="w-full px-3 py-3 bg-ink-50 border border-ink-200 rounded-xl text-sm focus:ring-2 focus:ring-secondary-500/20 focus:border-secondary-500 outline-none"
            />
          </div>
        )}
        {error && <p role="alert" className="text-sm font-semibold text-danger-600">{error}</p>}
        <div className="flex gap-3">
          <button type="button" onClick={onClose} disabled={busy} className="flex-1 py-3 rounded-xl border border-ink-200 text-sm font-bold text-ink-600 hover:bg-ink-50 disabled:opacity-50">Cancel</button>
          <button type="submit" disabled={busy || (pinRequired && pin.length < 4)} className="flex-1 py-3 rounded-xl bg-secondary-600 hover:bg-secondary-700 text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50">
            {busy ? <><Loader2 size={16} className="animate-spin" /> Updating…</> : 'Yes, complete'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
