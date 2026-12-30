'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Ruler, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { patch, post } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Modal } from '@/components/ui/modal';
import { CustomerPicker, type PickedCustomer } from '@/components/orders/customer-picker';
import { MEASURE_RE, byFieldOrder, categoryTitle, groupByCategory, useAllTemplates, useSizeFields, type SizeProfile } from './types';

const inp = 'w-full px-3 py-2.5 bg-white border rounded-xl focus:ring-2 focus:ring-primary-500 outline-none text-sm';
const lbl = 'block text-[10px] sm:text-xs font-bold uppercase text-ink-500 mb-1 tracking-wider';

interface Props {
  /** Existing profile to edit; omit to create. */
  profile?: SizeProfile;
  /** The customer this profile is for. When missing (creating from the all-customers list) one is picked inside. */
  customer?: PickedCustomer | null;
  onClose: () => void;
  onSaved: () => void;
}

/** Create or edit a customer's measurement profile. Edits that change the numbers save a new version. */
export function ProfileModal({ profile, customer: fixedCustomer, onClose, onSaved }: Props) {
  const router = useRouter();
  const qc = useQueryClient();
  const fields = useSizeFields();
  const templates = useAllTemplates();
  const [customer, setCustomer] = useState<PickedCustomer | null>(fixedCustomer ?? null);
  const [name, setName] = useState(profile?.name ?? '');
  const [garmentType, setGarmentType] = useState(profile?.garmentType ?? '');
  const [templateId, setTemplateId] = useState(profile?.templateId ?? '');
  const [notes, setNotes] = useState(profile?.notes ?? '');
  const [reason, setReason] = useState('');
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(profile?.measurements ?? {}).map(([k, v]) => [k, String(v)])),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  const all = fields.data ?? [];
  const byName = useMemo(() => new Map(all.map((f) => [f.name, f])), [all]);
  const template = templates.data?.find((t) => t.id === templateId);
  const keys = byFieldOrder(Object.keys(values), fields.data);
  // Measurements that can still be added: active fields not yet in the profile.
  const addable = all.filter((f) => f.isActive && !(f.name in values));

  const chooseTemplate = (id: string) => {
    setTemplateId(id);
    const t = templates.data?.find((x) => x.id === id);
    if (!t) return;
    if (!garmentType && t.garmentType) setGarmentType(t.garmentType);
    // Bring in the template's measurements without losing numbers already typed.
    setValues((v) => ({ ...Object.fromEntries(t.fields.map((f) => [f.name, ''])), ...v }));
  };
  const add = (key: string) => setValues((v) => ({ ...v, [key]: '' }));
  const drop = (key: string) => setValues((v) => { const n = { ...v }; delete n[key]; return n; });

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => (profile ? patch(`/size-profiles/${profile.id}`, body) : post(`/customers/${customer!.id}/size-profiles`, body)),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['size-profiles'] }),
        qc.invalidateQueries({ queryKey: ['customers'] }),
      ]);
      toast.success(profile ? 'Measurement profile updated' : 'Measurement profile saved');
      onSaved();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (!profile && !customer) err.customer = 'Choose the customer.';
    if (!name.trim()) err.name = 'Give this profile a name, e.g. "Regular blouse".';
    if (!garmentType.trim()) err.garmentType = 'Enter the garment type.';
    const filled = Object.entries(values).filter(([, v]) => v.trim() !== '');
    if (filled.length === 0) err.measurements = 'Enter at least one measurement.';
    for (const [k, v] of filled) if (!MEASURE_RE.test(v.trim())) err[`m:${k}`] = 'Use a number such as 14, 14.5 or 14 1/2';
    setErrors(err);
    if (Object.keys(err).length) return;
    const measurements = Object.fromEntries(filled.map(([k, v]) => [k, v.trim().replace(',', '.')]));
    save.mutate({
      name: name.trim(),
      garmentType: garmentType.trim(),
      templateId: templateId || null,
      measurements,
      notes: notes.trim() || null,
      ...(profile && reason.trim() ? { reason: reason.trim() } : {}),
    });
  };

  const garmentOptions = [...new Set([...(templates.data ?? []).map((t) => t.garmentType).filter(Boolean) as string[], 'Blouse', 'Kurti', 'Chudidar', 'Lehenga'])];
  const addGroups = groupByCategory(addable);

  return (
    <Modal open onClose={onClose} title={profile ? 'Edit Measurement Profile' : 'New Measurement Profile'} icon={<Ruler size={20} />} size="lg">
      <form onSubmit={submit} noValidate className="p-4 sm:p-5 space-y-5">
        <div>
          <label className={lbl}>Customer *</label>
          {profile || fixedCustomer ? (
            <p className="px-3 py-2.5 bg-ink-50 rounded-xl text-sm font-bold text-ink-700">
              {(fixedCustomer ?? customer)?.name ?? 'Customer'} {(fixedCustomer ?? customer)?.code && <span className="text-ink-500 font-medium">· {(fixedCustomer ?? customer)?.code}</span>}
            </p>
          ) : (
            <CustomerPicker value={customer} onChange={setCustomer} onCreateNew={() => router.push('/app/customers/new')} />
          )}
          {errors.customer && <p className="text-danger-500 text-xs mt-1">{errors.customer}</p>}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={lbl}>Profile name *</label>
            <input className={cn(inp, errors.name ? 'border-danger-300 bg-danger-50' : 'border-ink-200')} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. Regular blouse" />
            {errors.name && <p className="text-danger-500 text-xs mt-1">{errors.name}</p>}
          </div>
          <div>
            <label className={lbl}>Garment type *</label>
            <input className={cn(inp, errors.garmentType ? 'border-danger-300 bg-danger-50' : 'border-ink-200')} value={garmentType} onChange={(e) => setGarmentType(e.target.value)} list="garment-types" maxLength={80} placeholder="e.g. Blouse" />
            <datalist id="garment-types">{garmentOptions.map((g) => <option key={g} value={g} />)}</datalist>
            {errors.garmentType && <p className="text-danger-500 text-xs mt-1">{errors.garmentType}</p>}
          </div>
          <div className="sm:col-span-2">
            <label className={lbl}>Start from a template (optional)</label>
            <select className={cn(inp, 'border-ink-200')} value={templateId} onChange={(e) => chooseTemplate(e.target.value)}>
              <option value="">No template</option>
              {(templates.data ?? []).filter((t) => t.isActive || t.id === templateId).map((t) => (
                <option key={t.id} value={t.id}>{t.name}{t.fields.length ? ` (${t.fields.length} measurements)` : ''}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <label className={cn(lbl, 'mb-0')}>Measurements *</label>
            <span className="text-xs text-ink-500">{keys.filter((k) => values[k]?.trim()).length} filled</span>
          </div>
          {keys.length === 0 ? (
            <p className="text-sm text-ink-500 italic bg-ink-50 rounded-xl p-3">Pick a template above, or add measurements below.</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {keys.map((k) => {
                const f = byName.get(k);
                const req = template?.fields.find((x) => x.name === k)?.required;
                const err = errors[`m:${k}`];
                return (
                  <div key={k} className="bg-ink-50 rounded-xl p-2.5 border border-ink-100">
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className="text-[11px] font-bold text-ink-600 truncate" title={f?.displayName ?? k}>{f?.displayName ?? k.replace(/_/g, ' ')}{req && <span className="text-danger-500"> *</span>}</span>
                      <button type="button" onClick={() => drop(k)} aria-label={`Remove ${f?.displayName ?? k}`} className="text-ink-300 hover:text-danger-500"><X size={13} /></button>
                    </div>
                    <div className="relative">
                      <input className={cn(inp, 'pr-9 py-2', err ? 'border-danger-300 bg-danger-50' : 'border-ink-200')} value={values[k]} onChange={(e) => setValues((v) => ({ ...v, [k]: e.target.value }))} inputMode="decimal" aria-label={f?.displayName ?? k} />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-ink-500">{f?.unit ?? 'in'}</span>
                    </div>
                    {err && <p className="text-danger-500 text-[10px] mt-1">{err}</p>}
                  </div>
                );
              })}
            </div>
          )}
          {errors.measurements && <p className="text-danger-500 text-xs mt-2">{errors.measurements}</p>}

          {addable.length > 0 && (
            <details className="mt-3 group">
              <summary className="cursor-pointer text-sm font-bold text-primary-600 hover:text-primary-800 flex items-center gap-1 list-none"><Plus size={15} /> Add another measurement</summary>
              <div className="mt-2 space-y-3 bg-ink-50 rounded-xl p-3">
                {addGroups.map(([cat, list]) => (
                  <div key={cat}>
                    <p className="text-[10px] font-semibold text-ink-500 mb-1.5">{categoryTitle(cat)}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {list.map((f) => (
                        <button key={f.id} type="button" onClick={() => add(f.name)} className="px-2.5 py-1 rounded-lg bg-white border border-ink-200 hover:border-primary-400 hover:text-primary-700 text-xs font-bold text-ink-600">
                          + {f.displayName}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>

        <div>
          <label className={lbl}>Notes</label>
          <textarea className={cn(inp, 'border-ink-200')} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} placeholder="e.g. prefers a looser fit at the shoulders" />
        </div>
        {profile && (
          <div>
            <label className={lbl}>Reason for change (saved in the history)</label>
            <input className={cn(inp, 'border-ink-200')} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder="e.g. gained weight, re-measured" />
          </div>
        )}

        <div className="sticky bottom-0 z-10 -mx-4 sm:-mx-5 -mb-4 sm:-mb-5 px-4 sm:px-5 py-3 bg-white border-t border-ink-100 flex justify-end gap-3">
          <button type="button" onClick={onClose} className="px-5 py-2.5 bg-white border-2 border-ink-200 hover:bg-ink-50 text-ink-700 rounded-xl font-semibold text-sm">Cancel</button>
          <button type="submit" disabled={save.isPending} className="px-6 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-xl font-semibold text-sm disabled:opacity-50">
            {save.isPending ? 'Saving...' : profile ? 'Save Changes' : 'Save Profile'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
