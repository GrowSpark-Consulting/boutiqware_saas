'use client';

import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { toE164 } from '@bw/domain';
import { patch, post } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Modal } from '@/components/ui/modal';
import { Toggle } from '@/components/settings/ui';
import { SPECIALIZATIONS, inp, lbl, type Vendor } from './shared';

export function VendorModal({ vendor, onClose }: { vendor?: Vendor; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    name: vendor?.name ?? '',
    mobile: vendor?.mobile ?? '',
    specialization: vendor?.specialization ?? 'Stitching',
    address: vendor?.address ?? '',
    notes: vendor?.notes ?? '',
    isActive: vendor?.isActive ?? true,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => (vendor ? patch(`/vendors/${vendor.id}`, body) : post('/vendors', body)),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ['vendors'] }), qc.invalidateQueries({ queryKey: ['outsourcing'] })]);
      toast.success(vendor ? 'Vendor updated' : 'Vendor added');
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (f.name.trim().length < 2) err.name = 'Enter the vendor name.';
    if (!f.mobile.trim()) err.mobile = 'Enter a mobile number.';
    else if (!toE164(f.mobile)) err.mobile = 'Enter a valid mobile number.';
    setErrors(err);
    if (Object.keys(err).length) return;
    save.mutate({
      name: f.name.trim(),
      mobile: f.mobile.trim(),
      specialization: f.specialization || null,
      address: f.address.trim() || null,
      notes: f.notes.trim() || null,
      isActive: f.isActive,
    });
  };

  // Keep an older free-text specialization selectable.
  const specs = f.specialization && !(SPECIALIZATIONS as readonly string[]).includes(f.specialization) ? [f.specialization, ...SPECIALIZATIONS] : [...SPECIALIZATIONS];

  return (
    <Modal open onClose={onClose} title={vendor ? 'Edit Vendor' : 'Add Vendor'} icon={<Users size={20} />}>
      <form onSubmit={submit} noValidate className="p-4 sm:p-5 space-y-4">
        <div>
          <label className={lbl}>Vendor name *</label>
          <input className={cn(inp, errors.name ? 'border-danger-300 bg-danger-50' : 'border-ink-200')} value={f.name} onChange={set('name')} maxLength={120} autoFocus />
          {errors.name && <p className="text-danger-500 text-xs mt-1">{errors.name}</p>}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={lbl}>Mobile number *</label>
            <input className={cn(inp, errors.mobile ? 'border-danger-300 bg-danger-50' : 'border-ink-200')} value={f.mobile} onChange={set('mobile')} inputMode="tel" maxLength={20} />
            {errors.mobile && <p className="text-danger-500 text-xs mt-1">{errors.mobile}</p>}
          </div>
          <div>
            <label className={lbl}>Work specialization</label>
            <select className={cn(inp, 'border-ink-200')} value={f.specialization} onChange={set('specialization')}>
              {specs.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label className={lbl}>Address</label>
          <textarea className={cn(inp, 'border-ink-200')} rows={2} value={f.address} onChange={set('address')} maxLength={500} />
        </div>
        <div>
          <label className={lbl}>Notes</label>
          <textarea className={cn(inp, 'border-ink-200')} rows={2} value={f.notes} onChange={set('notes')} maxLength={500} placeholder="Rates, turnaround, anything worth remembering" />
        </div>
        <label className="flex items-center gap-3 text-sm font-bold text-ink-700">
          <Toggle checked={f.isActive} onChange={(v) => setF((p) => ({ ...p, isActive: v }))} label="Vendor active" />
          {f.isActive ? 'Active: can be chosen for new outsourcing' : 'Inactive: hidden when adding outsourcing'}
        </label>
        <div className="flex justify-end gap-3 pt-1">
          <button type="button" onClick={onClose} className="px-5 py-2.5 bg-white border-2 border-ink-200 hover:bg-ink-50 text-ink-700 rounded-xl font-semibold text-sm">Cancel</button>
          <button type="submit" disabled={save.isPending} className="px-6 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-xl font-semibold text-sm disabled:opacity-50">
            {save.isPending ? 'Saving...' : vendor ? 'Save Vendor' : 'Add Vendor'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
