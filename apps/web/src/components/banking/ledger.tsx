'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDownCircle, ArrowUpCircle, Building2, Download, Eye, Inbox, Loader2, Pencil, Plus, Search, Trash2, Wallet } from 'lucide-react';
import toast from 'react-hot-toast';
import { download, get } from '@/lib/api';
import { errorMessage, useDebounced } from '@/lib/hooks';
import { inrExact } from '@/lib/format';
import { TONES } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { Pagination } from '@/components/ui/pagination';
import {
  ALL_CATEGORIES, AccountBadge, FieldError, METHODS, MethodIcon, PERIODS, btnPrimary, btnSecondary, categoryLabel, methodLabel, selectCls, whenText,
  type Account, type LedgerPage, type MonthOption, type TxType, type Txn,
} from './shared';
import { DeleteEntryModal, DetailModal, EntryModal } from './modals';

const PAGE_SIZE = 20;
const COPY: Record<TxType, { title: string; sub: string; add: string; empty: string; file: string }> = {
  income: { title: 'Income', sub: 'Order payments and other money coming in.', add: 'Add income', empty: 'No income found', file: 'Income' },
  expense: { title: 'Expenses', sub: 'Salaries, bills, purchases and other money going out.', add: 'Add expense', empty: 'No expenses found', file: 'Expenses' },
};

