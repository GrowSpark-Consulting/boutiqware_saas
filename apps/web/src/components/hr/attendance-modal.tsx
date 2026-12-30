'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CalendarCheck, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { isoDateInTz } from '@bw/domain';
import { ApiError, get, patch, post } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { useMe } from '@/lib/queries';
import { btnPrimary, btnSecondary, inp, lbl } from '@/lib/styles';
import { cn } from '@/lib/utils';
import { Modal } from '@/components/ui/modal';
import { FieldError } from '@/components/ui/field-error';
import { useRefreshStaff } from '@/components/staff/shared';
import { MARKS, type HrEmployee, type MarkStatus } from './shared';

export interface AttendanceRow {
  id: string | null; personId: string; personCode: string; personName: string; personType: string; typeLabel: string; date: string;
  status: MarkStatus | 'not_marked'; checkIn: string | null; checkOut: string | null; overtimeHours: number | string; remarks: string | null; source: string | null; isGhost: boolean;
}

/** Mark or correct one person's day: status, times, overtime and remarks. */
export function AttendanceModal({ row, personId, date, onClose }: { row?: AttendanceRow; personId?: string; date?: string; onClose: () => void }) {
  const { data: me } = useMe();
  const today = isoDateInTz(new Date(), me?.settings?.timezone ?? 'Asia/Kolkata');
  const refresh = useRefreshStaff();
  const existing = row && !row.isGhost && row.id ? row : null;
  const staff = useQuery({ queryKey: ['attendance', 'employees'], queryFn: () => get<HrEmployee[]>('/attendance/employees'), enabled: !row });
  const [pid, setPid] = useState(row?.personId ?? personId ?? '');
  const [d, setD] = useState(row?.date ?? date ?? today);
  const [status, setStatus] = useState<MarkStatus>(row && row.status !== 'not_marked' ? row.status : 'present');
  const [checkIn, setCheckIn] = useState(row?.checkIn ?? '');
  const [checkOut, setCheckOut] = useState(row?.checkOut ?? '');
  const [ot, setOt] = useState(row && Number(row.overtimeHours) ? String(Number(row.overtimeHours)) : '');
  const [remarks, setRemarks] = useState(row?.remarks ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => (existing ? patch(`/attendance/${existing.id}`, body) : post('/attendance', { personId: pid, ...body })),
    onSuccess: async () => { await refresh(); toast.success('Attendance saved'); onClose(); },
    onError: (e) => {
      if (e instanceof ApiError && typeof e.details.field === 'string') setErrors({ [e.details.field]: e.message });
      toast.error(errorMessage(e));
    },
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!pid) errs.personId = 'Choose a staff member';
    if (!d) errs.date = 'Choose a date';
    else if (d > today) errs.date = 'Attendance cannot be marked for a future date';
    if (checkIn && checkOut && checkOut <= checkIn) errs.checkOut = 'Check-out must be after check-in';
    if (ot.trim() && (!/^\d{1,2}(\.\d{1,2})?$/.test(ot.trim()) || Number(ot) > 24)) errs.overtimeHours = 'Hours between 0 and 24';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    save.mutate({ date: d, status, checkIn: checkIn || null, checkOut: checkOut || null, overtimeHours: ot.trim() ? Number(ot) : 0, remarks: remarks.trim() || null });
  };

  return (
    <Modal open onClose={onClose} size="lg" title={existing ? `Edit attendance · ${row!.personName}` : 'Mark attendance'} icon={<CalendarCheck size={20} className="text-primary-600" />}>
      <form noValidate onSubmit={submit} className="space-y-4 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="at-person" className={lbl}>Staff member <span className="text-danger-600">*</span></label>
            {row ? (
              <p className="rounded-lg border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm text-ink-800">{row.personName} <span className="text-ink-500">({row.personCode})</span></p>
            ) : (
              <select id="at-person" value={pid} onChange={(e) => setPid(e.target.value)} className={inp}>
                <option value="">{staff.isLoading ? 'Loading...' : 'Choose a staff member'}</option>
                {staff.data?.map((p) => <option key={p.personId} value={p.personId}>{p.personName} ({p.personCode}) · {p.typeLabel}</option>)}
              </select>
            )}
            <FieldError msg={errors.personId} />
          </div>
          <div>
            <label htmlFor="at-date" className={lbl}>Date <span className="text-danger-600">*</span></label>
            <input id="at-date" type="date" value={d} max={today} onChange={(e) => setD(e.target.value)} disabled={!!row?.isGhost} className={inp} />
            <FieldError msg={errors.date} />
          </div>
        </div>
        <div>
          <span className={lbl}>Status <span className="text-danger-600">*</span></span>
          <div role="radiogroup" aria-label="Status" className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {MARKS.map((m) => (
              <button key={m.id} type="button" role="radio" aria-checked={status === m.id} onClick={() => setStatus(m.id)}
                className={cn('rounded-lg border px-2 py-2 text-sm font-semibold transition', status === m.id ? m.on : 'border-ink-200 text-ink-600 hover:border-primary-300')}>
                {m.label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div><label htmlFor="at-in" className={lbl}>Check-in</label><input id="at-in" type="time" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} className={inp} /></div>
          <div><label htmlFor="at-out" className={lbl}>Check-out</label><input id="at-out" type="time" value={checkOut} onChange={(e) => setCheckOut(e.target.value)} className={inp} /><FieldError msg={errors.checkOut} /></div>
          <div><label htmlFor="at-ot" className={lbl}>Overtime (hrs)</label><input id="at-ot" inputMode="decimal" value={ot} onChange={(e) => setOt(e.target.value)} placeholder="0" className={inp} /><FieldError msg={errors.overtimeHours} /></div>
        </div>
        <div>
          <label htmlFor="at-remarks" className={lbl}>Remarks</label>
          <input id="at-remarks" value={remarks} maxLength={500} onChange={(e) => setRemarks(e.target.value)} placeholder="Any remarks" className={inp} />
        </div>
        <div className="flex justify-end gap-2 border-t border-ink-100 pt-4">
          <button type="button" onClick={onClose} className={btnSecondary}>Cancel</button>
          <button type="submit" disabled={save.isPending} className={btnPrimary}>{save.isPending && <Loader2 size={14} className="animate-spin" />} Save</button>
        </div>
      </form>
    </Modal>
  );
}
