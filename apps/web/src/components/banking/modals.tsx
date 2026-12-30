'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  AlertTriangle, ArrowDownCircle, ArrowUpCircle, Briefcase, Car, ExternalLink, Home, Loader2, Package, Pencil, Plus, Receipt, ShoppingBag, Trash2, Wrench, Zap,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { isoDateInTz } from '@bw/domain';
import { ApiError, del, get, patch, post } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { inrExact } from '@/lib/format';
import { useMe } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { Modal } from '@/components/ui/modal';
import {
  ACCOUNT_LABEL, AccountBadge, FieldError, MANUAL_CATEGORIES, METHODS, MethodIcon, SOURCE_LABEL, accountOf, btnPrimary, btnSecondary, categoryLabel, inp, lbl,
  methodLabel, paiseInput, toPaise, useRefreshBanking, whenText, type Method, type TxType, type Txn,
} from './shared';

const CATEGORY_ICON: Record<string, typeof Zap> = {
  salary: Briefcase, electricity: Zap, travel: Car, 'material-purchase': ShoppingBag, rent: Home, maintenance: Wrench,
  'other-expense': Plus, 'fabric-sale': Package, 'project-payment': Receipt, 'other-income': Plus,
};

function useShopToday() {
  const { data: me } = useMe();
  const tz = me?.settings?.timezone ?? 'Asia/Kolkata';
  return { tz, today: isoDateInTz(new Date(), tz) };
}

function MethodPicker({ value, onChange }: { value: Method; onChange: (m: Method) => void }) {
  return (
    <div role="radiogroup" aria-label="Payment method" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {METHODS.map((m) => (
        <button key={m} type="button" role="radio" aria-checked={value === m} onClick={() => onChange(m)}
          className={cn('flex flex-col items-center gap-1 rounded-lg border px-2 py-2.5 text-xs font-semibold transition',
            value === m ? 'border-primary-500 bg-primary-50 text-primary-800 ring-2 ring-primary-500/15' : 'border-ink-200 text-ink-600 hover:border-primary-300')}>
          <MethodIcon m={m} size={16} /> {methodLabel(m)}
        </button>
      ))}
    </div>
  );
}

/**
 * Add or edit an income or expense entered by hand. Choosing "Employee salary" on a new expense
 * switches to the payroll payment form, because salaries are paid against a payroll record.
 */
