'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, Calendar, Check, CheckCircle2, Circle, Download, Edit, FileText, Image as ImageIcon, Lock, Package, Phone, Plus, Printer, Receipt, Scissors, Trash2, Unlock, User, Wallet, XCircle, Zap,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { formatINR, formatRange, ORDER_STATUS_LABEL, orderShareMessage, PAYMENT_METHOD_LABELS, stageLabel, whatsappChatUrl, type OrderStatus } from '@bw/domain';
import { del, get, patch, post } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { useMe } from '@/lib/queries';
import { OrderStatusBadge, PaymentStatusBadge } from '@/components/orders/badges';
import { CancelOrderModal } from '@/components/orders/cancel-order-modal';
import { deliverOrder } from '@/components/orders/actions';
import { RangeBadge, ImagePreview } from '@/components/orders/garment-card';
import { PaymentMethodIcon, PaymentModal, type PaymentDraft } from '@/components/orders/payment-modal';
import { Modal } from '@/components/ui/modal';

interface JobStage { id: string; stageKey: string; position: number; state: 'pending' | 'active' | 'completed'; personId: string | null; personName: string | null; assignedAt: string | null; completedAt: string | null; completedByName: string | null }
interface Garment {
  id: string; code: string; name: string; categoryName: string | null; itemName: string | null; priority: string; estimatedDelivery: string | null;
  fabricSource: string; fabricName: string | null; fabricColor: string | null; fabricMeters: number | null; fabricPricePaise: number | null; fabricSufficiency: string | null; fabricNotes: string | null;
  totalMinPaise: number; totalMaxPaise: number; finalPricePaise: number | null; quantity: number; measurements: Record<string, string | number> | null; additionalInfo: string | null;
  images: { id: string; kind: 'reference' | 'customer' | 'cloth'; url: string | null }[];
  job: { id: string; code: string; currentStageKey: string | null; overallStatus: string; statusText: string | null; stages: JobStage[] } | null;
}
interface Payment { id: string; amountPaise: number; type: string; method: string; referenceNumber: string | null; paidAt: string; notes: string | null; receivedByName: string | null }
interface OrderDetail {
  id: string; code: string; status: OrderStatus; orderDate: string; deliveryDate: string | null; billNotes: string | null; isRush: boolean; publicToken: string | null; branchName: string | null;
  pricingLocked: boolean; finalAmountPaise: number | null; pricingVersion: number; rangeMinPaise: number; rangeMaxPaise: number;
  totalMinPaise: number; totalMaxPaise: number; totalPaidPaise: number; balanceMinPaise: number; balanceMaxPaise: number; paymentStatus: string; isFullyPaid: boolean;
  cancelReason?: string | null;
  customer: { id: string; code: string; name: string; phone: string; whatsapp: string | null; email: string | null; isBlacklisted: boolean };
  garments: Garment[];
  payments: Payment[];
  invoice: { id: string; number: string; status: string } | null;
}

