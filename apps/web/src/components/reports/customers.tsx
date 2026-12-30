'use client';

import Link from 'next/link';
import { dateShort, inrExact, paiseDecimal } from '@/lib/format';
import { BarList, Section, Stat, Table, TrendChart, monthLabel, n, type CsvTable, type ReportData, type Row } from './shared';

interface Customers extends ReportData { totals: Row; segments: Row[]; tiers: Row[]; topCustomers: Row[]; byCity: Row[]; newByMonth: Row[] }

export function CustomersReport({ d: raw }: { d: ReportData }) {
  const d = raw as Customers;
  const t = d.totals;
  return (
    <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat testid="r-customers" label="Customers" value={n(t.customers)} note={`${n(t.blacklisted)} blacklisted`} />
        <Stat testid="r-new-customers" label="New in period" value={n(t.newCustomers)} note={`${n(t.orderingCustomers)} ordered in period`} tone="success" />
        <Stat testid="r-repeat" label="Repeat rate" value={`${Number(t.repeatRatePercent ?? 0)}%`} note={`${n(t.repeatCustomers)} of ${n(t.customersWithOrders)} came back`} />
        <Stat testid="r-ltv" label="Average spend" value={inrExact(n(t.avgLifetimeValuePaise))} note="Lifetime, per customer who ordered" />
      </div>
      <Section title="New customers by month">
        <TrendChart testid="cust-trend" kind="bar" data={d.newByMonth.map((m) => ({ label: monthLabel(m.month), key: m.month, customers: n(m.customers) }))} series={[{ key: 'customers', name: 'New customers' }]} />
      </Section>
      <div className="grid gap-5 lg:grid-cols-3">
        <Section title="Segments" note="From the CRM rules in Settings."><BarList testid="cust-segments" items={d.segments.map((s) => ({ name: s.segment, value: n(s.customers), note: `· ${inrExact(n(s.spentPaise))}` }))} /></Section>
        <Section title="Loyalty tiers"><BarList items={d.tiers.map((s) => ({ name: s.tier, value: n(s.customers) }))} /></Section>
        <Section title="Top cities"><BarList items={d.byCity.map((s) => ({ name: s.city, value: n(s.customers) }))} /></Section>
      </div>
      <Section title="Top customers" note="By lifetime spend.">
        <Table testid="top-customer" head={['Customer', 'Orders', 'Spent', 'Paid', 'Segment', 'Last order']} align={['left', 'right', 'right', 'right', 'left', 'left']}
          rows={d.topCustomers.map((c) => [
            <span key="c"><Link href={`/app/customers/${c.id}`} className="font-semibold text-primary-700 hover:underline">{c.name}</Link><span className="block text-[11px] text-ink-500">{c.code} · {c.phone}</span></span>,
            n(c.totalOrders), inrExact(n(c.totalSpentPaise)), inrExact(n(c.totalPaidPaise)), `${c.segment ?? '—'} · ${c.tier ?? 'Member'}`, dateShort(c.lastOrderAt),
          ])} />
      </Section>
    </>
  );
}

export function customersCsv(raw: ReportData): CsvTable {
  const d = raw as Customers;
  return {
    header: ['Code', 'Name', 'Phone', 'Orders', 'Spent (Rs)', 'Paid (Rs)', 'Segment', 'Tier', 'Last order'],
    rows: d.topCustomers.map((c) => [c.code, c.name, c.phone, n(c.totalOrders), paiseDecimal(n(c.totalSpentPaise)), paiseDecimal(n(c.totalPaidPaise)), c.segment, c.tier, c.lastOrderAt?.slice(0, 10)]),
  };
}
