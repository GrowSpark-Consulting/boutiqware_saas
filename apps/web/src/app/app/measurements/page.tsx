'use client';

import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { FileText, Ruler, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { TemplatesTab } from '@/components/measurements/templates-tab';
import { ProfilesTab } from '@/components/measurements/profiles-tab';

export default function MeasurementsPage() {
  return (
    <Suspense fallback={<div className="h-64 rounded-2xl bg-ink-100 animate-pulse" />}>
      <Measurements />
    </Suspense>
  );
}

function Measurements() {
  const router = useRouter();
  const params = useSearchParams();
  const customerId = params.get('customerId') ?? undefined;
  // Opening from a customer lands on that customer's sizes.
  const tab = customerId || params.get('tab') === 'customers' ? 'customers' : 'templates';
  const go = (t: string) => router.replace(t === 'customers' ? '/app/measurements?tab=customers' : '/app/measurements', { scroll: false });

  return (
    <div className="max-w-6xl mx-auto">
      <div className="bg-white p-4 sm:p-6 rounded-2xl shadow-sm border border-ink-100 mb-6">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-secondary-50 text-secondary-600 rounded-xl"><Ruler size={22} /></div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-ink-800 tracking-tight">Measurements</h1>
            <p className="text-xs sm:text-sm text-ink-500">Size templates for each garment, and every customer's saved measurements.</p>
          </div>
        </div>
        <div className="mt-4 flex gap-2 overflow-x-auto" role="tablist">
          <Tab active={tab === 'templates'} onClick={() => go('templates')} icon={<FileText size={16} />}>Templates</Tab>
          <Tab active={tab === 'customers'} onClick={() => go('customers')} icon={<Users size={16} />}>Customer Sizes</Tab>
        </div>
      </div>
      {tab === 'templates' ? <TemplatesTab /> : <ProfilesTab customerId={customerId} />}
    </div>
  );
}

function Tab({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <button role="tab" aria-selected={active} onClick={onClick} className={cn('px-4 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 whitespace-nowrap transition-all border', active ? 'bg-primary-600 text-white border-primary-600 shadow-md' : 'bg-white text-ink-600 border-ink-100 hover:bg-ink-50')}>
      {icon} {children}
    </button>
  );
}
