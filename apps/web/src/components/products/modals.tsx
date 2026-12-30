'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowDownToLine, ArrowUpFromLine, History, ImagePlus, Layers, Loader2, Package, Shirt, Tag, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { paiseToRupees, rupeesToPaise } from '@bw/domain';
import { del, get, patch, post } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { usePricingMode } from '@/lib/queries';
import { uploadFile } from '@/lib/upload';
import { cn } from '@/lib/utils';
import { Modal } from '@/components/ui/modal';
import {
  FieldError, MOVEMENT_LABEL, btnPrimary, btnSecondary, inp, lbl, qtyText, rupeeOk, useRefreshCatalog,
  type Category, type Fabric, type Item, type Movement, type StockItem,
} from './shared';

const rupees = (p: number | string | null | undefined) => (p == null ? '' : String(paiseToRupees(Number(p))));

function Footer({ onClose, pending, label }: { onClose: () => void; pending: boolean; label: string }) {
  return (
    <div className="flex flex-col-reverse gap-2 border-t border-ink-100 pt-4 sm:flex-row sm:justify-end">
      <button type="button" onClick={onClose} className={btnSecondary}>Cancel</button>
      <button type="submit" disabled={pending} className={btnPrimary}>{pending && <Loader2 size={16} className="animate-spin" />} {label}</button>
    </div>
  );
}

/* ---------------- Fabric ---------------- */
export function FabricModal({ fabric, onClose }: { fabric?: Fabric; onClose: () => void }) {
  const refresh = useRefreshCatalog();
  const [name, setName] = useState(fabric?.name ?? '');
  const [color, setColor] = useState(fabric?.color ?? '');
  const [price, setPrice] = useState(rupees(fabric?.pricePerMeterPaise));
  const [description, setDescription] = useState(fabric?.description ?? '');
  const [imageKey, setImageKey] = useState<string | null | undefined>(undefined);
  const [preview, setPreview] = useState<string | null>(fabric?.imageUrl ?? null);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const fileRef = useRef<HTMLInputElement>(null);

  const pick = async (file?: File) => {
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) return toast.error('Choose a PNG, JPG or WEBP image.');
    if (file.size > 5 * 1024 * 1024) return toast.error('Image must be under 5 MB.');
    setUploading(true);
    try {
      const { key } = await uploadFile(file, 'fabric');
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
    mutationFn: (body: Record<string, unknown>) => (fabric ? patch(`/fabrics/${fabric.id}`, body) : post('/fabrics', body)),
    onSuccess: async () => { await refresh(); toast.success(fabric ? 'Fabric updated' : 'Fabric added'); onClose(); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const er: Record<string, string> = {};
    if (!name.trim()) er.name = 'Fabric name is required';
    if (!color.trim()) er.color = 'Colour is required';
    if (!price.trim()) er.price = 'Price per metre is required';
    else if (!rupeeOk(price)) er.price = 'Enter rupees, up to 2 decimals';
    setErrors(er);
    if (Object.keys(er).length) return;
    save.mutate({
      name: name.trim(), color: color.trim(), pricePerMeterPaise: rupeesToPaise(price.trim()), description: description.trim() || null,
      ...(imageKey !== undefined ? { imageKey } : {}),
    });
  };

  return (
    <Modal open onClose={onClose} size="lg" title={fabric ? 'Edit fabric' : 'Add fabric'} icon={<Tag size={20} className="text-primary-600" />}>
      <form onSubmit={submit} noValidate className="space-y-4 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="fb-name" className={lbl}>Fabric name <span className="text-danger-600">*</span></label>
            <input id="fb-name" value={name} onChange={(e) => setName(e.target.value)} className={cn(inp, errors.name && 'border-danger-400')} placeholder="e.g. Raw silk" autoFocus />
            <FieldError msg={errors.name} />
          </div>
          <div>
            <label htmlFor="fb-color" className={lbl}>Colour <span className="text-danger-600">*</span></label>
            <input id="fb-color" value={color} onChange={(e) => setColor(e.target.value)} className={cn(inp, errors.color && 'border-danger-400')} placeholder="e.g. Maroon" />
            <FieldError msg={errors.color} />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="fb-price" className={lbl}>Price per metre (₹) <span className="text-danger-600">*</span></label>
            <input id="fb-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} className={cn(inp, errors.price && 'border-danger-400')} placeholder="0" />
            <FieldError msg={errors.price} />
          </div>
          <div>
            <span className={lbl}>Photo</span>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => pick(e.target.files?.[0])} aria-label="Fabric photo" />
            {preview && imageKey !== null ? (
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={preview} alt="Fabric" className="h-14 w-14 rounded-lg border border-ink-200 object-cover" />
                <button type="button" onClick={() => fileRef.current?.click()} className="text-sm font-semibold text-primary-700 hover:underline">Change</button>
                <button type="button" onClick={() => { setImageKey(null); setPreview(null); }} className="text-sm font-semibold text-danger-600 hover:underline">Remove</button>
              </div>
            ) : (
              <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading} className={cn(btnSecondary, 'w-full')}>
                {uploading ? <Loader2 size={16} className="animate-spin" /> : <ImagePlus size={16} />} {uploading ? 'Uploading...' : 'Add photo'}
              </button>
            )}
          </div>
        </div>
        <div>
          <label htmlFor="fb-desc" className={lbl}>Description</label>
          <textarea id="fb-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className={inp} placeholder="Width, weave, supplier code..." />
        </div>
        <Footer onClose={onClose} pending={save.isPending || uploading} label={fabric ? 'Save changes' : 'Add fabric'} />
      </form>
    </Modal>
  );
}

