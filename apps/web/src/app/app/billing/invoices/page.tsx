'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Ban, Download, Eye, FileText, Loader2, MessageCircle, Search, Wallet, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { download, get } from '@/lib/api';
import { errorMessage, useDebounced } from '@/lib/hooks';
import { dateShort, inrExact } from '@/lib/format';
import { useMe } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { card, iconBtn, inp, selectCls } from '@/lib/styles';
import { Pagination } from '@/components/ui/pagination';
import { CancelInvoiceModal, CollectModal } from '@/components/billing/modals';
import { DocBadge, PayBadge, invoiceWhatsappUrl, type InvoiceRow, type InvoiceStatus, type Paged } from '@/components/billing/shared';

const TABS: { id: InvoiceStatus | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'issued', label: 'Issued' },
  { id: 'paid', label: 'Paid' },
  { id: 'draft', label: 'Drafts' },
  { id: 'cancelled', label: 'Cancelled' },
];
const PAY_FILTERS = [
  { id: 'all', label: 'Any payment state' },
  { id: 'pending', label: 'Unpaid' },
  { id: 'partial', label: 'Part paid' },
  { id: 'paid', label: 'Paid in full' },
  { id: 'overdue', label: 'Overdue' },
] as const;
const PAGE_SIZE = 10;

export default function InvoicesPage() {
  return <Suspense fallback={<div className="flex justify-center p-12 text-ink-400"><Loader2 className="animate-spin" /></div>}><Invoices /></Suspense>;
}

