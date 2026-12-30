'use client';

import { AlertTriangle, Sparkles } from 'lucide-react';
import Link from 'next/link';
import type { Me } from '@/lib/queries';

/**
 * SaaS addition (not on live): free orders used, or why changes are blocked. Matches the API's
 * write lock: after the trial or while a payment is due, the shop can read but not change data.
 */
export function PlanBanner({ me }: { me: Me | undefined }) {
  const org = me?.organization;
  if (!org) return null;

  if (org.status === 'past_due') {
    return (
      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-800">
        <AlertTriangle size={18} className="flex-shrink-0" />
        <span className="font-semibold">Your subscription payment did not go through. You can still view everything; renew to keep making changes.</span>
        <Link href="/app/settings?tab=plan" className="ml-auto rounded-lg bg-danger-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-danger-700">
          Renew plan
        </Link>
      </div>
    );
  }

  const trial = me?.trial;
  if (org.plan !== 'trial' || !trial) return null;
  if (trial.ended) {
    return (
      <div data-testid="trial-banner" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-warning-200 bg-warning-50 px-4 py-3 text-sm text-warning-900">
        <AlertTriangle size={18} className="flex-shrink-0" />
        <span className="font-semibold">You have used your {trial.orderLimit} free orders. You can still view everything; choose a plan to keep adding and changing records.</span>
        <Link href="/app/settings?tab=plan" className="ml-auto rounded-lg bg-warning-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-warning-700">
          Choose a plan
        </Link>
      </div>
    );
  }
  const low = trial.ordersLeft <= 5;
  return (
    <div data-testid="trial-banner" className={`mb-4 flex flex-wrap items-center gap-2 rounded-xl border px-4 py-2 text-xs shadow-sm ${low ? 'border-warning-200 bg-warning-50 text-warning-900' : 'border-primary-100 bg-white text-ink-600'}`}>
      <Sparkles size={14} className={low ? 'text-warning-600' : 'text-primary-600'} />
      <span>
        Free trial: <span className="font-bold text-ink-800">{trial.ordersUsed} of {trial.orderLimit} free orders used</span>
        {low && <span className="font-semibold"> · only {trial.ordersLeft} left</span>}
      </span>
      <Link href="/app/settings?tab=plan" className="ml-auto font-bold text-primary-600 hover:underline">
        See plans
      </Link>
    </div>
  );
}
