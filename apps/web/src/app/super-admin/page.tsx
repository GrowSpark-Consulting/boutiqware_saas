'use client';

import { useQuery } from '@tanstack/react-query';
import { Building2, ChevronRight, Loader2, Search, Store, Users, ShoppingBag, PauseCircle, BadgeCheck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { get } from '@/lib/api';
import { dateShort, dateTime } from '@/lib/format';
import { useDebounced } from '@/lib/hooks';
import { useMe } from '@/lib/queries';
import { card, inp, selectCls } from '@/lib/styles';
import { Pagination } from '@/components/ui/pagination';
import { ORG_PLAN_BADGE, ORG_STATUS_BADGE, ORG_STATUS_LABEL, PLAN_LABEL, SuperAdminShell } from '@/components/super-admin/shell';

interface AdminOrgRow {
  id: string;
  name: string;
  slug: string;
  plan: string;
  status: string;
  trialEndsAt: string | null;
  onboardingDone: boolean;
  businessType: string | null;
  createdAt: string;
  ownerName: string | null;
  ownerEmail: string | null;
  phone: string | null;
  customers: number;
  orders: number;
  totalOrdersTaken: number;
  staff: number;
  branches: number;
  lastActivityAt: string | null;
  subscriptionStatus: string | null;
  trial: { orderLimit: number; ordersUsed: number; ordersLeft: number; ended: boolean } | null;
}

interface AdminOrgsResp {
  data: AdminOrgRow[];
  total: number;
  page: number;
  pageSize: number;
  stats: {
    shops: number;
    active: number;
    suspended: number;
    pastDue: number;
    onTrial: number;
    paying: number;
  };
}

function ShopsDirectory() {
  const { data: me } = useMe();
  const [search, setSearch] = useState('');
  const [plan, setPlan] = useState('all');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const debounced = useDebounced(search, 350);

  const q = useQuery({
    queryKey: ['super-admin', 'orgs', { search: debounced, plan, status, page }],
    queryFn: () =>
      get<AdminOrgsResp>('/admin/orgs', {
        search: debounced || undefined,
        plan: plan !== 'all' ? plan : undefined,
        status: status !== 'all' ? status : undefined,
        page,
        pageSize: 20,
      }),
    enabled: !!me?.isSuperAdmin,
  });

  const stats = q.data?.stats;
  const rows = q.data?.data ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-ink-900">Shops</h1>
          <p className="text-sm text-ink-600 mt-0.5">Manage subscriptions, account profile details, and order statuses across every shop.</p>
        </div>
      </div>

      {/* KPI summary */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <StatTile icon={<Building2 size={18} />} label="Total shops" value={stats?.shops} tone="primary" />
        <StatTile icon={<BadgeCheck size={18} />} label="Active" value={stats?.active} tone="success" />
        <StatTile icon={<Store size={18} />} label="On trial" value={stats?.onTrial} tone="warning" />
        <StatTile icon={<ShoppingBag size={18} />} label="Paying" value={stats?.paying} tone="accent" />
        <StatTile icon={<PauseCircle size={18} />} label="Suspended / Past due" value={stats ? stats.suspended + stats.pastDue : undefined} tone="danger" />
      </div>

      {/* Filters */}
      <div className={`${card} p-4 flex flex-col sm:flex-row gap-3`}>
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search shop name, slug, owner name or email…"
            className={`${inp} pl-9`}
          />
        </div>
        <select
          value={plan}
          onChange={(e) => {
            setPlan(e.target.value);
            setPage(1);
          }}
          className={selectCls}
          aria-label="Filter by plan"
        >
          <option value="all">All plans</option>
          <option value="trial">Free Trial</option>
          <option value="starter">Starter</option>
          <option value="growth">Growth</option>
          <option value="pro">Pro</option>
        </select>
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className={selectCls}
          aria-label="Filter by status"
        >
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="past_due">Past due</option>
          <option value="suspended">Suspended</option>
        </select>
      </div>

      {/* Table (desktop) & cards (phone) */}
      <div className={`${card} overflow-hidden`}>
        {q.isLoading ? (
          <div className="flex items-center justify-center py-16 text-ink-500">
            <Loader2 className="animate-spin mr-2" size={18} /> Loading shops…
          </div>
        ) : q.isError ? (
          <div className="p-6 text-sm font-semibold text-danger-700 bg-danger-50">Could not load shops. Please try again.</div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center text-sm text-ink-500">No shops match your filters.</div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-ink-50 border-b border-ink-200 text-xs font-semibold text-ink-600 uppercase tracking-wide">
                  <tr>
                    <th className="text-left px-4 py-3">Shop</th>
                    <th className="text-left px-4 py-3">Owner</th>
                    <th className="text-left px-4 py-3">Plan</th>
                    <th className="text-left px-4 py-3">Status</th>
                    <th className="text-right px-4 py-3">Customers</th>
                    <th className="text-right px-4 py-3">Orders</th>
                    <th className="text-right px-4 py-3">Staff</th>
                    <th className="text-left px-4 py-3">Last activity</th>
                    <th className="text-right px-4 py-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-ink-50/70 transition-colors">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-ink-900">{r.name}</div>
                        <div className="text-xs text-ink-500">{r.slug} · Joined {dateShort(r.createdAt)}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-ink-800">{r.ownerName || '—'}</div>
                        <div className="text-xs text-ink-500">{r.ownerEmail || '—'}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${ORG_PLAN_BADGE[r.plan] ?? 'bg-ink-100 text-ink-700'}`}>
                          {PLAN_LABEL[r.plan] ?? r.plan}
                        </span>
                        {r.trial && (
                          <div className={`text-[11px] mt-1 font-medium ${r.trial.ended ? 'text-danger-600' : 'text-ink-500'}`}>
                            {r.trial.ordersUsed}/{r.trial.orderLimit} orders
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${ORG_STATUS_BADGE[r.status] ?? 'bg-ink-100 text-ink-700'}`}>
                          {ORG_STATUS_LABEL[r.status] ?? r.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-ink-700">{r.customers}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-ink-700">{r.orders}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-ink-700">{r.staff}</td>
                      <td className="px-4 py-3 text-xs text-ink-500 whitespace-nowrap">{r.lastActivityAt ? dateTime(r.lastActivityAt) : '—'}</td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          href={`/super-admin/${r.id}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-primary-50 hover:bg-primary-100 text-primary-700 px-3 py-1.5 text-xs font-semibold transition"
                        >
                          Manage <ChevronRight size={14} />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-ink-100">
              {rows.map((r) => (
                <Link key={r.id} href={`/super-admin/${r.id}`} className="block p-4 hover:bg-ink-50 transition">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-ink-900 truncate">{r.name}</p>
                      <p className="text-xs text-ink-500 truncate">{r.ownerEmail || r.slug}</p>
                    </div>
                    <span className={`shrink-0 inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${ORG_STATUS_BADGE[r.status] ?? 'bg-ink-100 text-ink-700'}`}>
                      {ORG_STATUS_LABEL[r.status] ?? r.status}
                    </span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-ink-600">
                    <span className={`inline-flex rounded-full px-2 py-0.5 font-semibold ${ORG_PLAN_BADGE[r.plan] ?? 'bg-ink-100 text-ink-700'}`}>
                      {PLAN_LABEL[r.plan] ?? r.plan}
                    </span>
                    {r.trial && <span>{r.trial.ordersUsed}/{r.trial.orderLimit} free orders</span>}
                    <span className="inline-flex items-center gap-1"><Users size={12} /> {r.customers}</span>
                    <span className="inline-flex items-center gap-1"><ShoppingBag size={12} /> {r.orders}</span>
                  </div>
                </Link>
              ))}
            </div>

            {q.data && (
              <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} noun="shops" onPage={setPage} />
            )}
          </>
        )}
      </div>
    </div>
  );
}

function StatTile({
  icon,
  label,
  value,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: number | undefined;
  tone: 'primary' | 'success' | 'warning' | 'accent' | 'danger';
}) {
  const bg = {
    primary: 'bg-primary-50 text-primary-700',
    success: 'bg-success-50 text-success-700',
    warning: 'bg-warning-50 text-warning-700',
    accent: 'bg-accent-50 text-accent-700',
    danger: 'bg-danger-50 text-danger-700',
  }[tone];
  return (
    <div className={`${card} p-4 flex items-center gap-3`}>
      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${bg}`}>{icon}</div>
      <div className="min-w-0">
        <p className="text-xs font-medium text-ink-500 truncate">{label}</p>
        <p className="text-xl font-bold text-ink-900 tabular-nums">{value ?? '—'}</p>
      </div>
    </div>
  );
}

export default function SuperAdminPage() {
  return (
    <SuperAdminShell>
      <ShopsDirectory />
    </SuperAdminShell>
  );
}
