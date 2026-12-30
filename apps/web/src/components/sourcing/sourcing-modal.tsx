'use client';

import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, PackageSearch } from 'lucide-react';
import toast from 'react-hot-toast';
import { paiseToRupees, rupeesToPaise } from '@bw/domain';
import { patch, post } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Modal } from '@/components/ui/modal';
import { OrderPicker, type OrderOption } from '@/components/outsourcing/job-modal';
import { SOURCING_PRIORITY, SOURCING_STATUS, SOURCING_TYPE, type SourcingItem, type SourcingPriority, type SourcingStatus, type SourcingType } from './shared';

const inp = 'w-full rounded-lg border border-ink-200 bg-white px-3 py-2.5 text-sm text-ink-800 outline-none transition focus:border-primary-500 focus:ring-2 focus:ring-primary-500/15';
const lbl = 'mb-1 block text-xs font-semibold text-ink-600';

/** Add or edit one thing to buy (fabric, trims, ...), optionally linked to an order. */
export function SourcingModal({ item, onClose }: { item?: SourcingItem; onClose: () => void }) {
  const qc = useQueryClient();
  const [productName, setProductName] = useState(item?.productName ?? '');
  const [type, setType] = useState<SourcingType>(item?.type ?? 'fabrics');
  const [clientLabel, setClientLabel] = useState(item?.clientLabel ?? '');
  const [order, setOrder] = useState<OrderOption | null>(item?.orderId ? { id: item.orderId, code: item.orderCode ?? 'Order', customerName: item.customerName ?? '' } : null);
  const [quantity, setQuantity] = useState(item ? String(item.quantity) : '1');
  const [unit, setUnit] = useState(item?.unit ?? '');
  const [amount, setAmount] = useState(item?.amountPaise != null ? String(paiseToRupees(Number(item.amountPaise))) : '');
  const [status, setStatus] = useState<SourcingStatus>(item?.status ?? 'to_start');
  const [priority, setPriority] = useState<SourcingPriority>(item?.priority ?? 'medium');
  const [supplier, setSupplier] = useState(item?.supplier ?? '');
  const [deliveryDate, setDeliveryDate] = useState(item?.deliveryDate?.slice(0, 10) ?? '');
  const [notes, setNotes] = useState(item?.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => (item ? patch(`/sourcing/${item.id}`, body) : post('/sourcing', body)),
    onSuccess: () => {
      toast.success(item ? 'Sourcing item updated' : 'Sourcing item added');
      void qc.invalidateQueries({ queryKey: ['sourcing'] });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const er: Record<string, string> = {};
    if (!productName.trim()) er.productName = 'Product name is required';
    else if (productName.trim().length > 160) er.productName = 'Keep it under 160 characters';
    const q = Number(quantity);
    if (quantity.trim() === '' || !Number.isFinite(q) || q < 0) er.quantity = 'Enter 0 or more';
    if (amount.trim() !== '' && !/^\d+(\.\d{1,2})?$/.test(amount.trim())) er.amount = 'Enter rupees, up to 2 decimals';
    if (unit.length > 20) er.unit = 'Up to 20 characters';
    setErrors(er);
    if (Object.keys(er).length) return;
    save.mutate({
      productName: productName.trim(),
      type,
      clientLabel: clientLabel.trim() || null,
      orderId: order?.id ?? null,
      quantity: q,
      unit: unit.trim() || null,
      amountPaise: amount.trim() === '' ? null : rupeesToPaise(amount.trim()),
      status,
      priority,
      supplier: supplier.trim() || null,
      deliveryDate: deliveryDate || null,
      notes: notes.trim() || null,
    });
  };

  return (
    <Modal open onClose={onClose} size="lg" title={item ? 'Edit sourcing item' : 'Add sourcing item'} icon={<PackageSearch size={20} className="text-primary-600" />}>
      <form onSubmit={submit} noValidate className="space-y-4 p-5">
        <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
          <div>
            <label htmlFor="sr-product" className={lbl}>Product <span className="text-danger-600">*</span></label>
            <input id="sr-product" value={productName} onChange={(e) => setProductName(e.target.value)} className={cn(inp, errors.productName && 'border-danger-400')} placeholder="e.g. Raw silk, maroon" autoFocus />
            {errors.productName && <p className="mt-1 text-xs font-medium text-danger-600">{errors.productName}</p>}
          </div>
          <div>
            <label htmlFor="sr-type" className={lbl}>Type</label>
            <select id="sr-type" value={type} onChange={(e) => setType(e.target.value as SourcingType)} className={inp}>
              {SOURCING_TYPE.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <span className={lbl}>Order (optional)</span>
            <OrderPicker value={order} onChange={setOrder} />
          </div>
          <div>
            <label htmlFor="sr-client" className={lbl}>Client name</label>
            <input id="sr-client" value={clientLabel} onChange={(e) => setClientLabel(e.target.value)} className={inp} placeholder={order?.customerName || 'Who this is for'} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="sr-qty" className={lbl}>Quantity</label>
            <input id="sr-qty" type="number" inputMode="decimal" min="0" step="0.01" value={quantity} onChange={(e) => setQuantity(e.target.value)} className={cn(inp, errors.quantity && 'border-danger-400')} />
            {errors.quantity && <p className="mt-1 text-xs font-medium text-danger-600">{errors.quantity}</p>}
          </div>
          <div>
            <label htmlFor="sr-unit" className={lbl}>Unit</label>
            <input id="sr-unit" value={unit} onChange={(e) => setUnit(e.target.value)} className={cn(inp, errors.unit && 'border-danger-400')} placeholder="m, pcs, rolls" />
            {errors.unit && <p className="mt-1 text-xs font-medium text-danger-600">{errors.unit}</p>}
          </div>
          <div className="col-span-2 sm:col-span-1">
            <label htmlFor="sr-amount" className={lbl}>Total amount (₹)</label>
            <input id="sr-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={cn(inp, errors.amount && 'border-danger-400')} placeholder="0" />
            {errors.amount && <p className="mt-1 text-xs font-medium text-danger-600">{errors.amount}</p>}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div>
            <label htmlFor="sr-status" className={lbl}>Status</label>
            <select id="sr-status" value={status} onChange={(e) => setStatus(e.target.value as SourcingStatus)} className={inp}>
              {SOURCING_STATUS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="sr-priority" className={lbl}>Priority</label>
            <select id="sr-priority" value={priority} onChange={(e) => setPriority(e.target.value as SourcingPriority)} className={inp}>
              {SOURCING_PRIORITY.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div className="col-span-2">
            <label htmlFor="sr-date" className={lbl}>Needed by</label>
            <input id="sr-date" type="date" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} className={inp} />
          </div>
        </div>

        <div>
          <label htmlFor="sr-supplier" className={lbl}>Supplier</label>
          <input id="sr-supplier" value={supplier} onChange={(e) => setSupplier(e.target.value)} className={inp} placeholder="Shop or person you buy from" />
        </div>
        <div>
          <label htmlFor="sr-notes" className={lbl}>Notes</label>
          <textarea id="sr-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={inp} placeholder="Colour, width, sample reference..." />
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-ink-100 pt-4 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className="rounded-lg border border-ink-200 px-4 py-2.5 text-sm font-semibold text-ink-700 hover:bg-ink-50">Cancel</button>
          <button type="submit" disabled={save.isPending} className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-primary-800 disabled:opacity-60">
            {save.isPending && <Loader2 size={16} className="animate-spin" />} {item ? 'Save changes' : 'Add item'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
