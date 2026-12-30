'use client';

import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin, Pencil, Phone, Plus, Star, Store } from 'lucide-react';
import toast from 'react-hot-toast';
import { get, patch, post } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { qk } from '@/lib/queries';
import { Modal } from '@/components/ui/modal';
import { Badge, Card, Field, SaveButton, Toggle, inputCls } from './ui';

interface BranchRow {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  isDefault: boolean;
  isActive: boolean;
  maxOrdersPerDay: number | null;
  openOrders: number;
}

interface FormState {
  name: string;
  address: string;
  phone: string;
  maxOrdersPerDay: string;
  isDefault: boolean;
}

const EMPTY: FormState = { name: '', address: '', phone: '', maxOrdersPerDay: '10', isDefault: false };

export function BranchesTab() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['branches'], queryFn: () => get<BranchRow[]>('/branches') });
  const [editing, setEditing] = useState<BranchRow | 'new' | null>(null);

  const refresh = async () => {
    await Promise.all([qc.invalidateQueries({ queryKey: ['branches'] }), qc.invalidateQueries({ queryKey: qk.me })]);
  };
  const toggle = useMutation({
    mutationFn: (b: BranchRow) => patch(`/branches/${b.id}`, { isActive: !b.isActive }),
    onSuccess: async (_d, b) => {
      await refresh();
      toast.success(b.isActive ? `${b.name} turned off` : `${b.name} turned on`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const rows = q.data ?? [];
  return (
    <>
      <Card
        title="Branches"
        icon={<Store size={20} />}
        hint="Orders, staff and stock can be kept per branch. The daily order limit drives the red 'busy' days on the delivery date calendar."
      >
        <div className="flex justify-end mb-4">
          <button onClick={() => setEditing('new')} className="px-4 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-xl font-bold text-sm flex items-center gap-2">
            <Plus size={16} /> Add Branch
          </button>
        </div>
        {q.isLoading ? (
          <div className="space-y-3">
            {[0, 1].map((i) => (
              <div key={i} className="h-24 rounded-xl bg-ink-100 animate-pulse" />
            ))}
          </div>
        ) : q.isError ? (
          <p className="text-sm text-danger-600">{errorMessage(q.error)}</p>
        ) : (
          <ul className="space-y-3">
            {rows.map((b) => (
              <li key={b.id} className={`border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-3 ${b.isActive ? 'border-ink-200' : 'border-ink-200 bg-ink-50 opacity-75'}`}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold text-ink-800 truncate">{b.name}</h3>
                    {b.isDefault && <Badge tone="blue">Default</Badge>}
                    {!b.isActive && <Badge tone="slate">Off</Badge>}
                  </div>
                  <div className="mt-1 text-sm text-ink-500 flex flex-wrap gap-x-4 gap-y-1">
                    {b.address && (
                      <span className="flex items-center gap-1"><MapPin size={13} /> {b.address}</span>
                    )}
                    {b.phone && (
                      <span className="flex items-center gap-1"><Phone size={13} /> {b.phone}</span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-ink-500">
                    {b.openOrders} open order{b.openOrders === 1 ? '' : 's'} · up to {b.maxOrdersPerDay ?? 'unlimited'} orders per delivery day
                  </p>
                </div>
                <div className="flex items-center gap-3 sm:gap-4">
                  <label className="flex items-center gap-2 text-xs font-bold text-ink-500">
                    Active
                    <Toggle checked={b.isActive} disabled={toggle.isPending || b.isDefault} onChange={() => toggle.mutate(b)} label={`${b.name} active`} />
                  </label>
                  <button onClick={() => setEditing(b)} className="p-2.5 bg-ink-100 hover:bg-ink-200 rounded-xl text-ink-600" title="Edit branch" aria-label={`Edit ${b.name}`}>
                    <Pencil size={16} />
                  </button>
                </div>
              </li>
            ))}
            {rows.length === 0 && <li className="text-sm text-ink-500 text-center py-6">No branches yet.</li>}
          </ul>
        )}
      </Card>
      {editing && <BranchModal branch={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={refresh} />}
    </>
  );
}

function BranchModal({ branch, onClose, onSaved }: { branch: BranchRow | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const [f, setF] = useState<FormState>(
    branch
      ? { name: branch.name, address: branch.address ?? '', phone: branch.phone ?? '', maxOrdersPerDay: branch.maxOrdersPerDay == null ? '' : String(branch.maxOrdersPerDay), isDefault: branch.isDefault }
      : EMPTY,
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => (branch ? patch(`/branches/${branch.id}`, body) : post('/branches', body)),
    onSuccess: async () => {
      await onSaved();
      toast.success(branch ? 'Branch updated' : 'Branch added');
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (f.name.trim().length < 2) err.name = 'Enter the branch name.';
    const max = f.maxOrdersPerDay.trim() === '' ? null : Number(f.maxOrdersPerDay);
    if (max !== null && (!Number.isInteger(max) || max < 1 || max > 1000)) err.max = 'Enter a whole number from 1 to 1000.';
    setErrors(err);
    if (Object.keys(err).length) return;
    save.mutate({ name: f.name.trim(), address: f.address.trim() || null, phone: f.phone.trim() || null, maxOrdersPerDay: max, isDefault: f.isDefault });
  };

  return (
    <Modal open onClose={onClose} title={branch ? 'Edit Branch' : 'Add Branch'} icon={<Store size={20} />}>
      <form onSubmit={submit} noValidate className="p-5 space-y-4">
        <Field label="Branch name *" error={errors.name}>
          <input className={inputCls(errors.name)} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={120} autoFocus />
        </Field>
        <Field label="Address">
          <textarea className={inputCls()} rows={2} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} maxLength={500} />
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Phone">
            <input className={inputCls()} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} inputMode="tel" maxLength={20} />
          </Field>
          <Field label="Max orders / delivery day" error={errors.max} hint="Leave empty for no limit.">
            <input className={inputCls(errors.max)} value={f.maxOrdersPerDay} onChange={(e) => setF({ ...f, maxOrdersPerDay: e.target.value })} inputMode="numeric" />
          </Field>
        </div>
        <label className="flex items-center gap-3 text-sm font-bold text-ink-700">
          <Toggle checked={f.isDefault} disabled={branch?.isDefault} onChange={(v) => setF({ ...f, isDefault: v })} label="Default branch" />
          <span className="flex items-center gap-1"><Star size={14} className="text-warning-500" /> Make this the default branch</span>
        </label>
        <div className="flex justify-end gap-3 pt-2">
          <button type="button" onClick={onClose} className="px-5 py-3 bg-white border-2 border-ink-200 hover:bg-ink-50 text-ink-700 rounded-xl font-semibold text-sm">
            Cancel
          </button>
          <SaveButton busy={save.isPending} label={branch ? 'Save Branch' : 'Add Branch'} />
        </div>
      </form>
    </Modal>
  );
}
