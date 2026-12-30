'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, BookmarkPlus, Camera, GitBranch, Image as ImageIcon, Loader2, Plus, Save, Scissors, Trash2, Upload, User, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { DEFAULT_WORKFLOW, formatINR, formatRange, stageLabel } from '@bw/domain';
import { get, post } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { usePricingMode } from '@/lib/queries';
import { uploadFile } from '@/lib/upload';
import { DeliveryDatePicker } from './delivery-date-picker';
import { emptyGarment, FABRIC_SUFFICIENCY, garmentTotals, type GarmentDraft, type GarmentImage, type ImageKind } from './garment-types';

interface Category { id: string; name: string; isActive: boolean }
interface Item { id: string; name: string; categoryId: string; priceMinPaise: number; priceMaxPaise: number }
interface Fabric { id: string; name: string; color: string | null; pricePerMeterPaise: number }
interface TemplateField { fieldId: string; name: string; displayName: string; unit: string | null; category: string | null; required: boolean }
interface SizeTemplate { id: string; name: string; description: string | null; fields: TemplateField[] }
interface SizeField { id: string; name: string; displayName: string; unit: string | null; category: string | null; isActive: boolean }
interface SizeProfile { id: string; name: string; garmentType: string; measurements: Record<string, string | number>; templateId: string | null }
interface StageDef { key: string; label: string; isActive: boolean; sort: number }
interface WorkflowTemplate { id: string; name: string; isDefault: boolean; stages: string[] }

const CATEGORY_TITLES: Record<string, string> = { upper: 'Upper Body', lower: 'Lower Body', full: 'Full Body', other: 'Other' };
const CATEGORY_HINT: Record<string, string> = {
  upper: 'Chest, shoulders, arms, neck measurements',
  lower: 'Waist, hips, thighs, legs measurements',
  full: 'Full body measurements for dresses, gowns',
  other: 'Special measurements for specific garments',
};

const inputCls = 'w-full px-3 sm:px-4 py-2.5 sm:py-3 bg-white border border-ink-200 rounded-lg sm:rounded-xl focus:ring-2 focus:ring-primary-500 outline-none transition-all text-sm';
const smallInput = 'w-full px-3 py-2 bg-white border border-ink-200 rounded-xl focus:ring-2 focus:ring-primary-500 outline-none transition-all text-sm';
const labelCls = 'block text-[10px] sm:text-xs font-bold uppercase text-ink-500 mb-1 sm:mb-2';
const subLabel = 'block text-[10px] sm:text-xs font-bold text-ink-500 mb-1';
const section = 'bg-ink-50 rounded-lg sm:rounded-xl p-3 sm:p-4';

