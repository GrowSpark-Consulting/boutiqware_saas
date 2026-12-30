import { boolean, date, index, integer, numeric, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdBy, deletedAt, money, pk, timestamps, ts } from './_columns';
import { branches, orgRef } from './identity';

/** One table for every staff type (replaces Tailor, CuttingMaster, AariWorker, ...). Staff never log in. */
export const people = pgTable(
  'people',
  {
    id: pk(),
    organizationId: orgRef(),
    branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    type: text('type').notNull(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    phone: text('phone'),
    email: text('email'),
    address: text('address'),
    specialization: text('specialization'),
    experienceYears: numeric('experience_years', { mode: 'number' }),
    joiningDate: date('joining_date', { mode: 'string' }),
    basicSalaryPaise: money('basic_salary_paise').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    isAvailable: boolean('is_available').notNull().default(true),
    // leave balances (person_leave_balances folded in; one row per person)
    leaveCasual: integer('leave_casual').notNull().default(12),
    leaveSick: integer('leave_sick').notNull().default(6),
    leavePaid: integer('leave_paid').notNull().default(12),
    notes: text('notes'),
    createdBy: createdBy(),
    deletedAt: deletedAt(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('people_org_code_uq').on(t.organizationId, t.code),
    index('people_org_type_idx').on(t.organizationId, t.type),
  ],
);

export const personStats = pgTable(
  'person_stats',
  {
    id: pk(),
    organizationId: orgRef(),
    personId: uuid('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    assigned: integer('assigned').notNull().default(0),
    completed: integer('completed').notNull().default(0),
    pending: integer('pending').notNull().default(0),
    refreshedAt: ts('refreshed_at'),
  },
  (t) => [uniqueIndex('person_stats_person_uq').on(t.personId)],
);
