'use client';

import { use } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight, X } from 'lucide-react';
import { get } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { TemplateForm } from '@/components/measurements/template-form';
import type { SizeTemplate } from '@/components/measurements/types';

export default function EditTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const q = useQuery({ queryKey: ['size-templates', id], queryFn: () => get<SizeTemplate>(`/size-templates/${id}`) });
  return (
    <div className="max-w-4xl mx-auto">
      <div className="flex items-center justify-between bg-white p-4 sm:p-6 rounded-2xl shadow-sm border border-ink-100 mb-6">
        <div>
          <div className="flex items-center gap-2 text-sm text-ink-500 mb-1">
            <span onClick={() => router.push('/app/measurements')} className="hover:text-primary-600 cursor-pointer transition-colors">Measurements</span>
            <ChevronRight size={14} />
            <span onClick={() => router.push(`/app/measurements/${id}`)} className="hover:text-primary-600 cursor-pointer transition-colors truncate max-w-[10rem]">{q.data?.name ?? '...'}</span>
            <ChevronRight size={14} />
            <span className="text-primary-600 font-bold">Edit</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-ink-800 tracking-tight">Edit Template</h1>
        </div>
        <button onClick={() => router.push(`/app/measurements/${id}`)} className="p-3 hover:bg-ink-100 rounded-xl transition-all" title="Close" aria-label="Close">
          <X size={20} className="text-ink-500" />
        </button>
      </div>
      {q.isLoading ? (
        <div className="h-72 rounded-2xl bg-ink-100 animate-pulse" />
      ) : q.isError || !q.data ? (
        <p className="text-sm text-danger-600">{errorMessage(q.error)}</p>
      ) : (
        <TemplateForm key={q.data.updatedAt} initial={q.data} />
      )}
    </div>
  );
}
