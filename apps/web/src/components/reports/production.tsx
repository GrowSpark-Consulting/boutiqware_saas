'use client';

import { inrExact } from '@/lib/format';
import { Section, Stat, Table, TrendChart, bucket, n, pct, type CsvTable, type ReportData, type Row } from './shared';

interface Production extends ReportData {
  totals: Row;
  stageCompletions: Row[];
  queue: Row[];
  daily: { date: string; created: number; completed: number }[];
  outsourcing: Row;
}

const hours = (v: unknown) => (v === null || v === undefined ? '—' : `${Number(v).toLocaleString('en-IN')} h`);

export function ProductionReport({ d: raw }: { d: ReportData }) {
  const d = raw as Production;
  const t = d.totals;
  const done = n(t.jobsCompleted);
  const o = d.outsourcing;
  return (
    <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat testid="r-jobs-created" label="Work started" value={n(t.jobsCreated)} note="Garment jobs created" />
        <Stat testid="r-jobs-done" label="Work finished" value={done} note={done ? `${pct(n(t.completedOnTime), done)}% on time` : 'None finished yet'} tone="success" />
        <Stat testid="r-open" label="Open now" value={n(t.openJobs)} note={n(t.overdueJobs) ? `${n(t.overdueJobs)} past their date` : 'None past their date'} tone={n(t.overdueJobs) ? 'danger' : undefined} />
        <Stat testid="r-turnaround" label="Average turnaround" value={t.avgTurnaroundDays === null || t.avgTurnaroundDays === undefined ? '—' : `${Number(t.avgTurnaroundDays)} days`} note="Start to finish, finished work" />
      </div>
      <Section title="Work started and finished" note="Jobs by the day they were created and the day they were completed.">
        <TrendChart testid="prod-trend" kind="bar" data={bucket(d.daily, ['created', 'completed'])} series={[{ key: 'created', name: 'Started' }, { key: 'completed', name: 'Finished' }]} />
      </Section>
      <div className="grid gap-5 lg:grid-cols-2">
        <Section title="Stages finished" note="Average hours from start (or assignment) to finish.">
          <Table testid="stage-row" head={['Stage', 'Finished', 'Average time']} rows={d.stageCompletions.map((s) => [s.label, n(s.completed), hours(s.avgHours)])} />
        </Section>
        <Section title="Current queue" note="Open work by the stage it is waiting at, right now.">
          <Table testid="queue-row" empty="No open work right now." head={['Stage', 'Jobs', 'Past date', 'Unassigned']} rows={d.queue.map((q) => [q.label, n(q.jobs), n(q.overdue), n(q.unassigned)])} />
        </Section>
      </div>
      <Section title="Outsourcing">
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          {[
            ['Given out in period', String(n(o.given))],
            ['Charges in period', inrExact(n(o.amountPaise))],
            ['With vendors now', String(n(o.withVendors))],
            ['Late from vendors', String(n(o.overdue))],
          ].map(([k, v]) => (
            <div key={k} className="rounded-xl border border-ink-100 px-3 py-2"><dt className="text-xs text-ink-500">{k}</dt><dd className="font-bold text-ink-900">{v}</dd></div>
          ))}
        </dl>
      </Section>
    </>
  );
}

export function productionCsv(raw: ReportData): CsvTable {
  const d = raw as Production;
  return { header: ['Date', 'Jobs started', 'Jobs finished'], rows: d.daily.map((r) => [r.date, n(r.created), n(r.completed)]) };
}
