'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useMutation, useQuery } from '@tanstack/react-query';
import { FileText, History, Inbox, Loader2, Lock, RefreshCw, Search, Settings, Unlock, Wallet, Zap } from 'lucide-react';
import toast from 'react-hot-toast';
import { isoDateInTz } from '@bw/domain';
import { get, post } from '@/lib/api';
import { errorMessage, useDebounced } from '@/lib/hooks';
import { inrExact } from '@/lib/format';
import { useMe } from '@/lib/queries';
import { TONES } from '@/lib/theme';
import { btnPrimary, btnSecondary, card, iconBtn, selectCls } from '@/lib/styles';
import { cn } from '@/lib/utils';
import { MONTHS } from '@/components/hr/shared';
import { PayBadge, PayModal, SettingsModal, SlipModal, UnlockModal, deductionsOf, type SalaryRow } from '@/components/hr/payroll';
import { PLURAL, STAFF_TYPES, useRefreshStaff } from '@/components/staff/shared';

interface PayrollList {
  month: number; year: number; data: SalaryRow[];
  totals: { employees: number; grossPaise: number; netPaise: number; paidPaise: number; remainingPaise: number; locked: number; paid: number; partial: number; unpaid: number; notGenerated: number };
}

/** Payroll & Salary (live SalaryManagement): generate from attendance, pay, slips, lock. */
export default function PayrollPage() {
  return <Suspense fallback={<div className="flex justify-center p-16 text-ink-400"><Loader2 className="animate-spin" /></div>}><Payroll /></Suspense>;
}

