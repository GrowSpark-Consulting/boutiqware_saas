'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Download, FileText, Loader2, Plus, Settings, Trash2, Unlock, Wallet } from 'lucide-react';
import toast from 'react-hot-toast';
import { PAYMENT_METHOD_LABELS } from '@bw/domain';
import { download, get, post, put } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { inrExact } from '@/lib/format';
import { btnPrimary, btnSecondary, inp, lbl, paiseInput, toPaise } from '@/lib/styles';
import { cn } from '@/lib/utils';
import { Modal } from '@/components/ui/modal';
import { FieldError } from '@/components/ui/field-error';
import { useRefreshStaff, fmtDate } from '@/components/staff/shared';
import { MONTHS } from './shared';

export interface SalaryRow {
  id: string; personId: string; personCode: string; personName: string; personType: string; typeLabel: string; department: string;
  month: number; year: number; basicPaise: number; grossPaise: number; netPaise: number; paidPaise: number; remainingPaise: number;
  paymentStatus: 'paid' | 'partial' | 'unpaid'; locked: boolean; currentBasicPaise?: number;
  components: Record<string, number>; attendance: Record<string, number>;
}
export interface SalaryPayment { id: string; type: string; typeLabel: string; amountPaise: number; method: string; refNumber: string; paidAt: string; notes: string | null }

export const PAY_STATUS: Record<string, { label: string; cls: string }> = {
  paid: { label: 'Paid', cls: 'border-success-200 bg-success-50 text-success-800' },
  partial: { label: 'Part paid', cls: 'border-warning-200 bg-warning-50 text-warning-800' },
  unpaid: { label: 'Unpaid', cls: 'border-danger-200 bg-danger-50 text-danger-800' },
};
export function PayBadge({ status, netPaise }: { status: string; netPaise?: number }) {
  if (netPaise === 0) return <span className="inline-flex rounded-full border border-ink-200 bg-ink-100 px-2 py-0.5 text-[11px] font-semibold text-ink-600">Nothing due</span>;
  const s = PAY_STATUS[status] ?? PAY_STATUS.unpaid!;
  return <span className={cn('inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold', s.cls)}>{s.label}</span>;
}
export const deductionsOf = (c: Record<string, number>) =>
  Number(c.absentDeductionPaise ?? 0) + Number(c.halfDayDeductionPaise ?? 0) + Number(c.latePenaltyPaise ?? 0) + Number(c.taxPaise ?? 0);

const METHODS = ['cash', 'upi', 'bank_transfer', 'card'] as const;
const PAY_TYPES = [['payroll_salary', 'Salary'], ['advance_salary', 'Advance salary'], ['bonus', 'Bonus'], ['overtime', 'Overtime'], ['incentive', 'Incentive']] as const;

