'use client';

import { Calendar, ChevronDown, ChevronRight, Clock, LogOut, Menu, Search, ShieldCheck, UserCircle, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Me } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { isActivePath, NAV, type NavGroup, type NavLink } from './nav';

interface Props {
  me: Me | undefined;
  /** Desktop: expanded (w-72) or collapsed to icons (w-20). */
  desktopOpen: boolean;
  /** Phones and tablets: slid in over the page. */
  mobileOpen: boolean;
  onToggle: () => void;
  onCloseMobile: () => void;
  onLogout: () => void;
}

const PRODUCTION_STAFF_HREFS = NAV.flatMap((e) => (e.kind === 'group' && e.nested ? e.nested.items.map((i) => i.href) : []));

function linkActive(pathname: string, item: NavLink) {
  // Measurements is opened from the Customers module, so Customers stays highlighted there.
  if (item.href === '/app/customers' && (pathname === '/app/measurements' || pathname.startsWith('/app/measurements/'))) return true;
  return isActivePath(pathname, item.href, item.href === '/app/staff' ? PRODUCTION_STAFF_HREFS : []);
}

function groupActive(pathname: string, g: NavGroup) {
  return g.items.some((i) => linkActive(pathname, i)) || !!g.nested?.items.some((i) => linkActive(pathname, i));
}

/** Shop name in live's two-line brand: first word dark, the rest indigo italic. */
function Brand({ me, collapsed }: { me: Me | undefined; collapsed: boolean }) {
  const name = me?.organization?.name ?? '';
  const [first, ...rest] = name.split(/\s+/);
  const logo = me?.settings?.logoDisplayUrl;
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
  return (
    <div className={cn('flex items-center gap-4 transition-all duration-200', collapsed && 'lg:hidden')}>
      {logo && /^(https?:)?\//.test(logo) ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logo} alt={`${name} logo`} className="w-11 h-11 object-contain rounded-xl bg-white p-1" />
      ) : (
        <div className="w-11 h-11 rounded-xl bg-white/10 ring-1 ring-white/15 flex items-center justify-center text-white text-base font-bold tracking-wide">
          {initials || '·'}
        </div>
      )}
      <div className="flex flex-col min-w-0">
        <h2 className="text-lg font-bold text-white tracking-wide uppercase leading-tight truncate max-w-[150px]">{first || ' '}</h2>
        {rest.length > 0 && (
          <h2 className="text-sm font-semibold text-accent-300 tracking-widest uppercase leading-tight truncate max-w-[150px]">{rest.join(' ')}</h2>
        )}
      </div>
    </div>
  );
}

function FooterClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between text-xs text-primary-200/80 gap-2">
      <div className="flex items-center gap-1">
        <Clock size={12} />
        <span suppressHydrationWarning>{now ? now.toLocaleTimeString() : ''}</span>
      </div>
      <div className="flex items-center gap-1">
        <Calendar size={12} />
        <span suppressHydrationWarning>{now ? now.toLocaleDateString() : ''}</span>
      </div>
    </div>
  );
}

