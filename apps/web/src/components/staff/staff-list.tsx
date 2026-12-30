'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, CalendarPlus, Eye, Inbox, Loader2, MessageCircle, Pencil, Plus, Search, Trash2, UserCheck, Users, UserX, Palmtree } from 'lucide-react';
import toast from 'react-hot-toast';
import { whatsappChatUrl, type StaffType } from '@bw/domain';
import { del, get } from '@/lib/api';
import { errorMessage, useDebounced } from '@/lib/hooks';
import { inrExact } from '@/lib/format';
import { TONES } from '@/lib/theme';
import { btnDanger, btnPrimary, btnSecondary, card, iconBtn, selectCls } from '@/lib/styles';
import { cn } from '@/lib/utils';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { LeaveModal } from '@/components/hr/leave-modal';
import { PersonModal } from './person-modal';
import { AvailabilityBadge, PLURAL, STAFF_TYPES, typeLabel, useRefreshStaff, type Person, type StaffStats } from './shared';

const PAGE_SIZE = 20;

/** Staff directory: every role (Employees) or one role (Tailors, Helpers ...), with work counts and quick actions. */
export function StaffList({ type }: { type?: StaffType }) {
  const [search, setSearch] = useState('');
  const [active, setActive] = useState<'true' | 'false' | 'all'>('true');
  const [role, setRole] = useState<'all' | StaffType>('all');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Person | 'new' | null>(null);
  const [removing, setRemoving] = useState<Person | null>(null);
  const [leaveFor, setLeaveFor] = useState<Person | null>(null);
  const q = useDebounced(search.trim(), 300);
  const effectiveType = type ?? (role === 'all' ? undefined : role);
  const filters = { type: effectiveType, active, search: q || undefined };
  useEffect(() => setPage(1), [effectiveType, active, q]);

  const list = useQuery({
    queryKey: ['people', 'list', filters, page],
    queryFn: () => get<{ data: Person[]; total: number }>('/people', { ...filters, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  });
  const stats = useQuery({ queryKey: ['people', 'stats'], queryFn: () => get<StaffStats>('/people/stats') });
  const s = stats.data;
  const t = type ? s?.byType[type] : undefined;
  const kpis = [
    { label: type ? `Total ${PLURAL[type].toLowerCase()}` : 'Total staff', value: type ? (t?.total ?? 0) : (s?.total ?? 0), icon: Users, tone: 'primary' as const },
    { label: 'Active', value: type ? (t?.active ?? 0) : (s?.active ?? 0), icon: UserCheck, tone: 'success' as const },
    { label: 'Available for work', value: type ? (t?.available ?? 0) : (s?.available ?? 0), icon: UserCheck, tone: 'accent' as const },
    { label: 'On leave today', value: type ? (t?.on_leave ?? 0) : (s?.onLeave ?? 0), icon: Palmtree, tone: 'secondary' as const },
  ];
  const title = type ? PLURAL[type] : 'Employees';
  const rows = list.data?.data ?? [];

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl"><Users className="text-primary-600" size={28} /> {title}</h1>
          <p className="mt-1 text-sm text-ink-500">{type ? `Your ${PLURAL[type].toLowerCase()}, their work and availability.` : 'Everyone who works in your shop, with their work and availability.'}</p>
        </div>
        <button type="button" onClick={() => setEditing('new')} className={btnPrimary}><Plus size={16} /> Add {type ? typeLabel(type).toLowerCase() : 'staff member'}</button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.label} className={cn(card, 'flex items-center gap-3 p-4')}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ background: TONES[k.tone].bg, color: TONES[k.tone].color }}><k.icon size={18} /></span>
            <span><span className="block text-xs font-semibold text-ink-500">{k.label}</span><span className="block text-xl font-bold text-ink-900">{stats.isLoading ? '…' : k.value}</span></span>
          </div>
        ))}
      </div>

      {!type && (
        <div role="tablist" aria-label="Role" className="flex flex-wrap gap-1 rounded-xl border border-ink-200 bg-white p-1 shadow-sm">
          {(['all', ...STAFF_TYPES] as const).map((r) => (
            <button key={r} type="button" role="tab" aria-selected={role === r} onClick={() => setRole(r)}
              className={cn('rounded-lg px-3 py-2 text-sm font-semibold transition', role === r ? 'bg-primary-700 text-white shadow-sm' : 'text-ink-600 hover:bg-ink-100')}>
              {r === 'all' ? 'All roles' : PLURAL[r]}
              {r !== 'all' && <span className={cn('ml-1.5 rounded-full px-1.5 text-[11px]', role === r ? 'bg-white/20' : 'bg-ink-100')}>{s?.byType[r]?.active ?? 0}</span>}
            </button>
          ))}
        </div>
      )}

      <div className={cn(card, 'flex flex-col gap-3 p-4 sm:flex-row sm:items-center')}>
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search staff" placeholder="Search name, code or phone..." className="w-full rounded-lg border border-ink-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/15" />
        </div>
        <select aria-label="Filter by status" value={active} onChange={(e) => setActive(e.target.value as typeof active)} className={selectCls}>
          <option value="true">Active only</option>
          <option value="false">Inactive only</option>
          <option value="all">Active and inactive</option>
        </select>
      </div>

      {list.isError && <div role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm text-danger-800">{errorMessage(list.error)}</div>}

      {list.isLoading ? (
        <div className={cn(card, 'flex items-center justify-center gap-2 p-12 text-sm text-ink-500')}><Loader2 size={18} className="animate-spin text-primary-600" /> Loading...</div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-ink-300 bg-white p-12 text-center">
          <Inbox size={36} className="text-ink-400" />
          <p className="font-semibold text-ink-700">No {title.toLowerCase()} found</p>
          <p className="text-sm text-ink-500">{q || active !== 'true' ? 'Try another search or status.' : 'Add your first one to start assigning work.'}</p>
          <button type="button" onClick={() => setEditing('new')} className={btnPrimary}><Plus size={16} /> Add {type ? typeLabel(type).toLowerCase() : 'staff member'}</button>
        </div>
      ) : (
        <div className={cn(card, 'overflow-hidden', list.isFetching && 'opacity-70')}>
          <table className="hidden w-full text-sm md:table">
            <thead className="border-b border-ink-200 bg-ink-50 text-left text-xs font-semibold text-ink-600">
              <tr>
                <th className="px-4 py-3">Staff</th>
                {!type && <th className="px-4 py-3">Role</th>}
                <th className="px-4 py-3">Specialization</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-center">Work</th>
                <th className="px-4 py-3 text-right">Basic salary</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {rows.map((p) => (
                <tr key={p.id} data-testid="staff-row" className="hover:bg-ink-50/60">
                  <td className="px-4 py-3">
                    <Link href={`/app/staff/${p.id}`} className="font-semibold text-ink-900 hover:text-primary-700">{p.name}</Link>
                    <p className="text-xs text-ink-500">{p.code}{p.phone ? ` · ${p.phone}` : ''}</p>
                  </td>
                  {!type && <td className="px-4 py-3 text-ink-700">{typeLabel(p.type)}</td>}
                  <td className="max-w-[14rem] px-4 py-3 text-ink-700">
                    <p className="truncate">{p.specialization || '—'}</p>
                    {p.experienceYears != null && <p className="text-xs text-ink-500">{Number(p.experienceYears)} yrs experience</p>}
                  </td>
                  <td className="px-4 py-3"><AvailabilityBadge p={p} /></td>
                  <td className="px-4 py-3"><WorkCounts p={p} /></td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-ink-800">{Number(p.basicSalaryPaise) ? inrExact(Number(p.basicSalaryPaise)) : '—'}</td>
                  <td className="px-4 py-3"><RowActions p={p} onEdit={setEditing} onLeave={setLeaveFor} onDelete={setRemoving} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="divide-y divide-ink-100 md:hidden">
            {rows.map((p) => (
              <li key={p.id} data-testid="staff-card" className="space-y-2 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link href={`/app/staff/${p.id}`} className="font-semibold text-ink-900">{p.name}</Link>
                    <p className="text-xs text-ink-500">{p.code} · {typeLabel(p.type)}{p.phone ? ` · ${p.phone}` : ''}</p>
                  </div>
                  <AvailabilityBadge p={p} />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <WorkCounts p={p} />
                  <RowActions p={p} onEdit={setEditing} onLeave={setLeaveFor} onDelete={setRemoving} />
                </div>
              </li>
            ))}
          </ul>
          {list.data && list.data.total > PAGE_SIZE && (
            <div className="border-t border-ink-100 p-3"><Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} noun="staff" onPage={setPage} /></div>
          )}
        </div>
      )}

      {editing && <PersonModal person={editing === 'new' ? undefined : editing} defaultType={type ?? (role === 'all' ? undefined : role)} onClose={() => setEditing(null)} />}
      {leaveFor && <LeaveModal personId={leaveFor.id} onClose={() => setLeaveFor(null)} />}
      {removing && <DeletePersonModal person={removing} onClose={() => setRemoving(null)} />}
    </div>
  );
}

function WorkCounts({ p }: { p: Person }) {
  return (
    <div className="flex justify-center gap-3 text-center text-[11px] text-ink-500" title="Job stages assigned, done and still open">
      <span><b className="block text-sm text-ink-900">{p.assigned ?? 0}</b>Assigned</span>
      <span><b className="block text-sm text-success-700">{p.completed ?? 0}</b>Done</span>
      <span><b className="block text-sm text-warning-700">{p.pending ?? 0}</b>Open</span>
    </div>
  );
}

function RowActions({ p, onEdit, onLeave, onDelete }: { p: Person; onEdit: (p: Person) => void; onLeave: (p: Person) => void; onDelete: (p: Person) => void }) {
  const wa = whatsappChatUrl(p.phone);
  return (
    <div className="flex justify-end gap-0.5">
      <Link href={`/app/staff/${p.id}`} aria-label={`View ${p.name}`} title="View" className={iconBtn}><Eye size={16} /></Link>
      <button type="button" onClick={() => onEdit(p)} aria-label={`Edit ${p.name}`} title="Edit" className={iconBtn}><Pencil size={16} /></button>
      <button type="button" onClick={() => onLeave(p)} aria-label={`Apply leave for ${p.name}`} title="Apply leave" className={iconBtn}><CalendarPlus size={16} /></button>
      {wa && <a href={wa} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${p.name}`} title="WhatsApp" className="rounded-lg p-2 text-ink-500 transition hover:bg-success-50 hover:text-success-700"><MessageCircle size={16} /></a>}
      <button type="button" onClick={() => onDelete(p)} aria-label={`Delete ${p.name}`} title="Delete" className="rounded-lg p-2 text-ink-500 transition hover:bg-danger-50 hover:text-danger-700"><Trash2 size={16} /></button>
    </div>
  );
}

export function DeletePersonModal({ person, onClose, onDone }: { person: Person; onClose: () => void; onDone?: () => void }) {
  const refresh = useRefreshStaff();
  const remove = useMutation({
    mutationFn: () => del(`/people/${person.id}`),
    onSuccess: async () => { await refresh(); toast.success(`${person.name} removed`); onClose(); onDone?.(); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Modal open onClose={onClose} tone="danger" size="sm" title="Remove staff member" icon={<AlertTriangle size={20} />}>
      <div className="space-y-4 p-5">
        <p className="text-sm text-ink-700">Remove <span className="font-semibold">{person.name} ({person.code})</span>? Their past work, attendance and salary records are kept.</p>
        <p className="flex items-start gap-2 rounded-lg bg-ink-50 p-3 text-xs text-ink-600"><UserX size={14} className="mt-0.5 shrink-0" /> To keep them on file but stop assigning work, edit them and untick Active instead.</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btnSecondary}>Cancel</button>
          <button type="button" disabled={remove.isPending} onClick={() => remove.mutate()} className={btnDanger}>{remove.isPending ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Remove</button>
        </div>
      </div>
    </Modal>
  );
}