/** Pay part or all of a month's salary. Payroll also writes the Banking expense. */
export function PayModal({ row, onClose }: { row: SalaryRow; onClose: () => void }) {
  const refresh = useRefreshStaff();
  const [amount, setAmount] = useState(paiseInput(row.remainingPaise));
  const [type, setType] = useState<string>('payroll_salary');
  const [method, setMethod] = useState<string>('cash');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState('');
  const pay = useMutation({
    mutationFn: (amountPaise: number) => post('/payroll/pay', { salaryId: row.id, type, amountPaise, method, notes: notes.trim() || null }),
    onSuccess: async () => { await refresh(); toast.success(`Paid ${row.personName} · added to Banking expenses`); onClose(); },
    onError: (e) => setErr(errorMessage(e)),
  });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const p = toPaise(amount);
    if (p === null || p < 100) return setErr('Enter an amount of at least ₹1');
    if (p > row.remainingPaise) return setErr(`Only ${inrExact(row.remainingPaise)} is left to pay`);
    setErr('');
    pay.mutate(p);
  };
  return (
    <Modal open onClose={onClose} title={`Pay ${row.personName}`} icon={<Wallet size={20} className="text-primary-600" />}>
      <form noValidate onSubmit={submit} className="space-y-4 p-5">
        <div className="grid grid-cols-3 gap-2 rounded-xl border border-ink-200 bg-ink-50 p-3 text-center">
          <div><p className="text-[11px] font-semibold text-ink-500">Net salary</p><p className="font-bold text-ink-900">{inrExact(row.netPaise)}</p></div>
          <div><p className="text-[11px] font-semibold text-ink-500">Paid</p><p className="font-bold text-success-700">{inrExact(row.paidPaise)}</p></div>
          <div><p className="text-[11px] font-semibold text-ink-500">Left</p><p className="font-bold text-danger-700">{inrExact(row.remainingPaise)}</p></div>
        </div>
        <p className="text-xs text-ink-500">{MONTHS[row.month - 1]} {row.year}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div><label htmlFor="py-type" className={lbl}>Payment type</label><select id="py-type" value={type} onChange={(e) => setType(e.target.value)} className={inp}>{PAY_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          <div><label htmlFor="py-amount" className={lbl}>Amount (₹) <span className="text-danger-600">*</span></label><input id="py-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={inp} /></div>
        </div>
        <div>
          <span className={lbl}>Payment method</span>
          <div role="radiogroup" aria-label="Payment method" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {METHODS.map((m) => (
              <button key={m} type="button" role="radio" aria-checked={method === m} onClick={() => setMethod(m)} className={cn('rounded-lg border px-2 py-2 text-xs font-semibold', method === m ? 'border-primary-500 bg-primary-50 text-primary-800 ring-2 ring-primary-500/15' : 'border-ink-200 text-ink-600 hover:border-primary-300')}>{PAYMENT_METHOD_LABELS[m]}</button>
            ))}
          </div>
        </div>
        <div><label htmlFor="py-notes" className={lbl}>Notes</label><input id="py-notes" value={notes} maxLength={200} onChange={(e) => setNotes(e.target.value)} className={inp} /></div>
        <FieldError msg={err} />
        <div className="flex justify-end gap-2 border-t border-ink-100 pt-4">
          <button type="button" onClick={onClose} className={btnSecondary}>Cancel</button>
          <button type="submit" disabled={pay.isPending} className={btnPrimary}>{pay.isPending && <Loader2 size={14} className="animate-spin" />} Pay</button>
        </div>
      </form>
    </Modal>
  );
}

interface Slip {
  employee: { name: string; code: string; typeLabel: string; joiningDate: string | null };
  payroll: { month: number; year: number; paidPaise: number; remainingPaise: number; paymentStatus: string; isLocked: boolean; payableDays: number };
  earnings: { label: string; amountPaise: number }[];
  deductions: { label: string; amountPaise: number }[];
  grossEarningsPaise: number; totalDeductionsPaise: number; netPayablePaise: number;
  attendance: { present: number; absent: number; leave: number; halfDay: number; late: number; overtime: number };
  transactions: SalaryPayment[];
  slipRefNumber: string;
}

