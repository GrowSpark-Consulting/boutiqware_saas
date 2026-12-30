'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CalendarCheck, CalendarDays, CheckCheck, ChevronLeft, ChevronRight, Inbox, List, Loader2, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { daysInMonth, isoDateInTz } from '@bw/domain';
import { del, get, post } from '@/lib/api';
import { errorMessage, useDebounced } from '@/lib/hooks';
import { useMe } from '@/lib/queries';
import { TONES } from '@/lib/theme';
import { btnPrimary, btnSecondary, card, iconBtn, selectCls } from '@/lib/styles';
import { cn } from '@/lib/utils';
import { Modal } from '@/components/ui/modal';
import { AttendanceModal, type AttendanceRow } from '@/components/hr/attendance-modal';
import { MARKS, MONTHS, MarkBadge, type HrEmployee, type MarkStatus } from '@/components/hr/shared';
import { PLURAL, STAFF_TYPES, fmtDate, useRefreshStaff } from '@/components/staff/shared';

interface Stats { date: string; totalEmployees: number; presentToday: number; absentToday: number; lateEmployees: number; onLeave: number; halfDay: number; notMarked: number }
const shift = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

export default function AttendancePage() {
  return <Suspense fallback={<div className="p-8 text-sm text-ink-500">Loading...</div>}><Attendance /></Suspense>;
}

function Attendance() {
  const params = useSearchParams();
  const router = useRouter();
  const { data: me } = useMe();
  const today = isoDateInTz(new Date(), me?.settings?.timezone ?? 'Asia/Kolkata');
  const view = params.get('view') === 'month' ? 'month' : 'day';
  const setView = (v: 'day' | 'month') => router.replace(`/app/attendance${v === 'month' ? '?view=month' : ''}`);
  const [adding, setAdding] = useState(false);

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl"><CalendarCheck className="text-primary-600" size={28} /> Attendance</h1>
          <p className="mt-1 text-sm text-ink-500">Mark the day for everyone, or check one person&apos;s month.</p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <div role="tablist" aria-label="View" className="col-span-2 flex rounded-lg border border-ink-200 bg-white p-1 sm:col-span-1">
            {([['day', 'Day', List], ['month', 'Month', CalendarDays]] as const).map(([v, l, Icon]) => (
              <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)} className={cn('inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold', view === v ? 'bg-primary-700 text-white' : 'text-ink-600 hover:bg-ink-100')}><Icon size={14} /> {l}</button>
            ))}
          </div>
          <button type="button" onClick={() => setAdding(true)} className={cn(btnPrimary, 'col-span-2 sm:col-span-1')}><Plus size={16} /> Add attendance</button>
        </div>
      </div>
      {view === 'day' ? <DayView today={today} /> : <MonthView today={today} initialPerson={params.get('personId') ?? ''} />}
      {adding && <AttendanceModal onClose={() => setAdding(false)} />}
    </div>
  );
}

