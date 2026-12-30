'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Loader2, Search, UserPlus } from 'lucide-react';
import toast from 'react-hot-toast';
import { get, put } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { Modal } from '@/components/ui/modal';
import { cn } from '@/lib/utils';
import { fmtDue, personTypeLabel, suggestedTypes, useRefreshJobs, type JobStage, type TaskRow } from './shared';

interface PersonOption { id: string; name: string; code: string; type: string; isAvailable: boolean; pending: number; completed: number }

export interface AssignTarget {
  id: string;
  code: string;
  garmentName: string;
  orderCode: string;
  customerName?: string;
  dueDate: string | null;
  currentStageLabel: string;
  stages: JobStage[];
}

export const toAssignTarget = (j: TaskRow): AssignTarget => ({
  id: j.id,
  code: j.code,
  garmentName: j.garmentName,
  orderCode: j.orderCode,
  customerName: j.customerName,
  dueDate: j.estimatedDelivery ?? j.deliveryDate,
  currentStageLabel: j.currentStageLabel,
  stages: j.stages,
});

/** One dropdown per stage, all saved together. Finished stages are shown but cannot change. */
export function AssignWorkersModal({ job, open, onClose, onSaved }: { job: AssignTarget | null; open: boolean; onClose: () => void; onSaved?: () => void }) {
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const refresh = useRefreshJobs();
  const people = useQuery({ queryKey: ['people', 'options'], queryFn: () => get<PersonOption[]>('/people/options'), enabled: open, staleTime: 30_000 });

  useEffect(() => {
    if (!open || !job) return;
    setPicked(Object.fromEntries(job.stages.filter((s) => s.state !== 'completed').map((s) => [s.stageKey, s.personId ?? ''])));
    setSearch('');
  }, [open, job]);

  const save = useMutation({
    mutationFn: () =>
      put(`/jobs/${job!.id}/assignments`, {
        assignments: job!.stages.filter((s) => s.state !== 'completed').map((s) => ({ stageKey: s.stageKey, personId: picked[s.stageKey] || null })),
      }),
    onSuccess: () => {
      toast.success('Workers saved');
      refresh();
      onSaved?.();
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const term = search.trim().toLowerCase();
  const list = useMemo(() => (people.data ?? []).filter((p) => !term || `${p.name} ${p.code} ${personTypeLabel(p.type)}`.toLowerCase().includes(term)), [people.data, term]);
  if (!job) return null;
  const open_ = job.stages.filter((s) => s.state !== 'completed');
  const optionLabel = (p: PersonOption) => `${p.name} · ${personTypeLabel(p.type)}${p.pending ? ` · ${p.pending} pending` : ''}${p.isAvailable ? '' : ' · on leave'}`;

  return (
    <Modal open={open} onClose={() => !save.isPending && onClose()} title="Assign workers" icon={<UserPlus size={18} className="text-secondary-600" />} size="md">
      <div className="p-4 sm:p-5 space-y-4">
        <div className="rounded-xl bg-secondary-50 border border-secondary-100 p-3 text-sm grid grid-cols-2 gap-2">
          <div><p className="text-[10px] font-bold text-secondary-500 uppercase">Order</p><p className="font-mono font-bold text-secondary-900">#{job.orderCode}</p></div>
          <div><p className="text-[10px] font-bold text-secondary-500 uppercase">Garment</p><p className="font-semibold text-ink-800 truncate">{job.garmentName}</p></div>
          <div><p className="text-[10px] font-bold text-secondary-500 uppercase">Stage now</p><p className="font-semibold">{job.currentStageLabel}</p></div>
          <div><p className="text-[10px] font-bold text-secondary-500 uppercase">Due</p><p className="font-semibold">{fmtDue(job.dueDate)}</p></div>
        </div>

        <div>
          <label htmlFor="assign-search" className="block text-xs font-bold text-ink-500 uppercase tracking-wide mb-1.5">Search staff</label>
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
            <input id="assign-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Type a name or role..." className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-ink-200 text-sm focus:ring-2 focus:ring-secondary-500/20 focus:border-secondary-500 outline-none" />
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-bold text-ink-500 uppercase tracking-wide">Workflow stage assignments</p>
          {people.isError && <p className="text-sm text-danger-600">{errorMessage(people.error)}</p>}
          {job.stages.map((s, i) => {
            const done = s.state === 'completed';
            const want = suggestedTypes(s.stageKey);
            const first = list.filter((p) => want.includes(p.type));
            const rest = list.filter((p) => !want.includes(p.type));
            const current = picked[s.stageKey] ?? '';
            // Keep the saved person selectable even when the search hides them.
            const missing = current && !list.some((p) => p.id === current) ? (people.data ?? []).find((p) => p.id === current) : null;
            return (
              <div key={`${s.stageKey}-${i}`} className="rounded-xl border border-ink-200 bg-white p-3">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <p className="text-xs font-bold text-ink-800 truncate">{s.label}</p>
                  <span className={cn('text-[10px] font-extrabold px-2 py-0.5 rounded-full border capitalize', s.state === 'completed' ? 'bg-success-50 text-success-700 border-success-200' : s.state === 'active' ? 'bg-secondary-50 text-secondary-700 border-secondary-200' : 'bg-ink-50 text-ink-500 border-ink-200')}>{s.state}</span>
                </div>
                {done ? (
                  <p className="text-sm text-ink-500">Done by <span className="font-semibold text-ink-700">{s.completedByName ?? s.personName ?? 'QR Scanner'}</span></p>
                ) : (
                  <select
                    aria-label={`Worker for ${s.label}`}
                    value={current}
                    onChange={(e) => setPicked((p) => ({ ...p, [s.stageKey]: e.target.value }))}
                    className="w-full rounded-xl border border-ink-200 px-3 py-2.5 text-sm bg-white focus:ring-2 focus:ring-secondary-500/20 focus:border-secondary-500 outline-none"
                  >
                    <option value="">{people.isLoading ? 'Loading staff...' : 'Unassigned'}</option>
                    {missing && <option value={missing.id}>{optionLabel(missing)}</option>}
                    {first.length > 0 && <optgroup label="Suggested">{first.map((p) => <option key={p.id} value={p.id}>{optionLabel(p)}</option>)}</optgroup>}
                    {rest.length > 0 && <optgroup label={first.length ? 'Other staff' : 'Staff'}>{rest.map((p) => <option key={p.id} value={p.id}>{optionLabel(p)}</option>)}</optgroup>}
                  </select>
                )}
              </div>
            );
          })}
          {open_.length === 0 && <p className="text-sm text-ink-500">Every stage is finished — nothing left to assign.</p>}
        </div>

        <div className="flex gap-3 pt-1">
          <button type="button" onClick={onClose} disabled={save.isPending} className="flex-1 py-3 rounded-xl border border-ink-200 text-sm font-semibold text-ink-600 hover:bg-ink-50 disabled:opacity-50">Cancel</button>
          <button type="button" onClick={() => save.mutate()} disabled={save.isPending || open_.length === 0} className="flex-1 py-3 rounded-xl bg-secondary-600 hover:bg-secondary-700 text-sm font-bold text-white flex items-center justify-center gap-2 disabled:opacity-50">
            {save.isPending ? <><Loader2 size={16} className="animate-spin" /> Saving...</> : 'Assign'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