/* ---------------- Category ---------------- */
export function CategoryModal({ category, onClose }: { category?: Category; onClose: () => void }) {
  const refresh = useRefreshCatalog();
  const [name, setName] = useState(category?.name ?? '');
  const [description, setDescription] = useState(category?.description ?? '');
  const [error, setError] = useState('');
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => (category ? patch(`/categories/${category.id}`, body) : post('/categories', body)),
    onSuccess: async () => { await refresh(); toast.success(category ? 'Category updated' : 'Category added'); onClose(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError('Category name is required');
    setError('');
    save.mutate({ name: name.trim(), description: description.trim() || null });
  };
  return (
    <Modal open onClose={onClose} title={category ? 'Edit category' : 'Add category'} icon={<Layers size={20} className="text-primary-600" />}>
      <form onSubmit={submit} noValidate className="space-y-4 p-5">
        <div>
          <label htmlFor="ct-name" className={lbl}>Category name <span className="text-danger-600">*</span></label>
          <input id="ct-name" value={name} onChange={(e) => setName(e.target.value)} className={cn(inp, error && 'border-danger-400')} placeholder="e.g. Blouse" autoFocus />
          <FieldError msg={error} />
        </div>
        <div>
          <label htmlFor="ct-desc" className={lbl}>Description</label>
          <textarea id="ct-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className={inp} />
        </div>
        <Footer onClose={onClose} pending={save.isPending} label={category ? 'Save changes' : 'Add category'} />
      </form>
    </Modal>
  );
}

/* ---------------- Sub-category (item) ---------------- */
export function ItemModal({ item, defaultCategoryId, onClose }: { item?: Item; defaultCategoryId?: string; onClose: () => void }) {
  const refresh = useRefreshCatalog();
  const cats = useQuery({ queryKey: ['categories', 'all'], queryFn: () => get<Category[]>('/categories', { active: 'all' }) });
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? defaultCategoryId ?? '');
  const [name, setName] = useState(item?.name ?? '');
  const [min, setMin] = useState(rupees(item?.priceMinPaise) || '0');
  const [max, setMax] = useState(rupees(item?.priceMaxPaise) || '0');
  // Fixed pricing: one price, kept in max and saved as both ends.
  const fixed = usePricingMode() === 'fixed';
  const wasRange = !!item && Number(item.priceMinPaise) !== Number(item.priceMaxPaise);
  const [description, setDescription] = useState(item?.description ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => (item ? patch(`/items/${item.id}`, body) : post('/items', body)),
    onSuccess: async () => { await refresh(); toast.success(item ? 'Sub-category updated' : 'Sub-category added'); onClose(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const er: Record<string, string> = {};
    if (!categoryId) er.categoryId = 'Choose a category';
    if (!name.trim()) er.name = 'Name is required';
    if (!fixed && !rupeeOk(min || '0')) er.min = 'Enter rupees, up to 2 decimals';
    if (!rupeeOk(max || '0')) er.max = 'Enter rupees, up to 2 decimals';
    if (!fixed && !er.min && !er.max && rupeesToPaise(max || '0') < rupeesToPaise(min || '0')) er.max = 'Max price must be at least the min price';
    setErrors(er);
    if (Object.keys(er).length) return;
    const maxPaise = rupeesToPaise(max || '0');
    save.mutate({ categoryId, name: name.trim(), priceMinPaise: fixed ? maxPaise : rupeesToPaise(min || '0'), priceMaxPaise: maxPaise, description: description.trim() || null });
  };
  return (
    <Modal open onClose={onClose} title={item ? 'Edit sub-category' : 'Add sub-category'} icon={<Shirt size={20} className="text-primary-600" />}>
      <form onSubmit={submit} noValidate className="space-y-4 p-5">
        <div>
          <label htmlFor="it-cat" className={lbl}>Category <span className="text-danger-600">*</span></label>
          <select id="it-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={cn(inp, errors.categoryId && 'border-danger-400')}>
            <option value="">Choose a category</option>
            {cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}{c.isActive ? '' : ' (inactive)'}</option>)}
          </select>
          <FieldError msg={errors.categoryId} />
        </div>
        <div>
          <label htmlFor="it-name" className={lbl}>Name <span className="text-danger-600">*</span></label>
          <input id="it-name" value={name} onChange={(e) => setName(e.target.value)} className={cn(inp, errors.name && 'border-danger-400')} placeholder="e.g. Princess cut blouse" />
          <FieldError msg={errors.name} />
        </div>
        {fixed ? (
          <div>
            <label htmlFor="it-price" className={lbl}>Price (₹)</label>
            <input id="it-price" inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} className={cn(inp, 'sm:max-w-xs', errors.max && 'border-danger-400')} />
            <FieldError msg={errors.max} />
            {wasRange && <p className="mt-1 text-xs text-warning-700">This had a price range. Saving keeps one price: the amount above.</p>}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="it-min" className={lbl}>Min price (₹)</label>
              <input id="it-min" inputMode="decimal" value={min} onChange={(e) => setMin(e.target.value)} className={cn(inp, errors.min && 'border-danger-400')} />
              <FieldError msg={errors.min} />
            </div>
            <div>
              <label htmlFor="it-max" className={lbl}>Max price (₹)</label>
              <input id="it-max" inputMode="decimal" value={max} onChange={(e) => setMax(e.target.value)} className={cn(inp, errors.max && 'border-danger-400')} />
              <FieldError msg={errors.max} />
            </div>
          </div>
        )}
        <p className="-mt-2 text-xs text-ink-500">{fixed ? 'The stitching price used when this is picked on an order.' : 'The stitching price range shown when this is picked on an order.'}</p>
        <div>
          <label htmlFor="it-desc" className={lbl}>Description</label>
          <textarea id="it-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className={inp} />
        </div>
        <Footer onClose={onClose} pending={save.isPending} label={item ? 'Save changes' : 'Add sub-category'} />
      </form>
    </Modal>
  );
}

