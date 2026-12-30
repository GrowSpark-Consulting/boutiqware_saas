'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowDownCircle, ArrowRight, ArrowUpCircle, Building2, Landmark, Loader2, Plus, Scale, ShoppingBag, Wallet } from 'lucide-react';
import { get } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { inrExact } from '@/lib/format';
import { TONES } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { EntryModal } from '@/components/banking/modals';
import { MethodIcon, PERIODS, btnPrimary, btnSecondary, methodLabel, periodLabel, whenText, type Period, type TxType, type Txn } from '@/components/banking/shared';

interface Breakdown { type: TxType; category: string; label: string; totalPaise: number; count: number }
interface Overview {
  period: Period;
  from: string | null;
  to: string;
  income: { handCashPaise: number; bankPaise: number; totalPaise: number; count: number; autoIncomePaise: number; autoCount: number };
  expense: { handCashPaise: number; bankPaise: number; totalPaise: number; count: number };
  netAmountPaise: number;
  categoryBreakdown: Breakdown[];
  recentAutoIncome: Txn[];
  recentExpense: Txn[];
  balances: { handCashPaise: number; bankPaise: number; totalPaise: number };
}

/** Banking overview (live): period totals, account balances, category split, latest order payments and expenses. */
export default function BankingOverviewPage() {
  const [period, setPeriod] = useState<Period>('month');
  const [adding, setAdding] = useState<TxType | null>(null);
  const q = useQuery({ queryKey: ['banking', 'overview', period], queryFn: () => get<Overview>('/transactions/summary', { period }) });
  const d = q.data;
  const net = d?.netAmountPaise ?? 0;

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl"><Landmark className="text-primary-600" size={28} /> Banking</h1>
          <p className="mt-1 text-sm text-ink-500">Money in from orders and money out on expenses, by hand cash and bank.</p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <button type="button" onClick={() => setAdding('income')} className={btnSecondary}><Plus size={16} /> Add income</button>
          <button type="button" onClick={() => setAdding('expense')} className={btnPrimary}><Plus size={16} /> Add expense</button>
        </div>
      </div>

      <div role="tablist" aria-label="Period" className="grid grid-cols-3 gap-1 rounded-xl border border-ink-200 bg-white p-1 shadow-sm sm:flex">
        {PERIODS.map((p) => (
          <button key={p.id} type="button" role="tab" aria-selected={period === p.id} onClick={() => setPeriod(p.id)}
            className={cn('flex-1 rounded-lg px-3 py-2 text-sm font-semibold transition', period === p.id ? 'bg-primary-700 text-white shadow-sm' : 'text-ink-600 hover:bg-ink-100')}>
            {p.label}
          </button>
        ))}
      </div>

      {q.isError && <div role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm text-danger-800">{errorMessage(q.error)}</div>}

      {/* Balances are all-time: what the shop holds right now. */}
      <section aria-label="Balances" className="grid gap-4 rounded-2xl bg-primary-800 p-5 text-white shadow-sm sm:grid-cols-3">
        <div>
          <p className="flex items-center gap-2 text-xs font-semibold text-primary-200"><Scale size={14} /> Total balance</p>
          <p data-testid="bal-total" className="mt-1 text-2xl font-bold">{d ? inrExact(d.balances.totalPaise) : '…'}</p>
          <p className="text-[11px] text-primary-200">All income minus all expenses</p>
        </div>
        <div className="sm:border-l sm:border-white/10 sm:pl-4">
          <p className="flex items-center gap-2 text-xs font-semibold text-primary-200"><Wallet size={14} /> Hand cash</p>
          <p data-testid="bal-cash" className="mt-1 text-xl font-bold">{d ? inrExact(d.balances.handCashPaise) : '…'}</p>
        </div>
        <div className="sm:border-l sm:border-white/10 sm:pl-4">
          <p className="flex items-center gap-2 text-xs font-semibold text-primary-200"><Building2 size={14} /> Bank</p>
          <p data-testid="bal-bank" className="mt-1 text-xl font-bold">{d ? inrExact(d.balances.bankPaise) : '…'}</p>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <MoneyCard testid="sum-income" tone="success" icon={ArrowDownCircle} title={`Income · ${periodLabel(period)}`} total={d?.income.totalPaise} cash={d?.income.handCashPaise} bank={d?.income.bankPaise}
          foot={d ? <>From orders: <span className="font-semibold text-ink-800">{inrExact(d.income.autoIncomePaise)}</span> ({d.income.autoCount} {d.income.autoCount === 1 ? 'payment' : 'payments'})</> : null}
          href={`/app/banking/income?period=${period}`} link="View income" />
        <MoneyCard testid="sum-expense" tone="danger" icon={ArrowUpCircle} title={`Expenses · ${periodLabel(period)}`} total={d?.expense.totalPaise} cash={d?.expense.handCashPaise} bank={d?.expense.bankPaise}
          foot={d ? <>{d.expense.count} {d.expense.count === 1 ? 'entry' : 'entries'}</> : null}
          href={`/app/banking/expense?period=${period}`} link="View expenses" />
        <div className="flex flex-col justify-between rounded-2xl border border-ink-200 bg-white p-5 shadow-sm">
          <div>
            <p className="flex items-center gap-2 text-sm font-semibold text-ink-600"><Scale size={16} className="text-primary-600" /> Net · {periodLabel(period)}</p>
            <p data-testid="sum-net" className={cn('mt-2 text-3xl font-bold', net > 0 ? 'text-success-700' : net < 0 ? 'text-danger-700' : 'text-ink-900')}>{d ? inrExact(net) : '…'}</p>
            <p className="mt-1 text-xs text-ink-500">Income minus expenses</p>
          </div>
          <p className={cn('mt-4 rounded-lg px-3 py-2 text-xs font-semibold', net >= 0 ? 'bg-success-50 text-success-800' : 'bg-danger-50 text-danger-800')}>
            {net >= 0 ? 'More came in than went out.' : 'More went out than came in.'}
          </p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Breakdowns rows={d?.categoryBreakdown.filter((r) => r.type === 'income') ?? []} total={d?.income.totalPaise ?? 0} title="Income by category" tone="success" loading={q.isLoading} />
        <Breakdowns rows={d?.categoryBreakdown.filter((r) => r.type === 'expense') ?? []} total={d?.expense.totalPaise ?? 0} title="Expenses by category" tone="danger" loading={q.isLoading} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Recent title="Recent order payments" rows={d?.recentAutoIncome ?? []} type="income" href="/app/banking/income?period=all" empty="No order payments in this period" loading={q.isLoading} />
        <Recent title="Recent expenses" rows={d?.recentExpense ?? []} type="expense" href="/app/banking/expense?period=all" empty="No expenses in this period" loading={q.isLoading} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Link href="/app/orders/new" className="flex items-center gap-4 rounded-2xl border border-ink-200 bg-white p-5 shadow-sm transition hover:border-primary-300 hover:shadow-md">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-50 text-primary-700"><ShoppingBag size={20} /></span>
          <span><span className="block font-semibold text-ink-900">Create new order</span><span className="text-sm text-ink-500">Take an advance payment</span></span>
          <ArrowRight size={18} className="ml-auto text-ink-400" />
        </Link>
        <button type="button" onClick={() => setAdding('expense')} className="flex items-center gap-4 rounded-2xl border border-ink-200 bg-white p-5 text-left shadow-sm transition hover:border-primary-300 hover:shadow-md">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-danger-50 text-danger-700"><ArrowUpCircle size={20} /></span>
          <span><span className="block font-semibold text-ink-900">Add expense</span><span className="text-sm text-ink-500">Bills, purchases, salaries</span></span>
          <ArrowRight size={18} className="ml-auto text-ink-400" />
        </button>
      </div>

      {adding && <EntryModal type={adding} onClose={() => setAdding(null)} />}
    </div>
  );
}

