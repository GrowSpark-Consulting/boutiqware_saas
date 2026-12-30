'use client';

import type { ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { inrCompact, inrExact } from '@/lib/format';
import { CHART } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { card } from '@/lib/styles';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;
export interface ReportData { type: string; from: string; to: string; generatedAt: string; [k: string]: unknown }
export interface CsvTable { header: string[]; rows: (string | number | null | undefined)[][] }

export const REPORTS = [
  { type: 'sales', label: 'Sales', title: 'Sales Report', blurb: 'Orders booked, money collected and what sells.' },
  { type: 'financial', label: 'Financial', title: 'Financial Report', blurb: 'Income, expenses, invoices and money still to come in.' },
  { type: 'production', label: 'Production', title: 'Production Report', blurb: 'Work started and finished, stage times and the current queue.' },
  { type: 'staff-performance', label: 'Staff', title: 'Staff Performance', blurb: 'Stages each person finished, on-time work and attendance.' },
  { type: 'customer-analytics', label: 'Customers', title: 'Customer Analytics', blurb: 'New and repeat customers, segments and top spenders.' },
  { type: 'inventory', label: 'Inventory', title: 'Inventory Report', blurb: 'Stock value, low stock, movements and fabric used.' },
] as const;
export type ReportType = (typeof REPORTS)[number]['type'];

export const RANGES = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This week' },
  { id: 'month', label: 'This month' },
  { id: 'year', label: 'This year' },
  { id: 'all', label: 'All time' },
  { id: 'custom', label: 'Custom' },
] as const;
export type RangeId = (typeof RANGES)[number]['id'];

