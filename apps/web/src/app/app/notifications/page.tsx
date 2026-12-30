'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellOff, Check, CheckCheck, Inbox, ListChecks, Loader2, Mail, MailOpen, RefreshCw, Search, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { del, get, patch, post } from '@/lib/api';
import { errorMessage, useDebounced } from '@/lib/hooks';
import { groupByDay } from '@/lib/format';
import { useMe } from '@/lib/queries';
import { TONES } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { btnDanger, btnPrimary, btnSecondary, card, iconBtn, inp, selectCls } from '@/lib/styles';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { notificationTarget, typeMeta, when, type NotificationPage, type NotificationRow } from '@/components/notifications/shared';

const PAGE_SIZE = 20;
const STATES = [['all', 'All'], ['unread', 'Unread'], ['read', 'Read']] as const;
type State = (typeof STATES)[number][0];
type Confirm = { kind: 'delete'; ids: string[]; what: string } | { kind: 'readAll'; count: number };

export default function NotificationsPage() {
  return <Suspense fallback={<div className="flex justify-center p-16 text-ink-400"><Loader2 className="animate-spin" /></div>}><Notifications /></Suspense>;
}

function Notifications() {
  const sp = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const tz = me?.settings?.timezone ?? 'Asia/Kolkata';
  const status: State = sp.get('status') === 'unread' || sp.get('status') === 'read' ? (sp.get('status') as State) : 'all';
  const type = sp.get('type') ?? '';
  const urlSearch = sp.get('search') ?? '';
  const page = Math.max(1, Number(sp.get('page')) || 1);
  const [search, setSearch] = useState(urlSearch);
  const term = useDebounced(search.trim(), 400);
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<Confirm | null>(null);

  const set = (p: Partial<Record<'status' | 'type' | 'search' | 'page', string>>) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(p)) (v && !(k === 'status' && v === 'all') ? next.set(k, v) : next.delete(k));
    if (!('page' in p)) next.delete('page');
    router.replace(`/app/notifications${next.size ? `?${next}` : ''}`, { scroll: false });
  };
  useEffect(() => { if (term !== urlSearch) set({ search: term }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [term]);

  const query = { status: status === 'all' ? undefined : status, type: type || undefined, search: urlSearch || undefined, page, pageSize: PAGE_SIZE };
  const q = useQuery({ queryKey: ['notifications', 'list', query], queryFn: () => get<NotificationPage>('/notifications', query), placeholderData: keepPreviousData });
  const d = q.data;
  const filtered = status !== 'all' || !!type || !!urlSearch;
  const unread = d?.counts.unread ?? 0;

  // A page emptied by deleting or reading its last rows steps back one page.
  useEffect(() => { if (d && !d.data.length && page > 1 && !q.isPlaceholderData) set({ page: String(page - 1) }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [d, page]);
  // Selection only covers rows on screen.
  useEffect(() => { setPicked((s) => (s.size ? new Set([...s].filter((id) => d?.data.some((n) => n.id === id))) : s)); }, [d]);

  const refresh = () => qc.invalidateQueries({ queryKey: ['notifications'] });
  const act = useMutation({
    mutationFn: ({ ids, action }: { ids: string[]; action: 'read' | 'delete' }) =>
      ids.length === 1 ? (action === 'delete' ? del(`/notifications/${ids[0]}`) : patch(`/notifications/${ids[0]}/read`)) : post('/notifications/bulk', { ids, action }),
    onSuccess: (_r, v) => {
      if (v.action === 'delete') toast.success(v.ids.length === 1 ? 'Notification deleted' : `${v.ids.length} notifications deleted`);
      else if (v.ids.length > 1) toast.success(`${v.ids.length} marked as read`);
      setPicked(new Set());
      setConfirm(null);
      void refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const readAll = useMutation({
    mutationFn: () => patch<{ updated: number }>('/notifications/read-all'),
    onSuccess: (r) => { toast.success(r.updated === 1 ? '1 notification marked as read' : `${r.updated} notifications marked as read`); setConfirm(null); void refresh(); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const open = (n: NotificationRow) => {
    const t = notificationTarget(n);
    if (!n.readAt) act.mutate({ ids: [n.id], action: 'read' });
    if (t) router.push(t.href);
  };
  const toggle = (id: string) => setPicked((s) => { const x = new Set(s); if (x.has(id)) x.delete(id); else x.add(id); return x; });
  const rows = d?.data ?? [];
  const allPicked = rows.length > 0 && rows.every((n) => picked.has(n.id));
  const pickedUnread = rows.filter((n) => picked.has(n.id) && !n.readAt).length;
  const groups = groupByDay(rows, (n) => n.createdAt, tz);

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl"><Bell className="text-primary-600" size={28} /> Notifications</h1>
          <p className="mt-1 text-sm text-ink-500">New orders, payments, finished stages, overdue orders and payroll reminders.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => q.refetch()} disabled={q.isFetching} className={btnSecondary}><RefreshCw size={16} className={cn(q.isFetching && 'animate-spin')} /> Refresh</button>
          <button type="button" onClick={() => setConfirm({ kind: 'readAll', count: unread })} disabled={!unread} className={btnPrimary}><CheckCheck size={16} /> Mark all as read</button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {([['Total', d?.counts.total, Inbox, 'n-total'], ['Unread', d?.counts.unread, Mail, 'n-unread'], ['Read', d?.counts.read, MailOpen, 'n-read']] as const).map(([label, v, Icon, id]) => (
          <div key={label} className={cn(card, 'flex items-center gap-3 p-3 sm:p-4')}>
            <span className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-primary-700 sm:flex"><Icon size={18} /></span>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">{label}</p>
              <p data-testid={id} className="text-2xl font-bold text-ink-900">{v ?? '…'}</p>
            </div>
          </div>
        ))}
      </div>

      <div className={cn(card, 'space-y-3 p-4')}>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div role="tablist" aria-label="Show" className="flex shrink-0 rounded-lg bg-ink-100 p-1">
            {STATES.map(([k, label]) => {
              const n = k === 'all' ? d?.counts.total : d?.counts[k];
              return (
                <button key={k} type="button" role="tab" aria-selected={status === k} onClick={() => set({ status: k })}
                  className={cn('flex-1 rounded-md px-3 py-1.5 text-sm font-semibold transition', status === k ? 'bg-white text-primary-800 shadow-sm' : 'text-ink-600 hover:text-ink-900')}>
                  {label}{n !== undefined && <span className="ml-1.5 text-xs font-bold text-ink-500">{n}</span>}
                </button>
              );
            })}
          </div>
          <div className="relative flex-1">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input aria-label="Search notifications" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search titles and messages, order codes…" className={cn(inp, 'pl-9')} />
          </div>
          <select aria-label="Type" value={type} onChange={(e) => set({ type: e.target.value })} className={selectCls}>
            <option value="">All types</option>
            {(d?.types ?? []).map((t) => <option key={t.value} value={t.value}>{typeMeta(t.value).label} ({t.count})</option>)}
          </select>
          <button type="button" onClick={() => { setSelecting((s) => !s); setPicked(new Set()); }} aria-pressed={selecting} disabled={!rows.length && !selecting} className={btnSecondary}>
            <ListChecks size={16} /> {selecting ? 'Done' : 'Select'}
          </button>
        </div>
        {filtered && (
          <button type="button" onClick={() => { setSearch(''); router.replace('/app/notifications', { scroll: false }); }} className="flex items-center gap-1 text-xs font-semibold text-primary-700 hover:underline"><X size={12} /> Clear filters</button>
        )}
        {selecting && (
          <div data-testid="select-bar" className="flex flex-wrap items-center gap-3 rounded-lg border border-primary-200 bg-primary-50 px-3 py-2">
            <label className="flex items-center gap-2 text-sm font-semibold text-ink-800">
              <input type="checkbox" checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(rows.map((n) => n.id)))} className="h-4 w-4 accent-primary-600" />
              Select all on this page
            </label>
            <span className="text-sm text-ink-600">{picked.size} selected</span>
            <div className="ml-auto flex gap-2">
              <button type="button" disabled={!pickedUnread || act.isPending} onClick={() => act.mutate({ ids: rows.filter((n) => picked.has(n.id) && !n.readAt).map((n) => n.id), action: 'read' })} className={btnSecondary}><Check size={16} /> Mark read</button>
              <button type="button" disabled={!picked.size || act.isPending} onClick={() => setConfirm({ kind: 'delete', ids: [...picked], what: picked.size === 1 ? 'this notification' : `${picked.size} notifications` })} className={btnDanger}><Trash2 size={16} /> Delete</button>
            </div>
          </div>
        )}
      </div>

      {q.isError && <div role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm text-danger-800">{errorMessage(q.error)}</div>}

      <div className={cn(card, 'overflow-hidden transition-opacity', q.isPlaceholderData && 'opacity-60')}>
        {q.isLoading ? <div className="flex justify-center p-12 text-ink-400"><Loader2 className="animate-spin" /></div> : !rows.length ? (
          <div className="flex flex-col items-center gap-2 px-5 py-14 text-center">
            <BellOff className="text-ink-300" size={36} aria-hidden />
            <p data-testid="notif-empty" className="text-sm text-ink-500">
              {urlSearch || type ? 'No notifications match these filters.' : status === 'unread' ? "You're all caught up. Nothing unread." : status === 'read' ? 'No read notifications yet.' : 'No notifications yet. New orders, payments, finished stages and reminders appear here.'}
            </p>
          </div>
        ) : (
          groups.map((g) => (
            <section key={g.key} aria-label={g.title}>
              <h2 className="sticky top-0 z-[1] border-b border-ink-100 bg-ink-50 px-5 py-2 text-xs font-bold uppercase tracking-wide text-ink-500">{g.title}</h2>
              <ul className="divide-y divide-ink-100">
                {g.items.map((n) => {
                  const m = typeMeta(n.type);
                  const t = TONES[m.tone];
                  const target = notificationTarget(n);
                  const isUnread = !n.readAt;
                  return (
                    <li key={n.id} data-testid="notif-row" data-unread={isUnread} className={cn('flex items-start gap-3 px-4 py-3 sm:px-5', isUnread && 'bg-primary-50/50')}>
                      {selecting && (
                        <input type="checkbox" aria-label={`Select "${n.title}"`} checked={picked.has(n.id)} onChange={() => toggle(n.id)} className="mt-3 h-4 w-4 shrink-0 accent-primary-600" />
                      )}
                      <button type="button" onClick={() => (selecting ? toggle(n.id) : open(n))} className="flex min-w-0 flex-1 items-start gap-3 rounded-lg text-left">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border" style={{ background: t.bg, borderColor: t.border, color: t.color }}><m.icon size={16} aria-hidden /></span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            {isUnread && <><span className="h-2 w-2 shrink-0 rounded-full bg-primary-600" aria-hidden /><span className="sr-only">Unread:</span></>}
                            <span data-testid="notif-title" className={cn('text-sm', isUnread ? 'font-bold text-ink-900' : 'font-semibold text-ink-700')}>{n.title}</span>
                          </span>
                          <span data-testid="notif-msg" className="mt-0.5 block text-sm text-ink-600 [overflow-wrap:anywhere]">{n.message}</span>
                          <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-500">
                            <time dateTime={n.createdAt} title={new Date(n.createdAt).toLocaleString('en-IN', { timeZone: tz, dateStyle: 'medium', timeStyle: 'short' })} className="whitespace-nowrap">{when(n.createdAt, tz)}</time>
                            <span>{m.label}</span>
                            {target && !selecting && <span className="font-semibold text-primary-700">Open {target.noun} →</span>}
                          </span>
                        </span>
                      </button>
                      {!selecting && (
                        <div className="flex shrink-0 items-center">
                          {isUnread && <button type="button" onClick={() => act.mutate({ ids: [n.id], action: 'read' })} disabled={act.isPending} className={iconBtn} aria-label={`Mark "${n.title}" as read`} title="Mark as read"><Check size={16} /></button>}
                          <button type="button" onClick={() => setConfirm({ kind: 'delete', ids: [n.id], what: 'this notification' })} className={cn(iconBtn, 'hover:text-danger-600')} aria-label={`Delete "${n.title}"`} title="Delete"><Trash2 size={16} /></button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}
        {d && d.total > PAGE_SIZE && (
          <div className="border-t border-ink-100 px-4 py-3">
            <Pagination page={page} pageSize={PAGE_SIZE} total={d.total} noun="notifications" onPage={(p) => set({ page: String(p) })} />
          </div>
        )}
      </div>

      <Modal open={confirm?.kind === 'delete'} onClose={() => setConfirm(null)} title="Delete notifications" icon={<Trash2 size={18} />} tone="danger" size="sm">
        <p className="text-sm text-ink-700">Delete {confirm?.kind === 'delete' ? confirm.what : ''}? Shop-wide notifications are removed for everyone who can see them. This cannot be undone.</p>
        <div className="mt-5 flex justify-end gap-2 border-t border-ink-100 pt-4">
          <button type="button" onClick={() => setConfirm(null)} className={btnSecondary}>Keep</button>
          <button type="button" disabled={act.isPending} onClick={() => confirm?.kind === 'delete' && act.mutate({ ids: confirm.ids, action: 'delete' })} className={btnDanger}>{act.isPending && <Loader2 size={16} className="animate-spin" />} Delete</button>
        </div>
      </Modal>
      <Modal open={confirm?.kind === 'readAll'} onClose={() => setConfirm(null)} title="Mark all as read" icon={<CheckCheck size={18} />} size="sm">
        <p className="text-sm text-ink-700">Mark all {confirm?.kind === 'readAll' ? confirm.count : ''} unread notifications as read?</p>
        <div className="mt-5 flex justify-end gap-2 border-t border-ink-100 pt-4">
          <button type="button" onClick={() => setConfirm(null)} className={btnSecondary}>Cancel</button>
          <button type="button" disabled={readAll.isPending} onClick={() => readAll.mutate()} className={btnPrimary}>{readAll.isPending && <Loader2 size={16} className="animate-spin" />} Mark all as read</button>
        </div>
      </Modal>
    </div>
  );
}
