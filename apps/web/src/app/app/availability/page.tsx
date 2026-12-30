'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation } from '@tanstack/react-query';
import { AlertTriangle, CalendarDays, CheckCircle2, Gauge, Lightbulb, Loader2, Plus, Trash2, Users, XCircle } from 'lucide-react';
import { DEPARTMENT_LABEL, addDays, planAvailability, type Department, type LoadStatus, type Plan } from '@bw/domain';
import { get } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { cn } from '@/lib/utils';

interface StaffCapacity {
  id: string; name: string; code: string; type: string; departments: Department[]; isAvailable: boolean;
  workingDays: number; leaveDays: number; capacityHours: number; openStages: number; existingHours: number;
}
interface Capacity { date: string; today: string; workingDays: number; dayHours: number; hoursPerStage: number; staff: StaffCapacity[] }
interface DueOrders {
  date: string; capacity: number; booked: number; available: number; isBusy: boolean;
  orders: { id: string; code: string; status: string; isRush: boolean; customerName: string; garmentCount: number; garmentNames: string | null }[];
}
interface Row { key: number; department: Department; hours: string; overtime: string; priority: '1' | '2' | '3'; splittable: boolean }
interface Result { cap: Capacity; due: DueOrders; plan: Plan; staff: Map<string, StaffCapacity> }

const DEPTS = Object.keys(DEPARTMENT_LABEL) as Department[];
const localToday = () => new Date().toLocaleDateString('en-CA');
const fmtDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
const hrs = (n: number) => `${Math.round(n * 10) / 10}h`;

const STATUS: Record<LoadStatus, { label: string; cls: string; bar: string; icon: typeof CheckCircle2; text: string }> = {
  available: { label: 'Available', cls: 'bg-success-50 text-success-800 border-success-200', bar: 'bg-success-500', icon: CheckCircle2, text: 'The team can take this work by the delivery date.' },
  partial: { label: 'Tight', cls: 'bg-warning-50 text-warning-800 border-warning-200', bar: 'bg-warning-500', icon: AlertTriangle, text: 'It fits, but some people will be close to full. Keep an eye on it.' },
  overloaded: { label: 'Overloaded', cls: 'bg-danger-50 text-danger-800 border-danger-200', bar: 'bg-danger-500', icon: XCircle, text: 'The work does not fit before this date. See the suggestions below.' },
};

let nextKey = 1;
const newRow = (department: Department = 'sewing'): Row => ({ key: nextKey++, department, hours: '', overtime: '0', priority: '2', splittable: false });

