'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { Check, CreditCard, ExternalLink } from 'lucide-react';
import toast from 'react-hot-toast';
import { formatINR } from '@bw/domain';
import { get, post } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Badge, Card } from './ui';

interface Plan {
  plan: string;
  label: string;
  pricePaise: number;
  maxBranches: number;
  maxStaff: number;
  whatsappPerMonth: number;
  features: string[];
  purchasable: boolean;
}
interface Sub {
  plan: string;
  status: string;
  trial: { orderLimit: number; ordersUsed: number; ordersLeft: number; ended: boolean } | null;
  trialExpired: boolean;
  current: { plan: string; status: string; currentEnd?: string | null } | null;
  plans: Plan[];
  usage: { branches: number; staff: number; whatsappThisMonth: number };
  paymentsEnabled: boolean;
}

const dateIN = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

export function PlanTab() {
  const q = useQuery({ queryKey: ['billing', 'subscription'], queryFn: () => get<Sub>('/billing/subscription') });
  const buy = useMutation({
    mutationFn: (plan: string) => post<{ shortUrl: string | null }>('/billing/subscription', { plan }),
    onSuccess: (r) => {
      if (r.shortUrl) window.location.href = r.shortUrl;
      else toast.success('Subscription started. It will activate once the payment is confirmed.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (q.isLoading) return <div className="h-64 rounded-2xl bg-ink-100 animate-pulse" />;
  if (q.isError || !q.data) return <p className="text-sm text-danger-600">{errorMessage(q.error)}</p>;
  const s = q.data;
  const current = s.plans.find((p) => p.plan === s.plan);

  return (
    <div className="space-y-6">
      <Card title="Your plan" icon={<CreditCard size={20} />}>
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-6">
          <div className="flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xl font-bold text-ink-800">{current?.label ?? s.plan}</h3>
              <Badge tone={s.status === 'active' && !s.trialExpired ? 'green' : 'red'}>{s.trialExpired ? 'Trial ended' : s.status}</Badge>
            </div>
            {s.plan === 'trial' && s.trial && (
              <p data-testid="trial-usage" className={cn('text-sm mt-1', s.trial.ended ? 'text-danger-600 font-bold' : 'text-ink-500')}>
                {s.trial.ended
                  ? `You have used all ${s.trial.orderLimit} free orders. Choose a plan below to keep adding and changing records.`
                  : `${s.trial.ordersUsed} of ${s.trial.orderLimit} free orders used (${s.trial.ordersLeft} left).`}
              </p>
            )}
          </div>
          <dl className="grid grid-cols-3 gap-4 text-center">
            <Usage label="Branches" used={s.usage.branches} max={current?.maxBranches} />
            <Usage label="Staff" used={s.usage.staff} max={current?.maxStaff} />
            <Usage label="WhatsApp" used={s.usage.whatsappThisMonth} max={current?.whatsappPerMonth} />
          </dl>
        </div>
      </Card>

      {!s.paymentsEnabled && (
        <p className="text-sm text-warning-800 bg-warning-50 border border-warning-200 rounded-xl p-3">
          Online payments are not set up yet, so plans cannot be bought here. Contact support to change your plan.
        </p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {s.plans
          .filter((p) => p.plan !== 'trial')
          .map((p) => {
            const isCurrent = p.plan === s.plan;
            return (
              <div key={p.plan} className={cn('bg-white rounded-2xl border-2 p-5 flex flex-col', isCurrent ? 'border-primary-500 shadow-lg' : 'border-ink-100 shadow-sm')}>
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-ink-800 text-lg">{p.label}</h3>
                  {isCurrent && <Badge tone="blue">Current</Badge>}
                </div>
                <p className="mt-2">
                  <span className="text-3xl font-bold text-ink-900">{formatINR(p.pricePaise)}</span>
                  <span className="text-sm text-ink-500"> / month</span>
                </p>
                <ul className="mt-4 space-y-2 flex-1">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-sm text-ink-600">
                      <Check size={16} className="text-success-500 shrink-0 mt-0.5" /> {f}
                    </li>
                  ))}
                </ul>
                <button
                  disabled={isCurrent || !s.paymentsEnabled || !p.purchasable || buy.isPending}
                  onClick={() => buy.mutate(p.plan)}
                  className="mt-5 w-full px-4 py-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 bg-primary-600 hover:bg-primary-700 text-white disabled:from-ink-200 disabled:to-ink-200 disabled:text-ink-500"
                >
                  {isCurrent ? 'Your plan' : buy.isPending && buy.variables === p.plan ? 'Opening...' : (<>Choose {p.label} <ExternalLink size={14} /></>)}
                </button>
              </div>
            );
          })}
      </div>
      <p className="text-xs text-ink-500">Payments are handled securely by Razorpay. Your card or UPI details never reach this app.</p>
    </div>
  );
}

function Usage({ label, used, max }: { label: string; used: number; max?: number }) {
  const over = max !== undefined && used >= max;
  return (
    <div>
      <dt className="text-[10px] font-semibold text-ink-500">{label}</dt>
      <dd className={cn('text-lg font-bold', over ? 'text-danger-600' : 'text-ink-800')}>
        {used}
        {max !== undefined && <span className="text-ink-500 text-sm font-bold"> / {max}</span>}
      </dd>
    </div>
  );
}
