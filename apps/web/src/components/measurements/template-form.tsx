'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, Loader2, Save, Settings2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { patch, post } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Toggle } from '@/components/settings/ui';
import { FieldsManager } from './fields-manager';
import { CATEGORY_HINT, categoryTitle, groupByCategory, useSizeFields, type SizeTemplate } from './types';

const inp = 'w-full px-3 sm:px-4 py-3 bg-ink-50 border rounded-lg sm:rounded-xl focus:ring-2 sm:focus:ring-4 focus:ring-primary-500/10 focus:border-primary-500 outline-none transition-all font-medium text-sm sm:text-base';
const lbl = 'block text-[10px] sm:text-xs font-bold uppercase text-ink-500 mb-1 sm:mb-2 tracking-wider';

/** Create or edit a measurement template: name, garment type, notes and which measurements it asks for. */
export function TemplateForm({ initial }: { initial?: SizeTemplate }) {
  const router = useRouter();
  const qc = useQueryClient();
  const fields = useSizeFields();
  const [manage, setManage] = useState(false);
  const [name, setName] = useState(initial?.name ?? '');
  const [garmentType, setGarmentType] = useState(initial?.garmentType ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [isActive, setIsActive] = useState(initial?.isActive ?? true);
  // fieldId -> required flag, for the measurements that are ticked
  const [picked, setPicked] = useState<Record<string, boolean>>(() => Object.fromEntries((initial?.fields ?? []).map((f) => [f.fieldId, f.required])));
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Active measurements, plus any switched-off ones this template already uses (so they are not silently dropped).
  const available = useMemo(() => (fields.data ?? []).filter((f) => f.isActive || f.id in picked), [fields.data, picked]);
  const groups = groupByCategory(available);
  const count = Object.keys(picked).length;

  const toggle = (id: string) =>
    setPicked((p) => {
      const n = { ...p };
      if (id in n) delete n[id];
      else n[id] = false;
      return n;
    });
  const toggleGroup = (ids: string[]) =>
    setPicked((p) => {
      const n = { ...p };
      const all = ids.every((i) => i in n);
      for (const i of ids) {
        if (all) delete n[i];
        else if (!(i in n)) n[i] = false;
      }
      return n;
    });

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => (initial ? patch<SizeTemplate>(`/size-templates/${initial.id}`, body) : post<SizeTemplate>('/size-templates', body)),
    onSuccess: async (t) => {
      await qc.invalidateQueries({ queryKey: ['size-templates'] });
      toast.success(initial ? 'Template updated' : 'Template created');
      router.push(`/app/measurements/${t.id}`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (name.trim().length < 2) err.name = 'Enter a template name, e.g. "Women\'s Blouse".';
    if (count === 0) err.fields = 'Tick at least one measurement.';
    setErrors(err);
    if (Object.keys(err).length) return;
    // Keep the master order of the measurements list.
    const ordered = (fields.data ?? []).filter((f) => f.id in picked);
    save.mutate({
      name: name.trim(),
      garmentType: garmentType.trim() || null,
      description: description.trim() || null,
      ...(initial ? { isActive } : {}),
      fields: ordered.map((f, i) => ({ fieldId: f.id, required: !!picked[f.id], sort: i })),
    });
  };

  return (
    <>
    <form onSubmit={submit} noValidate className="space-y-6">
      <section className="bg-white rounded-2xl shadow-sm border border-ink-100 p-4 sm:p-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
          <div>
            <label className={lbl}>Template name *</label>
            <input className={cn(inp, errors.name ? 'border-danger-300 bg-danger-50' : 'border-ink-200')} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. Men's Formal Shirt, Women's Blouse" />
            {errors.name && <p className="text-danger-500 text-xs mt-1">{errors.name}</p>}
          </div>
          <div>
            <label className={lbl}>Garment type</label>
            <input className={cn(inp, 'border-ink-200')} value={garmentType} onChange={(e) => setGarmentType(e.target.value)} maxLength={80} placeholder="e.g. Blouse" />
          </div>
          <div className="sm:col-span-2">
            <label className={lbl}>Description</label>
            <textarea className={cn(inp, 'border-ink-200')} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} placeholder="Notes about when to use this template" />
          </div>
          {initial && (
            <label className="flex items-center gap-3 text-sm font-bold text-ink-700 sm:col-span-2">
              <Toggle checked={isActive} onChange={setIsActive} label="Template active" />
              {isActive ? 'Active: shown when taking measurements for an order' : 'Inactive: hidden from the order form'}
            </label>
          )}
        </div>
      </section>

      <section className="bg-white rounded-2xl shadow-sm border border-ink-100 overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-ink-100 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-ink-800 tracking-tight">Select measurements</h2>
            <p className="text-xs sm:text-sm text-ink-500">Choose what this garment needs. Mark the ones that must always be filled in.</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold bg-primary-50 text-primary-700 px-3 py-1.5 rounded-full">{count} selected</span>
            <button type="button" onClick={() => setManage(true)} className="px-3 py-2 bg-ink-100 hover:bg-ink-200 rounded-xl text-sm font-bold text-ink-700 flex items-center gap-1.5">
              <Settings2 size={15} /> Manage fields
            </button>
          </div>
        </div>
        <div className="p-4 sm:p-6 space-y-6">
          {fields.isLoading ? (
            <div className="h-40 rounded-xl bg-ink-100 animate-pulse" />
          ) : groups.length === 0 ? (
            <p className="text-sm text-ink-500 text-center py-6">No measurement fields yet. Use “Manage fields” to add some.</p>
          ) : (
            groups.map(([cat, list]) => {
              const ids = list.map((f) => f.id);
              const all = ids.every((i) => i in picked);
              return (
                <div key={cat}>
                  <div className="flex items-center justify-between mb-2">
                    <div>
                      <h3 className="text-sm font-bold text-ink-800">{categoryTitle(cat)}</h3>
                      {CATEGORY_HINT[cat] && <p className="text-xs text-ink-500">{CATEGORY_HINT[cat]}</p>}
                    </div>
                    <button type="button" onClick={() => toggleGroup(ids)} className="text-xs font-bold text-primary-600 hover:text-primary-800">{all ? 'Clear group' : 'Select all'}</button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {list.map((f) => {
                      const on = f.id in picked;
                      return (
                        <div key={f.id} className={cn('rounded-xl border-2 p-3 transition-all', on ? 'border-primary-500 bg-primary-50/60' : 'border-ink-100 bg-white hover:border-ink-200', !f.isActive && 'opacity-70')}>
                          <button type="button" onClick={() => toggle(f.id)} aria-pressed={on} className="w-full flex items-center gap-3 text-left">
                            <span className={cn('w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0', on ? 'bg-primary-600 border-primary-600 text-white' : 'border-ink-300')}>
                              {on && <Check size={13} strokeWidth={3} />}
                            </span>
                            <span className="min-w-0">
                              <span className="block text-sm font-bold text-ink-800 truncate">{f.displayName}</span>
                              <span className="block text-[11px] text-ink-500">{f.unit ?? 'in'}{!f.isActive && ' · switched off'}</span>
                            </span>
                          </button>
                          {on && (
                            <label className="mt-2 pl-8 flex items-center gap-2 text-xs font-bold text-ink-500 cursor-pointer">
                              <input type="checkbox" checked={!!picked[f.id]} onChange={(e) => setPicked((p) => ({ ...p, [f.id]: e.target.checked }))} className="accent-primary-600" />
                              Required
                            </label>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
          {errors.fields && <p className="text-danger-500 text-sm">{errors.fields}</p>}
        </div>
      </section>

      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3">
        <button type="button" onClick={() => router.push(initial ? `/app/measurements/${initial.id}` : '/app/measurements')} className="px-6 py-3 bg-white border-2 border-ink-200 hover:bg-ink-50 text-ink-700 rounded-xl font-semibold text-sm">
          Cancel
        </button>
        <button type="submit" disabled={save.isPending} className="px-6 py-3 bg-primary-600 hover:bg-primary-700 text-white rounded-xl font-semibold shadow-lg disabled:opacity-50 flex items-center justify-center gap-2 text-sm">
          {save.isPending ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
          {save.isPending ? 'Saving...' : initial ? 'Save Template' : 'Create Template'}
        </button>
      </div>
    </form>
    {/* Outside the form: the manager has its own form, and a nested submit would save the template. */}
    <FieldsManager open={manage} onClose={() => setManage(false)} />
    </>
  );
}
