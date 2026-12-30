'use client';

import { use } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, CalendarClock, CheckCircle2, Loader2, Printer, Scissors, Zap } from 'lucide-react';
import { isoDateInTz } from '@bw/domain';
import { get } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { dateShort, statusLabel } from '@/lib/format';
import { cn } from '@/lib/utils';
import { StageTimeline, type JobStage, type StageState } from '@/components/tasks/shared';
import { FABRIC_SUFFICIENCY } from '@/components/orders/garment-types';

interface OrderCard {
  shop: { name: string; logoUrl: string | null; address: string | null; phone: string | null };
  timezone: string;
  order: { code: string; orderDate: string; deliveryDate: string | null; status: string; isRush: boolean; notes: string | null };
  customer: { name: string; code: string };
  garments: {
    code: string; name: string; quantity: number; categoryName: string | null; itemName: string | null; priority: string; estimatedDelivery: string | null;
    measurements: Record<string, string | number | null>;
    fabric: { source: string | null; name: string | null; color: string | null; meters: number | null; sufficiency: string | null; notes: string | null };
    notes: string | null;
    images: { kind: string; url: string }[];
    work: { code: string; status: string; currentStage: string | null; stages: { label: string; state: StageState; completedAt: string | null }[] } | null;
  }[];
}

const IMAGE_KIND: Record<string, string> = { reference: 'Reference', customer: 'Customer photo', cloth: 'Cloth' };
const words = (k: string) => k.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());

