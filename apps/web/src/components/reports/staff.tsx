'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowDown } from 'lucide-react';
import { typeLabel } from '@/components/staff/shared';
import { cn } from '@/lib/utils';
import { BarList, Empty, Section, Stat, n, pct, type CsvTable, type ReportData, type Row } from './shared';

interface Staff extends ReportData { totals: Row; byType: Row[]; people: Row[] }

const SORTS = [
  { id: 'stagesCompleted', label: 'Stages finished' },
  { id: 'onTime', label: 'On time %' },
  { id: 'openStages', label: 'Open work' },
  { id: 'presentDays', label: 'Days present' },
] as const;

export function StaffReport({ d: raw }: { d: ReportData }) {
  const d = raw as Staff;
  const t = d.totals;
  const [sort, setSort] = useState<(typeof SORTS)[number]['id']>('stagesCompleted');
  const people = useMemo(() => {
    const val = (p: Row) => (sort === 'onTime' ? (n(p.stagesCompleted) ? pct(n(p.completedOnTime), n(p.stagesCompleted)) : -1) : n(p[sort]));
    return [...d.people].sort((a, b) => val(b) - val(a) || String(a.name).localeCompare(String(b.name)));
  }, [d.people, sort]);
  return (
    <>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat testid="r-staff" label="Active staff" value={n(t.staff)} />
        <Stat testid="r-stages" label="Stages finished" value={n(t.stagesCompleted)} tone="success" />
        <Stat testid="r-open-stages" label="Open stages now" value={n(t.openStages)} note="Assigned, not finished" />
        <Stat testid="r-overdue-stages" label="Past their date" value={n(t.overdueStages)} tone={n(t.overdueStages) ? 'danger' : undefined} />
      </div>
      <Section title="Stages finished by role">
        <BarList items={d.byType.map((b) => ({ name: typeLabel(b.type), value: n(b.stagesCompleted), note: `· ${n(b.staff)} staff` }))} />
      </Section>
      <Section
        title="Each person"
        note="Work in the period; open work is as of now. Attendance counts marked days in the period."
        action={
          <label className="flex items-center gap-2 text-xs font-semibold text-ink-500">
            <ArrowDown size={12} /> Sort
            <select aria-label="Sort staff by" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="rounded-lg border border-ink-200 bg-white px-2 py-1 text-xs text-ink-700">
              {SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </label>
        }
      >
        {!people.length ? <Empty>No active staff.</Empty> : (
          <div className="-mx-5 overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead className="border-y border-ink-100 bg-ink-50 text-xs font-semibold uppercase tracking-wide text-ink-500">
                <tr>
                  <th className="px-5 py-2 text-left">Person</th>
                  <th className="px-3 py-2 text-right">Stages</th>
                  <th className="px-3 py-2 text-right">Jobs</th>
                  <th className="px-3 py-2 text-right">Avg time</th>
                  <th className="px-3 py-2 text-right">On time</th>
                  <th className="px-3 py-2 text-right">Open</th>
                  <th className="px-3 py-2 text-right">Present</th>
                  <th className="px-3 py-2 text-right">Absent</th>
                  <th className="px-3 py-2 text-right">Half / Late / Leave</th>
                  <th className="px-5 py-2 text-right">Overtime</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {people.map((p) => {
                  const done = n(p.stagesCompleted);
                  return (
                    <tr key={p.id} data-testid="staff-perf-row">
                      <td className="px-5 py-2.5">
                        <Link href={`/app/staff/${p.id}`} className="font-semibold text-primary-700 hover:underline">{p.name}</Link>
                        <span className="block text-[11px] text-ink-500">{typeLabel(p.type)} · {p.code}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-ink-900">{done}</td>
                      <td className="px-3 py-2.5 text-right text-ink-700">{n(p.jobsWorked)}</td>
                      <td className="px-3 py-2.5 text-right text-ink-700">{p.avgHours === null || p.avgHours === undefined ? '—' : `${Number(p.avgHours)} h`}</td>
                      <td className="px-3 py-2.5 text-right text-ink-700">{done ? `${pct(n(p.completedOnTime), done)}%` : '—'}</td>
                      <td className={cn('px-3 py-2.5 text-right', n(p.overdueStages) ? 'font-semibold text-danger-700' : 'text-ink-700')}>{n(p.openStages)}{n(p.overdueStages) ? ` (${n(p.overdueStages)} late)` : ''}</td>
                      <td className="px-3 py-2.5 text-right text-ink-700">{n(p.presentDays)}</td>
                      <td className="px-3 py-2.5 text-right text-ink-700">{n(p.absentDays)}</td>
                      <td className="px-3 py-2.5 text-right text-ink-700">{n(p.halfDays)} / {n(p.lateDays)} / {n(p.leaveDays)}</td>
                      <td className="px-5 py-2.5 text-right text-ink-700">{Number(p.overtimeHours ?? 0)} h</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </>
  );
}

export function staffCsv(raw: ReportData): CsvTable {
  const d = raw as Staff;
  return {
    header: ['Code', 'Name', 'Role', 'Stages finished', 'Jobs', 'Avg hours', 'On time', 'Open stages', 'Late stages', 'Present', 'Absent', 'Half days', 'Late days', 'Leave days', 'Overtime hours'],
    rows: d.people.map((p) => [p.code, p.name, typeLabel(p.type), n(p.stagesCompleted), n(p.jobsWorked), p.avgHours ?? '', n(p.completedOnTime), n(p.openStages), n(p.overdueStages), n(p.presentDays), n(p.absentDays), n(p.halfDays), n(p.lateDays), n(p.leaveDays), Number(p.overtimeHours ?? 0)]),
  };
}
