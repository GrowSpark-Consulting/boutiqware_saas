'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  ArrowDownToLine, ArrowUpFromLine, Eye, History, Inbox, Layers, Loader2, Package, Pencil, Plus, Power, Search, Shirt, Tag, Trash2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { get, patch } from '@/lib/api';
import { errorMessage, useDebounced } from '@/lib/hooks';
import { inrExact, inrExactRange } from '@/lib/format';
import { usePricingMode } from '@/lib/queries';
import { cn } from '@/lib/utils';
import {
  ActiveBadge, StockBadge, TABS, btnPrimary, qtyText, stockState, useRefreshCatalog,
  type Category, type Fabric, type Item, type StockItem, type Tab,
} from '@/components/products/shared';
import { CategoryModal, DeleteModal, FabricModal, HistoryModal, ItemModal, MovementModal, StockItemModal } from '@/components/products/modals';

type Status = 'true' | 'false' | 'all';
type Editing =
  | { kind: 'fabric'; row?: Fabric } | { kind: 'category'; row?: Category } | { kind: 'item'; row?: Item } | { kind: 'inventory'; row?: StockItem };
type Removing = { what: string; name: string; path: string };

const ENDPOINT: Record<Tab, string> = { fabric: '/fabrics', category: '/categories', item: '/items', inventory: '/inventory' };
const ADD_LABEL: Record<Tab, string> = { fabric: 'Add fabric', category: 'Add category', item: 'Add sub-category', inventory: 'Add stock item' };

export default function ProductsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-ink-500">Loading...</div>}>
      <Products />
    </Suspense>
  );
}

