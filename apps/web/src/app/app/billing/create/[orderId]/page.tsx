'use client';

import { use, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { addDays, isoDateInTz } from '@bw/domain';
import { AlertTriangle, ArrowLeft, CalendarClock, FileCheck2, Loader2, Lock, Percent, Receipt, User, Zap } from 'lucide-react';
import toast from 'react-hot-toast';
import { get, post } from '@/lib/api';
import { errorMessage, useDebounced } from '@/lib/hooks';
import { dateShort, inrExact, statusLabel } from '@/lib/format';
import { useMe } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { btnPrimary, btnSecondary, card, inp, lbl, toPaise } from '@/lib/styles';
import { FieldError } from '@/components/ui/field-error';
import { useRefreshBilling, type InvoiceDetail } from '@/components/billing/shared';

type DiscountType = 'none' | 'flat' | 'percentage';
interface PreviewLine { garmentId: string; code: string; description: string; categoryName: string | null; qty: number; unitPricePaise: number; amountPaise: number }
interface Preview {
  order: { id: string; code: string; status: string; orderDate: string; deliveryDate: string | null; isRush: boolean; pricingLocked: boolean; totalMinPaise: number; totalMaxPaise: number; totalPaidPaise: number };
  customer: { id: string; name: string; code: string; phone: string };
  lines: PreviewLine[];
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  grandTotalPaise: number;
  taxPercent: number;
  defaultTaxPercent: number;
  paidPaise: number;
  duePaise: number;
  outsourcingCostPaise: number;
  existingInvoice: { id: string; number: string } | null;
  blockers: { code: string; message: string }[];
}

/** "12" or "12.5" (up to 100, two decimals) -> number; null when not valid. Percentages only, never money. */
function toPercent(t: string): number | null {
  const v = t.trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(v)) return null;
  const n = Number(v);
  return n <= 100 ? n : null;
}