/** Income or Expenses list (live Income Tracker / Expense Tracker): account cards, filters, table and Excel export. */
export function Ledger({ type }: { type: TxType }) {
  const router = useRouter();
  const params = useSearchParams();
  const copy = COPY[type];
  const initialAccount = params.get('account');
  const [account, setAccount] = useState<'' | Account>(initialAccount === 'hand-cash' || initialAccount === 'bank' ? initialAccount : '');
  const [period, setPeriod] = useState(params.get('period') ?? 'month');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [category, setCategory] = useState('');
  const [method, setMethod] = useState('');
  const [source, setSource] = useState('');
  const [sort, setSort] = useState('newest');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<Txn | null>(null);
  const [editing, setEditing] = useState<Txn | null>(null);
  const [removing, setRemoving] = useState<Txn | null>(null);
  const q = useDebounced(search.trim(), 400);

  useEffect(() => {
    if (params.get('add') === '1') {
      setAdding(true);
      router.replace(`/app/banking/${type}`);
    }
  }, [params, router, type]);

  const customBad = period === 'custom' && !!from && !!to && from > to;
  const dateFilter =
    period === 'custom' ? (from && to && !customBad ? { from, to } : {})
      : period.startsWith('m:') ? { month: period.slice(2) }
        : period === 'all' ? {} : { period };
  const base = { type, ...dateFilter, category: category || undefined, method: method || undefined, source: source || undefined, search: q || undefined };
  const filters = { ...base, account: account || undefined, sort };
  useEffect(() => setPage(1), [JSON.stringify(filters)]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = useQuery({
    queryKey: ['transactions', 'list', filters, page],
    queryFn: () => get<LedgerPage>('/transactions', { ...filters, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });
  // Card totals ignore the account filter, so all three cards stay filled while one is selected.
  const totals = useQuery({ queryKey: ['transactions', 'totals', base], queryFn: () => get<LedgerPage>('/transactions', { ...base, pageSize: 1 }) });
  const months = useQuery({ queryKey: ['transactions', 'months', type], queryFn: () => get<MonthOption[]>('/transactions/months', { type }) });

  const sum = totals.data?.summary;
  const key = type === 'income' ? ('incomePaise' as const) : ('expensePaise' as const);
  const cards: { id: '' | Account; label: string; paise: number; count: number; icon: typeof Wallet; tone: keyof typeof TONES }[] = [
    { id: '', label: `Total ${type}`, paise: sum ? (type === 'income' ? sum.totalIncomePaise : sum.totalExpensePaise) : 0, count: totals.data?.total ?? 0, icon: type === 'income' ? ArrowDownCircle : ArrowUpCircle, tone: type === 'income' ? 'success' : 'danger' },
    { id: 'hand-cash', label: 'Hand cash', paise: sum?.handCash[key] ?? 0, count: sum?.handCash.count ?? 0, icon: Wallet, tone: 'warning' },
    { id: 'bank', label: 'Bank', paise: sum?.bank[key] ?? 0, count: sum?.bank.count ?? 0, icon: Building2, tone: 'primary' },
  ];

  const exportXlsx = async () => {
    try {
      await download('/transactions/export', `${copy.file}_${new Date().toISOString().slice(0, 10)}.xlsx`, filters);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const rows = list.data?.data ?? [];
  const sources = type === 'income' ? [['payment', 'From orders'], ['manual', 'Entered by hand']] : [['salary', 'Salary payments'], ['manual', 'Entered by hand']];
  const clear = () => { setAccount(''); setPeriod('month'); setFrom(''); setTo(''); setCategory(''); setMethod(''); setSource(''); setSearch(''); setSort('newest'); };
  const filtered = account || period !== 'month' || category || method || source || q;

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
            {type === 'income' ? <ArrowDownCircle className="text-success-600" size={28} /> : <ArrowUpCircle className="text-danger-600" size={28} />} {copy.title}
          </h1>
          <p className="mt-1 text-sm text-ink-500">{copy.sub}</p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <button type="button" onClick={exportXlsx} className={btnSecondary}><Download size={16} /> Excel</button>
          <button type="button" onClick={() => setAdding(true)} className={btnPrimary}><Plus size={16} /> {copy.add}</button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {cards.map((c) => {
          const on = account === c.id;
          const t = TONES[c.tone];
          return (
            <button key={c.id || 'all'} type="button" aria-pressed={on} onClick={() => setAccount(c.id)} data-testid={`card-${c.id || 'all'}`}
              className={cn('flex items-center gap-4 rounded-2xl border bg-white p-4 text-left shadow-sm transition hover:shadow-md', on ? 'border-primary-500 ring-2 ring-primary-500/20' : 'border-ink-200')}>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ background: t.bg, color: t.color }}><c.icon size={20} /></span>
              <span className="min-w-0">
                <span className="block text-xs font-semibold text-ink-500">{c.label}</span>
                <span className="block truncate text-xl font-bold text-ink-900">{totals.isLoading ? '…' : inrExact(c.paise)}</span>
                <span className="block text-[11px] text-ink-500">{c.count} {c.count === 1 ? 'entry' : 'entries'}{on ? ' · showing' : ''}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="space-y-3 rounded-2xl border border-ink-200 bg-white p-4 shadow-sm">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label={`Search ${copy.title.toLowerCase()}`}
              placeholder={type === 'income' ? 'Search customer, phone, order or notes...' : 'Search notes, staff or reference...'}
              className="w-full rounded-lg border border-ink-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/15" />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:flex">
            <select aria-label="Period" value={period} onChange={(e) => setPeriod(e.target.value)} className={selectCls}>
              {PERIODS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              {!!months.data?.length && <optgroup label="Month">{months.data.map((m) => <option key={m.value} value={`m:${m.value}`}>{m.label}</option>)}</optgroup>}
              <option value="custom">Custom range</option>
            </select>
            <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} className={selectCls}>
              <option value="">All categories</option>
              {ALL_CATEGORIES[type].map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
            </select>
            <select aria-label="Payment method" value={method} onChange={(e) => setMethod(e.target.value)} className={selectCls}>
              <option value="">All methods</option>
              {METHODS.map((m) => <option key={m} value={m}>{methodLabel(m)}</option>)}
            </select>
            <select aria-label="Source" value={source} onChange={(e) => setSource(e.target.value)} className={selectCls}>
              <option value="">All sources</option>
              {sources.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)} className={cn(selectCls, 'col-span-2 sm:col-span-1')}>
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="amount_desc">Highest amount</option>
              <option value="amount_asc">Lowest amount</option>
            </select>
          </div>
        </div>
        {period === 'custom' && (
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-xs font-semibold text-ink-600">From<input type="date" aria-label="From date" value={from} onChange={(e) => setFrom(e.target.value)} className={cn(selectCls, 'mt-1 block')} /></label>
            <label className="text-xs font-semibold text-ink-600">To<input type="date" aria-label="To date" value={to} onChange={(e) => setTo(e.target.value)} className={cn(selectCls, 'mt-1 block')} /></label>
            {customBad ? <FieldError msg="From date must be on or before the To date" /> : (!from || !to) && <p className="text-xs text-ink-500">Choose both dates to apply.</p>}
          </div>
        )}
        {filtered && <button type="button" onClick={clear} className="text-xs font-semibold text-primary-700 hover:underline">Clear filters</button>}
      </div>

      {list.isError && <div role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm text-danger-800">{errorMessage(list.error)}</div>}

      {list.isLoading ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-ink-200 bg-white p-12 text-sm text-ink-500"><Loader2 size={18} className="animate-spin text-primary-600" /> Loading...</div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-ink-300 bg-white p-12 text-center">
          <Inbox size={36} className="text-ink-400" />
          <p className="font-semibold text-ink-700">{copy.empty}</p>
          <p className="text-sm text-ink-500">{filtered ? 'Try another period or clear the filters.' : type === 'income' ? 'Payments added on orders appear here automatically.' : 'Add your first expense to start tracking.'}</p>
          <button type="button" onClick={() => setAdding(true)} className={btnPrimary}><Plus size={16} /> {copy.add}</button>
        </div>
      ) : (
        <div className={cn('overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-sm', list.isFetching && 'opacity-70')}>
          <table className="hidden w-full text-sm md:table">
            <thead className="border-b border-ink-200 bg-ink-50 text-left text-xs font-semibold text-ink-600">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">{type === 'income' ? 'Order / customer' : 'Details'}</th>
                <th className="px-4 py-3">Method</th>
                <th className="px-4 py-3">Account</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {rows.map((r) => {
                const w = whenText(r.occurredAt);
                return (
                  <tr key={r.id} data-testid="txn-row" className="hover:bg-ink-50/60">
                    <td className="whitespace-nowrap px-4 py-3"><p className="font-medium text-ink-800">{w.day}</p><p className="text-xs text-ink-500">{w.time}</p></td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-ink-800">{r.categoryLabel}</p>
                      <p className="text-[11px] text-ink-500">{r.sourceType === 'payment' ? 'From order' : r.sourceType === 'salary' ? 'From payroll' : 'Entered by hand'}</p>
                    </td>
                    <td className="max-w-[16rem] px-4 py-3"><Details r={r} /></td>
                    <td className="whitespace-nowrap px-4 py-3 text-ink-700"><span className="inline-flex items-center gap-1.5"><MethodIcon m={r.method} className="text-ink-500" /> {methodLabel(r.method)}</span></td>
                    <td className="px-4 py-3"><AccountBadge account={r.account} /></td>
                    <td className={cn('whitespace-nowrap px-4 py-3 text-right font-bold', type === 'income' ? 'text-success-700' : 'text-danger-700')}>{inrExact(r.amountPaise)}</td>
                    <td className="px-4 py-3"><RowActions r={r} onView={setViewing} onEdit={setEditing} onDelete={setRemoving} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <ul className="divide-y divide-ink-100 md:hidden">
            {rows.map((r) => {
              const w = whenText(r.occurredAt);
              return (
                <li key={r.id} data-testid="txn-card" className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-ink-800">{r.categoryLabel}</p>
                      <p className="text-xs text-ink-500">{w.day}, {w.time}</p>
                    </div>
                    <p className={cn('whitespace-nowrap font-bold', type === 'income' ? 'text-success-700' : 'text-danger-700')}>{inrExact(r.amountPaise)}</p>
                  </div>
                  <Details r={r} />
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-xs text-ink-600"><MethodIcon m={r.method} size={13} /> {methodLabel(r.method)} <AccountBadge account={r.account} /></span>
                    <RowActions r={r} onView={setViewing} onEdit={setEditing} onDelete={setRemoving} />
                  </div>
                </li>
              );
            })}
          </ul>
          {list.data && list.data.total > PAGE_SIZE && (
            <div className="border-t border-ink-100 p-3">
              <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} noun={type === 'income' ? 'entries' : 'expenses'} onPage={setPage} />
            </div>
          )}
        </div>
      )}

      {adding && <EntryModal type={type} onClose={() => setAdding(false)} />}
      {editing && <EntryModal type={type} row={editing} onClose={() => setEditing(null)} />}
      {viewing && (
        <DetailModal row={viewing} onClose={() => setViewing(null)}
          onEdit={() => { setEditing(viewing); setViewing(null); }} onDelete={() => { setRemoving(viewing); setViewing(null); }} />
      )}
      {removing && <DeleteEntryModal row={removing} onClose={() => setRemoving(null)} />}
    </div>
  );
}

function Details({ r }: { r: Txn }) {
  return (
    <div className="min-w-0 text-xs">
      {r.orderId && <Link href={`/app/orders/${r.orderId}`} className="font-semibold text-primary-700 hover:underline">{r.orderCode}</Link>}
      {r.customerName && <p className="truncate text-ink-700">{r.customerName}{r.customerPhone ? ` · ${r.customerPhone}` : ''}</p>}
      {r.personName && <p className="truncate text-ink-700">{r.personName}</p>}
      {r.description && <p className="truncate text-ink-500" title={r.description}>{r.description}</p>}
      {!r.orderId && !r.customerName && !r.personName && !r.description && <span className="text-ink-400">—</span>}
    </div>
  );
}

function RowActions({ r, onView, onEdit, onDelete }: { r: Txn; onView: (r: Txn) => void; onEdit: (r: Txn) => void; onDelete: (r: Txn) => void }) {
  const icon = 'rounded-lg p-2 text-ink-500 transition hover:bg-ink-100 hover:text-primary-700';
  return (
    <div className="flex justify-end gap-1">
      <button type="button" onClick={() => onView(r)} aria-label="View details" title="View details" className={icon}><Eye size={16} /></button>
      {!r.isSystemGenerated && (
        <>
          <button type="button" onClick={() => onEdit(r)} aria-label="Edit" title="Edit" className={icon}><Pencil size={16} /></button>
          <button type="button" onClick={() => onDelete(r)} aria-label="Delete" title="Delete" className="rounded-lg p-2 text-ink-500 transition hover:bg-danger-50 hover:text-danger-700"><Trash2 size={16} /></button>
        </>
      )}
    </div>
  );
}