function Products() {
  const router = useRouter();
  const params = useSearchParams();
  const tab = (TABS.some((t) => t.id === params.get('tab')) ? params.get('tab') : 'fabric') as Tab;
  const [search, setSearch] = useState('');
  const fixed = usePricingMode() === 'fixed';
  const [status, setStatus] = useState<Status>('true');
  const [categoryId, setCategoryId] = useState('');
  const [stock, setStock] = useState<'' | 'low' | 'out'>('');
  const [editing, setEditing] = useState<Editing | null>(null);
  const [removing, setRemoving] = useState<Removing | null>(null);
  const [moving, setMoving] = useState<{ row: StockItem; dir: 'in' | 'out' } | null>(null);
  const [history, setHistory] = useState<StockItem | null>(null);
  const q = useDebounced(search.trim(), 300);
  const refresh = useRefreshCatalog();

  // "Add product" from the header opens the add form on the current tab.
  useEffect(() => {
    if (params.get('add') === '1') {
      setEditing({ kind: tab });
      router.replace(`/app/products?tab=${tab}`);
    }
  }, [params, tab, router]);

  const setTab = (t: Tab) => { setSearch(''); setStock(''); router.replace(`/app/products?tab=${t}`); };

  const filters = { search: q || undefined, active: status, ...(tab === 'item' && categoryId ? { categoryId } : {}), ...(tab === 'inventory' && stock ? { stock } : {}) };
  const list = useQuery({
    queryKey: [tab === 'item' ? 'items' : tab === 'category' ? 'categories' : tab === 'fabric' ? 'fabrics' : 'inventory', 'list', filters],
    queryFn: () => get<unknown[]>(ENDPOINT[tab], filters),
  });
  const counts = useQuery({
    queryKey: ['catalog', 'counts'],
    queryFn: async () => {
      const [f, c, i, s] = await Promise.all(['/fabrics', '/categories', '/items', '/inventory'].map((p) => get<unknown[]>(p, { active: 'all' })));
      return { fabric: f!.length, category: c!.length, item: i!.length, inventory: s!.length };
    },
  });
  const cats = useQuery({ queryKey: ['categories', 'all'], queryFn: () => get<Category[]>('/categories', { active: 'all' }), enabled: tab === 'item' });

  const toggle = useMutation({
    mutationFn: ({ path }: { path: string; label: string }) => patch<{ isActive: boolean }>(`${path}/toggle`),
    onSuccess: async (r, v) => { await refresh(); toast.success(`${v.label} turned ${r.isActive ? 'on' : 'off'}`); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const rows = list.data ?? [];
  const select = 'rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm text-ink-700 outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/15';

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl"><Package className="text-primary-600" size={28} /> Products</h1>
          <p className="mt-1 text-sm text-ink-500">Fabrics, garment categories with their {fixed ? 'prices' : 'price ranges'}, and shop stock.</p>
        </div>
        <button type="button" onClick={() => setEditing({ kind: tab })} className={btnPrimary}><Plus size={16} /> {ADD_LABEL[tab]}</button>
      </div>

      <div role="tablist" aria-label="Product sections" className="grid grid-cols-2 gap-1 rounded-xl border border-ink-200 bg-white p-1 shadow-sm sm:flex">
        {TABS.map((t) => {
          const on = t.id === tab;
          const Icon = { fabric: Tag, category: Layers, item: Shirt, inventory: Package }[t.id];
          return (
            <button key={t.id} type="button" role="tab" aria-selected={on} onClick={() => setTab(t.id)}
              className={cn('inline-flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-4 py-2.5 text-sm font-semibold transition', on ? 'bg-primary-700 text-white shadow-sm' : 'text-ink-600 hover:bg-ink-100')}>
              <Icon size={16} /> {t.label}
              <span className={cn('rounded-full px-2 py-0.5 text-[11px]', on ? 'bg-white/20' : 'bg-ink-100 text-ink-600')}>{counts.data?.[t.id] ?? '·'}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-3 rounded-2xl border border-ink-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search products" placeholder={`Search ${TABS.find((t) => t.id === tab)!.label.toLowerCase()}...`} className="w-full rounded-lg border border-ink-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-500/15" />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          {tab === 'item' && (
            <select aria-label="Filter by category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={select}>
              <option value="">All categories</option>
              {cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          {tab === 'inventory' && (
            <select aria-label="Filter by stock" value={stock} onChange={(e) => setStock(e.target.value as typeof stock)} className={select}>
              <option value="">All stock levels</option>
              <option value="low">Low stock</option>
              <option value="out">Out of stock</option>
            </select>
          )}
          <select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value as Status)} className={select}>
            <option value="true">Active only</option>
            <option value="false">Inactive only</option>
            <option value="all">Active and inactive</option>
          </select>
        </div>
      </div>

      {list.isError && <div role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm text-danger-800">{errorMessage(list.error)}</div>}

      {list.isLoading ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-ink-200 bg-white p-12 text-sm text-ink-500"><Loader2 size={18} className="animate-spin text-primary-600" /> Loading...</div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-ink-200 bg-white p-12 text-center">
          <Inbox size={36} className="text-ink-300" />
          <p className="font-semibold text-ink-800">{q || status !== 'true' || categoryId || stock ? 'Nothing matches these filters' : `No ${TABS.find((t) => t.id === tab)!.label.toLowerCase()} yet`}</p>
          <button type="button" onClick={() => setEditing({ kind: tab })} className="mt-2 text-sm font-semibold text-primary-700 hover:underline">{ADD_LABEL[tab]}</button>
        </div>
      ) : tab === 'fabric' ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {(rows as Fabric[]).map((f) => (
            <div key={f.id} data-testid="fabric-card" className={cn('flex flex-col overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-sm', !f.isActive && 'opacity-70')}>
              <Link href={`/app/products/fabrics/${f.id}`} className="block aspect-[16/9] bg-ink-100">
                {f.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={f.imageUrl} alt={f.name} className="h-full w-full object-cover" />
                ) : (
                  <span className="flex h-full items-center justify-center text-ink-300"><Tag size={36} /></span>
                )}
              </Link>
              <div className="flex flex-1 flex-col gap-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link href={`/app/products/fabrics/${f.id}`} className="block truncate font-semibold text-ink-900 hover:text-primary-700">{f.name}</Link>
                    <p className="truncate text-xs text-ink-500">{f.color || 'No colour'}</p>
                  </div>
                  <ActiveBadge active={f.isActive} />
                </div>
                <p className="text-lg font-bold text-ink-900">{inrExact(Number(f.pricePerMeterPaise))}<span className="text-xs font-medium text-ink-500"> / metre</span></p>
                <p className="text-xs text-ink-500">{f.garmentCount ? `Used on ${f.garmentCount} garment${f.garmentCount === 1 ? '' : 's'}` : 'Not used yet'}</p>
                <Actions className="mt-auto pt-2" name={f.name} view={`/app/products/fabrics/${f.id}`} active={f.isActive}
                  onEdit={() => setEditing({ kind: 'fabric', row: f })}
                  onToggle={() => toggle.mutate({ path: `/fabrics/${f.id}`, label: f.name })}
                  onDelete={() => setRemoving({ what: 'Fabric', name: f.name, path: `/fabrics/${f.id}` })} />
              </div>
            </div>
          ))}
        </div>
      ) : tab === 'category' ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(rows as Category[]).map((c) => (
            <div key={c.id} data-testid="category-card" className={cn('flex flex-col gap-3 rounded-2xl border border-ink-200 bg-white p-5 shadow-sm', !c.isActive && 'opacity-70')}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="rounded-xl bg-primary-50 p-2.5 text-primary-700"><Layers size={18} /></span>
                  <div className="min-w-0">
                    <Link href={`/app/products/categories/${c.id}`} className="block truncate font-semibold text-ink-900 hover:text-primary-700">{c.name}</Link>
                    <p className="truncate text-xs text-ink-500">{c.description || `${c.itemCount ?? 0} sub-categor${c.itemCount === 1 ? 'y' : 'ies'}`}</p>
                  </div>
                </div>
                <ActiveBadge active={c.isActive} />
              </div>
              <div className="flex gap-4 text-xs text-ink-600">
                <span><span className="font-semibold text-ink-900">{c.itemCount ?? 0}</span> sub-categories</span>
                <span><span className="font-semibold text-ink-900">{c.garmentCount ?? 0}</span> garments</span>
              </div>
              <Actions className="mt-auto" name={c.name} view={`/app/products/categories/${c.id}`} active={c.isActive}
                onEdit={() => setEditing({ kind: 'category', row: c })}
                onToggle={() => toggle.mutate({ path: `/categories/${c.id}`, label: c.name })}
                onDelete={() => setRemoving({ what: 'Category', name: c.name, path: `/categories/${c.id}` })} />
            </div>
          ))}
        </div>
      ) : tab === 'item' ? (
        <div className="overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="border-b border-ink-200 bg-ink-50 text-left text-[11px] font-semibold uppercase tracking-wider text-ink-500">
                <tr><th className="px-4 py-3">Sub-category</th><th className="px-4 py-3">Category</th><th className="px-4 py-3 text-right">{fixed ? 'Price' : 'Price range'}</th><th className="px-4 py-3 text-right">Garments</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Actions</th></tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {(rows as Item[]).map((it) => (
                  <tr key={it.id} data-testid="item-row" className={cn('hover:bg-ink-50/60', !it.isActive && 'opacity-70')}>
                    <td className="px-4 py-3"><Link href={`/app/products/items/${it.id}`} className="font-semibold text-ink-900 hover:text-primary-700">{it.name}</Link>{it.description && <p className="max-w-xs truncate text-xs text-ink-500">{it.description}</p>}</td>
                    <td className="px-4 py-3 text-ink-700">{it.categoryName}{it.categoryActive === false && <span className="ml-1 text-xs text-ink-500">(off)</span>}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-medium text-ink-900">{inrExactRange(Number(it.priceMinPaise), Number(it.priceMaxPaise))}</td>
                    <td className="px-4 py-3 text-right text-ink-700">{it.garmentCount ?? 0}</td>
                    <td className="px-4 py-3"><ActiveBadge active={it.isActive} /></td>
                    <td className="px-4 py-3"><Actions name={it.name} view={`/app/products/items/${it.id}`} active={it.isActive} compact
                      onEdit={() => setEditing({ kind: 'item', row: it })}
                      onToggle={() => toggle.mutate({ path: `/items/${it.id}`, label: it.name })}
                      onDelete={() => setRemoving({ what: 'Sub-category', name: it.name, path: `/items/${it.id}` })} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <Inventory rows={rows as StockItem[]}
          onMove={(row, dir) => setMoving({ row, dir })} onHistory={setHistory}
          onEdit={(row) => setEditing({ kind: 'inventory', row })}
          onToggle={(row) => toggle.mutate({ path: `/inventory/${row.id}`, label: row.name })}
          onDelete={(row) => setRemoving({ what: 'Stock item', name: row.name, path: `/inventory/${row.id}` })} />
      )}

      {editing?.kind === 'fabric' && <FabricModal fabric={editing.row} onClose={() => setEditing(null)} />}
      {editing?.kind === 'category' && <CategoryModal category={editing.row} onClose={() => setEditing(null)} />}
      {editing?.kind === 'item' && <ItemModal item={editing.row} defaultCategoryId={categoryId || undefined} onClose={() => setEditing(null)} />}
      {editing?.kind === 'inventory' && <StockItemModal stock={editing.row} onClose={() => setEditing(null)} />}
      {removing && <DeleteModal {...removing} onClose={() => setRemoving(null)} />}
      {moving && <MovementModal stock={moving.row} direction={moving.dir} onClose={() => setMoving(null)} />}
      {history && <HistoryModal stock={history} onClose={() => setHistory(null)} />}
    </div>
  );
}

function Actions({ name, view, active, compact, className, onEdit, onToggle, onDelete }: {
  name: string; view: string; active: boolean; compact?: boolean; className?: string; onEdit: () => void; onToggle: () => void; onDelete: () => void;
}) {
  const b = 'rounded-lg p-2 text-ink-500 transition';
  return (
    <div className={cn('flex items-center gap-1', compact ? 'justify-end' : 'justify-between', className)}>
      {!compact && <Link href={view} className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary-700 hover:underline"><Eye size={15} /> Details</Link>}
      <div className="flex gap-1">
        <button type="button" onClick={onEdit} aria-label={`Edit ${name}`} title="Edit" className={cn(b, 'hover:bg-primary-50 hover:text-primary-700')}><Pencil size={15} /></button>
        <button type="button" onClick={onToggle} aria-label={`${active ? 'Turn off' : 'Turn on'} ${name}`} title={active ? 'Turn off' : 'Turn on'} className={cn(b, active ? 'hover:bg-warning-50 hover:text-warning-700' : 'text-success-600 hover:bg-success-50')}><Power size={15} /></button>
        <button type="button" onClick={onDelete} aria-label={`Delete ${name}`} title="Delete" className={cn(b, 'hover:bg-danger-50 hover:text-danger-600')}><Trash2 size={15} /></button>
      </div>
    </div>
  );
}

function Inventory({ rows, onMove, onHistory, onEdit, onToggle, onDelete }: {
  rows: StockItem[]; onMove: (r: StockItem, d: 'in' | 'out') => void; onHistory: (r: StockItem) => void;
  onEdit: (r: StockItem) => void; onToggle: (r: StockItem) => void; onDelete: (r: StockItem) => void;
}) {
  const low = rows.filter((r) => stockState(r) === 'low').length;
  const out = rows.filter((r) => stockState(r) === 'out').length;
  // Stock value in paise: quantity (up to 3 decimals) times unit cost, rounded per line.
  const value = rows.reduce((t, r) => t + (r.unitCostPaise != null ? Math.round(Number(r.qty) * Number(r.unitCostPaise)) : 0), 0);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Stock items" value={String(rows.length)} />
        <Kpi label="Low stock" value={String(low)} tone={low ? 'warning' : undefined} />
        <Kpi label="Out of stock" value={String(out)} tone={out ? 'danger' : undefined} />
        <Kpi label="Stock value" value={inrExact(value)} />
      </div>
      <div className="overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="border-b border-ink-200 bg-ink-50 text-left text-[11px] font-semibold uppercase tracking-wider text-ink-500">
              <tr><th className="px-4 py-3">Item</th><th className="px-4 py-3 text-right">In stock</th><th className="px-4 py-3 text-right">Low at</th><th className="px-4 py-3">Level</th><th className="px-4 py-3 text-right">Cost / unit</th><th className="px-4 py-3">Last change</th><th className="px-4 py-3 text-right">Actions</th></tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {rows.map((r) => (
                <tr key={r.id} data-testid="stock-row" className={cn('hover:bg-ink-50/60', !r.isActive && 'opacity-70')}>
                  <td className="px-4 py-3"><p className="font-semibold text-ink-900">{r.name}</p>{!r.isActive && <p className="text-xs text-ink-500">Turned off</p>}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-ink-900">{qtyText(r.qty)} <span className="font-normal text-ink-500">{r.unit}</span></td>
                  <td className="px-4 py-3 text-right text-ink-600">{r.reorderLevel != null ? qtyText(r.reorderLevel) : '-'}</td>
                  <td className="px-4 py-3"><StockBadge state={stockState(r)} /></td>
                  <td className="px-4 py-3 text-right text-ink-700">{r.unitCostPaise != null ? inrExact(Number(r.unitCostPaise)) : '-'}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-ink-600">{new Date(r.lastMovementAt ?? r.updatedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      <button type="button" onClick={() => onMove(r, 'in')} aria-label={`Stock in ${r.name}`} className="inline-flex items-center gap-1 rounded-lg border border-success-200 bg-success-50 px-2.5 py-1.5 text-xs font-semibold text-success-700 hover:bg-success-100"><ArrowDownToLine size={13} /> In</button>
                      <button type="button" onClick={() => onMove(r, 'out')} disabled={Number(r.qty) <= 0} aria-label={`Stock out ${r.name}`} className="inline-flex items-center gap-1 rounded-lg border border-ink-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-ink-700 hover:bg-ink-50 disabled:opacity-40"><ArrowUpFromLine size={13} /> Out</button>
                      <button type="button" onClick={() => onHistory(r)} aria-label={`History of ${r.name}`} title="History" className="rounded-lg p-2 text-ink-500 hover:bg-primary-50 hover:text-primary-700"><History size={15} /></button>
                      <Actions name={r.name} view="" active={r.isActive} compact onEdit={() => onEdit(r)} onToggle={() => onToggle(r)} onDelete={() => onDelete(r)} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: 'warning' | 'danger' }) {
  return (
    <div className="rounded-xl border border-ink-200 bg-white p-4 shadow-sm">
      <p className="text-xs font-medium text-ink-500">{label}</p>
      <p className={cn('mt-1 text-2xl font-bold tracking-tight', tone === 'danger' ? 'text-danger-600' : tone === 'warning' ? 'text-warning-700' : 'text-ink-900')}>{value}</p>
    </div>
  );
}
