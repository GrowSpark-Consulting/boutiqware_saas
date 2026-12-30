'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Calendar, Check, FileText, Package, Plus, Save, User, Zap } from 'lucide-react';
import toast from 'react-hot-toast';
import { formatINR, formatRange } from '@bw/domain';
import { del, get, patch, post } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { OrderStatusBadge } from '@/components/orders/badges';
import { deliverOrder } from '@/components/orders/actions';
import { DeliveryDatePicker, displayDate } from '@/components/orders/delivery-date-picker';
import { GarmentCard, ImagePreview } from '@/components/orders/garment-card';
import { GarmentModal } from '@/components/orders/garment-modal';
import { fromGarmentInput, toGarmentInput, type GarmentDraft } from '@/components/orders/garment-types';

interface EditOrder {
  id: string;
  code: string;
  status: string;
  deliveryDate: string | null;
  billNotes: string | null;
  isRush: boolean;
  pricingLocked: boolean;
  pricingVersion: number;
  updatedAt: string;
  totalMinPaise: number;
  totalMaxPaise: number;
  totalPaidPaise: number;
  balanceMinPaise: number;
  balanceMaxPaise: number;
  isFullyPaid: boolean;
  customer: { id: string; name: string; code: string; phone: string };
  garments: Record<string, unknown>[];
}

export default function EditOrderPage() {
  return (
    <Suspense fallback={<div className="max-w-6xl mx-auto p-6 text-ink-500">Loading...</div>}>
      <EditOrderForm />
    </Suspense>
  );
}

