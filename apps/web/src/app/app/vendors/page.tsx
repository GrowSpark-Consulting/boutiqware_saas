'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MessageCircle, Pencil, Phone, Plus, Search, Trash2, Truck, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { whatsappChatUrl } from '@bw/domain';
import { inrExact } from '@/lib/format';
import { del } from '@/lib/api';
import { errorMessage, useDebounced } from '@/lib/hooks';
import { useMe } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { Pagination } from '@/components/ui/pagination';
import { VendorModal } from '@/components/outsourcing/vendor-modal';
import { SPECIALIZATIONS, useVendors, type Vendor } from '@/components/outsourcing/shared';

const PAGE_SIZE = 10;

export default function VendorsPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const q = useVendors();
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim().toLowerCase(), 400);
  const [status, setStatus] = useState<'all' | 'active' | 'inactive'>('all');
  const [spec, setSpec] = useState('all');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Vendor | 'new' | null>(null);

  const remove = useMutation({
    mutationFn: (v: Vendor) => del(`/vendors/${v.id}`),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['vendors'] }); toast.success('Vendor deleted'); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const all = q.data ?? [];
  const filtered = useMemo(
    () =>
      all.filter(
        (v) =>
          (status === 'all' || (status === 'active') === v.isActive) &&
          (spec === 'all' || v.specialization === spec) &&
          (!term || [v.name, v.mobile, v.specialization].some((x) => x?.toLowerCase().includes(term))),
      ),
    [all, status, spec, term],
  );
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const rows = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const specOptions = [...new Set([...SPECIALIZATIONS, ...all.map((v) => v.specialization).filter(Boolean) as string[]])];
  const shop = me?.organization?.name ?? 'our shop';

  const chat = (v: Vendor) => whatsappChatUrl(v.mobile, `Hello ${v.name}, this is ${shop}.`);

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <div className="bg-white p-4 sm:p-6 rounded-2xl shadow-sm border border-ink-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-primary-50 text-primary-600 rounded-xl"><Users size={22} /></div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-ink-800 tracking-tight">Outsourcing Vendors</h1>
            <p className="text-xs sm:text-sm text-ink-500">Outside tailors, embroidery and finishing units you send work to.</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={() => router.push('/app/outsourcing')} className="px-4 py-2.5 bg-ink-100 hover:bg-ink-200 rounded-xl text-sm font-bold text-ink-700 flex items-center gap-2"><Truck size={16} /> Outsourcing</button>
          <button onClick={() => setEditing('new')} className="px-4 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-xl text-sm font-bold flex items-center gap-2 shadow-lg"><Plus size={16} /> Add Vendor</button>
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-sm border border-ink-100 p-3 sm:p-4 flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1 min-w-0">
          <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-500" />
          <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search vendors..." className="w-full pl-10 pr-3 py-3 bg-ink-50 border border-ink-200 rounded-xl focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 outline-none text-sm" />
        </div>
        <div className="flex gap-2">
          <select value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setPage(1); }} aria-label="Status" className="px-3 py-3 bg-ink-50 border border-ink-200 rounded-xl text-sm font-medium">
            <option value="all">All status</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
          <select value={spec} onChange={(e) => { setSpec(e.target.value); setPage(1); }} aria-label="Specialization" className="px-3 py-3 bg-ink-50 border border-ink-200 rounded-xl text-sm font-medium">
            <option value="all">All specializations</option>
            {specOptions.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      </div>

      {q.isLoading ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-20 rounded-2xl bg-ink-100 animate-pulse" />)}</div>
      ) : q.isError ? (
        <p className="text-sm text-danger-600">{errorMessage(q.error)}</p>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-ink-100 shadow-sm py-14 px-6 text-center">
          <Users size={44} className="mx-auto text-ink-300 mb-3" />
          <h3 className="text-lg font-bold text-ink-800">{all.length === 0 ? 'No vendors yet' : 'No vendors match'}</h3>
          <p className="text-sm text-ink-500 mt-1">{all.length === 0 ? 'Add the first vendor you send work to.' : 'Try a different search or filter.'}</p>
          {all.length === 0 && <button onClick={() => setEditing('new')} className="mt-5 px-5 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-xl font-bold text-sm">Add vendor</button>}
        </div>
      ) : (
        <div className="bg-white rounded-2xl shadow-sm border border-ink-100 overflow-hidden">
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-ink-50 text-left text-[11px] font-semibold text-ink-500">
                  <th className="px-5 py-3">Vendor Name</th>
                  <th className="px-5 py-3">Mobile Number</th>
                  <th className="px-5 py-3">Specialization</th>
                  <th className="px-5 py-3">Jobs</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {rows.map((v) => (
                  <tr key={v.id} className="hover:bg-ink-50/60">
                    <td className="px-5 py-4">
                      <button onClick={() => router.push(`/app/outsourcing?vendorId=${v.id}`)} className="font-bold text-ink-800 hover:text-primary-600 text-left">{v.name}</button>
                      {v.address && <p className="text-xs text-ink-500 truncate max-w-[16rem]">{v.address}</p>}
                    </td>
                    <td className="px-5 py-4 text-ink-600">{v.mobile ?? '-'}</td>
                    <td className="px-5 py-4 text-ink-600">{v.specialization ?? '-'}</td>
                    <td className="px-5 py-4 text-ink-600">
                      {v.totalJobs === 0 ? '-' : <><span className="font-bold">{v.activeJobs}</span> open · {v.totalJobs} total</>}
                      {Number(v.totalAmountPaise) > 0 && <p className="text-xs text-ink-500">{inrExact(Number(v.totalAmountPaise))} charged</p>}
                    </td>
                    <td className="px-5 py-4"><ActiveBadge on={v.isActive} /></td>
                    <td className="px-5 py-4"><RowActions v={v} chat={chat(v)} onEdit={() => setEditing(v)} onDelete={() => window.confirm(`Delete ${v.name}?`) && remove.mutate(v)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="md:hidden divide-y divide-ink-100">
            {rows.map((v) => (
              <li key={v.id} className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <button onClick={() => router.push(`/app/outsourcing?vendorId=${v.id}`)} className="font-bold text-ink-800 text-left">{v.name}</button>
                    <p className="text-xs text-ink-500">{v.specialization ?? 'No specialization'} · {v.mobile ?? 'No mobile'}</p>
                    <p className="text-xs text-ink-500 mt-0.5">{v.totalJobs === 0 ? 'No jobs yet' : `${v.activeJobs} open · ${v.totalJobs} total`}</p>
                  </div>
                  <ActiveBadge on={v.isActive} />
                </div>
                <div className="mt-3"><RowActions v={v} chat={chat(v)} onEdit={() => setEditing(v)} onDelete={() => window.confirm(`Delete ${v.name}?`) && remove.mutate(v)} /></div>
              </li>
            ))}
          </ul>
          <Pagination page={current} pageSize={PAGE_SIZE} total={filtered.length} noun="vendors" onPage={setPage} />
        </div>
      )}
      {editing && <VendorModal vendor={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ActiveBadge({ on }: { on: boolean }) {
  return <span className={cn('inline-flex px-2.5 py-1 rounded-full text-xs font-bold border', on ? 'bg-success-50 text-success-700 border-success-200' : 'bg-ink-50 text-ink-500 border-ink-200')}>{on ? 'Active' : 'Inactive'}</span>;
}

function RowActions({ v, chat, onEdit, onDelete }: { v: Vendor; chat: string | null; onEdit: () => void; onDelete: () => void }) {
  const base = 'p-2.5 rounded-xl transition-colors';
  return (
    <div className="flex gap-1.5 md:justify-end">
      {chat ? (
        <a href={chat} target="_blank" rel="noopener noreferrer" title="WhatsApp" aria-label={`WhatsApp ${v.name}`} className={cn(base, 'bg-success-50 text-success-600 hover:bg-success-100')}><MessageCircle size={16} /></a>
      ) : (
        <span title="No valid mobile number" className={cn(base, 'bg-ink-50 text-ink-300 cursor-not-allowed')}><MessageCircle size={16} /></span>
      )}
      {v.mobile && <a href={`tel:${v.mobile}`} title="Call" aria-label={`Call ${v.name}`} className={cn(base, 'bg-ink-100 text-ink-600 hover:bg-ink-200')}><Phone size={16} /></a>}
      <button onClick={onEdit} title="Edit" aria-label={`Edit ${v.name}`} className={cn(base, 'bg-primary-50 text-primary-600 hover:bg-primary-100')}><Pencil size={16} /></button>
      <button onClick={onDelete} title="Delete" aria-label={`Delete ${v.name}`} className={cn(base, 'bg-danger-50 text-danger-600 hover:bg-danger-100')}><Trash2 size={16} /></button>
    </div>
  );
}
