'use client';

import { use, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, Layers, Loader2, Pencil, Plus, Power, Shirt, Tag, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { get, patch } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { inrExact, inrExactRange } from '@/lib/format';
import { usePricingMode } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { ActiveBadge, btnPrimary, btnSecondary, useRefreshCatalog, type Category, type Fabric, type Item } from '@/components/products/shared';
import { CategoryModal, DeleteModal, FabricModal, ItemModal } from '@/components/products/modals';

const KINDS = {
  fabrics: { api: '/fabrics', tab: 'fabric', what: 'Fabric', icon: Tag },
  categories: { api: '/categories', tab: 'category', what: 'Category', icon: Layers },
  items: { api: '/items', tab: 'item', what: 'Sub-category', icon: Shirt },
} as const;
type Kind = keyof typeof KINDS;
type CategoryDetail = Category & { items: Item[] };

const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '-');

export default function ProductDetailPage({ params }: { params: Promise<{ kind: string; id: string }> }) {
  const { kind: k, id } = use(params);
  const router = useRouter();
  const refresh = useRefreshCatalog();
  const kind = (k in KINDS ? k : null) as Kind | null;
  const cfg = kind ? KINDS[kind] : null;
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(false);
  const fixed = usePricingMode() === 'fixed';

  const q = useQuery({ queryKey: ['catalog', 'detail', kind, id], queryFn: () => get<Fabric & Category & Item & { items?: Item[]; garmentCount: number }>(`${cfg!.api}/${id}`), enabled: !!cfg });
  const toggle = useMutation({
    mutationFn: () => patch<{ isActive: boolean }>(`${cfg!.api}/${id}/toggle`),
    onSuccess: async (r) => { await refresh(); toast.success(`Turned ${r.isActive ? 'on' : 'off'}`); },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (!cfg) return <NotFound />;
  if (q.isLoading) return <div className="flex items-center gap-2 p-8 text-sm text-ink-500"><Loader2 size={16} className="animate-spin" /> Loading...</div>;
  if (q.isError || !q.data) return <NotFound message={q.error ? errorMessage(q.error) : undefined} />;
  const d = q.data;
  const Icon = cfg.icon;
  const back = `/app/products?tab=${cfg.tab}`;

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6 lg:p-8">
      <Link href={back} className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-600 hover:text-primary-700"><ArrowLeft size={16} /> Back to products</Link>

      <div className="overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-sm">
        <div className="flex flex-col gap-4 bg-primary-900 p-5 text-white sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex min-w-0 items-center gap-4">
            {kind === 'fabrics' && d.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={d.imageUrl} alt={d.name} className="h-16 w-16 rounded-xl object-cover ring-1 ring-white/20" />
            ) : (
              <span className="rounded-xl bg-white/10 p-3 ring-1 ring-white/15"><Icon size={26} /></span>
            )}
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-accent-300">{cfg.what}</p>
              <h1 className="truncate text-2xl font-bold">{d.name}</h1>
              {kind === 'items' && <p className="text-sm text-primary-200">in {d.categoryName}</p>}
              {kind === 'fabrics' && <p className="text-sm text-primary-200">{d.color || 'No colour'}</p>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-primary-800 hover:bg-primary-50"><Pencil size={15} /> Edit</button>
            <button type="button" onClick={() => toggle.mutate()} disabled={toggle.isPending} className="inline-flex items-center gap-2 rounded-lg border border-white/25 px-4 py-2 text-sm font-semibold text-white hover:bg-white/10"><Power size={15} /> {d.isActive ? 'Turn off' : 'Turn on'}</button>
            <button type="button" onClick={() => setRemoving(true)} className="inline-flex items-center gap-2 rounded-lg border border-white/25 px-4 py-2 text-sm font-semibold text-white hover:bg-danger-600 hover:border-danger-600"><Trash2 size={15} /> Delete</button>
          </div>
        </div>

        <dl className="grid gap-px bg-ink-100 sm:grid-cols-2 lg:grid-cols-4">
          <Info label="Status"><ActiveBadge active={d.isActive} /></Info>
          {kind === 'fabrics' && <Info label="Price per metre">{inrExact(Number(d.pricePerMeterPaise))}</Info>}
          {kind === 'items' && <Info label={fixed ? 'Price' : 'Price range'}>{inrExactRange(Number(d.priceMinPaise), Number(d.priceMaxPaise))}</Info>}
          {kind === 'categories' && <Info label="Sub-categories">{d.items?.length ?? 0}</Info>}
          <Info label="Used on garments">{d.garmentCount}</Info>
          <Info label="Last updated">{fmt(d.updatedAt)}</Info>
        </dl>
        {d.description && <p className="border-t border-ink-100 p-5 text-sm text-ink-700">{d.description}</p>}
        {!d.isActive && <p className="border-t border-ink-100 bg-warning-50 px-5 py-3 text-sm text-warning-800">Turned off: it is hidden when creating new orders, and kept on old ones.</p>}
      </div>

      {kind === 'categories' && (
        <div className="rounded-2xl border border-ink-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
            <h2 className="font-semibold text-ink-900">Sub-categories</h2>
            <button type="button" onClick={() => setAdding(true)} className={cn(btnSecondary, 'py-2')}><Plus size={15} /> Add sub-category</button>
          </div>
          {!(d as CategoryDetail).items.length ? (
            <p className="p-6 text-center text-sm text-ink-500">No sub-categories yet.</p>
          ) : (
            <ul className="divide-y divide-ink-100">
              {(d as CategoryDetail).items.map((it) => (
                <li key={it.id} className="flex items-center justify-between gap-3 px-5 py-3" data-testid="sub-item">
                  <div className="min-w-0">
                    <Link href={`/app/products/items/${it.id}`} className="font-medium text-ink-900 hover:text-primary-700">{it.name}</Link>
                    <p className="text-xs text-ink-500">{inrExactRange(Number(it.priceMinPaise), Number(it.priceMaxPaise))} · {it.garmentCount ?? 0} garments</p>
                  </div>
                  <ActiveBadge active={it.isActive} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {editing && kind === 'fabrics' && <FabricModal fabric={d} onClose={() => setEditing(false)} />}
      {editing && kind === 'categories' && <CategoryModal category={d} onClose={() => setEditing(false)} />}
      {editing && kind === 'items' && <ItemModal item={d} onClose={() => setEditing(false)} />}
      {adding && <ItemModal defaultCategoryId={id} onClose={() => setAdding(false)} />}
      {removing && <DeleteModal what={cfg.what} name={d.name} path={`${cfg.api}/${id}`} onClose={() => setRemoving(false)} onDone={() => router.push(back)} />}
    </div>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bg-white p-5">
      <dt className="text-xs font-medium text-ink-500">{label}</dt>
      <dd className="mt-1 text-base font-semibold text-ink-900">{children}</dd>
    </div>
  );
}

function NotFound({ message }: { message?: string }) {
  return (
    <div className="mx-auto max-w-md p-8 text-center">
      <p className="text-lg font-semibold text-ink-900">Not found</p>
      <p className="mt-1 text-sm text-ink-500">{message ?? 'This product does not exist or was deleted.'}</p>
      <Link href="/app/products" className={cn(btnPrimary, 'mt-4')}>Back to products</Link>
    </div>
  );
}
