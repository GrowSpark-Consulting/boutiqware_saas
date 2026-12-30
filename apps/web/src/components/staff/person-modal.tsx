'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Loader2, UserPlus, UserCog } from 'lucide-react';
import toast from 'react-hot-toast';
import { isoDateInTz, type StaffType } from '@bw/domain';
import { ApiError, patch, post } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { useMe } from '@/lib/queries';
import { btnPrimary, btnSecondary, inp, lbl, paiseInput, toPaise } from '@/lib/styles';
import { Modal } from '@/components/ui/modal';
import { FieldError } from '@/components/ui/field-error';
import { STAFF_TYPES, typeLabel, useRefreshStaff, type Person } from './shared';

/** Add or edit a staff member. The type (and the code made from it) is fixed once created. */
export function PersonModal({ person, defaultType, onClose, onSaved }: { person?: Person; defaultType?: StaffType; onClose: () => void; onSaved?: (p: Person) => void }) {
  const editing = !!person;
  const { data: me } = useMe();
  const today = isoDateInTz(new Date(), me?.settings?.timezone ?? 'Asia/Kolkata');
  const refresh = useRefreshStaff();
  const [f, setF] = useState({
    type: (person?.type ?? defaultType ?? 'tailor') as StaffType,
    name: person?.name ?? '',
    phone: person?.phone ?? '',
    email: person?.email ?? '',
    address: person?.address ?? '',
    specialization: person?.specialization ?? '',
    experienceYears: person?.experienceYears != null ? String(person.experienceYears) : '',
    joiningDate: person?.joiningDate ?? '',
    salary: person ? paiseInput(Number(person.basicSalaryPaise)) : '',
    notes: person?.notes ?? '',
    isActive: person?.isActive ?? true,
    isAvailable: person?.isAvailable ?? true,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => (person ? patch<Person>(`/people/${person.id}`, body) : post<Person>('/people', body)),
    onSuccess: async (p) => {
      await refresh();
      toast.success(editing ? 'Staff member updated' : `${p.name} added as ${p.code}`);
      onSaved?.(p);
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError && typeof e.details.field === 'string') setErrors({ [e.details.field]: e.message });
      toast.error(errorMessage(e));
    },
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const phone = f.phone.replace(/[\s-]/g, '').replace(/^\+?91(?=\d{10}$)/, '');
    if (f.name.trim().length < 2) errs.name = 'Name must be at least 2 letters';
    if (phone && !/^\d{10}$/.test(phone)) errs.phone = 'Enter a 10-digit mobile number';
    if (f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) errs.email = 'Enter a valid email';
    const exp = f.experienceYears.trim();
    if (exp && (!/^\d{1,2}(\.\d)?$/.test(exp) || Number(exp) > 80)) errs.experienceYears = 'Years between 0 and 80';
    if (f.joiningDate && f.joiningDate > today) errs.joiningDate = 'Joining date cannot be in the future';
    const salary = f.salary.trim() ? toPaise(f.salary) : 0;
    if (salary === null) errs.salary = 'Enter an amount like 15000 or 15000.50';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const body: Record<string, unknown> = {
      name: f.name.trim(),
      phone: phone || null,
      email: f.email.trim() || '',
      address: f.address.trim() || null,
      specialization: f.specialization.trim() || null,
      experienceYears: exp ? Number(exp) : null,
      joiningDate: f.joiningDate || '',
      basicSalaryPaise: salary,
      notes: f.notes.trim() || null,
      isActive: f.isActive,
      isAvailable: f.isAvailable,
    };
    if (!editing) body.type = f.type;
    save.mutate(body);
  };

  return (
    <Modal open onClose={onClose} size="lg" title={editing ? `Edit ${person!.name}` : 'Add staff member'} icon={editing ? <UserCog size={20} className="text-primary-600" /> : <UserPlus size={20} className="text-primary-600" />}>
      <form noValidate onSubmit={submit} className="space-y-4 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="ps-type" className={lbl}>Role <span className="text-danger-600">*</span></label>
            <select id="ps-type" value={f.type} onChange={set('type')} disabled={editing} className={inp}>
              {STAFF_TYPES.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}
            </select>
            {editing ? <p className="mt-1 text-[11px] text-ink-500">Code {person!.code} · the role cannot change</p> : <p className="mt-1 text-[11px] text-ink-500">A staff code is made automatically.</p>}
          </div>
          <div>
            <label htmlFor="ps-name" className={lbl}>Full name <span className="text-danger-600">*</span></label>
            <input id="ps-name" value={f.name} onChange={set('name')} maxLength={120} placeholder="e.g. Lakshmi R" className={inp} />
            <FieldError msg={errors.name} />
          </div>
          <div>
            <label htmlFor="ps-phone" className={lbl}>Mobile number</label>
            <input id="ps-phone" inputMode="tel" value={f.phone} onChange={set('phone')} placeholder="9876543210" className={inp} />
            <FieldError msg={errors.phone} />
          </div>
          <div>
            <label htmlFor="ps-email" className={lbl}>Email</label>
            <input id="ps-email" type="email" value={f.email} onChange={set('email')} placeholder="name@example.com" className={inp} />
            <FieldError msg={errors.email} />
          </div>
          <div>
            <label htmlFor="ps-spec" className={lbl}>Specialization</label>
            <input id="ps-spec" value={f.specialization} onChange={set('specialization')} maxLength={200} placeholder="e.g. Blouses, Lehengas" className={inp} />
          </div>
          <div>
            <label htmlFor="ps-exp" className={lbl}>Experience (years)</label>
            <input id="ps-exp" inputMode="decimal" value={f.experienceYears} onChange={set('experienceYears')} placeholder="e.g. 5" className={inp} />
            <FieldError msg={errors.experienceYears} />
          </div>
          <div>
            <label htmlFor="ps-join" className={lbl}>Joining date</label>
            <input id="ps-join" type="date" value={f.joiningDate} max={today} onChange={set('joiningDate')} className={inp} />
            <FieldError msg={errors.joiningDate} />
          </div>
          <div>
            <label htmlFor="ps-salary" className={lbl}>Basic monthly salary (₹)</label>
            <input id="ps-salary" inputMode="decimal" value={f.salary} onChange={set('salary')} placeholder="e.g. 15000" className={inp} />
            <FieldError msg={errors.salary} />
          </div>
        </div>
        <div>
          <label htmlFor="ps-address" className={lbl}>Address</label>
          <input id="ps-address" value={f.address} onChange={set('address')} maxLength={500} placeholder="Street, area, city" className={inp} />
        </div>
        <div>
          <label htmlFor="ps-notes" className={lbl}>Notes</label>
          <textarea id="ps-notes" rows={2} value={f.notes} onChange={set('notes')} maxLength={500} className={inp} />
        </div>
        <div className="flex flex-wrap gap-4">
          <label className="inline-flex items-center gap-2 text-sm text-ink-700"><input type="checkbox" checked={f.isActive} onChange={(e) => setF((x) => ({ ...x, isActive: e.target.checked }))} className="h-4 w-4 accent-primary-700" /> Active (works here)</label>
          <label className="inline-flex items-center gap-2 text-sm text-ink-700"><input type="checkbox" checked={f.isAvailable} onChange={(e) => setF((x) => ({ ...x, isAvailable: e.target.checked }))} className="h-4 w-4 accent-primary-700" /> Available for new work</label>
        </div>
        <div className="flex justify-end gap-2 border-t border-ink-100 pt-4">
          <button type="button" onClick={onClose} className={btnSecondary}>Cancel</button>
          <button type="submit" disabled={save.isPending} className={btnPrimary}>{save.isPending && <Loader2 size={14} className="animate-spin" />} {editing ? 'Save changes' : 'Add staff member'}</button>
        </div>
      </form>
    </Modal>
  );
}
