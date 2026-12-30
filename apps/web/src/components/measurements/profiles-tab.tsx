'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, History, Pencil, Plus, Ruler, Search, Trash2, User } from 'lucide-react';
import toast from 'react-hot-toast';
import { del, get } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { loadPickedCustomer, type PickedCustomer } from '@/components/orders/customer-picker';
import { ProfileModal } from './profile-modal';
import { byFieldOrder, formatDate, useSizeFields, type MeasurementValues, type ProfileHistoryEntry, type ProfileRow, type SizeProfile } from './types';

const PAGE_SIZE = 12;

interface ProfileList {
  data: ProfileRow[];
  total: number;
  page: number;
  pageSize: number;
  garmentTypes: string[];
}

type Editing = { profile?: SizeProfile; customer?: PickedCustomer | null } | null;

export function ProfilesTab({ customerId }: { customerId?: string }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const [garmentType, setGarmentType] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Editing>(null);
  const [history, setHistory] = useState<SizeProfile | null>(null);

  const customer = useQuery({ queryKey: ['size-profiles', 'customer-info', customerId], queryFn: () => loadPickedCustomer(customerId!), enabled: !!customerId });
  const mine = useQuery({ queryKey: ['size-profiles', 'customer', customerId], queryFn: () => get<SizeProfile[]>(`/customers/${customerId}/size-profiles`), enabled: !!customerId });
  const all = useQuery({
    queryKey: ['size-profiles', 'all', term, garmentType, page],
    queryFn: () => get<ProfileList>('/size-profiles', { search: term || undefined, garmentType: garmentType || undefined, page, pageSize: PAGE_SIZE }),
    enabled: !customerId,
    placeholderData: (prev) => prev,
  });

  const remove = useMutation({
    mutationFn: (p: SizeProfile) => del(`/size-profiles/${p.id}`),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ['size-profiles'] }), qc.invalidateQueries({ queryKey: ['customers'] })]);
      toast.success('Profile deleted');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const askDelete = (p: SizeProfile) => window.confirm(`Delete the profile "${p.name}"? Past orders keep their measurements.`) && remove.mutate(p);

  const submitSearch = (e: FormEvent) => { e.preventDefault(); setTerm(search.trim()); setPage(1); };

  // ----- one customer -----
  if (customerId) {
    const c = customer.data;
    const rows = mine.data ?? [];
    return (
      <div className="space-y-5">
        <div className="bg-white rounded-2xl shadow-sm border border-ink-100 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="p-3 bg-secondary-50 text-secondary-600 rounded-xl self-start"><User size={22} /></div>
          <div className="flex-1 min-w-0">
            <p className="text-[10px] font-semibold text-ink-500">Measurement profiles for</p>
            {customer.isLoading ? <div className="h-6 w-48 bg-ink-100 rounded animate-pulse mt-1" /> : (
              <h2 className="text-lg sm:text-xl font-bold text-ink-800 truncate">{c?.name ?? 'Customer'} <span className="text-sm font-medium text-ink-500">{c?.code}{c?.phone ? ` · ${c.phone}` : ''}</span></h2>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => router.push(`/app/customers/${customerId}`)} className="px-3.5 py-2.5 bg-ink-100 hover:bg-ink-200 rounded-xl text-sm font-bold text-ink-700 flex items-center gap-1.5"><ChevronLeft size={16} /> Customer</button>
            <button onClick={() => router.push('/app/measurements?tab=customers')} className="px-3.5 py-2.5 bg-ink-100 hover:bg-ink-200 rounded-xl text-sm font-bold text-ink-700">All customers</button>
            <button onClick={() => setEditing({ customer: c ?? null })} disabled={!c} className="px-4 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-xl text-sm font-bold flex items-center gap-1.5 disabled:opacity-50"><Plus size={16} /> New Profile</button>
          </div>
        </div>

        {mine.isLoading ? <Skeleton /> : mine.isError ? <p className="text-sm text-danger-600">{errorMessage(mine.error)}</p> : rows.length === 0 ? (
          <Empty
            title="No measurement profiles yet"
            text="Save this customer's measurements once and they auto-fill on every future order."
            action={c ? <button onClick={() => setEditing({ customer: c })} className="px-5 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-xl font-bold text-sm">Create first profile</button> : null}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {rows.map((p) => (
              <ProfileCard key={p.id} p={p} onEdit={() => setEditing({ profile: p, customer: c })} onHistory={() => setHistory(p)} onDelete={() => askDelete(p)} />
            ))}
          </div>
        )}
        {modals()}
      </div>
    );
  }

  // ----- all customers -----
  const data = all.data;
  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl shadow-sm border border-ink-100 p-3 sm:p-4 flex flex-col lg:flex-row gap-3">
        <form onSubmit={submitSearch} className="flex gap-2 flex-1 min-w-0">
          <div className="relative flex-1 min-w-0">
            <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-500" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by customer name, phone, ID or profile name..." className="w-full pl-10 pr-3 py-3 bg-ink-50 border border-ink-200 rounded-xl focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 outline-none text-sm" />
          </div>
          <button type="submit" className="px-5 py-3 bg-primary-600 hover:bg-primary-700 text-white rounded-xl font-bold text-sm">Search</button>
        </form>
        <div className="flex gap-2">
          <select value={garmentType} onChange={(e) => { setGarmentType(e.target.value); setPage(1); }} aria-label="Garment type" className="px-3 py-3 bg-ink-50 border border-ink-200 rounded-xl text-sm font-medium">
            <option value="">All garments</option>
            {(data?.garmentTypes ?? []).map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
          <button onClick={() => setEditing({})} className="px-4 py-3 bg-secondary-600 hover:bg-secondary-700 text-white rounded-xl text-sm font-bold flex items-center gap-1.5 whitespace-nowrap"><Plus size={16} /> New Profile</button>
        </div>
      </div>

      {all.isLoading ? <Skeleton /> : all.isError ? <p className="text-sm text-danger-600">{errorMessage(all.error)}</p> : !data || data.data.length === 0 ? (
        <Empty
          title={term || garmentType ? 'No profiles match' : 'No measurement profiles yet'}
          text={term || garmentType ? 'Try a different name, phone number or garment.' : 'Profiles are saved per customer, either here or from the order form with “Save as Template”.'}
          action={!term && !garmentType ? <button onClick={() => setEditing({})} className="px-5 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-xl font-bold text-sm">Create a profile</button> : null}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {data.data.map((p) => (
              <ProfileCard
                key={p.id}
                p={p}
                customerLine={{ name: p.customerName, code: p.customerCode, onOpen: () => router.push(`/app/measurements?customerId=${p.customerId}`) }}
                onEdit={() => setEditing({ profile: p, customer: { id: p.customerId, name: p.customerName, code: p.customerCode, phone: p.customerPhone, isBlacklisted: false } })}
                onHistory={() => setHistory(p)}
                onDelete={() => askDelete(p)}
              />
            ))}
          </div>
          <div className="bg-white rounded-2xl border border-ink-100 overflow-hidden">
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} noun="profiles" onPage={setPage} />
          </div>
        </>
      )}
      {modals()}
    </div>
  );

  function modals() {
    return (
      <>
        {editing && <ProfileModal profile={editing.profile} customer={editing.customer} onClose={() => setEditing(null)} onSaved={() => setEditing(null)} />}
        {history && <HistoryModal profile={history} onClose={() => setHistory(null)} />}
      </>
    );
  }
}

