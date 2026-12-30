import { boolean, date, index, integer, jsonb, numeric, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdBy, money, pk, timestamps, ts } from './_columns';
import { orgRef } from './identity';
import { people } from './people';

export const attendance = pgTable(
  'attendance',
  {
    id: pk(),
    organizationId: orgRef(),
    personId: uuid('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    date: date('date', { mode: 'string' }).notNull(),
    status: text('status').notNull(),
    checkIn: text('check_in'),
    checkOut: text('check_out'),
    overtimeHours: numeric('overtime_hours', { mode: 'number' }).notNull().default(0),
    remarks: text('remarks'),
    source: text('source').notNull().default('manual'),
    createdBy: createdBy(),
    ...timestamps(),
  },
  (t) => [uniqueIndex('attendance_person_date_uq').on(t.personId, t.date), index('attendance_org_date_idx').on(t.organizationId, t.date)],
);

export const leaves = pgTable(
  'leaves',
  {
    id: pk(),
    organizationId: orgRef(),
    personId: uuid('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    startDate: date('start_date', { mode: 'string' }).notNull(),
    endDate: date('end_date', { mode: 'string' }).notNull(),
    days: numeric('days', { mode: 'number' }).notNull(),
    reason: text('reason'),
    status: text('status').notNull().default('pending'), // pending | approved | rejected
    decisionNote: text('decision_note'),
    approvedBy: text('approved_by'),
    decidedAt: ts('decided_at'),
    createdBy: createdBy(),
    ...timestamps(),
  },
  (t) => [index('leaves_person_idx').on(t.personId)],
);

export const payrollConfigs = pgTable(
  'payroll_configs',
  {
    id: pk(),
    organizationId: orgRef(),
    month: integer('month').notNull(),
    year: integer('year').notNull(),
    workingDays: integer('working_days').notNull().default(26),
    weeklyOffs: jsonb('weekly_offs').$type<number[]>().notNull().default([0]),
    holidays: jsonb('holidays').$type<{ date: string; name: string }[]>().notNull().default([]),
    overtimeRatePaise: money('overtime_rate_paise').notNull().default(10000),
    latePenaltyPaise: money('late_penalty_paise').notNull().default(5000),
    taxPercent: numeric('tax_percent', { mode: 'number' }).notNull().default(0),
    minOvertimeThreshold: numeric('min_overtime_threshold', { mode: 'number' }).notNull().default(0.5),
    maxOvertimePerDay: numeric('max_overtime_per_day', { mode: 'number' }).notNull().default(4),
    ...timestamps(),
  },
  (t) => [uniqueIndex('payroll_configs_period_uq').on(t.organizationId, t.year, t.month)],
);

/** salary_components are stored as jsonb on the salary row. */
export const salaries = pgTable(
  'salaries',
  {
    id: pk(),
    organizationId: orgRef(),
    personId: uuid('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    month: integer('month').notNull(),
    year: integer('year').notNull(),
    basicPaise: money('basic_paise').notNull().default(0),
    grossPaise: money('gross_paise').notNull().default(0),
    netPaise: money('net_paise').notNull().default(0),
    paidPaise: money('paid_paise').notNull().default(0),
    components: jsonb('components').$type<Record<string, number>>().notNull().default({}),
    attendance: jsonb('attendance').$type<Record<string, number>>().notNull().default({}),
    status: text('status').notNull().default('unpaid'), // unpaid | partial | paid (live payment status; lock is separate)
    locked: boolean('locked').notNull().default(false),
    lockedAt: ts('locked_at'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('salaries_person_period_uq').on(t.personId, t.year, t.month), index('salaries_org_period_idx').on(t.organizationId, t.year, t.month)],
);

export const salaryPayments = pgTable('salary_payments', {
  id: pk(),
  organizationId: orgRef(),
  salaryId: uuid('salary_id')
    .notNull()
    .references(() => salaries.id, { onDelete: 'cascade' }),
  personId: uuid('person_id')
    .notNull()
    .references(() => people.id, { onDelete: 'cascade' }),
  type: text('type').notNull().default('payroll_salary'), // payroll_salary | advance_salary | bonus | overtime | incentive | deduction_adjustment
  amountPaise: money('amount_paise').notNull(),
  method: text('method').notNull(),
  refNumber: text('ref_number'),
  paidAt: ts('paid_at').notNull().defaultNow(),
  notes: text('notes'),
  createdBy: createdBy(),
  ...timestamps(),
});
