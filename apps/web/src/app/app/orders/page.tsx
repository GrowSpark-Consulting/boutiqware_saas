'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, Clock, Copy, Edit, Eye, MessageCircle, MoreVertical, Package, Play, Plus, Scissors, Search, ShoppingBag,
  SlidersHorizontal, Trash2, Truck, X, XCircle, ImageIcon, ChevronLeft, ChevronRight,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { whatsappChatUrl } from '@bw/domain';
import { del, get, post } from '@/lib/api';
import { errorMessage, useDebounced } from '@/lib/hooks';
import { inr } from '@/lib/format';
import { cn } from '@/lib/utils';
import { DeliveryBadge, OrderStatusBadge, PaymentStatusBadge, urgencyOf } from '@/components/orders/badges';
import { deliverOrder } from '@/components/orders/actions';
import { CancelOrderModal } from '@/components/orders/cancel-order-modal';
import { TONES } from '@/lib/theme';

interface OrderRow {
  id: string; code: string; status: string; paymentStatus: string; deliveryDate: string | null; daysLeft: number | null;
  customerName: string; customerPhone: string; customerCode: string; customerBlacklisted: boolean;
  garmentCount: number; firstGarmentName: string | null; firstItemName: string | null; firstImageUrl: string | null;
  totalMinPaise: number; totalMaxPaise: number; finalAmountPaise: number | null; totalPaidPaise: number; isAssigned: boolean;
}
interface Kpis { total: number; inProduction: number; ready: number; overdue: number; pendingPayment: number; tabs: Record<string, number> }
interface DraftRow { id: string; customerName: string | null; customerCode: string | null; progressPercent: number; updatedAt: string; lastEditedBy: string | null }

const TABS: [string, string][] = [
  ['all', 'All Orders'], ['__drafts', 'Draft Orders'], ['confirmed', 'Confirmed'], ['in-progress', 'In Progress'],
  ['cutting', 'Cutting'], ['stitching', 'Stitching'], ['trial', 'Trial'], ['finishing', 'Finishing'], ['ready-to-delivery', 'Ready'],
  ['delivered', 'Delivered'], ['cancelled', 'Cancelled'], ['__overdue', 'Overdue'],
];
const PAGE_SIZE = 10;

export default function OrdersPage() {
  return (
    <Suspense>
      <Orders />
    </Suspense>
  );
}

