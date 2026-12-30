'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Ban, Loader2, Pencil, Wallet } from 'lucide-react';
import toast from 'react-hot-toast';
import { ApiError, patch, post } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { inrExact } from '@/lib/format';
import { cn } from '@/lib/utils';
import { btnDanger, btnPrimary, btnSecondary, inp, lbl, paiseInput, toPaise } from '@/lib/styles';
import { Modal } from '@/components/ui/modal';
import { FieldError } from '@/components/ui/field-error';
import { MethodIcon, methodLabel, METHODS, type Method } from '@/components/banking/shared';
import { useRefreshBilling, type InvoiceDetail } from './shared';

type InvoiceRef = { id: string; number: string; duePaise: number; customerName: string };

/** Collect a payment against an invoice (live "Settle Dues"). Never more than the balance due. */
export function CollectModal({ inv, onClose, onDone }: { inv: InvoiceRef | null; onClose: () => void; onDone?: (d: InvoiceDetail) => void }) {
  return <Modal open={!!inv} onClose={onClose} title="Collect payment" icon={<Wallet size={18} />}>{inv && <CollectForm key={inv.id} inv={inv} onClose={onClose} onDone={onDone} />}</Modal>;
}

function CollectForm({ inv, onClose, onDone }: { inv: InvoiceRef; onClose: () => void; onDone?: (d: InvoiceDetail) => void }) {
  const refresh = useRefreshBilling();
  const [amount, setAmount] = useState(paiseInput(Number(inv.duePaise)));
  const [method, setMethod] = useState<Method>('cash');
  const [ref, setRef] = useState('');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState<Record<string, string>>({});
  const due = Number(inv.duePaise);

  const m = useMutation({
    mutationFn: (amountPaise: number) => post<InvoiceDetail>(`/invoices/${inv.id}/payments`, { amountPaise, method, referenceNumber: ref.trim() || null, notes: notes.trim() || null }),
    onSuccess: async (d, amountPaise) => {
      await refresh();
      toast.success(`${inrExact(amountPaise)} collected for ${inv.number}`);
      onDone?.(d);
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'VALIDATION') setErr({ amount: e.message });
      toast.error(errorMessage(e));
    },
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const p = toPaise(amount);
    const next: Record<string, string> = {};
    if (p === null || p <= 0) next.amount = 'Enter an amount, e.g. 500 or 500.50';
    else if (p > due) next.amount = `The balance due is ${inrExact(due)}. Collect that or less.`;
    if (ref.length > 500) next.ref = 'Keep the reference under 500 characters';
    setErr(next);
    if (Object.keys(next).length || p === null) return;
    m.mutate(p);
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <div className="flex items-center justify-between rounded-xl border border-warning-200 bg-warning-50 px-4 py-3">
        <div>
          <p className="text-xs font-semibold text-warning-800">Balance due · {inv.number}</p>
          <p className="text-[11px] text-warning-700">{inv.customerName}</p>
        </div>
        <p data-testid="cp-due" className="text-lg font-bold text-warning-900">{inrExact(due)}</p>
      </div>
      <div>
        <label htmlFor="cp-amount" className={lbl}>Payment amount (₹)</label>
        <input id="cp-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={inp} aria-invalid={!!err.amount} />
        <FieldError msg={err.amount} />
      </div>
      <fieldset>
        <legend className={lbl}>Paid by</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {METHODS.map((k) => (
            <button key={k} type="button" aria-pressed={method === k} onClick={() => setMethod(k)}
              className={cn('flex items-center justify-center gap-1.5 rounded-lg border px-2 py-2 text-xs font-semibold transition',
                method === k ? 'border-primary-600 bg-primary-50 text-primary-800' : 'border-ink-200 text-ink-600 hover:border-primary-300')}>
              <MethodIcon m={k} /> {methodLabel(k)}
            </button>
          ))}
        </div>
      </fieldset>
      <div>
        <label htmlFor="cp-ref" className={lbl}>Reference number <span className="font-normal text-ink-400">(optional)</span></label>
        <input id="cp-ref" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="UTR, transaction id or card slip number" className={inp} />
        <FieldError msg={err.ref} />
      </div>
      <div>
        <label htmlFor="cp-notes" className={lbl}>Remarks <span className="font-normal text-ink-400">(optional)</span></label>
        <input id="cp-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. second instalment" maxLength={500} className={inp} />
      </div>
      <p className="text-[11px] text-ink-500">The payment is added to the order and to Banking ({method === 'cash' ? 'hand cash' : 'bank'}).</p>
      <div className="flex justify-end gap-2 border-t border-ink-100 pt-4">
        <button type="button" onClick={onClose} className={btnSecondary}>Close</button>
        <button type="submit" disabled={m.isPending} className={btnPrimary}>{m.isPending && <Loader2 size={16} className="animate-spin" />} Record payment</button>
      </div>
    </form>
  );
}

