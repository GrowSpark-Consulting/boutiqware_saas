'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, CalendarClock, CalendarDays, CheckCircle2, Factory, Flame, Inbox, Layers, Plus, RefreshCw, Search, Target, UserX, Users, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { ApiError, get, post } from '@/lib/api';
import { errorMessage, useDebounced } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Pagination } from '@/components/ui/pagination';
import { AssignWorkersModal, toAssignTarget } from '@/components/tasks/assign-modal';
import { CompleteStageModal } from '@/components/tasks/complete-stage-modal';
import { personTypeLabel, useRefreshJobs, type TaskList, type TaskRow } from '@/components/tasks/shared';
import { QueueRow } from '@/components/production/queue-row';

const PAGE_SIZE = 10;

interface DeskRow {
  id: string; code: string; currentStageKey: string | null; currentStageLabel: string; dueDate: string | null; orderCode: string; orderId: string;
  garmentName: string; priority: string; customerName: string; personName: string | null;
}
interface Desk {
  summary: { openJobs: number; unassigned: number; overdue: number; dueToday: number; dueTomorrow: number; highPriority: number; stagesCompletedToday: number; jobsCompletedToday: number; newJobsToday: number };
  todayDue: DeskRow[];
  tomorrowDue: DeskRow[];
  byStage: { stageKey: string; label: string; jobs: number; unassigned: number }[];
  availableStaff: { id: string; name: string; code: string; type: string; isAvailable: boolean; activeNow: number; queued: number }[];
  performance: { id: string; name: string; type: string; completed30d: number; completedToday: number; pending: number }[];
}

type View = 'all' | 'unassigned' | 'overdue' | 'today' | 'tomorrow' | 'high';
const VIEWS: { id: View; label: string }[] = [
  { id: 'all', label: 'All open' },
  { id: 'unassigned', label: 'Need a worker' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'today', label: 'Due today' },
  { id: 'tomorrow', label: 'Due tomorrow' },
  { id: 'high', label: 'High priority' },
];
const VIEW_QUERY: Record<View, Record<string, string>> = {
  all: { tab: 'open' },
  unassigned: { tab: 'unassigned' },
  overdue: { tab: 'open', due: 'overdue' },
  today: { tab: 'open', due: 'today' },
  tomorrow: { tab: 'open', due: 'tomorrow' },
  high: { tab: 'open', priority: 'high' },
};

function Kpi({ icon, label, value, sub, tone, active, onClick }: { icon: React.ReactNode; label: string; value: number | string; sub: string; tone: string; active?: boolean; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      aria-pressed={onClick ? !!active : undefined}
      className={cn('text-left bg-white rounded-2xl border p-4 shadow-sm border-l-4 transition-all', onClick && 'hover:shadow-md cursor-pointer', active ? 'ring-2 ring-secondary-400 border-secondary-200' : 'border-ink-100', tone)}
    >
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-500">{icon}{label}</div>
      <p className="text-2xl font-bold text-ink-900 mt-1.5">{value}</p>
      <p className="text-xs text-ink-500 mt-0.5">{sub}</p>
    </Tag>
  );
}

