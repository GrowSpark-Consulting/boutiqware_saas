'use client';

import { useEffect, useMemo, useState } from 'react';
import { Banknote, CreditCard, Landmark, Smartphone, Wallet } from 'lucide-react';
import { checkPayment, formatINR, formatRange, isoDateInTz, PAYMENT_METHOD_LABELS, rupeesToPaise, type PaymentMethod } from '@bw/domain';
import { Modal } from '@/components/ui/modal';
import { errorMessage } from '@/lib/hooks';

export interface PaymentDraft {
  tempId?: string;
  id?: string;
  amountPaise: number;
  method: PaymentMethod;
  paidAt: string; // ISO instant
  referenceNumber?: string | null;
  notes?: string | null;
}

export const METHOD_ICON: Record<string, typeof Wallet> = { cash: Banknote, upi: Smartphone, bank_transfer: Landmark, card: CreditCard };

export function PaymentMethodIcon({ method, size = 14 }: { method: string; size?: number }) {
  const Icon = METHOD_ICON[method] ?? Wallet;
  return <Icon size={size} className="text-ink-500" />;
}

export const PAYMENT_TYPE_LABEL: Record<string, string> = {
  advance: 'Advance / Partial Payment',
  full: 'Full Payment / Final Settlement',
  final_settlement: 'Final Settlement',
};

const REF_HINT: Record<string, string> = {
  upi: 'e.g., UPI transaction ID or VPA (optional)',
  bank_transfer: 'e.g., NEFT/IMPS/RTGS reference (optional)',
  card: 'e.g., Card transaction ID (optional)',
};

const timeNow = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/**
 * Add / edit payment, as the live AddPaymentModal: shows the price (range or fixed), what is already paid and
 * the remaining balance; detects advance vs full from the amount; blocks overpayment.
 * All amounts are integer paise. The server re-checks everything.
 */