/** Customer order card (live PublicOrderCardView): what is being made, measurements, fabric, photos and progress. No prices. */
export default function PublicOrderCardPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const q = useQuery({ queryKey: ['public-order-card', token], queryFn: () => get<OrderCard>(`/public/order-card/${encodeURIComponent(token)}`), retry: false });

  if (q.isLoading) return <div className="flex min-h-screen items-center justify-center text-ink-400"><Loader2 className="animate-spin" /></div>;
  if (q.isError || !q.data)
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div role="alert" className="max-w-sm rounded-2xl border border-ink-200 bg-white p-6 text-center shadow-sm">
          <AlertCircle className="mx-auto text-danger-500" />
          <p className="mt-2 font-semibold text-ink-900">This link does not work</p>
          <p className="mt-1 text-sm text-ink-500">{q.isError ? errorMessage(q.error) : 'Order not found.'} Please ask the shop for a new link.</p>
        </div>
      </div>
    );

  const { shop, order: o, customer, garments, timezone } = q.data;
  const cancelled = o.status === 'cancelled';
  const withWork = garments.filter((g) => g.work && g.work.status !== 'cancelled');
  const ready = withWork.filter((g) => g.work!.status === 'completed').length;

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
                <h1 data-testid="oc-shop" className="text-xl font-bold text-primary-800">{shop.name}</h1>
                {shop.address && <p className="text-xs text-ink-500">{shop.address}</p>}
                {shop.phone && <p className="text-xs text-ink-500">{shop.phone}</p>}
              </div>
            </div>
            <div className="sm:text-right">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Order card</p>
              <p data-testid="oc-code" className="font-mono text-lg font-bold text-ink-900">{o.code}</p>
              <p className="text-xs text-ink-500">Ordered {dateShort(isoDateInTz(new Date(o.orderDate), timezone))}</p>
              <span data-testid="oc-status" className={cn('mt-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-bold', cancelled ? 'bg-danger-50 text-danger-700' : o.status === 'delivered' ? 'bg-success-50 text-success-700' : 'bg-primary-50 text-primary-700')}>{statusLabel(o.status)}</span>
            </div>
          </header>

          {cancelled && <p role="status" className="border-b border-danger-200 bg-danger-50 px-6 py-3 text-sm font-semibold text-danger-800">This order has been cancelled. Please contact the shop if you have questions.</p>}

          <section className="grid gap-4 border-b border-ink-100 p-6 sm:grid-cols-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Customer</p>
              <p data-testid="oc-customer" className="font-semibold text-ink-900">{customer.name}</p>
              <p className="font-mono text-xs text-ink-500">{customer.code}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Delivery</p>
              <p data-testid="oc-delivery" className="flex items-center gap-1.5 font-semibold text-ink-900"><CalendarClock size={15} className="text-primary-600" aria-hidden /> {o.deliveryDate ? dateShort(o.deliveryDate) : 'To be confirmed'}</p>
              {o.isRush && <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-warning-50 px-2 py-0.5 text-xs font-bold text-warning-800"><Zap size={12} aria-hidden /> Rush order</p>}
            </div>
            {!cancelled && withWork.length > 0 && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Progress</p>
                <p data-testid="oc-progress" className="font-semibold text-ink-900">{ready} of {withWork.length} {withWork.length === 1 ? 'garment' : 'garments'} ready</p>
              </div>
            )}
          </section>

          <div className="divide-y divide-ink-100">
            {garments.map((g, gi) => {
              const m = Object.entries(g.measurements ?? {}).filter(([, v]) => v !== null && String(v).trim() !== '');
              const suff = g.fabric.sufficiency && g.fabric.sufficiency !== 'unknown' ? FABRIC_SUFFICIENCY.find((s) => s.value === g.fabric.sufficiency)?.label : null;
              const fabricBits = [
                g.fabric.source === 'customer' ? 'Customer provided' : g.fabric.source === 'shop' ? 'Shop provided' : null,
                [g.fabric.name, g.fabric.color].filter(Boolean).join(', ') || null,
                g.fabric.meters ? `${g.fabric.meters} m` : null,
                suff,
              ].filter(Boolean);
              const stages: JobStage[] = (g.work?.stages ?? []).map((s, i) => ({ stageKey: `${i}`, position: i, state: s.state, label: s.label, shortLabel: s.label, personName: null, completedAt: s.completedAt, completedByName: null }));
              const done = g.work?.status === 'completed';
              return (
                <section key={g.code || gi} data-testid="oc-garment" aria-label={g.name} className="space-y-4 p-6 print:break-inside-avoid">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="text-base font-bold text-ink-900">{g.name}{g.quantity > 1 && <span className="font-semibold text-ink-500"> × {g.quantity}</span>}</h2>
                      {(g.categoryName || g.itemName) && <p className="text-xs text-ink-500">{[g.categoryName, g.itemName].filter(Boolean).join(' · ')}</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {g.priority === 'high' && <span className="rounded-full bg-danger-50 px-2 py-0.5 font-bold text-danger-700 ring-1 ring-danger-100">Priority</span>}
                      {(g.work?.code || g.code) && <span className="rounded bg-ink-100 px-2 py-1 font-mono text-ink-600">{g.work?.code ?? g.code}</span>}
                    </div>
                  </div>

                  {g.work && g.work.status !== 'cancelled' && !cancelled && (
                    <div className="rounded-xl border border-ink-200 p-3">
                      <p data-testid="oc-stage" className={cn('mb-2 flex items-center gap-1.5 text-sm font-semibold', done ? 'text-success-700' : 'text-secondary-700')}>
                        {done ? <><CheckCircle2 size={16} aria-hidden /> Ready</> : <><Scissors size={16} aria-hidden /> {g.work.currentStage ? `Now: ${g.work.currentStage}` : 'Waiting to start'}</>}
                        {g.estimatedDelivery && !done && <span className="ml-auto text-xs font-medium text-ink-500">Expected {dateShort(g.estimatedDelivery)}</span>}
                      </p>
                      <StageTimeline stages={stages} showWorker={false} />
                    </div>
                  )}

                  {m.length > 0 && (
                    <div>
                      <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-500">Measurements</h3>
                      <dl data-testid="oc-measurements" className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                        {m.map(([k, v]) => (
                          <div key={k} className="rounded-lg border border-ink-200 p-2">
                            <dt className="truncate text-[10px] font-semibold text-ink-500">{words(k)}</dt>
                            <dd className="text-sm font-bold text-ink-900">{String(v)}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  )}

                  {(fabricBits.length > 0 || g.fabric.notes) && (
                    <div>
                      <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-ink-500">Fabric</h3>
                      {fabricBits.length > 0 && <p data-testid="oc-fabric" className="text-sm text-ink-800">{fabricBits.join(' · ')}</p>}
                      {g.fabric.notes && <p className="mt-1 text-sm text-ink-600 [overflow-wrap:anywhere]">{g.fabric.notes}</p>}
                    </div>
                  )}

                  {g.notes && (
                    <div>
                      <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-ink-500">Work details</h3>
                      <p data-testid="oc-notes" className="whitespace-pre-wrap text-sm text-ink-800 [overflow-wrap:anywhere]">{g.notes}</p>
                    </div>
                  )}

                  {g.images.length > 0 && (
                    <div>
                      <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-500">Photos</h3>
                      <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                        {g.images.map((img, i) => (
                          <li key={i}>
                            <a href={img.url} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg border border-ink-200">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={img.url} alt={`${g.name}: ${IMAGE_KIND[img.kind] ?? 'photo'}`} loading="lazy" className="aspect-square w-full object-cover" />
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </section>
              );
            })}
          </div>

          {o.notes && (
            <section className="border-t border-ink-100 p-6">
              <h2 className="mb-1 text-xs font-bold uppercase tracking-wide text-ink-500">Special notes / instructions</h2>
              <p data-testid="oc-order-notes" className="whitespace-pre-wrap text-sm text-ink-800 [overflow-wrap:anywhere]">{o.notes}</p>
            </section>
          )}

          <footer className="border-t border-ink-100 px-6 py-4 text-center text-[11px] text-ink-400">{shop.name} · Order card · {o.code}</footer>
        </article>
        <p className="mt-4 text-center text-[11px] text-ink-400 print:hidden">Thank you for choosing {shop.name}.</p>
      </div>
    </div>
  );
}
