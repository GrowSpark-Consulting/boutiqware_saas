'use client';

import { useQueryClient } from '@tanstack/react-query';
import { cn } from '@/lib/utils';

export type Tab = 'fabric' | 'category' | 'item' | 'inventory';
export const TABS: { id: Tab; label: string }[] = [
  { id: 'fabric', label: 'Fabrics' },
  { id: 'category', label: 'Categories' },
  { id: 'item', label: 'Sub-categories' },
  { id: 'inventory', label: 'Inventory' },
];

export interface Fabric {
  id: string; name: string; color: string | null; pricePerMeterPaise: number | string; imageKey: string | null; imageUrl: string | null;
  description: string | null; isActive: boolean; garmentCount?: number; createdAt?: string; updatedAt?: string;
}
export interface Category {
  id: string; name: string; description: string | null; isActive: boolean; sort: number;
  itemCount?: number; activeItemCount?: number; garmentCount?: number; createdAt?: string; updatedAt?: string;
}
export interface Item {
  id: string; categoryId: string; categoryName?: string; categoryActive?: boolean; name: string; description: string | null;
  priceMinPaise: number | string; priceMaxPaise: number | string; imageKey: string | null; imageUrl?: string | null;
  isActive: boolean; garmentCount?: number; createdAt?: string; updatedAt?: string;
}
export interface StockItem {
  id: string; name: string; unit: string; qty: number | string; reorderLevel: number | string | null; unitCostPaise: number | string | null;
  notes: string | null; isActive: boolean; lastMovementAt: string | null; updatedAt: string;
}
export interface Movement { id: string; qty: number | string; balanceAfter: number | string | null; source: string; notes: string | null; referenceId: string | null; createdAt: string }

export const MOVEMENT_LABEL: Record<string, string> = { purchase: 'Purchase', return: 'Return', consumption: 'Used', order: 'Used for order', adjustment: 'Adjustment' };

export type StockState = 'out' | 'low' | 'ok';
export function stockState(s: StockItem): StockState {
  const q = Number(s.qty);
  if (q <= 0) return 'out';
  if (s.reorderLevel != null && q <= Number(s.reorderLevel)) return 'low';
  return 'ok';
}
export function StockBadge({ state }: { state: StockState }) {
  const m = { out: ['Out of stock', 'bg-danger-50 text-danger-700 ring-danger-200'], low: ['Low stock', 'bg-warning-50 text-warning-800 ring-warning-200'], ok: ['Healthy', 'bg-success-50 text-success-700 ring-success-200'] }[state];
  return <span className={cn('inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1', m[1])}>{m[0]}</span>;
}

export function ActiveBadge({ active }: { active: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1', active ? 'bg-success-50 text-success-700 ring-success-200' : 'bg-ink-100 text-ink-600 ring-ink-200')}>
      <span className={cn('h-1.5 w-1.5 rounded-full', active ? 'bg-success-500' : 'bg-ink-400')} />
      {active ? 'Active' : 'Inactive'}
    </span>
  );
}

/** Refresh every list that shows catalog data (also the order screens that pick from it). */
export function useRefreshCatalog() {
  const qc = useQueryClient();
  return () => Promise.all(['categories', 'items', 'fabrics', 'inventory', 'catalog'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
}

export const qtyText = (n: number | string | null | undefined) => {
  const v = Number(n ?? 0);
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
};

export const inp = 'w-full rounded-lg border border-ink-200 bg-white px-3 py-2.5 text-sm text-ink-800 outline-none transition focus:border-primary-500 focus:ring-2 focus:ring-primary-500/15';
export const lbl = 'mb-1 block text-xs font-semibold text-ink-600';
export const btnPrimary = 'inline-flex items-center justify-center gap-2 rounded-lg bg-primary-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-primary-800 disabled:opacity-60';
export const btnSecondary = 'inline-flex items-center justify-center gap-2 rounded-lg border border-ink-200 bg-white px-4 py-2.5 text-sm font-semibold text-ink-700 transition hover:border-primary-300 hover:text-primary-700 disabled:opacity-50';
export const rupeeOk = (v: string) => /^\d+(\.\d{1,2})?$/.test(v.trim());

export function FieldError({ msg }: { msg?: string }) {
  return msg ? <p className="mt-1 text-xs font-medium text-danger-600">{msg}</p> : null;
}
