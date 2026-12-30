'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CalendarPlus, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { isoDateInTz } from '@bw/domain';
import { ApiError, get, post } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { useMe } from '@/lib/queries';
import { btnPrimary, btnSecondary, inp, lbl } from '@/lib/styles';
import { cn } from '@/lib/utils';
import { Modal } from '@/components/ui/modal';
import { FieldError } from '@/components/ui/field-error';
import { useRefreshStaff } from '@/components/staff/shared';
import { BALANCE_KEY, LEAVE_TYPES, dayCount, type HrEmployee, type LeaveType } from './shared';

/** Apply for leave on a staff member's behalf; optionally approve it straight away (owner). */
export function LeaveModal({ personId, onClose }: { personId?: string; onClose: () => void }) {
  const { data: me } = useMe();
  const today = isoDateInTz(new Date(), me?.settings?.timezone ?? 'Asia/Kolkata');
  const refresh = useRefreshStaff();
  const staff = useQuery({ queryKey: ['attendance', 'employees'], queryFn: () => get<HrEmployee[]>('/attendance/employees') });
  const [pid, setPid] = useState(personId ?? '');
  const [type, setType] = useState<LeaveType>('casual');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [reason, setReason] = useState('');
  const [approveNow, setApproveNow] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const emp = staff.data?.find((e) => e.personId === pid);
  const days = dayCount(from, to);
  const key = BALANCE_KEY[type];
  const balance = emp && key ? emp[key] : null;
  const short = balance !== null && days > balance;

  const save = useMutation({
    mutationFn: async () => {
      const l = await post<{ id: string }>('/leaves', { personId: pid, type, startDate: from, endDate: to, reason: reason.trim() });
      if (approveNow) {
        try {
          return { approved: true, warning: (await post<{ warning: string | null }>(`/leaves/${l.id}/approve`, {})).warning };
        } catch (e) {
          return { approved: false, approveError: errorMessage(e) };
        }
      }
      return { approved: false };
    },
    onSuccess: async (r) => {
      await refresh();
      if ('approveError' in r && r.approveError) toast.error(`Leave saved as pending. Not approved: ${r.approveError}`);
      else toast.success(r.approved ? 'Leave approved and marked on attendance' : 'Leave request added');
      if ('warning' in r && r.warning) toast(r.warning);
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
    if (!pid) errs.personId = 'Choose a staff member';
    if (!from) errs.startDate = 'Choose a start date';
    if (!to) errs.endDate = 'Choose an end date';
    else if (from && to < from) errs.endDate = 'End date cannot be before start date';
    if (reason.trim().length < 2) errs.reason = 'Please give a reason';
    setErrors(errs);
    if (!Object.keys(errs).length) save.mutate();
  };

  return (
    <Modal open onClose={onClose} size="lg" title="Apply for leave" icon={<CalendarPlus size={20} className="text-primary-600" />}>
      <form noValidate onSubmit={submit} className="space-y-4 p-5">
        <div>
          <label htmlFor="lv-person" className={lbl}>Staff member <span className="text-danger-600">*</span></label>
          <select id="lv-person" value={pid} onChange={(e) => setPid(e.target.value)} className={inp}>
            <option value="">{staff.isLoading ? 'Loading...' : 'Choose a staff member'}</option>
            {staff.data?.map((p) => <option key={p.personId} value={p.personId}>{p.personName} ({p.personCode}) · {p.typeLabel}</option>)}
          </select>
          <FieldError msg={errors.personId} />
          {emp && (
            <div className="mt-2 grid grid-cols-3 gap-2 text-center text-xs">
              {(['casual', 'sick', 'paid'] as const).map((t) => (
                <div key={t} className={cn('rounded-lg border px-2 py-1.5', type === t ? 'border-primary-300 bg-primary-50' : 'border-ink-200 bg-ink-50')}>
                  <p className="font-semibold capitalize text-ink-600">{t} left</p>
                  <p className="text-base font-bold text-ink-900">{emp[BALANCE_KEY[t]!]}</p>
                </div>
              ))}
            </div>
          )}
        </div>
        <div>
          <span className={lbl}>Leave type <span className="text-danger-600">*</span></span>
          <div role="radiogroup" aria-label="Leave type" className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {LEAVE_TYPES.map((t) => (
              <button key={t.id} type="button" role="radio" aria-checked={type === t.id} onClick={() => setType(t.id)}
                className={cn('rounded-lg border px-2 py-2 text-sm font-semibold transition', type === t.id ? 'border-primary-500 bg-primary-50 text-primary-800 ring-2 ring-primary-500/15' : 'border-ink-200 text-ink-600 hover:border-primary-300')}>
                {t.label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="lv-from" className={lbl}>From <span className="text-danger-600">*</span></label>
            <input id="lv-from" type="date" value={from} onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); }} className={inp} />
            <FieldError msg={errors.startDate} />
          </div>
          <div>
            <label htmlFor="lv-to" className={lbl}>To <span className="text-danger-600">*</span></label>
            <input id="lv-to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className={inp} />
            <FieldError msg={errors.endDate} />
          </div>
        </div>
        <p className={cn('rounded-lg px-3 py-2 text-sm', short ? 'bg-warning-50 text-warning-800' : 'bg-ink-50 text-ink-700')}>
          <b>{days}</b> day{days === 1 ? '' : 's'}{balance !== null && <> · {balance} {type} day{balance === 1 ? '' : 's'} left{short && ' — not enough to approve'}</>}
        </p>
        <div>
          <label htmlFor="lv-reason" className={lbl}>Reason <span className="text-danger-600">*</span></label>
          <textarea id="lv-reason" rows={2} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Reason for leave" className={inp} />
          <FieldError msg={errors.reason} />
        </div>
        <label className="flex items-start gap-2 text-sm text-ink-700">
          <input type="checkbox" checked={approveNow} onChange={(e) => setApproveNow(e.target.checked)} className="mt-0.5 h-4 w-4 accent-primary-700" />
          <span>Approve now <span className="block text-xs text-ink-500">Takes the days from the balance and marks them as Leave on attendance.</span></span>
        </label>
        <div className="flex justify-end gap-2 border-t border-ink-100 pt-4">
          <button type="button" onClick={onClose} className={btnSecondary}>Cancel</button>
          <button type="submit" disabled={save.isPending} className={btnPrimary}>{save.isPending && <Loader2 size={14} className="animate-spin" />} {approveNow ? 'Add and approve' : 'Add leave request'}</button>
        </div>
      </form>
    </Modal>
  );
}
