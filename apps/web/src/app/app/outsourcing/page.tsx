'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Inbox, MessageCircle, Pencil, Plus, Search, Trash2, Truck, Users, Wallet } from 'lucide-react';
import toast from 'react-hot-toast';
import { formatDateLong, whatsappChatUrl } from '@bw/domain';
import { del, get, patch } from '@/lib/api';
import { errorMessage, useDebounced } from '@/lib/hooks';
import { inrExact } from '@/lib/format';
import { useMe } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { Pagination } from '@/components/ui/pagination';
import { JobModal } from '@/components/outsourcing/job-modal';
import { STATUS_LABEL, StatusBadge, fmtDate, useVendors, type Job, type JobStats } from '@/components/outsourcing/shared';

const PAGE_SIZE = 10;

interface JobList { data: Job[]; total: number; page: number; pageSize: number; stats: JobStats }

export default function OutsourcingPage() {
  return (
    <Suspense fallback={<div className="h-64 rounded-2xl bg-ink-100 animate-pulse" />}>
      <Outsourcing />
    </Suspense>
  );
}

function Outsourcing() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const vendors = useVendors();
  const [status, setStatus] = useState('all');
  const [vendorId, setVendorId] = useState(params.get('vendorId') ?? 'all');
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim(), 400);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Job | 'new' | null>(null);

  const q = useQuery({
    queryKey: ['outsourcing', { status, vendorId, term, page }],
    queryFn: () => get<JobList>('/outsourcing', { status: status === 'all' ? undefined : status, vendorId: vendorId === 'all' ? undefined : vendorId, search: term || undefined, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: ['outsourcing'] }), qc.invalidateQueries({ queryKey: ['vendors'] })]);
  const received = useMutation({
    mutationFn: (j: Job) => patch(`/outsourcing/${j.id}`, { status: 'received' }),
    onSuccess: async () => { await refresh(); toast.success('Marked as received'); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (j: Job) => del(`/outsourcing/${j.id}`),
    onSuccess: async () => { await refresh(); toast.success('Outsourcing record deleted'); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const shop = me?.organization?.name ?? 'our shop';
  const reminder = (j: Job) => {
    const what = j.description || j.garmentName || 'the garment';
    return whatsappChatUrl(
      j.vendorMobile,
      `Hello ${j.vendorName}, this is ${shop}. Reminder about "${what}"${j.orderCode ? ` (Order #${j.orderCode})` : ''}, given on ${formatDateLong(j.givenDate)}` +
        `${j.expectedDate ? ` and expected back by ${formatDateLong(j.expectedDate)}` : ''}. Please share the status. Thank you!`,
    );
  };

  const s = q.data?.stats;
  const rows = q.data?.data ?? [];
  const open = s ? s.given + s.inProgress + s.pending : 0;
  const filtered = status !== 'all' || vendorId !== 'all' || !!term;

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="bg-white p-4 sm:p-6 rounded-2xl shadow-sm border border-ink-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-warning-50 text-warning-600 rounded-xl"><Truck size={22} /></div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-ink-800 tracking-tight">Outsourcing</h1>
            <p className="text-xs sm:text-sm text-ink-500">Garments and work you have sent to outside vendors.</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={() => router.push('/app/vendors')} className="px-4 py-2.5 bg-ink-100 hover:bg-ink-200 rounded-xl text-sm font-bold text-ink-700 flex items-center gap-2"><Users size={16} /> Vendors</button>
          <button onClick={() => setEditing('new')} className="px-4 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-xl text-sm font-bold flex items-center gap-2 shadow-lg"><Plus size={16} /> Add Outsourcing</button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Stat icon={<Truck size={18} />} tone="blue" label="With vendors" value={s ? open : '-'} sub={s ? `${s.total} ${s.total === 1 ? "job" : "jobs"} in total` : ''} />
        <Stat icon={<AlertTriangle size={18} />} tone="red" label="Overdue" value={s ? s.overdue : '-'} sub="Past the expected date" onClick={s && s.overdue ? () => { setStatus('overdue'); setPage(1); } : undefined} />
        <Stat icon={<CheckCircle2 size={18} />} tone="green" label="Back with us" value={s ? s.received + s.completed : '-'} sub="Received or completed" />
        <Stat icon={<Wallet size={18} />} tone="purple" label="Vendor charges" value={s ? inrExact(Number(s.totalAmountPaise)) : '-'} sub="Counted in order profit" />
      </div>

      <div className="bg-white rounded-2xl shadow-sm border border-ink-100 p-3 sm:p-4 flex flex-col lg:flex-row gap-3">
        <div className="flex gap-2 flex-wrap">
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} aria-label="Status" className="px-3 py-3 bg-ink-50 border border-ink-200 rounded-xl text-sm font-medium">
            <option value="all">All status</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            <option value="overdue">Overdue</option>
          </select>
          <select value={vendorId} onChange={(e) => { setVendorId(e.target.value); setPage(1); }} aria-label="Vendor" className="px-3 py-3 bg-ink-50 border border-ink-200 rounded-xl text-sm font-medium max-w-[14rem]">
            <option value="all">All vendors</option>
            {(vendors.data ?? []).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </div>
        <div className="relative flex-1 min-w-0">
          <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-500" />
          <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search vendor, order or product..." className="w-full pl-10 pr-3 py-3 bg-ink-50 border border-ink-200 rounded-xl focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 outline-none text-sm" />
        </div>
      </div>

      {q.isLoading ? (
        <div className="space-y-3">{[0, 1, 2, 3].map((i) => <div key={i} className="h-16 rounded-2xl bg-ink-100 animate-pulse" />)}</div>
      ) : q.isError ? (
        <p className="text-sm text-danger-600">{errorMessage(q.error)}</p>
      ) : rows.length === 0 ? (
        <div className="bg-white rounded-2xl border border-ink-100 shadow-sm py-14 px-6 text-center">
          <Inbox size={44} strokeWidth={1.4} className="mx-auto text-ink-300 mb-3" />
          <h3 className="text-lg font-bold text-ink-800">{filtered ? 'No outsourcing records match' : 'No outsourcing records found'}</h3>
          <p className="text-sm text-ink-500 mt-1">{filtered ? 'Try a different search or filter.' : 'Records will appear here once you send work to a vendor.'}</p>
          {!filtered && <button onClick={() => setEditing('new')} className="mt-5 px-5 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-xl font-bold text-sm">Add outsourcing</button>}
        </div>
      ) : (
        <div className={cn('bg-white rounded-2xl shadow-sm border border-ink-100 overflow-hidden transition-opacity', q.isPlaceholderData && 'opacity-60')}>
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-ink-50 text-left text-[11px] font-semibold text-ink-500">
                  <th className="px-4 py-3">Order</th>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Vendor</th>
                  <th className="px-4 py-3">Given</th>
                  <th className="px-4 py-3">Expected</th>
                  <th className="px-4 py-3">Charges</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {rows.map((j) => (
                  <tr key={j.id} className="hover:bg-ink-50/60 align-top">
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      {j.orderId ? <button onClick={() => router.push(`/app/orders/${j.orderId}`)} className="font-bold text-primary-600 hover:underline">#{j.orderCode}</button> : <span className="text-ink-300">-</span>}
                      {j.customerName && <p className="text-xs text-ink-500">{j.customerName}</p>}
                    </td>
                    <td className="px-4 py-3.5 max-w-[16rem]"><Product j={j} /></td>
                    <td className="px-4 py-3.5"><p className="font-bold text-ink-800">{j.vendorName}</p>{j.vendorMobile && <p className="text-xs text-ink-500">{j.vendorMobile}</p>}</td>
                    <td className="px-4 py-3.5 text-ink-600 whitespace-nowrap">{fmtDate(j.givenDate)}</td>
                    <td className="px-4 py-3.5 whitespace-nowrap"><Expected j={j} /></td>
                    <td className="px-4 py-3.5 text-ink-600 whitespace-nowrap">{j.amountPaise ? inrExact(j.amountPaise) : '-'}</td>
                    <td className="px-4 py-3.5"><StatusBadge status={j.status} /></td>
                    <td className="px-4 py-3.5"><Actions j={j} chat={reminder(j)} busy={received.isPending} onEdit={() => setEditing(j)} onReceived={() => received.mutate(j)} onDelete={() => window.confirm('Delete this outsourcing record?') && remove.mutate(j)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="lg:hidden divide-y divide-ink-100">
            {rows.map((j) => (
              <li key={j.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><Product j={j} /></div>
                  <StatusBadge status={j.status} />
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-ink-500">
                  <p>Vendor: <span className="font-bold text-ink-700">{j.vendorName}</span></p>
                  <p>Order: {j.orderId ? <button onClick={() => router.push(`/app/orders/${j.orderId}`)} className="font-bold text-primary-600">#{j.orderCode}</button> : '-'}</p>
                  <p>Given: <span className="text-ink-700">{fmtDate(j.givenDate)}</span></p>
                  <p>Expected: <Expected j={j} /></p>
                  {j.amountPaise ? <p>Charges: <span className="text-ink-700">{inrExact(j.amountPaise)}</span></p> : null}
                </div>
                <Actions j={j} chat={reminder(j)} busy={received.isPending} onEdit={() => setEditing(j)} onReceived={() => received.mutate(j)} onDelete={() => window.confirm('Delete this outsourcing record?') && remove.mutate(j)} />
              </li>
            ))}
          </ul>
          <Pagination page={q.data?.page ?? 1} pageSize={PAGE_SIZE} total={q.data?.total ?? 0} noun="records" onPage={setPage} />
        </div>
      )}
      {editing && <JobModal job={editing === 'new' ? undefined : editing} defaultVendorId={vendorId !== 'all' ? vendorId : undefined} onClose={() => setEditing(null)} />}
    </div>
  );
}

function Product({ j }: { j: Job }) {
  return (
    <div className="flex items-start gap-3">
      {j.imageUrl && (
        <a href={j.imageUrl} target="_blank" rel="noopener noreferrer" className="shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={j.imageUrl} alt="Reference" className="w-11 h-11 rounded-lg object-cover border border-ink-200" />
        </a>
      )}
      <div className="min-w-0">
        <p className="font-bold text-ink-800 truncate">{j.description || j.garmentName || '-'}</p>
        {j.garmentName && j.description && j.garmentName !== j.description && <p className="text-xs text-ink-500 truncate">{j.garmentName}</p>}
        {j.notes && <p className="text-xs text-ink-500 line-clamp-1">{j.notes}</p>}
      </div>
    </div>
  );
}

function Expected({ j }: { j: Job }) {
  return (
    <span className={cn(j.isOverdue ? 'text-danger-600 font-bold' : 'text-ink-600')}>
      {fmtDate(j.expectedDate)}
      {j.isOverdue && <span className="ml-1.5 text-[10px] font-bold uppercase bg-danger-50 text-danger-600 px-1.5 py-0.5 rounded">Overdue</span>}
    </span>
  );
}

function Actions({ j, chat, busy, onEdit, onReceived, onDelete }: { j: Job; chat: string | null; busy: boolean; onEdit: () => void; onReceived: () => void; onDelete: () => void }) {
  const base = 'p-2.5 rounded-xl transition-colors';
  const back = j.status === 'received' || j.status === 'completed';
  return (
    <div className="flex gap-1.5 lg:justify-end">
      {!back && <button onClick={onReceived} disabled={busy} title="Mark as received" aria-label="Mark as received" className={cn(base, 'bg-accent-50 text-accent-600 hover:bg-accent-100 disabled:opacity-50')}><CheckCircle2 size={16} /></button>}
      {chat ? (
        !back && <a href={chat} target="_blank" rel="noopener noreferrer" title="WhatsApp the vendor" aria-label="WhatsApp the vendor" className={cn(base, 'bg-success-50 text-success-600 hover:bg-success-100')}><MessageCircle size={16} /></a>
      ) : (
        !back && <span title="Vendor has no valid mobile number" className={cn(base, 'bg-ink-50 text-ink-300 cursor-not-allowed')}><MessageCircle size={16} /></span>
      )}
      <button onClick={onEdit} title="Edit" aria-label="Edit" className={cn(base, 'bg-primary-50 text-primary-600 hover:bg-primary-100')}><Pencil size={16} /></button>
      <button onClick={onDelete} title="Delete" aria-label="Delete" className={cn(base, 'bg-danger-50 text-danger-600 hover:bg-danger-100')}><Trash2 size={16} /></button>
    </div>
  );
}

const STAT_TONE = {
  blue: 'bg-primary-50 text-primary-600',
  red: 'bg-danger-50 text-danger-600',
  green: 'bg-success-50 text-success-600',
  purple: 'bg-secondary-50 text-secondary-600',
};

function Stat({ icon, tone, label, value, sub, onClick }: { icon: React.ReactNode; tone: keyof typeof STAT_TONE; label: string; value: React.ReactNode; sub?: string; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag onClick={onClick} className={cn('bg-white rounded-2xl shadow-sm border border-ink-100 p-4 text-left', onClick && 'hover:shadow-md transition-shadow cursor-pointer')}>
      <div className="flex items-center justify-between">
        <p className="text-[10px] sm:text-xs font-semibold text-ink-500">{label}</p>
        <span className={cn('p-2 rounded-lg', STAT_TONE[tone])}>{icon}</span>
      </div>
      <p className="mt-2 text-xl sm:text-2xl font-bold text-ink-800">{value}</p>
      {sub && <p className="text-[11px] text-ink-500 mt-0.5">{sub}</p>}
    </Tag>
  );
}