function Payroll() {
  const { data: me } = useMe();
  const sp = useSearchParams();
  const today = isoDateInTz(new Date(), me?.settings?.timezone ?? 'Asia/Kolkata');
  // ?month=11&year=2026 (e.g. from a payroll reminder) opens that month.
  const qm = Number(sp.get('month'));
  const qy = Number(sp.get('year'));
  const linked = Number.isInteger(qm) && qm >= 1 && qm <= 12 && Number.isInteger(qy) && qy >= 2000 && qy <= 2100;
  const [month, setMonth] = useState(linked ? qm : Number(today.slice(5, 7)));
  const [year, setYear] = useState(linked ? qy : Number(today.slice(0, 4)));
  const [search, setSearch] = useState('');
  const [type, setType] = useState('all');
  const [status, setStatus] = useState('all');
  const [settings, setSettings] = useState(false);
  const [paying, setPaying] = useState<SalaryRow | null>(null);
  const [slip, setSlip] = useState<SalaryRow | null>(null);
  const [unlocking, setUnlocking] = useState<SalaryRow | null>(null);
  const refresh = useRefreshStaff();
  const q = useDebounced(search.trim(), 300);

  const list = useQuery({ queryKey: ['payroll', 'list', month, year, type, status, q], queryFn: () => get<PayrollList>('/payroll', { month, year, type, status, search: q || undefined }) });
  const generate = useMutation({
    mutationFn: () => post<{ count: number; skippedLocked: string[] }>('/payroll/generate', { month, year }),
    onSuccess: async (r) => { await refresh(); toast.success(`Salary worked out for ${r.count} staff${r.skippedLocked.length ? ` · ${r.skippedLocked.length} locked left as they are` : ''}`); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const recalc = useMutation({
    mutationFn: (r: SalaryRow) => get<SalaryRow>(`/payroll/${r.id}/live`, { save: 'true' }),
    onSuccess: async (r) => { await refresh(); toast.success(`${r.personName}'s salary updated from attendance`); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const lock = useMutation({
    mutationFn: (r: SalaryRow) => post(`/payroll/${r.id}/lock`),
    onSuccess: async () => { await refresh(); toast.success('Payroll locked'); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const t = list.data?.totals;
  const rows = list.data?.data ?? [];
  const thisYear = Number(today.slice(0, 4));
  const kpis = [
    { label: 'Staff on payroll', v: t ? String(t.employees) : '…', tone: 'primary' as const },
    { label: 'Total salary', v: t ? inrExact(t.netPaise) : '…', tone: 'secondary' as const },
    { label: 'Paid', v: t ? inrExact(t.paidPaise) : '…', tone: 'success' as const },
    { label: 'Still to pay', v: t ? inrExact(t.remainingPaise) : '…', tone: 'danger' as const },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl"><Wallet className="text-primary-600" size={28} /> Payroll &amp; Salary</h1>
          <p className="mt-1 text-sm text-ink-500">Salaries worked out from attendance, paid into Banking, with slips for each person.</p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <select aria-label="Month" value={month} onChange={(e) => setMonth(Number(e.target.value))} className={selectCls}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
          <select aria-label="Year" value={year} onChange={(e) => setYear(Number(e.target.value))} className={selectCls}>{[thisYear - 2, thisYear - 1, thisYear, thisYear + 1].map((y) => <option key={y} value={y}>{y}</option>)}</select>
          <button type="button" onClick={() => setSettings(true)} className={btnSecondary}><Settings size={16} /> Settings</button>
          <button type="button" disabled={generate.isPending} onClick={() => generate.mutate()} className={cn(btnPrimary, 'whitespace-nowrap')}>{generate.isPending ? <Loader2 size={16} className="animate-spin" /> : <Zap size={16} />} {rows.length ? 'Recalculate all' : 'Generate salary'}</button>
        </div>
      </div>

      {!!t?.notGenerated && (
        <div role="status" className="flex flex-col gap-2 rounded-xl border border-warning-200 bg-warning-50 p-4 text-sm text-warning-800 sm:flex-row sm:items-center sm:justify-between">
          <span><b>{t.notGenerated}</b> active staff have no salary for {MONTHS[month - 1]} {year} yet.</span>
          <button type="button" disabled={generate.isPending} onClick={() => generate.mutate()} className="font-semibold underline">Generate now</button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.label} className={cn(card, 'p-4')}>
            <p className="text-xs font-semibold" style={{ color: TONES[k.tone].text }}>{k.label}</p>
            <p data-testid={`kpi-${k.tone}`} className="mt-1 truncate text-xl font-bold text-ink-900">{k.v}</p>
          </div>
        ))}
      </div>

      <div className={cn(card, 'flex flex-col gap-3 p-4 sm:flex-row sm:items-center')}>
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search payroll" placeholder="Search name or code..." className="w-full rounded-lg border border-ink-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/15" />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <select aria-label="Role" value={type} onChange={(e) => setType(e.target.value)} className={selectCls}><option value="all">All roles</option>{STAFF_TYPES.map((s) => <option key={s} value={s}>{PLURAL[s]}</option>)}</select>
          <select aria-label="Payment status" value={status} onChange={(e) => setStatus(e.target.value)} className={selectCls}><option value="all">All payments</option><option value="unpaid">Unpaid</option><option value="partial">Part paid</option><option value="paid">Paid</option></select>
        </div>
      </div>

      {list.isError && <div role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm text-danger-800">{errorMessage(list.error)}</div>}
      {list.isLoading ? (
        <div className={cn(card, 'flex items-center justify-center gap-2 p-12 text-sm text-ink-500')}><Loader2 size={18} className="animate-spin text-primary-600" /> Loading...</div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-ink-300 bg-white p-12 text-center">
          <Inbox size={36} className="text-ink-400" />
          <p className="font-semibold text-ink-700">No salary for {MONTHS[month - 1]} {year}</p>
          <p className="text-sm text-ink-500">Generate salary to work it out from attendance.</p>
        </div>
      ) : (
        <div className={cn(card, 'overflow-hidden')}>
          <ul className="divide-y divide-ink-100">
            {rows.map((r) => {
              const a = r.attendance ?? {};
              return (
                <li key={r.id} data-testid="pay-row" className="grid gap-3 p-4 lg:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_minmax(0,16rem)_auto] lg:items-center">
                  <div className="min-w-0">
                    <Link href={`/app/staff/${r.personId}`} className="font-semibold text-ink-900 hover:text-primary-700">{r.personName}</Link>
                    <p className="text-xs text-ink-500">{r.personCode} · {r.typeLabel}</p>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-600">
                    <span>P <b className="text-success-700">{a.present ?? 0}</b></span><span>A <b className="text-danger-700">{a.absent ?? 0}</b></span>
                    <span>LV <b>{a.leave ?? 0}</b></span><span>HD <b>{a.halfDay ?? 0}</b></span><span>Late <b>{a.late ?? 0}</b></span><span>OT <b>{a.overtimeHours ?? 0}h</b></span>
                    <span className="w-full text-ink-500">Basic {inrExact(r.basicPaise)} · OT pay {inrExact(Number(r.components?.overtimePaise ?? 0))} · Deductions {inrExact(deductionsOf(r.components ?? {}))}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center text-xs">
                    <div><p className="font-bold text-ink-900">{inrExact(r.netPaise)}</p><p className="text-ink-500">Net</p></div>
                    <div><p className="font-bold text-success-700">{inrExact(r.paidPaise)}</p><p className="text-ink-500">Paid</p></div>
                    <div><p className="font-bold text-danger-700">{inrExact(r.remainingPaise)}</p><p className="text-ink-500">Due</p></div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 lg:justify-end">
                    <span className="flex items-center gap-1"><PayBadge status={r.paymentStatus} netPaise={Number(r.netPaise)} />{r.locked && <Lock size={14} className="text-ink-500" aria-label="Locked" />}</span>
                    <div className="flex gap-0.5">
                      {r.remainingPaise > 0 && <button type="button" onClick={() => setPaying(r)} className="inline-flex items-center gap-1 rounded-lg bg-primary-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-800"><Wallet size={14} /> Pay</button>}
                      <button type="button" onClick={() => setSlip(r)} aria-label={`Slip for ${r.personName}`} title="Salary slip" className={iconBtn}><FileText size={16} /></button>
                      {!r.locked && <button type="button" disabled={recalc.isPending} onClick={() => recalc.mutate(r)} aria-label={`Recalculate ${r.personName}`} title="Recalculate from attendance" className={iconBtn}><RefreshCw size={16} /></button>}
                      {r.locked
                        ? <button type="button" onClick={() => setUnlocking(r)} aria-label={`Unlock ${r.personName}`} title="Unlock" className={iconBtn}><Unlock size={16} /></button>
                        : <button type="button" disabled={lock.isPending || r.paidPaise <= 0} onClick={() => lock.mutate(r)} aria-label={`Lock ${r.personName}`} title={r.paidPaise <= 0 ? 'Pay something before locking' : 'Finalise and lock'} className={cn(iconBtn, 'disabled:opacity-30')}><Lock size={16} /></button>}
                      <Link href={`/app/payroll/${r.personId}`} aria-label={`History for ${r.personName}`} title="Salary history" className={iconBtn}><History size={16} /></Link>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {settings && <SettingsModal month={month} year={year} onClose={() => setSettings(false)} />}
      {paying && <PayModal row={paying} onClose={() => setPaying(null)} />}
      {slip && <SlipModal personId={slip.personId} month={slip.month} year={slip.year} onClose={() => setSlip(null)} />}
      {unlocking && <UnlockModal row={unlocking} onClose={() => setUnlocking(null)} />}
    </div>
  );
}
