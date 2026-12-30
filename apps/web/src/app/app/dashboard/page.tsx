'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useQuery, useQueryClient, useIsFetching } from '@tanstack/react-query';
import {
  AlertTriangle, ArrowRight, Calendar, Check, ChevronDown, Clock, IndianRupee, Loader, Package, PackageCheck,
  RefreshCw, Shield, ShoppingCart, Sparkles, TrendingUp, Truck, UserPlus, Users, Wallet,
} from 'lucide-react';
import {
  CartesianGrid, Line, LineChart, RadialBar, RadialBarChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { get } from '@/lib/api';
import { cn } from '@/lib/utils';
import { dateShort, inr, inrCompact, ORDER_STATUS_BG, PAYMENT_BADGE, statusLabel, formatRange } from '@/lib/format';
import { CHART } from '@/lib/theme';

type RangeKey = 'today' | 'week' | 'month' | 'custom';
interface RangeState { range: RangeKey; from: string; to: string }

/* ---------- API shapes (apps/api dashboard.service.ts) ---------- */
interface Summary {
  range: string; from: string; to: string;
  revenue: { totalRevenuePaise: number; totalExpensePaise: number; netProfitPaise: number };
  orders: {
    total: number; inRange: number; overdue: number; dueToday: number; ready: number;
    rangePending: number; rangeProgress: number; rangeReady: number; rangeDelivered: number;
    paymentBreakdown: { status: string; count: number }[];
  };
  receivables: { outstandingMinPaise: number; outstandingMaxPaise: number };
}
interface Trend {
  chartData: { key: string; label: string; revenuePaise: number; expensePaise: number }[];
  summary: { totalRevenuePaise: number; totalExpensePaise: number; netProfitPaise: number };
}
interface OrderRow {
  id: string; code: string; status: string; customerName: string; customerCode: string;
  deliveryDate: string | null; daysLeft: number | null; dueLabel: string; paymentStatus: string;
  balanceMinPaise: number; balanceMaxPaise: number; garments: { id: string; name: string; quantity: number }[];
}
interface PipelineStage { key: string; label: string; shortLabel: string; status: 'COMPLETED' | 'IN_PROGRESS' | 'DELAYED' | 'NOT_STARTED' }
interface PipelineOrder {
  orderId: string; code: string; customerName: string; garmentNames: string[]; garmentCount: number; dueDate: string;
  category: 'upcoming' | 'overdue'; delayDays: number; isHighPriority: boolean; currentStageLabel: string;
  stages: PipelineStage[]; assignments: { workerName: string; stage: string; assignedAt: string | null }[];
}
interface Pipeline { total: number; upcoming: number; overdue: number; orders: PipelineOrder[] }
interface Workers {
  workers: { id: string; code: string; name: string; type: string; openStages: number; completedInRange: number }[];
}
interface Ready { count: number; toCollectMaxPaise: number; orders: OrderRow[] }

const RANGE_LABEL: Record<RangeKey, string> = { today: 'Today', week: 'This Week', month: 'This Month', custom: 'Custom' };
const TREND_BADGE: Record<RangeKey, string> = { today: 'Today (Hourly)', week: 'This Week', month: 'This Month', custom: 'Custom' };

function rangeQuery(r: RangeState) {
  return r.range === 'custom' ? { from: r.from, to: r.to } : { range: r.range };
}

const card = 'bg-white rounded-2xl p-5 lg:p-6 shadow-sm border border-ink-100';

export default function DashboardPage() {
  const qc = useQueryClient();
  const [r, setR] = useState<RangeState>({ range: 'month', from: '', to: '' });
  const [picker, setPicker] = useState(false);
  const [custom, setCustom] = useState({ from: '', to: '' });
  // Set after mount: the page is prerendered, so server and browser clocks must not both render.
  const [refreshedAt, setRefreshedAt] = useState<Date | null>(null);
  useEffect(() => setRefreshedAt(new Date()), []);
  const fetching = useIsFetching({ queryKey: ['dashboard'] }) > 0;
  const rk = [r.range, r.from, r.to];
  const q = rangeQuery(r);

  const summary = useQuery({ queryKey: ['dashboard', 'summary', ...rk], queryFn: () => get<Summary>('/dashboard/summary', q) });
  const trend = useQuery({ queryKey: ['dashboard', 'trend', ...rk], queryFn: () => get<Trend>('/dashboard/revenue-trend', q) });
  const recent = useQuery({ queryKey: ['dashboard', 'recent'], queryFn: () => get<OrderRow[]>('/dashboard/recent-orders', { limit: 5 }) });
  const pipeline = useQuery({ queryKey: ['dashboard', 'pipeline'], queryFn: () => get<Pipeline>('/dashboard/delivery-pipeline') });
  const workers = useQuery({ queryKey: ['dashboard', 'workers', ...rk], queryFn: () => get<Workers>('/dashboard/worker-summary', q) });
  const ready = useQuery({ queryKey: ['dashboard', 'ready'], queryFn: () => get<Ready>('/dashboard/ready-to-deliver') });

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['dashboard'] });
    setRefreshedAt(new Date());
  };
  const choose = (range: RangeKey) => {
    setPicker(false);
    setR({ range, from: '', to: '' });
  };
  const applyCustom = () => {
    if (!custom.from || !custom.to) return;
    setR({ range: 'custom', from: custom.from, to: custom.to });
    setPicker(false);
  };
  const showing = r.range === 'custom' ? `Custom (${r.from} to ${r.to})` : RANGE_LABEL[r.range];

  return (
    <div className="max-w-7xl mx-auto">
      {/* Header card (live desktop header; shown on all sizes here) */}
      <div className="mb-6 lg:mb-8 bg-white p-4 sm:p-6 rounded-2xl shadow-sm border border-ink-100">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <h1 className="text-xl sm:text-2xl font-bold text-ink-800">Admin Dashboard</h1>
              <span className="bg-primary-50 text-primary-700 px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1 border border-primary-100">
                <Shield size={12} /> Admin
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-500">
              <p className="flex items-center gap-1.5">
                <Calendar size={14} className="text-ink-500" />
                {refreshedAt?.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
              </p>
              <div className="hidden sm:block w-1 h-1 rounded-full bg-ink-300" />
              <p className="flex items-center gap-1.5">
                <Clock size={14} className="text-ink-500" />
                Last refreshed: {refreshedAt?.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 bg-ink-50 p-1.5 rounded-xl border border-ink-100 self-start md:self-auto">
            {(['today', 'week', 'month'] as const).map((k) => (
              <button
                key={k}
                onClick={() => choose(k)}
                className={cn(
                  'px-3 sm:px-4 py-2 text-sm rounded-lg font-semibold transition-all',
                  r.range === k && !picker ? 'bg-primary-600 text-white shadow-md' : 'text-ink-600 hover:bg-white hover:text-ink-800 hover:shadow-sm',
                )}
              >
                {RANGE_LABEL[k]}
              </button>
            ))}
            <div className="hidden sm:block w-px h-6 bg-ink-200 mx-1" />
            <button
              onClick={() => setPicker((p) => !p)}
              className={cn(
                'px-3 sm:px-4 py-2 text-sm rounded-lg font-semibold transition-all flex items-center gap-1.5',
                picker || r.range === 'custom' ? 'bg-primary-600 text-white shadow-md' : 'text-ink-600 hover:bg-white hover:text-ink-800 hover:shadow-sm',
              )}
            >
              <Calendar size={14} /> Custom
            </button>
            <button
              onClick={refresh}
              className="p-2 bg-white text-ink-500 hover:text-primary-600 border border-ink-200 hover:border-primary-200 shadow-sm rounded-lg transition-all ml-1"
              title="Refresh Data"
            >
              <RefreshCw size={16} className={fetching ? 'animate-spin text-primary-600' : ''} />
            </button>
          </div>
        </div>
        {picker && (
          <div className="mt-4 bg-white p-4 rounded-xl shadow-sm border border-primary-100">
            <div className="flex flex-wrap items-end gap-4">
              <div>
                <label className="block text-xs font-medium text-ink-500 mb-1">Start Date</label>
                <input type="date" value={custom.from} max={custom.to || undefined} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))}
                  className="px-3 py-2 border border-ink-200 rounded-lg focus:ring-2 focus:ring-primary-500 outline-none" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-500 mb-1">End Date</label>
                <input type="date" value={custom.to} min={custom.from || undefined} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))}
                  className="px-3 py-2 border border-ink-200 rounded-lg focus:ring-2 focus:ring-primary-500 outline-none" />
              </div>
              <button onClick={applyCustom} disabled={!custom.from || !custom.to}
                className="px-4 py-2 bg-primary-600 text-white rounded-lg font-medium hover:bg-primary-700 transition-all disabled:opacity-50">
                Apply Range
              </button>
              <button onClick={() => setPicker(false)} className="px-4 py-2 bg-ink-100 text-ink-600 rounded-lg font-medium hover:bg-ink-200 transition-all">
                Cancel
              </button>
            </div>
          </div>
        )}
        <p className="text-xs text-primary-600 mt-2">Showing: {showing}</p>
      </div>

      <QuickActions />
      <KpiCards s={summary.data} ready={ready.data} rangeLabel={RANGE_LABEL[r.range]} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6 lg:mb-8">
        <RevenueTrend t={trend.data} loading={trend.isLoading} badge={TREND_BADGE[r.range]} />
        <div className="lg:col-span-1 flex flex-col gap-6">
          <OrderRadial s={summary.data} loading={summary.isLoading} range={r.range} onRange={choose} />
          <RecentOrders rows={recent.data} />
        </div>
      </div>

      <DeliveryPipeline data={pipeline.data} />
      <WorkerSummary data={workers.data} />
      <ReadyToDeliver data={ready.data} loading={ready.isLoading} />
    </div>
  );
}