function EditOrderForm() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['order', id], queryFn: () => get<EditOrder>(`/orders/${id}`) });
  const o = q.data;

  const [deliveryDate, setDeliveryDate] = useState('');
  const [billNotes, setBillNotes] = useState('');
  const [isRush, setIsRush] = useState(false);
  const [init, setInit] = useState(false);
  const [modal, setModal] = useState<{ open: boolean; editing: GarmentDraft | null }>({ open: false, editing: null });
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    if (o && !init) {
      setDeliveryDate(o.deliveryDate ?? '');
      setBillNotes(o.billNotes ?? '');
      setIsRush(o.isRush);
      setInit(true);
      if (params.get('addGarment')) setModal({ open: true, editing: null });
    }
  }, [o, init, params]);

  const garments = useMemo(() => (o?.garments ?? []).map((g) => fromGarmentInput(g, o?.deliveryDate ?? '')), [o]);
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['order', id] }), qc.invalidateQueries({ queryKey: ['orders'] })]);

  if (q.isLoading || !o) return <div className="max-w-6xl mx-auto p-10 text-center text-ink-500">{q.isError ? errorMessage(q.error) : 'Loading order...'}</div>;
  if (o.status === 'delivered' || o.status === 'cancelled')
    return (
      <div className="max-w-xl mx-auto mt-16 bg-white rounded-2xl border border-ink-100 p-8 text-center">
        <p className="font-bold text-ink-700">This order is {o.status} and can no longer be edited.</p>
        <button onClick={() => router.push(`/app/orders/${id}`)} className="mt-4 px-4 py-2 rounded-lg bg-primary-600 text-white font-bold text-sm">
          View Order
        </button>
      </div>
    );

  const dirty = deliveryDate !== (o.deliveryDate ?? '') || billNotes !== (o.billNotes ?? '') || isRush !== o.isRush;

  /** Garments save straight away (as live): new ones are added, edits send only what changed. */
  const saveGarment = async (g: GarmentDraft) => {
    try {
      if (!g.id) {
        await post(`/orders/${id}/garments`, { ...toGarmentInput(g), estimatedDelivery: g.estimatedDelivery || deliveryDate });
        toast.success('Garment added');
      } else {
        const original = garments.find((x) => x.id === g.id)!;
        const before = toGarmentInput(original) as Record<string, unknown>;
        const after = toGarmentInput(g) as Record<string, unknown>;
        const changes: Record<string, unknown> = {};
        for (const k of Object.keys(after)) if (k !== 'images' && JSON.stringify(after[k]) !== JSON.stringify(before[k])) changes[k] = after[k];
        if (Object.keys(changes).length) await patch(`/garments/${g.id}`, changes);
        const keep = new Set(g.images.map((i) => i.key));
        for (const img of original.images) if (img.id && !keep.has(img.key)) await del(`/garments/${g.id}/images/${img.id}`);
        const had = new Set(original.images.map((i) => i.key));
        for (const img of g.images) if (!had.has(img.key)) await post(`/garments/${g.id}/images`, { kind: img.kind, key: img.key });
        toast.success('Garment updated');
      }
      setModal({ open: false, editing: null });
      await refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const deleteGarment = async (g: GarmentDraft) => {
    if (!g.id || !window.confirm(`Remove "${g.name}" from this order?`)) return;
    try {
      await del(`/garments/${g.id}`);
      toast.success('Garment removed');
      await refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const save = async () => {
    if (!deliveryDate) return toast.error('Pick the delivery date');
    setSaving(true);
    try {
      await patch(`/orders/${id}`, { deliveryDate, billNotes: billNotes.trim() || null, isRush, pricingVersion: o.pricingVersion });
      toast.success('Order updated');
      await refresh();
      router.push(`/app/orders/${id}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  const onDeliver = async () => {
    if (!window.confirm(`Mark ${o.code} as Delivered?`)) return;
    try {
      if (await deliverOrder(o.id, o.code)) {
        toast.success('Marked as Delivered');
        await refresh();
        router.push(`/app/orders/${id}`);
      }
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const dates = garments.map((g) => g.estimatedDelivery).filter(Boolean).sort();
  const card = 'bg-white rounded-2xl shadow-sm border border-ink-100 p-4 sm:p-6';

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex items-center gap-4">
        <button onClick={() => router.push(`/app/orders/${id}`)} className="p-2 hover:bg-ink-100 rounded-xl" aria-label="Back to order">
          <ArrowLeft size={20} className="text-ink-600" />
        </button>
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold text-ink-800 tracking-tight">Edit Order</h1>
          <p className="text-ink-500">Order ID: {o.code}</p>
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-sm border border-ink-100 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <OrderStatusBadge status={o.status} />
          {o.pricingLocked && <span className="text-xs font-bold text-primary-700 bg-primary-50 border border-primary-200 px-2 py-1 rounded-full">Price locked</span>}
          <span className="text-xs text-ink-500">Updated: {new Date(o.updatedAt).toLocaleDateString('en-IN')}</span>
        </div>
        {o.status === 'ready-to-delivery' && (
          <button onClick={onDeliver} className="bg-success-600 hover:bg-success-700 text-white px-4 py-2 rounded-lg font-bold flex items-center gap-2 text-sm">
            <Check size={16} /> Mark Delivered
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6 min-w-0">
          <div className={card}>
            <h2 className="text-lg font-bold text-ink-800 mb-4 flex items-center gap-2">
              <User size={20} className="text-primary-600" /> Customer Details
            </h2>
            <div className="bg-primary-50 rounded-xl p-4 border border-primary-100">
              <p className="text-xs font-medium text-primary-600 uppercase tracking-wider mb-1">Customer Name</p>
              <h3 className="text-xl font-bold text-ink-800">{o.customer.name}</h3>
              <p className="text-sm font-medium text-ink-600">
                {o.customer.phone} • {o.customer.code}
              </p>
              <p className="text-xs text-ink-500 mt-4 text-center border-t border-primary-200 pt-3">The customer cannot be changed on an existing order</p>
            </div>
          </div>

          <div className={card}>
            <h2 className="text-lg font-bold text-ink-800 mb-4 flex items-center gap-2">
              <Calendar size={20} className="text-primary-600" /> Delivery Information
            </h2>
            <label className="block text-xs font-bold uppercase text-ink-500 mb-2">
              Expected Delivery Date <span className="text-danger-500">*</span>
            </label>
            <DeliveryDatePicker value={deliveryDate} onChange={setDeliveryDate} />
            <label className="mt-4 flex items-center gap-3 cursor-pointer w-fit">
              <input type="checkbox" checked={isRush} onChange={(e) => setIsRush(e.target.checked)} className="w-4 h-4 accent-warning-500" />
              <span className="text-sm font-bold text-ink-700 flex items-center gap-1">
                <Zap size={14} className="text-warning-500" /> Priority (rush) order
              </span>
            </label>
          </div>

          <div className={card}>
            <h2 className="text-lg font-bold text-ink-800 mb-4 flex items-center gap-2">
              <FileText size={20} className="text-primary-600" /> Special Notes
            </h2>
            <label className="block text-xs font-bold uppercase text-ink-500 mb-2">Bill Notes</label>
            <textarea value={billNotes} onChange={(e) => setBillNotes(e.target.value)} rows={3} maxLength={2000} placeholder="Any special instructions..." className="w-full px-4 py-3 bg-ink-50 border border-ink-200 rounded-xl focus:ring-2 focus:ring-primary-500 outline-none resize-none text-sm" />
          </div>

          <div className={card}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-ink-800 flex items-center gap-2">
                <Package size={20} className="text-primary-600" /> Garments ({garments.length})
              </h2>
              <button onClick={() => setModal({ open: true, editing: null })} className="bg-primary-600 hover:bg-primary-700 text-white px-4 py-2 rounded-lg font-bold text-sm flex items-center gap-2">
                <Plus size={16} /> Add Garment
              </button>
            </div>
            {garments.length === 0 ? (
              <p className="text-ink-500 text-center py-8 bg-ink-50 rounded-xl">No garments in this order</p>
            ) : (
              <div className="space-y-3">
                {garments.map((g) => (
                  <GarmentCard key={g.id} g={g} onEdit={() => setModal({ open: true, editing: g })} onDelete={() => deleteGarment(g)} onPreview={setPreview} />
                ))}
              </div>
            )}
            <p className="text-xs text-ink-500 mt-3">Garment changes are saved immediately. Stages cannot be changed once production has completed a stage.</p>
          </div>
        </div>

        <div className="lg:col-span-1 min-w-0">
          <div className={`${card} lg:sticky lg:top-6 space-y-4`}>
            <h2 className="text-lg font-bold text-ink-800">Payment Summary</h2>
            <div className="bg-primary-50 p-4 rounded-xl border border-primary-100">
              <p className="text-[10px] text-primary-600 font-bold uppercase mb-0.5">{o.pricingLocked ? 'Final Bill Amount' : o.totalMinPaise === o.totalMaxPaise ? 'Billing Amount' : 'Estimated Billing Amount Range'}</p>
              <p className="text-xl font-bold text-primary-700">{o.pricingLocked ? formatINR(o.totalMaxPaise) : formatRange(o.totalMinPaise, o.totalMaxPaise)}</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="bg-success-50 p-3 rounded-xl">
                <p className="text-xs text-success-600 font-bold">Total Paid</p>
                <p className="text-lg font-bold text-success-700">{formatINR(o.totalPaidPaise)}</p>
              </div>
              <div className="bg-warning-50 p-3 rounded-xl">
                <p className="text-xs text-warning-600 font-bold">Balance</p>
                <p className="text-sm font-bold text-warning-700">{o.isFullyPaid ? formatINR(0) : o.balanceMinPaise === o.balanceMaxPaise ? formatINR(o.balanceMaxPaise) : `${formatINR(o.balanceMinPaise)} - ${formatINR(o.balanceMaxPaise)}`}</p>
              </div>
            </div>
            {dates.length > 0 && (
              <div className="bg-secondary-50 p-4 rounded-xl">
                <p className="text-xs text-secondary-600 font-bold uppercase mb-1">Garment Delivery Range</p>
                <p className="text-sm font-bold text-secondary-700">
                  {displayDate(dates[0], '—')} - {displayDate(dates[dates.length - 1], '—')}
                </p>
                <p className="text-xs text-secondary-500 mt-1">Order delivery: {displayDate(deliveryDate, '—')}</p>
              </div>
            )}
            <button onClick={save} disabled={saving || !dirty} className="w-full bg-primary-600 text-white py-4 rounded-xl font-semibold shadow-lg flex items-center justify-center gap-2 disabled:opacity-50">
              <Save size={18} /> {saving ? 'Saving...' : 'Save Changes'}
            </button>
            <button onClick={() => router.push(`/app/orders/${id}`)} className="w-full px-6 py-4 bg-ink-200 hover:bg-ink-300 text-ink-700 rounded-xl font-semibold">
              {dirty ? 'Discard' : 'Back to Order'}
            </button>
          </div>
        </div>
      </div>

      {modal.open && (
        <GarmentModal initial={modal.editing} customerId={o.customer.id} defaultDate={deliveryDate} onClose={() => setModal({ open: false, editing: null })} onSave={(g) => void saveGarment(g)} />
      )}
      <ImagePreview url={preview} onClose={() => setPreview(null)} />
    </div>
  );
}