function DayView({ today }: { today: string }) {
  const refresh = useRefreshStaff();
  const [date, setDate] = useState(today);
  const [search, setSearch] = useState('');
  const [type, setType] = useState('all');
  const [status, setStatus] = useState('all');
  const [editing, setEditing] = useState<AttendanceRow | null>(null);
  const [removing, setRemoving] = useState<AttendanceRow | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const q = useDebounced(search.trim(), 300);
  const day = date > today ? today : date;

  const stats = useQuery({ queryKey: ['attendance', 'stats', day], queryFn: () => get<Stats>('/attendance/stats', { date: day }) });
  const list = useQuery({
    queryKey: ['attendance', 'day', day, type, status, q],
    queryFn: () => get<{ data: AttendanceRow[] }>('/attendance', { date: day, type, status, search: q || undefined, pageSize: 500 }),
  });
  const rows = list.data?.data ?? [];
  const unmarked = rows.filter((r) => r.isGhost);

  const mark = useMutation({
    mutationFn: (records: AttendanceRow[] | { r: AttendanceRow; s: MarkStatus }) => {
      const list = Array.isArray(records) ? records.map((r) => ({ r, s: 'present' as MarkStatus })) : [records];
      return post<{ count: number }>('/attendance/bulk', {
        records: list.map(({ r, s }) => ({ personId: r.personId, date: day, status: s, checkIn: r.checkIn || null, checkOut: r.checkOut || null, overtimeHours: Number(r.overtimeHours) || 0, remarks: r.remarks || null })),
      });
    },
    onSuccess: async (res, v) => { await refresh(); if (Array.isArray(v)) { toast.success(`${res.count} marked present`); setConfirmAll(false); } },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (r: AttendanceRow) => del(`/attendance/${r.id}`),
    onSuccess: async () => { await refresh(); toast.success('Mark removed'); setRemoving(null); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const s = stats.data;
  const cards = [
    { label: 'Staff', v: s?.totalEmployees, tone: 'primary' as const, f: 'all' },
    { label: 'Present', v: s?.presentToday, tone: 'success' as const, f: 'present' },
    { label: 'Absent', v: s?.absentToday, tone: 'danger' as const, f: 'absent' },
    { label: 'Late', v: s?.lateEmployees, tone: 'accent' as const, f: 'late' },
    { label: 'Half day', v: s?.halfDay, tone: 'warning' as const, f: 'half_day' },
    { label: 'On leave', v: s?.onLeave, tone: 'secondary' as const, f: 'leave' },
    { label: 'Not marked', v: s?.notMarked, tone: 'ink' as const, f: 'not_marked' },
  ];

  return (
    <>
      <div className={cn(card, 'flex flex-wrap items-center gap-2 p-3')}>
        <button type="button" aria-label="Previous day" onClick={() => setDate(shift(day, -1))} className={iconBtn}><ChevronLeft size={18} /></button>
        <input type="date" aria-label="Date" value={day} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} className={selectCls} />
        <button type="button" aria-label="Next day" disabled={day >= today} onClick={() => setDate(shift(day, 1))} className={cn(iconBtn, 'disabled:opacity-30')}><ChevronRight size={18} /></button>
        {day !== today && <button type="button" onClick={() => setDate(today)} className="text-sm font-semibold text-primary-700 hover:underline">Today</button>}
        <span className="text-sm font-semibold text-ink-700">{fmtDate(day)}</span>
        <button type="button" disabled={!unmarked.length || mark.isPending} onClick={() => setConfirmAll(true)} className={cn(btnSecondary, 'ml-auto py-2')}><CheckCheck size={16} /> Mark {unmarked.length || ''} unmarked present</button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {cards.map((c) => (
          <button key={c.label} type="button" aria-pressed={status === c.f} onClick={() => setStatus(c.f)} data-testid={`stat-${c.f}`}
            className={cn(card, 'p-3 text-left transition hover:shadow-md', status === c.f && 'ring-2 ring-primary-500/30')}>
            <span className="block text-xs font-semibold" style={{ color: TONES[c.tone].text }}>{c.label}</span>
            <span className="block text-2xl font-bold text-ink-900">{s ? c.v : '…'}</span>
          </button>
        ))}
      </div>

      <div className={cn(card, 'flex flex-col gap-3 p-4 sm:flex-row sm:items-center')}>
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search staff" placeholder="Search name or code..." className="w-full rounded-lg border border-ink-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/15" />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <select aria-label="Role" value={type} onChange={(e) => setType(e.target.value)} className={selectCls}>
            <option value="all">All roles</option>
            {STAFF_TYPES.map((t) => <option key={t} value={t}>{PLURAL[t]}</option>)}
          </select>
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className={selectCls}>
            <option value="all">All statuses</option>
            <option value="not_marked">Not marked</option>
            {MARKS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </div>
      </div>

      {list.isError && <div role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm text-danger-800">{errorMessage(list.error)}</div>}
      {list.isLoading ? (
        <div className={cn(card, 'flex items-center justify-center gap-2 p-12 text-sm text-ink-500')}><Loader2 size={18} className="animate-spin text-primary-600" /> Loading...</div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-ink-300 bg-white p-12 text-center">
          <Inbox size={36} className="text-ink-400" /><p className="font-semibold text-ink-700">No staff match</p>
          <p className="text-sm text-ink-500">Try another role or status, or <Link href="/app/staff" className="font-semibold text-primary-700 hover:underline">add staff</Link>.</p>
        </div>
      ) : (
        <ul className={cn(card, 'divide-y divide-ink-100')}>
          {rows.map((r) => (
            <li key={r.personId} data-testid="att-row" className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
              <div className="min-w-0 lg:w-60">
                <Link href={`/app/staff/${r.personId}`} className="font-semibold text-ink-900 hover:text-primary-700">{r.personName}</Link>
                <p className="text-xs text-ink-500">{r.personCode} · {r.typeLabel}</p>
              </div>
              <div role="radiogroup" aria-label={`Status for ${r.personName}`} className="grid grid-cols-5 gap-1 lg:w-80">
                {MARKS.map((m) => {
                  const on = r.status === m.id;
                  return (
                    <button key={m.id} type="button" role="radio" aria-checked={on} aria-label={`${m.label} ${r.personName}`} title={m.label}
                      disabled={mark.isPending} onClick={() => !on && mark.mutate({ r, s: m.id })}
                      className={cn('rounded-md border px-1 py-1.5 text-xs font-bold transition', on ? m.on : 'border-ink-200 text-ink-500 hover:border-primary-300 hover:text-ink-800')}>
                      {m.short}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-1 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-600">
                <MarkBadge status={r.status} />
                {r.source === 'auto_leave' && <span className="text-secondary-700">From approved leave</span>}
                {(r.checkIn || r.checkOut) && <span>{r.checkIn || '—'} – {r.checkOut || '—'}</span>}
                {Number(r.overtimeHours) > 0 && <span>OT {Number(r.overtimeHours)}h</span>}
                {r.remarks && <span className="max-w-[16rem] truncate" title={r.remarks}>{r.remarks}</span>}
              </div>
              <div className="flex justify-end gap-0.5">
                <button type="button" onClick={() => setEditing(r)} aria-label={`Details for ${r.personName}`} title="Times, overtime, remarks" className={iconBtn}><Pencil size={16} /></button>
                {!r.isGhost && <button type="button" onClick={() => setRemoving(r)} aria-label={`Remove mark for ${r.personName}`} title="Remove mark" className="rounded-lg p-2 text-ink-500 hover:bg-danger-50 hover:text-danger-700"><Trash2 size={16} /></button>}
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && <AttendanceModal row={{ ...editing, date: day }} onClose={() => setEditing(null)} />}
      {confirmAll && (
        <Modal open onClose={() => setConfirmAll(false)} size="sm" title="Mark present">
          <div className="space-y-4 p-5">
            <p className="text-sm text-ink-700">Mark <b>{unmarked.length}</b> unmarked staff as Present for {fmtDate(day)}? People already marked are not changed.</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmAll(false)} className={btnSecondary}>Cancel</button>
              <button type="button" disabled={mark.isPending} onClick={() => mark.mutate(unmarked)} className={btnPrimary}>{mark.isPending && <Loader2 size={14} className="animate-spin" />} Mark present</button>
            </div>
          </div>
        </Modal>
      )}
      {removing && (
        <Modal open onClose={() => setRemoving(null)} tone="danger" size="sm" title="Remove mark">
          <div className="space-y-4 p-5">
            <p className="text-sm text-ink-700">Remove {removing.personName}&apos;s mark for {fmtDate(day)}? The day goes back to Not marked.</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRemoving(null)} className={btnSecondary}>Cancel</button>
              <button type="button" disabled={remove.isPending} onClick={() => remove.mutate(removing)} className="inline-flex items-center gap-2 rounded-lg bg-danger-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-danger-700">{remove.isPending && <Loader2 size={14} className="animate-spin" />} Remove</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

function MonthView({ today, initialPerson }: { today: string; initialPerson: string }) {
  const [pid, setPid] = useState(initialPerson);
  const [ym, setYm] = useState({ m: Number(today.slice(5, 7)), y: Number(today.slice(0, 4)) });
  const [open, setOpen] = useState<{ row?: AttendanceRow; date: string } | null>(null);
  const staff = useQuery({ queryKey: ['attendance', 'employees'], queryFn: () => get<HrEmployee[]>('/attendance/employees') });
  const person = pid || staff.data?.[0]?.personId || '';
  const recs = useQuery({
    queryKey: ['attendance', 'month', person, ym.m, ym.y],
    queryFn: () => get<{ data: AttendanceRow[] }>('/attendance', { personId: person, month: ym.m, year: ym.y, pageSize: 500 }),
    enabled: !!person,
  });
  const byDate = new Map((recs.data?.data ?? []).map((r) => [r.date, r]));
  const days = daysInMonth(ym.y, ym.m);
  const first = new Date(Date.UTC(ym.y, ym.m - 1, 1)).getUTCDay();
  const step = (n: number) => setYm(({ m, y }) => { const t = (y * 12 + m - 1) + n; return { m: (t % 12) + 1, y: Math.floor(t / 12) }; });
  const atLatest = ym.y * 12 + ym.m >= Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7));
  const tallies = MARKS.map((m) => ({ ...m, n: [...byDate.values()].filter((r) => r.status === m.id).length }));
  const ot = [...byDate.values()].reduce((a, r) => a + Number(r.overtimeHours || 0), 0);
  const name = staff.data?.find((p) => p.personId === person);

  return (
    <>
      <div className={cn(card, 'flex flex-col gap-3 p-4 sm:flex-row sm:items-center')}>
        <select aria-label="Staff member" value={person} onChange={(e) => setPid(e.target.value)} className={cn(selectCls, 'flex-1')}>
          {staff.data?.map((p) => <option key={p.personId} value={p.personId}>{p.personName} ({p.personCode}) · {p.typeLabel}</option>)}
        </select>
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Previous month" onClick={() => step(-1)} className={iconBtn}><ChevronLeft size={18} /></button>
          <span className="w-36 text-center text-sm font-semibold text-ink-800">{MONTHS[ym.m - 1]} {ym.y}</span>
          <button type="button" aria-label="Next month" disabled={atLatest} onClick={() => step(1)} className={cn(iconBtn, 'disabled:opacity-30')}><ChevronRight size={18} /></button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {tallies.map((t) => <div key={t.id} data-testid={`tally-${t.id}`} className={cn('rounded-xl border p-3 text-center', t.cls)}><p className="text-xl font-bold">{t.n}</p><p className="text-xs">{t.label}</p></div>)}
        <div className="rounded-xl border border-ink-200 bg-white p-3 text-center"><p className="text-xl font-bold text-ink-900">{ot}</p><p className="text-xs text-ink-500">OT hours</p></div>
      </div>

      <section className={cn(card, 'p-4')} aria-label={`${name?.personName ?? ''} ${MONTHS[ym.m - 1]} ${ym.y}`}>
        {recs.isLoading && <Loader2 size={16} className="mb-2 animate-spin text-primary-600" />}
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-ink-500">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d}>{d}</div>)}</div>
        <div className="mt-1 grid grid-cols-7 gap-1">
          {Array.from({ length: first }).map((_, i) => <div key={`b${i}`} />)}
          {Array.from({ length: days }).map((_, i) => {
            const date = `${ym.y}-${String(ym.m).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`;
            const r = byDate.get(date);
            const m = r ? MARKS.find((x) => x.id === r.status) : undefined;
            const future = date > today;
            return (
              <button key={date} type="button" data-testid="cal-day" disabled={future || !person} onClick={() => setOpen({ row: r, date })}
                title={m ? m.label : future ? '' : 'Not marked'}
                className={cn('flex aspect-square flex-col items-center justify-center rounded-lg border text-xs transition sm:aspect-auto sm:h-16',
                  m ? m.cls : 'border-ink-200 text-ink-700 hover:border-primary-300', future && 'opacity-40', date === today && 'ring-2 ring-primary-500/40')}>
                <span className="font-semibold">{i + 1}</span>
                {m && <span className="text-[10px] font-bold">{m.short}</span>}
              </button>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-ink-500">Tap a day to mark or correct it.</p>
      </section>

      {open && (open.row
        ? <AttendanceModal row={{ ...open.row, isGhost: false }} onClose={() => setOpen(null)} />
        : <AttendanceModal personId={person} date={open.date} onClose={() => setOpen(null)} />)}
    </>
  );
}