/* ---------- Quick actions (live QuickActionsSection; Appointments replaced by Billing) ---------- */
function QuickActions() {
  const router = useRouter();
  const actions = [
    { label: 'Add Customer', icon: UserPlus, desc: 'Register a new client', href: '/app/customers/new' },
    { label: 'Create Order', icon: ShoppingCart, desc: 'Start a new workflow', href: '/app/orders/new' },
    { label: 'Record Payment', icon: Wallet, desc: 'Collect a balance', href: '/app/billing' },
    { label: 'Inventory', icon: Package, desc: 'Manage shop stock', href: '/app/products' },
  ];
  return (
    <div className="mb-6 lg:mb-8">
      <h2 className="text-lg font-bold text-ink-800 mb-4 px-1">Quick Actions</h2>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {actions.map((a) => (
          <button key={a.label} onClick={() => router.push(a.href)}
            className="flex flex-col items-center justify-center p-4 rounded-2xl border border-ink-200 bg-white shadow-sm hover:shadow-md hover:border-primary-300 transition-all duration-200 group relative overflow-hidden">
            <div className="w-12 h-12 mb-3 rounded-full flex items-center justify-center bg-primary-50 text-primary-700 group-hover:bg-primary-600 group-hover:text-white transition-colors duration-200 relative z-10">
              <a.icon size={22} strokeWidth={2.5} />
            </div>
            <h3 className="font-bold text-ink-700 text-sm mb-1 relative z-10">{a.label}</h3>
            <p className="text-[10px] text-ink-500 font-medium text-center leading-tight relative z-10 hidden sm:block">{a.desc}</p>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ---------- KPI cards ---------- */
function KpiCards({ s, ready, rangeLabel }: { s?: Summary; ready?: Ready; rangeLabel: string }) {
  const router = useRouter();
  const pay = (k: string) => s?.orders.paymentBreakdown.find((p) => p.status === k)?.count ?? 0;
  const shell = 'cursor-pointer rounded-2xl p-5 lg:p-6 flex flex-col justify-between h-[160px] transition-transform hover:-translate-y-1';
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5 lg:gap-6 mb-6 lg:mb-8">
      <div onClick={() => router.push('/app/banking/overview')}
        className={cn(shell, 'bg-primary-800 shadow-card relative overflow-hidden')}>
        <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur-md flex items-center justify-center border border-white/10 relative z-10">
          <IndianRupee className="text-white w-5 h-5" />
        </div>
        <div className="relative z-10 mt-auto">
          <h3 className="text-white/80 font-medium text-sm mb-1">Total Revenue</h3>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-bold text-white tracking-tight">{s ? inr(s.revenue.totalRevenuePaise) : '—'}</span>
            <span className="text-white/70 text-[10px] leading-tight">{rangeLabel}</span>
          </div>
        </div>
        <div className="absolute -bottom-10 -right-10 w-32 h-32 bg-white/10 rounded-full blur-2xl" />
      </div>

      <div onClick={() => router.push('/app/orders')} className={cn(shell, 'bg-white shadow-sm border border-ink-100')}>
        <h3 className="text-ink-700 font-semibold text-sm">Total Orders</h3>
        <span className="text-3xl font-bold text-ink-800 tracking-tight">{s ? s.orders.total.toLocaleString('en-IN') : '—'}</span>
        <div className="flex flex-wrap gap-2 mt-auto">
          {(['pending', 'partial', 'paid'] as const).map((k) => (
            <span key={k} className={cn('text-[10px] font-bold px-2 py-1 rounded-md', PAYMENT_BADGE[k]!.cls)}>
              {PAYMENT_BADGE[k]!.label}: {pay(k)}
            </span>
          ))}
        </div>
      </div>

      <div onClick={() => router.push('/app/orders?status=__overdue')} className={cn(shell, 'bg-white shadow-sm border border-ink-100')}>
        <div className="flex justify-between items-start">
          <h3 className="text-ink-700 font-semibold text-sm">Overdue Orders</h3>
          {!!s?.orders.dueToday && (
            <div className="px-2 py-1 bg-warning-50 text-warning-700 text-[11px] font-bold rounded-full">{s.orders.dueToday} due today</div>
          )}
        </div>
        <span className="text-3xl font-bold text-ink-800 tracking-tight">{s ? s.orders.overdue : '—'}</span>
        <div className="mt-auto">
          {s && s.orders.overdue > 0 ? (
            <span className="inline-flex items-center gap-1 bg-danger-100 text-danger-700 text-[10px] font-bold px-2.5 py-1 rounded-md">
              <AlertTriangle size={12} strokeWidth={3} /> Critical
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 bg-success-100 text-success-800 text-[10px] font-bold px-2.5 py-1 rounded-md">
              <Check size={12} strokeWidth={3} /> On track
            </span>
          )}
        </div>
      </div>

      <div onClick={() => router.push('/app/orders?status=ready-to-delivery')} className={cn(shell, 'bg-white shadow-sm border border-ink-100')}>
        <h3 className="text-ink-700 font-semibold text-sm">Ready to Deliver</h3>
        <span className="text-3xl font-bold text-ink-800 tracking-tight">{ready ? ready.count : '—'}</span>
        <div className="mt-auto border border-ink-200 rounded-lg px-3 py-1.5 inline-flex items-center gap-2 self-start bg-ink-50">
          <IndianRupee size={14} className="text-primary-600" />
          <span className="text-[11px] font-bold text-ink-600">To collect: {ready ? inr(ready.toCollectMaxPaise) : '—'}</span>
        </div>
      </div>
    </div>
  );
}

/* ---------- Revenue trend ---------- */
function RevenueTrend({ t, loading, badge }: { t?: Trend; loading: boolean; badge: string }) {
  const hasData = !!t && t.chartData.some((p) => p.revenuePaise || p.expensePaise);
  return (
    <div className="lg:col-span-2 bg-white rounded-2xl p-5 lg:p-6 shadow-sm border border-ink-100 flex flex-col min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
        <h2 className="text-lg font-bold text-ink-800 flex items-center gap-2">
          <TrendingUp size={20} className="text-primary-600" />
          <span>Revenue Trend</span>
          <span className="text-[10px] bg-primary-50 text-primary-600 px-2.5 py-1 rounded-full font-bold">{badge}</span>
        </h2>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 bg-primary-600 rounded-full" /><span className="text-xs font-semibold text-ink-600">Revenue</span></div>
          <div className="flex items-center gap-1.5"><div className="w-2.5 h-2.5 bg-danger-500 rounded-full" /><span className="text-xs font-semibold text-ink-600">Expense</span></div>
        </div>
      </div>
      {loading ? (
        <div className="flex-1 min-h-[300px] flex items-center justify-center">
          <Loader size={24} className="animate-spin text-primary-600" />
          <span className="ml-2 text-sm text-ink-500">Loading chart...</span>
        </div>
      ) : hasData ? (
        <div className="flex-1 flex flex-col">
          <div className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={t!.chartData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={CHART.grid} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: CHART.axis }} axisLine={false} tickLine={false} dy={10} minTickGap={12} />
                <YAxis tick={{ fontSize: 11, fill: CHART.axis }} tickFormatter={(v: number) => inrCompact(v)} axisLine={false} tickLine={false} dx={-10} width={64} />
                <Tooltip
                  contentStyle={{ borderRadius: '10px', border: `1px solid ${CHART.grid}`, boxShadow: '0 8px 20px -6px rgba(16,24,40,0.12)', fontSize: 12 }}
                  formatter={(v) => inr(Number(v))}
                />
                <Line type="monotone" dataKey="revenuePaise" name="Revenue" stroke={CHART.revenue} strokeWidth={3}
                  dot={{ r: 4, strokeWidth: 2, fill: CHART.surface, stroke: CHART.revenue }} activeDot={{ r: 6, fill: CHART.revenue, stroke: CHART.surface, strokeWidth: 2 }} />
                <Line type="monotone" dataKey="expensePaise" name="Expense" stroke={CHART.expense} strokeWidth={3}
                  dot={{ r: 4, strokeWidth: 2, fill: CHART.surface, stroke: CHART.expense }} activeDot={{ r: 6, fill: CHART.expense, stroke: CHART.surface, strokeWidth: 2 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-6">
            <div className="bg-white border border-ink-100 p-4 rounded-2xl shadow-sm">
              <p className="text-xs font-bold text-ink-500 uppercase tracking-wider mb-1">Total Revenue</p>
              <p className="text-xl font-bold text-primary-600 break-words">{inr(t!.summary.totalRevenuePaise)}</p>
            </div>
            <div className="bg-danger-50 border border-danger-200 p-4 rounded-2xl shadow-sm">
              <p className="text-xs font-bold text-danger-400 uppercase tracking-wider mb-1">Total Expense</p>
              <p className="text-xl font-bold text-danger-600 break-words">{inr(t!.summary.totalExpensePaise)}</p>
            </div>
            <div className="bg-success-50 border border-success-200 p-4 rounded-2xl shadow-sm">
              <p className="text-xs font-bold text-success-400 uppercase tracking-wider mb-1">Net Profit</p>
              <p className="text-xl font-bold text-success-600 break-words">{inr(t!.summary.netProfitPaise)}</p>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-[300px] flex items-center justify-center text-ink-500 flex-col gap-3">
          <TrendingUp size={40} className="text-ink-200" />
          <p className="text-sm font-medium">No revenue data available</p>
        </div>
      )}
    </div>
  );
}

/* ---------- Order radial ---------- */
function OrderRadial({ s, loading, range, onRange }: { s?: Summary; loading: boolean; range: RangeKey; onRange: (r: RangeKey) => void }) {
  const [open, setOpen] = useState(false);
  const o = s?.orders;
  const pending = o?.rangePending ?? 0;
  const done = o?.rangeDelivered ?? 0;
  const progress = o?.rangeProgress ?? 0;
  const data = [
    { name: 'Pending', count: pending, fill: CHART.revenue },
    { name: 'Completed', count: done, fill: CHART.profit },
    { name: 'Progress', count: progress, fill: CHART.muted },
  ];
  return (
    <div className={cn(card, 'flex flex-col justify-between')}>
      <div className="flex items-center justify-between mb-4 relative">
        <h2 className="text-lg font-bold text-ink-800">Order</h2>
        <div className="relative">
          <button onClick={() => setOpen((v) => !v)}
            className="text-xs font-bold text-ink-500 bg-ink-50 px-3 py-1.5 rounded-full border border-ink-100 flex items-center gap-1 hover:bg-ink-100 transition-colors">
            {RANGE_LABEL[range]} <ChevronDown size={12} />
          </button>
          {open && (
            <div className="absolute right-0 top-full mt-1 bg-white border border-ink-100 rounded-xl shadow-lg z-10 w-32 py-1 overflow-hidden">
              {(['today', 'week', 'month'] as const).map((k) => (
                <div key={k} onClick={() => { onRange(k); setOpen(false); }}
                  className={cn('px-4 py-2 text-xs font-semibold cursor-pointer hover:bg-ink-50', range === k ? 'text-primary-600 bg-primary-50' : 'text-ink-600')}>
                  {RANGE_LABEL[k]}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      {loading ? (
        <div className="h-48 flex items-center justify-center flex-col text-ink-500 gap-2">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
          <p className="text-xs font-medium">Loading...</p>
        </div>
      ) : o && o.inRange > 0 ? (
        <div className="flex flex-col items-center">
          <div className="h-48 w-full relative">
            <ResponsiveContainer width="100%" height="100%">
              <RadialBarChart cx="50%" cy="50%" innerRadius="30%" outerRadius="100%" barSize={12} data={data}>
                <RadialBar background dataKey="count" cornerRadius={10} />
                <Tooltip />
              </RadialBarChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex items-center justify-center flex-col pointer-events-none">
              <span className="text-2xl font-bold text-ink-800">{o.inRange}</span>
              <span className="text-[10px] font-bold text-ink-500 uppercase">Orders</span>
            </div>
          </div>
          <div className="flex justify-center gap-4 mt-2 flex-wrap">
            {data.map((d) => (
              <div key={d.name} className="flex items-center gap-1.5">
                <div className="w-2.5 h-2.5 rounded-full" style={{ background: d.fill }} />
                <span className="text-xs font-bold text-ink-600">{d.name}: {d.count}</span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="h-48 flex items-center justify-center flex-col text-ink-500 gap-2">
          <Package size={32} className="text-ink-200" />
          <p className="text-xs font-medium">No orders for this period</p>
        </div>
      )}
    </div>
  );
}

/* ---------- Recent orders ---------- */
function RecentOrders({ rows }: { rows?: OrderRow[] }) {
  return (
    <div className={cn(card, 'flex-1 flex flex-col min-w-0')}>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-bold text-ink-800 flex items-center gap-2">
          <ShoppingCart size={18} className="text-primary-600" /> <span>Recent Orders</span>
        </h2>
        <Link href="/app/orders" className="text-xs font-bold text-ink-500 bg-ink-50 px-3 py-1.5 rounded-full border border-ink-100 flex items-center gap-1 hover:bg-ink-100 transition-colors">
          View All <ArrowRight size={12} />
        </Link>
      </div>
      <div className="overflow-x-auto flex-1">
        <table className="w-full text-left border-collapse min-w-[300px]">
          <thead>
            <tr className="border-b border-ink-100">
              <th className="pb-3 text-xs font-bold text-ink-500 uppercase">Order ID</th>
              <th className="pb-3 text-xs font-bold text-ink-500 uppercase">Customer</th>
              <th className="pb-3 text-xs font-bold text-ink-500 uppercase text-right">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows && rows.length > 0 ? (
              rows.slice(0, 5).map((o) => (
                <tr key={o.id} className="border-b border-ink-50 last:border-0 hover:bg-ink-50/50 transition-colors">
                  <td className="py-3 pr-2">
                    <Link href={`/app/orders/${o.id}`} className="text-xs xl:text-sm font-bold text-primary-600 hover:underline whitespace-nowrap">#{o.code}</Link>
                  </td>
                  <td className="py-3 pr-2">
                    <span className="text-sm font-semibold text-ink-800 truncate block max-w-[90px] xl:max-w-[120px]">{o.customerName}</span>
                  </td>
                  <td className="py-3 text-right">
                    <span className={cn('text-[10px] px-2.5 py-1 rounded-md font-bold whitespace-nowrap uppercase', ORDER_STATUS_BG[o.status] ?? 'bg-ink-100 text-ink-700')}>
                      {statusLabel(o.status)}
                    </span>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={3} className="text-center py-6">
                  <ShoppingCart size={24} className="text-ink-200 mx-auto mb-2" />
                  <p className="text-xs text-ink-500 font-medium">No recent orders</p>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------- Delivery pipeline (live DeliveryPipelineSection) ---------- */
const STAGE_STATE = { COMPLETED: 'completed', IN_PROGRESS: 'active', DELAYED: 'delayed', NOT_STARTED: 'pending' } as const;
const scroller = 'overflow-y-auto pr-2 [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-track]:bg-ink-50 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-ink-200';

function StageNode({ stage, isLast }: { stage: PipelineStage; isLast: boolean }) {
  const state = STAGE_STATE[stage.status];
  return (
    <div className="flex items-center flex-1 min-w-0">
      <div className="flex flex-col items-center flex-1 min-w-[52px] sm:min-w-[72px]">
        <div className={cn(
          'relative z-10 flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full border-2 text-[10px] sm:text-xs font-bold transition-all duration-300',
          state === 'completed' ? 'border-success-400 bg-success-500 text-white shadow-md'
            : state === 'active' ? 'border-secondary-400 bg-secondary-600 text-white shadow-lg ring-4 ring-secondary-400/25 animate-pulse'
              : state === 'delayed' ? 'border-danger-300 bg-danger-50 text-danger-500'
                : 'border-ink-200 bg-ink-50 text-ink-500',
        )}>
          {state === 'completed' ? <Check className="h-3.5 w-3.5 sm:h-4 sm:w-4" strokeWidth={3} />
            : state === 'delayed' ? <AlertTriangle className="h-3.5 w-3.5 sm:h-4 sm:w-4" strokeWidth={2.5} />
              : stage.shortLabel}
        </div>
        <span title={stage.label} className={cn(
          'mt-1.5 max-w-[72px] truncate text-center text-[9px] sm:text-[10px] font-semibold leading-tight',
          state === 'completed' ? 'text-success-700' : state === 'active' ? 'text-secondary-700' : state === 'delayed' ? 'text-danger-600' : 'text-ink-500',
        )}>
          {stage.label}
        </span>
      </div>
      {!isLast && (
        <div aria-hidden className={cn('mx-0.5 h-0.5 flex-1 min-w-[8px] rounded-full', state === 'completed' ? 'bg-success-400' : 'bg-ink-200')} />
      )}
    </div>
  );
}

function PipelineRow({ m }: { m: PipelineOrder }) {
  const router = useRouter();
  const href = `/app/orders/${m.orderId}`;
  const names = m.garmentNames;
  const product = names.length > 0 && names.length <= 2 ? names.join(' & ') : names.length > 2 ? `${names.length} garments` : 'Garment';
  const visible = m.assignments.slice(0, 3);
  const overflow = m.assignments.length - visible.length;
  return (
    <div onClick={() => router.push(href)}
      className="group cursor-pointer rounded-xl border border-ink-100 bg-white p-4 shadow-sm transition-all duration-300 hover:border-secondary-100 hover:shadow-md">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={href} onClick={(e) => e.stopPropagation()} className="font-mono text-xs font-bold text-secondary-700 hover:text-secondary-900 sm:text-sm">{m.code}</Link>
            {m.isHighPriority && (
              <span className="inline-flex items-center gap-1 rounded-full bg-warning-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-warning-800 ring-1 ring-warning-200/80">
                <Sparkles className="h-3 w-3" /> Priority
              </span>
            )}
            {m.category === 'overdue' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-danger-50 px-2 py-0.5 text-[10px] font-bold text-danger-700 ring-1 ring-danger-200/80">
                <AlertTriangle className="h-3 w-3" /> {m.delayDays}d delayed
              </span>
            )}
          </div>
          <div>
            <h3 className="truncate text-sm font-bold text-ink-800 sm:text-base">{product}</h3>
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs text-ink-500">
                <span className="font-medium text-ink-600">{m.customerName}</span>
                <span className="mx-1.5 text-ink-300">·</span>
                <span>Due {dateShort(m.dueDate)}</span>
              </p>
              {visible.length > 0 && (
                <div className="flex flex-col items-end gap-0.5 shrink-0">
                  {visible.map((a) => (
                    <div key={a.workerName} className="flex items-center gap-1.5">
                      <span className="text-[10px] font-bold text-secondary-600 bg-secondary-50 px-2 py-0.5 rounded-md border border-secondary-100">👤 {a.workerName}</span>
                      {a.assignedAt && <span className="text-[9px] text-ink-500">{dateShort(a.assignedAt, false)}</span>}
                    </div>
                  ))}
                  {overflow > 0 && <span className="text-[9px] font-semibold text-ink-500">+{overflow} more</span>}
                </div>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[10px] sm:text-xs">
            <span className="rounded-lg bg-secondary-50 px-2 py-1 font-semibold text-secondary-800 ring-1 ring-secondary-100">{m.currentStageLabel}</span>
            <span className="text-ink-500">{m.garmentCount} garment{m.garmentCount === 1 ? '' : 's'}</span>
          </div>
        </div>
        <Link href={href} onClick={(e) => e.stopPropagation()}
          className="hidden shrink-0 items-center gap-1 text-xs font-semibold text-secondary-600 opacity-0 transition-opacity group-hover:opacity-100 lg:inline-flex">
          View job <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
      {m.stages.length > 0 && (
        <div className="mt-4 overflow-x-auto pb-1 [&::-webkit-scrollbar]:hidden [scrollbar-width:none]">
          <div className="flex min-w-[320px] items-start px-0.5 sm:min-w-0">
            {m.stages.map((st, i) => <StageNode key={st.key} stage={st} isLast={i === m.stages.length - 1} />)}
          </div>
        </div>
      )}
    </div>
  );
}

function DeliveryPipeline({ data }: { data?: Pipeline }) {
  const [tab, setTab] = useState<'upcoming' | 'overdue' | null>(null);
  const all = data?.orders ?? [];
  const items = tab ? all.filter((o) => o.category === tab) : all;
  const empty = tab === 'overdue'
    ? { t: 'No overdue orders', s: 'Orders past their due date will appear here.' }
    : tab === 'upcoming'
      ? { t: 'No orders due soon', s: 'Orders due within the next 3 days will appear here.' }
      : { t: 'No orders in the delivery window', s: 'Orders due soon or overdue will appear here with their production stages.' };
  const toggle = (k: 'upcoming' | 'overdue') => setTab((p) => (p === k ? null : k));
  return (
    <div className="mb-6 lg:mb-8">
      <div className="overflow-hidden rounded-2xl border border-ink-200/80 bg-white shadow-sm">
        <div className="border-b border-ink-100 bg-primary-900 px-4 py-4 sm:px-6 sm:py-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white ring-1 ring-white/20 backdrop-blur-sm">
                <Truck className="h-5 w-5" />
              </div>
              <h2 className="text-base font-bold tracking-tight text-white sm:text-lg">Delivery Pipeline</h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => toggle('upcoming')} aria-pressed={tab === 'upcoming'}
                className={cn('rounded-full px-3 py-1 text-xs font-semibold ring-1 transition-colors',
                  tab === 'upcoming' ? 'bg-white text-secondary-900 ring-white' : 'bg-white/10 text-white ring-white/15 hover:bg-white/20')}>
                {data?.upcoming ?? 0} upcoming
              </button>
              {!!data?.overdue && (
                <button type="button" onClick={() => toggle('overdue')} aria-pressed={tab === 'overdue'}
                  className={cn('rounded-full px-3 py-1 text-xs font-bold shadow-sm transition-colors',
                    tab === 'overdue' ? 'bg-white text-danger-700 ring-1 ring-white' : 'bg-danger-500/90 text-white hover:bg-danger-500')}>
                  {data.overdue} overdue
                </button>
              )}
            </div>
          </div>
        </div>
        <div className="p-4 sm:p-5 lg:p-6">
          {items.length > 0 ? (
            <div className={cn('space-y-3 max-h-[600px]', scroller)}>
              {items.map((m) => <PipelineRow key={m.orderId} m={m} />)}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-ink-200 bg-ink-50/50 py-12 text-center">
              <Package className="mb-3 h-10 w-10 text-ink-300" />
              <p className="text-sm font-semibold text-ink-600">{empty.t}</p>
              <p className="mt-1 max-w-sm text-xs text-ink-500">{empty.s}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------- Worker assignment summary ---------- */
function WorkerSummary({ data }: { data?: Workers }) {
  const router = useRouter();
  const list = (data?.workers ?? []).filter((w) => w.openStages + w.completedInRange > 0);
  return (
    <div className="mb-6 lg:mb-8">
      <div className={card}>
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-lg font-bold text-ink-800 flex items-center gap-2">
            <Users size={20} className="text-secondary-600" /> <span>Worker Assignment Summary</span>
          </h2>
          <div className="text-[10px] bg-secondary-50 text-secondary-600 px-3 py-1 rounded-full font-bold uppercase tracking-wider">Live Tracking</div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {list.map((w) => (
            <div key={w.id} onClick={() => router.push(`/app/staff/${w.id}`)}
              className="bg-ink-50/50 hover:bg-white p-4 rounded-2xl border border-ink-100 hover:border-secondary-100 hover:shadow-md transition-all cursor-pointer">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-xl bg-secondary-100 flex items-center justify-center text-secondary-600 font-bold">{w.name?.[0] ?? 'W'}</div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-ink-800 truncate">{w.name}</h3>
                  <p className="text-[10px] text-ink-500 font-medium">Worker ID: {w.code || 'N/A'}</p>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { l: 'Assigned', v: w.openStages + w.completedInRange, c: 'text-primary-600' },
                  { l: 'Done', v: w.completedInRange, c: 'text-success-600' },
                  { l: 'Pending', v: w.openStages, c: 'text-warning-600' },
                ].map((x) => (
                  <div key={x.l} className="bg-white p-2 rounded-lg border border-ink-100 flex flex-col items-center">
                    <span className="text-[9px] font-bold text-ink-500 uppercase">{x.l}</span>
                    <span className={cn('text-sm font-bold', x.c)}>{x.v}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
          {list.length === 0 && (
            <div className="col-span-full py-8 text-center bg-ink-50 border border-dashed border-ink-200 rounded-2xl">
              <p className="text-sm text-ink-500 font-medium whitespace-pre-wrap">{'No active worker assignments found.\nAssign workers to orders to start tracking.'}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ---------- Ready to deliver (live ReadyToDeliverSection) ---------- */
function ReadyToDeliver({ data, loading }: { data?: Ready; loading: boolean }) {
  const router = useRouter();
  const orders = data?.orders ?? [];
  const overdue = orders.filter((o) => o.daysLeft !== null && o.daysLeft < 0).length;
  return (
    <div className="mb-6 lg:mb-8">
      <div className="overflow-hidden rounded-2xl border border-ink-200/80 bg-white shadow-sm">
        <div className="border-b border-ink-100 bg-primary-900 px-4 py-4 sm:px-6 sm:py-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white ring-1 ring-white/20 backdrop-blur-sm">
                <PackageCheck className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold tracking-tight text-white sm:text-lg">Ready to Deliver</h2>
                <p className="mt-0.5 text-xs text-success-100/90 sm:text-sm">Orders completed and waiting for customer pickup</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white ring-1 ring-white/15">{orders.length} ready</span>
              {overdue > 0 && <span className="rounded-full bg-danger-500/90 px-3 py-1 text-xs font-bold text-white shadow-sm">{overdue} overdue</span>}
            </div>
          </div>
        </div>
        <div className="p-4 sm:p-5 lg:p-6 bg-ink-50/30">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-12">
              <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-success-600" />
              <p className="mt-3 text-sm font-medium text-ink-500">Loading ready orders...</p>
            </div>
          ) : orders.length > 0 ? (
            <div className={cn('grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[500px]', scroller)}>
              {orders.map((o) => {
                const href = `/app/orders/${o.id}`;
                const late = o.daysLeft !== null && o.daysLeft < 0;
                const soon = o.daysLeft !== null && o.daysLeft >= 0 && o.daysLeft <= 1;
                const paid = o.paymentStatus === 'paid';
                const names = o.garments.map((g) => g.name).join(', ') || 'Garment';
                return (
                  <div key={o.id} onClick={() => router.push(href)}
                    className="group cursor-pointer rounded-xl border border-ink-100 bg-white p-4 shadow-sm transition-all duration-300 hover:border-success-100 hover:shadow-md">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link href={href} onClick={(e) => e.stopPropagation()} className="font-mono text-xs font-bold text-success-700 hover:text-success-900 sm:text-sm">#{o.code}</Link>
                          <span className="inline-flex items-center gap-1 rounded-full bg-success-50 px-2 py-0.5 text-[10px] font-bold text-success-700 ring-1 ring-success-200">
                            <PackageCheck className="h-3 w-3" /> Ready to Deliver
                          </span>
                          {(late || soon) && (
                            <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ring-1',
                              late ? 'bg-danger-50 text-danger-700 ring-danger-200' : 'bg-warning-50 text-warning-700 ring-warning-200')}>
                              {late ? <AlertTriangle className="h-3 w-3" /> : <Clock className="h-3 w-3" />} {o.dueLabel}
                            </span>
                          )}
                        </div>
                        <div>
                          <h3 className="truncate text-sm font-bold text-ink-800 sm:text-base" title={names}>{names}</h3>
                          <p className="text-xs text-ink-500">
                            <span className="font-semibold text-ink-700">{o.customerName}</span>
                            {o.customerCode && <span className="ml-1 text-ink-500">({o.customerCode})</span>}
                            <span className="mx-1.5 text-ink-300">·</span>
                            <span>Due: {dateShort(o.deliveryDate)}</span>
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[10px] sm:text-xs">
                          <span className="rounded-lg bg-ink-50 px-2 py-1 font-semibold text-ink-600 ring-1 ring-ink-200">
                            {o.garments.length} {o.garments.length === 1 ? 'Garment' : 'Garments'}
                          </span>
                          <span className={cn('rounded-lg px-2 py-1 font-semibold ring-1 flex items-center gap-1',
                            paid ? 'bg-success-50 text-success-700 ring-success-200' : 'bg-warning-50 text-warning-700 ring-warning-200')}>
                            <IndianRupee className="h-3 w-3" />
                            {paid ? 'Fully Paid' : `Balance ${formatRange(o.balanceMinPaise, o.balanceMaxPaise)}`}
                          </span>
                        </div>
                      </div>
                      <Link href={href} onClick={(e) => e.stopPropagation()}
                        className="hidden shrink-0 items-center gap-1 text-xs font-semibold text-success-600 opacity-0 transition-opacity group-hover:opacity-100 lg:inline-flex">
                        View Order <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-success-200/60 bg-success-50/30 py-12 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-success-100/50 mb-4">
                <PackageCheck className="h-8 w-8 text-success-500" />
              </div>
              <p className="text-base font-bold text-ink-700">No Orders Ready to Deliver</p>
              <p className="mt-1.5 max-w-sm text-sm text-ink-500">When orders finish production and are marked &quot;Ready to Deliver&quot;, they will appear here.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
