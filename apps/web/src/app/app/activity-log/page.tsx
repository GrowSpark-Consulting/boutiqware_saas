'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronDown, Globe, Loader2, Monitor, RefreshCw, Search, Shield, User, X } from 'lucide-react';
import { get } from '@/lib/api';
import { errorMessage, useDebounced } from '@/lib/hooks';
import { groupByDay } from '@/lib/format';
import { useMe } from '@/lib/queries';
import { TONES } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { btnSecondary, card, inp, selectCls } from '@/lib/styles';
import { Pagination } from '@/components/ui/pagination';
import { actionLabel, actionTone, changes, device, entityHref, entityLabel, type LogEntry, type LogPage } from '@/components/activity/shared';

const PAGE_SIZE = 20;
const FILTERS = ['entityType', 'action', 'userId', 'entityId', 'from', 'to', 'search'] as const;

export default function ActivityLogPage() {
  return <Suspense fallback={<div className="flex justify-center p-16 text-ink-400"><Loader2 className="animate-spin" /></div>}><ActivityLog /></Suspense>;
}

function ActivityLog() {
  const sp = useSearchParams();
  const router = useRouter();
  const { data: me } = useMe();
  const tz = me?.settings?.timezone ?? 'Asia/Kolkata';
  const f = Object.fromEntries(FILTERS.map((k) => [k, sp.get(k) ?? ''])) as Record<(typeof FILTERS)[number], string>;
  const page = Math.max(1, Number(sp.get('page')) || 1);
  const [search, setSearch] = useState(f.search);
  const term = useDebounced(search.trim(), 400);
  const [open, setOpen] = useState<string | null>(null);
  const rangeBad = !!f.from && !!f.to && f.from > f.to;

  const set = (patch: Partial<Record<(typeof FILTERS)[number] | 'page', string>>) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    if (!('page' in patch)) next.delete('page');
    router.replace(`/app/activity-log${next.size ? `?${next}` : ''}`, { scroll: false });
  };
  useEffect(() => { if (term !== f.search) set({ search: term }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [term]);

  const query = { ...f, from: rangeBad ? '' : f.from, to: rangeBad ? '' : f.to, page, pageSize: PAGE_SIZE };
  const q = useQuery({ queryKey: ['audit-logs', query], queryFn: () => get<LogPage>('/audit-logs', query), placeholderData: keepPreviousData });
  const d = q.data;
  const filtered = FILTERS.some((k) => !!f[k]);

  const groups = groupByDay(d?.data ?? [], (e) => e.createdAt, tz);
  const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: tz, hour: '2-digit', minute: '2-digit' });

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl"><Shield className="text-primary-600" size={28} /> Activity Log</h1>
          <p className="mt-1 text-sm text-ink-500">Every change made in your shop: who did it, when, and what changed.</p>
        </div>
        <button type="button" onClick={() => q.refetch()} disabled={q.isFetching} className={btnSecondary}><RefreshCw size={16} className={cn(q.isFetching && 'animate-spin')} /> Refresh</button>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <div className={cn(card, 'p-4')}><p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Today</p><p data-testid="log-today" className="mt-1 text-2xl font-bold text-ink-900">{d ? d.today : '…'}</p><p className="text-xs text-ink-500">changes recorded</p></div>
        <div className={cn(card, 'p-4')}><p className="text-xs font-semibold uppercase tracking-wide text-ink-500">{filtered ? 'Matching' : 'All time'}</p><p data-testid="log-total" className="mt-1 text-2xl font-bold text-ink-900">{d ? d.total.toLocaleString('en-IN') : '…'}</p><p className="text-xs text-ink-500">entries</p></div>
        <div className={cn(card, 'col-span-2 p-4 sm:col-span-1')}><p className="text-xs font-semibold uppercase tracking-wide text-ink-500">People</p><p className="mt-1 text-2xl font-bold text-ink-900">{d ? d.users.length : '…'}</p><p className="text-xs text-ink-500">made changes</p></div>
      </div>

      {/* One filter row for the list below. */}
      <div className={cn(card, 'space-y-3 p-4')}>
        <div className="relative">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <input aria-label="Search activity" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search descriptions, people, order codes…" className={cn(inp, 'pl-9')} />
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <select aria-label="Record type" value={f.entityType} onChange={(e) => set({ entityType: e.target.value, entityId: '' })} className={selectCls}>
            <option value="">All records</option>
            {d?.entityTypes.map((t) => <option key={t.value} value={t.value}>{entityLabel(t.value)} ({t.count})</option>)}
          </select>
          <select aria-label="Action" value={f.action} onChange={(e) => set({ action: e.target.value })} className={selectCls}>
            <option value="">All actions</option>
            {d?.actions.map((a) => <option key={a.value} value={a.value}>{actionLabel(a.value)} ({a.count})</option>)}
          </select>
          <select aria-label="Person" value={f.userId} onChange={(e) => set({ userId: e.target.value })} className={selectCls}>
            <option value="">Everyone</option>
            {d?.users.map((u) => <option key={u.value} value={u.value}>{u.label} ({u.count})</option>)}
          </select>
          <label className="flex items-center gap-2 text-xs font-semibold text-ink-500">From <input type="date" aria-label="From date" value={f.from} onChange={(e) => set({ from: e.target.value })} className={cn(selectCls, 'min-w-0 flex-1')} /></label>
          <label className="flex items-center gap-2 text-xs font-semibold text-ink-500">To <input type="date" aria-label="To date" value={f.to} onChange={(e) => set({ to: e.target.value })} className={cn(selectCls, 'min-w-0 flex-1')} /></label>
        </div>
        {rangeBad && <p role="alert" className="text-xs font-medium text-danger-600">The From date is after the To date.</p>}
        {(filtered || f.entityId) && (
          <div className="flex flex-wrap items-center gap-2">
            {f.entityId && <span data-testid="record-chip" className="rounded-full bg-primary-50 px-2.5 py-1 text-xs font-semibold text-primary-800">History of one {entityLabel(f.entityType || 'record').toLowerCase()}</span>}
            <button type="button" onClick={() => { setSearch(''); router.replace('/app/activity-log', { scroll: false }); }} className="flex items-center gap-1 text-xs font-semibold text-primary-700 hover:underline"><X size={12} /> Clear filters</button>
          </div>
        )}
      </div>

      {q.isError && <div role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm text-danger-800">{errorMessage(q.error)}</div>}

      <div className={cn(card, 'overflow-hidden transition-opacity', q.isPlaceholderData && 'opacity-60')}>
        {q.isLoading ? <div className="flex justify-center p-12 text-ink-400"><Loader2 className="animate-spin" /></div> : !groups.length ? (
          <p className="px-5 py-14 text-center text-sm text-ink-500">{filtered ? 'No activity matches these filters.' : 'No activity yet. Changes appear here as people use the app.'}</p>
        ) : (
          groups.map((g) => (
            <section key={g.key} aria-label={g.title}>
              <h2 className="sticky top-0 z-[1] border-b border-ink-100 bg-ink-50 px-5 py-2 text-xs font-bold uppercase tracking-wide text-ink-500">{g.title}</h2>
              <ul className="divide-y divide-ink-100">
                {g.items.map((e) => {
                  const t = TONES[actionTone(e.action)];
                  const href = entityHref(e.entityType, e.entityId);
                  const isOpen = open === e.id;
                  const ch = isOpen ? changes(e) : [];
                  return (
                    <li key={e.id} data-testid="log-row">
                      <button type="button" onClick={() => setOpen(isOpen ? null : e.id)} aria-expanded={isOpen}
                        className="flex w-full items-start gap-3 px-5 py-3 text-left transition hover:bg-ink-50/70">
                        <span className="w-16 shrink-0 whitespace-nowrap pt-0.5 text-xs font-semibold text-ink-500 tabular-nums">{time(e.createdAt)}</span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full border px-2 py-0.5 text-[11px] font-bold" style={{ background: t.bg, borderColor: t.border, color: t.text }}>{actionLabel(e.action)}</span>
                            <span className="text-xs font-semibold text-ink-500">{entityLabel(e.entityType)}</span>
                          </span>
                          <span data-testid="log-desc" className="mt-1 block text-sm text-ink-800">{e.description || `${actionLabel(e.action)} ${entityLabel(e.entityType).toLowerCase()}`}</span>
                          <span className="mt-0.5 flex items-center gap-1 text-xs text-ink-500"><User size={11} /> {e.userName || 'System'}</span>
                        </span>
                        <ChevronDown size={16} className={cn('mt-1 shrink-0 text-ink-400 transition', isOpen && 'rotate-180')} aria-hidden />
                      </button>
                      {isOpen && (
                        <div data-testid="log-details" className="space-y-3 border-t border-ink-100 bg-ink-50/50 px-5 py-4 sm:pl-24">
                          <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-600">
                            <span>{new Date(e.createdAt).toLocaleString('en-IN', { timeZone: tz, dateStyle: 'medium', timeStyle: 'medium' })}</span>
                            {e.ip && <span className="flex items-center gap-1"><Globe size={12} /> {e.ip}</span>}
                            {device(e.userAgent) && <span className="flex items-center gap-1" title={e.userAgent ?? ''}><Monitor size={12} /> {device(e.userAgent)}</span>}
                            {href && <Link href={href} className="font-semibold text-primary-700 hover:underline">Open {entityLabel(e.entityType).toLowerCase()}</Link>}
                            {e.entityId && <button type="button" onClick={() => set({ entityType: e.entityType, entityId: e.entityId!, action: '', userId: '', search: '' })} className="font-semibold text-primary-700 hover:underline">All changes to this record</button>}
                          </div>
                          {ch.length ? (
                            <div className="overflow-x-auto rounded-lg border border-ink-200 bg-white">
                              <table className="w-full text-xs">
                                <thead className="bg-ink-50 text-left font-semibold text-ink-500">
                                  <tr><th className="px-3 py-2">Field</th>{e.before && <th className="px-3 py-2">{e.after ? 'Before' : 'Removed'}</th>}{e.after && <th className="px-3 py-2">{e.before ? 'After' : 'Saved'}</th>}</tr>
                                </thead>
                                <tbody className="divide-y divide-ink-100">
                                  {ch.map((c) => (
                                    <tr key={c.field} data-testid="change-row">
                                      <td className="whitespace-nowrap px-3 py-1.5 font-semibold text-ink-700">{c.field}</td>
                                      {e.before && <td className="px-3 py-1.5 text-ink-500 [overflow-wrap:anywhere]">{c.before ?? '—'}</td>}
                                      {e.after && <td className="px-3 py-1.5 text-ink-800 [overflow-wrap:anywhere]">{c.after ?? '—'}</td>}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          ) : <p className="text-xs text-ink-500">No field-level details were recorded for this change.</p>}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
        {d && <Pagination page={page} pageSize={PAGE_SIZE} total={d.total} noun="entries" onPage={(p) => set({ page: String(p) })} />}
      </div>
    </div>
  );
}