function Invoices() {
  const sp = useSearchParams();
  const router = useRouter();
  const me = useMe();
  const shopName = me.data?.organization?.name ?? '';
  const initialStatus = TABS.some((t) => t.id === sp.get('status')) ? (sp.get('status') as InvoiceStatus) : 'all';
  const initialPay = PAY_FILTERS.some((t) => t.id === sp.get('paymentStatus')) ? sp.get('paymentStatus')! : 'all';
  const [status, setStatus] = useState<InvoiceStatus | 'all'>(initialStatus);
  const [pay, setPay] = useState<string>(initialPay);
  const [search, setSearch] = useState(sp.get('search') ?? '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [collect, setCollect] = useState<InvoiceRow | null>(null);
  const [cancel, setCancel] = useState<InvoiceRow | null>(null);
  const term = useDebounced(search.trim(), 350);
  const rangeBad = !!from && !!to && from > to;

  const filters = { status, paymentStatus: pay, search: term, from: rangeBad ? '' : from, to: rangeBad ? '' : to };
  const q = useQuery({
    queryKey: ['invoices', 'list', filters, page],
    queryFn: () => get<Paged<InvoiceRow>>('/invoices', { ...filters, page, pageSize: PAGE_SIZE }),
  });
  const rows = q.data?.data ?? [];
  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };
  const filtered = status !== 'all' || pay !== 'all' || !!term || !!from || !!to;

  const pdf = async (i: InvoiceRow) => {
    try { await download(`/invoices/${i.id}/pdf`, `${i.number}.pdf`); } catch (e) { toast.error(errorMessage(e)); }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link href="/app/billing" className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-ink-500 hover:text-primary-700"><ArrowLeft size={14} /> Billing Hub</Link>
          <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl"><FileText className="text-primary-600" size={26} /> Invoices</h1>
          <p className="mt-1 text-sm text-ink-500">Every invoice, its payments and what is still due.</p>
        </div>
      </div>

      <div role="tablist" aria-label="Invoice status" className="flex gap-1 overflow-x-auto rounded-xl border border-ink-200 bg-white p-1 shadow-sm">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={status === t.id} onClick={() => reset(setStatus)(t.id)}
            className={cn('flex-1 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold transition', status === t.id ? 'bg-primary-700 text-white shadow-sm' : 'text-ink-600 hover:bg-ink-100')}>
            {t.label}
          </button>
        ))}
      </div>

      <div className={cn(card, 'grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto]')}>
        <div className="relative sm:col-span-2 lg:col-span-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <input aria-label="Search invoices" value={search} onChange={(e) => reset(setSearch)(e.target.value)} placeholder="Invoice no., order code, customer or phone" className={cn(inp, 'pl-9')} />
        </div>
        <select aria-label="Payment state" value={pay} onChange={(e) => reset(setPay)(e.target.value)} className={selectCls}>
          {PAY_FILTERS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
        <label className="flex items-center gap-2 text-xs font-semibold text-ink-500">From <input type="date" aria-label="From date" value={from} onChange={(e) => reset(setFrom)(e.target.value)} className={selectCls} /></label>
        <label className="flex items-center gap-2 text-xs font-semibold text-ink-500">To <input type="date" aria-label="To date" value={to} onChange={(e) => reset(setTo)(e.target.value)} className={selectCls} /></label>
        {rangeBad && <p role="alert" className="text-xs font-medium text-danger-600 sm:col-span-2 lg:col-span-4">The From date is after the To date.</p>}
        {filtered && (
          <button type="button" onClick={() => { setStatus('all'); setPay('all'); setSearch(''); setFrom(''); setTo(''); setPage(1); router.replace('/app/billing/invoices'); }}
            className="flex items-center gap-1 justify-self-start text-xs font-semibold text-primary-700 hover:underline sm:col-span-2 lg:col-span-4">
            <X size={12} /> Clear filters
          </button>
        )}
      </div>

      {q.isError && <div role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm text-danger-800">{errorMessage(q.error)}</div>}

      <div className={card}>
        {q.isLoading ? <div className="flex justify-center p-12 text-ink-400"><Loader2 className="animate-spin" /></div> : !rows.length ? (
          <p className="px-5 py-14 text-center text-sm text-ink-500">{filtered ? 'No invoices match these filters.' : 'No invoices yet. Create one from the Billing Hub.'}</p>
        ) : (
          <>
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full text-sm">
                <thead className="border-b border-ink-100 bg-ink-50 text-left text-xs font-semibold uppercase tracking-wide text-ink-500">
                  <tr>
                    <th className="px-4 py-3">Invoice</th>
                    <th className="px-4 py-3">Order</th>
                    <th className="px-4 py-3">Customer</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3 text-right">Due</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {rows.map((i) => (
                    <tr key={i.id} data-testid="inv-row" className="hover:bg-ink-50/60">
                      <td className="px-4 py-3"><Link href={`/app/billing/invoices/${i.id}`} className="font-bold text-primary-700 hover:underline">{i.number}</Link></td>
                      <td className="px-4 py-3"><Link href={`/app/orders/${i.orderId}`} className="text-ink-700 hover:text-primary-700 hover:underline">{i.orderCode}</Link></td>
                      <td className="px-4 py-3"><span className="block font-semibold text-ink-800">{i.customerName}</span><span className="text-xs text-ink-500">{i.customerPhone}</span></td>
                      <td className="px-4 py-3 text-ink-600">{dateShort(i.createdAt)}{i.dueDate && Number(i.duePaise) > 0 && i.status !== 'cancelled' && <span className={cn('block text-[11px]', i.overdue ? 'font-semibold text-danger-600' : 'text-ink-400')}>Due {dateShort(i.dueDate)}</span>}</td>
                      <td className="px-4 py-3 text-right font-semibold text-ink-900">{inrExact(i.grandTotalPaise)}</td>
                      <td className={cn('px-4 py-3 text-right font-semibold', i.status !== 'cancelled' && Number(i.duePaise) > 0 ? 'text-danger-600' : 'text-ink-400')}>{i.status === 'cancelled' ? '—' : inrExact(i.duePaise)}</td>
                      <td className="px-4 py-3"><span className="flex flex-wrap gap-1"><DocBadge status={i.status} /><PayBadge inv={i} /></span></td>
                      <td className="px-4 py-3"><RowActions i={i} shopName={shopName} onCollect={setCollect} onCancel={setCancel} onPdf={pdf} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y divide-ink-100 lg:hidden">
              {rows.map((i) => (
                <li key={i.id} data-testid="inv-card" className="space-y-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <Link href={`/app/billing/invoices/${i.id}`} className="font-bold text-primary-700">{i.number}</Link>
                      <p className="text-xs text-ink-500">{i.customerName} · Order {i.orderCode} · {dateShort(i.createdAt)}</p>
                    </div>
                    <span className="flex flex-col items-end gap-1"><DocBadge status={i.status} /><PayBadge inv={i} /></span>
                  </div>
                  <div className="flex items-end justify-between gap-2">
                    <p className="text-sm"><span className="font-bold text-ink-900">{inrExact(i.grandTotalPaise)}</span>
                      {i.status !== 'cancelled' && Number(i.duePaise) > 0 && <span className="ml-2 text-xs font-semibold text-danger-600">{inrExact(i.duePaise)} due</span>}</p>
                    <RowActions i={i} shopName={shopName} onCollect={setCollect} onCancel={setCancel} onPdf={pdf} />
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
        {q.data && <Pagination page={page} pageSize={PAGE_SIZE} total={q.data.total} noun="invoices" onPage={setPage} />}
      </div>

      <CollectModal inv={collect} onClose={() => setCollect(null)} />
      <CancelInvoiceModal inv={cancel} onClose={() => setCancel(null)} />
    </div>
  );
}

function RowActions({ i, shopName, onCollect, onCancel, onPdf }: { i: InvoiceRow; shopName: string; onCollect: (i: InvoiceRow) => void; onCancel: (i: InvoiceRow) => void; onPdf: (i: InvoiceRow) => void }) {
  const open = i.status !== 'cancelled';
  const wa = open ? invoiceWhatsappUrl(i, shopName) : null;
  return (
    <span className="flex items-center justify-end gap-0.5">
      <Link href={`/app/billing/invoices/${i.id}`} className={iconBtn} title="View details" aria-label={`View ${i.number}`}><Eye size={16} /></Link>
      {open && Number(i.duePaise) > 0 && (
        <button type="button" onClick={() => onCollect(i)} className={cn(iconBtn, 'text-success-700')} title="Collect payment" aria-label={`Collect payment for ${i.number}`}><Wallet size={16} /></button>
      )}
      <button type="button" onClick={() => onPdf(i)} className={iconBtn} title="Download PDF" aria-label={`Download ${i.number} PDF`}><Download size={16} /></button>
      {wa && <a href={wa} target="_blank" rel="noreferrer" className={cn(iconBtn, 'text-success-700')} title="Send on WhatsApp" aria-label={`Send ${i.number} on WhatsApp`}><MessageCircle size={16} /></a>}
      {open && <button type="button" onClick={() => onCancel(i)} className={cn(iconBtn, 'hover:text-danger-600')} title="Cancel invoice" aria-label={`Cancel ${i.number}`}><Ban size={16} /></button>}
    </span>
  );
}
