'use client';

import { useRouter } from 'next/navigation';
import { ChevronRight, X } from 'lucide-react';
import { TemplateForm } from '@/components/measurements/template-form';

export default function NewTemplatePage() {
  const router = useRouter();
  return (
    <div className="max-w-4xl mx-auto">
      <div className="flex items-center justify-between bg-white p-4 sm:p-6 rounded-2xl shadow-sm border border-ink-100 mb-6">
        <div>
          <div className="flex items-center gap-2 text-sm text-ink-500 mb-1">
            <span onClick={() => router.push('/app/measurements')} className="hover:text-primary-600 cursor-pointer transition-colors">Measurements</span>
            <ChevronRight size={14} />
            <span className="text-primary-600 font-bold">New Template</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-ink-800 tracking-tight">Create New Template</h1>
          <p className="text-xs sm:text-sm text-ink-500">Define the size fields for a garment template</p>
        </div>
        <button onClick={() => router.push('/app/measurements')} className="p-3 hover:bg-ink-100 rounded-xl transition-all" title="Close" aria-label="Close">
          <X size={20} className="text-ink-500" />
        </button>
      </div>
      <TemplateForm />
    </div>
  );
}