/* ---------------- Inventory item ---------------- */
export function StockItemModal({ stock, onClose }: { stock?: StockItem; onClose: () => void }) {
  const refresh = useRefreshCatalog();
  const [name, setName] = useState(stock?.name ?? '');
  const [unit, setUnit] = useState(stock?.unit ?? 'pcs');
  const [qty, setQty] = useState('0');
  const [reorder, setReorder] = useState(stock?.reorderLevel != null ? qtyText(stock.reorderLevel) : '');
  const [cost, setCost] = useState(rupees(stock?.unitCostPaise));
  const [notes, setNotes] = useState(stock?.notes ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => (stock ? patch(`/inventory/${stock.id}`, body) : post('/inventory', body)),
    onSuccess: async () => { await refresh(); toast.success(stock ? 'Stock item updated' : 'Stock item added'); onClose(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const num = (v: string) => /^\d+(\.\d{1,3})?$/.test(v.trim());
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const er: Record<string, string> = {};
    if (!name.trim()) er.name = 'Name is required';
    if (!unit.trim()) er.unit = 'Unit is required';
    if (!stock && !num(qty || '0')) er.qty = 'Enter 0 or more';
    if (reorder.trim() && !num(reorder)) er.reorder = 'Enter 0 or more';
    if (cost.trim() && !rupeeOk(cost)) er.cost = 'Enter rupees, up to 2 decimals';
    setErrors(er);
    if (Object.keys(er).length) return;
    save.mutate({
      name: name.trim(), unit: unit.trim(), reorderLevel: reorder.trim() ? Number(reorder) : null,
      unitCostPaise: cost.trim() ? rupeesToPaise(cost.trim()) : null, notes: notes.trim() || null,
      ...(stock ? {} : { qty: Number(qty || 0) }),
    });
  };
  return (
    <Modal open onClose={onClose} title={stock ? 'Edit stock item' : 'Add stock item'} icon={<Package size={20} className="text-primary-600" />}>
      <form onSubmit={submit} noValidate className="space-y-4 p-5">
        <div className="grid grid-cols-[2fr_1fr] gap-4">
          <div>
            <label htmlFor="st-name" className={lbl}>Item name <span className="text-danger-600">*</span></label>
            <input id="st-name" value={name} onChange={(e) => setName(e.target.value)} className={cn(inp, errors.name && 'border-danger-400')} placeholder="e.g. Hooks, lining cloth" autoFocus />
            <FieldError msg={errors.name} />
          </div>
          <div>
            <label htmlFor="st-unit" className={lbl}>Unit <span className="text-danger-600">*</span></label>
            <input id="st-unit" value={unit} onChange={(e) => setUnit(e.target.value)} className={cn(inp, errors.unit && 'border-danger-400')} placeholder="pcs, m, rolls" />
            <FieldError msg={errors.unit} />
          </div>
        </div>
        <div className={cn('grid gap-4', stock ? 'grid-cols-2' : 'grid-cols-3')}>
          {!stock && (
            <div>
              <label htmlFor="st-qty" className={lbl}>Opening stock</label>
              <input id="st-qty" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} className={cn(inp, errors.qty && 'border-danger-400')} />
              <FieldError msg={errors.qty} />
            </div>
          )}
          <div>
            <label htmlFor="st-reorder" className={lbl}>Low stock at</label>
            <input id="st-reorder" inputMode="decimal" value={reorder} onChange={(e) => setReorder(e.target.value)} className={cn(inp, errors.reorder && 'border-danger-400')} placeholder="optional" />
            <FieldError msg={errors.reorder} />
          </div>
          <div>
            <label htmlFor="st-cost" className={lbl}>Cost per unit (₹)</label>
            <input id="st-cost" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} className={cn(inp, errors.cost && 'border-danger-400')} placeholder="optional" />
            <FieldError msg={errors.cost} />
          </div>
        </div>
        {stock && <p className="text-xs text-ink-500">Stock changes only through Stock in / Stock out, so every change is recorded.</p>}
        <div>
          <label htmlFor="st-notes" className={lbl}>Notes</label>
          <textarea id="st-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={inp} />
        </div>
        <Footer onClose={onClose} pending={save.isPending} label={stock ? 'Save changes' : 'Add stock item'} />
      </form>
    </Modal>
  );
}