export const n = (v: unknown) => Number(v ?? 0) || 0;
export const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part * 1000) / whole) / 10 : 0);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1] ?? ym} ${ym.slice(0, 4)}`;
export const dayLabel = (ymd: string) => `${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1] ?? ''}`;

/**
 * Daily rows -> chart buckets. Up to 62 days stay daily; longer ranges sum into months.
 * Sums are integer additions of paise or counts, so nothing is rounded.
 */
export function bucket<T extends { date: string }>(rows: T[], keys: (keyof T)[]): { label: string; key: string; [k: string]: number | string }[] {
  if (rows.length <= 62) return rows.map((r) => ({ label: dayLabel(r.date), key: r.date, ...Object.fromEntries(keys.map((k) => [k, n(r[k])])) }));
  const out = new Map<string, { label: string; key: string; [k: string]: number | string }>();
  for (const r of rows) {
    const m = r.date.slice(0, 7);
    const b = out.get(m) ?? { label: monthLabel(m), key: m, ...Object.fromEntries(keys.map((k) => [k, 0])) };
    for (const k of keys) b[k as string] = n(b[k as string]) + n(r[k]);
    out.set(m, b);
  }
  return [...out.values()];
}

/** One figure with a label and a short note (stat tile). Proportional digits, sans, ink text. */
export function Stat({ label, value, note, testid, tone }: { label: string; value: ReactNode; note?: ReactNode; testid?: string; tone?: 'danger' | 'success' }) {
  return (
    <div className={cn(card, 'p-4')}>
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">{label}</p>
      <p data-testid={testid} className={cn('mt-1 truncate text-2xl font-bold', tone === 'danger' ? 'text-danger-700' : tone === 'success' ? 'text-success-700' : 'text-ink-900')}>{value}</p>
      {note && <p className="mt-1 text-xs text-ink-500">{note}</p>}
    </div>
  );
}

export function Section({ title, note, children, className, action }: { title: string; note?: string; children: ReactNode; className?: string; action?: ReactNode }) {
  return (
    <section className={cn(card, 'p-5', className)} aria-label={title}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-ink-900">{title}</h2>
          {note && <p className="text-xs text-ink-500">{note}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export const Empty = ({ children = 'Nothing in this period.' }: { children?: ReactNode }) => <p className="py-8 text-center text-sm text-ink-500">{children}</p>;

/**
 * Ranked horizontal bars, one hue (part-to-whole and comparisons). Each row carries its own
 * name and figure in ink, so colour is never the only cue.
 */
export function BarList({ items, money, testid }: { items: { name: string; value: number; note?: string }[]; money?: boolean; testid?: string }) {
  const max = Math.max(...items.map((i) => i.value), 0);
  if (!items.length || max === 0) return <Empty />;
  return (
    <ul className="space-y-3" data-testid={testid}>
      {items.map((i) => (
        <li key={i.name}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate font-medium text-ink-700">{i.name}</span>
            <span className="shrink-0 font-semibold text-ink-900">{money ? inrExact(i.value) : i.value.toLocaleString('en-IN')}{i.note && <span className="ml-1 text-xs font-normal text-ink-500">{i.note}</span>}</span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full" style={{ background: CHART.track }} aria-hidden>
            <div className="h-full rounded-full" style={{ width: `${Math.max((i.value / max) * 100, i.value > 0 ? 2 : 0)}%`, background: CHART.series[0] }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export interface Series { key: string; name: string }

/**
 * Trend over time: up to three series of the same unit on one axis (never two scales), legend
 * above for two or more, tooltip on hover, and a table view under it.
 */
export function TrendChart({ data, series, money, kind = 'line', testid }: { data: { label: string; [k: string]: number | string }[]; series: Series[]; money?: boolean; kind?: 'line' | 'bar'; testid?: string }) {
  const empty = !data.length || data.every((d) => series.every((s) => n(d[s.key]) === 0));
  const fmt = (v: number) => (money ? inrExact(v) : v.toLocaleString('en-IN'));
  const axis = { tick: { fontSize: 11, fill: CHART.axis }, axisLine: false, tickLine: false } as const;
  const tooltip = (
    <Tooltip
      cursor={kind === 'bar' ? { fill: CHART.track } : { stroke: CHART.muted, strokeWidth: 1 }}
      formatter={(v, name) => [fmt(Number(v)), name]}
      contentStyle={{ borderRadius: 10, border: `1px solid ${CHART.grid}`, boxShadow: '0 8px 20px -6px rgba(16,24,40,0.12)', fontSize: 12 }}
    />
  );
  return (
    <div data-testid={testid}>
      {series.length > 1 && (
        <ul className="mb-2 flex flex-wrap gap-4 text-xs text-ink-600" aria-label="Legend">
          {series.map((s, i) => (
            <li key={s.key} className="flex items-center gap-1.5"><span className={cn('inline-block', kind === 'line' ? 'h-0.5 w-4' : 'h-2.5 w-2.5 rounded-sm')} style={{ background: CHART.series[i] }} />{s.name}</li>
          ))}
        </ul>
      )}
      {empty ? <Empty /> : (
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            {kind === 'bar' ? (
              <BarChart data={data} barGap={2} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke={CHART.grid} />
                <XAxis dataKey="label" {...axis} minTickGap={8} dy={6} />
                <YAxis {...axis} width={money ? 64 : 36} allowDecimals={false} tickFormatter={(v: number) => (money ? inrCompact(v) : String(v))} />
                {tooltip}
                {series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.name} fill={CHART.series[i]} radius={[4, 4, 0, 0]} maxBarSize={28} />)}
              </BarChart>
            ) : (
              <LineChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke={CHART.grid} />
                <XAxis dataKey="label" {...axis} minTickGap={12} dy={6} />
                <YAxis {...axis} width={money ? 64 : 36} allowDecimals={false} tickFormatter={(v: number) => (money ? inrCompact(v) : String(v))} />
                {tooltip}
                {series.map((s, i) => (
                  <Line key={s.key} type="linear" dataKey={s.key} name={s.name} stroke={CHART.series[i]} strokeWidth={2}
                    dot={data.length <= 31 ? { r: 4, strokeWidth: 2, fill: CHART.surface, stroke: CHART.series[i] } : false}
                    activeDot={{ r: 5, fill: CHART.series[i], stroke: CHART.surface, strokeWidth: 2 }} />
                ))}
              </LineChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
      {!empty && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-xs font-semibold text-primary-700">Show as table</summary>
          <div className="mt-2 max-h-72 overflow-auto rounded-lg border border-ink-100">
            <table className="w-full text-xs tabular-nums">
              <thead className="sticky top-0 bg-ink-50 text-left font-semibold text-ink-500">
                <tr><th className="px-3 py-2">Period</th>{series.map((s) => <th key={s.key} className="px-3 py-2 text-right">{s.name}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {data.map((d) => <tr key={String(d.key ?? d.label)}><td className="px-3 py-1.5 text-ink-700">{d.label}</td>{series.map((s) => <td key={s.key} className="px-3 py-1.5 text-right text-ink-800">{fmt(n(d[s.key]))}</td>)}</tr>)}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}

/** Plain data table (tabular figures for aligned numbers). */
export function Table({ head, rows, testid, align, empty }: { head: string[]; rows: ReactNode[][]; testid?: string; align?: ('left' | 'right')[]; empty?: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  const a = (i: number) => (align?.[i] ?? (i === 0 ? 'left' : 'right')) === 'right' ? 'text-right' : 'text-left';
  return (
    <div className="-mx-5 overflow-x-auto">
      <table className="w-full text-sm tabular-nums">
        <thead className="border-y border-ink-100 bg-ink-50 text-xs font-semibold uppercase tracking-wide text-ink-500">
          <tr>{head.map((h, i) => <th key={h} className={cn('whitespace-nowrap px-5 py-2', a(i))}>{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-ink-100">
          {rows.map((r, ri) => <tr key={ri} data-testid={testid}>{r.map((c, i) => <td key={i} className={cn('whitespace-nowrap px-5 py-2.5 text-ink-700', a(i))}>{c}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}
