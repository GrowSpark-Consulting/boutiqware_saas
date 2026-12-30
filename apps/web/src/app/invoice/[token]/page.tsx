'use client';

import { use } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Loader2, Printer } from 'lucide-react';
import { PAYMENT_METHOD_LABELS } from '@bw/domain';
import { get } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { dateShort, inrExact } from '@/lib/format';
import { cn } from '@/lib/utils';

interface PublicInvoice {
  shop: { name: string; logoUrl: string | null; address: string | null; phone: string | null; email: string | null; gstin: string | null; invoiceFooter: string | null };
  customer: { name: string; phone: string; addressLine1: string | null; addressLine2: string | null; city: string | null; state: string | null; pincode: string | null };
  order: { code: string; orderDate: string; deliveryDate: string | null; status: string; totalMinPaise: number; totalMaxPaise: number; totalPaidPaise: number; balanceMinPaise: number; balanceMaxPaise: number };
  invoice: {
    number: string; status: string; createdAt: string; issuedAt: string | null; dueDate: string | null; notes: string | null; cancelReason: string | null;
    subtotalPaise: number; discountType: string; discountValue: number; discountPaise: number; taxPercent: number; taxPaise: number; grandTotalPaise: number; paidPaise: number; duePaise: number;
    items: { description: string; qty: number; unitPricePaise: number; amountPaise: number }[];
  } | null;
  garments: { name: string; quantity: number; totalMinPaise: number; totalMaxPaise: number; finalPricePaise: number | null }[];
  payments: { amountPaise: number; method: string; type: string; paidAt: string }[];
}

