'use client';

import { use } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Edit, Power, Ruler, Trash2 } from 'lucide-react';
import { get } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { Act, useTemplateActions } from '@/components/measurements/templates-tab';
import { categoryTitle, formatDate, groupByCategory, type SizeTemplate } from '@/components/measurements/types';

export default function TemplateDetailsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const q = useQuery({ queryKey: ['size-templates', id], queryFn: () => get<SizeTemplate>(`/size-templates/${id}`) });
  const { toggle, askDelete } = useTemplateActions(() => router.push('/app/measurements'));
  const t = q.data;

  return (
    <div className="max-w-4xl mx-auto">
      <div className="bg-white p-4 sm:p-6 rounded-2xl shadow-sm border border-ink-100 mb-6">
        <div className="flex items-center gap-2 text-sm text-ink-500 mb-2">
          <span onClick={() => router.push('/app/measurements')} className="hover:text-primary-600 cursor-pointer transition-colors">Measurements</span>
          <ChevronRight size={14} />
          <span className="text-primary-600 font-bold truncate">{t?.name ?? '...'}</span>
        </div>
        {q.isLoading ? (
          <div className="h-16 rounded-xl bg-ink-100 animate-pulse" />
        ) : q.isError || !t ? (
          <p className="text-sm text-danger-600">{errorMessage(q.error)}</p>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold text-ink-800 tracking-tight">{t.name}</h1>
                {t.garmentType && <span className="text-xs font-bold bg-secondary-50 text-secondary-600 px-2.5 py-1 rounded-full">{t.garmentType}</span>}
                <span className={cn('text-xs font-bold uppercase px-2.5 py-1 rounded-full', t.isActive ? 'bg-success-50 text-success-600' : 'bg-warning-100 text-warning-600')}>{t.isActive ? 'Active' : 'Inactive'}</span>
              </div>
              {t.description && <p className="text-sm text-ink-500 mt-2">{t.description}</p>}
              <p className="text-xs text-ink-500 mt-2">{t.fields.length} size fields · created {formatDate(t.createdAt)}</p>
            </div>
            <div className="flex gap-1.5 self-start">
              <Act label={t.isActive ? 'Deactivate' : 'Activate'} onClick={() => toggle.mutate(t)} tone={t.isActive ? 'green' : 'orange'} disabled={toggle.isPending}><Power size={16} /></Act>
              <button onClick={() => router.push(`/app/measurements/${t.id}/edit`)} className="px-4 py-2.5 bg-primary-600 hover:bg-primary-700 text-white rounded-xl text-sm font-bold flex items-center gap-2"><Edit size={16} /> Edit</button>
              <Act label="Delete" onClick={() => askDelete(t)} tone="red"><Trash2 size={16} /></Act>
            </div>
          </div>
        )}
      </div>

      {t && (
        <div className="space-y-4">
          {t.fields.length === 0 ? (
            <div className="bg-white rounded-2xl border border-ink-100 py-12 text-center">
              <Ruler size={40} className="mx-auto text-ink-300 mb-2" />
              <p className="text-sm text-ink-500">This template has no size fields yet.</p>
            </div>
          ) : (
            groupByCategory(t.fields).map(([cat, list]) => (
              <section key={cat} className="bg-white rounded-2xl shadow-sm border border-ink-100 overflow-hidden">
                <h2 className="px-4 sm:px-6 py-3 border-b border-ink-100 text-sm font-bold text-ink-800">{categoryTitle(cat)} <span className="text-ink-300 font-bold">· {list.length}</span></h2>
                <div className="p-4 sm:p-6 grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {list.map((f) => (
                    <div key={f.fieldId} className="bg-ink-50 rounded-xl px-3 py-2.5 border border-ink-100">
                      <p className="text-sm font-bold text-ink-800 truncate">{f.displayName}</p>
                      <p className="text-[11px] text-ink-500">{f.unit ?? 'in'}{f.required && <span className="text-danger-500 font-bold"> · required</span>}</p>
                    </div>
                  ))}
                </div>
              </section>
            ))
          )}
        </div>
      )}
    </div>
  );
}
