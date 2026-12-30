'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, CalendarCheck, CalendarPlus, Loader2, MessageCircle, Pencil, Phone, Power, Trash2, Wallet } from 'lucide-react';
import toast from 'react-hot-toast';
import { isoDateInTz, stageLabel, whatsappChatUrl } from '@bw/domain';
import { get, patch } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { inrExact } from '@/lib/format';
import { useMe } from '@/lib/queries';
import { btnPrimary, btnSecondary, card, inp, lbl } from '@/lib/styles';
import { cn } from '@/lib/utils';
import { Modal } from '@/components/ui/modal';
import { FieldError } from '@/components/ui/field-error';
import { LeaveModal } from '@/components/hr/leave-modal';
import { LeaveStatusBadge, MARKS, MONTHS } from '@/components/hr/shared';
import { PersonModal } from './person-modal';
import { DeletePersonModal } from './staff-list';
import { AvailabilityBadge, PLURAL, TYPE_SEGMENT, fmtDate, typeLabel, useRefreshStaff, type Person } from './shared';

interface WorkRow { stageKey: string; state: string; assignedAt: string | null; completedAt: string | null; jobId: string; jobCode: string; garmentName: string; orderId: string; orderCode: string; deliveryDate: string | null }
interface Detail extends Person {
  onLeaveToday: boolean;
  stats: { assigned: number; completed: number; pending: number; active: number };
  work: WorkRow[];
  leaves: { id: string; type: string; startDate: string; endDate: string; days: number; status: string; reason: string | null }[];
}
interface SalaryYear { year: number; data: { id: string; month: number; netPaise: number; paidPaise: number; remainingPaise: number; paymentStatus: string; locked: boolean }[]; totals: { netPaise: number; paidPaise: number; remainingPaise: number } }

const STATE: Record<string, string> = { pending: 'Waiting', active: 'In progress', completed: 'Done', paused: 'Paused' };

