'use client';

import { use, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, Ban, CalendarClock, Copy, Download, FileText, Loader2, MessageCircle, Pencil, Send, User, Wallet } from 'lucide-react';
import toast from 'react-hot-toast';
import { download, get, patch } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { dateShort, dateTime, inrExact, statusLabel } from '@/lib/format';
import { useMe } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { btnPrimary, btnSecondary, card } from '@/lib/styles';
import { MethodIcon, methodLabel } from '@/components/banking/shared';
import { CancelInvoiceModal, CollectModal, EditInvoiceModal } from '@/components/billing/modals';
import { DocBadge, PayBadge, invoiceWhatsappUrl, useRefreshBilling, type InvoiceDetail } from '@/components/billing/shared';

const PAY_TYPE: Record<string, string> = { advance: 'Advance', full: 'Full payment', final_settlement: 'Final settlement', partial: 'Part payment' };

/** Invoice details (live billing/invoices/:id): bill, payments, collect, issue, cancel, PDF and WhatsApp share. */
export default function InvoiceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: me } = useMe();
  const refresh = useRefreshBilling();
  const [collect, setCollect] = useState(false);
  const [cancel, setCancel] = useState(false);
  const [edit, setEdit] = useState(false);
  const q = useQuery({ queryKey: ['invoices', 'detail', id], queryFn: () => get<InvoiceDetail>(`/invoices/${id}`) });
  const inv = q.data;

  const issue = useMutation({
    mutationFn: () => patch<InvoiceDetail>(`/invoices/${id}`, { status: 'issued' }),
    onSuccess: async (d) => { await refresh(); toast.success(`Invoice ${d.number} issued`); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (q.isLoading) return <div className="flex justify-center p-16 text-ink-400"><Loader2 className="animate-spin" /></div>;
  if (q.isError || !inv)
    return (
      <div className="mx-auto max-w-xl p-8 text-center">
        <p role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm text-danger-800">{q.isError ? errorMessage(q.error) : 'Invoice not found.'}</p>
        <Link href="/app/billing/invoices" className={cn(btnSecondary, 'mt-4')}><ArrowLeft size={16} /> All invoices</Link>
      </div>
    );

  const open = inv.status !== 'cancelled';
  const due = Number(inv.duePaise);
  const shopName = me?.organization?.name ?? '';
  const wa = open ? invoiceWhatsappUrl(inv, shopName) : null;
  const publicUrl = inv.publicToken && typeof window !== 'undefined' ? `${window.location.origin}/invoice/${inv.publicToken}` : null;
  const costs = inv.snapshot?.costs;
  const discountLabel = inv.discountType === 'percentage' ? `Discount (${Number(inv.discountValue)}%)` : 'Discount';

  const pdf = async () => {
    try { await download(`/invoices/${inv.id}/pdf`, `${inv.number}.pdf`); } catch (e) { toast.error(errorMessage(e)); }
  };
  const copy = async () => {
    if (!publicUrl) return;
    try { await navigator.clipboard.writeText(publicUrl); toast.success('Invoice link copied'); } catch { toast.error('Could not copy. Long-press the link to copy it.'); }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6 lg:p-8">
      <Link href="/app/billing/invoices" className="inline-flex items-center gap-1 text-sm font-semibold text-ink-500 hover:text-primary-700"><ArrowLeft size={14} /> All invoices</Link>

      <header className="flex flex-col gap-4 rounded-2xl bg-primary-800 p-5 text-white shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-primary-200"><FileText size={14} /> Invoice</p>
          <h1 className="mt-1 flex flex-wrap items-center gap-2 text-2xl font-bold"><span data-testid="inv-number">{inv.number}</span> <DocBadge status={inv.status} /> <PayBadge inv={inv} /></h1>
          <p className="mt-1 text-sm text-primary-100">Created {dateShort(inv.createdAt)}{inv.issuedAt && ` · Issued ${dateShort(inv.issuedAt)}`}</p>
        </div>
        <div className="flex flex-wrap gap-2 lg:shrink-0 lg:justify-end">
          {inv.status === 'draft' && (
            <button type="button" onClick={() => issue.mutate()} disabled={issue.isPending} className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-primary-800 hover:bg-primary-50 disabled:opacity-60">
              {issue.isPending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} Issue invoice
            </button>
          )}
          {open && due > 0 && (
            <button type="button" onClick={() => setCollect(true)} className="inline-flex items-center gap-2 rounded-lg bg-accent-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-700"><Wallet size={16} /> Collect payment</button>
          )}
          <button type="button" onClick={pdf} className="inline-flex items-center gap-2 rounded-lg border border-white/20 px-4 py-2.5 text-sm font-semibold hover:bg-white/10"><Download size={16} /> PDF</button>
          {wa && <a href={wa} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-lg border border-white/20 px-4 py-2.5 text-sm font-semibold hover:bg-white/10"><MessageCircle size={16} /> WhatsApp</a>}
          {open && <button type="button" onClick={() => setEdit(true)} className="inline-flex items-center gap-2 rounded-lg border border-white/20 px-4 py-2.5 text-sm font-semibold hover:bg-white/10"><Pencil size={16} /> Edit</button>}
          {open && <button type="button" onClick={() => setCancel(true)} className="inline-flex items-center gap-2 rounded-lg border border-danger-300/40 px-4 py-2.5 text-sm font-semibold text-danger-100 hover:bg-danger-600/30"><Ban size={16} /> Cancel</button>}
        </div>
      </header>

      {inv.status === 'cancelled' && (
        <div role="status" data-testid="cancelled-note" className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm text-danger-800">
          Cancelled {inv.cancelledAt ? dateTime(inv.cancelledAt) : ''}{inv.cancelReason ? `: ${inv.cancelReason}` : ''}. Payments stay on the order.
        </div>
      )}
      {inv.status === 'draft' && <div role="status" className="rounded-xl border border-ink-200 bg-ink-50 p-4 text-sm text-ink-700">This is a draft. Issue it when it is ready to send to the customer.</div>}

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          <section className={cn(card, 'grid gap-4 p-5 sm:grid-cols-2')} aria-label="Customer and order">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-500"><User size={13} /> Billed to</p>
              <Link href={`/app/customers/${inv.customerId}`} className="mt-1 block text-base font-bold text-ink-900 hover:text-primary-700">{inv.customerName}</Link>
              <p className="text-sm text-ink-600">{inv.customerPhone}{inv.customerCode ? ` · ${inv.customerCode}` : ''}</p>
            </div>
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-500"><CalendarClock size={13} /> Order</p>
              <p className="mt-1 text-sm font-semibold text-ink-800"><Link href={`/app/orders/${inv.orderId}`} className="text-primary-700 hover:underline">{inv.orderCode}</Link> <span className="ml-1 rounded-full bg-ink-100 px-2 py-0.5 text-[11px] text-ink-600">{statusLabel(inv.orderStatus)}</span></p>
              <p className="text-sm text-ink-600">{inv.deliveryDate ? `Delivery ${dateShort(inv.deliveryDate)}` : 'No delivery date'}</p>
              {open && due > 0 && inv.dueDate && <p className={cn('text-sm', inv.overdue ? 'font-semibold text-danger-600' : 'text-ink-600')}>Payment due by {dateShort(inv.dueDate)}{inv.overdue ? ' (overdue)' : ''}</p>}
            </div>
          </section>

          <section className={card} aria-labelledby="it-title">
            <h2 id="it-title" className="border-b border-ink-100 px-5 py-3 text-sm font-bold text-ink-900">Services</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-ink-50 text-left text-xs font-semibold uppercase tracking-wide text-ink-500">
                  <tr><th className="px-4 py-2">Description</th><th className="px-4 py-2 text-right">Qty</th><th className="px-4 py-2 text-right">Rate</th><th className="px-4 py-2 text-right">Amount</th></tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {inv.items.map((l) => (
                    <tr key={l.id} data-testid="item-row">
                      <td className="px-4 py-2.5 font-semibold text-ink-800">{l.description}</td>
                      <td className="px-4 py-2.5 text-right text-ink-600">{Number(l.qty)}</td>
                      <td className="px-4 py-2.5 text-right text-ink-600">{inrExact(l.unitPricePaise)}</td>
                      <td className="px-4 py-2.5 text-right font-semibold text-ink-900">{inrExact(l.amountPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {inv.notes && <p className="border-t border-ink-100 px-5 py-3 text-sm text-ink-600"><span className="font-semibold text-ink-700">Notes: </span>{inv.notes}</p>}
          </section>

          <section className={card} aria-labelledby="py-title">
            <h2 id="py-title" className="border-b border-ink-100 px-5 py-3 text-sm font-bold text-ink-900">Payments received</h2>
            {!inv.payments.length ? (
              <p className="px-5 py-8 text-center text-sm text-ink-500">{open ? 'No payments yet for this invoice.' : 'No payments linked. Payments stay on the order after cancelling.'}</p>
            ) : (
              <ul className="divide-y divide-ink-100">
                {inv.payments.map((p) => (
                  <li key={p.id} data-testid="payment-row" className="flex items-center justify-between gap-3 px-5 py-3">
                    <span className="flex items-center gap-3">
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-success-50 text-success-700"><MethodIcon m={p.method} /></span>
                      <span>
                        <span className="block text-sm font-semibold text-ink-800">{methodLabel(p.method)} · {PAY_TYPE[p.type] ?? p.type}</span>
                        <span className="block text-xs text-ink-500">{dateTime(p.paidAt)}{p.referenceNumber ? ` · Ref ${p.referenceNumber}` : ''}</span>
                      </span>
                    </span>
                    <span className="font-bold text-success-700">{inrExact(p.amountPaise)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="space-y-5 lg:sticky lg:top-4 lg:self-start">
          <section className={cn(card, 'overflow-hidden')} aria-labelledby="tt-title">
            <h2 id="tt-title" className="border-b border-ink-100 px-5 py-3 text-sm font-bold text-ink-900">Totals</h2>
            <dl className="space-y-2 p-5 text-sm">
              <Line label="Subtotal" value={inrExact(inv.subtotalPaise)} />
              {Number(inv.discountPaise) > 0 && <Line label={discountLabel} value={`- ${inrExact(inv.discountPaise)}`} cls="text-success-700" />}
              <Line label={`Tax (${Number(inv.taxPercent)}%)`} value={inrExact(inv.taxPaise)} />
              <div className="border-t border-ink-100 pt-2"><Line label="Grand total" value={inrExact(inv.grandTotalPaise)} testid="d-grand" cls="text-lg font-bold text-ink-900" /></div>
              <Line label="Paid" value={inrExact(inv.paidPaise)} testid="d-paid" cls="text-success-700" />
              {open && <div className="rounded-lg bg-danger-50 px-3 py-2"><Line label="Balance due" value={inrExact(due)} testid="d-due" cls="font-bold text-danger-700" /></div>}
            </dl>
            {open && due > 0 && <div className="border-t border-ink-100 p-5"><button type="button" onClick={() => setCollect(true)} className={cn(btnPrimary, 'w-full')}><Wallet size={16} /> Collect payment</button></div>}
          </section>

          {publicUrl && open && (
            <section className={cn(card, 'space-y-2 p-5')} aria-labelledby="sh-title">
              <h2 id="sh-title" className="text-sm font-bold text-ink-900">Customer link</h2>
              <p className="text-xs text-ink-500">Anyone with this link can see the invoice. No sign-in needed.</p>
              <p data-testid="public-link" className="break-all rounded-lg bg-ink-50 px-3 py-2 text-xs text-ink-700">{publicUrl}</p>
              <div className="flex gap-2">
                <button type="button" onClick={copy} className={cn(btnSecondary, 'flex-1 px-3 py-2 text-xs')}><Copy size={14} /> Copy</button>
                <a href={publicUrl} target="_blank" rel="noreferrer" className={cn(btnSecondary, 'flex-1 px-3 py-2 text-xs')}>Open</a>
              </div>
            </section>
          )}

          {costs && (
            <section className={cn(card, 'space-y-2 p-5 text-sm')} aria-labelledby="pf-title">
              <h2 id="pf-title" className="text-sm font-bold text-ink-900">Profit <span className="font-normal text-ink-400">(only you see this)</span></h2>
              <Line label="Material" value={inrExact(costs.materialCostPaise)} />
              <Line label="Labour" value={inrExact(costs.labourCostPaise)} />
              <Line label="Outsourcing" value={inrExact(costs.outsourcingCostPaise)} />
              <div className="border-t border-ink-100 pt-2"><Line label="Estimated profit" value={inrExact(inv.snapshot?.estimatedProfitPaise ?? 0)} cls="font-bold text-success-700" /></div>
            </section>
          )}
        </aside>
      </div>

      <CollectModal inv={collect ? inv : null} onClose={() => setCollect(false)} />
      <CancelInvoiceModal inv={cancel ? inv : null} onClose={() => setCancel(false)} />
      <EditInvoiceModal inv={edit ? inv : null} onClose={() => setEdit(false)} />
    </div>
  );
}

function Line({ label, value, testid, cls }: { label: string; value: string; testid?: string; cls?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-ink-600">{label}</dt>
      <dd data-testid={testid} className={cn('font-semibold text-ink-800', cls)}>{value}</dd>
    </div>
  );
}