/** Cancel with a reason. The order's price unlocks again unless it was delivered; payments stay on the order. */
export function CancelInvoiceModal({ inv, onClose, onDone }: { inv: { id: string; number: string } | null; onClose: () => void; onDone?: (d: InvoiceDetail) => void }) {
  const refresh = useRefreshBilling();
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const m = useMutation({
    mutationFn: () => post<InvoiceDetail>(`/invoices/${inv!.id}/cancel`, { reason: reason.trim() }),
    onSuccess: async (d) => {
      await refresh();
      toast.success(`Invoice ${inv!.number} cancelled`);
      onDone?.(d);
      setReason('');
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 2) return setErr('Give a short reason (at least 2 characters)');
    setErr('');
    m.mutate();
  };
  return (
    <Modal open={!!inv} onClose={onClose} title={`Cancel invoice ${inv?.number ?? ''}`} icon={<Ban size={18} />} tone="danger">
      <form onSubmit={submit} noValidate className="space-y-4">
        <ul className="list-disc space-y-1 pl-5 text-sm text-ink-600">
          <li>The invoice stays on record, marked cancelled.</li>
          <li>Payments already taken stay on the order.</li>
          <li>If the order is not delivered, its price unlocks so it can be changed and billed again.</li>
        </ul>
        <div>
          <label htmlFor="cn-reason" className={lbl}>Reason</label>
          <textarea id="cn-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="e.g. wrong discount, customer changed the order" className={inp} aria-invalid={!!err} />
          <FieldError msg={err} />
        </div>
        <div className="flex justify-end gap-2 border-t border-ink-100 pt-4">
          <button type="button" onClick={onClose} className={btnSecondary}>Keep invoice</button>
          <button type="submit" disabled={m.isPending} className={btnDanger}>{m.isPending && <Loader2 size={16} className="animate-spin" />} Cancel invoice</button>
        </div>
      </form>
    </Modal>
  );
}

/** Edit the due date and notes of an invoice. */
export function EditInvoiceModal({ inv, onClose }: { inv: InvoiceDetail | null; onClose: () => void }) {
  return <Modal open={!!inv} onClose={onClose} title="Edit invoice" icon={<Pencil size={18} />}>{inv && <EditForm key={inv.id} inv={inv} onClose={onClose} />}</Modal>;
}

function EditForm({ inv, onClose }: { inv: InvoiceDetail; onClose: () => void }) {
  const refresh = useRefreshBilling();
  const [dueDate, setDueDate] = useState(inv.dueDate ?? '');
  const [notes, setNotes] = useState(inv.notes ?? '');
  const m = useMutation({
    mutationFn: () => patch<InvoiceDetail>(`/invoices/${inv.id}`, { dueDate: dueDate || null, notes: notes.trim() || null }),
    onSuccess: async () => { await refresh(); toast.success('Invoice updated'); onClose(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }} noValidate className="space-y-4">
      <div>
        <label htmlFor="ei-due" className={lbl}>Payment due by</label>
        <input id="ei-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={inp} />
      </div>
      <div>
        <label htmlFor="ei-notes" className={lbl}>Notes on the invoice</label>
        <textarea id="ei-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} className={inp} />
      </div>
      <div className="flex justify-end gap-2 border-t border-ink-100 pt-4">
        <button type="button" onClick={onClose} className={btnSecondary}>Close</button>
        <button type="submit" disabled={m.isPending} className={btnPrimary}>{m.isPending && <Loader2 size={16} className="animate-spin" />} Save</button>
      </div>
    </form>
  );
}