/** Create the final invoice for an order (live billing/create/:orderId). Totals come from the server preview. */
export default function CreateInvoicePage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = use(params);
  const router = useRouter();
  const refresh = useRefreshBilling();
  const { data: me } = useMe();
  const tz = me?.settings?.timezone ?? 'Asia/Kolkata';

  const [discountType, setDiscountType] = useState<DiscountType>('none');
  const [discountText, setDiscountText] = useState('');
  const [taxText, setTaxText] = useState<string | null>(null);
  const [dueDate, setDueDate] = useState(() => addDays(isoDateInTz(new Date(), tz), 7));
  const [notes, setNotes] = useState('');
  const [costs, setCosts] = useState({ material: '', labour: '', outsourcing: '' });
  const [err, setErr] = useState<Record<string, string>>({});

  // Parsed inputs; invalid ones keep the last good preview on screen.
  const discountValue = discountType === 'none' ? 0 : discountType === 'flat' ? toPaise(discountText || '0') : toPercent(discountText || '0');
  const taxPercent = taxText === null ? undefined : toPercent(taxText);
  const inputsOk = discountValue !== null && taxPercent !== null;
  // Debounce a string so a new object each render does not restart the timer.
  const key = useDebounced(JSON.stringify({ discountType, discountValue: discountValue ?? 0, taxPercent: taxPercent ?? undefined }), 300);
  const params$ = useMemo(() => JSON.parse(key) as { discountType: DiscountType; discountValue: number; taxPercent?: number }, [key]);

  const q = useQuery({
    queryKey: ['billing', 'preview', orderId, params$],
    queryFn: () => get<Preview>(`/orders/${orderId}/invoice-preview`, params$),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const p = q.data;
  const shownTax = taxText ?? (p ? String(p.defaultTaxPercent) : '');

  const costPaise = {
    material: costs.material ? toPaise(costs.material) : 0,
    labour: costs.labour ? toPaise(costs.labour) : 0,
    outsourcing: costs.outsourcing ? toPaise(costs.outsourcing) : (p?.outsourcingCostPaise ?? 0),
  };
  const profit = p && costPaise.material !== null && costPaise.labour !== null && costPaise.outsourcing !== null
    ? Math.max(0, p.grandTotalPaise - costPaise.outsourcing - costPaise.labour - costPaise.material)
    : null;

  const create = useMutation({
    mutationFn: (issue: boolean) =>
      post<InvoiceDetail>(`/orders/${orderId}/invoice`, {
        discountType,
        discountValue: discountValue ?? 0,
        ...(taxPercent !== undefined ? { taxPercent } : {}),
        dueDate: dueDate || null,
        notes: notes.trim() || null,
        ...(costs.material ? { materialCostPaise: costPaise.material } : {}),
        ...(costs.labour ? { labourCostPaise: costPaise.labour } : {}),
        ...(costs.outsourcing ? { outsourcingCostPaise: costPaise.outsourcing } : {}),
        issue,
      }),
    onSuccess: async (d, issue) => {
      await refresh();
      toast.success(issue ? `Invoice ${d.number} generated` : `Draft ${d.number} saved`);
      router.push(`/app/billing/invoices/${d.id}`);
    },
    onError: (e) => {
      toast.error(errorMessage(e));
      q.refetch();
    },
  });

  const submit = (issue: boolean) => {
    const next: Record<string, string> = {};
    if (discountValue === null) next.discount = discountType === 'flat' ? 'Enter an amount, e.g. 200 or 199.50' : 'Enter a percentage from 0 to 100';
    if (taxPercent === null) next.tax = 'Enter a tax rate from 0 to 100';
    if (costPaise.material === null) next.material = 'Enter an amount or leave empty';
    if (costPaise.labour === null) next.labour = 'Enter an amount or leave empty';
    if (costPaise.outsourcing === null) next.outsourcing = 'Enter an amount or leave empty';
    setErr(next);
    if (Object.keys(next).length) return;
    create.mutate(issue);
  };

  if (q.isLoading) return <div className="flex justify-center p-16 text-ink-400"><Loader2 className="animate-spin" /></div>;
  if (q.isError && !p)
    return (
      <div className="mx-auto max-w-xl p-8 text-center">
        <p role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm text-danger-800">{errorMessage(q.error)}</p>
        <Link href="/app/billing" className={cn(btnSecondary, 'mt-4')}><ArrowLeft size={16} /> Back to Billing</Link>
      </div>
    );
  if (!p) return null;
  const blocked = p.blockers.length > 0;
  const range = !p.order.pricingLocked && p.order.totalMinPaise !== p.order.totalMaxPaise;

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6 lg:p-8">
      <div>
        <Link href="/app/billing" className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-ink-500 hover:text-primary-700"><ArrowLeft size={14} /> Billing Hub</Link>
        <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl"><Receipt className="text-primary-600" size={26} /> New invoice</h1>
        <p className="mt-1 text-sm text-ink-500">Order <Link href={`/app/orders/${p.order.id}`} className="font-semibold text-primary-700 hover:underline">{p.order.code}</Link>. Generating the invoice fixes the final bill and locks the order&apos;s price.</p>
      </div>

      {blocked && (
        <div role="alert" data-testid="blockers" className="space-y-2 rounded-xl border border-warning-300 bg-warning-50 p-4">
          {p.blockers.map((b) => (
            <p key={b.code} className="flex flex-wrap items-center gap-2 text-sm text-warning-900">
              <AlertTriangle size={16} className="shrink-0" /> {b.message}
              {b.code === 'PRICE_NOT_FINAL' && <Link href={`/app/orders/${p.order.id}`} className="font-semibold text-primary-700 underline">Open the order to set the final price</Link>}
              {b.code === 'INVOICE_EXISTS' && p.existingInvoice && <Link href={`/app/billing/invoices/${p.existingInvoice.id}`} className="font-semibold text-primary-700 underline">Open {p.existingInvoice.number}</Link>}
            </p>
          ))}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <div className="space-y-5">
          {/* Step 1: customer and order */}
          <section className={cn(card, 'grid gap-4 p-5 sm:grid-cols-2')} aria-label="Customer and order">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-500"><User size={13} /> Billed to</p>
              <p data-testid="cust-name" className="mt-1 text-base font-bold text-ink-900">{p.customer.name}</p>
              <p className="text-sm text-ink-600">{p.customer.phone} · {p.customer.code}</p>
            </div>
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-500"><CalendarClock size={13} /> Order</p>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-sm font-semibold text-ink-800">
                {p.order.code}
                <span className="rounded-full bg-ink-100 px-2 py-0.5 text-[11px] text-ink-600">{statusLabel(p.order.status)}</span>
                {p.order.isRush && <span className="flex items-center gap-0.5 rounded-full bg-danger-50 px-2 py-0.5 text-[11px] font-bold text-danger-700"><Zap size={11} /> Rush</span>}
                {p.order.pricingLocked && <span className="flex items-center gap-0.5 rounded-full bg-primary-50 px-2 py-0.5 text-[11px] font-bold text-primary-700"><Lock size={11} /> Price locked</span>}
              </p>
              <p className="text-sm text-ink-600">Ordered {dateShort(p.order.orderDate)}{p.order.deliveryDate && <> · Delivery {dateShort(p.order.deliveryDate)}</>}</p>
              {range && <p className="mt-1 text-xs font-semibold text-warning-700">Price range {inrExact(p.order.totalMinPaise)} – {inrExact(p.order.totalMaxPaise)}</p>}
            </div>
          </section>

          {/* Step 2: lines */}
          <section className={card} aria-labelledby="ln-title">
            <h2 id="ln-title" className="border-b border-ink-100 px-5 py-3 text-sm font-bold text-ink-900">Garments on this bill</h2>
            {!p.lines.length ? <p className="p-5 text-sm text-ink-500">No garments.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-ink-50 text-left text-xs font-semibold uppercase tracking-wide text-ink-500">
                    <tr><th className="px-4 py-2">Garment</th><th className="px-4 py-2 text-right">Qty</th><th className="px-4 py-2 text-right">Rate</th><th className="px-4 py-2 text-right">Amount</th></tr>
                  </thead>
                  <tbody className="divide-y divide-ink-100">
                    {p.lines.map((l) => (
                      <tr key={l.garmentId} data-testid="line-row">
                        <td className="px-4 py-2.5"><span className="block font-semibold text-ink-800">{l.description}</span><span className="text-[11px] text-ink-400">{l.code}{l.categoryName ? ` · ${l.categoryName}` : ''}</span></td>
                        <td className="px-4 py-2.5 text-right text-ink-600">{l.qty}</td>
                        <td className="px-4 py-2.5 text-right text-ink-600">{inrExact(l.unitPricePaise)}</td>
                        <td className="px-4 py-2.5 text-right font-semibold text-ink-900">{inrExact(l.amountPaise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Step 3: discount and tax */}
          <section className={cn(card, 'space-y-4 p-5')} aria-labelledby="dt-title">
            <h2 id="dt-title" className="flex items-center gap-2 text-sm font-bold text-ink-900"><Percent size={15} /> Discount and tax</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <span className={lbl}>Discount</span>
                <div role="radiogroup" aria-label="Discount type" className="flex rounded-lg border border-ink-200 p-0.5">
                  {(['none', 'flat', 'percentage'] as const).map((k) => (
                    <button key={k} type="button" role="radio" aria-checked={discountType === k} onClick={() => { setDiscountType(k); setDiscountText(''); setErr((e) => ({ ...e, discount: '' })); }}
                      className={cn('flex-1 rounded-md px-2 py-1.5 text-xs font-semibold transition', discountType === k ? 'bg-primary-700 text-white' : 'text-ink-600 hover:bg-ink-100')}>
                      {k === 'none' ? 'None' : k === 'flat' ? 'Amount (₹)' : 'Percent (%)'}
                    </button>
                  ))}
                </div>
                {discountType !== 'none' && (
                  <>
                    <input id="ci-discount" aria-label={discountType === 'flat' ? 'Discount amount in rupees' : 'Discount percent'} inputMode="decimal" value={discountText}
                      onChange={(e) => setDiscountText(e.target.value)} placeholder={discountType === 'flat' ? 'e.g. 200' : 'e.g. 10'} className={cn(inp, 'mt-2')} aria-invalid={discountValue === null} />
                    <FieldError msg={err.discount || (discountValue === null ? (discountType === 'flat' ? 'Enter an amount, e.g. 200 or 199.50' : 'Enter a percentage from 0 to 100') : '')} />
                  </>
                )}
              </div>
              <div>
                <label htmlFor="ci-tax" className={lbl}>GST / tax (%)</label>
                <input id="ci-tax" inputMode="decimal" value={shownTax} onChange={(e) => setTaxText(e.target.value)} className={inp} aria-invalid={taxPercent === null} />
                <FieldError msg={err.tax || (taxPercent === null ? 'Enter a tax rate from 0 to 100' : '')} />
                <p className="mt-1 text-[11px] text-ink-400">Shop default is {p.defaultTaxPercent}% (Settings → Invoice).</p>
              </div>
            </div>
          </section>

          {/* Internal costs: kept on the invoice record for profit, never printed. */}
          <section className={cn(card, 'space-y-4 p-5')} aria-labelledby="cs-title">
            <div>
              <h2 id="cs-title" className="text-sm font-bold text-ink-900">Costs for profit <span className="font-normal text-ink-400">(optional, not printed)</span></h2>
              <p className="text-xs text-ink-500">Outsourcing defaults to this order&apos;s outsourcing charges ({inrExact(p.outsourcingCostPaise)}).</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              {([['material', 'Material (₹)'], ['labour', 'Labour (₹)'], ['outsourcing', 'Outsourcing (₹)']] as const).map(([k, label]) => (
                <div key={k}>
                  <label htmlFor={`ci-${k}`} className={lbl}>{label}</label>
                  <input id={`ci-${k}`} inputMode="decimal" value={costs[k]} placeholder={k === 'outsourcing' ? String(p.outsourcingCostPaise / 100) : '0'}
                    onChange={(e) => setCosts((c) => ({ ...c, [k]: e.target.value }))} className={inp} aria-invalid={costPaise[k] === null} />
                  <FieldError msg={err[k] || (costPaise[k] === null ? 'Enter an amount or leave empty' : '')} />
                </div>
              ))}
            </div>
          </section>

          <section className={cn(card, 'grid gap-4 p-5 sm:grid-cols-2')} aria-label="Due date and notes">
            <div>
              <label htmlFor="ci-due" className={lbl}>Payment due by</label>
              <input id="ci-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inp} />
            </div>
            <div>
              <label htmlFor="ci-notes" className={lbl}>Notes on the invoice <span className="font-normal text-ink-400">(optional)</span></label>
              <input id="ci-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} placeholder="Printed under the totals" className={inp} />
            </div>
          </section>
        </div>

        {/* Step 4: summary */}
        <aside className="lg:sticky lg:top-4 lg:self-start">
          <section className={cn(card, 'overflow-hidden')} aria-labelledby="sm-title">
            <h2 id="sm-title" className="bg-primary-800 px-5 py-3 text-sm font-bold text-white">Bill summary</h2>
            <dl className={cn('space-y-2 p-5 text-sm transition-opacity', q.isFetching && 'opacity-60')}>
              <Row label="Subtotal" value={inrExact(p.subtotalPaise)} testid="sum-subtotal" />
              {p.discountPaise > 0 && <Row label="Discount" value={`- ${inrExact(p.discountPaise)}`} testid="sum-discount" cls="text-success-700" />}
              <Row label={`Tax (${p.taxPercent}%)`} value={inrExact(p.taxPaise)} testid="sum-tax" />
              <div className="border-t border-ink-100 pt-2"><Row label="Grand total" value={inrExact(p.grandTotalPaise)} testid="sum-grand" cls="text-lg font-bold text-ink-900" /></div>
              <Row label="Less: already paid" value={`- ${inrExact(p.paidPaise)}`} testid="sum-paid" />
              <div className="rounded-lg bg-danger-50 px-3 py-2"><Row label="Balance due" value={inrExact(p.duePaise)} testid="sum-due" cls="font-bold text-danger-700" /></div>
              {profit !== null && <p className="pt-1 text-[11px] text-ink-500">Estimated profit after costs: <span data-testid="sum-profit" className="font-semibold text-ink-700">{inrExact(profit)}</span></p>}
            </dl>
            <div className="space-y-2 border-t border-ink-100 p-5">
              <button type="button" data-testid="generate" disabled={blocked || !inputsOk || create.isPending || q.isFetching} onClick={() => submit(true)} className={cn(btnPrimary, 'w-full')}>
                {create.isPending && create.variables ? <Loader2 size={16} className="animate-spin" /> : <FileCheck2 size={16} />} Generate invoice
              </button>
              <button type="button" data-testid="save-draft" disabled={blocked || !inputsOk || create.isPending || q.isFetching} onClick={() => submit(false)} className={cn(btnSecondary, 'w-full')}>
                Save as draft
              </button>
              <p className="text-[11px] text-ink-500">Both lock the order&apos;s price. A draft can be issued later; cancel it to unlock the order.</p>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}

function Row({ label, value, testid, cls }: { label: string; value: string; testid: string; cls?: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-ink-600">{label}</dt>
      <dd data-testid={testid} className={cn('font-semibold text-ink-800', cls)}>{value}</dd>
    </div>
  );
}