export default function AvailabilityPage() {
  const [date, setDate] = useState(() => addDays(localToday(), 7));
  const [perStage, setPerStage] = useState('2');
  const [rows, setRows] = useState<Row[]>(() => [newRow('cutting'), newRow('sewing')]);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const validate = () => {
    const e: Record<string, string> = {};
    if (!date) e.date = 'Choose a delivery date';
    else if (date < localToday()) e.date = 'Choose today or a later date';
    const ps = Number(perStage);
    if (!perStage || !Number.isFinite(ps) || ps < 0.25 || ps > 24) e.perStage = 'Enter 0.25 to 24 hours';
    if (rows.length === 0) e.rows = 'Add at least one task';
    for (const r of rows) {
      const h = Number(r.hours);
      if (!r.hours || !Number.isFinite(h) || h <= 0 || h > 500) e[`h${r.key}`] = 'Enter 0.5 to 500 hours';
      const ot = Number(r.overtime || 0);
      if (!Number.isFinite(ot) || ot < 0 || ot > 200) e[`o${r.key}`] = '0 to 200';
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const run = useMutation({
    mutationFn: async (): Promise<Result> => {
      const [cap, due] = await Promise.all([
        get<Capacity>('/production/capacity', { date, hoursPerStage: perStage }),
        get<DueOrders>('/orders/availability', { date }),
      ]);
      const plan = planAvailability(
        cap.staff.map((s) => ({ id: s.id, name: s.name, departments: s.departments, capacityHours: s.capacityHours, existingHours: s.existingHours })),
        rows.map((r) => ({ id: String(r.key), department: r.department, hours: Number(r.hours) + Number(r.overtime || 0), priority: Number(r.priority), splittable: r.splittable })),
      );
      return { cap, due, plan, staff: new Map(cap.staff.map((s) => [s.id, s])) };
    },
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (validate()) run.mutate();
  };

  const res = run.data;
  const totalHours = useMemo(() => rows.reduce((t, r) => t + (Number(r.hours) || 0) + (Number(r.overtime) || 0), 0), [rows]);
  const input = 'w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-800 outline-none transition focus:border-primary-500 focus:ring-2 focus:ring-primary-500/15';
  const label = 'mb-1 block text-xs font-semibold text-ink-600';

  return (
    <div className="mx-auto max-w-6xl p-4 sm:p-6 lg:p-8">
      <div className="mb-6 flex items-start gap-3">
        <span className="rounded-xl bg-primary-50 p-2.5 text-primary-700 ring-1 ring-primary-100"><Gauge size={22} /></span>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink-900">Check availability</h1>
          <p className="mt-0.5 text-sm text-ink-500">Before you promise a delivery date, see whether your team has room for the work.</p>
        </div>
      </div>

      <form onSubmit={submit} noValidate className="mb-6 rounded-2xl border border-ink-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="av-date" className={label}>Delivery date</label>
            <input id="av-date" type="date" min={localToday()} value={date} onChange={(e) => setDate(e.target.value)} className={cn(input, errors.date && 'border-danger-400')} />
            {errors.date && <p className="mt-1 text-xs font-medium text-danger-600">{errors.date}</p>}
          </div>
          <div>
            <label htmlFor="av-stage" className={label}>Hours for each job a person already has</label>
            <input id="av-stage" type="number" inputMode="decimal" step="0.25" min="0.25" max="24" value={perStage} onChange={(e) => setPerStage(e.target.value)} className={cn(input, errors.perStage && 'border-danger-400')} />
            {errors.perStage ? <p className="mt-1 text-xs font-medium text-danger-600">{errors.perStage}</p> : <p className="mt-1 text-xs text-ink-500">Used to estimate current workload from open job stages.</p>}
          </div>
          <div className="flex items-end">
            <p className="text-sm text-ink-600">New work: <span className="font-semibold text-ink-900">{hrs(totalHours)}</span> across {rows.length} task{rows.length === 1 ? '' : 's'}</p>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-ink-200">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-ink-50 text-left text-xs font-semibold uppercase tracking-wide text-ink-500">
              <tr>
                <th className="px-3 py-2.5">Department</th>
                <th className="px-3 py-2.5">Estimated hours</th>
                <th className="px-3 py-2.5">Overtime hours</th>
                <th className="px-3 py-2.5">Priority</th>
                <th className="px-3 py-2.5">Can be shared</th>
                <th className="px-3 py-2.5"><span className="sr-only">Remove</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {rows.map((r, i) => (
                <tr key={r.key} data-testid="task-row">
                  <td className="px-3 py-2">
                    <select aria-label={`Department for task ${i + 1}`} value={r.department} onChange={(e) => update(r.key, { department: e.target.value as Department })} className={input}>
                      {DEPTS.map((d) => <option key={d} value={d}>{DEPARTMENT_LABEL[d]}</option>)}
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <input aria-label={`Estimated hours for task ${i + 1}`} type="number" inputMode="decimal" step="0.5" min="0.5" value={r.hours} onChange={(e) => update(r.key, { hours: e.target.value })} className={cn(input, errors[`h${r.key}`] && 'border-danger-400')} placeholder="e.g. 6" />
                    {errors[`h${r.key}`] && <p className="mt-1 text-xs font-medium text-danger-600">{errors[`h${r.key}`]}</p>}
                  </td>
                  <td className="px-3 py-2">
                    <input aria-label={`Overtime hours for task ${i + 1}`} type="number" inputMode="decimal" step="0.5" min="0" value={r.overtime} onChange={(e) => update(r.key, { overtime: e.target.value })} className={cn(input, errors[`o${r.key}`] && 'border-danger-400')} />
                    {errors[`o${r.key}`] && <p className="mt-1 text-xs font-medium text-danger-600">{errors[`o${r.key}`]}</p>}
                  </td>
                  <td className="px-3 py-2">
                    <select aria-label={`Priority for task ${i + 1}`} value={r.priority} onChange={(e) => update(r.key, { priority: e.target.value as Row['priority'] })} className={input}>
                      <option value="3">High</option>
                      <option value="2">Normal</option>
                      <option value="1">Low</option>
                    </select>
                  </td>
                  <td className="px-3 py-2">
                    <label className="inline-flex items-center gap-2 text-ink-700">
                      <input type="checkbox" checked={r.splittable} onChange={(e) => update(r.key, { splittable: e.target.checked })} className="h-4 w-4 rounded border-ink-300 accent-primary-600" />
                      Split between two
                    </label>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button type="button" onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} className="rounded-lg p-2 text-ink-500 transition hover:bg-danger-50 hover:text-danger-600" aria-label={`Remove task ${i + 1}`}>
                      <Trash2 size={16} />
                    </button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr><td colSpan={6} className="px-3 py-6 text-center text-sm text-ink-500">No tasks yet. Add the work this order needs.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {errors.rows && <p className="mt-2 text-xs font-medium text-danger-600">{errors.rows}</p>}

        <div className="mt-4 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <button type="button" onClick={() => setRows((rs) => [...rs, newRow()])} className="inline-flex items-center justify-center gap-2 rounded-lg border border-ink-200 bg-white px-4 py-2 text-sm font-semibold text-ink-700 transition hover:border-primary-300 hover:text-primary-700">
            <Plus size={16} /> Add task
          </button>
          <button type="submit" disabled={run.isPending} className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-primary-800 disabled:opacity-60">
            {run.isPending ? <Loader2 size={16} className="animate-spin" /> : <Gauge size={16} />} Check availability
          </button>
        </div>
      </form>

      {run.isError && (
        <div role="alert" className="mb-6 rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm font-medium text-danger-800">{errorMessage(run.error)}</div>
      )}

      {res && <Results res={res} />}
    </div>
  );
}

function Results({ res }: { res: Result }) {
  const { cap, due, plan } = res;
  const st = STATUS[plan.overall];
  const people = plan.people.filter((p) => p.addedHours > 0 || p.existingHours > 0 || p.capacityHours > 0);
  return (
    <section aria-label="Availability result" className="space-y-6">
      <div className={cn('flex flex-col gap-3 rounded-2xl border p-5 sm:flex-row sm:items-center sm:justify-between', st.cls)}>
        <div className="flex items-start gap-3">
          <st.icon size={26} className="mt-0.5 shrink-0" />
          <div>
            <p className="text-lg font-bold" data-testid="overall">{st.label}</p>
            <p className="text-sm opacity-90">{st.text}</p>
          </div>
        </div>
        <p className="text-sm font-medium sm:text-right">
          {cap.workingDays} working day{cap.workingDays === 1 ? '' : 's'} until {fmtDate(cap.date)}<br />
          <span className="opacity-80">{cap.dayHours}h a day, weekly offs, holidays and approved leave left out</span>
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-ink-200 bg-white p-5 shadow-sm">
          <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-ink-900"><Users size={18} className="text-primary-600" /> Suggested assignment</h2>
          <ul className="divide-y divide-ink-100">
            {plan.assignments.map((a, i) => (
              <li key={a.taskId} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm" data-testid="assignment">
                <span className="font-medium text-ink-800">Task {i + 1} · {DEPARTMENT_LABEL[a.department]} · {hrs(a.hours)}</span>
                {a.assignees.length === 0 ? (
                  <span className="rounded-full bg-danger-50 px-2.5 py-0.5 text-xs font-semibold text-danger-700 ring-1 ring-danger-200">Nobody in this department</span>
                ) : (
                  <span className="text-ink-600">{a.assignees.map((x) => `${x.name} (${hrs(x.hours)})`).join(' + ')}</span>
                )}
              </li>
            ))}
          </ul>
          {plan.recommendations.length > 0 && (
            <div className="mt-4 rounded-xl border border-warning-200 bg-warning-50 p-3">
              <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-warning-800"><Lightbulb size={14} /> Suggestions</p>
              <ul className="space-y-1 text-sm text-warning-900">{plan.recommendations.map((r) => <li key={r} data-testid="recommendation">{r}</li>)}</ul>
            </div>
          )}
          {plan.unstaffed.length > 0 && (
            <p className="mt-3 text-sm text-danger-700">Add staff for {plan.unstaffed.map((d) => DEPARTMENT_LABEL[d]).join(', ')} under Employee management, or send the work out from Outsourcing.</p>
          )}
        </div>

        <div className="rounded-2xl border border-ink-200 bg-white p-5 shadow-sm">
          <h2 className="mb-3 flex items-center gap-2 text-base font-semibold text-ink-900"><CalendarDays size={18} className="text-primary-600" /> Orders already due {fmtDate(due.date)}</h2>
          <p className="mb-3 text-sm text-ink-600">
            <span className="font-semibold text-ink-900" data-testid="booked">{due.booked}</span> of {due.capacity} delivery slots booked
            {due.isBusy ? <span className="ml-2 rounded-full bg-danger-50 px-2 py-0.5 text-xs font-semibold text-danger-700 ring-1 ring-danger-200">Fully booked</span> : <span className="ml-2 rounded-full bg-success-50 px-2 py-0.5 text-xs font-semibold text-success-700 ring-1 ring-success-200">{due.available} free</span>}
          </p>
          {due.orders.length === 0 ? (
            <p className="rounded-xl bg-ink-50 p-4 text-center text-sm text-ink-500">No other orders are due that day.</p>
          ) : (
            <ul className="max-h-64 divide-y divide-ink-100 overflow-y-auto styled-scrollbar">
              {due.orders.map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <Link href={`/app/orders/${o.id}`} className="font-mono font-semibold text-primary-700 hover:underline">{o.code}</Link>
                  <span className="truncate text-ink-600">{o.customerName} · {o.garmentCount} garment{o.garmentCount === 1 ? '' : 's'}</span>
                  {o.isRush && <span className="rounded-full bg-warning-50 px-2 py-0.5 text-[11px] font-semibold text-warning-800 ring-1 ring-warning-200">Rush</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-ink-200 bg-white shadow-sm">
        <div className="border-b border-ink-100 px-5 py-4">
          <h2 className="text-base font-semibold text-ink-900">Team load until the delivery date</h2>
          <p className="text-xs text-ink-500">Current work is counted at {cap.hoursPerStage}h for each open job stage a person holds.</p>
        </div>
        {people.length === 0 ? (
          <p className="p-6 text-center text-sm text-ink-500">No production staff yet. Add tailors, cutting masters and others under Employee management.</p>
        ) : (
          <ul className="divide-y divide-ink-100">
            {people.map((p) => {
              const s = res.staff.get(p.id);
              const pct = Number.isFinite(p.ratio) ? Math.min(100, Math.round(p.ratio * 100)) : 100;
              const ps = STATUS[p.status];
              return (
                <li key={p.id} className="grid gap-2 px-5 py-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,2fr)_auto] sm:items-center" data-testid="person-load">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink-900">{p.name}</p>
                    <p className="truncate text-xs text-ink-500">
                      {p.departments.map((d) => DEPARTMENT_LABEL[d]).join(', ')}
                      {s && !s.isAvailable ? ' · marked unavailable' : s && s.leaveDays > 0 ? ` · ${s.leaveDays} day${s.leaveDays === 1 ? '' : 's'} leave` : ''}
                    </p>
                  </div>
                  <div>
                    <div className="h-2 overflow-hidden rounded-full bg-ink-100"><div className={cn('h-full rounded-full', ps.bar)} style={{ width: `${pct}%` }} /></div>
                    <p className="mt-1 text-xs text-ink-500">{hrs(p.existingHours)} current + {hrs(p.addedHours)} new of {hrs(p.capacityHours)}</p>
                  </div>
                  <span className={cn('w-fit rounded-full border px-2.5 py-0.5 text-xs font-semibold', ps.cls)}>{p.capacityHours > 0 ? `${Number.isFinite(p.ratio) ? Math.round(p.ratio * 100) : '—'}% · ${ps.label}` : 'No hours'}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
