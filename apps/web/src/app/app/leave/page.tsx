'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { Ban, Check, CalendarPlus, Inbox, Loader2, Palmtree, Search, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { get, post } from '@/lib/api';
import { errorMessage, useDebounced } from '@/lib/hooks';
import { btnPrimary, btnSecondary, card, inp, lbl, selectCls } from '@/lib/styles';
import { cn } from '@/lib/utils';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { LeaveModal } from '@/components/hr/leave-modal';
import { BALANCE_KEY, LEAVE_TYPES, LeaveStatusBadge, type LeaveType } from '@/components/hr/shared';
import { PLURAL, STAFF_TYPES, fmtDate, useRefreshStaff } from '@/components/staff/shared';

interface Leave {
  id: string; personId: string; personCode: string; personName: string; personType: string; typeLabel: string; department: string;
  type: LeaveType; startDate: string; endDate: string; days: number | string; reason: string | null; status: string; decisionNote: string | null;
  approvedBy: string | null; decidedAt: string | null; createdAt: string; leaveCasual: number; leaveSick: number; leavePaid: number;
}
type Action = 'approve' | 'reject' | 'cancel';
const TABS = ['pending', 'approved', 'rejected', 'cancelled', 'all'] as const;
const PAGE_SIZE = 20;

export default function LeavePage() {
  return <Suspense fallback={<div className="p-8 text-sm text-ink-500">Loading...</div>}><Leaves /></Suspense>;
}

