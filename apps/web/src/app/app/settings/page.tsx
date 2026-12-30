'use client';

import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Building2, CreditCard, FileText, IndianRupee, MessageCircle, QrCode, Settings as SettingsIcon, Store, UserCircle, Users, type LucideIcon } from 'lucide-react';
import { useMe } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { ShopProfileTab, InvoiceTab } from '@/components/settings/shop-tabs';
import { BranchesTab } from '@/components/settings/branches-tab';
import { AccountTab } from '@/components/settings/account-tab';
import { CrmTab, ScanTab } from '@/components/settings/rules-tabs';
import { WhatsAppTab } from '@/components/settings/whatsapp-tab';
import { PlanTab } from '@/components/settings/plan-tab';
import { PricingTab } from '@/components/settings/pricing-tab';

const TABS: Array<{ id: string; label: string; icon: LucideIcon }> = [
  { id: 'shop', label: 'Shop Profile', icon: Building2 },
  { id: 'invoice', label: 'Invoice & Tax', icon: FileText },
  { id: 'pricing', label: 'Order Pricing', icon: IndianRupee },
  { id: 'branches', label: 'Branches', icon: Store },
  { id: 'customers', label: 'Customer Rules', icon: Users },
  { id: 'scan', label: 'QR Scan', icon: QrCode },
  { id: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
  { id: 'account', label: 'Account', icon: UserCircle },
  { id: 'plan', label: 'Subscription', icon: CreditCard },
];

export default function SettingsPage() {
  return (
    <Suspense fallback={<div className="h-64 rounded-2xl bg-ink-100 animate-pulse" />}>
      <Settings />
    </Suspense>
  );
}

function Settings() {
  const router = useRouter();
  const params = useSearchParams();
  const { data: me, isLoading } = useMe();
  const tab = TABS.some((t) => t.id === params.get('tab')) ? params.get('tab')! : 'shop';
  const go = (id: string) => router.replace(`/app/settings?tab=${id}`, { scroll: false });

  return (
    <div className="max-w-6xl mx-auto">
      <div className="bg-white p-4 sm:p-6 rounded-2xl shadow-sm border border-ink-100 mb-6 flex items-center gap-3">
        <div className="p-3 bg-primary-50 text-primary-600 rounded-xl">
          <SettingsIcon size={22} />
        </div>
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-ink-800 tracking-tight">Settings</h1>
          <p className="text-xs sm:text-sm text-ink-500">Shop details, invoices, branches, messages and your plan.</p>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-6 items-start">
        <nav aria-label="Settings sections" className="w-full lg:w-60 lg:shrink-0 lg:sticky lg:top-24">
          <ul className="flex lg:flex-col gap-2 overflow-x-auto lg:overflow-visible pb-2 lg:pb-0 -mx-1 px-1 snap-x">
            {TABS.map(({ id, label, icon: Icon }) => (
              <li key={id} className="shrink-0 snap-start">
                <button
                  onClick={() => go(id)}
                  aria-current={tab === id ? 'page' : undefined}
                  className={cn(
                    'w-full flex items-center gap-2.5 px-4 py-3 rounded-xl text-sm font-bold whitespace-nowrap transition-all border',
                    tab === id ? 'bg-primary-600 text-white border-primary-600 shadow-md' : 'bg-white text-ink-600 border-ink-100 hover:bg-ink-50 hover:text-ink-900',
                  )}
                >
                  <Icon size={18} /> {label}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex-1 min-w-0 w-full">
          {isLoading || !me?.organization || !me.settings ? (
            <div className="space-y-4">
              <div className="h-40 rounded-2xl bg-ink-100 animate-pulse" />
              <div className="h-64 rounded-2xl bg-ink-100 animate-pulse" />
            </div>
          ) : (
            <>
              {tab === 'shop' && <ShopProfileTab org={me.organization} settings={me.settings} />}
              {tab === 'invoice' && <InvoiceTab settings={me.settings} />}
              {tab === 'pricing' && <PricingTab settings={me.settings} />}
              {tab === 'branches' && <BranchesTab />}
              {tab === 'customers' && <CrmTab settings={me.settings} />}
              {tab === 'scan' && <ScanTab settings={me.settings} />}
              {tab === 'whatsapp' && <WhatsAppTab />}
              {tab === 'account' && <AccountTab user={me.user} />}
              {tab === 'plan' && <PlanTab />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