function Orders() {
  const router = useRouter();
  const sp = useSearchParams();
  const qc = useQueryClient();
  const [search, setSearch] = useState(sp.get('search') ?? '');
  const term = useDebounced(search.trim(), 400);
  const [tab, setTab] = useState(sp.get('status') ?? 'all');
  const [pay, setPay] = useState(sp.get('paymentStatus') ?? 'all');
  const [time, setTime] = useState(sp.get('timeFilter') ?? 'all');
  const [page, setPage] = useState(Number(sp.get('page') ?? 1) || 1);
  const [filters, setFilters] = useState(false);
  const [cancelling, setCancelling] = useState<{ id: string; code: string } | null>(null);
  const first = useRef(true);

  // Keep the URL in step with the filters (live does the same), so links like ?status=__overdue work.
  useEffect(() => {
    const p = new URLSearchParams();
    if (term) p.set('search', term);
    if (tab !== 'all') p.set('status', tab);
    if (pay !== 'all') p.set('paymentStatus', pay);
    if (time !== 'all') p.set('timeFilter', time);
    if (page > 1) p.set('page', String(page));
    const qs = p.toString();
    router.replace(`/app/orders${qs ? `?${qs}` : ''}`, { scroll: false });
  }, [term, tab, pay, time, page, router]);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setPage(1);
  }, [term]);

  const filterQ = { search: term, paymentStatus: pay === 'all' ? undefined : pay, timeFilter: time === 'all' ? undefined : time };
  const drafts = tab === '__drafts';
  const list = useQuery({
    queryKey: ['orders', 'list', { tab, page, ...filterQ }],
    queryFn: () => get<{ data: OrderRow[]; total: number }>('/orders', { ...filterQ, status: tab === 'all' ? undefined : tab, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
    enabled: !drafts,
  });
  const draftList = useQuery({
    queryKey: ['orders', 'drafts', { term, page }],
    queryFn: () => get<{ data: DraftRow[]; total: number }>('/drafts', { search: term, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
    enabled: drafts,
  });
  const kpis = useQuery({ queryKey: ['orders', 'kpis', filterQ], queryFn: () => get<Kpis>('/orders/kpis', filterQ) });

  const refresh = () => qc.invalidateQueries({ queryKey: ['orders'] });
  const cancel = useMutation({
    mutationFn: (v: { id: string; reason: string }) => post(`/orders/${v.id}/cancel`, { reason: v.reason }),
    onSuccess: () => { toast.success('Order cancelled successfully'); setCancelling(null); void refresh(); void qc.invalidateQueries({ queryKey: ['dashboard'] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const removeOrder = async (o: OrderRow) => {
    if (!window.confirm(`Delete order ${o.code}?`)) return;
    try { await del(`/orders/${o.id}`); toast.success('Order deleted'); void refresh(); } catch (e) { toast.error(errorMessage(e)); }
  };
  const deliver = async (o: OrderRow) => {
    if (!window.confirm(`Mark ${o.code} as Delivered?`)) return;
    try { if (await deliverOrder(o.id, o.code)) { toast.success('Marked as Delivered'); void refresh(); } } catch (e) { toast.error(errorMessage(e)); }
  };

  const anyFilter = !!search || pay !== 'all' || time !== 'all' || tab !== 'all';
  const clear = () => { setSearch(''); setPay('all'); setTime('all'); setTab('all'); setPage(1); };
  const pickTab = (t: string) => { setTab(t); setPage(1); };
  const k = kpis.data;
  const active = drafts ? draftList : list;
  const total = active.data?.total ?? 0;

  return (
    <div className="text-ink-900">
      <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
        <div>
          <h1 className="m-0 text-[22px] font-extrabold tracking-tight text-ink-900">Orders Management</h1>
          <p className="mt-0.5 text-[13px] text-ink-500">{k?.total ?? 0} total orders · production workflow tracker</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            {active.isFetching ? (
              <span className="absolute left-[11px] top-1/2 -translate-y-1/2 w-3.5 h-3.5 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />
            ) : (
              <Search size={15} className="absolute left-[11px] top-1/2 -translate-y-1/2 text-ink-500" />
            )}
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search orders or customer…"
              className="pl-[34px] pr-8 py-2 border border-ink-200 rounded-lg text-[13px] outline-none w-[240px] max-w-full bg-white focus:border-primary-400" />
            {search && (
              <button onClick={() => setSearch('')} aria-label="Clear search" className="absolute right-[9px] top-1/2 -translate-y-1/2 text-ink-500"><X size={14} /></button>
            )}
          </div>
          <button onClick={() => setFilters((f) => !f)}
            className={cn('flex items-center gap-1.5 px-3.5 py-2 border rounded-lg text-[13px] font-medium',
              filters ? 'border-primary-600 bg-primary-50 text-primary-600' : 'border-ink-200 bg-white text-ink-600')}>
            <SlidersHorizontal size={14} /> Filters
            {anyFilter && <span className="w-[7px] h-[7px] bg-primary-600 rounded-full" />}
          </button>
          <button onClick={() => router.push('/app/orders/new')}
            className="flex items-center gap-1.5 px-4 py-2 bg-primary-600 text-white rounded-lg text-[13px] font-semibold shadow-sm">
            <Plus size={15} /> New Order
          </button>
        </div>
      </div>

      {filters && (
        <div className="bg-ink-50 border border-ink-200 rounded-xl px-[18px] py-3.5 mb-4 flex gap-4 flex-wrap items-end">
          <div>
            <label className="text-[11px] font-semibold text-ink-500 uppercase tracking-wider block mb-1">Payment Status</label>
            <select value={pay} onChange={(e) => { setPay(e.target.value); setPage(1); }} className="px-3 py-[7px] border border-ink-300 rounded-lg text-[13px] bg-white text-ink-700">
              {[['all', 'All Payments'], ['pending', 'Pending'], ['partial', 'Partial'], ['paid', 'Paid']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          <div>
            <label className="text-[11px] font-semibold text-ink-500 uppercase tracking-wider block mb-1">Time Period</label>
            <select value={time} onChange={(e) => { setTime(e.target.value); setPage(1); }} className="px-3 py-[7px] border border-ink-300 rounded-lg text-[13px] bg-white text-ink-700">
              {[['all', 'All Time'], ['week', 'This Week'], ['month', 'This Month'], ['3m', 'Last 3 Months']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          {anyFilter && (
            <button onClick={clear} className="px-3.5 py-[7px] border border-danger-200 rounded-lg bg-danger-50 text-danger-600 text-[13px] font-semibold">Clear All</button>
          )}
        </div>
      )}

      {/* KPI cards (live OrdersKPI) */}
      <div className="flex gap-3 flex-wrap mb-5">
        <Kpi icon={ShoppingBag} label="Total Orders" value={k?.total} {...TONES.primary} onClick={() => { pickTab('all'); setPay('all'); }} />
        <Kpi icon={Scissors} label="In Production" value={k?.inProduction} {...TONES.secondary} onClick={() => { pickTab('in-progress'); setPay('all'); }} />
        <Kpi icon={Package} label="Ready to Deliver" value={k?.ready} {...TONES.success} onClick={() => { pickTab('ready-to-delivery'); setPay('all'); }} />
        <Kpi icon={AlertTriangle} label="Overdue" value={k?.overdue} {...TONES.danger} sub={k?.overdue ? 'Needs attention' : undefined}
          onClick={() => { pickTab('__overdue'); setPay('all'); }} />
        <Kpi icon={Clock} label="Pending Payment" value={k?.pendingPayment} {...TONES.warning} onClick={() => { pickTab('all'); setPay('pending'); setPage(1); }} />
      </div>

      {/* Workflow tabs (live OrderFilterTabs) */}
      <div className="flex gap-1 overflow-x-auto pb-1 mb-4 [scrollbar-width:none]">
        {TABS.map(([key, label]) => {
          const on = tab === key;
          const n = k?.tabs?.[key] ?? 0;
          const od = key === '__overdue';
          return (
            <button key={key} onClick={() => pickTab(key)}
              className={cn('inline-flex items-center gap-1.5 px-3.5 py-[7px] rounded-lg whitespace-nowrap text-[13px] transition-all',
                on ? cn('text-white font-semibold shadow-sm', od ? 'bg-danger-600' : 'bg-primary-600') : 'bg-white text-ink-600 font-medium shadow-xs outline outline-1 outline-ink-200')}>
              {label}
              {n > 0 && (
                <span className={cn('rounded-full text-[11px] font-bold px-[7px] py-px min-w-5 text-center',
                  on ? 'bg-white/25 text-white' : od ? 'bg-danger-50 text-danger-600' : 'bg-primary-50 text-primary-600')}>{n}</span>
              )}
            </button>
          );
        })}
      </div>

      <div className="bg-white border border-ink-200 rounded-xl shadow-sm overflow-hidden relative">
        {active.isFetching && (
          <div className="absolute top-0 left-0 right-0 h-[3px] bg-primary-100 overflow-hidden z-10">
            <div className="absolute top-0 bottom-0 w-2/5 bg-primary-600 rounded animate-[progressShift_1.2s_ease-in-out_infinite]" />
          </div>
        )}
        {active.isLoading ? (
          <div className="divide-y divide-ink-100">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex gap-6 px-4 py-4">{[160, 110, 80, 120, 110, 100].map((w, j) => <div key={j} className="h-3.5 bg-ink-100 rounded animate-pulse" style={{ width: w }} />)}</div>
            ))}
          </div>
        ) : active.isError ? (
          <div className="text-center py-16 px-6">
            <div className="text-lg font-bold text-danger-600 mb-2">Failed to load orders</div>
            <p className="text-ink-500 mb-5 text-sm">{errorMessage(active.error)}</p>
            <button onClick={() => active.refetch()} className="px-6 py-2.5 bg-primary-600 text-white rounded-lg font-semibold">Retry</button>
          </div>
        ) : drafts ? (
          <DraftsTable rows={draftList.data?.data ?? []} onChanged={refresh} />
        ) : (list.data?.data ?? []).length === 0 ? (
          <div className="text-center px-10 py-[60px] flex flex-col items-center min-h-[340px] justify-center">
            <div className="w-[72px] h-[72px] rounded-full bg-ink-100 flex items-center justify-center mb-[18px] text-ink-500 border border-dashed border-ink-300"><Search size={32} className="opacity-60" /></div>
            <h3 className="text-base font-bold text-ink-900 mb-1.5">{anyFilter ? 'No matching orders found' : 'No orders yet'}</h3>
            <p className="text-[13px] text-ink-500 mb-5 max-w-[360px] leading-relaxed">
              {anyFilter ? 'Try refining your filters or reset search parameters.' : 'Create your first order to start tracking production and payments.'}
            </p>
            {anyFilter ? (
              <button onClick={clear} className="px-[18px] py-[9px] rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-[13px] font-semibold">Reset Search & Filters</button>
            ) : (
              <button onClick={() => router.push('/app/orders/new')} className="px-[18px] py-[9px] rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-[13px] font-semibold">New Order</button>
            )}
          </div>
        ) : (
          <div className={cn('overflow-x-auto transition-opacity', list.isFetching && 'opacity-60')}>
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  {['Customer', 'Product', 'Order ID', 'Garments', 'Payment', 'Status', 'Delivery', 'Actions'].map((h) => (
                    <th key={h} className="px-3.5 py-2.5 text-left text-[11px] font-bold text-ink-500 uppercase tracking-wider bg-ink-50 border-b border-ink-200 whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.data!.data.map((o) => (
                  <Row key={o.id} o={o} onCancel={() => setCancelling({ id: o.id, code: o.code })} onDelete={() => removeOrder(o)} onDeliver={() => deliver(o)} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        <ListPager page={page} total={total} onPage={setPage} />
      </div>

      <CancelOrderModal orderCode={cancelling?.code ?? null} busy={cancel.isPending}
        onConfirm={(reason) => cancelling && cancel.mutate({ id: cancelling.id, reason })} onClose={() => setCancelling(null)} />
    </div>
  );
}

function Kpi({ icon: Icon, label, value, color, bg, border, sub, onClick }: {
  icon: React.ComponentType<{ size?: number; color?: string }>; label: string; value?: number; color: string; bg: string; border: string; sub?: string; onClick: () => void;
}) {
  return (
    <div onClick={onClick} className="bg-white rounded-xl px-5 py-4 flex items-center gap-3.5 flex-[1_1_150px] min-w-0 shadow-sm cursor-pointer transition-all hover:shadow-md hover:-translate-y-0.5 border" style={{ borderColor: border }}>
      <div className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0" style={{ background: bg }}><Icon size={20} color={color} /></div>
      <div className="min-w-0">
        <div className="text-[22px] font-bold text-ink-900 leading-tight">{value ?? '—'}</div>
        <div className="text-xs text-ink-500 font-medium mt-0.5">{label}</div>
        {sub && <div className="text-[11px] font-semibold mt-0.5" style={{ color }}>{sub}</div>}
      </div>
    </div>
  );
}

function Row({ o, onCancel, onDelete, onDeliver }: { o: OrderRow; onCancel: () => void; onDelete: () => void; onDeliver: () => void }) {
  const router = useRouter();
  const view = () => router.push(`/app/orders/${o.id}`);
  const u = urgencyOf(o.status, o.daysLeft);
  const totalMax = o.finalAmountPaise ?? o.totalMaxPaise;
  const paid = o.paymentStatus === 'paid';
  const pct = paid ? 100 : totalMax > 0 ? Math.min(100, Math.round((o.totalPaidPaise * 100) / totalMax)) : 0;
  const product = o.firstItemName || o.firstGarmentName || 'Garment';
  const iconBtn = 'w-[30px] h-[30px] rounded-md border border-ink-200 bg-white flex items-center justify-center text-ink-600 transition-colors';
  return (
    <tr className="border-b border-ink-100 transition-colors hover:brightness-[0.985]" style={{ background: u?.row ?? '#ffffff', borderLeft: `3px solid ${u ? u.border : 'transparent'}` }}>
      <td className="px-3.5 py-2.5 min-w-[150px]">
        <div className="flex items-center gap-[9px]">
          <div className="w-8 h-8 rounded-lg shrink-0 bg-primary-600 flex items-center justify-center text-white font-bold text-[13px]">
            {(o.customerName.replace(/^(Mr|Mrs|Ms|Dr)\.?\s+/i, '')[0] ?? 'U').toUpperCase()}
          </div>
          <div>
            <div className="text-[13px] font-semibold text-ink-900 leading-tight flex items-center gap-1">
              {o.customerName}
              {o.customerBlacklisted && <span title="Blacklisted customer" className="text-[9px] font-bold text-danger-600 bg-danger-50 border border-danger-200 rounded px-1">BL</span>}
            </div>
            <div className="text-[10px] text-ink-500">{o.customerCode}</div>
          </div>
        </div>
      </td>
      <td className="px-3.5 py-2.5 min-w-[160px]">
        <div className="flex items-center gap-2.5">
          <div className="w-[52px] h-[52px] rounded-lg overflow-hidden bg-ink-100 border border-ink-200 flex items-center justify-center shrink-0">
            {o.firstImageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={o.firstImageUrl} alt={product} className="w-full h-full object-cover" loading="lazy" />
            ) : (
              <ImageIcon size={18} className="text-ink-300" />
            )}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-ink-800 truncate max-w-[120px]">{product}</div>
            {o.garmentCount > 1 && <div className="text-[10px] text-ink-500">+{o.garmentCount - 1} more</div>}
          </div>
        </div>
      </td>
      <td className="px-3.5 py-2.5">
        <button onClick={view} className="text-[13px] font-bold text-primary-600 font-mono hover:underline">{o.code}</button>
        {u && (
          <div className="flex">
            <span className="inline-flex items-center gap-[3px] mt-[3px] rounded-full px-[7px] py-[2px] text-[10px] font-bold border"
              style={{ background: u.bg, color: u.color, borderColor: u.border }}>
              {u.type === 'overdue' ? <AlertTriangle size={9} /> : <Clock size={9} />} {u.label}
            </span>
          </div>
        )}
      </td>
      <td className="px-3.5 py-2.5">
        <span className="inline-flex items-center gap-[5px] bg-primary-50 text-primary-700 rounded-full px-2.5 py-[3px] text-xs font-semibold whitespace-nowrap">
          {o.garmentCount} item{o.garmentCount !== 1 ? 's' : ''}
        </span>
      </td>
      <td className="px-3.5 py-2.5">
        <div className="flex flex-col gap-0.5">
          <PaymentStatusBadge status={o.paymentStatus} />
          <div className="w-full max-w-[100px]">
            <div className="h-1 bg-ink-100 rounded-full overflow-hidden mt-1">
              <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: paid ? TONES.success.dot : o.paymentStatus === 'partial' ? TONES.warning.dot : '#e1e5eb' }} />
            </div>
            {totalMax > 0 && <div className="text-[10px] text-ink-500 mt-[3px] whitespace-nowrap">{paid ? `${inr(o.totalPaidPaise)} (Paid)` : `${inr(o.totalPaidPaise)} / ${inr(totalMax)}`}</div>}
          </div>
        </div>
      </td>
      <td className="px-3.5 py-2.5"><OrderStatusBadge status={o.status} /></td>
      <td className="px-3.5 py-2.5"><DeliveryBadge date={o.deliveryDate} daysLeft={o.daysLeft} done={o.status === 'delivered' || o.status === 'cancelled'} /></td>
      <td className="px-3.5 py-2.5">
        <div className="flex items-center gap-1.5">
          <button onClick={view} title="View" className={cn(iconBtn, 'hover:bg-primary-50 hover:text-primary-600 hover:border-primary-200')}><Eye size={14} /></button>
          {!['delivered', 'cancelled'].includes(o.status) && (
            <button onClick={() => router.push(`/app/orders/${o.id}/edit`)} title="Edit" className={cn(iconBtn, 'hover:bg-warning-50 hover:text-warning-600 hover:border-warning-200')}><Edit size={14} /></button>
          )}
          <ActionMenu o={o} onView={view} onCancel={onCancel} onDelete={onDelete} onDeliver={onDeliver} />
        </div>
      </td>
    </tr>
  );
}

function ActionMenu({ o, onView, onCancel, onDelete, onDeliver }: { o: OrderRow; onView: () => void; onCancel: () => void; onDelete: () => void; onDeliver: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const wa = whatsappChatUrl(o.customerPhone);
  const item = (danger?: boolean) => cn('flex items-center gap-[9px] w-full px-3.5 py-2 text-[13px] font-medium text-left rounded-md', danger ? 'text-danger-600 hover:bg-danger-50' : 'text-ink-700 hover:bg-ink-50');
  const open_ = !['delivered', 'cancelled'].includes(o.status);
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((p) => !p)} aria-label="More actions" className="w-8 h-8 rounded-lg border border-ink-200 bg-white flex items-center justify-center text-ink-500 hover:bg-ink-100 hover:text-ink-900">
        <MoreVertical size={15} />
      </button>
      {open && (
        <div className="absolute right-0 top-9 z-[200] bg-white border border-ink-200 rounded-lg shadow-xl min-w-[180px] p-1" onClick={() => setOpen(false)}>
          <button className={item()} onClick={onView}><Eye size={14} className="text-ink-500" /> View Details</button>
          {o.status === 'ready-to-delivery' && <button className={item()} onClick={onDeliver}><Truck size={14} className="text-ink-500" /> Mark Delivered</button>}
          {wa && (
            <a className={item()} href={wa} target="_blank" rel="noopener noreferrer"><MessageCircle size={14} className="text-ink-500" /> WhatsApp</a>
          )}
          {open_ && (
            <>
              <div className="border-t border-ink-100 my-1" />
              {o.isAssigned ? (
                <button className={item(true)} onClick={onCancel}><XCircle size={14} /> Cancel Order</button>
              ) : (
                <>
                  <button className={item(true)} onClick={onCancel}><XCircle size={14} /> Cancel Order</button>
                  <button className={item(true)} onClick={onDelete}><Trash2 size={14} /> Delete</button>
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function timeAgo(v: string) {
  const s = Math.max(0, (Date.now() - new Date(v).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function DraftsTable({ rows, onChanged }: { rows: DraftRow[]; onChanged: () => void }) {
  const router = useRouter();
  if (!rows.length) {
    return (
      <div className="text-center py-16 px-6">
        <Package size={36} className="text-ink-300 mx-auto mb-3" />
        <p className="text-sm font-bold text-ink-700">No draft orders</p>
        <p className="text-xs text-ink-500 mt-1">Orders you save as a draft while creating them appear here.</p>
      </div>
    );
  }
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); toast.success(ok); onChanged(); } catch (e) { toast.error(errorMessage(e)); }
  };
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse">
        <thead>
          <tr>{['Customer', 'Last Edited', 'Progress', 'Actions'].map((h) => <th key={h} className="px-4 py-2.5 text-left text-[11px] font-bold text-ink-500 uppercase tracking-wider bg-ink-50 border-b border-ink-200">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((d) => {
            const name = d.customerName || 'Untitled Draft';
            return (
              <tr key={d.id} className="border-b border-ink-100">
                <td className="px-4 py-[13px] text-sm font-semibold text-ink-900">
                  {name}
                  {d.customerCode && <div className="text-[11px] font-normal text-ink-500">{d.customerCode}</div>}
                </td>
                <td className="px-4 py-[13px] text-[13px] text-ink-600">{timeAgo(d.updatedAt)}{d.lastEditedBy ? ` · ${d.lastEditedBy}` : ''}</td>
                <td className="px-4 py-[13px]">
                  <div className="flex items-center gap-2">
                    <div className="w-24 h-1.5 bg-ink-100 rounded-full overflow-hidden"><div className="h-full bg-primary-600 rounded-full" style={{ width: `${d.progressPercent}%` }} /></div>
                    <span className="text-xs text-ink-500">{d.progressPercent}%</span>
                  </div>
                </td>
                <td className="px-4 py-[13px]">
                  <div className="flex items-center gap-1.5">
                    <button onClick={() => router.push(`/app/orders/new?draftId=${d.id}`)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary-600 text-white text-xs font-semibold"><Play size={13} /> Resume</button>
                    <button title="Duplicate draft" onClick={() => act(() => post(`/drafts/${d.id}/duplicate`, {}), 'Draft duplicated')} className="w-[30px] h-[30px] rounded-md border border-ink-200 flex items-center justify-center text-ink-600 hover:bg-ink-50"><Copy size={13} /></button>
                    <button title="Delete draft" onClick={() => window.confirm(`Delete draft "${name}"? This cannot be undone.`) && act(() => del(`/drafts/${d.id}`), 'Draft deleted')} className="w-[30px] h-[30px] rounded-md border border-danger-200 flex items-center justify-center text-danger-600 hover:bg-danger-50"><Trash2 size={13} /></button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ListPager({ page, total, onPage }: { page: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (pages <= 1) return null;
  const start = (page - 1) * PAGE_SIZE + 1;
  const end = Math.min(page * PAGE_SIZE, total);
  const nums: number[] = [];
  for (let i = Math.max(1, page - 2); i <= Math.min(pages, page + 2); i++) nums.push(i);
  const b = (on?: boolean, dis?: boolean) => cn('min-w-8 h-8 px-2 rounded-md text-[13px]', on ? 'bg-primary-600 text-white font-bold' : dis ? 'bg-ink-50 text-ink-300 border border-ink-200 cursor-not-allowed' : 'bg-white text-ink-700 border border-ink-200 font-medium');
  return (
    <div className="flex items-center justify-between px-5 py-3.5 border-t border-ink-100 flex-wrap gap-2">
      <span className="text-[13px] text-ink-500">Showing <b>{start}–{end}</b> of <b>{total}</b> orders</span>
      <div className="flex gap-1">
        <button className={b(false, page === 1)} disabled={page === 1} onClick={() => onPage(page - 1)} aria-label="Previous page"><ChevronLeft size={14} className="mx-auto" /></button>
        {page > 3 && <><button className={b()} onClick={() => onPage(1)}>1</button><span className="px-1 text-ink-500">…</span></>}
        {nums.map((n) => <button key={n} className={b(n === page)} onClick={() => onPage(n)}>{n}</button>)}
        {page < pages - 2 && <><span className="px-1 text-ink-500">…</span><button className={b()} onClick={() => onPage(pages)}>{pages}</button></>}
        <button className={b(false, page === pages)} disabled={page === pages} onClick={() => onPage(page + 1)} aria-label="Next page"><ChevronRight size={14} className="mx-auto" /></button>
      </div>
    </div>
  );
}
