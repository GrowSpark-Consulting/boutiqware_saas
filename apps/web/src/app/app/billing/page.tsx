'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, CalendarClock, CheckCircle2, FileText, IndianRupee, Loader2, PlusCircle, Receipt, Search, TrendingUp, Wallet, Zap } from 'lucide-react';
import { get } from '@/lib/api';
import { errorMessage, useDebounced } from '@/lib/hooks';
import { dateShort, inrExact, statusLabel } from '@/lib/format';
import { TONES, type Tone } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { btnPrimary, btnSecondary, card, inp } from '@/lib/styles';
import { Pagination } from '@/components/ui/pagination';
import { MethodIcon } from '@/components/banking/shared';
import { DocBadge, PayBadge, type BillableOrder, type BillingStats, type InvoiceRow, type Paged } from '@/components/billing/shared';

/** Billing Hub (live billing dashboard): sales, collections, dues, channel share, orders ready to bill, latest invoices. */
export default function BillingHubPage() {
  const stats = useQuery({ queryKey: ['billing', 'stats'], queryFn: () => get<BillingStats>('/invoices/stats') });
  const recent = useQuery({ queryKey: ['invoices', 'recent'], queryFn: () => get<Paged<InvoiceRow>>('/invoices', { pageSize: 6 }) });
  const s = stats.data;
  const readyRef = useRef<HTMLElement>(null);

  const channels = s
    ? ([
        { m: 'cash', label: 'Cash', paise: s.cashPaise, tone: 'success' },
        { m: 'upi', label: 'UPI', paise: s.upiPaise, tone: 'secondary' },
        { m: 'bank_transfer', label: 'Bank transfer', paise: s.bankTransferPaise, tone: 'primary' },
        { m: 'card', label: 'Card', paise: s.cardPaise, tone: 'accent' },
      ] as { m: string; label: string; paise: number; tone: Tone }[])
    : [];
  const channelTotal = channels.reduce((a, c) => a + Number(c.paise), 0);

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl"><Receipt className="text-primary-600" size={28} /> Billing &amp; Invoicing</h1>
          <p className="mt-1 text-sm text-ink-500">Final bills from orders, payments against them and what is still owed.</p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Link href="/app/billing/invoices" className={btnSecondary}><FileText size={16} /> All invoices</Link>
          <button type="button" onClick={() => { readyRef.current?.scrollIntoView({ behavior: 'smooth' }); readyRef.current?.querySelector('input')?.focus(); }} className={btnPrimary}>
            <PlusCircle size={16} /> New invoice
          </button>
        </div>
      </div>

      {stats.isError && <div role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm text-danger-800">{errorMessage(stats.error)}</div>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi testid="stat-sales" tone="primary" icon={TrendingUp} title="Total sales" value={s?.totalSalesPaise} foot={s ? `${s.invoices - s.cancelled} active ${s.invoices - s.cancelled === 1 ? 'invoice' : 'invoices'}` : ''} />
        <Kpi testid="stat-today" tone="success" icon={Wallet} title="Today's collections" value={s?.todayCollectionPaise} foot="All money in today" />
        <Kpi testid="stat-due" tone="danger" icon={AlertTriangle} title="Outstanding dues" value={s?.outstandingPaise}
          foot={s ? (s.overdue ? `${s.overdue} overdue · ${inrExact(s.overduePaise)}` : `${s.unpaid} ${s.unpaid === 1 ? 'invoice' : 'invoices'} with a balance`) : ''}
          href="/app/billing/invoices?paymentStatus=pending" />
        <Kpi testid="stat-settled" tone="accent" icon={CheckCircle2} title="Total settled" value={s?.settledPaise} foot="Paid against active invoices" />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className={cn(card, 'p-5 lg:col-span-2')} aria-labelledby="ch-title">
          <h2 id="ch-title" className="text-base font-bold text-ink-900">Payment channel share</h2>
          <p className="text-xs text-ink-500">All income received, by how it was paid.</p>
          {!s ? <Skeleton /> : channelTotal === 0 ? (
            <p className="py-8 text-center text-sm text-ink-500">No payments received yet.</p>
          ) : (
            <>
              <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-ink-100" aria-hidden>
                {channels.filter((c) => c.paise > 0).map((c) => (
                  <div key={c.m} style={{ width: `${(c.paise / channelTotal) * 100}%`, background: TONES[c.tone].dot }} />
                ))}
              </div>
              <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                {channels.map((c) => (
                  <li key={c.m} data-testid={`ch-${c.m}`} className="flex items-center justify-between rounded-xl border border-ink-100 px-3 py-2.5">
                    <span className="flex items-center gap-2 text-sm font-semibold text-ink-700">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg" style={{ background: TONES[c.tone].bg, color: TONES[c.tone].color }}><MethodIcon m={c.m} /></span>
                      {c.label}
                    </span>
                    <span className="text-right">
                      <span className="block text-sm font-bold text-ink-900">{inrExact(c.paise)}</span>
                      <span className="block text-[11px] text-ink-500">{channelTotal ? Math.round((c.paise * 100) / channelTotal) : 0}%</span>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section className={cn(card, 'p-5')} aria-labelledby="st-title">
          <h2 id="st-title" className="text-base font-bold text-ink-900">Invoices by status</h2>
          {!s ? <Skeleton /> : (
            <ul className="mt-3 space-y-2">
              {([
                ['issued', 'Issued, awaiting payment', s.issued],
                ['paid', 'Paid in full', s.paid],
                ['draft', 'Drafts', s.draft],
                ['cancelled', 'Cancelled', s.cancelled],
              ] as const).map(([k, label, n]) => (
                <li key={k}>
                  <Link href={`/app/billing/invoices?status=${k}`} data-testid={`count-${k}`} className="flex items-center justify-between rounded-xl border border-ink-100 px-3 py-2.5 text-sm transition hover:border-primary-200 hover:bg-primary-50/40">
                    <span className="flex items-center gap-2"><DocBadge status={k} /> <span className="text-ink-600">{label}</span></span>
                    <span className="font-bold text-ink-900">{n}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <ReadyToBill sectionRef={readyRef} readyCount={s?.readyToBill} />

      <section className={card} aria-labelledby="rc-title">
        <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
          <h2 id="rc-title" className="text-base font-bold text-ink-900">Latest invoices</h2>
          <Link href="/app/billing/invoices" className="flex items-center gap-1 text-sm font-semibold text-primary-700 hover:underline">View all <ArrowRight size={14} /></Link>
        </div>
        {recent.isLoading ? <Skeleton /> : !recent.data?.data.length ? (
          <p className="px-5 py-10 text-center text-sm text-ink-500">No invoices yet. Create one from an order that is ready for delivery.</p>
        ) : (
          <ul className="divide-y divide-ink-100">
            {recent.data.data.map((i) => (
              <li key={i.id}>
                <Link href={`/app/billing/invoices/${i.id}`} data-testid="recent-invoice" className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 transition hover:bg-ink-50">
                  <span>
                    <span className="block text-sm font-bold text-primary-700">{i.number}</span>
                    <span className="block text-xs text-ink-500">{i.customerName} · Order {i.orderCode} · {dateShort(i.createdAt)}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="text-right">
                      <span className="block text-sm font-bold text-ink-900">{inrExact(i.grandTotalPaise)}</span>
                      {Number(i.duePaise) > 0 && i.status !== 'cancelled' && <span className="block text-[11px] font-semibold text-danger-600">{inrExact(i.duePaise)} due</span>}
                    </span>
                    <DocBadge status={i.status} />
                    <PayBadge inv={i} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Kpi({ testid, tone, icon: Icon, title, value, foot, href }: { testid: string; tone: Tone; icon: typeof Wallet; title: string; value?: number; foot: string; href?: string }) {
  const t = TONES[tone];
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">{title}</p>
          <p data-testid={testid} className="mt-1 truncate text-2xl font-bold" style={{ color: t.text }}>{value === undefined ? '…' : inrExact(value)}</p>
        </div>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ background: t.bg, color: t.color }}><Icon size={20} /></span>
      </div>
      <p className="mt-2 text-xs text-ink-500">{foot}</p>
    </>
  );
  return href ? <Link href={href} className={cn(card, 'block p-5 transition hover:border-primary-200')}>{body}</Link> : <div className={cn(card, 'p-5')}>{body}</div>;
}

function Skeleton() {
  return <div className="flex items-center justify-center py-10 text-ink-400"><Loader2 className="animate-spin" size={20} /></div>;
}

/** Orders without an active invoice. Ready for delivery and delivered first; "All open orders" widens the list. */
function ReadyToBill({ sectionRef, readyCount }: { sectionRef: React.RefObject<HTMLElement | null>; readyCount?: number }) {
  const [scope, setScope] = useState<'ready' | 'all'>('ready');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const term = useDebounced(search.trim(), 350);
  const q = useQuery({
    queryKey: ['billing', 'billable', scope, term, page],
    queryFn: () => get<Paged<BillableOrder>>('/invoices/billable', { scope, search: term, page, pageSize: 8 }),
  });
  const rows = q.data?.data ?? [];

  return (
    <section ref={sectionRef} className={card} aria-labelledby="rb-title">
      <div className="flex flex-col gap-3 border-b border-ink-100 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 id="rb-title" className="flex items-center gap-2 text-base font-bold text-ink-900">
            Ready to bill
            {readyCount !== undefined && <span data-testid="ready-count" className="rounded-full bg-primary-50 px-2 py-0.5 text-xs font-bold text-primary-700">{readyCount}</span>}
          </h2>
          <p className="text-xs text-ink-500">Orders without an invoice. Creating one fixes the final price and locks the order.</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div role="tablist" aria-label="Which orders" className="flex rounded-lg border border-ink-200 p-0.5">
            {(['ready', 'all'] as const).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={scope === k} onClick={() => { setScope(k); setPage(1); }}
                className={cn('flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition', scope === k ? 'bg-primary-700 text-white' : 'text-ink-600 hover:bg-ink-100')}>
                {k === 'ready' ? 'Ready / delivered' : 'All open orders'}
              </button>
            ))}
          </div>
          <div className="relative sm:w-64">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
            <input aria-label="Search orders to bill" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Order code, customer or phone" className={cn(inp, 'py-2 pl-9')} />
          </div>
        </div>
      </div>
      {q.isError ? <p role="alert" className="p-5 text-sm text-danger-700">{errorMessage(q.error)}</p> : q.isLoading ? <Skeleton /> : !rows.length ? (
        <p className="px-5 py-10 text-center text-sm text-ink-500">{term ? 'No matching orders without an invoice.' : scope === 'ready' ? 'Every ready or delivered order already has an invoice.' : 'No open orders without an invoice.'}</p>
      ) : (
        <ul className="divide-y divide-ink-100">
          {rows.map((o) => {
            const range = !o.pricingLocked && o.totalMinPaise !== o.totalMaxPaise;
            return (
              <li key={o.id} data-testid="billable-row" className="flex flex-col gap-3 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink-900">
                    <Link href={`/app/orders/${o.id}`} className="text-primary-700 hover:underline">{o.code}</Link>
                    <span className="rounded-full bg-ink-100 px-2 py-0.5 text-[11px] font-semibold text-ink-600">{statusLabel(o.status)}</span>
                    {o.isRush && <span className="flex items-center gap-0.5 rounded-full bg-danger-50 px-2 py-0.5 text-[11px] font-bold text-danger-700"><Zap size={11} /> Rush</span>}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-500">
                    {o.customerName} · {o.customerPhone} · {o.garments} {o.garments === 1 ? 'garment' : 'garments'}
                    {o.deliveryDate && <> · <CalendarClock size={11} className="inline" /> {dateShort(o.deliveryDate)}</>}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-4 sm:justify-end">
                  <div className="text-right">
                    <p className="flex items-center justify-end gap-0.5 text-sm font-bold text-ink-900"><IndianRupee size={12} className="text-ink-400" />{range ? `${inrExact(o.totalMinPaise)} – ${inrExact(o.totalMaxPaise)}` : inrExact(o.totalMaxPaise)}</p>
                    <p className="text-[11px] text-ink-500">Paid {inrExact(o.totalPaidPaise)}{range && <span className="font-semibold text-warning-700"> · price not final</span>}</p>
                  </div>
                  <Link href={`/app/billing/create/${o.id}`} className={cn(btnPrimary, 'px-3 py-2 text-xs')}>Create invoice</Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {q.data && <Pagination page={page} pageSize={8} total={q.data.total} noun="orders" onPage={setPage} />}
    </section>
  );
}