export function PaymentModal({
  open,
  onClose,
  onSave,
  title,
  totalMinPaise,
  totalMaxPaise,
  alreadyPaidPaise,
  finalAmountPaise,
  initial,
}: {
  open: boolean;
  onClose: () => void;
  onSave: (p: PaymentDraft) => Promise<void> | void;
  title?: string;
  totalMinPaise: number;
  totalMaxPaise: number;
  alreadyPaidPaise: number;
  finalAmountPaise?: number | null;
  initial?: PaymentDraft | null;
}) {
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [ref, setRef] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (initial) {
      const d = new Date(initial.paidAt);
      setAmount(String(initial.amountPaise / 100));
      setMethod(initial.method);
      setDate(isoDateInTz(d));
      setTime(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
      setRef(initial.referenceNumber ?? '');
      setNotes(initial.notes ?? '');
    } else {
      setAmount('');
      setMethod('cash');
      setDate(isoDateInTz(new Date()));
      setTime(timeNow());
      setRef('');
      setNotes('');
    }
  }, [open, initial]);

  const finalized = finalAmountPaise !== null && finalAmountPaise !== undefined && finalAmountPaise > 0;
  const min = finalized ? finalAmountPaise! : totalMinPaise;
  const max = finalized ? finalAmountPaise! : totalMaxPaise;
  const remainingMin = Math.max(0, min - alreadyPaidPaise);
  const remainingMax = Math.max(0, max - alreadyPaidPaise);
  const amountPaise = rupeesToPaise(amount);
  const check = useMemo(() => checkPayment(min, max, alreadyPaidPaise, amountPaise), [min, max, alreadyPaidPaise, amountPaise]);
  const nothingToPay = max <= 0 ? 'Add garments with a price before recording a payment.' : check.ok === false && check.code === 'ALREADY_PAID' ? check.message : null;

  const submit = async () => {
    if (nothingToPay) return;
    if (!amount || amountPaise <= 0) return setError('Enter an amount');
    if (!check.ok) return setError(check.code === 'EXCEEDS_BALANCE' ? `Amount exceeds the maximum remaining balance (${formatINR(check.maxAllowed ?? 0)})` : check.message);
    if (!date) return setError('Pick the payment date');
    const paidAt = new Date(`${date}T${time || '00:00'}:00`);
    if (Number.isNaN(paidAt.valueOf())) return setError('Enter a valid date and time');
    if (paidAt.getTime() > Date.now() + 60_000) return setError('Payment date cannot be in the future');
    setBusy(true);
    try {
      await onSave({ ...(initial ?? {}), amountPaise, method, paidAt: paidAt.toISOString(), referenceNumber: ref.trim() || null, notes: notes.trim() || null });
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const input = 'w-full px-4 py-3 bg-ink-50 border border-ink-200 rounded-xl focus:ring-2 focus:ring-primary-500 outline-none transition-all text-sm';
  const label = 'block text-xs font-bold uppercase text-ink-500 mb-2';

  return (
    <Modal open={open} onClose={onClose} title={title ?? (initial ? 'Edit Payment' : 'Add Payment')} icon={<Wallet size={18} />} tone="success" size="md">
      <div className="p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div className="bg-primary-50 rounded-xl p-3">
            <p className="text-xs text-primary-600 font-bold">{finalized ? 'Final Bill Amount' : min === max ? 'Total Amount' : 'Estimated Price Range'}</p>
            <p className="text-sm font-bold text-primary-700">{finalized ? formatINR(max) : formatRange(min, max)}</p>
          </div>
          <div className="bg-success-50 rounded-xl p-3">
            <p className="text-xs text-success-700 font-bold">Already Paid</p>
            <p className="text-sm font-bold text-success-700">{formatINR(alreadyPaidPaise)}</p>
          </div>
          <div className="bg-warning-50 rounded-xl p-3">
            <p className="text-xs text-warning-700 font-bold">{remainingMin === remainingMax ? 'Remaining Balance' : 'Remaining Balance Range'}</p>
            <p className="text-sm font-bold text-warning-700">{remainingMin === remainingMax ? formatINR(remainingMax) : `${formatINR(remainingMin)} - ${formatINR(remainingMax)}`}</p>
          </div>
        </div>

        {nothingToPay ? (
          <div className="bg-success-50 border border-success-200 rounded-xl p-4 text-center">
            <p className="text-success-700 font-bold text-sm">{max <= 0 ? nothingToPay : 'Order is Fully Paid ✓'}</p>
          </div>
        ) : (
          <>
            <div>
              <label className={label}>
                Amount (₹) <span className="text-danger-500">*</span>
              </label>
              <input type="number" min="0" step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Enter amount" className={input} autoFocus />
              {amount && check.ok === false && check.code === 'EXCEEDS_BALANCE' && (
                <p className="text-xs text-danger-500 mt-1">Maximum you can take now is {formatINR(check.maxAllowed ?? 0)}</p>
              )}
            </div>
            <div>
              <label className={label}>Payment Type {initial ? '(Current)' : '(Auto-detected)'}</label>
              <div className={`px-4 py-3 rounded-xl text-sm font-bold ${check.ok && check.type !== 'advance' ? 'bg-success-50 text-success-700' : 'bg-primary-50 text-primary-700'}`}>
                {check.ok ? PAYMENT_TYPE_LABEL[check.type] : 'Advance / Partial Payment'}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={label}>Payment Method</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2">
                    <PaymentMethodIcon method={method} size={16} />
                  </span>
                  <select value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)} className={`${input} pl-10`}>
                    {(['cash', 'upi', 'bank_transfer', 'card'] as const).map((m) => (
                      <option key={m} value={m}>
                        {PAYMENT_METHOD_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {method !== 'cash' && (
                <div>
                  <label className={label}>Reference Number</label>
                  <input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={160} placeholder={`${PAYMENT_METHOD_LABELS[method]} reference (optional)`} className={input} />
                  <p className="text-xs text-ink-500 mt-1">{REF_HINT[method]}</p>
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={label}>Date</label>
                <input type="date" value={date} max={isoDateInTz(new Date())} onChange={(e) => setDate(e.target.value)} className={input} />
              </div>
              <div>
                <label className={label}>Time</label>
                <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={input} />
              </div>
            </div>
            <div>
              <label className={label}>Notes</label>
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={500} placeholder="Any notes about this payment..." className={input} />
            </div>
          </>
        )}

        {error && <p className="text-sm text-danger-600 bg-danger-50 border border-danger-200 rounded-xl px-3 py-2">{error}</p>}

        <div className="flex gap-3 pt-2">
          {!nothingToPay && (
            <button type="button" onClick={submit} disabled={busy} className="flex-1 bg-success-600 hover:bg-success-700 text-white py-3 rounded-xl font-bold text-sm disabled:opacity-50">
              {busy ? 'Saving...' : initial ? 'Update Payment' : 'Add Payment'}
            </button>
          )}
          <button type="button" onClick={onClose} className="flex-1 bg-ink-200 hover:bg-ink-300 text-ink-700 py-3 rounded-xl font-bold text-sm">
            {nothingToPay ? 'Close' : 'Cancel'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