function DuePanel({ title, subtitle, rows, tone, empty }: { title: string; subtitle: string; rows: DeskRow[]; tone: 'red' | 'blue'; empty: string }) {
  const t = tone === 'red' ? { box: 'bg-danger-50/60 border-danger-200', icon: 'bg-danger-600', sub: 'text-danger-700' } : { box: 'bg-primary-50/70 border-primary-200', icon: 'bg-primary-700', sub: 'text-primary-700' };
  return (
    <section className={cn('rounded-2xl border p-4 sm:p-5', t.box)} aria-label={title}>
      <div className="flex items-center gap-3 mb-3">
        <span className={cn('p-2.5 rounded-xl text-white shadow', t.icon)}>{tone === 'red' ? <Target size={20} /> : <CalendarDays size={20} />}</span>
        <div>
          <h3 className="text-base font-bold text-ink-800">{title}</h3>
          <p className={cn('text-xs font-semibold', t.sub)}>{subtitle}</p>
        </div>
      </div>
      <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
        {rows.length === 0 ? (
          <p className="text-sm text-ink-500 py-6 text-center">{empty}</p>
        ) : rows.map((r) => (
          <Link key={r.id} href={`/app/tasks/job/${encodeURIComponent(r.code)}`} className="block bg-white/90 hover:bg-white rounded-xl border border-white p-3 shadow-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-bold text-ink-900 truncate text-sm">{r.garmentName}</p>
                <p className="text-xs text-ink-500 truncate">{r.customerName} · <span className="font-mono">{r.code}</span></p>
              </div>
              {r.priority === 'high' && <span className="shrink-0 text-[10px] font-bold text-danger-700 bg-danger-50 ring-1 ring-danger-100 px-2 py-0.5 rounded-full">High</span>}
            </div>
            <div className="flex items-center justify-between gap-2 mt-1.5 text-xs">
              <span className="font-semibold text-secondary-700">{r.currentStageLabel}</span>
              <span className={r.personName ? 'text-ink-600' : 'text-warning-700 font-bold'}>{r.personName ?? 'Unassigned'}</span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

function ProductionScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const view = (VIEWS.some((v) => v.id === params.get('view')) ? params.get('view') : 'all') as View;
  const stage = params.get('stage') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const urlSearch = params.get('q') ?? '';
  const [search, setSearch] = useState(urlSearch);
  const term = useDebounced(search.trim(), 400);
  const [assigning, setAssigning] = useState<TaskRow | null>(null);
  const [completing, setCompleting] = useState<TaskRow | null>(null);
  const refresh = useRefreshJobs();

  const setParams = (next: Record<string, string | number | null>) => {
    const p = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) {
      if (v === null || v === '' || (k === 'view' && v === 'all') || (k === 'page' && Number(v) <= 1)) p.delete(k);
      else p.set(k, String(v));
    }
    const s = p.toString();
    router.replace(s ? `/app/production?${s}` : '/app/production', { scroll: false });
  };
  useEffect(() => {
    if (term !== urlSearch) setParams({ q: term, page: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term]);

  const desk = useQuery({ queryKey: ['production', 'desk'], queryFn: () => get<Desk>('/production/desk'), refetchInterval: 30_000 });
  const queue = useQuery({
    queryKey: ['production', 'queue', view, stage, urlSearch, page],
    queryFn: () => get<TaskList>('/jobs', { ...VIEW_QUERY[view], stage: stage || undefined, search: urlSearch || undefined, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });

  const complete = useMutation({
    mutationFn: (j: TaskRow) => post<{ message: string }>(`/jobs/${j.id}/complete-stage`, { expectedStage: j.currentStageKey }),
    onSuccess: (r) => { setCompleting(null); toast.success(r.message); refresh(); },
    onError: (e) => {
      setCompleting(null);
      if (e instanceof ApiError && e.code === 'STAGE_ALREADY_COMPLETED') toast(e.message, { icon: 'ℹ️' });
      else toast.error(errorMessage(e));
      refresh();
    },
  });

  const s = desk.data?.summary;
  const rows = queue.data?.data ?? [];
  const maxStage = Math.max(1, ...(desk.data?.byStage ?? []).map((b) => b.jobs));
  const filtered = view !== 'all' || !!stage || !!urlSearch;
  const nextOf = (j: TaskRow) => { const i = j.stages.findIndex((x) => x.state === 'active'); return i >= 0 ? j.stages[i + 1]?.label ?? null : null; };
  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="bg-white p-4 sm:p-6 rounded-2xl shadow-sm border border-ink-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-secondary-50 text-secondary-600 rounded-xl"><Factory size={22} /></div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-ink-800 tracking-tight">Production Desk</h1>
            <p className="text-xs sm:text-sm text-ink-500 flex flex-wrap items-center gap-2">Where every garment stands, who has it and what is due. <span className="px-2 py-0.5 bg-success-100 text-success-700 text-xs rounded-full font-semibold">{today}</span></p>
          </div>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => { desk.refetch(); queue.refetch(); }} className="px-4 py-2.5 bg-ink-100 hover:bg-ink-200 rounded-xl text-sm font-bold text-ink-700 flex items-center gap-2"><RefreshCw size={16} className={desk.isFetching || queue.isFetching ? 'animate-spin' : ''} /> Refresh</button>
          <Link href="/app/tasks" className="px-4 py-2.5 bg-secondary-600 hover:bg-secondary-700 text-white rounded-xl text-sm font-bold flex items-center gap-2 shadow-lg"><Layers size={16} /> Tasks</Link>
        </div>
      </div>

      {desk.isError ? <p className="text-sm text-danger-600">{errorMessage(desk.error)}</p> : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          <Kpi icon={<Layers size={13} />} label="Open jobs" value={s?.openJobs ?? '-'} sub="In production now" tone="border-l-secondary-500" active={view === 'all'} onClick={() => setParams({ view: null, page: null })} />
          <Kpi icon={<UserX size={13} />} label="Need a worker" value={s?.unassigned ?? '-'} sub="Active stage unassigned" tone="border-l-warning-500" active={view === 'unassigned'} onClick={() => setParams({ view: 'unassigned', page: null })} />
          <Kpi icon={<AlertTriangle size={13} />} label="Overdue" value={s?.overdue ?? '-'} sub="Past delivery date" tone="border-l-danger-600" active={view === 'overdue'} onClick={() => setParams({ view: 'overdue', page: null })} />
          <Kpi icon={<CalendarClock size={13} />} label="Due today" value={s?.dueToday ?? '-'} sub="Finish today" tone="border-l-warning-500" active={view === 'today'} onClick={() => setParams({ view: 'today', page: null })} />
          <Kpi icon={<CalendarDays size={13} />} label="Due tomorrow" value={s?.dueTomorrow ?? '-'} sub="Prepare today" tone="border-l-primary-500" active={view === 'tomorrow'} onClick={() => setParams({ view: 'tomorrow', page: null })} />
          <Kpi icon={<Flame size={13} />} label="High priority" value={s?.highPriority ?? '-'} sub="Marked urgent" tone="border-l-danger-500" active={view === 'high'} onClick={() => setParams({ view: 'high', page: null })} />
        </div>
      )}

      <div className="grid grid-cols-3 gap-3">
        {[
          { label: 'New jobs today', v: s?.newJobsToday, icon: <Plus size={14} /> },
          { label: 'Stages finished today', v: s?.stagesCompletedToday, icon: <CheckCircle2 size={14} /> },
          { label: 'Jobs finished today', v: s?.jobsCompletedToday, icon: <CheckCircle2 size={14} /> },
        ].map((m) => (
          <div key={m.label} className="bg-white rounded-xl border border-ink-100 shadow-sm px-3 py-2.5 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[11px] sm:text-xs font-bold text-ink-500">{m.icon}{m.label}</span>
            <span className="text-lg font-bold text-ink-800">{m.v ?? '-'}</span>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        <DuePanel title="Today's deadline" subtitle={`${s?.dueToday ?? 0} ${s?.dueToday === 1 ? 'job' : 'jobs'} due today`} rows={desk.data?.todayDue ?? []} tone="red" empty="Nothing is due today." />
        <DuePanel title="Tomorrow's preparation" subtitle={`${s?.dueTomorrow ?? 0} ${s?.dueTomorrow === 1 ? 'job' : 'jobs'} due tomorrow`} rows={desk.data?.tomorrowDue ?? []} tone="blue" empty="Nothing is due tomorrow." />
      </div>

      <section className="bg-white rounded-2xl shadow-sm border border-ink-100 p-4 sm:p-6" aria-label="Production status overview">
        <h2 className="text-base font-bold text-ink-800 mb-1">Production status overview</h2>
        <p className="text-xs text-ink-500 mb-4">Open jobs by the stage they are at now. Click a stage to filter the queue.</p>
        {(desk.data?.byStage ?? []).length === 0 ? <p className="text-sm text-ink-500">No open jobs.</p> : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3">
            {desk.data!.byStage.map((b) => (
              <button key={b.stageKey} type="button" onClick={() => setParams({ stage: stage === b.stageKey ? null : b.stageKey, page: null })} aria-pressed={stage === b.stageKey} className={cn('text-left rounded-lg p-2 -m-2 transition-colors', stage === b.stageKey ? 'bg-secondary-50 ring-1 ring-secondary-200' : 'hover:bg-ink-50')}>
                <div className="flex justify-between text-sm mb-1"><span className="font-semibold text-ink-700">{b.label}</span><span className="font-bold text-ink-800">{b.jobs}{b.unassigned > 0 && <span className="ml-1.5 text-[11px] font-bold text-warning-700">({b.unassigned} unassigned)</span>}</span></div>
                <div className="h-2 rounded-full bg-ink-200 overflow-hidden"><div className="h-full rounded-full bg-secondary-500" style={{ width: `${(b.jobs / maxStage) * 100}%` }} /></div>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="bg-white rounded-2xl shadow-sm border border-ink-100 p-4 sm:p-6" aria-label="Work queue">
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <h2 className="text-lg font-bold text-ink-800 flex items-center gap-2"><Layers size={18} className="text-secondary-600" /> Work queue</h2>
          <span className="px-2 py-0.5 bg-secondary-100 text-secondary-800 text-xs rounded-full font-bold">{queue.data?.total ?? 0} {queue.data?.total === 1 ? 'job' : 'jobs'}</span>
          {stage && (
            <button type="button" onClick={() => setParams({ stage: null, page: null })} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-secondary-600 text-white text-xs font-bold">
              Stage: {desk.data?.byStage.find((b) => b.stageKey === stage)?.label ?? stage} <X size={12} />
            </button>
          )}
        </div>
        <div className="flex flex-col lg:flex-row gap-3 mb-4">
          <div className="flex bg-ink-100 rounded-xl p-1 overflow-x-auto max-w-full" role="tablist" aria-label="Queue view">
            {VIEWS.map((v) => (
              <button key={v.id} type="button" role="tab" aria-selected={view === v.id} onClick={() => setParams({ view: v.id, page: null })} className={cn('px-3 py-2 text-xs font-bold rounded-lg whitespace-nowrap transition', view === v.id ? 'bg-secondary-600 text-white shadow' : 'text-ink-600 hover:bg-ink-200')}>{v.label}</button>
            ))}
          </div>
          <div className="relative flex-1 min-w-0">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search the queue" placeholder="Search by Work ID, order, garment, customer or worker..." className="w-full pl-9 pr-3 py-2.5 border border-ink-200 bg-ink-50 rounded-xl text-sm focus:ring-2 focus:ring-secondary-500/20 focus:border-secondary-500 outline-none" />
          </div>
        </div>

        {queue.isLoading ? (
          <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-24 rounded-xl bg-ink-100 animate-pulse" />)}</div>
        ) : queue.isError ? (
          <p className="text-sm text-danger-600">{errorMessage(queue.error)}</p>
        ) : rows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-ink-300 py-12 text-center">
            <Inbox size={40} strokeWidth={1.4} className="mx-auto text-ink-300 mb-3" />
            <p className="text-sm font-semibold text-ink-700">{filtered ? 'No jobs match' : 'No jobs in production'}</p>
            <p className="text-xs text-ink-500 mt-1">{filtered ? 'Try another view, stage or search.' : 'New orders show up here as soon as they are created.'}</p>
          </div>
        ) : (
          <div className={cn('transition-opacity', queue.isPlaceholderData && 'opacity-60')}>
            <div className="space-y-3">{rows.map((j) => <QueueRow key={j.id} job={j} onAssign={setAssigning} onComplete={setCompleting} />)}</div>
            <div className="mt-3 border-t border-ink-100 empty:hidden"><Pagination page={queue.data?.page ?? 1} pageSize={PAGE_SIZE} total={queue.data?.total ?? 0} noun="jobs" onPage={(p) => setParams({ page: p })} /></div>
          </div>
        )}
      </section>

      <div className="grid lg:grid-cols-2 gap-5">
        <section className="bg-white rounded-2xl shadow-sm border border-ink-100 p-4 sm:p-6" aria-label="Staff availability">
          <h2 className="text-base font-bold text-ink-800 mb-1 flex items-center gap-2"><Users size={16} className="text-secondary-600" /> Staff availability</h2>
          <p className="text-xs text-ink-500 mb-4">Least busy first: a good place to look when you assign.</p>
          {(desk.data?.availableStaff ?? []).length === 0 ? <p className="text-sm text-ink-500">No production staff yet.</p> : (
            <ul className="divide-y divide-ink-100 max-h-80 overflow-y-auto">
              {desk.data!.availableStaff.map((p) => (
                <li key={p.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0"><p className="font-bold text-ink-800 truncate text-sm">{p.name}</p><p className="text-[11px] text-ink-500">{personTypeLabel(p.type)} · {p.code}</p></div>
                  <div className="text-right shrink-0">
                    {!p.isAvailable ? <span className="text-[10px] font-bold uppercase rounded-full bg-ink-100 text-ink-500 px-2 py-0.5">On leave</span>
                      : p.activeNow === 0 ? <span className="text-[10px] font-bold uppercase rounded-full bg-success-50 text-success-700 ring-1 ring-success-100 px-2 py-0.5">Free</span>
                        : <span className="text-[10px] font-bold uppercase rounded-full bg-warning-50 text-warning-800 ring-1 ring-warning-100 px-2 py-0.5">{p.activeNow} active</span>}
                    <p className="text-[11px] text-ink-500 mt-0.5">{p.queued} queued</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="bg-white rounded-2xl shadow-sm border border-ink-100 p-4 sm:p-6" aria-label="Staff performance">
          <h2 className="text-base font-bold text-ink-800 mb-1">Staff performance</h2>
          <p className="text-xs text-ink-500 mb-4">Stages finished, last 30 days.</p>
          {(desk.data?.performance ?? []).length === 0 ? <p className="text-sm text-ink-500">No finished stages yet.</p> : (
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-[11px] font-semibold text-ink-500"><th className="py-2 pr-3">Name</th><th className="py-2 px-2 text-right">Today</th><th className="py-2 px-2 text-right">30 days</th><th className="py-2 pl-2 text-right">Pending</th></tr></thead>
                <tbody className="divide-y divide-ink-100">
                  {desk.data!.performance.map((p) => (
                    <tr key={p.id}><td className="py-2 pr-3"><p className="font-bold text-ink-800 truncate max-w-[10rem]">{p.name}</p><p className="text-[11px] text-ink-500">{personTypeLabel(p.type)}</p></td><td className="py-2 px-2 text-right font-semibold">{p.completedToday}</td><td className="py-2 px-2 text-right font-bold text-ink-900">{p.completed30d}</td><td className="py-2 pl-2 text-right text-ink-500">{p.pending}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <AssignWorkersModal open={!!assigning} onClose={() => setAssigning(null)} job={assigning && toAssignTarget(assigning)} />
      {completing && (
        <CompleteStageModal
          open
          onClose={() => !complete.isPending && setCompleting(null)}
          onConfirm={() => complete.mutate(completing)}
          busy={complete.isPending}
          jobName={completing.garmentName}
          workCode={completing.code}
          stageLabel={completing.currentStageLabel}
          nextLabel={nextOf(completing)}
        />
      )}
    </div>
  );
}

export default function ProductionPage() {
  return (
    <Suspense fallback={<div className="max-w-7xl mx-auto space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-28 rounded-2xl bg-ink-100 animate-pulse" />)}</div>}>
      <ProductionScreen />
    </Suspense>
  );
}
