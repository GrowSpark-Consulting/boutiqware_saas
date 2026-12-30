'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Ban, ChevronDown, Loader2, Search, ShieldAlert, X } from 'lucide-react';
import { get } from '@/lib/api';
import { useDebounced } from '@/lib/hooks';

export interface PickedCustomer {
  id: string;
  name: string;
  code: string;
  phone: string;
  isBlacklisted: boolean;
  blacklistReason?: string | null;
  tier?: string;
}

interface Option { id: string; code: string; name: string; phone: string; whatsapp: string | null; isBlacklisted: boolean; tier: string }

/** Loads a customer with the reason they were blacklisted (latest blacklist event). */
export async function loadPickedCustomer(id: string): Promise<PickedCustomer> {
  const c = await get<{
    id: string;
    name: string;
    code: string;
    phone: string;
    isBlacklisted: boolean;
    loyalty?: { tier: string };
    blacklistHistory?: { action: string; reason: string | null }[];
  }>(`/customers/${id}`);
  const ev = c.blacklistHistory?.find((e) => e.action === 'blacklisted');
  return { id: c.id, name: c.name, code: c.code, phone: c.phone, isBlacklisted: c.isBlacklisted, blacklistReason: c.isBlacklisted ? (ev?.reason ?? null) : null, tier: c.loyalty?.tier };
}

/** Searchable customer select (name, phone or ID), as live's react-select, with blacklist warning. */
export function CustomerPicker({
  value,
  onChange,
  onCreateNew,
  disabled,
}: {
  value: PickedCustomer | null;
  onChange: (c: PickedCustomer | null) => void;
  onCreateNew: () => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const search = useDebounced(text.trim(), 300);
  const ref = useRef<HTMLDivElement>(null);
  const opts = useQuery({
    queryKey: ['customer-options', search],
    queryFn: () => get<Option[]>('/customers/options', search ? { search } : undefined),
    enabled: open,
    staleTime: 30_000,
  });
  const [loadingPick, setLoadingPick] = useState(false);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const pick = async (o: Option) => {
    setOpen(false);
    setText('');
    onChange({ id: o.id, name: o.name, code: o.code, phone: o.phone, isBlacklisted: o.isBlacklisted, tier: o.tier });
    if (o.isBlacklisted) {
      setLoadingPick(true);
      try {
        onChange(await loadPickedCustomer(o.id));
      } finally {
        setLoadingPick(false);
      }
    }
  };

  return (
    <div className="relative" ref={ref}>
      <div
        className={`flex items-center gap-2 w-full px-4 py-3 bg-ink-50 border rounded-xl transition-all ${open ? 'border-primary-500 ring-2 ring-primary-500/30' : 'border-ink-200'} ${disabled ? 'opacity-60' : ''}`}
        onClick={() => !disabled && setOpen(true)}
      >
        <Search size={16} className="text-ink-500 shrink-0" />
        {open || !value ? (
          <input
            value={text}
            disabled={disabled}
            onChange={(e) => {
              setText(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            placeholder={value ? `${value.name} (${value.code})` : 'Search customer by name, phone or ID...'}
            className="flex-1 min-w-0 bg-transparent outline-none text-sm"
            autoFocus={open}
          />
        ) : (
          <span className="flex-1 min-w-0 text-sm text-ink-800 truncate">
            {value.name} <span className="text-ink-500">• {value.phone} • {value.code}</span>
          </span>
        )}
        {(opts.isFetching || loadingPick) && <Loader2 size={16} className="animate-spin text-primary-600 shrink-0" />}
        {value && !disabled && (
          <button
            type="button"
            aria-label="Clear customer"
            onClick={(e) => {
              e.stopPropagation();
              onChange(null);
              setText('');
            }}
            className="p-0.5 rounded hover:bg-ink-200 text-ink-500"
          >
            <X size={16} />
          </button>
        )}
        <ChevronDown size={16} className="text-ink-500 shrink-0" />
      </div>

      {open && (
        <div className="absolute z-30 mt-2 w-full bg-white border border-ink-200 rounded-xl shadow-xl max-h-72 overflow-y-auto">
          {opts.data?.length ? (
            opts.data.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => pick(o)}
                className={`w-full text-left px-4 py-2.5 hover:bg-primary-50 flex items-center gap-3 border-b border-ink-50 last:border-0 ${value?.id === o.id ? 'bg-primary-50' : ''}`}
              >
                <span className="w-8 h-8 rounded-full bg-primary-500 text-white text-xs font-bold flex items-center justify-center shrink-0">
                  {o.name.charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-sm font-bold text-ink-800 truncate">
                    {o.name}
                    {o.isBlacklisted && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-danger-600 bg-danger-50 px-1.5 py-0.5 rounded">
                        <Ban size={10} /> Blacklisted
                      </span>
                    )}
                  </span>
                  <span className="block text-xs text-ink-500 truncate">
                    {o.phone} • {o.code}
                  </span>
                </span>
                {o.tier && o.tier !== 'Member' && <span className="text-[10px] font-bold text-warning-700 bg-warning-50 px-2 py-0.5 rounded-full shrink-0">{o.tier}</span>}
              </button>
            ))
          ) : (
            <div className="text-center py-4 px-4">
              <p className="text-sm text-ink-500 mb-2">{opts.isLoading ? 'Searching...' : search ? `No customers found for "${search}"` : 'Search customer by name, phone or ID...'}</p>
            </div>
          )}
          <div className="sticky bottom-0 bg-white border-t border-ink-100 px-4 py-2.5 text-center">
            <button type="button" onClick={onCreateNew} className="inline-flex items-center gap-1.5 text-xs text-primary-600 hover:text-primary-700 font-semibold">
              + Create new customer
            </button>
          </div>
        </div>
      )}

      {value && <div className="mt-2 text-xs text-success-600 font-medium">✓ Customer selected: {value.name} ({value.code})</div>}
      {value?.isBlacklisted && (
        <div className="mt-3 bg-danger-50 border-l-4 border-danger-500 p-3 rounded-r-lg flex items-start gap-3">
          <ShieldAlert size={20} className="text-danger-600 shrink-0 mt-0.5" />
          <div>
            <h4 className="text-danger-800 font-bold text-sm">WARNING: BLACKLISTED CUSTOMER</h4>
            <p className="text-danger-600 text-xs mt-1">This customer has been blacklisted. Proceed with caution.</p>
            {value.blacklistReason && <p className="text-danger-700 text-xs mt-1 font-medium">Reason: {value.blacklistReason}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