/** Add / edit one garment (live GarmentForm): basics, fabric, pricing, measurements, images, workflow. */
export function GarmentModal({
  initial,
  customerId,
  defaultDate,
  onClose,
  onSave,
}: {
  initial: GarmentDraft | null;
  customerId: string | null;
  defaultDate: string;
  onClose: () => void;
  onSave: (g: GarmentDraft) => void;
}) {
  const qc = useQueryClient();
  const wfTemplates = useQuery({ queryKey: ['workflow-templates'], queryFn: () => get<WorkflowTemplate[]>('/workflow/templates'), staleTime: 300_000 });
  const defaultStages = wfTemplates.data?.find((t) => t.isDefault)?.stages ?? DEFAULT_WORKFLOW;
  const [g, setG] = useState<GarmentDraft>(() => initial ?? emptyGarment(defaultDate, defaultStages));
  const stagesTouched = useRef(!!initial);
  const set = <K extends keyof GarmentDraft>(k: K, v: GarmentDraft[K]) => setG((p) => ({ ...p, [k]: v }));
  const [error, setError] = useState<string | null>(null);
  // Fixed pricing: one price per garment, kept in customMax and copied to customMin on save.
  const fixed = usePricingMode() === 'fixed';
  const wasRange = useRef(!!initial && initial.customMin.trim() !== '' && initial.customMin !== initial.customMax);

  // The shop's default workflow arrives after the modal opens: apply it to a new garment.
  useEffect(() => {
    if (!stagesTouched.current && wfTemplates.data) setG((p) => ({ ...p, stages: [...defaultStages] }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wfTemplates.data]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const categories = useQuery({ queryKey: ['categories', 'active'], queryFn: () => get<Category[]>('/categories', { active: 'true' }), staleTime: 300_000 });
  const items = useQuery({
    queryKey: ['items', g.categoryId],
    queryFn: () => get<Item[]>('/items', { categoryId: g.categoryId, active: 'true' }),
    enabled: !!g.categoryId,
    staleTime: 300_000,
  });
  const fabrics = useQuery({ queryKey: ['fabrics', 'active'], queryFn: () => get<Fabric[]>('/fabrics', { active: 'true' }), enabled: g.fabricSource === 'shop', staleTime: 300_000 });
  const templates = useQuery({ queryKey: ['size-templates', 'active'], queryFn: () => get<SizeTemplate[]>('/size-templates', { active: 'true' }), staleTime: 300_000 });
  const fields = useQuery({ queryKey: ['size-fields'], queryFn: () => get<SizeField[]>('/size-fields'), staleTime: 300_000 });
  const profiles = useQuery({
    queryKey: ['size-profiles', customerId],
    queryFn: () => get<SizeProfile[]>(`/customers/${customerId}/size-profiles`),
    enabled: !!customerId,
  });
  const stageDefs = useQuery({ queryKey: ['stage-defs'], queryFn: () => get<StageDef[]>('/workflow/stage-defs'), staleTime: 300_000 });

  const totals = garmentTotals(fixed ? { ...g, customMin: g.customMax } : g);
  const template = templates.data?.find((t) => t.id === g.templateId);
  const fieldInfo = (name: string) => fields.data?.find((f) => f.name === name) ?? template?.fields.find((f) => f.name === name);

  // ---- template field selection (live: tick the measurements to include, then enter values)
  const [picked, setPicked] = useState<Record<string, boolean>>(() => Object.fromEntries(Object.keys(initial?.measurements ?? {}).map((k) => [k, true])));
  const pickTemplate = (id: string) => {
    const t = templates.data?.find((x) => x.id === id);
    setG((p) => ({ ...p, templateId: id, measurements: {} }));
    setPicked(Object.fromEntries((t?.fields ?? []).filter((f) => f.required).map((f) => [f.name, true])));
  };
  const grouped = useMemo(() => {
    const out: Record<string, TemplateField[]> = {};
    for (const f of template?.fields ?? []) (out[f.category || 'other'] ??= []).push(f);
    return out;
  }, [template]);

  const setMeasurement = (name: string, value: string) => setG((p) => ({ ...p, measurements: { ...p.measurements, [name]: value } }));

  // ---- save measurements as a customer size profile (live "Save as Template")
  const [saveTplOpen, setSaveTplOpen] = useState(false);
  const [tplName, setTplName] = useState('');
  const [savingTpl, setSavingTpl] = useState(false);
  const currentMeasurements = () => {
    const keys = g.measurementMode === 'template' ? Object.keys(picked).filter((k) => picked[k]) : Object.keys(g.measurements);
    return Object.fromEntries(keys.map((k) => [k, g.measurements[k] ?? '']).filter(([, v]) => String(v).trim() !== ''));
  };
  const saveProfile = async () => {
    const m = currentMeasurements();
    if (!tplName.trim()) return toast.error('Enter a name for the size profile');
    if (!Object.keys(m).length) return toast.error('Enter at least one measurement first');
    setSavingTpl(true);
    try {
      const p = await post<SizeProfile>(`/customers/${customerId}/size-profiles`, {
        name: tplName.trim(),
        garmentType: g.itemName || g.categoryName || g.name || 'General',
        templateId: g.measurementMode === 'template' ? g.templateId || null : null,
        measurements: m,
      });
      toast.success('Saved to the customer’s size profiles');
      await qc.invalidateQueries({ queryKey: ['size-profiles', customerId] });
      setG((x) => ({ ...x, measurementMode: 'profile', sizeProfileId: p.id, measurements: Object.fromEntries(Object.entries(p.measurements).map(([k, v]) => [k, String(v)])) }));
      setSaveTplOpen(false);
      setTplName('');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSavingTpl(false);
    }
  };

  // ---- images
  const [uploading, setUploading] = useState(0);
  const addImages = async (kind: ImageKind, files: FileList | null) => {
    if (!files?.length) return;
    const list = Array.from(files);
    setUploading((n) => n + list.length);
    for (const f of list) {
      try {
        const { key } = await uploadFile(f, 'garment');
        const url = URL.createObjectURL(f);
        setG((p) => ({ ...p, images: [...p.images, { kind, key, url, name: f.name }] }));
      } catch (e) {
        toast.error(errorMessage(e));
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };
  const removeImage = (img: GarmentImage) => setG((p) => ({ ...p, images: p.images.filter((i) => i !== img) }));

  // ---- workflow
  const activeDefs = (stageDefs.data ?? []).filter((d) => d.isActive);
  const available = activeDefs.filter((d) => !g.stages.includes(d.key));
  const setStages = (s: string[]) => {
    stagesTouched.current = true;
    set('stages', s);
  };
  const moveStage = (i: number, d: -1 | 1) => {
    const s = [...g.stages];
    const j = i + d;
    if (j < 0 || j >= s.length) return;
    [s[i], s[j]] = [s[j]!, s[i]!];
    setStages(s);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const fail = (m: string) => {
      setError(m);
      toast.error(m);
    };
    if (!g.name.trim()) return fail('Enter the garment name');
    if (!g.categoryId) return fail('Select a category');
    if (!g.itemId) return fail('Select an item');
    if (!g.estimatedDelivery) return fail('Pick the estimated delivery date');
    if (fixed) {
      if (g.customMax.trim() === '') return fail('Enter the garment price');
      if (Number(g.customMax) < 0) return fail('Price cannot be negative');
    } else {
      if (g.customMin.trim() === '' || g.customMax.trim() === '') return fail('Enter the garment price range (min and max)');
      if (Number(g.customMin) < 0 || Number(g.customMax) < 0) return fail('Prices cannot be negative');
      if (Number(g.customMin) > Number(g.customMax)) return fail('Min price cannot be more than max price');
    }
    if (g.fabricSource === 'shop' && (!g.fabricId || !(Number(g.fabricMeters) > 0))) return fail('Choose the shop fabric and how many metres');
    if (g.discountType === 'percentage' && Number(g.discountValue) > 100) return fail('Discount cannot be more than 100%');
    if (!g.stages.length) return fail('Add at least one production workflow stage for this garment');
    if (uploading > 0) return fail('Please wait for the images to finish uploading');
    const measurements = g.measurementMode === 'template' ? Object.fromEntries(Object.entries(g.measurements).filter(([k]) => picked[k])) : g.measurements;
    onSave({ ...g, ...(fixed ? { customMin: g.customMax } : {}), name: g.name.trim(), measurements });
  };

  const tplFieldCount = Object.values(picked).filter(Boolean).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-ink-900/60 backdrop-blur-sm">
      <div className="bg-white w-full max-w-4xl rounded-xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col" role="dialog" aria-modal="true">
        <div className="p-4 sm:p-5 lg:p-6 border-b border-ink-100 flex items-center justify-between bg-primary-600">
          <h2 className="text-base sm:text-lg lg:text-xl font-bold text-white truncate pr-2">{initial ? 'Edit Garment' : 'Add New Garment'}</h2>
          <button type="button" onClick={onClose} className="p-2 hover:bg-white/20 rounded-lg transition-all" aria-label="Close">
            <X size={20} className="text-white" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 lg:p-6">
          <form onSubmit={submit} className="space-y-4 sm:space-y-5 lg:space-y-6">
            {/* Basic information */}
            <div className={section}>
              <h3 className="font-bold text-ink-800 text-sm sm:text-base mb-3 sm:mb-4">Basic Information</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div className="sm:col-span-2">
                  <label className={labelCls}>
                    Garment Name <span className="text-danger-500">*</span>
                  </label>
                  <input value={g.name} onChange={(e) => set('name', e.target.value)} maxLength={160} placeholder="e.g., Men's Formal Shirt" className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>
                    Category <span className="text-danger-500">*</span>
                  </label>
                  <select
                    value={g.categoryId}
                    onChange={(e) => {
                      const c = categories.data?.find((x) => x.id === e.target.value);
                      setG((p) => ({ ...p, categoryId: e.target.value, categoryName: c?.name, itemId: '', itemName: undefined }));
                    }}
                    className={inputCls}
                  >
                    <option value="">Select Category</option>
                    {categories.data?.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  {g.categoryName && <p className="text-[10px] sm:text-xs text-success-600 mt-1 truncate">Selected: {g.categoryName}</p>}
                </div>
                <div>
                  <label className={labelCls}>
                    Item <span className="text-danger-500">*</span>
                  </label>
                  <select
                    value={g.itemId}
                    disabled={!g.categoryId}
                    onChange={(e) => {
                      const it = items.data?.find((x) => x.id === e.target.value);
                      setG((p) => ({
                        ...p,
                        itemId: e.target.value,
                        itemName: it?.name,
                        name: p.name.trim() ? p.name : (it?.name ?? ''),
                        priceMinPaise: Number(it?.priceMinPaise ?? 0),
                        priceMaxPaise: Number(it?.priceMaxPaise ?? 0),
                        customMin: it ? String(Number(fixed ? it.priceMaxPaise : it.priceMinPaise) / 100) : p.customMin,
                        customMax: it ? String(Number(it.priceMaxPaise) / 100) : p.customMax,
                      }));
                    }}
                    className={`${inputCls} disabled:bg-ink-100`}
                  >
                    <option value="">Select Item</option>
                    {items.data?.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name} ({fixed ? formatINR(Number(it.priceMaxPaise)) : formatRange(Number(it.priceMinPaise), Number(it.priceMaxPaise))})
                      </option>
                    ))}
                  </select>
                  {g.itemName && <p className="text-[10px] sm:text-xs text-success-600 mt-1 truncate">Selected: {g.itemName}</p>}
                </div>
                <div>
                  <label className={labelCls}>Priority</label>
                  <select value={g.priority} onChange={(e) => set('priority', e.target.value as GarmentDraft['priority'])} className={inputCls}>
                    <option value="normal">Normal</option>
                    <option value="high">High</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls}>
                    Estimated Delivery <span className="text-danger-500">*</span>
                  </label>
                  <DeliveryDatePicker value={g.estimatedDelivery} onChange={(d) => set('estimatedDelivery', d)} compact busyLabel="Busy days (orders from all customers)" />
                  <p className="text-[10px] sm:text-xs text-ink-500 mt-1 sm:mt-2">Red dots show busy days with existing orders</p>
                </div>
              </div>
            </div>

            {/* Fabric */}
            <div className={`${section} border-l-4 border-l-primary-500`}>
              <h3 className="font-bold text-ink-800 text-sm sm:text-base mb-3 sm:mb-4 flex items-center gap-2">
                <Scissors size={16} className="text-primary-600" />
                Fabric Details
              </h3>
              <div className="flex flex-wrap gap-4 mb-3 sm:mb-4">
                {(['customer', 'shop'] as const).map((src) => (
                  <label key={src} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="fabricSource"
                      checked={g.fabricSource === src}
                      onChange={() => setG((p) => ({ ...p, fabricSource: src, ...(src === 'customer' ? { fabricId: '', fabricMeters: '', fabricPricePerMeterPaise: 0 } : {}) }))}
                      className="w-4 h-4 text-primary-600"
                    />
                    <span className="text-xs font-medium">{src === 'customer' ? 'Customer Provided' : 'Shop Provided'}</span>
                  </label>
                ))}
              </div>
              {g.fabricSource === 'shop' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mt-2">
                  <div>
                    <label className={labelCls}>
                      Select Fabric <span className="text-danger-500">*</span>
                    </label>
                    <select
                      value={g.fabricId}
                      onChange={(e) => {
                        const f = fabrics.data?.find((x) => x.id === e.target.value);
                        setG((p) => ({ ...p, fabricId: e.target.value, fabricPricePerMeterPaise: Number(f?.pricePerMeterPaise ?? 0) }));
                      }}
                      className={inputCls}
                    >
                      <option value="">Choose Fabric</option>
                      {fabrics.data?.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                          {f.color ? ` - ${f.color}` : ''} ({formatINR(Number(f.pricePerMeterPaise))}/m)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelCls}>
                      Meters <span className="text-danger-500">*</span>
                    </label>
                    <input type="number" min="0" step="0.1" value={g.fabricMeters} onChange={(e) => set('fabricMeters', e.target.value)} placeholder="e.g., 2.5" className={inputCls} />
                  </div>
                  <div>
                    <label className={labelCls}>Fabric Price</label>
                    <div className="w-full px-4 py-3 bg-primary-50 border border-primary-200 rounded-xl text-sm text-primary-700 font-bold">{formatINR(totals.fabric, { decimals: true })}</div>
                  </div>
                </div>
              )}
              <div className="mt-4 pt-4 border-t border-ink-200">
                <h4 className="font-bold text-ink-700 text-xs sm:text-sm mb-3">Fabric Information</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 mb-3">
                  {g.fabricSource === 'customer' && (
                    <div>
                      <label className={labelCls}>Provided Fabric (Meters)</label>
                      <input type="number" min="0" step="0.1" value={g.fabricMeters} onChange={(e) => set('fabricMeters', e.target.value)} placeholder="e.g., 2.5" className={inputCls} />
                    </div>
                  )}
                  <div className={g.fabricSource === 'shop' ? 'sm:col-span-2' : ''}>
                    <label className={labelCls}>Fabric Sufficiency Status</label>
                    <select value={g.fabricSufficiency} onChange={(e) => set('fabricSufficiency', e.target.value as GarmentDraft['fabricSufficiency'])} className={inputCls}>
                      {FABRIC_SUFFICIENCY.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <label className={labelCls}>Fabric Notes</label>
                <textarea value={g.fabricNotes} onChange={(e) => set('fabricNotes', e.target.value)} rows={2} maxLength={500} placeholder="Pattern, texture, special instructions, defects, etc." className={inputCls} />
              </div>
            </div>

            {/* Pricing */}
            <div className={section}>
              <h3 className="font-bold text-ink-800 text-sm sm:text-base mb-3 sm:mb-4">Pricing</h3>
              {fixed ? (
                <>
                  <div className="mb-4 p-3 bg-primary-50 rounded-lg border border-primary-200 text-sm">
                    <span className="text-xs text-primary-600 font-bold">Item Price:</span>
                    <span className="ml-2 font-bold text-primary-700">{formatINR(g.priceMaxPaise)}</span>
                  </div>
                  <div className="pt-3 border-t border-ink-200">
                    <label htmlFor="garment-price" className={labelCls}>
                      Garment Price (₹) <span className="text-danger-500">*</span>
                    </label>
                    <div className="relative sm:max-w-xs">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500 font-bold text-xs">₹</span>
                      <input id="garment-price" type="number" min="0" step="0.01" value={g.customMax} onChange={(e) => setG((p) => ({ ...p, customMin: e.target.value, customMax: e.target.value }))} placeholder="Price" className={`${smallInput} pl-8`} />
                    </div>
                    {wasRange.current && (
                      <p className="text-[10px] text-warning-700 mt-2">This garment was priced as a range. Saving keeps one price: the amount above.</p>
                )}
                    <p className="text-[10px] text-ink-500 mt-2">This price is used for billing, invoices and balances.</p>
                  </div>
                </>
                ) : (
                <>
                  <div className="mb-4 p-3 bg-primary-50 rounded-lg border border-primary-200">
                    <p className="text-xs text-primary-600 font-bold mb-1">Item Price Range</p>
                    <div className="grid grid-cols-2 gap-4 text-sm">
                      <div>
                        <span className="text-ink-600">Min:</span>
                        <span className="ml-2 font-bold text-primary-700">{formatINR(g.priceMinPaise)}</span>
                      </div>
                      <div>
                        <span className="text-ink-600">Max:</span>
                        <span className="ml-2 font-bold text-primary-700">{formatINR(g.priceMaxPaise)}</span>
                      </div>
                    </div>
                  </div>
                  <div className="pt-3 border-t border-ink-200">
                    <label className={labelCls}>
                      Customize Garment Price Range (₹) <span className="text-danger-500">*</span>
                    </label>
                    <div className="grid grid-cols-2 gap-3 sm:gap-4">
                      {(['customMin', 'customMax'] as const).map((k) => (
                        <div key={k}>
                          <label className={subLabel}>{k === 'customMin' ? 'Min Price (₹)' : 'Max Price (₹)'}</label>
                          <div className="relative">
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500 font-bold text-xs">₹</span>
                            <input type="number" min="0" step="0.01" value={g[k]} onChange={(e) => set(k, e.target.value)} placeholder={k === 'customMin' ? 'Min price' : 'Max price'} className={`${smallInput} pl-8`} />
                          </div>
                        </div>
                      ))}
                    </div>
                    <p className="text-[10px] text-ink-500 mt-2">This customized estimated price range will be used for order billing, invoicing, and balance calculations.</p>
                  </div>
                </>
                )}
              <div className="mt-4 pt-4 border-t border-ink-200 grid grid-cols-2 gap-3 sm:gap-4">
                <div>
                  <label className={subLabel}>Quantity</label>
                  <input type="number" min="1" step="1" value={g.quantity} onChange={(e) => set('quantity', e.target.value)} className={smallInput} />
                </div>
                <div>
                  <label className={subLabel}>Additional Charges (₹)</label>
                  <input type="number" min="0" step="0.01" value={g.additionalCharges} onChange={(e) => set('additionalCharges', e.target.value)} placeholder="0" className={smallInput} />
                </div>
                <div>
                  <label className={subLabel}>Discount Value</label>
                  <input type="number" min="0" step="0.01" value={g.discountValue} disabled={g.discountType === 'none'} onChange={(e) => set('discountValue', e.target.value)} placeholder="0" className={`${smallInput} disabled:bg-ink-100`} />
                </div>
                <div>
                  <label className={subLabel}>Discount Type</label>
                  <select value={g.discountType} onChange={(e) => set('discountType', e.target.value as GarmentDraft['discountType'])} className={smallInput}>
                    <option value="none">None</option>
                    <option value="flat">Flat (₹)</option>
                    <option value="percentage">Percentage (%)</option>
                  </select>
                </div>
              </div>
              {g.fabricSource === 'shop' && totals.fabric > 0 && (
                <div className="mt-4 p-3 bg-success-50 rounded-lg border border-success-200 text-sm">
                  <span className="text-ink-600">Fabric Cost:</span>
                  <span className="ml-2 font-bold text-success-700">{formatINR(totals.fabric, { decimals: true })}</span>
                </div>
              )}
              <div className="mt-4 p-3 sm:p-4 bg-secondary-50 rounded-xl border-2 border-secondary-300">
                <p className="text-xs text-secondary-600 font-bold mb-2">TOTAL GARMENT PRICE</p>
                {fixed ? (
                  <p className="text-lg font-bold text-secondary-700" data-testid="garment-total">{formatINR(totals.totalMax)}</p>
                ) : (
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <span className="text-ink-600 text-xs">Min:</span>
                      <span className="ml-2 text-lg font-bold text-secondary-700">{formatINR(totals.totalMin)}</span>
                    </div>
                    <div>
                      <span className="text-ink-600 text-xs">Max:</span>
                      <span className="ml-2 text-lg font-bold text-secondary-700">{formatINR(totals.totalMax)}</span>
                    </div>
                  </div>
                )}
                <p className="text-xs text-secondary-500 mt-2">
                  * Tailoring ({formatRange(totals.tailoringMin, totals.tailoringMax)}) x {totals.quantity}
                  {totals.fabric > 0 ? ` + Fabric (${formatINR(totals.fabric)})` : ''}
                  {totals.additional > 0 ? ` + Extra (${formatINR(totals.additional)})` : ''}
                  {totals.discountMax > 0 ? ` - Discount` : ''}
                </p>
              </div>
            </div>

            {/* Measurements */}
            <div className={section}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3 sm:mb-4">
                <h3 className="font-bold text-ink-800 text-sm sm:text-base">Measurements</h3>
                {customerId && (
                  <button type="button" onClick={() => setSaveTplOpen(true)} className="flex items-center justify-center gap-2 px-3 py-2 bg-secondary-600 hover:bg-secondary-700 text-white rounded-lg font-bold text-xs sm:text-sm">
                    <BookmarkPlus size={16} />
                    Save as Template
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-4 mb-3 sm:mb-4">
                {(
                  [
                    ['template', 'Use Template'],
                    ['profile', 'Customer Profile'],
                    ['manual', 'Manual Entry'],
                  ] as const
                ).map(([mode, text]) => (
                  <label key={mode} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="measurementSource"
                      checked={g.measurementMode === mode}
                      onChange={() => {
                        setG((p) => ({ ...p, measurementMode: mode, ...(mode === 'template' ? { templateId: '', measurements: {} } : {}), ...(mode !== 'profile' ? { sizeProfileId: '' } : {}) }));
                        setPicked({});
                      }}
                      className="w-4 h-4 text-primary-600"
                    />
                    <span className="text-xs font-medium">{text}</span>
                  </label>
                ))}
              </div>

              {g.measurementMode === 'profile' && (
                <div className="mb-4">
                  <label className={labelCls}>Select Customer Profile</label>
                  {!customerId ? (
                    <p className="text-sm text-warning-600 italic p-3 bg-warning-50 rounded-lg">Please select a customer first</p>
                  ) : profiles.isLoading ? (
                    <div className="flex items-center gap-2 p-3 bg-ink-100 rounded-lg text-sm text-ink-600">
                      <Loader2 size={16} className="animate-spin text-secondary-600" /> Loading profiles...
                    </div>
                  ) : profiles.data?.length ? (
                    <select
                      value={g.sizeProfileId}
                      onChange={(e) => {
                        const p = profiles.data?.find((x) => x.id === e.target.value);
                        setG((x) => ({
                          ...x,
                          sizeProfileId: e.target.value,
                          measurements: p ? Object.fromEntries(Object.entries(p.measurements).map(([k, v]) => [k, String(v)])) : {},
                        }));
                      }}
                      className={inputCls}
                    >
                      <option value="">-- Select a profile --</option>
                      {profiles.data.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} - {p.garmentType}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="text-sm text-ink-500 italic p-3 bg-ink-100 rounded-lg">No measurements found for this customer</p>
                  )}
                  {g.sizeProfileId && (
                    <div className="space-y-3 mt-4">
                      <p className="text-sm text-success-600 font-medium flex items-center gap-2">
                        <span className="w-2 h-2 bg-success-600 rounded-full" />
                        Template loaded - you can edit values
                      </p>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        {Object.keys(g.measurements).map((name) => (
                          <div key={name}>
                            <label className="block text-xs font-medium text-ink-600 mb-1 truncate">{fieldInfo(name)?.displayName ?? name}</label>
                            <input value={g.measurements[name] ?? ''} onChange={(e) => setMeasurement(name, e.target.value)} className={smallInput} />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {g.measurementMode === 'template' && (
                <>
                  <div className="mb-4">
                    <label className={labelCls}>Measurement Template</label>
                    <select value={g.templateId} onChange={(e) => pickTemplate(e.target.value)} className={inputCls}>
                      <option value="">Select Template</option>
                      {templates.data?.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                    {template && <p className="text-xs text-primary-600 mt-1">📏 {template.description || 'Select measurements to enter'}</p>}
                  </div>
                  {template && (
                    <div className="space-y-4">
                      <div className="flex items-center justify-between text-xs text-ink-500">
                        <span className="font-medium">Select measurements to include:</span>
                        <span className="bg-primary-100 text-primary-700 px-2 py-1 rounded-full">{tplFieldCount} selected</span>
                      </div>
                      {Object.entries(grouped).map(([cat, list]) => (
                        <div key={cat} className="border border-ink-200 rounded-xl overflow-hidden bg-white">
                          <div className="bg-ink-50 px-3 py-2 border-b border-ink-200">
                            <div className="flex items-center justify-between">
                              <h4 className="font-bold text-ink-800 text-xs sm:text-sm flex items-center gap-2">
                                <span className="w-2 h-2 bg-primary-500 rounded-full" />
                                {CATEGORY_TITLES[cat] ?? cat}
                              </h4>
                              <span className="text-xs text-ink-500">
                                {list.filter((f) => picked[f.name]).length}/{list.length}
                              </span>
                            </div>
                            {CATEGORY_HINT[cat] && <p className="text-xs text-ink-500 mt-0.5">{CATEGORY_HINT[cat]}</p>}
                          </div>
                          <div className="p-3 grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3">
                            {list.map((f) => (
                              <label
                                key={f.fieldId}
                                className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer transition-all ${picked[f.name] ? 'border-primary-500 bg-primary-50 shadow-sm' : 'border-ink-200 hover:border-primary-200 hover:bg-ink-50'}`}
                              >
                                <input type="checkbox" className="mt-0.5 w-4 h-4" checked={!!picked[f.name]} onChange={() => setPicked((p) => ({ ...p, [f.name]: !p[f.name] }))} />
                                <span className="min-w-0">
                                  <span className="block font-medium text-ink-800 text-xs sm:text-sm truncate">{f.displayName}</span>
                                  <span className="block text-[10px] text-ink-500">{f.unit || 'inches'}</span>
                                </span>
                              </label>
                            ))}
                          </div>
                        </div>
                      ))}
                      {tplFieldCount > 0 && (
                        <div className="bg-primary-50 rounded-xl p-3 sm:p-4 border border-primary-200">
                          <div className="flex items-center gap-2 mb-3">
                            <div className="w-8 h-8 bg-primary-600 rounded-lg flex items-center justify-center text-white text-sm">📏</div>
                            <div>
                              <h4 className="font-bold text-ink-800 text-xs sm:text-sm">Enter Measurement Values</h4>
                              <p className="text-xs text-ink-500">Enter precise measurements in inches</p>
                            </div>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            {template.fields
                              .filter((f) => picked[f.name])
                              .map((f) => (
                                <div key={f.fieldId} className="bg-white rounded-lg p-3 shadow-sm border border-ink-200">
                                  <label className="block font-bold text-ink-700 text-xs sm:text-sm mb-1 truncate">{f.displayName}</label>
                                  <div className="relative">
                                    <input value={g.measurements[f.name] ?? ''} onChange={(e) => setMeasurement(f.name, e.target.value)} placeholder={`Enter ${f.displayName.toLowerCase()}`} className={`${smallInput} pr-14`} />
                                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-ink-500">{f.unit || 'inches'}</span>
                                  </div>
                                  {f.required && <p className="text-[10px] text-danger-400 mt-0.5">* Required</p>}
                                </div>
                              ))}
                          </div>
                          <div className="mt-3 p-3 bg-primary-100/50 rounded-lg border border-primary-200">
                            <p className="text-xs text-primary-700">💡 Tip: Use a measuring tape and measure snugly but not too tight.</p>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {g.measurementMode === 'manual' && (
                <div className="space-y-3">
                  <p className="text-sm text-ink-600">Enter measurements manually</p>
                  {fields.data?.length ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {fields.data
                        .filter((f) => f.isActive)
                        .map((f) => (
                          <div key={f.id}>
                            <label className="block text-xs font-medium text-ink-600 mb-1 truncate">{f.displayName}</label>
                            <input value={g.measurements[f.name] ?? ''} onChange={(e) => setMeasurement(f.name, e.target.value)} placeholder={f.unit ?? 'in'} className={smallInput} />
                          </div>
                        ))}
                    </div>
                  ) : (
                    <p className="text-sm text-ink-500 italic p-3 bg-ink-100 rounded-lg">No measurement fields set up yet (Measurements → Fields).</p>
                  )}
                </div>
              )}
            </div>

            {/* Images */}
            <div className={section}>
              <h3 className="font-bold text-ink-800 text-sm sm:text-base mb-3 sm:mb-4 flex items-center gap-2">
                <Camera size={16} className="text-primary-600" />
                Garment Images
                {uploading > 0 && (
                  <span className="ml-2 inline-flex items-center gap-1 text-xs font-bold text-primary-600">
                    <Loader2 size={14} className="animate-spin" /> Uploading {uploading}...
                  </span>
                )}
              </h3>
              <ImageSection title="Studio Reference Images" subtitle="Designer images, style references" icon={ImageIcon} theme="indigo" kind="reference" images={g.images} onAdd={addImages} onRemove={removeImage} />
              <ImageSection title="Customer Digital Images" subtitle="Photos sent by customer" icon={User} theme="green" kind="customer" images={g.images} onAdd={addImages} onRemove={removeImage} />
              <ImageSection title="Customer's Reference Cloth" subtitle="Photos of physical cloth/design" icon={Scissors} theme="orange" kind="cloth" images={g.images} onAdd={addImages} onRemove={removeImage} />
            </div>

            {/* Production workflow */}
            <div className="rounded-2xl border border-ink-200/80 bg-white shadow-sm overflow-hidden">
              <div className="px-5 py-4 border-b border-ink-100 bg-ink-50">
                <div className="flex items-start gap-3">
                  <div className="h-10 w-10 rounded-xl bg-secondary-100 flex items-center justify-center shrink-0">
                    <GitBranch className="h-5 w-5 text-secondary-700" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-ink-900">Production Workflow</h2>
                    <p className="text-xs text-ink-500 mt-0.5 max-w-lg">Define the stage sequence for this garment. QR scans and the delivery pipeline follow this path exactly.</p>
                  </div>
                </div>
                {!!wfTemplates.data?.length && (
                  <div className="flex flex-wrap gap-2 mt-4">
                    {wfTemplates.data.map((t) => (
                      <button key={t.id} type="button" onClick={() => setStages([...t.stages])} className="text-xs font-bold px-3 py-1.5 rounded-lg border border-secondary-200 text-secondary-800 bg-white hover:bg-secondary-50 capitalize">
                        {t.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="p-5 space-y-5">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-ink-500 mb-2">Add stage</p>
                  <div className="flex flex-wrap gap-2">
                    {available.length ? (
                      available.map((d) => (
                        <button
                          key={d.key}
                          type="button"
                          onClick={() => setStages([...g.stages, d.key])}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-secondary-300 bg-secondary-50/50 px-3 py-2 text-sm font-bold text-secondary-800 hover:bg-secondary-100"
                        >
                          <Plus className="h-4 w-4" />
                          {d.label}
                        </button>
                      ))
                    ) : (
                      <span className="text-xs text-ink-500">All stages added</span>
                    )}
                  </div>
                </div>
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-ink-500 mb-2">Selected sequence ({g.stages.length} stages)</p>
                  <ol className="space-y-2">
                    {g.stages.map((key, i) => (
                      <li key={key} className="flex items-center gap-2 rounded-xl border border-ink-200 bg-ink-50/80 px-3 py-2.5">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-secondary-600 text-xs font-bold text-white">{i + 1}</span>
                        <span className="flex-1 font-bold text-ink-800 text-sm">{stageLabel(key, stageDefs.data)}</span>
                        <button type="button" title="Move up" disabled={i === 0} onClick={() => moveStage(i, -1)} className="p-1.5 rounded-lg text-ink-500 hover:bg-white hover:text-secondary-700 disabled:opacity-30">
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <button type="button" title="Move down" disabled={i === g.stages.length - 1} onClick={() => moveStage(i, 1)} className="p-1.5 rounded-lg text-ink-500 hover:bg-white hover:text-secondary-700 disabled:opacity-30">
                          <ArrowDown className="h-4 w-4" />
                        </button>
                        <button type="button" title="Remove" disabled={g.stages.length <= 1} onClick={() => setStages(g.stages.filter((s) => s !== key))} className="p-1.5 rounded-lg text-ink-500 hover:bg-danger-50 hover:text-danger-600 disabled:opacity-30">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                  </ol>
                  <p className="text-[11px] text-ink-500 mt-3 font-mono text-secondary-600 break-words">{g.stages.join(' → ')}</p>
                </div>
              </div>
            </div>

            {/* Additional info */}
            <div className={section}>
              <label className={labelCls}>Additional Information</label>
              <textarea value={g.additionalInfo} onChange={(e) => set('additionalInfo', e.target.value)} rows={3} maxLength={2000} placeholder="Enter additional information here.." className={inputCls} />
            </div>

            {error && <p className="text-sm text-danger-600 bg-danger-50 border border-danger-200 rounded-xl px-3 py-2">{error}</p>}

            <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 pt-3 sm:pt-4">
              <button type="submit" disabled={uploading > 0} className="flex-1 px-6 py-3 bg-primary-600 text-white rounded-xl font-bold text-sm sm:text-base hover:bg-primary-700 flex items-center justify-center gap-2 disabled:opacity-50 order-2 sm:order-1">
                <Save size={16} />
                {initial ? 'Update Garment' : 'Add Garment'}
              </button>
              <button type="button" onClick={onClose} className="w-full sm:w-auto px-6 py-3 bg-ink-200 text-ink-700 rounded-xl font-bold text-sm sm:text-base hover:bg-ink-300 flex items-center justify-center gap-2 order-1 sm:order-2">
                <X size={16} />
                Cancel
              </button>
            </div>
          </form>
        </div>
      </div>

      {saveTplOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-ink-900/60 backdrop-blur-sm" onMouseDown={() => setSaveTplOpen(false)}>
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl p-6" onMouseDown={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-ink-800 mb-2">Save as Template</h3>
            <p className="text-sm text-ink-500 mb-4">Save these measurements to the customer&apos;s size profiles for future orders</p>
            <label className={labelCls}>
              Template Name <span className="text-danger-500">*</span>
            </label>
            <input value={tplName} onChange={(e) => setTplName(e.target.value)} maxLength={120} placeholder="e.g., Father Shirt Size" className={`${inputCls} mb-4 bg-ink-50`} autoFocus />
            <div className="flex gap-3">
              <button type="button" onClick={saveProfile} disabled={savingTpl} className="flex-1 px-6 py-3 bg-secondary-600 hover:bg-secondary-700 text-white rounded-xl font-bold text-sm disabled:opacity-50">
                {savingTpl ? 'Saving...' : 'Save Template'}
              </button>
              <button type="button" onClick={() => setSaveTplOpen(false)} className="flex-1 px-6 py-3 bg-ink-200 hover:bg-ink-300 text-ink-700 rounded-xl font-bold text-sm">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const THEME = {
  indigo: { box: 'border-secondary-200 bg-secondary-50/40', icon: 'text-secondary-600 bg-secondary-100', btn: 'border-secondary-300 text-secondary-700 hover:bg-secondary-50' },
  green: { box: 'border-success-200 bg-success-50/40', icon: 'text-success-600 bg-success-100', btn: 'border-success-300 text-success-700 hover:bg-success-50' },
  orange: { box: 'border-warning-200 bg-warning-50/40', icon: 'text-warning-600 bg-warning-100', btn: 'border-warning-300 text-warning-700 hover:bg-warning-50' },
};

function ImageSection({
  title,
  subtitle,
  icon: Icon,
  theme,
  kind,
  images,
  onAdd,
  onRemove,
}: {
  title: string;
  subtitle: string;
  icon: typeof User;
  theme: keyof typeof THEME;
  kind: ImageKind;
  images: GarmentImage[];
  onAdd: (kind: ImageKind, files: FileList | null) => void;
  onRemove: (img: GarmentImage) => void;
}) {
  const t = THEME[theme];
  const list = images.filter((i) => i.kind === kind);
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className={`rounded-xl border p-3 mb-3 last:mb-0 ${t.box}`}>
      <div className="flex items-center justify-between gap-3 mb-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${t.icon}`}>
            <Icon size={16} />
          </span>
          <div className="min-w-0">
            <p className="font-bold text-ink-800 text-sm truncate">
              {title} <span className="text-xs text-ink-500 font-medium">({list.length})</span>
            </p>
            <p className="text-xs text-ink-500 truncate">{subtitle}</p>
          </div>
        </div>
        <button type="button" onClick={() => ref.current?.click()} className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border bg-white text-xs font-bold ${t.btn}`}>
          <Upload size={14} /> Upload
        </button>
        <input
          ref={ref}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          multiple
          className="hidden"
          onChange={(e) => {
            onAdd(kind, e.target.files);
            e.target.value = '';
          }}
        />
      </div>
      {list.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {list.map((img) => (
            <div key={img.key} className="relative w-16 h-16 rounded-lg overflow-hidden border border-ink-200 bg-white group">
              {img.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={img.url} alt={img.name ?? title} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-ink-300">
                  <ImageIcon size={20} />
                </div>
              )}
              <button type="button" onClick={() => onRemove(img)} className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-danger-600 text-white flex items-center justify-center opacity-90" aria-label="Remove image">
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
