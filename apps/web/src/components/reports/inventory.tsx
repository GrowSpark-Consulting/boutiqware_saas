'use client';

import { inrExact } from '@/lib/format';
import { Section, Stat, Table, n, type CsvTable, type ReportData, type Row } from './shared';

interface Inventory extends ReportData { totals: Row; lowStock: Row[]; movements: Row[]; bySource: Row[]; fabricUse: Row[] }

const SOURCE: Record<string, string> = { purchase: 'Purchase', consumption: 'Used', adjustment: 'Adjustment', return: 'Return', order: 'Used on orders' };
const qty = (v: unknown, unit?: string) => `${Number(v ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}${unit ? ` ${unit}` : ''}`;

export function InventoryReport({ d: raw }: { d: ReportData }) {
  const d = raw as Inventory;
  const t = d.totals;
  return (
    <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat testid="r-items" label="Stock items" value={n(t.items)} note="Active items" />
        <Stat testid="r-stock-value" label="Stock value" value={inrExact(n(t.stockValuePaise))} note="Quantity × unit cost, now" />
        <Stat testid="r-low" label="Low stock" value={n(t.lowStock)} note="At or under the reorder level" tone={n(t.lowStock) ? 'danger' : undefined} />
        <Stat testid="r-out" label="Out of stock" value={n(t.outOfStock)} tone={n(t.outOfStock) ? 'danger' : undefined} />
      </div>
      <Section title="Needs reordering" note="As of now, whatever the period.">
        <Table testid="low-row" empty="Nothing needs reordering right now." head={['Item', 'In stock', 'Reorder at', 'Unit cost']}
          rows={d.lowStock.map((i) => [i.name, <span key="q" className={n(i.qty) <= 0 ? 'font-semibold text-danger-700' : 'font-semibold text-warning-800'}>{qty(i.qty, i.unit)}{n(i.qty) <= 0 ? ' · out' : ''}</span>, i.reorderLevel === null ? '—' : qty(i.reorderLevel, i.unit), i.unitCostPaise === null ? '—' : inrExact(n(i.unitCostPaise))])} />
      </Section>
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Stock movements" note="Items moved in this period.">
          <Table testid="move-row" head={['Item', 'In', 'Out', 'Now']} rows={d.movements.map((m) => [m.name, qty(m.qtyIn), qty(m.qtyOut), qty(m.currentQty, m.unit)])} />
        </Section>
        <Section title="Movements by reason">
          <Table head={['Reason', 'Moves', 'In', 'Out']} rows={d.bySource.map((s) => [SOURCE[s.source] ?? s.source, n(s.movements), qty(s.qtyIn), qty(s.qtyOut)])} />
        </Section>
      </div>
      <Section title="Shop fabric used on orders" note="Fabric from the shop's stock on orders booked in this period.">
        <Table testid="fabric-row" head={['Fabric', 'Garments', 'Metres', 'Value']} rows={d.fabricUse.map((f) => [`${f.name}${f.color ? ` · ${f.color}` : ''}`, n(f.garments), qty(f.meters), inrExact(n(f.valuePaise))])} />
      </Section>
    </>
  );
}

export function inventoryCsv(raw: ReportData): CsvTable {
  const d = raw as Inventory;
  return {
    header: ['Item', 'Unit', 'Moved in', 'Moved out', 'Now', 'Movements'],
    rows: d.movements.map((m) => [m.name, m.unit, Number(m.qtyIn ?? 0), Number(m.qtyOut ?? 0), Number(m.currentQty ?? 0), n(m.movements)]),
  };
}