/** Salary slip on screen, with the PDF the shop can print or send. */
export function SlipModal({ personId, month, year, onClose }: { personId: string; month: number; year: number; onClose: () => void }) {
  const q = useQuery({ queryKey: ['payroll', 'slip', personId, month, year], queryFn: () => get<Slip>(`/payroll/slip/${personId}/${month}/${year}`) });
  const [busy, setBusy] = useState(false);
  const s = q.data;
  const pdf = async () => {
    setBusy(true);
    try { await download(`/payroll/slip/${personId}/${month}/${year}/pdf`, `Salary_${s?.employee.code ?? ''}_${year}-${String(month).padStart(2, '0')}.pdf`); }
    catch (e) { toast.error(errorMessage(e)); }
    finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} size="lg" title="Salary slip" icon={<FileText size={20} className="text-primary-600" />}>
      <div className="space-y-4 p-5">
        {q.isLoading && <Loader2 size={18} className="animate-spin text-primary-600" />}
        {q.isError && <p role="alert" className="text-sm text-danger-600">{errorMessage(q.error)}</p>}
        {s && (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><p className="text-lg font-bold text-ink-900">{s.employee.name}</p><p className="text-xs text-ink-500">{s.employee.code} · {s.employee.typeLabel} · {MONTHS[s.payroll.month - 1]} {s.payroll.year}</p></div>
              <div className="text-right"><PayBadge status={s.payroll.paymentStatus} /><p className="mt-1 text-[11px] text-ink-500">{s.slipRefNumber}</p></div>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center text-xs sm:grid-cols-6">
              {[['Present', s.attendance.present], ['Absent', s.attendance.absent], ['Leave', s.attendance.leave], ['Half day', s.attendance.halfDay], ['Late', s.attendance.late], ['OT hrs', s.attendance.overtime]].map(([k, v]) => (
                <div key={k as string} className="rounded-lg bg-ink-50 p-2"><p className="text-base font-bold text-ink-900">{v}</p><p className="text-ink-500">{k}</p></div>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Lines title="Earnings" rows={s.earnings} total={s.grossEarningsPaise} tone="text-success-700" />
              <Lines title="Deductions" rows={s.deductions} total={s.totalDeductionsPaise} tone="text-danger-700" />
            </div>
            <div className="flex items-center justify-between rounded-xl bg-primary-800 p-4 text-white"><span className="font-semibold">Net payable</span><span data-testid="slip-net" className="text-2xl font-bold">{inrExact(s.netPayablePaise)}</span></div>
            {s.transactions.length > 0 && (
              <div>
                <p className="mb-1 text-xs font-semibold text-ink-600">Payments</p>
                <ul className="divide-y divide-ink-100 text-sm">
                  {s.transactions.map((t) => <li key={t.id} className="flex justify-between py-1.5"><span className="text-ink-700">{fmtDate(t.paidAt)} · {t.typeLabel} · {PAYMENT_METHOD_LABELS[t.method] ?? t.method}</span><span className="font-semibold text-ink-900">{inrExact(t.amountPaise)}</span></li>)}
                </ul>
              </div>
            )}
            <div className="flex justify-end"><button type="button" onClick={pdf} disabled={busy} className={btnPrimary}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Download PDF</button></div>
          </>
        )}
      </div>
    </Modal>
  );
}

function Lines({ title, rows, total, tone }: { title: string; rows: { label: string; amountPaise: number }[]; total: number; tone: string }) {
  return (
    <div className="rounded-xl border border-ink-200 p-3">
      <p className="mb-2 text-xs font-semibold text-ink-600">{title}</p>
      {rows.length === 0 ? <p className="text-sm text-ink-500">None</p> : rows.map((r) => <div key={r.label} className="flex justify-between py-1 text-sm"><span className="text-ink-700">{r.label}</span><span className="font-medium text-ink-900">{inrExact(r.amountPaise)}</span></div>)}
      <div className="mt-1 flex justify-between border-t border-ink-100 pt-1.5 text-sm font-semibold"><span>Total</span><span className={tone}>{inrExact(total)}</span></div>
    </div>
  );
}

export function UnlockModal({ row, onClose }: { row: SalaryRow; onClose: () => void }) {
  const refresh = useRefreshStaff();
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const go = useMutation({
    mutationFn: () => post(`/payroll/${row.id}/unlock`, { reason: reason.trim() }),
    onSuccess: async () => { await refresh(); toast.success('Payroll unlocked'); onClose(); },
    onError: (e) => setErr(errorMessage(e)),
  });
  return (
    <Modal open onClose={onClose} size="sm" title="Unlock payroll" icon={<Unlock size={20} className="text-warning-600" />}>
      <form noValidate onSubmit={(e) => { e.preventDefault(); if (reason.trim().length < 2) return setErr('Give a reason for unlocking'); go.mutate(); }} className="space-y-4 p-5">
        <p className="text-sm text-ink-700">Unlock {row.personName}&apos;s {MONTHS[row.month - 1]} salary? It can then be recalculated from attendance. The reason goes in the activity log.</p>
        <div><label htmlFor="ul-reason" className={lbl}>Reason <span className="text-danger-600">*</span></label><input id="ul-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} className={inp} /><FieldError msg={err} /></div>
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className={btnSecondary}>Cancel</button><button type="submit" disabled={go.isPending} className={btnPrimary}>{go.isPending && <Loader2 size={14} className="animate-spin" />} Unlock</button></div>
      </form>
    </Modal>
  );
}

interface Config { scope: 'builtin' | 'default' | 'month'; workingDays: number; weeklyOffs: number[]; holidays: { date: string; name: string }[]; overtimeRatePaise: number; latePenaltyPaise: number; taxPercent: number | string; minOvertimeThreshold: number | string; maxOvertimePerDay: number | string }
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Working days, weekly offs, holidays, overtime, late penalty and tax: for one month or as the shop default. */
export function SettingsModal({ month, year, onClose }: { month: number; year: number; onClose: () => void }) {
  const q = useQuery({ queryKey: ['payroll', 'config', month, year], queryFn: () => get<Config>('/payroll/config', { month, year }) });
  return (
    <Modal open onClose={onClose} size="lg" title="Payroll settings" icon={<Settings size={20} className="text-primary-600" />}>
      {q.isLoading || !q.data ? <div className="p-5"><Loader2 size={18} className="animate-spin text-primary-600" /></div> : <SettingsForm cfg={q.data} month={month} year={year} onClose={onClose} />}
    </Modal>
  );
}

function SettingsForm({ cfg, month, year, onClose }: { cfg: Config; month: number; year: number; onClose: () => void }) {
  const refresh = useRefreshStaff();
  const [scope, setScope] = useState<'month' | 'default'>(cfg.scope === 'month' ? 'month' : 'default');
  const [f, setF] = useState({
    workingDays: String(cfg.workingDays), weeklyOffs: cfg.weeklyOffs.map(Number), holidays: cfg.holidays ?? [],
    ot: paiseInput(Number(cfg.overtimeRatePaise)), late: paiseInput(Number(cfg.latePenaltyPaise)), tax: String(Number(cfg.taxPercent)),
    minOt: String(Number(cfg.minOvertimeThreshold)), maxOt: String(Number(cfg.maxOvertimePerDay)),
  });
  const [hol, setHol] = useState({ date: '', name: '' });
  const [err, setErr] = useState('');
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => put('/payroll/config', body),
    onSuccess: async () => { await refresh(); toast.success('Payroll settings saved. Generate salary again to apply them.'); onClose(); },
    onError: (e) => setErr(errorMessage(e)),
  });
  const num = (v: string, max: number) => /^\d{1,3}(\.\d{1,2})?$/.test(v.trim()) && Number(v) <= max;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const ot = toPaise(f.ot), late = toPaise(f.late);
    if (!/^\d{1,2}$/.test(f.workingDays) || Number(f.workingDays) < 1 || Number(f.workingDays) > 31) return setErr('Working days must be 1 to 31');
    if (ot === null || late === null) return setErr('Enter rupee amounts like 100 or 100.50');
    if (!num(f.tax, 100)) return setErr('Tax must be 0 to 100 %');
    if (!num(f.minOt, 24) || !num(f.maxOt, 24)) return setErr('Overtime hours must be 0 to 24');
    setErr('');
    save.mutate({
      ...(scope === 'month' ? { month, year } : { month: null, year: null }),
      workingDays: Number(f.workingDays), weeklyOffs: f.weeklyOffs, holidays: f.holidays,
      overtimeRatePaise: ot, latePenaltyPaise: late, taxPercent: Number(f.tax), minOvertimeThreshold: Number(f.minOt), maxOvertimePerDay: Number(f.maxOt),
    });
  };
  const field = (k: 'workingDays' | 'ot' | 'late' | 'tax' | 'minOt' | 'maxOt', label: string, hint: string) => (
    <div><label htmlFor={`pc-${k}`} className={lbl}>{label}</label><input id={`pc-${k}`} inputMode="decimal" value={f[k]} onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))} className={inp} /><p className="mt-0.5 text-[11px] text-ink-500">{hint}</p></div>
  );
  return (
    <form noValidate onSubmit={submit} className="space-y-4 p-5">
      <div role="radiogroup" aria-label="Applies to" className="grid grid-cols-2 gap-2">
        {([['default', 'Every month (default)'], ['month', `Only ${MONTHS[month - 1]} ${year}`]] as const).map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={scope === v} onClick={() => setScope(v)} className={cn('rounded-lg border px-3 py-2 text-sm font-semibold', scope === v ? 'border-primary-500 bg-primary-50 text-primary-800' : 'border-ink-200 text-ink-600')}>{l}</button>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {field('workingDays', 'Working days / month', 'Used for the per-day rate')}
        {field('ot', 'Overtime rate (₹ / hour)', '')}
        {field('late', 'Late penalty (₹ each)', '')}
        {field('tax', 'Tax (% of gross)', '')}
        {field('minOt', 'Min overtime (hours)', 'Less than this is not paid')}
        {field('maxOt', 'Max overtime / day (hours)', '')}
      </div>
      <div>
        <span className={lbl}>Weekly off</span>
        <div className="flex flex-wrap gap-1.5">
          {WEEKDAYS.map((d, i) => {
            const on = f.weeklyOffs.includes(i);
            return <button key={d} type="button" aria-pressed={on} onClick={() => setF((x) => ({ ...x, weeklyOffs: on ? x.weeklyOffs.filter((w) => w !== i) : [...x.weeklyOffs, i].sort() }))} className={cn('rounded-lg border px-3 py-1.5 text-sm font-semibold', on ? 'border-primary-500 bg-primary-700 text-white' : 'border-ink-200 text-ink-600')}>{d}</button>;
          })}
        </div>
      </div>
      <div>
        <span className={lbl}>Holidays</span>
        <ul className="mb-2 space-y-1">
          {f.holidays.map((h) => (
            <li key={h.date} className="flex items-center justify-between rounded-lg bg-ink-50 px-3 py-1.5 text-sm"><span>{fmtDate(h.date)} {h.name && <span className="text-ink-500">· {h.name}</span>}</span><button type="button" aria-label={`Remove ${h.date}`} onClick={() => setF((x) => ({ ...x, holidays: x.holidays.filter((y) => y.date !== h.date) }))} className="text-ink-500 hover:text-danger-700"><Trash2 size={14} /></button></li>
          ))}
        </ul>
        <div className="flex gap-2">
          <input type="date" aria-label="Holiday date" value={hol.date} onChange={(e) => setHol((x) => ({ ...x, date: e.target.value }))} className={inp} />
          <input aria-label="Holiday name" placeholder="Name (optional)" value={hol.name} maxLength={80} onChange={(e) => setHol((x) => ({ ...x, name: e.target.value }))} className={inp} />
          <button type="button" disabled={!hol.date || f.holidays.some((h) => h.date === hol.date)} onClick={() => { setF((x) => ({ ...x, holidays: [...x.holidays, { date: hol.date, name: hol.name.trim() }].sort((a, b) => a.date.localeCompare(b.date)) })); setHol({ date: '', name: '' }); }} className={btnSecondary}><Plus size={14} /></button>
        </div>
      </div>
      <FieldError msg={err} />
      <div className="flex justify-end gap-2 border-t border-ink-100 pt-4">
        <button type="button" onClick={onClose} className={btnSecondary}>Cancel</button>
        <button type="submit" disabled={save.isPending} className={btnPrimary}>{save.isPending && <Loader2 size={14} className="animate-spin" />} Save settings</button>
      </div>
    </form>
  );
}
