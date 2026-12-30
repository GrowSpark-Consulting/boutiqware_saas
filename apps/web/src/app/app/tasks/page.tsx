'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { BarChart3, Inbox, ScanLine, Search, Sparkles } from 'lucide-react';
import { get } from '@/lib/api';
import { errorMessage, useDebounced } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { AssignWorkersModal, toAssignTarget } from '@/components/tasks/assign-modal';
import { TaskCard } from '@/components/tasks/task-card';
import { DEPARTMENTS, personTypeLabel, type TaskList, type TaskRow } from '@/components/tasks/shared';

const PAGE_SIZE = 10;
type Tab = 'unassigned' | 'assigned' | 'completed';
const TABS: { id: Tab; label: string }[] = [
  { id: 'unassigned', label: 'Unassigned tasks' },
  { id: 'assigned', label: 'Assigned tasks' },
  { id: 'completed', label: 'Completed' },
];

interface WorkloadRow { id: string; name: string; type: string; code: string; active: number; queued: number; completed: number }

function WorkloadModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const q = useQuery({ queryKey: ['workload'], queryFn: () => get<WorkloadRow[]>('/production/workload'), enabled: open });
  const max = Math.max(1, ...(q.data ?? []).map((r) => r.active + r.queued));
  return (
    <Modal open={open} onClose={onClose} title="Employee workload" icon={<BarChart3 size={18} className="text-secondary-600" />} size="lg">
      <div className="p-4 sm:p-5">
        <p className="text-xs text-ink-500 mb-4">Stages each person has right now (active) and coming up (queued).</p>
        {q.isLoading ? (
          <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-14 rounded-xl bg-ink-100 animate-pulse" />)}</div>
        ) : q.isError ? (
          <p className="text-sm text-danger-600">{errorMessage(q.error)}</p>
        ) : (q.data ?? []).length === 0 ? (
          <p className="text-sm text-ink-500 text-center py-8">No staff yet. Add staff from Employee Management.</p>
        ) : (
          <div className="space-y-2.5">
            {q.data!.map((r) => (
              <div key={r.id} className="rounded-xl border border-ink-100 bg-ink-50/60 p-3">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="min-w-0">
                    <p className="font-bold text-ink-800 truncate">{r.name}</p>
                    <p className="text-[11px] text-ink-500">{personTypeLabel(r.type)} · {r.code}</p>
                  </div>
                  <div className="text-right text-[11px] text-ink-500 shrink-0"><span className="font-bold text-ink-800">{r.active}</span> active · <span className="font-bold text-ink-800">{r.queued}</span> queued · {r.completed} done</div>
                </div>
                <div className="h-2 rounded-full bg-ink-200 overflow-hidden flex">
                  <div className="h-full bg-secondary-600" style={{ width: `${(r.active / max) * 100}%` }} />
                  <div className="h-full bg-secondary-300" style={{ width: `${(r.queued / max) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

function TasksScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const tab = (TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'unassigned') as Tab;
  const dept = DEPARTMENTS.some((d) => d.key === params.get('dept')) ? params.get('dept')! : 'all';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const urlSearch = params.get('q') ?? '';

  const [search, setSearch] = useState(urlSearch);
  const term = useDebounced(search.trim(), 400);
  const [assigning, setAssigning] = useState<TaskRow | null>(null);
  const [workload, setWorkload] = useState(false);

  const setParams = (next: Record<string, string | number | null>) => {
    const p = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) {
      if (v === null || v === '' || v === 'all' || (k === 'tab' && v === 'unassigned') || (k === 'page' && Number(v) <= 1)) p.delete(k);
      else p.set(k, String(v));
    }
    const s = p.toString();
    router.replace(s ? `/app/tasks?${s}` : '/app/tasks', { scroll: false });
  };

  // The search box writes to the address after typing stops, so going back from a job card keeps it.
  useEffect(() => {
    if (term !== urlSearch) setParams({ q: term, page: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term]);

  const q = useQuery({
    queryKey: ['tasks', tab, dept, urlSearch, page],
    queryFn: () => get<TaskList>('/jobs', { tab, department: dept === 'all' ? undefined : dept, search: urlSearch || undefined, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });

  const counts = q.data?.counts;
  const rows = q.data?.data ?? [];
  const filtered = !!urlSearch || dept !== 'all';
  const empty = {
    unassigned: ['No unassigned tasks', 'New orders will appear here for worker assignment.'],
    assigned: ['No assigned tasks', 'Assign workers from the Unassigned tab.'],
    completed: ['No completed tasks yet', 'Jobs show up here once every stage is finished.'],
  }[tab];

  return (
    <div className="max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-6">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-primary-50 border border-primary-100 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-primary-700 mb-3"><Sparkles size={14} /> Production</div>
          <h1 className="text-2xl sm:text-3xl font-bold text-ink-900 tracking-tight">Tasks</h1>
          <p className="text-ink-500 mt-1 text-sm sm:text-base max-w-xl">Jobs from real orders: assign workers and follow each stage through the pipeline.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setWorkload(true)} className="px-4 py-2.5 bg-white border border-ink-200 hover:bg-ink-50 rounded-xl text-sm font-bold text-ink-700 flex items-center gap-2 shadow-sm"><BarChart3 size={16} /> Workload</button>
          <button type="button" onClick={() => router.push('/app/tasks/scan')} className="px-4 py-2.5 bg-ink-900 hover:bg-ink-800 rounded-xl text-sm font-bold text-white flex items-center gap-2 shadow-sm"><ScanLine size={16} /> Scan</button>
        </div>
      </div>

      <div className="flex justify-center mb-5">
        <div className="inline-flex p-1 rounded-2xl bg-white/90 border border-ink-200/80 shadow-sm max-w-full overflow-x-auto" role="tablist" aria-label="Task view">
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setParams({ tab: id, page: null })}
              className={cn('px-3 sm:px-4 py-2.5 rounded-xl text-sm font-bold whitespace-nowrap transition-all', tab === id ? 'bg-primary-600 text-white shadow-sm' : 'text-ink-500 hover:text-ink-800')}
            >
              {label}
              {counts && <span className={cn('ml-2 text-[11px] px-1.5 py-0.5 rounded-full', tab === id ? 'bg-white/20' : 'bg-ink-100 text-ink-500')}>{counts[id]}</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-2 mb-3 -mx-1 px-1" role="tablist" aria-label="Department">
        {DEPARTMENTS.map((d) => (
          <button
            key={d.key}
            type="button"
            role="tab"
            aria-selected={dept === d.key}
            onClick={() => setParams({ dept: d.key, page: null })}
            className={cn('shrink-0 px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wide border transition-all', dept === d.key ? 'bg-ink-900 text-white border-ink-900 shadow-lg' : 'bg-white text-ink-500 border-ink-200 hover:border-primary-300 hover:text-primary-700')}
          >
            {d.label}
          </button>
        ))}
      </div>

      <div className="relative mb-5">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search tasks"
          placeholder="Search by order, garment, customer or worker..."
          className="w-full pl-10 pr-3 py-3 rounded-2xl border border-ink-200/80 bg-white shadow-sm text-sm focus:ring-2 focus:ring-primary-500/25 focus:border-primary-400 outline-none"
        />
      </div>

      {q.isLoading ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-28 rounded-2xl bg-ink-100 animate-pulse" />)}</div>
      ) : q.isError ? (
        <p className="text-sm text-danger-600">{errorMessage(q.error)}</p>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-ink-300 bg-white/60 py-14 text-center">
          <Inbox size={40} strokeWidth={1.4} className="mx-auto text-ink-300 mb-3" />
          <p className="text-sm font-semibold text-ink-700">{filtered ? 'No tasks match' : empty[0]}</p>
          <p className="text-xs text-ink-500 mt-1">{filtered ? 'Try a different search or department.' : empty[1]}</p>
        </div>
      ) : (
        <div className={cn('transition-opacity', q.isPlaceholderData && 'opacity-60')}>
          <div className="space-y-3">{rows.map((j) => <TaskCard key={j.id} job={j} mode={tab} onAssign={setAssigning} />)}</div>
          <div className="mt-4 bg-white rounded-2xl border border-ink-100 shadow-sm overflow-hidden empty:hidden">
            <Pagination page={q.data?.page ?? 1} pageSize={PAGE_SIZE} total={q.data?.total ?? 0} noun="tasks" onPage={(p) => setParams({ page: p })} />
          </div>
        </div>
      )}

      <AssignWorkersModal
        open={!!assigning}
        onClose={() => setAssigning(null)}
        job={assigning && toAssignTarget(assigning)}
      />
      <WorkloadModal open={workload} onClose={() => setWorkload(false)} />
    </div>
  );
}

export default function TasksPage() {
  return (
    <Suspense fallback={<div className="max-w-7xl mx-auto space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-28 rounded-2xl bg-ink-100 animate-pulse" />)}</div>}>
      <TasksScreen />
    </Suspense>
  );
}
