'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Calendar, Package, Plus, Save, Trash2, User } from 'lucide-react';
import toast from 'react-hot-toast';
import { formatINR, isoDateInTz, PAYMENT_METHOD_LABELS, checkPayment } from '@bw/domain';
import { ApiError, get, patch, post } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { fileUrl } from '@/lib/upload';
import { CustomerPicker, loadPickedCustomer, type PickedCustomer } from '@/components/orders/customer-picker';
import { DeliveryDatePicker, displayDate } from '@/components/orders/delivery-date-picker';
import { GarmentModal } from '@/components/orders/garment-modal';
import { GarmentCard, ImagePreview, RangeBadge } from '@/components/orders/garment-card';
import { fromGarmentInput, garmentTotals, newTempId, toGarmentInput, type GarmentDraft } from '@/components/orders/garment-types';
import { PaymentMethodIcon, PaymentModal, type PaymentDraft } from '@/components/orders/payment-modal';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

interface DraftRow {
  id: string;
  customerId: string | null;
  data: { deliveryDate?: string; billNotes?: string; garments?: Record<string, unknown>[]; payments?: PaymentDraft[] };
}

export default function NewOrderPage() {
  return (
    <Suspense fallback={<div className="max-w-6xl mx-auto p-6 text-ink-500">Loading...</div>}>
      <NewOrder />
    </Suspense>
  );
}