function Leaves() {
  const params = useSearchParams();
  const router = useRouter();
  const personId = params.get('personId') ?? '';
  const [tab, setTab] = useState<(typeof TABS)[number]>(personId ? 'all' : 'pending');
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('all');
  const [leaveType, setLeaveType] = useState('all');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [deciding, setDeciding] = useState<{ l: Leave; a: Action } | null>(null);
  const q = useDebounced(search.trim(), 300);
  const filters = { status: tab, type: role, leaveType, personId: personId || undefined, search: q || undefined };
  useEffect(() => setPage(1), [JSON.stringify(filters)]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = useQuery({
    queryKey: ['leaves', 'list', filters, page],
    queryFn: () => get<{ data: Leave[]; total: number; counts: Record<string, number> }>('/leaves', { ...filters, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });
  const counts = list.data?.counts;
  const rows = list.data?.data ?? [];
  const who = personId && rows[0]?.personId === personId ? rows[0].personName : null;

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl"><Palmtree className="text-primary-600" size={28} /> Leave Management</h1>
          <p className="mt-1 text-sm text-ink-500">Leave requests, approvals and what is left of each person&apos;s balance.</p>
        </div>
        <button type="button" onClick={() => setAdding(true)} className={btnPrimary}><CalendarPlus size={16} /> Apply leave</button>
      </div>

      <div role="tablist" aria-label="Leave status" className="grid grid-cols-3 gap-1 rounded-xl border border-ink-200 bg-white p-1 shadow-sm sm:flex">
        {TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
            className={cn('inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold capitalize transition', tab === t ? 'bg-primary-700 text-white shadow-sm' : 'text-ink-600 hover:bg-ink-100')}>
            {t}
            {t !== 'all' && <span className={cn('rounded-full px-1.5 text-[11px]', tab === t ? 'bg-white/20' : t === 'pending' && counts?.pending ? 'bg-warning-100 text-warning-800' : 'bg-ink-100')}>{counts?.[t] ?? '·'}</span>}
          </button>
        ))}
      </div>

      <div className={cn(card, 'flex flex-col gap-3 p-4 sm:flex-row sm:items-center')}>
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search leave" placeholder="Search name or code..." className="w-full rounded-lg border border-ink-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/15" />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <select aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)} className={selectCls}>
            <option value="all">All roles</option>
            {STAFF_TYPES.map((t) => <option key={t} value={t}>{PLURAL[t]}</option>)}
          </select>
          <select aria-label="Leave type" value={leaveType} onChange={(e) => setLeaveType(e.target.value)} className={selectCls}>
            <option value="all">All leave types</option>
            {LEAVE_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </div>
        {personId && (
          <button type="button" onClick={() => router.replace('/app/leave')} className="inline-flex items-center gap-1 rounded-full bg-primary-50 px-3 py-1 text-xs font-semibold text-primary-700">
            {who ?? 'One person'} <X size={12} />
          </button>
        )}
      </div>

      {list.isError && <div role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm text-danger-800">{errorMessage(list.error)}</div>}
      {list.isLoading ? (
        <div className={cn(card, 'flex items-center justify-center gap-2 p-12 text-sm text-ink-500')}><Loader2 size={18} className="animate-spin text-primary-600" /> Loading...</div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-ink-300 bg-white p-12 text-center">
          <Inbox size={36} className="text-ink-400" />
          <p className="font-semibold text-ink-700">No {tab === 'all' ? '' : tab} leave requests</p>
          <button type="button" onClick={() => setAdding(true)} className={cn(btnPrimary, 'mt-2')}><CalendarPlus size={16} /> Apply leave</button>
        </div>
      ) : (
        <div className={cn(card, 'overflow-hidden', list.isFetching && 'opacity-70')}>
          <ul className="divide-y divide-ink-100">
            {rows.map((l) => {
              const key = BALANCE_KEY[l.type];
              const left = key ? l[key] : null;
              return (
                <li key={l.id} data-testid="leave-row" className="grid gap-3 p-4 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto] md:items-center">
                  <div className="min-w-0">
                    <Link href={`/app/staff/${l.personId}`} className="font-semibold text-ink-900 hover:text-primary-700">{l.personName}</Link>
                    <p className="text-xs text-ink-500">{l.personCode} · {l.typeLabel}</p>
                  </div>
                  <div className="min-w-0 text-sm">
                    <p className="font-medium text-ink-800">
                      {LEAVE_TYPES.find((t) => t.id === l.type)?.label ?? l.type} leave · {Number(l.days)} day{Number(l.days) === 1 ? '' : 's'}
                      <span className="font-normal text-ink-500"> · {fmtDate(l.startDate)}{l.endDate !== l.startDate ? ` – ${fmtDate(l.endDate)}` : ''}</span>
                    </p>
                    {l.reason && <p className="truncate text-xs text-ink-600" title={l.reason}>{l.reason}</p>}
                    {l.decisionNote && <p className="truncate text-xs text-ink-500" title={l.decisionNote}>Note: {l.decisionNote}</p>}
                    {left !== null && l.status === 'pending' && <p className={cn('text-xs', left < Number(l.days) ? 'font-semibold text-danger-700' : 'text-ink-500')}>{left} {l.type} day{left === 1 ? '' : 's'} left{left < Number(l.days) ? ' — not enough to approve' : ''}</p>}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 md:justify-end">
                    <LeaveStatusBadge status={l.status} />
                    <div className="flex gap-1">
                      {l.status === 'pending' && (
                        <>
                          <button type="button" onClick={() => setDeciding({ l, a: 'approve' })} className="inline-flex items-center gap-1 rounded-lg bg-success-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-success-700"><Check size={14} /> Approve</button>
                          <button type="button" onClick={() => setDeciding({ l, a: 'reject' })} className="inline-flex items-center gap-1 rounded-lg border border-danger-200 px-3 py-1.5 text-xs font-semibold text-danger-700 hover:bg-danger-50"><X size={14} /> Reject</button>
                        </>
                      )}
                      {(l.status === 'pending' || l.status === 'approved') && (
                        <button type="button" onClick={() => setDeciding({ l, a: 'cancel' })} className="inline-flex items-center gap-1 rounded-lg border border-ink-200 px-3 py-1.5 text-xs font-semibold text-ink-600 hover:bg-ink-100"><Ban size={14} /> Cancel</button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          {list.data && list.data.total > PAGE_SIZE && <div className="border-t border-ink-100 p-3"><Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} noun="requests" onPage={setPage} /></div>}
        </div>
      )}

      {adding && <LeaveModal personId={personId || undefined} onClose={() => setAdding(false)} />}
      {deciding && <DecisionModal leave={deciding.l} action={deciding.a} onClose={() => setDeciding(null)} />}
    </div>
  );
}

const COPY: Record<Action, { title: string; button: string; body: (l: Leave) => string }> = {
  approve: { title: 'Approve leave', button: 'Approve', body: (l) => `Approve ${Number(l.days)} day(s) for ${l.personName}? The days are taken from the balance and marked as Leave on attendance.` },
  reject: { title: 'Reject leave', button: 'Reject', body: (l) => `Reject ${l.personName}'s leave request?` },
  cancel: { title: 'Cancel leave', button: 'Cancel leave', body: (l) => (l.status === 'approved' ? `Cancel ${l.personName}'s approved leave? The days go back to the balance and the Leave marks it made are removed.` : `Cancel ${l.personName}'s leave request?`) },
};

function DecisionModal({ leave, action, onClose }: { leave: Leave; action: Action; onClose: () => void }) {
  const refresh = useRefreshStaff();
  const [note, setNote] = useState('');
  const c = COPY[action];
  const go = useMutation({
    mutationFn: () => post<{ warning?: string | null }>(`/leaves/${leave.id}/${action}`, { note: note.trim() || null }),
    onSuccess: async (r) => {
      await refresh();
      toast.success(action === 'approve' ? 'Leave approved' : action === 'reject' ? 'Leave rejected' : 'Leave cancelled');
      if (r.warning) toast(r.warning);
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Modal open onClose={onClose} size="sm" tone={action === 'approve' ? 'success' : 'danger'} title={c.title}>
      <div className="space-y-4 p-5">
        <p className="text-sm text-ink-700">{c.body(leave)}</p>
        <div>
          <label htmlFor="ld-note" className={lbl}>Note (optional)</label>
          <input id="ld-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className={inp} />
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btnSecondary}>Back</button>
          <button type="button" disabled={go.isPending} onClick={() => go.mutate()}
            className={cn('inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60', action === 'approve' ? 'bg-success-600 hover:bg-success-700' : 'bg-danger-600 hover:bg-danger-700')}>
            {go.isPending && <Loader2 size={14} className="animate-spin" />} {c.button}
          </button>
        </div>
      </div>
    </Modal>
  );
}