function MoneyCard({ testid, tone, icon: Icon, title, total, cash, bank, foot, href, link }: {
  testid: string; tone: 'success' | 'danger'; icon: typeof Wallet; title: string; total?: number; cash?: number; bank?: number; foot: React.ReactNode; href: string; link: string;
}) {
  const t = TONES[tone];
  return (
    <div className="flex flex-col rounded-2xl border border-ink-200 bg-white p-5 shadow-sm">
      <p className="flex items-center gap-2 text-sm font-semibold text-ink-600"><Icon size={16} style={{ color: t.color }} /> {title}</p>
      <p data-testid={testid} className="mt-2 text-3xl font-bold" style={{ color: t.text }}>{total === undefined ? '…' : inrExact(total)}</p>
      <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg bg-warning-50 px-3 py-2"><p className="flex items-center gap-1 font-semibold text-warning-800"><Wallet size={12} /> Hand cash</p><p className="mt-0.5 font-bold text-ink-900">{cash === undefined ? '…' : inrExact(cash)}</p></div>
        <div className="rounded-lg bg-primary-50 px-3 py-2"><p className="flex items-center gap-1 font-semibold text-primary-700"><Building2 size={12} /> Bank</p><p className="mt-0.5 font-bold text-ink-900">{bank === undefined ? '…' : inrExact(bank)}</p></div>
      </div>
      <p className="mt-3 text-xs text-ink-500">{foot}</p>
      <Link href={href} className="mt-auto inline-flex items-center gap-1 pt-3 text-sm font-semibold text-primary-700 hover:underline">{link} <ArrowRight size={14} /></Link>
    </div>
  );
}

