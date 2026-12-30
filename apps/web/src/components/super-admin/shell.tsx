'use client';

import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, LogOut, ShieldCheck, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { authCall } from '@/lib/api';
import { useMe } from '@/lib/queries';
import { useAppStore } from '@/lib/store';
import { btnSecondary, card } from '@/lib/styles';

export const ORG_PLAN_BADGE: Record<string, string> = {
  trial: 'bg-warning-100 text-warning-800',
  starter: 'bg-secondary-100 text-secondary-800',
  growth: 'bg-accent-100 text-accent-800',
  pro: 'bg-primary-100 text-primary-800',
};

export const ORG_STATUS_BADGE: Record<string, string> = {
  active: 'bg-success-100 text-success-800',
  suspended: 'bg-danger-100 text-danger-800',
  past_due: 'bg-warning-100 text-warning-800',
};

export const ORG_STATUS_LABEL: Record<string, string> = {
  active: 'Active',
  suspended: 'Suspended',
  past_due: 'Past due',
};

export const PLAN_LABEL: Record<string, string> = {
  trial: 'Free Trial',
  starter: 'Starter',
  growth: 'Growth',
  pro: 'Pro',
};

export function SuperAdminShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const qc = useQueryClient();
  const { setBranchId } = useAppStore();
  const { data: me, isLoading, isError } = useMe();

  const logout = async () => {
    if (!window.confirm('Are you sure you want to logout?')) return;
    try {
      await authCall('/sign-out', {});
    } finally {
      qc.clear();
      setBranchId(null);
      router.replace('/login');
    }
  };

  return (
    <div className="min-h-screen bg-ink-50 flex flex-col">
      <header className="sticky top-0 z-30 bg-primary-900 border-b border-primary-950 text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link href="/super-admin" className="flex items-center gap-2.5 min-w-0 hover:opacity-90 transition">
              <div className="w-9 h-9 rounded-xl bg-white/10 ring-1 ring-white/15 flex items-center justify-center shrink-0">
                <ShieldCheck size={19} className="text-accent-300" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold tracking-wide uppercase leading-tight truncate">BoutiqueWare</p>
                <p className="text-[11px] font-medium text-accent-300 tracking-wider uppercase leading-tight">Super Admin</p>
              </div>
            </Link>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {me?.organization?.onboardingDone && (
              <Link
                href="/app/dashboard"
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/15 px-3 py-1.5 text-xs font-semibold text-white transition"
              >
                <ArrowLeft size={14} />
                <span className="hidden sm:inline">Back to shop</span>
              </Link>
            )}
            {me?.user && (
              <span className="hidden md:inline text-xs text-primary-200 truncate max-w-[200px]" title={me.user.email}>
                {me.user.email}
              </span>
            )}
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 hover:bg-white/10 px-3 py-1.5 text-xs font-semibold text-primary-100 transition"
            >
              <LogOut size={14} />
              <span className="hidden sm:inline">Log out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {isLoading ? (
          <div className="flex items-center justify-center py-24 text-ink-500">
            <Loader2 className="animate-spin mr-2" size={20} /> Loading admin console…
          </div>
        ) : isError ? (
          <div className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm font-semibold text-danger-700">
            Could not load your account. Check your connection and refresh.
          </div>
        ) : !me?.isSuperAdmin ? (
          <div className={`${card} p-8 max-w-lg mx-auto text-center mt-10`}>
            <div className="w-12 h-12 rounded-full bg-danger-100 text-danger-600 flex items-center justify-center mx-auto mb-3">
              <ShieldCheck size={24} />
            </div>
            <h1 className="text-lg font-bold text-ink-900">Platform staff only</h1>
            <p className="text-sm text-ink-600 mt-1">
              Your account ({me?.user.email}) is not listed in <code className="px-1.5 py-0.5 rounded bg-ink-100 text-xs">SUPER_ADMIN_EMAILS</code>.
            </p>
            <div className="mt-5 flex justify-center">
              <Link href="/app/dashboard" className={btnSecondary}>
                Go to dashboard
              </Link>
            </div>
          </div>
        ) : (
          children
        )}
      </main>
    </div>
  );
}
