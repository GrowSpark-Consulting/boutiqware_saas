'use client';

import { useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Menu } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { authCall } from '@/lib/api';
import { useMe } from '@/lib/queries';
import { useOrgRealtime } from '@/lib/realtime';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import { Header } from './header';
import { NotificationBell } from './notification-bell';
import { PlanBanner } from './plan-banner';
import { Sidebar } from './sidebar';

/** Live MainLayout: sidebar, desktop header, phone header, scrolling content on #eff6ff. */
export function MainLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const { data: me, isError } = useMe();
  useOrgRealtime(me?.organization?.id);
  const { branchId, setBranchId } = useAppStore();
  const [desktopOpen, setDesktopOpen] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);

  // A shop that has not finished setup goes to onboarding; a stale branch choice falls back to the default.
  useEffect(() => {
    if (!me) return;
    if (!me.organization || !me.organization.onboardingDone) router.replace(me.isSuperAdmin && !me.organization ? '/super-admin' : '/onboarding');
    if (branchId && !me.branches.some((b) => b.id === branchId && b.isActive)) setBranchId(null);
  }, [me, branchId, router, setBranchId]);

  useEffect(() => setMobileOpen(false), [pathname]);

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
    <div className="flex h-screen bg-ink-50 overflow-hidden font-sans relative">
      {/* Phone and tablet header */}
      <div className="lg:hidden fixed top-0 left-0 right-0 h-16 bg-primary-900 border-b border-primary-950 flex items-center justify-between px-4 z-20">
        <button type="button" onClick={() => setMobileOpen(true)} className="p-2 hover:bg-white/10 rounded-lg text-white transition-colors" aria-label="Open menu">
          <Menu size={24} />
        </button>
        <h2 className="text-sm font-semibold text-white uppercase tracking-widest truncate max-w-[200px]">Admin Panel</h2>
        <NotificationBell onDark />
      </div>

      {/* Desktop sidebar toggle */}
      <div className={cn('hidden lg:block fixed top-4 z-50 transition-all duration-300', desktopOpen ? 'left-[265px]' : 'left-4')}>
        <button
          type="button"
          onClick={() => setDesktopOpen((o) => !o)}
          className="p-2 bg-white border border-ink-200 rounded-lg shadow-sm hover:bg-ink-50 text-primary-700 transition-all"
          title={desktopOpen ? 'Close sidebar' : 'Open sidebar'}
          aria-label={desktopOpen ? 'Close sidebar' : 'Open sidebar'}
        >
          {desktopOpen ? <ChevronLeft size={20} /> : <Menu size={20} />}
        </button>
      </div>

      {mobileOpen && <div className="fixed inset-0 bg-black/50 z-30 lg:hidden" onClick={() => setMobileOpen(false)} />}

      <Sidebar
        me={me}
        desktopOpen={desktopOpen}
        mobileOpen={mobileOpen}
        onToggle={() => setDesktopOpen((o) => !o)}
        onCloseMobile={() => setMobileOpen(false)}
        onLogout={logout}
      />

      <main className="flex-1 flex flex-col relative overflow-hidden">
        <Header me={me} desktopOpen={desktopOpen} />
        <div className="flex-1 overflow-y-auto overflow-x-hidden pt-16 lg:pt-0 styled-scrollbar">
          <div className="p-4 sm:p-6 md:p-8 w-full max-w-full">
            {isError ? (
              <div className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm font-semibold text-danger-700">Could not load your shop. Check your connection and refresh.</div>
            ) : (
              <>
                <PlanBanner me={me} />
                {children}
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
