'use client';

import { use, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, FileText, Loader2, Lock, Wallet } from 'lucide-react';
import { PAYMENT_METHOD_LABELS } from '@bw/domain';
import { get } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { inrExact } from '@/lib/format';
import { card, selectCls } from '@/lib/styles';
import { cn } from '@/lib/utils';
import { MONTHS } from '@/components/hr/shared';
import { PayBadge, PayModal, SlipModal, type SalaryPayment, type SalaryRow } from '@/components/hr/payroll';
import { fmtDate } from '@/components/staff/shared';

interface History {
  year: number;
  person: { personId: string; personCode: string; personName: string; typeLabel: string; basicSalaryPaise: number };
  data: (SalaryRow & { paymentHistory: SalaryPayment[] })[];
  totals: { netPaise: number; paidPaise: number; remainingPaise: number };
}

/** One person's salary by month for a year, with every payment (live SalaryHistoryPage). */
export default function SalaryHistoryPage({ params }: { params: Promise<{ personId: string }> }) {
  const { personId } = use(params);
  const [year, setYear] = useState(new Date().getFullYear());
  const [paying, setPaying] = useState<SalaryRow | null>(null);
  const [slip, setSlip] = useState<SalaryRow | null>(null);
  const q = useQuery({ queryKey: ['payroll', 'history', personId, year], queryFn: () => get<History>(`/payroll/history/${personId}`, { year }), retry: false });
  const h = q.data;

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6 lg:p-8">
      <Link href="/app/payroll" className="inline-flex items-center gap-1 text-sm font-semibold text-ink-600 hover:text-primary-700"><ArrowLeft size={16} /> Payroll</Link>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">Salary history</h1>
          {h && <p className="mt-1 text-sm text-ink-500"><Link href={`/app/staff/${personId}`} className="font-semibold text-primary-700 hover:underline">{h.person.personName}</Link> · {h.person.personCode} · {h.person.typeLabel} · basic {inrExact(Number(h.person.basicSalaryPaise))}</p>}
        </div>
        <select aria-label="Year" value={year} onChange={(e) => setYear(Number(e.target.value))} className={selectCls}>{[0, 1, 2, 3].map((i) => new Date().getFullYear() - i).map((y) => <option key={y} value={y}>{y}</option>)}</select>
      </div>

      {q.isLoading && <div className="flex items-center gap-2 text-sm text-ink-500"><Loader2 size={16} className="animate-spin" /> Loading...</div>}
      {q.isError && <div role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm text-danger-800">{errorMessage(q.error)}</div>}
      {h && (
        <>
          <div className="grid grid-cols-3 gap-3">
            <div className={cn(card, 'p-4')}><p className="text-xs font-semibold text-ink-500">Earned</p><p className="mt-1 text-xl font-bold text-ink-900">{inrExact(h.totals.netPaise)}</p></div>
            <div className={cn(card, 'p-4')}><p className="text-xs font-semibold text-success-700">Paid</p><p className="mt-1 text-xl font-bold text-ink-900">{inrExact(h.totals.paidPaise)}</p></div>
            <div className={cn(card, 'p-4')}><p className="text-xs font-semibold text-danger-700">Still due</p><p className="mt-1 text-xl font-bold text-ink-900">{inrExact(h.totals.remainingPaise)}</p></div>
          </div>
          {h.data.length === 0 ? <p className={cn(card, 'p-8 text-center text-sm text-ink-500')}>No salary recorded in {year}.</p> : (
            <ul className="space-y-3">
              {h.data.map((s) => (
                <li key={s.id} data-testid="history-month" className={cn(card, 'p-4')}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2"><p className="font-semibold text-ink-900">{MONTHS[s.month - 1]}</p><PayBadge status={s.paymentStatus} netPaise={Number(s.netPaise)} />{s.locked && <Lock size={14} className="text-ink-500" aria-label="Locked" />}</div>
                    <div className="flex items-center gap-4 text-sm">
                      <span>Net <b>{inrExact(s.netPaise)}</b></span><span className="text-success-700">Paid <b>{inrExact(s.paidPaise)}</b></span><span className="text-danger-700">Due <b>{inrExact(s.remainingPaise)}</b></span>
                      {s.remainingPaise > 0 && <button type="button" onClick={() => setPaying(s)} className="inline-flex items-center gap-1 rounded-lg bg-primary-700 px-3 py-1.5 text-xs font-semibold text-white"><Wallet size={14} /> Pay</button>}
                      <button type="button" onClick={() => setSlip(s)} aria-label={`Slip for ${MONTHS[s.month - 1]}`} className="rounded-lg p-1.5 text-ink-500 hover:bg-ink-100 hover:text-primary-700"><FileText size={16} /></button>
                    </div>
                  </div>
                  {s.paymentHistory.length > 0 ? (
                    <ul className="mt-3 divide-y divide-ink-100 rounded-lg bg-ink-50 px-3 text-sm">
                      {s.paymentHistory.map((p) => (
                        <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2">
                          <span className="text-ink-700">{fmtDate(p.paidAt)} · {p.typeLabel} · {PAYMENT_METHOD_LABELS[p.method] ?? p.method} <span className="text-xs text-ink-500">{p.refNumber}</span></span>
                          <b className="text-ink-900">{inrExact(p.amountPaise)}</b>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="mt-2 text-xs text-ink-500">No payments yet.</p>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {paying && <PayModal row={paying} onClose={() => setPaying(null)} />}
      {slip && <SlipModal personId={personId} month={slip.month} year={slip.year} onClose={() => setSlip(null)} />}
    </div>
  );
}
