'use client';

import { useState, type FormEvent } from 'react';
import { IndianRupee } from 'lucide-react';
import { formatINR } from '@bw/domain';
import type { Me, PricingMode } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { Card, SaveButton } from './ui';
import { useSaveSettings } from './shop-tabs';

type Settings = NonNullable<Me['settings']>;

const OPTIONS: Array<{ value: PricingMode; title: string; text: string; example: string }> = [
  {
    value: 'range',
    title: 'Price range',
    text: 'Quote a minimum and a maximum. The final amount is fixed when the order is ready.',
    example: `${formatINR(65000)} – ${formatINR(100000)}`,
  },
  {
    value: 'fixed',
    title: 'Fixed price',
    text: 'One price for each item and garment. Payments show one total and one balance.',
    example: formatINR(80000),
  },
];

/** Range or fixed pricing: decides how prices are entered on products and garments and shown on payments. */
export function PricingTab({ settings }: { settings: Settings }) {
  const save = useSaveSettings('Pricing setting saved');
  const [mode, setMode] = useState<PricingMode>(settings.pricingMode);
  const dirty = mode !== settings.pricingMode;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({ pricingMode: mode });
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <Card title="Order pricing" hint="How prices are entered on products and garments, and shown when taking a payment." icon={<IndianRupee size={20} />}>
        <div role="radiogroup" aria-label="Pricing type" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {OPTIONS.map((o) => {
            const on = mode === o.value;
            return (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={on}
                data-testid={`pricing-${o.value}`}
                onClick={() => setMode(o.value)}
                className={cn(
                  'text-left rounded-xl border-2 p-4 transition-all',
                  on ? 'border-primary-500 bg-primary-50 shadow-sm' : 'border-ink-200 bg-white hover:border-primary-300',
                )}
              >
                <span className="flex items-center gap-2">
                  <span className={cn('w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0', on ? 'border-primary-600' : 'border-ink-300')}>
                    {on && <span className="w-2 h-2 rounded-full bg-primary-600" />}
                  </span>
                  <span className="font-bold text-ink-800 text-sm">{o.title}</span>
                </span>
                <span className="block text-xs text-ink-500 mt-2">{o.text}</span>
                <span className="inline-block mt-3 rounded-lg bg-white border border-ink-200 px-2.5 py-1 text-xs font-bold text-primary-700">e.g. {o.example}</span>
              </button>
            );
          })}
        </div>
        <p className="text-xs text-ink-500 mt-4">
          Orders already taken keep their prices. With fixed prices, a product that still has a range starts at its higher price, which you can change on the order.
        </p>
      </Card>
      <div className="flex justify-end">
        <SaveButton busy={save.isPending} disabled={!dirty} />
      </div>
    </form>
  );
}
