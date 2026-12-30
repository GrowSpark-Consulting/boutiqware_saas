'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Edit, Eye, EyeOff, Plus, Power, Ruler, Search, Settings2, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { del, patch } from '@/lib/api';
import { errorMessage, useDebounced } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Pagination } from '@/components/ui/pagination';
import { FieldsManager } from './fields-manager';
import { useAllTemplates, type SizeTemplate } from './types';

const PAGE_SIZE = 10;

/** Delete / switch a template on or off. Shared by the list and the details page. */
export function useTemplateActions(after?: () => void) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ['size-templates'] });
  const toggle = useMutation({
    mutationFn: (t: SizeTemplate) => patch(`/size-templates/${t.id}/toggle`),
    onSuccess: async (_d, t) => { await refresh(); toast.success(`Template ${t.isActive ? 'deactivated' : 'activated'}`); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (t: SizeTemplate) => del(`/size-templates/${t.id}`),
    onSuccess: async (_d, t) => {
      // Do not refetch the template that was just deleted (its details page may still be open).
      await qc.invalidateQueries({ queryKey: ['size-templates'], predicate: (q) => q.queryKey[1] !== t.id });
      toast.success('Template deleted');
      after?.();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const askDelete = (t: SizeTemplate) =>
    window.confirm(`Delete "${t.name}"? Saved customer measurements are not affected.`) && remove.mutate(t);
  return { toggle, remove, askDelete };
}

export function TemplatesTab() {
  const router = useRouter();
  const q = useAllTemplates();
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim().toLowerCase(), 400);
  const [showInactive, setShowInactive] = useState(false);
  const [page, setPage] = useState(1);
  const [manage, setManage] = useState(false);
  const { toggle, askDelete } = useTemplateActions();

  const all = q.data ?? [];
  const filtered = useMemo(
    () =>
      all.filter((t) => (showInactive || t.isActive) && (!term || [t.name, t.garmentType, t.description].some((x) => x?.toLowerCase().includes(term)))),
    [all, term, showInactive],
  );
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const rows = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const inactiveCount = all.filter((t) => !t.isActive).length;

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl shadow-sm border border-ink-100 p-3 sm:p-4 flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1 min-w-0">
          <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-500" />
          <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search by template name or garment..." className="w-full pl-10 pr-3 py-3 bg-ink-50 border border-ink-200 rounded-xl focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 outline-none text-sm" />
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => { setShowInactive(!showInactive); setPage(1); }} className={cn('px-4 py-3 rounded-xl text-sm font-bold flex items-center gap-2 transition-all', showInactive ? 'bg-secondary-600 text-white shadow-lg' : 'bg-ink-100 text-ink-700 hover:bg-ink-200')}>
            {showInactive ? <Eye size={16} /> : <EyeOff size={16} />} {showInactive ? 'Showing all' : `Show inactive${inactiveCount ? ` (${inactiveCount})` : ''}`}
          </button>
          <button onClick={() => setManage(true)} className="px-4 py-3 bg-ink-100 hover:bg-ink-200 rounded-xl text-sm font-bold text-ink-700 flex items-center gap-2"><Settings2 size={16} /> Fields</button>
          <button onClick={() => router.push('/app/measurements/new')} className="px-4 py-3 bg-primary-600 hover:bg-primary-700 text-white rounded-xl text-sm font-bold flex items-center gap-2 shadow-lg whitespace-nowrap"><Plus size={16} /> Add New Template</button>
        </div>
      </div>

      {q.isLoading ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-24 rounded-2xl bg-ink-100 animate-pulse" />)}</div>
      ) : q.isError ? (
        <p className="text-sm text-danger-600">{errorMessage(q.error)}</p>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-ink-100 shadow-sm py-14 px-6 text-center">
          <Ruler size={44} className="mx-auto text-ink-300 mb-3" />
          <h3 className="text-lg font-bold text-ink-800">No templates found</h3>
          <p className="text-sm text-ink-500 mt-1">{term ? `Nothing matches “${search.trim()}”.` : 'Create your first measurement template.'}</p>
          {!term && <button onClick={() => router.push('/app/measurements/new')} className="mt-5 px-5 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-xl font-bold text-sm">Create template</button>}
        </div>
      ) : (
        <div className="bg-white rounded-2xl shadow-sm border border-ink-100 overflow-hidden">
          <ul className="divide-y divide-ink-100">
            {rows.map((t) => (
              <li key={t.id} className={cn('p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-3 hover:bg-ink-50/60 transition-colors', !t.isActive && 'bg-warning-50/40')}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button onClick={() => router.push(`/app/measurements/${t.id}`)} className={cn('font-bold text-left hover:text-primary-600 truncate', t.isActive ? 'text-ink-800' : 'text-ink-500')}>{t.name}</button>
                    {t.garmentType && <span className="text-[11px] font-bold bg-secondary-50 text-secondary-600 px-2 py-0.5 rounded-full">{t.garmentType}</span>}
                    {!t.isActive && <span className="text-[11px] font-bold uppercase bg-warning-100 text-warning-600 px-2 py-0.5 rounded-full">Inactive</span>}
                  </div>
                  {t.description && <p className="text-sm text-ink-500 mt-1 line-clamp-2">{t.description}</p>}
                  <p className="text-xs text-ink-500 mt-1">
                    {t.fields.length} size field{t.fields.length === 1 ? '' : 's'}
                    {t.fields.some((f) => f.required) && ` · ${t.fields.filter((f) => f.required).length} required`}
                  </p>
                </div>
                <div className="flex gap-1.5 self-end sm:self-center">
                  <Act label="View details" onClick={() => router.push(`/app/measurements/${t.id}`)}><Eye size={16} /></Act>
                  <Act label={t.isActive ? 'Deactivate' : 'Activate'} onClick={() => toggle.mutate(t)} tone={t.isActive ? 'green' : 'orange'} disabled={toggle.isPending}><Power size={16} /></Act>
                  <Act label="Edit" onClick={() => router.push(`/app/measurements/${t.id}/edit`)} tone="blue"><Edit size={16} /></Act>
                  <Act label="Delete" onClick={() => askDelete(t)} tone="red"><Trash2 size={16} /></Act>
                </div>
              </li>
            ))}
          </ul>
          <Pagination page={current} pageSize={PAGE_SIZE} total={filtered.length} noun="templates" onPage={setPage} />
        </div>
      )}
      <FieldsManager open={manage} onClose={() => setManage(false)} />
    </div>
  );
}

const TONES = {
  slate: 'bg-ink-100 text-ink-600 hover:bg-ink-200',
  green: 'bg-success-50 text-success-600 hover:bg-success-100',
  orange: 'bg-warning-50 text-warning-600 hover:bg-warning-100',
  blue: 'bg-primary-50 text-primary-600 hover:bg-primary-100',
  red: 'bg-danger-50 text-danger-600 hover:bg-danger-100',
};

export function Act({ label, onClick, tone = 'slate', disabled, children }: { label: string; onClick: () => void; tone?: keyof typeof TONES; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button onClick={onClick} disabled={disabled} title={label} aria-label={label} className={cn('p-2.5 rounded-xl transition-colors disabled:opacity-50', TONES[tone])}>{children}</button>
  );
}
