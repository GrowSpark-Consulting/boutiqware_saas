'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Banknote, Building2, CreditCard, Smartphone, Wallet } from 'lucide-react';
import { TRANSACTION_CATEGORY_LABELS } from '@bw/contracts';
import { PAYMENT_METHOD_LABELS } from '@bw/domain';
import { cn } from '@/lib/utils';

export type TxType = 'income' | 'expense';
export type Account = 'hand-cash' | 'bank';
export type Method = 'cash' | 'upi' | 'bank_transfer' | 'card';
export type Period = 'today' | 'week' | 'month' | 'year' | 'all';

export interface Txn {
  id: string;
  type: TxType;
  category: string;
  customCategory: string | null;
  categoryLabel: string;
  amountPaise: number;
  method: Method;
  account: Account;
  orderId: string | null;
  orderCode: string | null;
  orderStatus?: string | null;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  personId: string | null;
  personName: string | null;
  personCode?: string | null;
  referenceNumber: string | null;
  description: string | null;
  occurredAt: string;
  createdAt: string;
  sourceType: 'payment' | 'salary' | 'manual';
  isSystemGenerated: boolean;
}

export interface AccountTotals { incomePaise: number; expensePaise: number; balancePaise: number; count: number }
export interface LedgerSummary {
  totalIncomePaise: number;
  totalExpensePaise: number;
  netBalancePaise: number;
  handCash: AccountTotals;
  bank: AccountTotals;
}
export interface LedgerPage { data: Txn[]; total: number; page: number; pageSize: number; summary: LedgerSummary }
export interface MonthOption { value: string; label: string }

export const PERIODS: { id: Period; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This week' },
  { id: 'month', label: 'This month' },
  { id: 'year', label: 'This year' },
  { id: 'all', label: 'All time' },
];
export const periodLabel = (p: Period) => PERIODS.find((x) => x.id === p)?.label ?? p;

export const METHODS: Method[] = ['cash', 'upi', 'bank_transfer', 'card'];
export const methodLabel = (m: string) => PAYMENT_METHOD_LABELS[m] ?? m;
export const ACCOUNT_LABEL: Record<Account, string> = { 'hand-cash': 'Hand cash', bank: 'Bank' };
/** Cash goes to the hand-cash account; UPI, bank transfer and card go to the bank (live rule). */
export const accountOf = (m: Method): Account => (m === 'cash' ? 'hand-cash' : 'bank');

/** Categories a person may enter by hand. Order payments and salaries come from their own screens. */
export const MANUAL_CATEGORIES: Record<TxType, string[]> = {
  income: ['fabric-sale', 'project-payment', 'other-income'],
  expense: ['electricity', 'travel', 'material-purchase', 'rent', 'maintenance', 'other-expense'],
};
export const ALL_CATEGORIES: Record<TxType, string[]> = {
  income: ['customer-advance', 'full-payment', 'part-payment', 'fabric-sale', 'project-payment', 'other-income'],
  expense: ['salary', 'electricity', 'travel', 'material-purchase', 'rent', 'maintenance', 'other-expense'],
};
export const categoryLabel = (c: string) => TRANSACTION_CATEGORY_LABELS[c] ?? c;

export const SOURCE_LABEL: Record<Txn['sourceType'], string> = { payment: 'Order payment', salary: 'Salary payment', manual: 'Entered by hand' };

export function MethodIcon({ m, size = 14, className }: { m: string; size?: number; className?: string }) {
  const Icon = m === 'cash' ? Banknote : m === 'upi' ? Smartphone : m === 'card' ? CreditCard : Building2;
  return <Icon size={size} className={className} />;
}

export function AccountBadge({ account }: { account: Account }) {
  const cash = account === 'hand-cash';
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold', cash ? 'border-warning-200 bg-warning-50 text-warning-800' : 'border-primary-200 bg-primary-50 text-primary-700')}>
      {cash ? <Wallet size={11} /> : <Building2 size={11} />} {ACCOUNT_LABEL[account]}
    </span>
  );
}

/** "₹1,250.50" typed by a person -> paise, without floating point. Returns null when the text is not a valid amount. */
export function toPaise(text: string): number | null {
  const t = text.trim().replace(/,/g, '');
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(t)) return null;
  const [r, p = ''] = t.split('.');
  return Number(r) * 100 + Number((p + '00').slice(0, 2));
}
/** Paise -> "1250.5" for an input box. */
export const paiseInput = (p: number) => (p % 100 === 0 ? String(p / 100) : `${Math.floor(p / 100)}.${String(p % 100).padStart(2, '0')}`);

/** Date and time in the viewer's locale, e.g. "16 Dec 2026, 4:05 pm". */
export function whenText(iso: string): { day: string; time: string } {
  const d = new Date(iso);
  return {
    day: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
    time: d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }),
  };
}

/** Everything that shows Banking money: the ledger lists, the overview, the dashboard and payroll. */
export function useRefreshBanking() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['transactions'] }),
      qc.invalidateQueries({ queryKey: ['banking'] }),
      qc.invalidateQueries({ queryKey: ['dashboard'] }),
      qc.invalidateQueries({ queryKey: ['payroll'] }),
    ]);
}

export const inp = 'w-full rounded-lg border border-ink-200 bg-white px-3 py-2.5 text-sm text-ink-800 outline-none transition focus:border-primary-500 focus:ring-2 focus:ring-primary-500/15';
export const lbl = 'mb-1 block text-xs font-semibold text-ink-600';
export const btnPrimary = 'inline-flex items-center justify-center gap-2 rounded-lg bg-primary-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-primary-800 disabled:opacity-60';
export const btnSecondary = 'inline-flex items-center justify-center gap-2 rounded-lg border border-ink-200 bg-white px-4 py-2.5 text-sm font-semibold text-ink-700 transition hover:border-primary-300 hover:text-primary-700 disabled:opacity-50';
export const selectCls = 'rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-700 outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/15';

export function FieldError({ msg }: { msg?: string }) {
  return msg ? <p role="alert" className="mt-1 text-xs font-medium text-danger-600">{msg}</p> : null;
}