/** Public invoice (or receipt when the order has no invoice yet). No sign-in: the secret link is the key. */
export default function PublicInvoicePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const q = useQuery({ queryKey: ['public-invoice', token], queryFn: () => get<PublicInvoice>(`/public/invoice/${encodeURIComponent(token)}`), retry: false });

  if (q.isLoading) return <div className="flex min-h-screen items-center justify-center text-ink-400"><Loader2 className="animate-spin" /></div>;
  if (q.isError || !q.data)
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div role="alert" className="max-w-sm rounded-2xl border border-ink-200 bg-white p-6 text-center shadow-sm">
          <AlertCircle className="mx-auto text-danger-500" />
          <p className="mt-2 font-semibold text-ink-900">This link does not work</p>
          <p className="mt-1 text-sm text-ink-500">{q.isError ? errorMessage(q.error) : 'Invoice not found.'} Please ask the shop for a new link.</p>
        </div>
      </div>
    );

  const { shop, customer: c, order: o, invoice: inv, garments, payments } = q.data;
  const cancelled = inv?.status === 'cancelled';
  const address = [c.addressLine1, c.addressLine2, c.city, c.state, c.pincode].filter(Boolean).join(', ');
  const range = !inv && o.totalMinPaise !== o.totalMaxPaise;

  return (
    <div className="min-h-screen bg-ink-50 px-3 py-6 print:bg-white print:p-0 sm:px-6">
      <div className="mx-auto max-w-3xl">
        <div className="mb-3 flex justify-end print:hidden">
          <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm font-semibold text-ink-700 hover:border-primary-300"><Printer size={16} /> Print</button>
        </div>
        <article className="overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-sm print:rounded-none print:border-0 print:shadow-none">
          <header className="flex flex-col gap-4 border-b border-ink-100 p-6 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {shop.logoUrl && <img src={shop.logoUrl} alt="" className="h-14 w-14 rounded-lg object-contain" />}
              <div>
                <h1 data-testid="pub-shop" className="text-xl font-bold text-primary-800">{shop.name}</h1>
                {shop.address && <p className="text-xs text-ink-500">{shop.address}</p>}
                <p className="text-xs text-ink-500">{[shop.phone, shop.email].filter(Boolean).join(' · ')}</p>
                {shop.gstin && <p className="text-xs text-ink-500">GSTIN {shop.gstin}</p>}
              </div>
            </div>
            <div className="sm:text-right">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">{inv ? 'Invoice' : 'Order receipt'}</p>
              <p data-testid="pub-number" className="text-lg font-bold text-ink-900">{inv ? inv.number : o.code}</p>
              <p className="text-xs text-ink-500">{inv ? `Date ${dateShort(inv.issuedAt ?? inv.createdAt)}` : `Ordered ${dateShort(o.orderDate)}`}</p>
              {inv && <p className="text-xs text-ink-500">Order {o.code}</p>}
            </div>
          </header>

          {cancelled && <p role="status" className="border-b border-danger-200 bg-danger-50 px-6 py-3 text-sm font-semibold text-danger-800">This invoice has been cancelled. Please contact the shop for the current bill.</p>}

          <section className="grid gap-4 border-b border-ink-100 p-6 sm:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Billed to</p>
              <p className="mt-1 font-bold text-ink-900">{c.name}</p>
              <p className="text-sm text-ink-600">{c.phone}</p>
              {address && <p className="text-sm text-ink-600">{address}</p>}
            </div>
            <div className="sm:text-right">
              {o.deliveryDate && <p className="text-sm text-ink-600">Delivery {dateShort(o.deliveryDate)}</p>}
              {inv?.dueDate && Number(inv.duePaise) > 0 && !cancelled && <p className="text-sm font-semibold text-danger-700">Payment due by {dateShort(inv.dueDate)}</p>}
            </div>
          </section>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-ink-50 text-left text-xs font-semibold uppercase tracking-wide text-ink-500">
                <tr><th className="px-6 py-2">Description</th><th className="px-4 py-2 text-right">Qty</th><th className="px-6 py-2 text-right">Amount</th></tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {inv
                  ? inv.items.map((l, i) => (
                      <tr key={i}><td className="px-6 py-2.5 text-ink-800">{l.description}</td><td className="px-4 py-2.5 text-right text-ink-600">{Number(l.qty)}</td><td className="px-6 py-2.5 text-right font-semibold text-ink-900">{inrExact(l.amountPaise)}</td></tr>
                    ))
                  : garments.map((g, i) => (
                      <tr key={i}>
                        <td className="px-6 py-2.5 text-ink-800">{g.name}</td>
                        <td className="px-4 py-2.5 text-right text-ink-600">{g.quantity}</td>
                        <td className="px-6 py-2.5 text-right font-semibold text-ink-900">
                          {g.finalPricePaise != null ? inrExact(g.finalPricePaise) : g.totalMinPaise === g.totalMaxPaise ? inrExact(g.totalMaxPaise) : `${inrExact(g.totalMinPaise)} – ${inrExact(g.totalMaxPaise)}`}
                        </td>
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>

          <section className="flex justify-end border-t border-ink-100 p-6">
            <dl className="w-full max-w-xs space-y-1.5 text-sm">
              {inv ? (
                <>
                  <Row label="Subtotal" value={inrExact(inv.subtotalPaise)} />
                  {Number(inv.discountPaise) > 0 && <Row label={inv.discountType === 'percentage' ? `Discount (${Number(inv.discountValue)}%)` : 'Discount'} value={`- ${inrExact(inv.discountPaise)}`} />}
                  {Number(inv.taxPaise) > 0 && <Row label={`Tax (${Number(inv.taxPercent)}%)`} value={inrExact(inv.taxPaise)} />}
                  <Row label="Total" value={inrExact(inv.grandTotalPaise)} testid="pub-total" strong />
                  <Row label="Paid" value={inrExact(inv.paidPaise)} />
                  {!cancelled && <Row label="Balance due" value={inrExact(inv.duePaise)} testid="pub-due" strong danger={Number(inv.duePaise) > 0} />}
                </>
              ) : (
                <>
                  <Row label="Estimated total" value={range ? `${inrExact(o.totalMinPaise)} – ${inrExact(o.totalMaxPaise)}` : inrExact(o.totalMaxPaise)} strong />
                  <Row label="Paid" value={inrExact(o.totalPaidPaise)} />
                  <Row label="Balance" value={range ? `${inrExact(o.balanceMinPaise)} – ${inrExact(o.balanceMaxPaise)}` : inrExact(o.balanceMaxPaise)} strong danger={o.balanceMaxPaise > 0} />
                </>
              )}
            </dl>
          </section>

          {payments.length > 0 && (
            <section className="border-t border-ink-100 p-6">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-500">Payments received</h2>
              <ul className="mt-2 divide-y divide-ink-100 text-sm">
                {payments.map((p, i) => (
                  <li key={i} className="flex justify-between py-2"><span className="text-ink-600">{dateShort(p.paidAt)} · {PAYMENT_METHOD_LABELS[p.method] ?? p.method}</span><span className="font-semibold text-ink-900">{inrExact(p.amountPaise)}</span></li>
                ))}
              </ul>
            </section>
          )}

          {(inv?.notes || shop.invoiceFooter) && (
            <footer className="space-y-2 border-t border-ink-100 p-6 text-xs text-ink-500">
              {inv?.notes && <p><span className="font-semibold text-ink-700">Notes: </span>{inv.notes}</p>}
              {shop.invoiceFooter && <p className="whitespace-pre-line">{shop.invoiceFooter}</p>}
            </footer>
          )}
        </article>
        <p className="mt-4 text-center text-[11px] text-ink-400 print:hidden">Thank you for choosing {shop.name}.</p>
      </div>
    </div>
  );
}

function Row({ label, value, strong, danger, testid }: { label: string; value: string; strong?: boolean; danger?: boolean; testid?: string }) {
  return (
    <div className={cn('flex justify-between gap-3', strong && 'border-t border-ink-100 pt-1.5')}>
      <dt className="text-ink-600">{label}</dt>
      <dd data-testid={testid} className={cn(strong ? 'font-bold' : 'font-semibold', danger ? 'text-danger-700' : 'text-ink-900')}>{value}</dd>
    </div>
  );
}
