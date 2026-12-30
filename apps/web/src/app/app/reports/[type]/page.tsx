'use client';

import { Suspense, use, useState, type ComponentType } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Download, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { get } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { dateShort, saveCsv } from '@/lib/format';
import { cn } from '@/lib/utils';
import { btnSecondary, selectCls } from '@/lib/styles';
import { RANGES, REPORTS, type CsvTable, type RangeId, type ReportData, type ReportType } from '@/components/reports/shared';
import { SalesReport, salesCsv } from '@/components/reports/sales';
import { FinancialReport, financialCsv } from '@/components/reports/financial';
import { ProductionReport, productionCsv } from '@/components/reports/production';
import { StaffReport, staffCsv } from '@/components/reports/staff';
import { CustomersReport, customersCsv } from '@/components/reports/customers';
import { InventoryReport, inventoryCsv } from '@/components/reports/inventory';

const BODY: Record<ReportType, { View: ComponentType<{ d: ReportData }>; csv: (d: ReportData) => CsvTable }> = {
  sales: { View: SalesReport, csv: salesCsv },
  financial: { View: FinancialReport, csv: financialCsv },
  production: { View: ProductionReport, csv: productionCsv },
  'staff-performance': { View: StaffReport, csv: staffCsv },
  'customer-analytics': { View: CustomersReport, csv: customersCsv },
  inventory: { View: InventoryReport, csv: inventoryCsv },
};

const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

export default function ReportPage({ params }: { params: Promise<{ type: string }> }) {
  const { type } = use(params);
  return <Suspense fallback={<div className="flex justify-center p-16 text-ink-400"><Loader2 className="animate-spin" /></div>}><Report type={type} /></Suspense>;
}

function Report({ type }: { type: string }) {
  const meta = REPORTS.find((r) => r.type === type);
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const rangeParam = sp.get('range');
  const range: RangeId = RANGES.some((r) => r.id === rangeParam) ? (rangeParam as RangeId) : 'month';
  const [from, setFrom] = useState(sp.get('from') ?? '');
  const [to, setTo] = useState(sp.get('to') ?? '');
  const customOk = range !== 'custom' || (isDate(from) && isDate(to) && from <= to);
  const query = range === 'custom' ? { from, to } : { range };

  const setUrl = (next: Record<string, string>) => {
    const p = new URLSearchParams(next);
    router.replace(`${pathname}?${p.toString()}`, { scroll: false });
  };
  const qs = sp.toString();

  const q = useQuery({
    queryKey: ['reports', type, query],
    queryFn: () => get<ReportData>(`/reports/${type}`, query),
    enabled: !!meta && customOk,
    // Hold the previous figures (dimmed) while a new range loads, but never another report's data.
    placeholderData: (prev) => (prev?.type === type ? prev : undefined),
  });

  if (!meta)
    return (
      <div className="mx-auto max-w-xl p-8 text-center">
        <p className="text-ink-700">There is no report called “{type}”.</p>
        <Link href="/app/reports/sales" className={cn(btnSecondary, 'mt-4')}>Open the Sales report</Link>
      </div>
    );
  const { View, csv } = BODY[meta.type];
  const d = q.data;

  const exportCsv = () => {
    if (!d) return;
    try {
      const t = csv(d);
      if (!t.rows.length) return toast.error('Nothing to export for this period');
      saveCsv(`${meta.type}-report-${d.from}-to-${d.to}.csv`, t.header, t.rows);
    } catch (e) { toast.error(errorMessage(e)); }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6 lg:p-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-ink-500"><BarChart3 size={14} /> Reports</p>
          <h1 className="text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">{meta.title}</h1>
          <p className="mt-1 text-sm text-ink-500">{meta.blurb}</p>
        </div>
        <button type="button" onClick={exportCsv} disabled={!d} className={btnSecondary}><Download size={16} /> Export CSV</button>
      </div>

      <nav aria-label="Reports" className="flex gap-1 overflow-x-auto rounded-xl border border-ink-200 bg-white p-1 shadow-sm">
        {REPORTS.map((r) => (
          <Link key={r.type} href={`/app/reports/${r.type}${qs ? `?${qs}` : ''}`} aria-current={r.type === type ? 'page' : undefined}
            className={cn('flex-1 whitespace-nowrap rounded-lg px-3 py-2 text-center text-sm font-semibold transition', r.type === type ? 'bg-primary-700 text-white shadow-sm' : 'text-ink-600 hover:bg-ink-100')}>
            {r.label}
          </Link>
        ))}
      </nav>

      {/* One filter row for everything below it. */}
      <div className="flex flex-col gap-3 rounded-2xl border border-ink-200 bg-white p-3 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div role="tablist" aria-label="Period" className="grid grid-cols-3 gap-1 sm:flex">
          {RANGES.map((r) => (
            <button key={r.id} type="button" role="tab" aria-selected={range === r.id}
              onClick={() => setUrl(r.id === 'custom' ? { range: 'custom', ...(from ? { from } : {}), ...(to ? { to } : {}) } : { range: r.id })}
              className={cn('whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-semibold transition', range === r.id ? 'bg-primary-700 text-white' : 'text-ink-600 hover:bg-ink-100')}>
              {r.label}
            </button>
          ))}
        </div>
        {range === 'custom' ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-xs font-semibold text-ink-500">From
              <input type="date" aria-label="From date" value={from} onChange={(e) => { setFrom(e.target.value); setUrl({ range: 'custom', from: e.target.value, to }); }} className={selectCls} />
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-ink-500">To
              <input type="date" aria-label="To date" value={to} onChange={(e) => { setTo(e.target.value); setUrl({ range: 'custom', from, to: e.target.value }); }} className={selectCls} />
            </label>
            {!customOk && <p role="alert" className="w-full text-xs font-medium text-danger-600">{from && to && from > to ? 'The From date is after the To date.' : 'Pick both dates.'}</p>}
          </div>
        ) : (
          d && <p data-testid="range-label" className="px-2 text-sm text-ink-500">{d.from === d.to ? dateShort(d.from) : `${dateShort(d.from)} – ${dateShort(d.to)}`}</p>
        )}
      </div>

      {q.isError && <div role="alert" className="rounded-xl border border-danger-200 bg-danger-50 p-4 text-sm text-danger-800">{errorMessage(q.error)}</div>}
      {!d ? (
        q.isFetching ? <div className="flex justify-center p-16 text-ink-400"><Loader2 className="animate-spin" /></div> : null
      ) : (
        <div data-testid="report-body" className={cn('space-y-5 transition-opacity', q.isPlaceholderData && 'opacity-60')}>
          <View d={d} />
          <p className="text-right text-[11px] text-ink-400">Figures as of {new Date(d.generatedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}. Dates follow the shop&apos;s time zone.</p>
        </div>
      )}
    </div>
  );
}