function Skeleton() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
      {[0, 1, 2].map((i) => <div key={i} className="h-56 rounded-2xl bg-ink-100 animate-pulse" />)}
    </div>
  );
}

function Empty({ title, text, action }: { title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="bg-white rounded-2xl border border-ink-100 shadow-sm py-14 px-6 text-center">
      <Ruler size={44} className="mx-auto text-ink-300 mb-3" />
      <h3 className="text-lg font-bold text-ink-800">{title}</h3>
      <p className="text-sm text-ink-500 mt-1 max-w-md mx-auto">{text}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

const SHOWN = 8;

function ProfileCard({ p, customerLine, onEdit, onHistory, onDelete }: {
  p: SizeProfile;
  customerLine?: { name: string; code: string; onOpen: () => void };
  onEdit: () => void;
  onHistory: () => void;
  onDelete: () => void;
}) {
  const fields = useSizeFields();
  const [more, setMore] = useState(false);
  const entries = byFieldOrder(Object.entries(p.measurements), fields.data);
  const shown = more ? entries : entries.slice(0, SHOWN);
  const label = (k: string) => fields.data?.find((f) => f.name === k)?.displayName ?? k.replace(/_/g, ' ');
  const unit = (k: string) => fields.data?.find((f) => f.name === k)?.unit ?? 'in';
  return (
    <article className="bg-white rounded-2xl shadow-sm border border-ink-100 hover:shadow-md transition-shadow flex flex-col">
      <div className="p-4 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="font-bold text-ink-800 truncate">{p.name}</h3>
          <p className="text-xs font-bold text-secondary-600">{p.garmentType}</p>
          {customerLine && (
            <button onClick={customerLine.onOpen} className="mt-1 text-xs text-ink-500 hover:text-primary-600 flex items-center gap-1 max-w-full">
              <User size={12} className="shrink-0" /> <span className="truncate">{customerLine.name} · {customerLine.code}</span>
            </button>
          )}
        </div>
        <span className="text-[10px] font-bold uppercase bg-ink-100 text-ink-500 px-2 py-1 rounded-full shrink-0">v{p.version}</span>
      </div>
      <div className="px-4 pb-3 flex-1">
        <div className="grid grid-cols-2 gap-2">
          {shown.map(([k, v]) => (
            <div key={k} className="bg-ink-50 rounded-lg px-2.5 py-1.5">
              <p className="text-[10px] font-bold uppercase text-ink-500 truncate" title={label(k)}>{label(k)}</p>
              <p className="text-sm font-bold text-ink-800">{String(v)} <span className="text-[10px] font-medium text-ink-500">{unit(k)}</span></p>
            </div>
          ))}
        </div>
        {entries.length > SHOWN && (
          <button onClick={() => setMore(!more)} className="mt-2 text-xs font-bold text-primary-600 hover:text-primary-800">{more ? 'Show less' : `+${entries.length - SHOWN} more`}</button>
        )}
        {p.notes && <p className="mt-3 text-xs italic text-ink-500 bg-warning-50 border border-warning-100 rounded-lg p-2">“{p.notes}”</p>}
      </div>
      <div className="px-4 py-3 border-t border-ink-100 flex items-center justify-between gap-2">
        <p className="text-[11px] text-ink-500">Updated {formatDate(p.updatedAt)} · used {p.usageCount}×</p>
        <div className="flex gap-1">
          <IconBtn label="History" onClick={onHistory}><History size={15} /></IconBtn>
          <IconBtn label="Edit" onClick={onEdit}><Pencil size={15} /></IconBtn>
          <IconBtn label="Delete" onClick={onDelete} danger><Trash2 size={15} /></IconBtn>
        </div>
      </div>
    </article>
  );
}

function IconBtn({ label, onClick, danger, children }: { label: string; onClick: () => void; danger?: boolean; children: React.ReactNode }) {
  return (
    <button onClick={onClick} title={label} aria-label={label} className={cn('p-2 rounded-lg transition-colors', danger ? 'bg-danger-50 text-danger-600 hover:bg-danger-100' : 'bg-ink-100 text-ink-600 hover:bg-ink-200')}>{children}</button>
  );
}

/** Every saved version of a profile, with what changed from the version before it. */
function HistoryModal({ profile, onClose }: { profile: SizeProfile; onClose: () => void }) {
  const fields = useSizeFields();
  const q = useQuery({ queryKey: ['size-profiles', 'history', profile.id], queryFn: () => get<{ history: ProfileHistoryEntry[] }>(`/size-profiles/${profile.id}`) });
  const label = (k: string) => fields.data?.find((f) => f.name === k)?.displayName ?? k.replace(/_/g, ' ');
  const hist = q.data?.history ?? [];
  const diff = (cur: MeasurementValues, prev?: MeasurementValues) => {
    if (!prev) return null;
    const out: string[] = [];
    for (const k of new Set([...Object.keys(cur), ...Object.keys(prev)])) {
      if (String(cur[k] ?? '') !== String(prev[k] ?? '')) out.push(`${label(k)}: ${prev[k] ?? '—'} → ${cur[k] ?? 'removed'}`);
    }
    return out;
  };
  return (
    <Modal open onClose={onClose} title={`History · ${profile.name}`} icon={<History size={20} />} size="lg">
      <div className="p-4 sm:p-5">
        {q.isLoading ? <div className="h-32 rounded-xl bg-ink-100 animate-pulse" /> : q.isError ? <p className="text-sm text-danger-600">{errorMessage(q.error)}</p> : hist.length === 0 ? (
          <p className="text-sm text-ink-500 text-center py-6">No history recorded.</p>
        ) : (
          <ol className="space-y-3">
            {hist.map((h, i) => {
              const changes = diff(h.measurements, hist[i + 1]?.measurements);
              return (
                <li key={h.id} className="border border-ink-100 rounded-xl p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold bg-primary-50 text-primary-700 px-2.5 py-1 rounded-full">Version {h.version}{i === 0 ? ' · current' : ''}</span>
                    <span className="text-xs text-ink-500">{formatDate(h.createdAt)}{h.changedByName ? ` by ${h.changedByName}` : ''}</span>
                  </div>
                  {h.reason && <p className="text-sm text-ink-600 mt-2">Reason: {h.reason}</p>}
                  {changes === null ? (
                    <p className="text-xs text-ink-500 mt-2">{Object.keys(h.measurements).length} measurements saved.</p>
                  ) : changes.length === 0 ? (
                    <p className="text-xs text-ink-500 mt-2">No measurement changes.</p>
                  ) : (
                    <ul className="mt-2 space-y-0.5">{changes.map((c) => <li key={c} className="text-xs font-medium text-ink-700">{c}</li>)}</ul>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </Modal>
  );
}
