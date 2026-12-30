'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ImagePlus, Loader2, Search, Trash2, Truck, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { isoDateInTz, paiseToRupees, rupeesToPaise } from '@bw/domain';
import { get, patch, post } from '@/lib/api';
import { errorMessage, useDebounced } from '@/lib/hooks';
import { useMe } from '@/lib/queries';
import { uploadFile } from '@/lib/upload';
import { cn } from '@/lib/utils';
import { Modal } from '@/components/ui/modal';
import { STATUS_LABEL, inp, lbl, useVendors, type Job } from './shared';

export interface OrderOption { id: string; code: string; customerName: string }
interface OrderGarments { garments: Array<{ id: string; name: string }> }

/** Add or edit one garment/product sent to an outside vendor. */
export function JobModal({ job, defaultVendorId, onClose }: { job?: Job; defaultVendorId?: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const tz = me?.settings?.timezone ?? 'Asia/Kolkata';
  const today = isoDateInTz(new Date(), tz);
  const vendors = useVendors();

  const [vendorId, setVendorId] = useState(job?.vendorId ?? defaultVendorId ?? '');
  const [description, setDescription] = useState(job?.description ?? '');
  const [order, setOrder] = useState<OrderOption | null>(job?.orderId ? { id: job.orderId, code: job.orderCode ?? 'Order', customerName: job.customerName ?? '' } : null);
  const [garmentId, setGarmentId] = useState(job?.garmentId ?? '');
  const [givenDate, setGivenDate] = useState(job?.givenDate ?? today);
  const [expectedDate, setExpectedDate] = useState(job?.expectedDate ?? '');
  const [status, setStatus] = useState(job?.status ?? 'given');
  const [amount, setAmount] = useState(job?.amountPaise ? String(paiseToRupees(job.amountPaise)) : '');
  const [notes, setNotes] = useState(job?.notes ?? '');
  // imageKey: undefined = unchanged, null = removed, string = newly uploaded
  const [imageKey, setImageKey] = useState<string | null | undefined>(undefined);
  const [preview, setPreview] = useState<string | null>(job?.imageUrl ?? null);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const fileRef = useRef<HTMLInputElement>(null);

  const garments = useQuery({
    queryKey: ['order-garments', order?.id],
    queryFn: () => get<OrderGarments>(`/orders/${order!.id}`),
    enabled: !!order,
    staleTime: 60_000,
  });
  const garmentList = garments.data?.garments ?? [];

  const chooseGarment = (id: string) => {
    setGarmentId(id);
    const g = garmentList.find((x) => x.id === id);
    if (g && !description.trim()) setDescription(g.name);
  };

  const pickImage = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) return toast.error('Choose an image (PNG, JPG, WEBP).');
    setUploading(true);
    try {
      const { key } = await uploadFile(file, 'outsourcing');
      setImageKey(key);
      setPreview(URL.createObjectURL(file));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => (job ? patch(`/outsourcing/${job.id}`, body) : post('/outsourcing', body)),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ['outsourcing'] }), qc.invalidateQueries({ queryKey: ['vendors'] })]);
      toast.success(job ? 'Outsourcing updated' : 'Outsourcing added');
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (!vendorId) err.vendor = 'Choose a vendor.';
    if (!description.trim() && !garmentId) err.description = 'Enter the product, e.g. "Bridal lehenga".';
    if (!givenDate) err.given = 'Enter the date it was given.';
    if (!expectedDate) err.expected = 'Enter the expected return date.';
    else if (givenDate && expectedDate < givenDate) err.expected = 'Expected date cannot be before the given date.';
    const rupees = amount.trim();
    if (rupees && (!Number.isFinite(Number(rupees)) || Number(rupees) < 0)) err.amount = 'Enter an amount, 0 or more.';
    setErrors(err);
    if (Object.keys(err).length) return;
    save.mutate({
      vendorId,
      description: description.trim() || null,
      orderId: order?.id ?? null,
      garmentId: order && garmentId ? garmentId : null,
      givenDate,
      expectedDate,
      status,
      amountPaise: rupees ? rupeesToPaise(rupees) : null,
      notes: notes.trim() || null,
      ...(imageKey !== undefined ? { imageKey } : {}),
    });
  };

  // Active vendors, plus this job's vendor even if it was switched off since.
  const vendorList = (vendors.data ?? []).filter((v) => v.isActive || v.id === vendorId);
  const err = (k: string) => errors[k];

  return (
    <Modal open onClose={onClose} title={job ? 'Edit Outsourcing' : 'Add Outsourcing'} icon={<Truck size={20} />} size="lg">
      <form onSubmit={submit} noValidate className="p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={lbl}>Vendor *</label>
            <select className={cn(inp, err('vendor') ? 'border-danger-300 bg-danger-50' : 'border-ink-200')} value={vendorId} onChange={(e) => setVendorId(e.target.value)} autoFocus>
              <option value="">Select vendor</option>
              {vendorList.map((v) => <option key={v.id} value={v.id}>{v.name}{v.specialization ? ` · ${v.specialization}` : ''}{!v.isActive ? ' (inactive)' : ''}</option>)}
            </select>
            {err('vendor') && <p className="text-danger-500 text-xs mt-1">{err('vendor')}</p>}
            {!vendors.isLoading && (vendors.data ?? []).length === 0 && <p className="text-xs text-warning-600 mt-1">No vendors yet. Add one on the Vendors page first.</p>}
          </div>
          <div>
            <label className={lbl}>Status</label>
            <select className={cn(inp, 'border-ink-200')} value={status} onChange={(e) => setStatus(e.target.value)}>
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
        </div>

        <div>
          <label className={lbl}>Order (optional)</label>
          <OrderPicker value={order} onChange={(o) => { setOrder(o); setGarmentId(''); }} />
        </div>

        {order && (
          <div>
            <label className={lbl}>Garment in this order</label>
            <select className={cn(inp, 'border-ink-200')} value={garmentId} onChange={(e) => chooseGarment(e.target.value)} disabled={garments.isLoading}>
              <option value="">{garments.isLoading ? 'Loading garments...' : 'Whole order / not specific'}</option>
              {garmentList.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </div>
        )}

        <div>
          <label className={lbl}>Product / work *</label>
          <input className={cn(inp, err('description') ? 'border-danger-300 bg-danger-50' : 'border-ink-200')} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} placeholder="e.g. Bridal lehenga: hand embroidery" />
          {err('description') && <p className="text-danger-500 text-xs mt-1">{err('description')}</p>}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className={lbl}>Given date *</label>
            <input type="date" className={cn(inp, err('given') ? 'border-danger-300 bg-danger-50' : 'border-ink-200')} value={givenDate} onChange={(e) => setGivenDate(e.target.value)} />
            {err('given') && <p className="text-danger-500 text-xs mt-1">{err('given')}</p>}
          </div>
          <div>
            <label className={lbl}>Expected date *</label>
            <input type="date" className={cn(inp, err('expected') ? 'border-danger-300 bg-danger-50' : 'border-ink-200')} value={expectedDate} min={givenDate || undefined} onChange={(e) => setExpectedDate(e.target.value)} />
            {err('expected') && <p className="text-danger-500 text-xs mt-1">{err('expected')}</p>}
          </div>
          <div>
            <label className={lbl}>Vendor charges (₹)</label>
            <input className={cn(inp, err('amount') ? 'border-danger-300 bg-danger-50' : 'border-ink-200')} value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0" />
            {err('amount') && <p className="text-danger-500 text-xs mt-1">{err('amount')}</p>}
          </div>
        </div>

        <div>
          <label className={lbl}>Reference image</label>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => pickImage(e.target.files?.[0])} />
          {preview && imageKey !== null ? (
            <div className="relative w-32 h-32 rounded-xl overflow-hidden border border-ink-200 bg-ink-50">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview} alt="Reference" className="w-full h-full object-cover" />
              <button type="button" onClick={() => { setImageKey(null); setPreview(null); }} aria-label="Remove image" className="absolute top-1 right-1 p-1.5 bg-white/90 hover:bg-white rounded-lg text-danger-600 shadow"><Trash2 size={14} /></button>
            </div>
          ) : (
            <button type="button" disabled={uploading} onClick={() => fileRef.current?.click()} className="w-full sm:w-auto px-4 py-3 border-2 border-dashed border-ink-200 hover:border-primary-400 hover:bg-primary-50/40 rounded-xl text-sm font-bold text-ink-500 flex items-center justify-center gap-2 disabled:opacity-50">
              {uploading ? <Loader2 size={16} className="animate-spin" /> : <ImagePlus size={16} />} {uploading ? 'Uploading...' : 'Upload image'}
            </button>
          )}
        </div>

        <div>
          <label className={lbl}>Notes</label>
          <textarea className={cn(inp, 'border-ink-200')} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} placeholder="Add notes..." />
        </div>

        <div className="flex justify-end gap-3 pt-1">
          <button type="button" onClick={onClose} className="px-5 py-2.5 bg-white border-2 border-ink-200 hover:bg-ink-50 text-ink-700 rounded-xl font-semibold text-sm">Cancel</button>
          <button type="submit" disabled={save.isPending || uploading} className="px-6 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-xl font-semibold text-sm disabled:opacity-50">
            {save.isPending ? 'Saving...' : job ? 'Save Changes' : 'Add Outsourcing'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Search orders by code or customer and pick one; shown as a chip once chosen. */
export function OrderPicker({ value, onChange }: { value: OrderOption | null; onChange: (o: OrderOption | null) => void }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const search = useDebounced(text.trim(), 300);
  const ref = useRef<HTMLDivElement>(null);
  const q = useQuery({
    queryKey: ['order-options', search],
    queryFn: () => get<{ data: OrderOption[] }>('/orders', { search: search || undefined, pageSize: 8 }),
    enabled: open,
    staleTime: 15_000,
  });
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  if (value)
    return (
      <div className="flex items-center gap-2 px-3 py-2.5 bg-primary-50 border border-primary-100 rounded-xl text-sm">
        <span className="font-bold text-primary-700">#{value.code}</span>
        {value.customerName && <span className="text-ink-600 truncate">{value.customerName}</span>}
        <button type="button" onClick={() => onChange(null)} aria-label="Remove order" className="ml-auto p-1 rounded hover:bg-primary-100 text-ink-500"><X size={16} /></button>
      </div>
    );
  return (
    <div className="relative" ref={ref}>
      <div className="flex items-center gap-2 px-3 py-2.5 bg-white border border-ink-200 rounded-xl focus-within:ring-2 focus-within:ring-primary-500">
        <Search size={16} className="text-ink-500 shrink-0" />
        <input value={text} onChange={(e) => { setText(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} placeholder="Search by order number or customer..." className="flex-1 min-w-0 outline-none text-sm bg-transparent" />
        {q.isFetching && <Loader2 size={16} className="animate-spin text-primary-600" />}
      </div>
      {open && (
        <div className="absolute z-30 mt-1 w-full bg-white border border-ink-200 rounded-xl shadow-xl max-h-60 overflow-y-auto">
          {q.data?.data?.length ? (
            q.data.data.map((o) => (
              <button key={o.id} type="button" onClick={() => { onChange({ id: o.id, code: o.code, customerName: o.customerName }); setOpen(false); setText(''); }} className="w-full text-left px-4 py-2.5 hover:bg-primary-50 border-b border-ink-50 last:border-0">
                <span className="text-sm font-bold text-ink-800">#{o.code}</span>
                <span className="text-xs text-ink-500 ml-2">{o.customerName}</span>
              </button>
            ))
          ) : (
            <p className="text-sm text-ink-500 text-center py-4">{q.isLoading ? 'Searching...' : 'No orders found'}</p>
          )}
        </div>
      )}
    </div>
  );
}