export function PersonDetail({ id }: { id: string }) {
  const router = useRouter();
  const { data: me } = useMe();
  const today = isoDateInTz(new Date(), me?.settings?.timezone ?? 'Asia/Kolkata');
  const [month, year] = [Number(today.slice(5, 7)), Number(today.slice(0, 4))];
  const refresh = useRefreshStaff();
  const [editing, setEditing] = useState(false);
  const [leave, setLeave] = useState(false);
  const [balances, setBalances] = useState(false);
  const [removing, setRemoving] = useState(false);

  const q = useQuery({ queryKey: ['people', 'detail', id], queryFn: () => get<Detail>(`/people/${id}`), retry: false });
  const att = useQuery({
    queryKey: ['attendance', 'person-month', id, month, year],
    queryFn: () => get<{ data: { status: string; overtimeHours: number }[] }>('/attendance', { personId: id, month, year, pageSize: 500 }),
    enabled: q.isSuccess,
  });
  const pay = useQuery({ queryKey: ['payroll', 'history', id, year], queryFn: () => get<SalaryYear>(`/payroll/history/${id}`, { year }), enabled: q.isSuccess });

  const toggle = useMutation({
    mutationFn: (isActive: boolean) => patch<Person>(`/people/${id}`, { isActive }),
    onSuccess: async (p) => { await refresh(); toast.success(`${p.name} turned ${p.isActive ? 'on' : 'off'}`); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (q.isLoading) return <div className="flex items-center gap-2 p-8 text-sm text-ink-500"><Loader2 size={16} className="animate-spin" /> Loading...</div>;
  if (q.isError || !q.data)
    return (
      <div className="mx-auto max-w-3xl p-8 text-center">
        <p className="font-semibold text-ink-800">Staff member not found</p>
        <p className="mt-1 text-sm text-ink-500">{q.error ? errorMessage(q.error) : ''}</p>
        <Link href="/app/staff" className="mt-4 inline-block text-sm font-semibold text-primary-700 hover:underline">Back to employees</Link>
      </div>
    );
  const p = q.data;
  const wa = whatsappChatUrl(p.phone);
  const rate = p.stats.assigned ? Math.round((p.stats.completed * 100) / p.stats.assigned) : 0;
  const counts = MARKS.map((m) => ({ ...m, n: att.data?.data.filter((a) => a.status === m.id).length ?? 0 }));
  const ot = att.data?.data.reduce((a, r) => a + Number(r.overtimeHours || 0), 0) ?? 0;

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
      <Link href={`/app/staff/${TYPE_SEGMENT[p.type]}`} className="inline-flex items-center gap-1 text-sm font-semibold text-ink-600 hover:text-primary-700"><ArrowLeft size={16} /> {PLURAL[p.type]}</Link>

      <section className="rounded-2xl bg-primary-800 p-5 text-white shadow-sm sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/10 text-xl font-bold">{p.name.slice(0, 1).toUpperCase()}</span>
            <div>
              <h1 className="text-2xl font-bold">{p.name}</h1>
              <p className="text-sm text-primary-200">{p.code} · {typeLabel(p.type)}</p>
              <div className="mt-1.5"><AvailabilityBadge p={p} /></div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center justify-center gap-2 rounded-lg bg-white px-3 py-2 text-sm font-semibold text-primary-800 hover:bg-primary-50"><Pencil size={14} /> Edit</button>
            <button type="button" onClick={() => setLeave(true)} className="inline-flex items-center justify-center gap-2 rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-white/20"><CalendarPlus size={14} /> Apply leave</button>
            {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center gap-2 rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-white/20"><MessageCircle size={14} /> WhatsApp</a>}
            {p.phone && <a href={`tel:${p.phone}`} className="inline-flex items-center justify-center gap-2 rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-white/20"><Phone size={14} /> Call</a>}
            <button type="button" disabled={toggle.isPending} onClick={() => toggle.mutate(!p.isActive)} className="inline-flex items-center justify-center gap-2 rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-white/20"><Power size={14} /> {p.isActive ? 'Turn off' : 'Turn on'}</button>
            <button type="button" onClick={() => setRemoving(true)} className="inline-flex items-center justify-center gap-2 rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-danger-600"><Trash2 size={14} /> Remove</button>
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className={cn(card, 'p-5 lg:col-span-1')}>
          <h2 className="mb-3 font-semibold text-ink-900">Details</h2>
          <dl className="space-y-2.5 text-sm">
            {[
              ['Phone', p.phone || '—'], ['Email', p.email || '—'], ['Address', p.address || '—'], ['Specialization', p.specialization || '—'],
              ['Experience', p.experienceYears != null ? `${Number(p.experienceYears)} years` : '—'], ['Joined', fmtDate(p.joiningDate)],
              ['Basic salary', Number(p.basicSalaryPaise) ? `${inrExact(Number(p.basicSalaryPaise))} / month` : '—'],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 border-b border-ink-100 pb-2 last:border-0"><dt className="text-ink-500">{k}</dt><dd className="text-right font-medium text-ink-800">{v}</dd></div>
            ))}
          </dl>
          {p.notes && <p className="mt-3 whitespace-pre-wrap rounded-lg bg-ink-50 p-3 text-xs text-ink-600">{p.notes}</p>}
        </section>

        <section className={cn(card, 'p-5 lg:col-span-2')}>
          <h2 className="mb-3 font-semibold text-ink-900">Work</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[['Assigned', p.stats.assigned, 'text-ink-900'], ['Done', p.stats.completed, 'text-success-700'], ['Open', p.stats.pending, 'text-warning-700'], ['In progress', p.stats.active, 'text-primary-700'], ['Done rate', `${rate}%`, 'text-ink-900']].map(([k, v, c]) => (
              <div key={k as string} className="rounded-xl border border-ink-200 p-3 text-center"><p className={cn('text-xl font-bold', c as string)}>{v}</p><p className="text-xs text-ink-500">{k}</p></div>
            ))}
          </div>
          {p.work.length === 0 ? <p className="mt-4 text-sm text-ink-500">No work assigned yet.</p> : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs font-semibold text-ink-500"><tr><th className="py-2 pr-3">Stage</th><th className="py-2 pr-3">Garment</th><th className="py-2 pr-3">Order</th><th className="py-2 pr-3">Delivery</th><th className="py-2">State</th></tr></thead>
                <tbody className="divide-y divide-ink-100">
                  {p.work.slice(0, 10).map((w, i) => (
                    <tr key={`${w.jobId}-${w.stageKey}-${i}`} data-testid="work-row">
                      <td className="py-2 pr-3 font-medium text-ink-800">{stageLabel(w.stageKey)}</td>
                      <td className="py-2 pr-3 text-ink-700">{w.garmentName}<span className="block text-[11px] text-ink-500">{w.jobCode}</span></td>
                      <td className="py-2 pr-3"><Link href={`/app/orders/${w.orderId}`} className="font-semibold text-primary-700 hover:underline">{w.orderCode}</Link></td>
                      <td className="py-2 pr-3 text-ink-700">{fmtDate(w.deliveryDate)}</td>
                      <td className="py-2"><span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', w.state === 'completed' ? 'bg-success-50 text-success-800' : w.state === 'active' ? 'bg-primary-50 text-primary-700' : 'bg-ink-100 text-ink-600')}>{STATE[w.state] ?? w.state}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className={cn(card, 'p-5')}>
          <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold text-ink-900">Leave</h2><button type="button" onClick={() => setBalances(true)} className="text-xs font-semibold text-primary-700 hover:underline">Edit balance</button></div>
          <div className="grid grid-cols-3 gap-2 text-center">
            {[['Casual', p.leaveCasual], ['Sick', p.leaveSick], ['Paid', p.leavePaid]].map(([k, v]) => (
              <div key={k as string} className="rounded-xl bg-ink-50 p-2"><p data-testid={`bal-${String(k).toLowerCase()}`} className="text-lg font-bold text-ink-900">{v}</p><p className="text-[11px] text-ink-500">{k} left</p></div>
            ))}
          </div>
          <ul className="mt-3 divide-y divide-ink-100 text-sm">
            {p.leaves.length === 0 && <li className="py-2 text-ink-500">No leave taken yet.</li>}
            {p.leaves.slice(0, 5).map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-2 py-2">
                <span><span className="font-medium capitalize text-ink-800">{l.type.replace('_', ' ')}</span> <span className="text-xs text-ink-500">{fmtDate(l.startDate)}{l.endDate !== l.startDate ? ` – ${fmtDate(l.endDate)}` : ''} · {Number(l.days)}d</span></span>
                <LeaveStatusBadge status={l.status} />
              </li>
            ))}
          </ul>
          <Link href={`/app/leave?personId=${p.id}`} className="mt-2 inline-block text-sm font-semibold text-primary-700 hover:underline">All leave</Link>
        </section>

        <section className={cn(card, 'p-5')}>
          <h2 className="mb-3 flex items-center gap-2 font-semibold text-ink-900"><CalendarCheck size={16} className="text-primary-600" /> Attendance · {MONTHS[month - 1]}</h2>
          {att.isLoading ? <Loader2 size={16} className="animate-spin text-primary-600" /> : (
            <div className="grid grid-cols-3 gap-2 text-center">
              {counts.map((c) => <div key={c.id} className={cn('rounded-xl border p-2', c.cls)}><p className="text-lg font-bold">{c.n}</p><p className="text-[11px]">{c.label}</p></div>)}
              <div className="rounded-xl border border-ink-200 p-2"><p className="text-lg font-bold text-ink-900">{ot}</p><p className="text-[11px] text-ink-500">OT hours</p></div>
            </div>
          )}
          <Link href={`/app/attendance?view=month&personId=${p.id}`} className="mt-3 inline-block text-sm font-semibold text-primary-700 hover:underline">Open month view</Link>
        </section>

        <section className={cn(card, 'p-5')}>
          <h2 className="mb-3 flex items-center gap-2 font-semibold text-ink-900"><Wallet size={16} className="text-primary-600" /> Salary · {year}</h2>
          {pay.isLoading ? <Loader2 size={16} className="animate-spin text-primary-600" /> : !pay.data?.data.length ? <p className="text-sm text-ink-500">No salary generated this year.</p> : (
            <>
              <div className="grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-xl bg-ink-50 p-2"><p className="font-bold text-ink-900">{inrExact(pay.data.totals.netPaise)}</p><p className="text-ink-500">Earned</p></div>
                <div className="rounded-xl bg-success-50 p-2"><p className="font-bold text-success-800">{inrExact(pay.data.totals.paidPaise)}</p><p className="text-ink-500">Paid</p></div>
                <div className="rounded-xl bg-danger-50 p-2"><p className="font-bold text-danger-800">{inrExact(pay.data.totals.remainingPaise)}</p><p className="text-ink-500">Due</p></div>
              </div>
              <ul className="mt-3 divide-y divide-ink-100 text-sm">
                {pay.data.data.slice(0, 4).map((s) => (
                  <li key={s.id} className="flex justify-between py-2"><span className="text-ink-700">{MONTHS[s.month - 1]}</span><span className="font-semibold text-ink-900">{inrExact(s.netPaise)} <span className="text-xs font-normal capitalize text-ink-500">· {s.paymentStatus}</span></span></li>
                ))}
              </ul>
            </>
          )}
          <Link href={`/app/payroll/${p.id}`} className="mt-2 inline-block text-sm font-semibold text-primary-700 hover:underline">Salary history</Link>
        </section>
      </div>

      {editing && <PersonModal person={p} onClose={() => setEditing(false)} />}
      {leave && <LeaveModal personId={p.id} onClose={() => setLeave(false)} />}
      {balances && <BalanceModal person={p} onClose={() => setBalances(false)} />}
      {removing && <DeletePersonModal person={p} onClose={() => setRemoving(false)} onDone={() => router.push(`/app/staff/${TYPE_SEGMENT[p.type]}`)} />}
    </div>
  );
}

function BalanceModal({ person, onClose }: { person: Person; onClose: () => void }) {
  const refresh = useRefreshStaff();
  const [v, setV] = useState({ leaveCasual: String(person.leaveCasual), leaveSick: String(person.leaveSick), leavePaid: String(person.leavePaid) });
  const [err, setErr] = useState('');
  const save = useMutation({
    mutationFn: () => patch(`/people/${person.id}/leave`, { leaveCasual: Number(v.leaveCasual), leaveSick: Number(v.leaveSick), leavePaid: Number(v.leavePaid) }),
    onSuccess: async () => { await refresh(); toast.success('Leave balance updated'); onClose(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (Object.values(v).some((x) => !/^\d{1,3}$/.test(x.trim()))) return setErr('Enter whole days from 0 to 999');
    setErr('');
    save.mutate();
  };
  return (
    <Modal open onClose={onClose} size="sm" title="Leave balance">
      <form noValidate onSubmit={submit} className="space-y-4 p-5">
        <p className="text-sm text-ink-600">Days left for {person.name} this year. Approving leave takes days from here; cancelling gives them back.</p>
        <div className="grid grid-cols-3 gap-3">
          {([['leaveCasual', 'Casual'], ['leaveSick', 'Sick'], ['leavePaid', 'Paid']] as const).map(([k, l]) => (
            <div key={k}><label htmlFor={`lb-${k}`} className={lbl}>{l}</label><input id={`lb-${k}`} inputMode="numeric" value={v[k]} onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))} className={inp} /></div>
          ))}
        </div>
        <FieldError msg={err} />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btnSecondary}>Cancel</button>
          <button type="submit" disabled={save.isPending} className={btnPrimary}>{save.isPending && <Loader2 size={14} className="animate-spin" />} Save</button>
        </div>
      </form>
    </Modal>
  );
}