function Breakdowns({ rows, total, title, tone, loading }: { rows: Breakdown[]; total: number; title: string; tone: 'success' | 'danger'; loading: boolean }) {
  const t = TONES[tone];
  return (
    <section className="rounded-2xl border border-ink-200 bg-white p-5 shadow-sm">
      <h2 className="mb-4 font-semibold text-ink-900">{title}</h2>
      {loading ? <Loader2 size={18} className="animate-spin text-primary-600" /> : rows.length === 0 ? (
        <p className="text-sm text-ink-500">Nothing in this period.</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => {
            const pct = total > 0 ? Math.round((r.totalPaise * 100) / total) : 0;
            return (
              <li key={`${r.category}-${r.label}`}>
                <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                  <span className="truncate font-medium text-ink-700">{r.label} <span className="text-xs text-ink-500">· {r.count}</span></span>
                  <span className="whitespace-nowrap font-semibold text-ink-900">{inrExact(r.totalPaise)} <span className="text-xs font-normal text-ink-500">{pct}%</span></span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-ink-100"><div className="h-full rounded-full" style={{ width: `${Math.max(pct, 2)}%`, background: t.dot }} /></div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Recent({ title, rows, type, href, empty, loading }: { title: string; rows: Txn[]; type: TxType; href: string; empty: string; loading: boolean }) {
  return (
    <section className="rounded-2xl border border-ink-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
        <h2 className="font-semibold text-ink-900">{title}</h2>
        <Link href={href} className="text-sm font-semibold text-primary-700 hover:underline">View all</Link>
      </div>
      {loading ? <div className="p-5"><Loader2 size={18} className="animate-spin text-primary-600" /></div> : rows.length === 0 ? (
        <p className="p-5 text-sm text-ink-500">{empty}</p>
      ) : (
        <ul className="divide-y divide-ink-100">
          {rows.map((r) => {
            const w = whenText(r.occurredAt);
            return (
              <li key={r.id} data-testid={`recent-${type}`} className="flex items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink-800">
                    {type === 'income' && r.orderId ? <Link href={`/app/orders/${r.orderId}`} className="hover:text-primary-700 hover:underline">{r.orderCode}</Link> : r.categoryLabel}
                    {type === 'income' && r.customerName && <span className="font-normal text-ink-600"> · {r.customerName}</span>}
                  </p>
                  <p className="flex items-center gap-1.5 text-xs text-ink-500">
                    {w.day} · <MethodIcon m={r.method} size={12} /> {methodLabel(r.method)}{type === 'expense' && (r.personName || r.description) ? ` · ${r.personName ?? r.description}` : ''}
                  </p>
                </div>
                <p className={cn('whitespace-nowrap text-sm font-bold', type === 'income' ? 'text-success-700' : 'text-danger-700')}>{type === 'income' ? '+' : '−'}{inrExact(r.amountPaise)}</p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
