'use client';

import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Ruler, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { del, patch, post } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Modal } from '@/components/ui/modal';
import { Toggle } from '@/components/settings/ui';
import { CATEGORY_ORDER, categoryTitle, groupByCategory, useSizeFields, type SizeField } from './types';

const inp = 'w-full px-3 py-2.5 bg-white border border-ink-200 rounded-xl focus:ring-2 focus:ring-primary-500 outline-none text-sm disabled:bg-ink-50';
const lbl = 'block text-[10px] font-bold uppercase text-ink-500 mb-1 tracking-wider';

/** Add, rename, switch off or delete the individual measurements (chest, waist, sleeve length...) templates are built from. */
export function FieldsManager({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useSizeFields();
  const [editing, setEditing] = useState<SizeField | null>(null);
  const blank = { displayName: '', category: 'upper', unit: 'in' };
  const [f, setF] = useState(blank);
  const [err, setErr] = useState<string | null>(null);

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['size-fields'] }), qc.invalidateQueries({ queryKey: ['size-templates'] })]);
  const reset = () => { setEditing(null); setF(blank); setErr(null); };

  const save = useMutation({
    mutationFn: () =>
      editing
        ? patch(`/size-fields/${editing.id}`, { displayName: f.displayName.trim(), category: f.category, unit: f.unit })
        : post('/size-fields', { name: f.displayName.trim(), displayName: f.displayName.trim(), category: f.category, unit: f.unit }),
    onSuccess: async () => {
      await refresh();
      toast.success(editing ? 'Measurement updated' : 'Measurement added');
      reset();
    },
    onError: (e) => setErr(errorMessage(e)),
  });
  const toggle = useMutation({
    mutationFn: (x: SizeField) => patch(`/size-fields/${x.id}/toggle`),
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (x: SizeField) => del(`/size-fields/${x.id}`),
    onSuccess: async () => { await refresh(); toast.success('Measurement deleted'); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (f.displayName.trim().length < 2) return setErr('Enter a name, for example "Sleeve Length".');
    setErr(null);
    save.mutate();
  };
  const edit = (x: SizeField) => { setEditing(x); setF({ displayName: x.displayName, category: x.category ?? 'other', unit: x.unit ?? 'in' }); setErr(null); };

  const groups = groupByCategory(q.data ?? []);
  return (
    <Modal open={open} onClose={onClose} title="Measurement Fields" icon={<Ruler size={20} />} size="lg">
      <div className="p-4 sm:p-5 space-y-5">
        <form onSubmit={submit} noValidate className="bg-ink-50 rounded-xl p-3 sm:p-4 border border-ink-100">
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_9rem_6rem_auto] gap-3 items-end">
            <div>
              <label className={lbl}>{editing ? 'Rename measurement' : 'New measurement'}</label>
              <input className={inp} value={f.displayName} onChange={(e) => setF({ ...f, displayName: e.target.value })} placeholder="e.g. Sleeve Length" maxLength={80} />
            </div>
            <div>
              <label className={lbl}>Group</label>
              <select className={inp} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
                {CATEGORY_ORDER.map((c) => <option key={c} value={c}>{categoryTitle(c)}</option>)}
              </select>
            </div>
            <div>
              <label className={lbl}>Unit</label>
              <select className={inp} value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })}>
                <option value="in">in</option>
                <option value="cm">cm</option>
              </select>
            </div>
            <div className="flex gap-2">
              <button type="submit" disabled={save.isPending} className="px-4 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-xl font-bold text-sm flex items-center gap-1.5 disabled:opacity-50">
                <Plus size={16} /> {editing ? 'Save' : 'Add'}
              </button>
              {editing && (
                <button type="button" onClick={reset} aria-label="Cancel editing" className="p-2.5 bg-white border border-ink-200 rounded-xl hover:bg-ink-50"><X size={16} /></button>
              )}
            </div>
          </div>
          {err && <p className="text-danger-500 text-xs mt-2">{err}</p>}
          {editing && <p className="text-xs text-ink-500 mt-2">The saved key stays <code className="font-mono">{editing.name}</code> so existing customer measurements keep working.</p>}
        </form>

        {q.isLoading ? (
          <div className="h-40 rounded-xl bg-ink-100 animate-pulse" />
        ) : groups.length === 0 ? (
          <p className="text-sm text-ink-500 text-center py-8">No measurements yet. Add the first one above.</p>
        ) : (
          groups.map(([cat, list]) => (
            <section key={cat}>
              <h3 className="text-xs font-semibold text-ink-500 mb-2">{categoryTitle(cat)} <span className="text-ink-300">· {list.length}</span></h3>
              <ul className="divide-y divide-ink-100 border border-ink-100 rounded-xl overflow-hidden">
                {list.map((x) => (
                  <li key={x.id} className={cn('flex items-center gap-3 px-3 py-2.5 bg-white', !x.isActive && 'bg-ink-50')}>
                    <div className="min-w-0 flex-1">
                      <p className={cn('text-sm font-bold truncate', x.isActive ? 'text-ink-800' : 'text-ink-500')}>{x.displayName}</p>
                      <p className="text-[11px] text-ink-500">{x.unit ?? 'in'} · key <span className="font-mono">{x.name}</span></p>
                    </div>
                    <Toggle checked={x.isActive} disabled={toggle.isPending} onChange={() => toggle.mutate(x)} label={`${x.displayName} active`} />
                    <button onClick={() => edit(x)} aria-label={`Edit ${x.displayName}`} className="p-2 rounded-lg bg-ink-100 hover:bg-ink-200 text-ink-600"><Pencil size={14} /></button>
                    <button
                      onClick={() => window.confirm(`Delete "${x.displayName}"? It can only be deleted if no template uses it.`) && remove.mutate(x)}
                      aria-label={`Delete ${x.displayName}`}
                      className="p-2 rounded-lg bg-danger-50 hover:bg-danger-100 text-danger-600"
                    >
                      <Trash2 size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
        <p className="text-xs text-ink-500">Switching a measurement off hides it from new templates and orders; existing templates and saved sizes keep it.</p>
      </div>
    </Modal>
  );
}
