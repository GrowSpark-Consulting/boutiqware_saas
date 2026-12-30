'use client';

import { useState } from 'react';
import { XCircle } from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import { Spinner } from '@/components/auth/auth-shell';
import { cn } from '@/lib/utils';

const REASONS = ['Customer requested cancellation', 'Payment issue', 'Material unavailable', 'Duplicate order', 'Order placed by mistake'];

/** Live CancelOrderModal: pick a reason or write one; payments are kept. */
export function CancelOrderModal({
  orderCode,
  busy,
  onConfirm,
  onClose,
}: {
  orderCode: string | null;
  busy: boolean;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [custom, setCustom] = useState('');
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    if (busy) return;
    setReason('');
    setCustom('');
    setError(null);
    onClose();
  };
  const submit = () => {
    const r = reason === '__custom' ? custom.trim() : reason;
    if (r.length < 2) return setError('Please select or enter a cancellation reason.');
    onConfirm(r);
  };
  const option = (active: boolean) =>
    cn('flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border-[1.5px] cursor-pointer transition-colors', active ? 'border-primary-600 bg-primary-50' : 'border-ink-200 bg-white');
  return (
    <Modal open={!!orderCode} onClose={close} tone="danger" icon={<XCircle />} title="Cancel Order">
      <div className="p-6">
        <p className="text-sm text-ink-600 mb-4">
          Cancel order <span className="font-mono font-bold text-ink-900">{orderCode}</span>? Existing payment records will be preserved. Please provide a reason for the cancellation.
        </p>
        <div className="space-y-2 mb-4">
          {REASONS.map((r) => (
            <label key={r} className={option(reason === r)}>
              <input type="radio" name="cancelReason" checked={reason === r} onChange={() => { setReason(r); setError(null); }} />
              <span className={cn('text-[13px] text-ink-900', reason === r && 'font-semibold')}>{r}</span>
            </label>
          ))}
          <label className={cn(option(reason === '__custom'), 'flex-wrap')}>
            <input type="radio" name="cancelReason" checked={reason === '__custom'} onChange={() => { setReason('__custom'); setError(null); }} />
            <span className={cn('text-[13px] text-ink-900', reason === '__custom' && 'font-semibold')}>Other reason</span>
            {reason === '__custom' && (
              <input autoFocus value={custom} onChange={(e) => setCustom(e.target.value)} maxLength={500} placeholder="Describe the reason…"
                className="w-full mt-2 px-3 py-2 border border-ink-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary-500" />
            )}
          </label>
        </div>
        {error && <p className="text-xs font-semibold text-danger-600 mb-3">{error}</p>}
        <div className="flex justify-end gap-3">
          <button onClick={close} disabled={busy} className="px-4 py-2 text-ink-700 bg-ink-100 hover:bg-ink-200 rounded-lg font-medium">Keep Order</button>
          <button onClick={submit} disabled={busy} className="px-4 py-2 rounded-lg font-medium text-white bg-danger-600 hover:bg-danger-700 disabled:bg-danger-400 flex items-center gap-2">
            {busy && <Spinner />} Cancel Order
          </button>
        </div>
      </div>
    </Modal>
  );
}