/* ---------------- Stock in / out ---------------- */
export function MovementModal({ stock, direction, onClose }: { stock: StockItem; direction: 'in' | 'out'; onClose: () => void }) {
  const refresh = useRefreshCatalog();
  const sources = direction === 'in' ? (['purchase', 'return', 'adjustment'] as const) : (['consumption', 'adjustment'] as const);
  const [source, setSource] = useState<string>(sources[0]);
  const [qty, setQty] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => post(`/inventory/${stock.id}/movements`, body),
    onSuccess: async () => { await refresh(); toast.success(direction === 'in' ? 'Stock added' : 'Stock taken out'); onClose(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(qty);
    if (!/^\d+(\.\d{1,3})?$/.test(qty.trim()) || n <= 0) return setError('Enter a quantity above 0');
    if (direction === 'out' && n > Number(stock.qty)) return setError(`Only ${qtyText(stock.qty)} ${stock.unit} in stock`);
    setError('');
    save.mutate({ qty: direction === 'in' ? n : -n, source, notes: notes.trim() || null });
  };
  const Icon = direction === 'in' ? ArrowDownToLine : ArrowUpFromLine;
  return (
    <Modal open onClose={onClose} title={`${direction === 'in' ? 'Stock in' : 'Stock out'}: ${stock.name}`} icon={<Icon size={20} className="text-primary-600" />}>
      <form onSubmit={submit} noValidate className="space-y-4 p-5">
        <p className="rounded-lg bg-ink-50 px-3 py-2 text-sm text-ink-700">In stock now: <span className="font-semibold text-ink-900">{qtyText(stock.qty)} {stock.unit}</span></p>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label htmlFor="mv-qty" className={lbl}>Quantity ({stock.unit}) <span className="text-danger-600">*</span></label>
            <input id="mv-qty" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} className={cn(inp, error && 'border-danger-400')} autoFocus />
            <FieldError msg={error} />
          </div>
          <div>
            <label htmlFor="mv-src" className={lbl}>Reason</label>
            <select id="mv-src" value={source} onChange={(e) => setSource(e.target.value)} className={inp}>
              {sources.map((s) => <option key={s} value={s}>{MOVEMENT_LABEL[s]}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="mv-notes" className={lbl}>Notes</label>
          <input id="mv-notes" value={notes} onChange={(e) => setNotes(e.target.value)} className={inp} placeholder="Bill number, order, who took it..." />
        </div>
        <Footer onClose={onClose} pending={save.isPending} label={direction === 'in' ? 'Add stock' : 'Take out'} />
      </form>
    </Modal>
  );
}

/* ---------------- Stock history ---------------- */
export function HistoryModal({ stock, onClose }: { stock: StockItem; onClose: () => void }) {
  const q = useQuery({ queryKey: ['inventory', 'item', stock.id], queryFn: () => get<StockItem & { movements: Movement[] }>(`/inventory/${stock.id}`) });
  return (
    <Modal open onClose={onClose} size="lg" title={`Stock history: ${stock.name}`} icon={<History size={20} className="text-primary-600" />}>
      <div className="p-5">
        {q.isLoading ? (
          <p className="flex items-center justify-center gap-2 py-8 text-sm text-ink-500"><Loader2 size={16} className="animate-spin" /> Loading...</p>
        ) : !q.data?.movements.length ? (
          <p className="py-8 text-center text-sm text-ink-500">No stock changes yet.</p>
        ) : (
          <div className="max-h-[60vh] overflow-y-auto styled-scrollbar">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-ink-50 text-left text-[11px] font-semibold uppercase tracking-wider text-ink-500">
                <tr><th className="px-3 py-2">When</th><th className="px-3 py-2">Reason</th><th className="px-3 py-2 text-right">Change</th><th className="px-3 py-2 text-right">Balance</th><th className="px-3 py-2">Notes</th></tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {q.data.movements.map((m) => {
                  const n = Number(m.qty);
                  return (
                    <tr key={m.id} data-testid="movement-row">
                      <td className="whitespace-nowrap px-3 py-2 text-ink-600">{new Date(m.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                      <td className="px-3 py-2 text-ink-700">{MOVEMENT_LABEL[m.source] ?? m.source}</td>
                      <td className={cn('px-3 py-2 text-right font-semibold', n > 0 ? 'text-success-700' : 'text-danger-700')}>{n > 0 ? '+' : ''}{qtyText(n)}</td>
                      <td className="px-3 py-2 text-right text-ink-800">{m.balanceAfter != null ? qtyText(m.balanceAfter) : '-'}</td>
                      <td className="px-3 py-2 text-ink-600">{m.notes || '-'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
}

/* ---------------- Delete ---------------- */
export function DeleteModal({ what, name, path, onClose, onDone }: { what: string; name: string; path: string; onClose: () => void; onDone?: () => void }) {
  const refresh = useRefreshCatalog();
  const remove = useMutation({
    mutationFn: () => del(path),
    onSuccess: async () => { await refresh(); toast.success(`${what} deleted`); onClose(); onDone?.(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Modal open onClose={onClose} tone="danger" size="sm" title={`Delete ${what.toLowerCase()}`} icon={<AlertTriangle size={20} />}>
      <div className="space-y-4 p-5">
        <p className="text-sm text-ink-700">Delete <span className="font-semibold">{name}</span>? This cannot be undone.</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btnSecondary}>Cancel</button>
          <button type="button" disabled={remove.isPending} onClick={() => remove.mutate()} className="inline-flex items-center gap-2 rounded-lg bg-danger-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-danger-700 disabled:opacity-60">
            {remove.isPending ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Delete
          </button>
        </div>
      </div>
    </Modal>
  );
}