export function EntryModal({ type, row, onClose }: { type: TxType; row?: Txn; onClose: () => void }) {
  const editing = !!row;
  const { tz, today } = useShopToday();
  const refresh = useRefreshBanking();
  const [category, setCategory] = useState(row?.category ?? '');
  const [custom, setCustom] = useState(row?.customCategory ?? '');
  const [amount, setAmount] = useState(row ? paiseInput(row.amountPaise) : '');
  const [method, setMethod] = useState<Method>(row?.method ?? 'cash');
  const startDate = row ? isoDateInTz(new Date(row.occurredAt), tz) : today;
  const [date, setDate] = useState(startDate);
  const [reference, setReference] = useState(row?.referenceNumber ?? '');
  const [description, setDescription] = useState(row?.description ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const noun = type === 'income' ? 'income' : 'expense';

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => (row ? patch<Txn>(`/transactions/${row.id}`, body) : post<Txn>('/transactions', { type, ...body })),
    onSuccess: async () => { await refresh(); toast.success(editing ? 'Entry updated' : `${type === 'income' ? 'Income' : 'Expense'} added`); onClose(); },
    onError: (e) => {
      if (e instanceof ApiError && typeof e.details.field === 'string') setErrors({ [e.details.field]: e.message });
      toast.error(errorMessage(e));
    },
  });

  if (category === 'salary' && !editing) return <SalaryPayModal onBack={() => setCategory('')} onClose={onClose} />;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!category) errs.category = 'Choose a category';
    if (category.startsWith('other-') && !custom.trim()) errs.customCategory = `Say what this ${noun} was for`;
    const paise = toPaise(amount);
    if (paise === null) errs.amountPaise = 'Enter an amount like 1500 or 1500.50';
    else if (paise <= 0) errs.amountPaise = 'Amount must be more than zero';
    if (!date) errs.occurredAt = 'Choose a date';
    else if (date > today) errs.occurredAt = 'Date cannot be in the future';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const body: Record<string, unknown> = {
      category,
      customCategory: category.startsWith('other-') ? custom.trim() : null,
      amountPaise: paise,
      method,
      referenceNumber: method === 'cash' ? null : reference.trim() || null,
      description: description.trim() || null,
    };
    // Editing keeps the original time of day unless the date itself changed.
    if (!editing || date !== startDate) body.occurredAt = date;
    save.mutate(body);
  };

  const Icon = type === 'income' ? ArrowDownCircle : ArrowUpCircle;
  return (
    <Modal open onClose={onClose} size="lg" title={editing ? `Edit ${noun}` : `Add ${noun}`} icon={<Icon size={20} className={type === 'income' ? 'text-success-600' : 'text-danger-600'} />}>
      <form noValidate onSubmit={submit} className="space-y-5 p-5">
        <div>
          <span className={lbl}>Category <span className="text-danger-600">*</span></span>
          {editing && (row!.category === 'salary' || !MANUAL_CATEGORIES[type].includes(row!.category)) ? (
            <p className="rounded-lg border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm text-ink-700">{categoryLabel(row!.category)}</p>
          ) : (
            <div role="radiogroup" aria-label="Category" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {(type === 'expense' && !editing ? ['salary', ...MANUAL_CATEGORIES.expense] : MANUAL_CATEGORIES[type]).map((c) => {
                const CIcon = CATEGORY_ICON[c] ?? Plus;
                const on = category === c;
                return (
                  <button key={c} type="button" role="radio" aria-checked={on} onClick={() => { setCategory(c); setErrors((x) => ({ ...x, category: '' })); }}
                    className={cn('flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left text-sm font-semibold transition',
                      on ? 'border-primary-500 bg-primary-50 text-primary-800 ring-2 ring-primary-500/15' : 'border-ink-200 text-ink-700 hover:border-primary-300')}>
                    <CIcon size={16} className={on ? 'text-primary-600' : 'text-ink-500'} /> {categoryLabel(c)}
                  </button>
                );
              })}
            </div>
          )}
          <FieldError msg={errors.category} />
          {type === 'income' && !editing && (
            <p className="mt-2 text-xs text-ink-500">Order advances and balance payments are added from the order (Add payment), so the order balance stays right.</p>
          )}
        </div>

        {category.startsWith('other-') && (
          <div>
            <label htmlFor="en-custom" className={lbl}>What was it for? <span className="text-danger-600">*</span></label>
            <input id="en-custom" value={custom} maxLength={200} onChange={(e) => setCustom(e.target.value)} placeholder={type === 'income' ? 'e.g. Alteration charges' : 'e.g. Packaging, Office supplies'} className={inp} />
            <FieldError msg={errors.customCategory} />
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="en-amount" className={lbl}>Amount (₹) <span className="text-danger-600">*</span></label>
            <input id="en-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" className={inp} />
            <FieldError msg={errors.amountPaise} />
          </div>
          <div>
            <label htmlFor="en-date" className={lbl}>Date <span className="text-danger-600">*</span></label>
            <input id="en-date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} className={inp} />
            <FieldError msg={errors.occurredAt} />
          </div>
        </div>

        <div>
          <span className={lbl}>Payment method <span className="text-danger-600">*</span></span>
          <MethodPicker value={method} onChange={setMethod} />
          <p className="mt-1.5 text-xs text-ink-500">Goes to: <span className="font-semibold text-ink-700">{ACCOUNT_LABEL[accountOf(method)]}</span></p>
        </div>

        {method !== 'cash' && (
          <div>
            <label htmlFor="en-ref" className={lbl}>Reference number</label>
            <input id="en-ref" value={reference} maxLength={200} onChange={(e) => setReference(e.target.value)} placeholder="UPI or bank transaction ID" className={inp} />
          </div>
        )}
        <div>
          <label htmlFor="en-desc" className={lbl}>Notes</label>
          <textarea id="en-desc" rows={2} value={description} maxLength={1000} onChange={(e) => setDescription(e.target.value)} placeholder="Any details" className={inp} />
        </div>

        <div className="flex justify-end gap-2 border-t border-ink-100 pt-4">
          <button type="button" onClick={onClose} className={btnSecondary}>Cancel</button>
          <button type="submit" disabled={save.isPending} className={btnPrimary}>
            {save.isPending && <Loader2 size={14} className="animate-spin" />} {editing ? 'Save changes' : `Add ${noun}`}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface PayrollEmployee { personId: string; personCode: string; personName: string; typeLabel: string }
interface PayrollRow {
  id: string; month: number; year: number; netPaise: number; paidPaise: number; remainingPaise: number;
  paymentStatus: 'paid' | 'partial' | 'unpaid'; locked: boolean;
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const PAY_TYPES = [
  ['payroll_salary', 'Salary'], ['advance_salary', 'Advance salary'], ['bonus', 'Bonus'], ['overtime', 'Overtime'], ['incentive', 'Incentive'],
] as const;

/** Pays a staff member against their payroll for a month (live: Add Expense → Employee Salary). The Banking entry is written by Payroll. */
function SalaryPayModal({ onBack, onClose }: { onBack: () => void; onClose: () => void }) {
  const { today } = useShopToday();
  const refresh = useRefreshBanking();
  const [personId, setPersonId] = useState('');
  const [month, setMonth] = useState(Number(today.slice(5, 7)));
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [payType, setPayType] = useState<string>('payroll_salary');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<Method>('cash');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  const staff = useQuery({ queryKey: ['payroll', 'employees'], queryFn: () => get<PayrollEmployee[]>('/payroll/employees') });
  const summary = useQuery({
    queryKey: ['payroll', 'summary', personId, month, year],
    queryFn: () => get<PayrollRow>('/payroll/summary', { personId, month, year }),
    enabled: !!personId,
    retry: false,
  });
  const missing = summary.error instanceof ApiError && summary.error.status === 404;
  const s = summary.data;
  const closed = !!s && s.remainingPaise <= 0;

  const pay = useMutation({
    mutationFn: (amountPaise: number) => post('/payroll/pay', { salaryId: s!.id, type: payType, amountPaise, method, notes: notes.trim() || null }),
    onSuccess: async () => { await refresh(); toast.success('Salary paid and added to expenses'); onClose(); },
    onError: (e) => setError(errorMessage(e)),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!s) return setError('Choose a staff member with a payroll for this month');
    const paise = toPaise(amount);
    if (paise === null || paise < 100) return setError('Enter an amount of at least ₹1');
    if (paise > s.remainingPaise) return setError(`Only ${inrExact(s.remainingPaise)} is left to pay for this month`);
    pay.mutate(paise);
  };

  const years = [year - 1, year, year + 1].filter((y, i, a) => a.indexOf(y) === i);
  return (
    <Modal open onClose={onClose} size="lg" title="Pay salary" icon={<Briefcase size={20} className="text-primary-600" />}>
      <form noValidate onSubmit={submit} className="space-y-5 p-5">
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-3">
            <label htmlFor="sp-person" className={lbl}>Staff member <span className="text-danger-600">*</span></label>
            <select id="sp-person" value={personId} onChange={(e) => { setPersonId(e.target.value); setAmount(''); setError(''); }} className={inp}>
              <option value="">{staff.isLoading ? 'Loading...' : 'Choose a staff member'}</option>
              {staff.data?.map((p) => <option key={p.personId} value={p.personId}>{p.personName} ({p.personCode}) · {p.typeLabel}</option>)}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="sp-month" className={lbl}>Month</label>
            <select id="sp-month" value={month} onChange={(e) => { setMonth(Number(e.target.value)); setAmount(''); }} className={inp}>
              {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="sp-year" className={lbl}>Year</label>
            <select id="sp-year" value={year} onChange={(e) => { setYear(Number(e.target.value)); setAmount(''); }} className={inp}>
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
        </div>

        {personId && summary.isLoading && <p className="flex items-center gap-2 text-sm text-ink-500"><Loader2 size={14} className="animate-spin" /> Loading payroll...</p>}
        {missing && (
          <div role="alert" className="rounded-lg border border-warning-200 bg-warning-50 p-3 text-sm text-warning-800">
            No payroll for {MONTHS[month - 1]} {year} yet. Generate it in <Link href="/app/payroll" className="font-semibold underline">Payroll &amp; Salary</Link> first.
          </div>
        )}
        {summary.isError && !missing && <p role="alert" className="text-sm text-danger-600">{errorMessage(summary.error)}</p>}
        {s && (
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-ink-200 bg-ink-50 p-3 text-center">
            <div><p className="text-[11px] font-semibold text-ink-500">Net salary</p><p className="font-bold text-ink-900">{inrExact(s.netPaise)}</p></div>
            <div><p className="text-[11px] font-semibold text-ink-500">Paid</p><p className="font-bold text-success-700">{inrExact(s.paidPaise)}</p></div>
            <div><p className="text-[11px] font-semibold text-ink-500">Left to pay</p><p className={cn('font-bold', s.remainingPaise > 0 ? 'text-danger-700' : 'text-success-700')}>{inrExact(s.remainingPaise)}</p></div>
          </div>
        )}
        {closed && <p className="text-sm font-medium text-success-700">This month is fully paid.</p>}

        {s && !closed && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="sp-type" className={lbl}>Payment type</label>
                <select id="sp-type" value={payType} onChange={(e) => setPayType(e.target.value)} className={inp}>
                  {PAY_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="sp-amount" className={lbl}>Amount (₹) <span className="text-danger-600">*</span></label>
                <div className="flex gap-2">
                  <input id="sp-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" className={inp} />
                  <button type="button" onClick={() => setAmount(paiseInput(s.remainingPaise))} className="whitespace-nowrap rounded-lg border border-ink-200 px-3 text-xs font-semibold text-primary-700 hover:bg-primary-50">Pay all</button>
                </div>
              </div>
            </div>
            <div>
              <span className={lbl}>Payment method <span className="text-danger-600">*</span></span>
              <MethodPicker value={method} onChange={setMethod} />
            </div>
            <div>
              <label htmlFor="sp-notes" className={lbl}>Notes</label>
              <input id="sp-notes" value={notes} maxLength={200} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" className={inp} />
            </div>
          </>
        )}
        {error && <p role="alert" className="text-sm font-medium text-danger-600">{error}</p>}

        <div className="flex justify-between gap-2 border-t border-ink-100 pt-4">
          <button type="button" onClick={onBack} className={btnSecondary}>Back</button>
          <button type="submit" disabled={!s || closed || pay.isPending} className={btnPrimary}>
            {pay.isPending && <Loader2 size={14} className="animate-spin" />} Pay salary
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-ink-100 py-2.5 text-sm last:border-0">
      <span className="text-ink-500">{label}</span>
      <span className="text-right font-medium text-ink-800">{children}</span>
    </div>
  );
}

/** One ledger entry: amount, where it came from and links to its order, customer or staff member. */
export function DetailModal({ row, onClose, onEdit, onDelete }: { row: Txn; onClose: () => void; onEdit: () => void; onDelete: () => void }) {
  const w = whenText(row.occurredAt);
  const income = row.type === 'income';
  return (
    <Modal open onClose={onClose} title={income ? 'Income details' : 'Expense details'} icon={income ? <ArrowDownCircle size={20} className="text-success-600" /> : <ArrowUpCircle size={20} className="text-danger-600" />}>
      <div className="p-5">
        <div className={cn('mb-4 rounded-xl border p-4 text-center', income ? 'border-success-200 bg-success-50' : 'border-danger-200 bg-danger-50')}>
          <p className="text-xs font-semibold text-ink-600">{row.categoryLabel}</p>
          <p className={cn('mt-1 text-2xl font-bold', income ? 'text-success-700' : 'text-danger-700')}>{income ? '+' : '−'}{inrExact(row.amountPaise)}</p>
        </div>
        <Row label="Date">{w.day}, {w.time}</Row>
        <Row label="Method"><span className="inline-flex items-center gap-1"><MethodIcon m={row.method} size={13} /> {methodLabel(row.method)}</span></Row>
        <Row label="Account"><AccountBadge account={row.account} /></Row>
        <Row label="Source">{SOURCE_LABEL[row.sourceType]}</Row>
        {row.orderId && <Row label="Order"><Link href={`/app/orders/${row.orderId}`} className="inline-flex items-center gap-1 text-primary-700 hover:underline">{row.orderCode} <ExternalLink size={12} /></Link></Row>}
        {row.customerId && <Row label="Customer"><Link href={`/app/customers/${row.customerId}`} className="text-primary-700 hover:underline">{row.customerName}</Link>{row.customerPhone && <span className="block text-xs text-ink-500">{row.customerPhone}</span>}</Row>}
        {row.personName && <Row label="Staff">{row.personName}{row.personCode && <span className="text-ink-500"> ({row.personCode})</span>}</Row>}
        {row.referenceNumber && <Row label="Reference">{row.referenceNumber}</Row>}
        {row.description && <Row label="Notes"><span className="whitespace-pre-wrap">{row.description}</span></Row>}

        {row.isSystemGenerated ? (
          <p className="mt-4 rounded-lg bg-ink-50 p-3 text-xs text-ink-600">
            {row.sourceType === 'payment' ? 'Created by an order payment. To change or remove it, edit the payment on the order.' : 'Created by a salary payment. To change it, use Payroll & Salary.'}
          </p>
        ) : (
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={onDelete} className="inline-flex items-center gap-2 rounded-lg border border-danger-200 px-4 py-2.5 text-sm font-semibold text-danger-700 hover:bg-danger-50"><Trash2 size={14} /> Delete</button>
            <button type="button" onClick={onEdit} className={btnPrimary}><Pencil size={14} /> Edit</button>
          </div>
        )}
      </div>
    </Modal>
  );
}

export function DeleteEntryModal({ row, onClose }: { row: Txn; onClose: () => void }) {
  const refresh = useRefreshBanking();
  const remove = useMutation({
    mutationFn: () => del(`/transactions/${row.id}`),
    onSuccess: async () => { await refresh(); toast.success('Entry deleted'); onClose(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Modal open onClose={onClose} tone="danger" size="sm" title="Delete entry" icon={<AlertTriangle size={20} />}>
      <div className="space-y-4 p-5">
        <p className="text-sm text-ink-700">
          Delete <span className="font-semibold">{row.categoryLabel}</span> of <span className="font-semibold">{inrExact(row.amountPaise)}</span> on {whenText(row.occurredAt).day}? This cannot be undone.
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btnSecondary}>Cancel</button>
          <button type="button" disabled={remove.isPending} onClick={() => remove.mutate()} className="inline-flex items-center gap-2 rounded-lg bg-danger-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-danger-700 disabled:opacity-60">
            {remove.isPending ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Delete
          </button>
        </div>
      </div>
    </Modal>
  );
}
