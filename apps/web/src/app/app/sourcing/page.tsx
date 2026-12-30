'use client';

import { useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Clock, Download, Inbox, Loader2, PackageSearch, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { del, download, get, patch } from '@/lib/api';
import { errorMessage, useDebounced } from '@/lib/hooks';
import { inrExact } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { SourcingModal } from '@/components/sourcing/sourcing-modal';
import {
  PriorityBadge, SOURCING_PRIORITY, SOURCING_STATUS, SOURCING_TYPE, STATUS_CLS, UrgencyBadge, fmtDay, label, urgencyOf,
  type SourcingItem, type SourcingList,
} from '@/components/sourcing/shared';

const PAGE_SIZE = 20;
type Due = '' | 'overdue' | 'urgent' | 'soon';

export default function SourcingPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [type, setType] = useState('');
  const [due, setDue] = useState<Due>('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<SourcingItem | 'new' | null>(null);
  const [removing, setRemoving] = useState<SourcingItem | null>(null);
  const [exporting, setExporting] = useState(false);
  const q = useDebounced(search.trim(), 300);

  const filters = { search: q || undefined, status: status || undefined, priority: priority || undefined, type: type || undefined, due: due || undefined };
  const list = useQuery({
    queryKey: ['sourcing', filters, page],
    queryFn: () => get<SourcingList>('/sourcing', { ...filters, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });
  const d = list.data;
  const st = d?.stats;

  const setStatusOf = useMutation({
    mutationFn: ({ id, status: s }: { id: string; status: string }) => patch(`/sourcing/${id}`, { status: s }),
    onSuccess: () => { toast.success('Status updated'); void qc.invalidateQueries({ queryKey: ['sourcing'] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => del(`/sourcing/${id}`),
    onSuccess: () => { toast.success('Sourcing item deleted'); setRemoving(null); void qc.invalidateQueries({ queryKey: ['sourcing'] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const filterBy = (fn: () => void) => { fn(); setPage(1); };
  const clear = () => filterBy(() => { setSearch(''); setStatus(''); setPriority(''); setType(''); setDue(''); });
  const anyFilter = !!(search || status || priority || type || due);

  const exportPdf = async () => {
    setExporting(true);
    try {
      await download('/sourcing/export.pdf', `Sourcing_${new Date().toLocaleDateString('en-CA')}.pdf`, filters);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setExporting(false);
    }
  };

  const select = 'rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-700 outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/15';
  const dueCount = (st?.dueOverdue ?? 0) + (st?.dueUrgent ?? 0) + (st?.dueSoon ?? 0);

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <span className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-primary-100 bg-primary-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-primary-700">
            <PackageSearch size={14} /> Procurement
          </span>
          <h1 className="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">Sourcing</h1>
          <p className="mt-1 text-sm text-ink-500">Track fabrics, trims and supplies you need to buy for client orders.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={exportPdf} disabled={exporting || !d?.total} className="inline-flex items-center gap-2 rounded-lg border border-ink-200 bg-white px-4 py-2.5 text-sm font-semibold text-ink-700 transition hover:border-primary-300 hover:text-primary-700 disabled:opacity-50">
            {exporting ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} Download PDF
          </button>
          <button type="button" onClick={() => setEditing('new')} className="inline-flex items-center gap-2 rounded-lg bg-primary-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-primary-800">
            <Plus size={16} /> Add sourcing
          </button>
        </div>
      </div>

      {/* Status counts: click to filter */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="All items" value={st?.total} sub={st ? `${inrExact(Number(st.totalAmountPaise))} total` : undefined} active={!status} onClick={() => filterBy(() => setStatus(''))} />
        {SOURCING_STATUS.map(([k, v]) => {
          const n = st ? { to_start: st.toStart, in_progress: st.inProgress, ordered: st.ordered, delivered: st.delivered, delayed: st.delayed }[k] : undefined;
          return <Stat key={k} label={v} value={n} active={status === k} tone={k === 'delayed' && n ? 'danger' : undefined} onClick={() => filterBy(() => setStatus(status === k ? '' : k))} />;
        })}
      </div>

      {dueCount > 0 && (
        <section aria-label="Sourcing due soon" className="rounded-2xl border border-ink-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="flex items-center gap-2 font-semibold text-ink-900"><Clock size={18} className="text-warning-600" /> Sourcing due soon</h2>
              <p className="mt-0.5 text-sm text-ink-500">Items needed within 5 days or already late, not yet delivered.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <DuePill on={due === 'overdue'} cls="bg-danger-50 text-danger-700 ring-danger-200" onClick={() => filterBy(() => setDue(due === 'overdue' ? '' : 'overdue'))}>Overdue {st?.dueOverdue ?? 0}</DuePill>
              <DuePill on={due === 'urgent'} cls="bg-warning-50 text-warning-800 ring-warning-200" onClick={() => filterBy(() => setDue(due === 'urgent' ? '' : 'urgent'))}>Urgent {st?.dueUrgent ?? 0}</DuePill>
              <DuePill on={due === 'soon'} cls="bg-primary-50 text-primary-700 ring-primary-200" onClick={() => filterBy(() => setDue(due === 'soon' ? '' : 'soon'))}>Due soon {st?.dueSoon ?? 0}</DuePill>
            </div>
          </div>
          {!!d?.dueTop.length && (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {d.dueTop.map((r) => (
                <div key={r.id} className="flex items-start justify-between gap-3 rounded-xl border border-ink-100 p-3.5">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-ink-900">{r.productName}</p>
                    <p className="mt-0.5 truncate text-xs text-ink-500">{r.clientLabel || r.customerName || 'No client'} · needed {fmtDay(r.deliveryDate)}</p>
                  </div>
                  <UrgencyBadge value={urgencyOf(r.status, r.daysLeft)} />
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-2xl border border-ink-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
          <input value={search} onChange={(e) => filterBy(() => setSearch(e.target.value))} placeholder="Search product, client, supplier or order..." aria-label="Search sourcing" className="w-full rounded-lg border border-ink-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/15" />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <select aria-label="Filter by status" value={status} onChange={(e) => filterBy(() => setStatus(e.target.value))} className={select}>
            <option value="">All statuses</option>
            {SOURCING_STATUS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select aria-label="Filter by type" value={type} onChange={(e) => filterBy(() => setType(e.target.value))} className={select}>
            <option value="">All types</option>
            {SOURCING_TYPE.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <select aria-label="Filter by priority" value={priority} onChange={(e) => filterBy(() => setPriority(e.target.value))} className={select}>
            <option value="">All priorities</option>
            {SOURCING_PRIORITY.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          {anyFilter && (
            <button type="button" onClick={clear} className="inline-flex items-center justify-center gap-1 rounded-lg px-3 py-2 text-sm font-semibold text-ink-600 hover:bg-ink-100"><X size={14} /> Clear</button>
          )}
        </div>
      </div>

      {list.isError && <div role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm text-danger-800">{errorMessage(list.error)}</div>}

      {/* List */}
      <div className="overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-sm">
        {list.isLoading ? (
          <div className="flex items-center justify-center gap-2 p-12 text-sm text-ink-500"><Loader2 size={18} className="animate-spin text-primary-600" /> Loading sourcing...</div>
        ) : !d?.data.length ? (
          <div className="flex flex-col items-center gap-2 p-12 text-center">
            <Inbox size={36} className="text-ink-300" />
            <p className="font-semibold text-ink-800">{anyFilter ? 'Nothing matches these filters' : 'No sourcing items yet'}</p>
            <p className="text-sm text-ink-500">{anyFilter ? 'Try clearing a filter.' : 'Add the fabrics and trims you need to buy for your orders.'}</p>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full text-sm">
                <thead className="border-b border-ink-200 bg-ink-50 text-left text-[11px] font-semibold uppercase tracking-wider text-ink-500">
                  <tr>
                    <th className="px-4 py-3">Client / order</th>
                    <th className="px-4 py-3">Product</th>
                    <th className="px-4 py-3">Qty</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Priority</th>
                    <th className="px-4 py-3">Supplier</th>
                    <th className="px-4 py-3">Needed by</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {d.data.map((r) => (
                    <tr key={r.id} className="align-top transition-colors hover:bg-ink-50/60" data-testid="sourcing-row">
                      <td className="px-4 py-3">
                        <p className="font-medium text-ink-900">{r.clientLabel || r.customerName || '-'}</p>
                        {r.orderCode && <Link href={`/app/orders/${r.orderId}`} className="font-mono text-xs font-semibold text-primary-700 hover:underline">#{r.orderCode}</Link>}
                      </td>
                      <td className="max-w-[240px] px-4 py-3">
                        <p className="font-semibold text-ink-900">{r.productName}</p>
                        <p className="text-xs text-ink-500">{label(SOURCING_TYPE, r.type)}{r.notes ? ` · ${r.notes}` : ''}</p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-ink-700">{Number(r.quantity)}{r.unit ? ` ${r.unit}` : ''}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-medium text-ink-900">{r.amountPaise != null ? inrExact(Number(r.amountPaise)) : '-'}</td>
                      <td className="px-4 py-3"><StatusSelect item={r} onChange={(s) => setStatusOf.mutate({ id: r.id, status: s })} /></td>
                      <td className="px-4 py-3"><PriorityBadge value={r.priority} /></td>
                      <td className="px-4 py-3 text-ink-600">{r.supplier || '-'}</td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <p className="text-ink-700">{fmtDay(r.deliveryDate)}</p>
                        <UrgencyBadge value={urgencyOf(r.status, r.daysLeft)} />
                      </td>
                      <td className="px-4 py-3"><RowActions item={r} onEdit={() => setEditing(r)} onDelete={() => setRemoving(r)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-ink-100 lg:hidden">
              {d.data.map((r) => (
                <li key={r.id} className="space-y-2 p-4" data-testid="sourcing-card">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-ink-900">{r.productName}</p>
                      <p className="text-xs text-ink-500">{label(SOURCING_TYPE, r.type)} · {Number(r.quantity)}{r.unit ? ` ${r.unit}` : ''} · {r.amountPaise != null ? inrExact(Number(r.amountPaise)) : 'no amount'}</p>
                      <p className="mt-0.5 text-xs text-ink-600">{r.clientLabel || r.customerName || 'No client'}{r.orderCode ? ` · #${r.orderCode}` : ''}{r.supplier ? ` · ${r.supplier}` : ''}</p>
                    </div>
                    <RowActions item={r} onEdit={() => setEditing(r)} onDelete={() => setRemoving(r)} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusSelect item={r} onChange={(s) => setStatusOf.mutate({ id: r.id, status: s })} />
                    <PriorityBadge value={r.priority} />
                    <span className="text-xs text-ink-500">Needed {fmtDay(r.deliveryDate)}</span>
                    <UrgencyBadge value={urgencyOf(r.status, r.daysLeft)} />
                  </div>
                </li>
              ))}
            </ul>
            <div className="border-t border-ink-100 px-4 py-3">
              <Pagination page={d.page} pageSize={d.pageSize} total={d.total} noun="items" onPage={setPage} />
            </div>
          </>
        )}
      </div>

      {editing && <SourcingModal item={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {removing && (
        <Modal open onClose={() => setRemoving(null)} tone="danger" size="sm" title="Delete sourcing item" icon={<AlertTriangle size={20} />}>
          <div className="space-y-4 p-5">
            <p className="text-sm text-ink-700">Delete <span className="font-semibold">{removing.productName}</span>? This cannot be undone.</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRemoving(null)} className="rounded-lg border border-ink-200 px-4 py-2 text-sm font-semibold text-ink-700 hover:bg-ink-50">Cancel</button>
              <button type="button" disabled={remove.isPending} onClick={() => remove.mutate(removing.id)} className="inline-flex items-center gap-2 rounded-lg bg-danger-600 px-4 py-2 text-sm font-semibold text-white hover:bg-danger-700 disabled:opacity-60">
                {remove.isPending && <Loader2 size={14} className="animate-spin" />} Delete
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Stat({ label: l, value, sub, active, tone, onClick }: { label: string; value?: number; sub?: string; active?: boolean; tone?: 'danger'; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cn('rounded-xl border bg-white p-4 text-left shadow-sm transition hover:border-primary-300', active ? 'border-primary-500 ring-2 ring-primary-500/15' : 'border-ink-200')}>
      <p className="text-xs font-medium text-ink-500">{l}</p>
      <p className={cn('mt-1 text-2xl font-bold tracking-tight', tone === 'danger' ? 'text-danger-600' : 'text-ink-900')}>{value ?? '—'}</p>
      {sub && <p className="mt-0.5 truncate text-[11px] text-ink-500">{sub}</p>}
    </button>
  );
}

function DuePill({ on, cls, onClick, children }: { on: boolean; cls: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className={cn('rounded-full px-3 py-1 text-xs font-semibold ring-1 transition', cls, on && 'ring-2 ring-offset-1')}>{children}</button>
  );
}

function StatusSelect({ item, onChange }: { item: SourcingItem; onChange: (s: string) => void }) {
  return (
    <select aria-label={`Status of ${item.productName}`} value={item.status} onChange={(e) => onChange(e.target.value)}
      className={cn('rounded-lg border px-2 py-1.5 text-xs font-semibold outline-none focus:ring-2 focus:ring-primary-500/20', STATUS_CLS[item.status])}>
      {SOURCING_STATUS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
    </select>
  );
}

function RowActions({ item, onEdit, onDelete }: { item: SourcingItem; onEdit: () => void; onDelete: () => void }) {
  return (
    <div className="flex justify-end gap-1">
      <button type="button" onClick={onEdit} aria-label={`Edit ${item.productName}`} className="rounded-lg p-2 text-ink-500 transition hover:bg-primary-50 hover:text-primary-700"><Pencil size={15} /></button>
      <button type="button" onClick={onDelete} aria-label={`Delete ${item.productName}`} className="rounded-lg p-2 text-ink-500 transition hover:bg-danger-50 hover:text-danger-600"><Trash2 size={15} /></button>
    </div>
  );
}