function NewOrder() {
  const router = useRouter();
  const qc = useQueryClient();
  const params = useSearchParams();
  const paramCustomer = params.get('customerId');
  const paramDraft = params.get('draftId');

  const [customer, setCustomer] = useState<PickedCustomer | null>(null);
  const [billNotes, setBillNotes] = useState('');
  const [deliveryDate, setDeliveryDate] = useState('');
  const [garments, setGarments] = useState<GarmentDraft[]>([]);
  const [payments, setPayments] = useState<PaymentDraft[]>([]);
  const [garmentModal, setGarmentModal] = useState<{ open: boolean; editing: GarmentDraft | null }>({ open: false, editing: null });
  const [paymentModal, setPaymentModal] = useState<{ open: boolean; editing: PaymentDraft | null }>({ open: false, editing: null });
  const [preview, setPreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loaded, setLoaded] = useState(!paramCustomer && !paramDraft);

  // ---------- load ?customerId / ?draftId ----------
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (paramDraft) {
          const d = await get<DraftRow>(`/drafts/${paramDraft}`);
          if (cancelled) return;
          draftIdRef.current = d.id;
          const data = d.data ?? {};
          setBillNotes(data.billNotes ?? '');
          setDeliveryDate(data.deliveryDate ?? '');
          const gs = (data.garments ?? []).map((x) => fromGarmentInput(x, data.deliveryDate ?? ''));
          setGarments(gs);
          setPayments((data.payments ?? []).map((p) => ({ ...p, tempId: newTempId() })));
          const cid = d.customerId ?? paramCustomer;
          if (cid) setCustomer(await loadPickedCustomer(cid));
          // stored images only keep their key: sign them for the thumbnails
          for (const g of gs)
            for (const img of g.images)
              if (!img.url)
                fileUrl(img.key).then((url) =>
                  setGarments((list) => list.map((x) => (x.tempId === g.tempId ? { ...x, images: x.images.map((i) => (i.key === img.key ? { ...i, url } : i)) } : x))),
                );
        } else if (paramCustomer) {
          const c = await loadPickedCustomer(paramCustomer);
          if (!cancelled) setCustomer(c);
        }
      } catch (e) {
        toast.error(errorMessage(e));
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [paramCustomer, paramDraft]);

  // ---------- money (integer paise) ----------
  const totals = useMemo(
    () =>
      garments.reduce(
        (acc, g) => {
          const t = garmentTotals(g);
          return { min: acc.min + t.totalMin, max: acc.max + t.totalMax };
        },
        { min: 0, max: 0 },
      ),
    [garments],
  );
  const totalPaid = payments.reduce((s, p) => s + p.amountPaise, 0);
  const balance = { min: Math.max(0, totals.min - totalPaid), max: Math.max(0, totals.max - totalPaid) };
  const overpaid = totalPaid > totals.max;
  const garmentDates = garments.map((g) => g.estimatedDelivery || deliveryDate).filter(Boolean).sort();

  // ---------- draft autosave (live: saves the form as a draft while you work) ----------
  const draftIdRef = useRef<string | null>(paramDraft);
  const doneRef = useRef(false);
  const savingRef = useRef(false);
  const queuedRef = useRef(false);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const hasContent = !!customer || garments.length > 0 || !!billNotes.trim() || payments.length > 0;

  const draftBody = useCallback(() => {
    const progress = (customer ? 25 : 0) + (deliveryDate ? 25 : 0) + (garments.length ? 40 : 0) + (payments.length ? 10 : 0);
    return {
      customerId: customer?.id ?? null,
      progressPercent: progress,
      data: {
        customerId: customer?.id ?? null,
        deliveryDate,
        billNotes,
        garments: garments.map(toGarmentInput),
        payments: payments.map(({ amountPaise, method, paidAt, referenceNumber, notes }) => ({ amountPaise, method, paidAt, referenceNumber, notes })),
      },
    };
  }, [customer, deliveryDate, billNotes, garments, payments]);

  const saveDraft = useCallback(async () => {
    if (doneRef.current) return;
    if (savingRef.current) {
      queuedRef.current = true;
      return;
    }
    savingRef.current = true;
    setSaveState('saving');
    try {
      const body = draftBody();
      if (draftIdRef.current) {
        try {
          await patch(`/drafts/${draftIdRef.current}`, body);
        } catch (e) {
          if (e instanceof ApiError && e.status === 404) {
            draftIdRef.current = (await post<{ id: string }>('/drafts', body)).id;
          } else throw e;
        }
      } else {
        draftIdRef.current = (await post<{ id: string }>('/drafts', body)).id;
      }
      if (!doneRef.current) {
        setSaveState('saved');
        setSavedAt(new Date());
      }
    } catch {
      setSaveState('error');
    } finally {
      savingRef.current = false;
      if (queuedRef.current && !doneRef.current) {
        queuedRef.current = false;
        void saveDraft();
      }
    }
  }, [draftBody]);

  const firstRun = useRef(true);
  useEffect(() => {
    if (!loaded) return;
    if (firstRun.current) {
      firstRun.current = false;
      return; // nothing changed yet (a resumed draft is already saved)
    }
    if (!hasContent || submitting) return;
    const t = setTimeout(() => void saveDraft(), 1500);
    return () => clearTimeout(t);
  }, [loaded, hasContent, submitting, saveDraft]);

  // ---------- garments ----------
  const saveGarment = (g: GarmentDraft) => {
    setGarments((list) => (list.some((x) => x.tempId === g.tempId) ? list.map((x) => (x.tempId === g.tempId ? g : x)) : [...list, g]));
    setGarmentModal({ open: false, editing: null });
    toast.success(garmentModal.editing ? 'Garment updated' : 'Garment added');
  };
  const deleteGarment = (g: GarmentDraft) => {
    if (!window.confirm(`Remove "${g.name}" from this order?`)) return;
    setGarments((list) => list.filter((x) => x.tempId !== g.tempId));
  };

  // ---------- payments ----------
  const paidExcluding = (p: PaymentDraft | null) => totalPaid - (p ? p.amountPaise : 0);
  const savePayment = (p: PaymentDraft) => {
    if (p.tempId && payments.some((x) => x.tempId === p.tempId)) setPayments((list) => list.map((x) => (x.tempId === p.tempId ? p : x)));
    else setPayments((list) => [...list, { ...p, tempId: newTempId() }]);
  };

  // ---------- submit ----------
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer) return toast.error('Select a customer');
    if (!garments.length) return toast.error('Add at least one garment');
    if (!deliveryDate) return toast.error('Pick the expected delivery date');
    if (deliveryDate < isoDateInTz(new Date())) return toast.error('Delivery date cannot be in the past');
    const noStages = garments.filter((g) => !g.stages.length);
    if (noStages.length) return toast.error(`Configure production workflow for: ${noStages.map((g) => g.name).join(', ')}`);
    if (overpaid) return toast.error('Payments are more than the order total. Edit or remove a payment.');
    // re-check the payments in order, exactly as the server will
    let running = 0;
    for (const p of payments) {
      const c = checkPayment(totals.min, totals.max, running, p.amountPaise);
      if (!c.ok) return toast.error(`Payment of ${formatINR(p.amountPaise)}: ${c.message}`);
      running += p.amountPaise;
    }
    setSubmitting(true);
    doneRef.current = true;
    try {
      const order = await post<{ id: string; code: string }>('/orders', {
        customerId: customer.id,
        deliveryDate,
        billNotes: billNotes.trim() || null,
        garments: garments.map((g) => ({ ...toGarmentInput(g), estimatedDelivery: g.estimatedDelivery || deliveryDate })),
        payments: payments.map(({ amountPaise, method, paidAt, referenceNumber, notes }) => ({ amountPaise, method, paidAt, referenceNumber, notes })),
        draftId: draftIdRef.current,
      });
      toast.success(`Order #${order.code} created`);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['orders'] }),
        qc.invalidateQueries({ queryKey: ['drafts'] }),
        qc.invalidateQueries({ queryKey: ['dashboard'] }),
        qc.invalidateQueries({ queryKey: ['customers'] }),
        qc.invalidateQueries({ queryKey: ['tasks'] }),
        qc.invalidateQueries({ queryKey: ['me'] }), // free-trial order count
      ]);
      // Like the live app: a new order's jobs wait on Tasks > Unassigned for workers to be assigned.
      router.push('/app/tasks');
    } catch (err) {
      doneRef.current = false;
      toast.error(errorMessage(err));
      setSubmitting(false);
    }
  };

  const card = 'bg-white rounded-2xl shadow-sm border border-ink-100 p-4 sm:p-6';

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex items-center gap-4">
        <button type="button" onClick={() => router.push('/app/orders')} className="p-2 hover:bg-ink-100 rounded-xl transition-all" aria-label="Back to orders">
          <ArrowLeft size={20} className="text-ink-600" />
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-bold text-ink-800 tracking-tight">Create New Order</h1>
            {saveState !== 'idle' && (
              <span
                className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                  saveState === 'error' ? 'text-danger-700 bg-danger-50' : saveState === 'saving' ? 'text-warning-800 bg-warning-50' : 'text-success-800 bg-success-50'
                }`}
              >
                {saveState === 'saving' && 'Saving draft…'}
                {saveState === 'saved' && `Draft saved • ${savedAt?.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) ?? ''}`}
                {saveState === 'error' && 'Couldn’t save draft — will retry'}
              </span>
            )}
          </div>
          <p className="text-ink-500">Add customer details and garments to create an order</p>
        </div>
      </div>

      <form onSubmit={submit} className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6 min-w-0">
          {/* Customer */}
          <div className={card}>
            <h2 className="text-lg font-bold text-ink-800 mb-4 flex items-center gap-2">
              <User size={20} className="text-primary-600" />
              Customer Details
            </h2>
            <CustomerPicker value={customer} onChange={setCustomer} onCreateNew={() => router.push('/app/customers/new?returnTo=order')} disabled={!loaded} />
            <div className="mt-4">
              <label className="block text-xs font-bold uppercase text-ink-500 mb-2">Bill Notes</label>
              <textarea
                value={billNotes}
                onChange={(e) => setBillNotes(e.target.value)}
                rows={3}
                maxLength={2000}
                placeholder="Any special instructions for this order..."
                className="w-full px-4 py-3 bg-ink-50 border border-ink-200 rounded-xl focus:ring-2 focus:ring-primary-500 outline-none transition-all resize-none text-sm"
              />
            </div>
          </div>

          {/* Garments */}
          <div className={card}>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-ink-800 flex items-center gap-2">
                <Package size={20} className="text-primary-600" />
                Garments ({garments.length})
              </h2>
              <button type="button" onClick={() => setGarmentModal({ open: true, editing: null })} className="bg-primary-600 hover:bg-primary-700 text-white px-4 py-2 rounded-xl font-bold text-sm flex items-center gap-2">
                <Plus size={16} />
                Add Garment
              </button>
            </div>
            {garments.length === 0 ? (
              <div className="text-center py-10 bg-ink-50 rounded-xl border-2 border-dashed border-ink-200">
                <Package size={40} className="mx-auto text-ink-300 mb-3" />
                <p className="text-ink-500">No garments added yet</p>
                <button type="button" onClick={() => setGarmentModal({ open: true, editing: null })} className="mt-3 text-primary-600 font-bold text-sm hover:text-primary-700">
                  + Add your first garment
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {garments.map((g) => (
                  <GarmentCard key={g.tempId} g={g} onEdit={() => setGarmentModal({ open: true, editing: g })} onDelete={() => deleteGarment(g)} onPreview={setPreview} />
                ))}
              </div>
            )}
          </div>

          {/* Delivery */}
          <div className={card}>
            <h2 className="text-lg font-bold text-ink-800 mb-4 flex items-center gap-2">
              <Calendar size={20} className="text-primary-600" />
              Order Delivery Details
            </h2>
            <label className="block text-xs font-bold uppercase text-ink-500 mb-2">
              Expected Delivery Date <span className="text-danger-500">*</span>
            </label>
            <DeliveryDatePicker value={deliveryDate} onChange={setDeliveryDate} />
            {deliveryDate && (
              <div className="mt-3 p-3 bg-primary-50 rounded-lg">
                <p className="text-sm text-primary-700">✓ Delivery selected: {displayDate(deliveryDate)}</p>
              </div>
            )}
            <p className="text-xs text-ink-500 mt-2">This is the overall order delivery date. Each garment can have its own estimated delivery date.</p>
          </div>
        </div>

        {/* Price summary */}
        <div className="lg:col-span-1 min-w-0">
          <div className={`${card} lg:sticky lg:top-6`}>
            <h2 className="text-lg font-bold text-ink-800 mb-4">Price Summary</h2>
            <div className="space-y-4">
              <div className="bg-primary-50 p-4 rounded-xl border border-primary-100 shadow-sm">
                <p className="text-[10px] text-primary-600 font-bold uppercase mb-0.5">{totals.min === totals.max ? 'Billing Amount' : 'Estimated Billing Amount Range'}</p>
                <div className="mt-1">
                  <RangeBadge min={totals.min} max={totals.max} className="text-sm py-1.5 px-3 rounded-xl font-bold" />
                </div>
              </div>
              {garmentDates.length > 0 && (
                <div className="bg-secondary-50 p-4 rounded-xl">
                  <p className="text-xs text-secondary-600 font-bold uppercase mb-1">Garment Delivery Range</p>
                  <p className="text-sm font-bold text-secondary-700">
                    {displayDate(garmentDates[0], '—')} - {displayDate(garmentDates[garmentDates.length - 1], '—')}
                  </p>
                </div>
              )}

              <div className="border-t border-ink-100 pt-4">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-bold text-ink-700">Payments</h3>
                  <button
                    type="button"
                    onClick={() => setPaymentModal({ open: true, editing: null })}
                    disabled={submitting}
                    className="bg-success-600 hover:bg-success-700 text-white px-3 py-1.5 rounded-lg font-bold text-xs flex items-center gap-1 disabled:opacity-50"
                  >
                    <Plus size={14} />
                    Add Payment
                  </button>
                </div>
                {payments.length === 0 ? (
                  <p className="text-sm text-ink-500 italic text-center py-2">No payments added yet</p>
                ) : (
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {payments.map((p, i) => {
                      const before = payments.slice(0, i).reduce((s, x) => s + x.amountPaise, 0);
                      const c = checkPayment(totals.min, totals.max, before, p.amountPaise);
                      const type = c.ok ? c.type : 'advance';
                      return (
                        <div key={p.tempId} className="bg-ink-50 rounded-lg p-3 border border-ink-200">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <p className="font-bold text-success-600">{formatINR(p.amountPaise)}</p>
                                <span className={`text-xs px-2 py-0.5 rounded-full ${type === 'advance' ? 'bg-primary-100 text-primary-700' : 'bg-success-100 text-success-700'}`}>{type === 'advance' ? 'Advance' : 'Full'}</span>
                              </div>
                              <div className="flex items-center gap-2 text-xs text-ink-500 mt-1">
                                <PaymentMethodIcon method={p.method} />
                                <span>{PAYMENT_METHOD_LABELS[p.method]}</span>
                              </div>
                              {p.referenceNumber && <p className="text-xs text-secondary-600 font-mono mt-0.5 truncate">Ref: {p.referenceNumber}</p>}
                              <p className="text-xs text-ink-500 mt-1">
                                {new Date(p.paidAt).toLocaleDateString('en-IN')} • {new Date(p.paidAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                              </p>
                              {p.notes && <p className="text-xs text-ink-500 mt-1 italic">{p.notes}</p>}
                            </div>
                            <div className="flex gap-1 shrink-0">
                              <button type="button" onClick={() => setPaymentModal({ open: true, editing: p })} className="px-2 py-1 bg-primary-100 text-primary-600 rounded text-xs font-bold hover:bg-primary-200">
                                Edit
                              </button>
                              <button type="button" onClick={() => setPayments((l) => l.filter((x) => x.tempId !== p.tempId))} className="p-1.5 bg-danger-100 text-danger-600 rounded hover:bg-danger-200" aria-label="Delete payment">
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {payments.length > 0 && (
                  <div className="mt-3 pt-2 border-t border-ink-200 flex justify-between text-sm">
                    <span className="font-medium text-ink-600">Total Paid:</span>
                    <span className="font-bold text-success-600">{formatINR(totalPaid)}</span>
                  </div>
                )}
                {overpaid && <p className="mt-2 text-xs text-danger-600 font-medium">Payments are more than the order total. Edit or remove a payment.</p>}
              </div>

              <div className="bg-warning-50 p-4 rounded-xl">
                <p className="text-xs text-warning-600 font-bold uppercase mb-1">Balance Amount</p>
                <p className="text-xl font-bold text-warning-700">{balance.min === balance.max ? formatINR(balance.max) : `${formatINR(balance.min)} - ${formatINR(balance.max)}`}</p>
              </div>

              <button
                type="submit"
                disabled={submitting || !loaded}
                className="w-full bg-primary-600 hover:bg-primary-700 text-white py-4 rounded-xl font-semibold shadow-lg transition-all active:scale-[0.98] flex items-center justify-center gap-2 mt-6 disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    Creating...
                  </>
                ) : (
                  <>
                    <Save size={18} />
                    Create Order
                  </>
                )}
              </button>
              <button type="button" onClick={() => router.push('/app/orders')} className="w-full px-6 py-4 bg-ink-200 hover:bg-ink-300 text-ink-700 rounded-xl font-semibold transition-all">
                Cancel
              </button>
              {draftIdRef.current && <p className="text-[11px] text-ink-500 text-center">Your work is kept in Orders → Drafts until the order is created.</p>}
            </div>
          </div>
        </div>
      </form>

      {garmentModal.open && (
        <GarmentModal
          initial={garmentModal.editing}
          customerId={customer?.id ?? null}
          defaultDate={deliveryDate}
          onClose={() => setGarmentModal({ open: false, editing: null })}
          onSave={saveGarment}
        />
      )}
      <PaymentModal
        open={paymentModal.open}
        onClose={() => setPaymentModal({ open: false, editing: null })}
        onSave={savePayment}
        totalMinPaise={totals.min}
        totalMaxPaise={totals.max}
        alreadyPaidPaise={paidExcluding(paymentModal.editing)}
        initial={paymentModal.editing}
      />
      <ImagePreview url={preview} onClose={() => setPreview(null)} />
    </div>
  );
}
