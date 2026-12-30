'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, PackagePlus, ShoppingCart, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { Me } from '@/lib/queries';
import { useAppStore } from '@/lib/store';
import { cn, headerDate } from '@/lib/utils';
import { NotificationBell } from './notification-bell';

const quickActions = [
  { href: '/app/customers/new', title: 'Add Customer', icon: UserPlus },
  { href: '/app/orders/new', title: 'New Order', icon: ShoppingCart },
  { href: '/app/products/new', title: 'Add Product', icon: PackagePlus },
];

/** Live header branch pill; lists the shop's active branches and switches the API's branch. */
function BranchSelector({ me }: { me: Me | undefined }) {
  const qc = useQueryClient();
  const { branchId, setBranchId } = useAppStore();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const branches = (me?.branches ?? []).filter((b) => b.isActive);
  const current = branches.find((b) => b.id === branchId) ?? branches.find((b) => b.id === me?.currentBranchId) ?? branches[0];

  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  if (!current) return null;
  const choose = (id: string) => {
    setOpen(false);
    if (id === current.id) return;
    setBranchId(id);
    void qc.invalidateQueries();
  };

  return (
    <div ref={ref} className="relative hidden lg:block">
      <button
        type="button"
        onClick={() => branches.length > 1 && setOpen((o) => !o)}
        className={cn('flex items-center gap-2 border border-ink-200 rounded-full px-4 py-1.5 transition-colors', branches.length > 1 ? 'cursor-pointer hover:bg-ink-50' : 'cursor-default')}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="text-[10px] font-bold text-ink-500">BRANCH</span>
        <span className="text-xs font-bold text-ink-800 max-w-[140px] truncate">{current.name}</span>
        <ChevronDown size={14} className="text-ink-500" />
      </button>
      {open && (
        <ul role="listbox" className="absolute right-0 top-full mt-2 min-w-[200px] bg-white border border-ink-200 rounded-xl shadow-xl py-1 z-50">
          {branches.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                role="option"
                aria-selected={b.id === current.id}
                onClick={() => choose(b.id)}
                className="w-full flex items-center justify-between gap-3 px-4 py-2 text-sm font-semibold text-ink-700 hover:bg-ink-50"
              >
                <span className="truncate">{b.name}</span>
                {b.id === current.id && <Check size={14} className="text-primary-600" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Header({ me, desktopOpen }: { me: Me | undefined; desktopOpen: boolean }) {
  const qc = useQueryClient();
  const [today, setToday] = useState('');
  useEffect(() => setToday(headerDate()), []);

  return (
    <header className="hidden lg:flex h-16 bg-white border-b border-ink-200 px-8 items-center justify-between sticky top-0 z-10 flex-shrink-0">
      <div className={cn('flex items-center gap-3 transition-all duration-300', !desktopOpen && 'ml-12')}>
        <div className="w-2 h-2 bg-accent-500 rounded-full" />
        <h2 className="text-xs font-semibold text-ink-600 uppercase tracking-[0.18em]">Admin Control Panel</h2>
      </div>

      <div className="flex items-center gap-3 lg:gap-5">
        <div className="hidden lg:flex items-center gap-2">
          {quickActions.map((a) => (
            <Link
              key={a.href}
              href={a.href}
              title={a.title}
              aria-label={a.title}
              className="flex items-center justify-center w-9 h-9 bg-white hover:bg-ink-50 rounded-lg text-ink-500 hover:text-primary-700 hover:border-primary-300 transition-colors border border-ink-200 shadow-xs"
            >
              <a.icon size={16} />
            </Link>
          ))}
        </div>

        <div className="w-px h-5 bg-ink-200 hidden lg:block" />

        <div className="flex items-center gap-3">
          <NotificationBell />
          <button
            type="button"
            onClick={() => void qc.invalidateQueries()}
            className="p-1.5 hover:bg-ink-100 rounded-full text-ink-500 transition-colors"
            title="Refresh"
            aria-label="Refresh all data"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
            </svg>
          </button>
        </div>

        <div className="w-px h-5 bg-ink-200 hidden sm:block" />

        <BranchSelector me={me} />

        <div className="text-[11px] font-bold text-ink-500 bg-ink-50 px-4 py-1.5 rounded-full border border-ink-200 uppercase tracking-wide min-w-[104px] text-center" suppressHydrationWarning>
          {today}
        </div>
      </div>
    </header>
  );
}