const PAY_TYPE: Record<string, { label: string; cls: string }> = {
  advance: { label: 'Advance', cls: 'bg-primary-100 text-primary-700' },
  full: { label: 'Full', cls: 'bg-success-100 text-success-700' },
  final_settlement: { label: 'Final settlement', cls: 'bg-secondary-100 text-secondary-700' },
};
const IMG_KIND = { reference: 'border-secondary-200', customer: 'border-success-200', cloth: 'border-warning-200' } as const;
const dateGB = (v: string | null | undefined) => (v ? new Date(v.length === 10 ? `${v}T00:00:00` : v).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const dateTime = (v: string) => new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function OrderDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const me = useMe();
  const q = useQuery({ queryKey: ['order', id], queryFn: () => get<OrderDetail>(`/orders/${id}`) });
  const stageDefs = useQuery({ queryKey: ['stage-defs'], queryFn: () => get<{ key: string; label: string }[]>('/workflow/stage-defs'), staleTime: 300_000 });

  const [payModal, setPayModal] = useState<{ open: boolean; editing: Payment | null }>({ open: false, editing: null });
  const [cancelOpen, setCancelOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(true);
  const [preview, setPreview] = useState<string | null>(null);
  const [lockOpen, setLockOpen] = useState(false);

  const o = q.data;
  const refresh = async () => {
    await Promise.all([qc.invalidateQueries({ queryKey: ['order', id] }), qc.invalidateQueries({ queryKey: ['orders'] }), qc.invalidateQueries({ queryKey: ['dashboard'] })]);
  };

  const stats = useMemo(() => {
    const pays = o?.payments ?? [];
    const byType: Record<string, number> = {};
    const byMethod: Record<string, number> = {};
    for (const p of pays) {
      byType[p.type] = (byType[p.type] ?? 0) + Number(p.amountPaise);
      byMethod[p.method] = (byMethod[p.method] ?? 0) + Number(p.amountPaise);
    }
    return { byType, byMethod, last: pays[0] ?? null };
  }, [o?.payments]);

  if (q.isLoading) return <div className="max-w-7xl mx-auto p-10 text-center text-ink-500">Loading order...</div>;
  if (q.isError || !o)
    return (
      <div className="max-w-xl mx-auto mt-16 bg-white rounded-2xl border border-ink-100 p-8 text-center">
        <Package size={40} className="mx-auto text-ink-300 mb-3" />
        <p className="font-bold text-ink-700">Order not found</p>
        <p className="text-sm text-ink-500 mt-1">{q.error ? errorMessage(q.error) : 'It may have been deleted.'}</p>
        <button onClick={() => router.push('/app/orders')} className="mt-4 px-4 py-2 rounded-lg bg-primary-600 text-white font-bold text-sm">
          Back to Orders
        </button>
      </div>
    );

  const terminal = o.status === 'delivered' || o.status === 'cancelled';
  const assigned = o.garments.some((g) => g.job?.stages.some((s) => s.personId || s.state === 'completed'));
  const isRange = !o.pricingLocked && o.totalMinPaise !== o.totalMaxPaise;
  const wa = (() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const msg = orderShareMessage({
      shopName: me.data?.organization?.name ?? '',
      orderCode: o.code,
      customerName: o.customer.name,
      phone: o.customer.phone,
      amountPaid: formatINR(o.totalPaidPaise),
      deliveryDate: o.deliveryDate,
      statusLabel: ORDER_STATUS_LABEL[o.status] ?? o.status,
      orderCardUrl: o.publicToken ? `${origin}/order-card/${o.publicToken}` : null,
    });
    return whatsappChatUrl(o.customer.whatsapp || o.customer.phone, msg);
  })();

  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try {
      await fn();
      toast.success(ok);
      await refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const onDeliver = async () => {
    if (!window.confirm(`Mark ${o.code} as Delivered?`)) return;
    setBusy('deliver');
    try {
      if (await deliverOrder(o.id, o.code)) {
        toast.success('Marked as Delivered');
        await refresh();
      }
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const onDelete = async () => {
    if (!window.confirm(`Delete order ${o.code}? This cannot be undone.`)) return;
    setBusy('delete');
    try {
      await del(`/orders/${o.id}`);
      toast.success('Order deleted');
      await qc.invalidateQueries({ queryKey: ['orders'] });
      router.push('/app/orders');
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(null);
    }
  };
  const savePayment = async (p: PaymentDraft) => {
    const body = { amountPaise: p.amountPaise, method: p.method, paidAt: p.paidAt, referenceNumber: p.referenceNumber, notes: p.notes };
    if (p.id) await patch(`/payments/${p.id}`, body);
    else await post(`/orders/${o.id}/payments`, body);
    toast.success(p.id ? 'Payment updated' : 'Payment added');
    await refresh();
    await qc.invalidateQueries({ queryKey: ['customers'] });
  };
  const deletePayment = (p: Payment) => {
    if (!window.confirm(`Delete the payment of ${formatINR(p.amountPaise)}?`)) return;
    void run(`pay-${p.id}`, () => del(`/payments/${p.id}`), 'Payment deleted');
  };
  const unlock = () => {
    const reason = window.prompt('Reason for unlocking the final price (optional):') ?? null;
    if (reason === null) return;
    void run('unlock', () => post(`/orders/${o.id}/unlock-price`, { reason: reason || null, pricingVersion: o.pricingVersion }), 'Price unlocked');
  };

  const btn = 'px-4 py-2 rounded-lg font-bold flex items-center gap-2 text-sm disabled:opacity-50 whitespace-nowrap';
  const card = 'bg-white rounded-xl sm:rounded-2xl shadow-sm border border-ink-100 p-4 sm:p-6';
  const editingPayment: PaymentDraft | null = payModal.editing
    ? { id: payModal.editing.id, amountPaise: Number(payModal.editing.amountPaise), method: payModal.editing.method as PaymentDraft['method'], paidAt: payModal.editing.paidAt, referenceNumber: payModal.editing.referenceNumber, notes: payModal.editing.notes }
    : null;

  return (
    <div className="max-w-7xl mx-auto print:max-w-none">
      {/* Header + actions */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 mb-6 print:hidden">
        <button onClick={() => router.push('/app/orders')} className="flex items-center gap-2 text-ink-600 hover:text-primary-600 transition-colors group w-fit">
          <ArrowLeft size={20} className="group-hover:-translate-x-1 transition-transform" />
          <span className="font-bold">Back to Orders</span>
        </button>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <OrderStatusBadge status={o.status} />
          {!terminal && (
            <button onClick={() => router.push(`/app/orders/${o.id}/edit`)} className={`${btn} bg-primary-600 hover:bg-primary-700 text-white`}>
              <Edit size={18} /> Edit
            </button>
          )}
          {!terminal &&
            (assigned ? (
              <button onClick={() => setCancelOpen(true)} className={`${btn} bg-danger-600 hover:bg-danger-700 text-white`}>
                <XCircle size={18} /> Cancel Order
              </button>
            ) : (
              <button onClick={onDelete} disabled={busy === 'delete'} className={`${btn} bg-danger-600 hover:bg-danger-700 text-white`}>
                <Trash2 size={18} /> Delete
              </button>
            ))}
          {o.status !== 'cancelled' &&
            (!o.isFullyPaid ? (
              <button onClick={() => setPayModal({ open: true, editing: null })} className={`${btn} bg-success-600 hover:bg-success-700 text-white`}>
                <Wallet size={18} /> Add Payment
              </button>
            ) : (
              <div className={`${btn} bg-success-50 text-success-700 border border-success-200`}>
                <Wallet size={18} /> Payment Complete ✓
              </div>
            ))}
          {o.status === 'ready-to-delivery' && (
            <button onClick={onDeliver} disabled={busy === 'deliver'} className={`${btn} bg-success-600 hover:bg-success-700 text-white`}>
              <Check size={18} /> Mark Delivered
            </button>
          )}
          {(o.status === 'ready-to-delivery' || o.status === 'delivered') && !o.invoice && (
            <button onClick={() => router.push(`/app/billing/create/${o.id}`)} className={`${btn} bg-secondary-600 hover:bg-secondary-700 text-white`}>
              <Receipt size={18} /> Billing Hub
            </button>
          )}
          <button onClick={() => window.print()} className={`${btn} bg-ink-100 hover:bg-ink-200 text-ink-700`}>
            <Printer size={18} /> Print
          </button>
          {o.invoice && (
            <a href={`/api/v1/invoices/${o.invoice.id}/pdf`} target="_blank" rel="noreferrer" className={`${btn} bg-secondary-600 hover:bg-secondary-700 text-white`}>
              <Download size={18} /> Full Invoice
            </a>
          )}
          {wa && (
            <a href={wa} target="_blank" rel="noreferrer" className={`${btn} bg-[#25D366] hover:bg-[#1ebe5b] text-white`} title="Share order on WhatsApp">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
                <path d="M17.47 14.38c-.3-.15-1.75-.86-2.02-.96-.27-.1-.47-.15-.67.15-.2.3-.77.96-.94 1.16-.17.2-.35.22-.65.07-.3-.15-1.25-.46-2.38-1.47-.88-.79-1.47-1.76-1.65-2.06-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.22 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.19 1.87.12.57-.09 1.75-.72 2-1.41.25-.69.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35M12.05 21.8h-.01a9.87 9.87 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.86 9.86 0 0 1-1.51-5.26c0-5.45 4.44-9.88 9.89-9.88 2.64 0 5.12 1.03 6.99 2.9a9.82 9.82 0 0 1 2.89 6.99c0 5.45-4.44 9.88-9.88 9.88m8.41-18.29A11.82 11.82 0 0 0 12.05 0C5.5 0 .16 5.34.16 11.89c0 2.1.55 4.14 1.59 5.95L.06 24l6.3-1.65a11.88 11.88 0 0 0 5.68 1.45h.01c6.55 0 11.89-5.34 11.89-11.89a11.82 11.82 0 0 0-3.48-8.41" />
              </svg>
              WhatsApp
            </a>
          )}
        </div>
      </div>

      {/* Order ID banner */}
      <div className="bg-primary-600 rounded-xl sm:rounded-2xl p-4 sm:p-6 text-white mb-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-primary-100 text-xs sm:text-sm font-medium">Order ID</p>
            <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold break-words flex items-center gap-3 flex-wrap">
              {o.code}
              {o.isRush && (
                <span className="inline-flex items-center gap-1 text-xs font-bold bg-warning-400 text-warning-950 px-2 py-1 rounded-full">
                  <Zap size={12} /> PRIORITY
                </span>
              )}
            </h1>
            {o.branchName && <p className="text-primary-100 text-xs mt-1">Branch: {o.branchName}</p>}
          </div>
          <div className="text-left sm:text-right">
            <p className="text-primary-100 text-xs sm:text-sm font-medium">Order Date</p>
            <p className="text-base sm:text-lg lg:text-xl font-bold">{dateGB(o.orderDate)}</p>
          </div>
        </div>
      </div>

      {o.status === 'cancelled' && o.cancelReason && (
        <div className="mb-6 bg-danger-50 border-l-4 border-danger-500 p-4 rounded-r-xl text-sm text-danger-700">
          <span className="font-bold">Cancelled:</span> {o.cancelReason}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        <div className="lg:col-span-2 space-y-4 sm:space-y-6 min-w-0">
          {/* Customer */}
          <div className={card}>
            <h2 className="text-base sm:text-lg font-bold text-ink-800 mb-4 flex items-center gap-2">
              <User size={18} className="text-primary-600" /> Customer Information
            </h2>
            <div className="space-y-4">
              <Link href={`/app/customers/${o.customer.id}`} className="flex items-center gap-4 group">
                <div className="w-12 h-12 bg-primary-100 rounded-xl flex items-center justify-center shrink-0">
                  <User size={18} className="text-primary-600" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-lg sm:text-xl font-bold text-ink-800 truncate group-hover:text-primary-600">{o.customer.name}</p>
                  <p className="text-sm text-ink-500 truncate">{o.customer.code}</p>
                </div>
                {o.customer.isBlacklisted && <span className="text-[10px] font-bold uppercase text-danger-600 bg-danger-50 border border-danger-200 px-2 py-1 rounded">Blacklisted</span>}
              </Link>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-ink-50 p-4 rounded-xl">
                  <div className="flex items-center gap-2 text-ink-600 mb-1">
                    <Phone size={14} className="text-primary-500" />
                    <span className="text-xs font-medium">Phone</span>
                  </div>
                  <a href={`tel:${o.customer.phone}`} className="font-bold break-words hover:text-primary-600">
                    {o.customer.phone}
                  </a>
                </div>
                <div className="bg-ink-50 p-4 rounded-xl">
                  <div className="flex items-center gap-2 text-ink-600 mb-1">
                    <Calendar size={14} className="text-primary-500" />
                    <span className="text-xs font-medium">Delivery Date</span>
                  </div>
                  <p className="font-bold">{dateGB(o.deliveryDate)}</p>
                </div>
              </div>
              {o.billNotes && (
                <div className="bg-ink-50 p-4 rounded-xl">
                  <p className="text-xs font-medium text-ink-500 mb-1">Bill Notes</p>
                  <p className="text-sm text-ink-700 break-words whitespace-pre-wrap">{o.billNotes}</p>
                </div>
              )}
            </div>
          </div>

          {/* Production pipeline */}
          <div className={card}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-ink-100 pb-4 mb-4">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-ink-800 flex items-center gap-2">
                  <Scissors size={18} className="text-secondary-600" /> Production Pipeline
                </h2>
                <p className="text-xs text-ink-500 mt-0.5">Live stage progress for each garment (updated by QR scans and task completion)</p>
              </div>
              <span className="rounded-lg bg-secondary-50 px-2.5 py-1 text-xs font-bold text-secondary-800 ring-1 ring-secondary-100 w-fit">
                {o.garments.filter((g) => g.job?.overallStatus === 'completed').length}/{o.garments.length} garments complete
              </span>
            </div>
            {o.garments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-ink-200 bg-ink-50/50 py-8 text-center text-sm font-semibold text-ink-500">No production jobs yet</div>
            ) : (
              <div className="space-y-4">
                {o.garments.map((g) => {
                  const st = g.job?.stages ?? [];
                  const active = st.find((s) => s.state === 'active');
                  return (
                    <div key={g.id} className="rounded-xl border border-ink-200 p-3 sm:p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
                        <div className="min-w-0">
                          <h3 className="text-sm sm:text-base font-extrabold text-ink-900 truncate">{g.name}</h3>
                          {g.job ? (
                            <span className="inline-block mt-1 font-mono text-xs font-semibold text-secondary-700 bg-secondary-50 px-2 py-0.5 rounded-md ring-1 ring-secondary-200/60">{g.job.code}</span>
                          ) : (
                            <span className="inline-block mt-1 text-xs text-ink-500 italic">No job</span>
                          )}
                        </div>
                        {g.job && (
                          <a href={`/api/v1/jobs/${g.job.id}/card.pdf`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-secondary-600 hover:text-secondary-700">
                            <FileText size={14} /> Job card
                          </a>
                        )}
                      </div>
                      <div className="overflow-x-auto pb-1">
                        <div className="flex items-start min-w-max">
                          {st.map((s, i) => (
                            <div key={s.id} className="flex items-start">
                              <div className="flex flex-col items-center w-20">
                                <span
                                  className={`h-7 w-7 rounded-full flex items-center justify-center ${
                                    s.state === 'completed' ? 'bg-success-500 text-white' : s.state === 'active' ? 'bg-secondary-600 text-white ring-4 ring-secondary-100' : 'bg-ink-100 text-ink-500 border border-ink-200'
                                  }`}
                                >
                                  {s.state === 'completed' ? <CheckCircle2 size={14} /> : <Circle size={10} fill={s.state === 'active' ? 'currentColor' : 'none'} />}
                                </span>
                                <span className={`mt-1 text-[10px] font-bold text-center leading-tight ${s.state === 'active' ? 'text-secondary-700' : s.state === 'completed' ? 'text-success-700' : 'text-ink-500'}`}>
                                  {stageLabel(s.stageKey, stageDefs.data)}
                                </span>
                                {s.personName && <span className="text-[9px] text-ink-500 text-center truncate max-w-[76px]">{s.personName}</span>}
                              </div>
                              {i < st.length - 1 && <span className={`mt-3.5 h-0.5 w-4 ${s.state === 'completed' ? 'bg-success-400' : 'bg-ink-200'}`} />}
                            </div>
                          ))}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-600 mt-2">
                        <span>
                          <span className="font-semibold text-ink-500 text-[11px]">Active: </span>
                          <span className="font-bold text-ink-800">{g.job?.overallStatus === 'completed' ? 'Completed' : active ? stageLabel(active.stageKey, stageDefs.data) : g.job?.statusText ?? '—'}</span>
                        </span>
                        {g.estimatedDelivery && <span className="text-ink-500">Due {dateGB(g.estimatedDelivery)}</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Worker assignments */}
          {assigned && (
            <div className={card}>
              <h2 className="text-base sm:text-lg font-bold text-ink-800 mb-4 flex items-center gap-2">
                <Scissors size={18} className="text-primary-600" /> Worker Assignments
              </h2>
              <div className="space-y-4">
                {o.garments
                  .filter((g) => g.job?.stages.some((s) => s.personName))
                  .map((g) => (
                    <div key={g.id} className="border-b border-ink-100 last:border-0 pb-4 last:pb-0">
                      <p className="text-[10px] font-bold text-ink-500 uppercase mb-2">
                        {g.name} ({g.job?.code})
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {g.job!.stages
                          .filter((s) => s.personName)
                          .map((s) => (
                            <div key={s.id} className="bg-ink-50 p-3 rounded-xl border border-ink-200 flex items-center gap-3">
                              <div className="w-10 h-10 bg-secondary-100 rounded-lg flex items-center justify-center shrink-0">
                                <User size={16} className="text-secondary-600" />
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-ink-800 truncate">{s.personName}</p>
                                <p className="text-[10px] text-ink-500 font-medium">
                                  {stageLabel(s.stageKey, stageDefs.data)} • {s.assignedAt ? new Date(s.assignedAt).toLocaleDateString('en-IN') : 'N/A'}
                                  {s.state === 'completed' ? ' • Done' : ''}
                                </p>
                              </div>
                            </div>
                          ))}
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* Garments */}
          <div className={card}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <h2 className="text-base sm:text-lg font-bold text-ink-800 flex items-center gap-2">
                <Package size={18} className="text-primary-600" /> Garments ({o.garments.length})
              </h2>
              {!terminal && (
                <button onClick={() => router.push(`/app/orders/${o.id}/edit?addGarment=1`)} className="bg-primary-600 hover:bg-primary-700 text-white px-4 py-2 rounded-lg font-bold text-sm flex items-center gap-2 self-start print:hidden">
                  <Plus size={14} /> Add Garment
                </button>
              )}
            </div>
            {o.garments.length === 0 ? (
              <div className="text-center py-8 bg-ink-50 rounded-xl">
                <Package size={32} className="mx-auto text-ink-300 mb-2" />
                <p className="text-ink-500">No garments in this order</p>
              </div>
            ) : (
              <div className="space-y-3 sm:space-y-4">
                {o.garments.map((g) => (
                  <GarmentRow key={g.id} g={g} onPreview={setPreview} />
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Payment summary */}
        <div className="lg:col-span-1 min-w-0">
          <div className={`${card} lg:sticky lg:top-6`}>
            <h2 className="text-base sm:text-lg font-bold text-ink-800 mb-4">Payment Summary</h2>
            <div className="space-y-3 sm:space-y-4">
              <div className="bg-primary-50 p-4 rounded-xl border border-primary-100 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[10px] text-primary-600 font-bold uppercase mb-0.5">{o.pricingLocked ? 'Final Bill Amount' : isRange ? 'Estimated Billing Amount Range' : 'Billing Amount'}</p>
                  {o.pricingLocked && <Lock size={14} className="text-primary-600 shrink-0" />}
                </div>
                <p className="text-xl lg:text-2xl font-bold text-primary-700 break-words">{o.pricingLocked ? formatINR(o.totalMaxPaise) : formatRange(o.totalMinPaise, o.totalMaxPaise)}</p>
                {o.pricingLocked && (
                  <div className="mt-2 pt-2 border-t border-primary-200/50 flex justify-between text-[10px] text-ink-500 font-bold">
                    <span>ESTIMATED RANGE:</span>
                    <span>
                      {formatINR(o.rangeMinPaise)} – {formatINR(o.rangeMaxPaise)}
                    </span>
                  </div>
                )}
                {/* A fixed-price order needs no lock: invoices only ask for one while the order is a range. */}
                {!terminal && o.garments.length > 0 && (o.pricingLocked || isRange) && (
                  <div className="mt-3 print:hidden">
                    {o.pricingLocked ? (
                      !o.invoice && (
                        <button onClick={unlock} disabled={busy === 'unlock'} className="text-xs font-bold text-primary-700 hover:text-primary-800 inline-flex items-center gap-1">
                          <Unlock size={12} /> Unlock price
                        </button>
                      )
                    ) : (
                      <button onClick={() => setLockOpen(true)} className="text-xs font-bold text-primary-700 hover:text-primary-800 inline-flex items-center gap-1">
                        <Lock size={12} /> Lock final price
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-success-50 p-3 rounded-xl">
                  <p className="text-xs text-success-600 font-bold">Total Paid</p>
                  <p className="text-lg font-bold text-success-700 break-words">{formatINR(o.totalPaidPaise)}</p>
                </div>
                <div className="bg-secondary-50 p-3 rounded-xl">
                  <p className="text-xs text-secondary-600 font-bold">Payments</p>
                  <p className="text-lg font-bold text-secondary-700">{o.payments.length}</p>
                </div>
              </div>
              {o.payments.length > 0 && (
                <>
                  <div className="bg-ink-50 p-4 rounded-xl">
                    <p className="text-xs font-bold uppercase text-ink-500 mb-2">Payment Breakdown</p>
                    <div className="space-y-1.5">
                      {Object.entries(stats.byType).map(([t, v]) => (
                        <div key={t} className="flex justify-between items-center text-sm">
                          <span className="text-ink-600">{PAY_TYPE[t]?.label ?? t}</span>
                          <span className="font-bold text-ink-800">{formatINR(v)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="bg-ink-50 p-4 rounded-xl">
                    <p className="text-xs font-bold uppercase text-ink-500 mb-2">Payment Methods</p>
                    <div className="space-y-1.5">
                      {Object.entries(stats.byMethod).map(([m, v]) => (
                        <div key={m} className="flex justify-between items-center text-sm">
                          <span className="flex items-center gap-1.5 text-ink-600">
                            <PaymentMethodIcon method={m} size={12} /> {PAYMENT_METHOD_LABELS[m] ?? m}
                          </span>
                          <span className="font-bold">{formatINR(v)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  {stats.last && (
                    <div className="bg-secondary-50 p-4 rounded-xl">
                      <p className="text-xs text-secondary-600 font-bold uppercase mb-2">Last Payment</p>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-lg font-bold text-secondary-700">{formatINR(stats.last.amountPaise)}</span>
                        <span className={`text-xs px-2 py-1 rounded-full ${PAY_TYPE[stats.last.type]?.cls ?? 'bg-ink-100'}`}>{PAY_TYPE[stats.last.type]?.label ?? stats.last.type}</span>
                      </div>
                      <p className="text-xs text-secondary-600">{dateTime(stats.last.paidAt)}</p>
                      {stats.last.referenceNumber && <p className="text-xs text-secondary-600 font-mono mt-1 break-words">Ref: {stats.last.referenceNumber}</p>}
                    </div>
                  )}
                </>
              )}
              <div className="bg-warning-50 p-4 rounded-xl">
                <p className="text-xs text-warning-600 font-bold uppercase mb-1">{o.isFullyPaid ? 'Balance Amount' : isRange ? 'Remaining Balance Range' : 'Balance Amount'}</p>
                <p className="text-lg lg:text-xl font-bold text-warning-700 break-words">
                  {o.isFullyPaid ? formatINR(0) : isRange ? `${formatINR(o.balanceMinPaise)} - ${formatINR(o.balanceMaxPaise)}` : formatINR(o.balanceMaxPaise)}
                </p>
                {o.isFullyPaid ? (
                  <p className="text-xs text-success-600 mt-1">✅ Fully paid</p>
                ) : (
                  o.balanceMinPaise <= 0 && o.balanceMaxPaise > 0 && <p className="text-xs text-warning-600 mt-1">⚠️ Minimum reached</p>
                )}
                <div className="mt-2">
                  <PaymentStatusBadge status={o.paymentStatus} />
                </div>
              </div>

              {o.payments.length > 0 && (
                <button onClick={() => setShowHistory((s) => !s)} className="w-full bg-ink-100 hover:bg-ink-200 text-ink-700 py-2 rounded-lg font-bold flex items-center justify-center gap-2 text-sm print:hidden">
                  <Receipt size={14} /> {showHistory ? 'Hide' : 'Show'} Payment History ({o.payments.length})
                </button>
              )}
              {showHistory && o.payments.length > 0 && (
                <div className="bg-ink-50 rounded-lg p-2 sm:p-3 max-h-96 overflow-y-auto space-y-2">
                  {o.payments.map((p) => (
                    <div key={p.id} className="bg-white p-3 rounded-lg border border-ink-200">
                      <div className="flex items-start gap-2">
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                            <span className="font-bold text-success-600 text-sm">{formatINR(p.amountPaise)}</span>
                            <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${PAY_TYPE[p.type]?.cls ?? 'bg-ink-100'}`}>{PAY_TYPE[p.type]?.label ?? p.type}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            <PaymentMethodIcon method={p.method} size={12} />
                            <span className="text-ink-600">{PAYMENT_METHOD_LABELS[p.method] ?? p.method}</span>
                            <span className="text-ink-500">• {dateTime(p.paidAt)}</span>
                          </div>
                          {p.referenceNumber && <p className="text-[10px] text-secondary-600 font-mono mt-1 truncate">Ref: {p.referenceNumber}</p>}
                          {p.receivedByName && <p className="text-[10px] text-ink-500 mt-0.5">by {p.receivedByName}</p>}
                        </div>
                        {o.status !== 'cancelled' && (
                          <div className="flex gap-1 shrink-0 print:hidden">
                            <button onClick={() => setPayModal({ open: true, editing: p })} className="p-1.5 bg-primary-100 text-primary-600 rounded-lg hover:bg-primary-200" aria-label="Edit payment">
                              <Edit size={12} />
                            </button>
                            <button onClick={() => deletePayment(p)} disabled={busy === `pay-${p.id}`} className="p-1.5 bg-danger-100 text-danger-600 rounded-lg hover:bg-danger-200 disabled:opacity-50" aria-label="Delete payment">
                              <Trash2 size={12} />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="bg-ink-50 p-4 rounded-xl space-y-2">
                <p className="text-xs font-bold uppercase text-ink-500">Linked Sales Invoice</p>
                {o.invoice ? (
                  <a href={`/app/billing/invoices/${o.invoice.id}`} className="flex items-center justify-between bg-white p-3 rounded-lg border border-ink-200 hover:shadow-sm">
                    <span className="text-sm font-bold text-secondary-600">{o.invoice.number}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full font-bold bg-secondary-50 text-secondary-600 border border-secondary-100 capitalize">{o.invoice.status}</span>
                  </a>
                ) : (
                  <p className="text-xs text-ink-500 italic">No invoices linked to this order.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <PaymentModal
        open={payModal.open}
        onClose={() => setPayModal({ open: false, editing: null })}
        onSave={savePayment}
        title={payModal.editing ? 'Edit Payment' : 'Add Payment to Order'}
        totalMinPaise={o.rangeMinPaise}
        totalMaxPaise={o.rangeMaxPaise}
        finalAmountPaise={o.pricingLocked ? o.finalAmountPaise : null}
        alreadyPaidPaise={o.totalPaidPaise - (payModal.editing ? Number(payModal.editing.amountPaise) : 0)}
        initial={editingPayment}
      />
      {cancelOpen && (
        <CancelOrderModal
          orderCode={o.code}
          busy={busy === 'cancel'}
          onClose={() => setCancelOpen(false)}
          onConfirm={(reason) =>
            void run(
              'cancel',
              async () => {
                await post(`/orders/${o.id}/cancel`, { reason });
                setCancelOpen(false);
              },
              'Order cancelled',
            )
          }
        />
      )}
      {lockOpen && <LockPriceModal order={o} onClose={() => setLockOpen(false)} onDone={refresh} />}
      <ImagePreview url={preview} onClose={() => setPreview(null)} />
    </div>
  );
}

function GarmentRow({ g, onPreview }: { g: Garment; onPreview: (url: string) => void }) {
  const [open, setOpen] = useState(false);
  const status = g.job?.overallStatus === 'completed' ? 'Completed' : g.job?.statusText || 'Pending';
  const m = Object.entries(g.measurements ?? {}).filter(([, v]) => String(v).trim() !== '');
  return (
    <div className="bg-ink-50 rounded-xl p-3 sm:p-4 border border-ink-200 hover:shadow-md transition-all">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <h3 className="font-bold text-ink-800 text-sm sm:text-base truncate">{g.name}</h3>
        <span className={`text-xs px-2 py-1 rounded-full whitespace-nowrap ${g.job?.overallStatus === 'completed' ? 'bg-success-100 text-success-700' : 'bg-primary-100 text-primary-700'}`}>{status}</span>
        {g.priority === 'high' && <span className="text-xs px-2 py-1 rounded-full bg-danger-100 text-danger-700">High</span>}
        {g.images.length > 0 && (
          <span className="text-xs px-2 py-1 bg-secondary-100 text-secondary-700 rounded-full whitespace-nowrap">
            {g.images.length} {g.images.length === 1 ? 'img' : 'imgs'}
          </span>
        )}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm mb-2">
        <div className="min-w-0">
          <p className="text-ink-500 text-[10px]">Garment ID</p>
          <p className="font-mono text-ink-700 truncate text-xs">{g.code}</p>
        </div>
        <div className="min-w-0">
          <p className="text-ink-500 text-[10px]">Category / Item</p>
          <p className="text-xs text-primary-700 font-medium truncate">
            {g.categoryName ?? '—'} / {g.itemName ?? '—'}
          </p>
        </div>
        <div className="min-w-0">
          <p className="text-ink-500 text-[10px]">{g.finalPricePaise != null ? 'Final Price' : Number(g.totalMinPaise) === Number(g.totalMaxPaise) ? 'Price' : 'Price Range'}</p>
          <div className="mt-0.5">{g.finalPricePaise != null ? <RangeBadge min={Number(g.finalPricePaise)} max={Number(g.finalPricePaise)} /> : <RangeBadge min={Number(g.totalMinPaise)} max={Number(g.totalMaxPaise)} />}</div>
        </div>
        <div className="min-w-0">
          <p className="text-ink-500 text-[10px]">Delivery</p>
          <p className="text-xs truncate">{dateGB(g.estimatedDelivery)}</p>
        </div>
      </div>
      {g.fabricSource === 'shop' && (g.fabricName || Number(g.fabricPricePaise) > 0) && (
        <div className="mt-2 p-2 bg-secondary-50/50 border border-secondary-100 rounded-lg text-xs text-ink-600">
          <p className="font-extrabold text-[10px] text-secondary-700 tracking-wider uppercase mb-1">Fabric Information</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {g.fabricName && <Field label="Name" value={g.fabricName} />}
            {g.fabricColor && <Field label="Type" value={g.fabricColor} />}
            {g.fabricMeters != null && <Field label="Quantity" value={`${g.fabricMeters} m`} />}
            {Number(g.fabricPricePaise) > 0 && <Field label="Cost" value={formatINR(Number(g.fabricPricePaise))} />}
          </div>
        </div>
      )}
      {g.images.length > 0 && (
        <div className="flex flex-wrap gap-2 mt-2">
          {g.images.slice(0, open ? undefined : 6).map((img) => (
            <button key={img.id} onClick={() => img.url && onPreview(img.url)} className={`w-12 h-12 rounded-lg overflow-hidden border-2 bg-white ${IMG_KIND[img.kind]}`}>
              {img.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={img.url} alt={img.kind} className="w-full h-full object-cover" />
              ) : (
                <ImageIcon size={16} className="mx-auto text-ink-300" />
              )}
            </button>
          ))}
        </div>
      )}
      {(m.length > 0 || g.additionalInfo || g.fabricNotes || g.images.length > 6) && (
        <button onClick={() => setOpen((x) => !x)} className="mt-2 text-xs font-bold text-primary-600 hover:text-primary-700 print:hidden">
          {open ? 'Hide details' : 'Show measurements & notes'}
        </button>
      )}
      {open && (
        <div className="mt-2 space-y-2">
          {m.length > 0 && (
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {m.map(([k, v]) => (
                <div key={k} className="bg-white rounded-lg border border-ink-200 p-2">
                  <p className="text-[10px] text-ink-500 capitalize truncate">{k.replace(/_/g, ' ')}</p>
                  <p className="text-sm font-bold text-ink-800">{String(v)}</p>
                </div>
              ))}
            </div>
          )}
          {g.fabricNotes && <p className="text-xs text-ink-600"><span className="font-bold">Fabric notes:</span> {g.fabricNotes}</p>}
          {g.additionalInfo && <p className="text-sm text-ink-500 italic">{g.additionalInfo}</p>}
        </div>
      )}
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="text-[10px] text-ink-500 block">{label}</span>
      <span className="font-semibold text-ink-700">{value}</span>
    </div>
  );
}

/** Fix the final price per garment (spec: price lock). The API checks it covers what is already paid. */
function LockPriceModal({ order, onClose, onDone }: { order: OrderDetail; onClose: () => void; onDone: () => Promise<void> }) {
  const [prices, setPrices] = useState<Record<string, string>>(() => Object.fromEntries(order.garments.map((g) => [g.id, String(Number(g.totalMaxPaise) / 100)])));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const total = order.garments.reduce((s, g) => s + Math.round((Number(prices[g.id]) || 0) * 100), 0);
  const submit = async () => {
    if (order.garments.some((g) => prices[g.id] === '' || Number(prices[g.id]) < 0)) return toast.error('Enter a final price for every garment');
    if (total < order.totalPaidPaise) return toast.error(`The final amount cannot be less than what is already paid (${formatINR(order.totalPaidPaise)})`);
    setBusy(true);
    try {
      await post(`/orders/${order.id}/lock-price`, {
        garments: order.garments.map((g) => ({ garmentId: g.id, finalPricePaise: Math.round((Number(prices[g.id]) || 0) * 100) })),
        reason: reason.trim() || null,
        pricingVersion: order.pricingVersion,
      });
      toast.success('Final price locked');
      await onDone();
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title="Lock Final Price" icon={<Lock size={18} />} size="lg">
      <div className="p-5 space-y-4">
        <p className="text-sm text-ink-500">Set the final price for each garment. Balances, payments and the invoice then use this amount instead of the estimate range.</p>
        <div className="space-y-2">
          {order.garments.map((g) => (
            <div key={g.id} className="flex items-center gap-3 bg-ink-50 rounded-xl p-3">
              <div className="flex-1 min-w-0">
                <p className="font-bold text-ink-800 text-sm truncate">{g.name}</p>
                <p className="text-xs text-ink-500">
                  Estimate {formatINR(Number(g.totalMinPaise))} - {formatINR(Number(g.totalMaxPaise))}
                </p>
              </div>
              <div className="relative w-36">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500 text-xs font-bold">₹</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={prices[g.id] ?? ''}
                  onChange={(e) => setPrices((p) => ({ ...p, [g.id]: e.target.value }))}
                  className="w-full pl-7 pr-3 py-2 bg-white border border-ink-200 rounded-lg text-sm font-bold focus:ring-2 focus:ring-primary-500 outline-none"
                />
              </div>
            </div>
          ))}
        </div>
        <div className="flex justify-between items-center bg-primary-50 rounded-xl p-3">
          <span className="text-sm font-bold text-primary-700">Final bill amount</span>
          <span className="text-lg font-bold text-primary-800">{formatINR(total)}</span>
        </div>
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Reason / note (optional)" className="w-full px-4 py-3 bg-ink-50 border border-ink-200 rounded-xl text-sm focus:ring-2 focus:ring-primary-500 outline-none" />
        <div className="flex gap-3">
          <button onClick={submit} disabled={busy} className="flex-1 bg-primary-600 hover:bg-primary-700 text-white py-3 rounded-xl font-bold text-sm disabled:opacity-50">
            {busy ? 'Locking...' : 'Lock Price'}
          </button>
          <button onClick={onClose} className="flex-1 bg-ink-200 hover:bg-ink-300 text-ink-700 py-3 rounded-xl font-bold text-sm">
            Cancel
          </button>
        </div>
      </div>
    </Modal>
  );
}
