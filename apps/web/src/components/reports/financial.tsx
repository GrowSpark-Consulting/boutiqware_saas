'use client';

import { inrExact, paiseDecimal } from '@/lib/format';
import { BarList, Section, Stat, TrendChart, monthLabel, n, type CsvTable, type ReportData, type Row } from './shared';

interface Financial extends ReportData {
  totals: Row;
  byCategory: Row[];
  monthly: { month: string; incomePaise: number; expensePaise: number; netPaise: number }[];
  invoices: Row;
  receivables: Row;
}

export function FinancialReport({ d: raw }: { d: ReportData }) {
  const d = raw as Financial;
  const t = d.totals;
  const net = n(t.netPaise);
  const monthly = d.monthly.map((m) => ({ label: monthLabel(m.month), key: m.month, incomePaise: n(m.incomePaise), expensePaise: n(m.expensePaise) }));
  const cat = (type: string) => d.byCategory.filter((c) => c.type === type).map((c) => ({ name: c.label, value: n(c.amountPaise), note: `· ${n(c.count)}` }));
  const inv = d.invoices;
  const rec = d.receivables;
  const range = n(rec.outstandingMinPaise) !== n(rec.outstandingMaxPaise);
  return (
    <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat testid="r-income" label="Income" value={inrExact(n(t.incomePaise))} note={`Cash ${inrExact(n(t.cashIncomePaise))} · Bank ${inrExact(n(t.bankIncomePaise))}`} tone="success" />
        <Stat testid="r-expense" label="Expenses" value={inrExact(n(t.expensePaise))} note={`Cash ${inrExact(n(t.cashExpensePaise))} · Bank ${inrExact(n(t.bankExpensePaise))}`} />
        <Stat testid="r-net" label="Net" value={inrExact(net)} note={net < 0 ? 'Spent more than came in' : 'Income minus expenses'} tone={net < 0 ? 'danger' : 'success'} />
        <Stat testid="r-salary" label="Salaries paid" value={inrExact(n(t.salaryPaise))} note={`${n(t.expensePaise) ? Math.round((n(t.salaryPaise) * 100) / n(t.expensePaise)) : 0}% of expenses`} />
      </div>
      <Section title="Income and expenses by month" note="From the Banking ledger.">
        <TrendChart testid="fin-trend" kind="bar" money data={monthly} series={[{ key: 'incomePaise', name: 'Income' }, { key: 'expensePaise', name: 'Expenses' }]} />
      </Section>
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Income by category"><BarList testid="fin-income-cat" money items={cat('income')} /></Section>
        <Section title="Expenses by category"><BarList testid="fin-expense-cat" money items={cat('expense')} /></Section>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Invoices issued" note="Active invoices issued in this period.">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <Item label="Invoices" value={`${n(inv.invoices)} (${n(inv.paidInvoices)} paid)`} />
            <Item label="Billed" value={inrExact(n(inv.billedPaise))} testid="fin-billed" />
            <Item label="Discounts given" value={inrExact(n(inv.discountPaise))} />
            <Item label="Tax collected" value={inrExact(n(inv.taxPaise))} />
            <Item label="Still due on them" value={inrExact(n(inv.duePaise))} />
          </dl>
        </Section>
        <Section title="Money still to come in" note="All open orders today, whatever the period.">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <Item label="Orders with a balance" value={String(n(rec.ordersWithBalance))} />
            <Item label="Outstanding" testid="fin-receivable" value={range ? `${inrExact(n(rec.outstandingMinPaise))} – ${inrExact(n(rec.outstandingMaxPaise))}` : inrExact(n(rec.outstandingMaxPaise))} />
          </dl>
          {range && <p className="mt-2 text-xs text-ink-500">A range because some orders do not have a final price yet.</p>}
        </Section>
      </div>
    </>
  );
}

function Item({ label, value, testid }: { label: string; value: string; testid?: string }) {
  return (
    <div className="rounded-xl border border-ink-100 px-3 py-2">
      <dt className="text-xs text-ink-500">{label}</dt>
      <dd data-testid={testid} className="font-bold text-ink-900">{value}</dd>
    </div>
  );
}

export function financialCsv(raw: ReportData): CsvTable {
  const d = raw as Financial;
  return {
    header: ['Type', 'Category', 'Entries', 'Amount (Rs)'],
    rows: d.byCategory.map((c) => [c.type === 'income' ? 'Income' : 'Expense', c.label, n(c.count), paiseDecimal(n(c.amountPaise))]),
  };
}