export function Sidebar({ me, desktopOpen, mobileOpen, onToggle, onCloseMobile, onLogout }: Props) {
  const pathname = usePathname();
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const activeRef = useRef<HTMLDivElement | null>(null);
  const collapsed = !desktopOpen; // only applied at lg and up (lg: classes)
  const q = search.trim().toLowerCase();

  // Live: the group holding the current page opens itself, and the active item scrolls into view.
  useEffect(() => {
    const next: Record<string, boolean> = {};
    for (const e of NAV) {
      if (e.kind !== 'group') continue;
      if (groupActive(pathname, e)) next[e.id] = true;
      if (e.nested?.items.some((i) => linkActive(pathname, i))) next[e.nested.id] = true;
    }
    if (Object.keys(next).length) setOpen((o) => ({ ...o, ...next }));
    const t = setTimeout(() => activeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 100);
    return () => clearTimeout(t);
  }, [pathname]);

  const matches = (label: string, id: string) => !q || `${label} ${id.replace(/-/g, ' ')}`.toLowerCase().includes(q);
  const entries = useMemo(
    () =>
      NAV.filter((e) => {
        if (matches(e.label, e.id)) return true;
        if (e.kind !== 'group') return false;
        return e.items.some((i) => matches(i.label, i.id)) || !!e.nested?.items.some((i) => matches(i.label, i.id));
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [q],
  );
  const visibleSubs = (g: NavGroup, items: NavLink[]) => (!q || matches(g.label, g.id) ? items : items.filter((i) => matches(i.label, i.id)));

  const itemClass = (active: boolean) =>
    cn(
      'relative flex items-center gap-3 px-4 py-2.5 rounded-lg transition-colors duration-150 font-medium text-sm',
      active ? 'bg-white/10 text-white before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3px] before:rounded-full before:bg-accent-400' : 'text-primary-100/85 hover:text-white hover:bg-white/5',
      collapsed && 'lg:justify-center lg:px-2',
    );
  const subClass = (active: boolean) =>
    cn('flex items-center gap-2 py-2 text-sm transition-all duration-300', active ? 'text-white font-semibold' : 'text-primary-200/80 font-medium hover:text-white', collapsed && 'lg:justify-center');
  const hideWhenCollapsed = collapsed ? 'lg:hidden' : '';

  return (
    <aside
      className={cn(
        'fixed lg:relative top-0 bottom-0 z-40 w-72 bg-primary-900 text-primary-100 border-r border-primary-950 flex flex-col shadow-xl transition-all duration-300 ease-in-out',
        collapsed && 'lg:w-20',
        mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
      )}
    >
      {/* Sidebar header */}
      <div className={cn('border-b border-white/10 flex items-center transition-all duration-300 justify-between px-6 py-5', collapsed && 'lg:justify-center lg:px-0 lg:py-4')}>
        <Brand me={me} collapsed={collapsed} />
        <button type="button" onClick={onCloseMobile} className="lg:hidden text-primary-200 hover:text-white p-2 rounded-lg transition-all" aria-label="Close menu">
          <X size={20} />
        </button>
        {collapsed && (
          <button type="button" onClick={onToggle} className="hidden lg:block p-2 text-primary-200 hover:bg-white/10 rounded-xl transition-all" aria-label="Open sidebar">
            <Menu size={24} />
          </button>
        )}
      </div>

      {/* User */}
      <div className={cn('py-4 flex items-center border-b border-white/10 transition-all duration-300 justify-between px-6', collapsed && 'lg:justify-center lg:px-0')}>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-white/10 ring-1 ring-white/15 flex items-center justify-center text-primary-100 flex-shrink-0">
            <UserCircle size={24} />
          </div>
          <div className={cn('flex flex-col min-w-0', hideWhenCollapsed)}>
            <span className="text-sm font-semibold text-white truncate w-32 leading-none mb-1">{me?.user.name || 'User'}</span>
            <div className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 bg-success-400 rounded-full" />
              <span className="text-[10px] text-primary-200/80 font-semibold uppercase tracking-widest truncate">Admin</span>
            </div>
          </div>
        </div>
      </div>

      {/* Search */}
      <div className={cn('px-4 py-5 transition-all duration-300', hideWhenCollapsed)}>
        <div className="relative group">
          <Search className="absolute left-3 top-3 text-primary-300 group-focus-within:text-white" size={18} />
          <input
            type="text"
            placeholder="Search menu..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            autoComplete="off"
            className="w-full bg-white/5 border border-white/10 rounded-lg py-2.5 pl-10 pr-10 text-sm focus:ring-2 focus:ring-accent-400/40 focus:border-accent-400/40 outline-none transition-all text-white placeholder:text-primary-300/70"
          />
          {search && (
            <button type="button" onClick={() => setSearch('')} className="absolute right-3 top-3 text-primary-300 hover:text-white transition-colors" aria-label="Clear menu search">
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Navigation */}
      <nav className={cn('flex-1 px-3 space-y-1 overflow-y-auto mt-2 transition-all duration-300 no-scrollbar', collapsed && 'lg:px-2')}>
        {entries.length === 0 && q && <p className="px-4 py-3 text-sm text-primary-200/80">No menu items match your search.</p>}

        {entries.map((e) => {
          if (e.kind === 'link') {
            const active = linkActive(pathname, e);
            return (
              <div key={e.id} ref={active ? activeRef : null}>
                <Link href={e.href} className={itemClass(active)} onClick={onCloseMobile} title={collapsed ? e.label : undefined}>
                  <e.icon size={19} className="flex-shrink-0" />
                  <span className={hideWhenCollapsed}>{e.label}</span>
                  {active && <span className={cn('ml-auto w-1.5 h-1.5 bg-accent-400 rounded-full', hideWhenCollapsed)} />}
                </Link>
              </div>
            );
          }
          const active = groupActive(pathname, e);
          const isOpen = !!open[e.id] || !!q;
          return (
            <div key={e.id} ref={active ? activeRef : null}>
              <button
                type="button"
                onClick={() => setOpen((o) => ({ ...o, [e.id]: !o[e.id] }))}
                className={cn(itemClass(active), 'w-full justify-between cursor-pointer')}
                title={collapsed ? e.label : undefined}
                aria-expanded={isOpen}
              >
                <span className={cn('flex items-center gap-3', collapsed && 'lg:justify-center lg:w-full')}>
                  <e.icon size={19} className="flex-shrink-0" />
                  <span className={hideWhenCollapsed}>{e.label}</span>
                </span>
                {isOpen ? <ChevronDown size={14} className={hideWhenCollapsed} /> : <ChevronRight size={14} className={hideWhenCollapsed} />}
              </button>

              {isOpen && (
                <div className={cn('ml-9 mt-1 space-y-1 border-l border-white/15 pl-4 py-1 transition-all duration-300', collapsed && 'lg:ml-0 lg:pl-0 lg:border-l-0')}>
                  {visibleSubs(e, e.items).map((sub) => (
                    <Link key={sub.id} href={sub.href} className={subClass(linkActive(pathname, sub))} onClick={onCloseMobile} title={collapsed ? sub.label : undefined}>
                      <sub.icon size={14} className="flex-shrink-0" />
                      <span className={hideWhenCollapsed}>{sub.label}</span>
                    </Link>
                  ))}

                  {e.nested && (
                    <div className={cn('pt-1', hideWhenCollapsed)}>
                      <button
                        type="button"
                        onClick={() => setOpen((o) => ({ ...o, [e.nested!.id]: !o[e.nested!.id] }))}
                        className={cn(
                          'w-full flex items-center justify-between gap-2 py-2 text-sm transition-all duration-200',
                          e.nested.items.some((i) => linkActive(pathname, i)) ? 'text-white font-semibold' : 'text-primary-200/80 font-medium hover:text-white',
                        )}
                        aria-expanded={!!open[e.nested.id] || !!q}
                      >
                        <span className="flex items-center gap-2">
                          <e.nested.icon size={14} className="flex-shrink-0" />
                          <span>{e.nested.label}</span>
                        </span>
                        {open[e.nested.id] || q ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                      </button>
                      {(open[e.nested.id] || !!q) && (
                        <div className="ml-4 mt-1 space-y-1 border-l border-white/10 pl-3 py-1">
                          {visibleSubs(e, e.nested.items).map((sub) => {
                            const subActive = linkActive(pathname, sub);
                            return (
                              <Link
                                key={sub.id}
                                href={sub.href}
                                onClick={onCloseMobile}
                                className={cn(
                                  'flex items-center gap-2 py-1.5 text-sm transition-all duration-200',
                                  subActive ? 'text-white font-semibold' : 'text-primary-200/80 font-medium hover:text-white',
                                )}
                              >
                                <sub.icon size={13} className="flex-shrink-0" />
                                <span>{sub.label}</span>
                                {subActive && <span className="ml-auto w-1.5 h-1.5 bg-accent-400 rounded-full" />}
                              </Link>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* Super Admin link (platform staff only) */}
      {me?.isSuperAdmin && (
        <div className={cn('px-4 py-2 border-t border-white/10 transition-all duration-300', collapsed && 'lg:px-2')}>
          <Link
            href="/super-admin"
            onClick={onCloseMobile}
            className={cn('flex items-center gap-3 text-accent-300 hover:text-white w-full p-2.5 rounded-lg transition-colors hover:bg-white/10 font-medium text-sm', collapsed && 'lg:justify-center')}
            title={collapsed ? 'Super Admin' : undefined}
          >
            <ShieldCheck size={18} />
            <span className={hideWhenCollapsed}>Super Admin</span>
          </Link>
        </div>
      )}

      {/* Footer clock */}
      <div className={cn('px-4 py-3 border-t border-white/10 transition-all duration-300', hideWhenCollapsed)}>
        <FooterClock />
      </div>

      {/* Log out */}
      <div className={cn('p-4 border-t border-white/10 transition-all duration-300', collapsed && 'lg:px-2')}>
        <button
          type="button"
          onClick={onLogout}
          className={cn('flex items-center gap-3 text-primary-200 hover:text-white w-full p-3 rounded-lg transition-colors hover:bg-white/10 font-medium text-sm', collapsed && 'lg:justify-center')}
          title={collapsed ? 'Log Out' : undefined}
        >
          <LogOut size={19} />
          <span className={hideWhenCollapsed}>Log Out System</span>
        </button>
      </div>
    </aside>
  );
}
