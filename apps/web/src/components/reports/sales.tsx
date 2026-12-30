'use client';

import { PAYMENT_METHOD_LABELS } from '@bw/domain';
import { inrExact, paiseDecimal, statusLabel } from '@/lib/format';
import { BarList, Section, Stat, Table, TrendChart, bucket, n, pct, type CsvTable, type ReportData, type Row } from './shared';

interface Sales extends ReportData {
  totals: Row;
  daily: { date: string; orders: number; orderValuePaise: number; collectedPaise: number }[];
  byMethod: Row[];
  byStatus: Row[];
  topItems: Row[];
  byCategory: Row[];
}

export function SalesReport({ d: raw }: { d: ReportData }) {
  const d = raw as Sales;
  const t = d.totals;
  const trend = bucket(d.daily, ['orderValuePaise', 'collectedPaise', 'orders']);
  return (
    <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat testid="r-orders" label="Orders" value={n(t.orders).toLocaleString('en-IN')} note={`${n(t.deliveredOrders)} delivered · ${n(t.cancelledOrders)} cancelled · ${n(t.rushOrders)} rush`} />
        <Stat testid="r-order-value" label="Order value" value={inrExact(n(t.orderValuePaise))} note={`Average ${inrExact(n(t.avgOrderValuePaise))} an order`} />
        <Stat testid="r-collected" label="Collected" value={inrExact(n(t.collectedPaise))} note={`${n(t.payments)} ${n(t.payments) === 1 ? 'payment' : 'payments'}`} tone="success" />
        <Stat testid="r-outstanding" label="Still to collect" value={inrExact(n(t.outstandingPaise))} note="On orders booked in this period" tone={n(t.outstandingPaise) > 0 ? 'danger' : undefined} />
      </div>
      <Section title="Order value and money collected" note="Orders by the day they were booked; payments by the day they were received.">
        <TrendChart testid="sales-trend" data={trend} money series={[{ key: 'orderValuePaise', name: 'Order value' }, { key: 'collectedPaise', name: 'Collected' }]} />
      </Section>
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Payments by method">
          <BarList testid="sales-methods" money items={d.byMethod.map((m) => ({ name: PAYMENT_METHOD_LABELS[m.method] ?? m.method, value: n(m.amountPaise), note: `· ${n(m.count)}` }))} />
        </Section>
        <Section title="Orders by status">
          <BarList items={d.byStatus.map((s) => ({ name: statusLabel(s.status), value: n(s.count), note: `· ${inrExact(n(s.valuePaise))}` }))} />
        </Section>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Top garments" note="By number made in this period.">
          <Table testid="top-item" head={['Garment', 'Category', 'Made', 'Value']} rows={d.topItems.map((i) => [i.name, i.category, n(i.garments), inrExact(n(i.valuePaise))])} align={['left', 'left', 'right', 'right']} />
        </Section>
        <Section title="Sales by category">
          <BarList money items={d.byCategory.map((c) => ({ name: c.category, value: n(c.valuePaise), note: `· ${n(c.garments)} (${pct(n(c.valuePaise), n(t.orderValuePaise))}%)` }))} />
        </Section>
      </div>
    </>
  );
}

export function salesCsv(raw: ReportData): CsvTable {
  const d = raw as Sales;
  return {
    header: ['Date', 'Orders', 'Order value (Rs)', 'Collected (Rs)'],
    rows: d.daily.map((r) => [r.date, n(r.orders), paiseDecimal(n(r.orderValuePaise)), paiseDecimal(n(r.collectedPaise))]),
  };
}
