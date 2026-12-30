'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { post } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { Modal } from '@/components/ui/modal';
import { Spinner } from '@/components/auth/auth-shell';

export interface BlacklistTarget {
  id: string;
  name: string;
  phone: string;
  isBlacklisted: boolean;
}

/** Live BlacklistModal: a reason is required to blacklist; removing asks for confirmation. */
export function BlacklistModal({ customer, onClose }: { customer: BlacklistTarget | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const remove = !!customer?.isBlacklisted;
  const m = useMutation({
    mutationFn: () =>
      remove
        ? post(`/customers/${customer!.id}/unblacklist`, {})
        : post(`/customers/${customer!.id}/blacklist`, { reason: reason.trim(), notes: notes.trim() || null }),
    onSuccess: async () => {
      toast.success(remove ? 'Customer removed from blacklist' : 'Customer blacklisted');
      setReason('');
      setNotes('');
      await qc.invalidateQueries({ queryKey: ['customers'] });
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const field = 'w-full px-4 py-2 border border-ink-300 rounded-lg focus:ring-2 focus:ring-danger-500 focus:border-danger-500 outline-none transition-all resize-none';
  return (
    <Modal
      open={!!customer}
      onClose={onClose}
      tone={remove ? 'success' : 'danger'}
      icon={remove ? <CheckCircle /> : <AlertTriangle />}
      title={remove ? 'Unblacklist Customer' : 'Blacklist Customer'}
    >
      {customer && (
        <form
          className="p-6"
          onSubmit={(e) => {
            e.preventDefault();
            if (!remove && reason.trim().length < 2) return;
            m.mutate();
          }}
        >
          <div className="mb-6">
            <p className="text-sm text-ink-500 mb-1">Customer Name</p>
            <p className="font-semibold text-ink-800 text-lg">{customer.name}</p>
            <p className="text-sm text-ink-500">{customer.phone}</p>
          </div>
          {!remove ? (
            <>
              <div className="mb-4">
                <label className="block text-sm font-medium text-ink-700 mb-2">Reason for Blacklisting *</label>
                <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={200} required
                  placeholder="e.g., Unpaid bills, abusive behavior..." className={field} />
              </div>
              <div className="mb-4">
                <label className="block text-sm font-medium text-ink-700 mb-2">Additional Notes (Optional)</label>
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={500}
                  placeholder="Provide more details if needed..." className={field} />
              </div>
              <div className="bg-danger-50 p-3 rounded-lg border border-danger-100 mb-6">
                <p className="text-xs text-danger-600">
                  <strong>Warning:</strong> Blacklisting a customer will display warnings on all their future orders. Their existing records will remain intact.
                </p>
              </div>
            </>
          ) : (
            <div className="mb-6 bg-success-50 p-4 rounded-lg border border-success-100">
              <p className="text-sm text-success-700">
                Are you sure you want to remove this customer from the blacklist? They will be able to transact normally again.
              </p>
            </div>
          )}
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-ink-700 bg-ink-100 hover:bg-ink-200 rounded-lg font-medium transition-colors">
              Cancel
            </button>
            <button
              type="submit"
              disabled={m.isPending || (!remove && reason.trim().length < 2)}
              className={`px-4 py-2 rounded-lg font-medium text-white transition-all flex items-center gap-2 ${
                remove ? 'bg-success-600 hover:bg-success-700 disabled:bg-success-400' : 'bg-danger-600 hover:bg-danger-700 disabled:bg-danger-400'
              }`}
            >
              {m.isPending && <Spinner />}
              {remove ? 'Unblacklist' : 'Confirm Blacklist'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
