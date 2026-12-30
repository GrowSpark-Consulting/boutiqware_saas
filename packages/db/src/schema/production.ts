import { boolean, date, index, integer, numeric, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdBy, money, pk, timestamps, ts } from './_columns';
import { orgRef } from './identity';
import { garments, orders } from './orders';
import { people } from './people';

export const jobs = pgTable(
  'jobs',
  {
    id: pk(),
    organizationId: orgRef(),
    code: text('code').notNull(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    garmentId: uuid('garment_id')
      .notNull()
      .references(() => garments.id, { onDelete: 'cascade' }),
    qrToken: text('qr_token').notNull(),
    currentStageKey: text('current_stage_key'),
    overallStatus: text('overall_status').notNull().default('open'), // open | completed | cancelled
    statusText: text('status_text'),
    estimatedDelivery: date('estimated_delivery', { mode: 'string' }),
    cuttingNotes: text('cutting_notes'),
    tailorNotes: text('tailor_notes'),
    isActive: boolean('is_active').notNull().default(true),
    completedAt: ts('completed_at'),
    createdBy: createdBy(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('jobs_org_code_uq').on(t.organizationId, t.code),
    uniqueIndex('jobs_qr_token_uq').on(t.qrToken),
    uniqueIndex('jobs_garment_uq').on(t.garmentId),
    index('jobs_order_idx').on(t.orderId),
    index('jobs_org_status_idx').on(t.organizationId, t.overallStatus),
  ],
);

export const jobStages = pgTable(
  'job_stages',
  {
    id: pk(),
    organizationId: orgRef(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    stageKey: text('stage_key').notNull(),
    position: integer('position').notNull(),
    state: text('state').notNull().default('pending'), // pending | active | completed
    personId: uuid('person_id').references(() => people.id, { onDelete: 'set null' }),
    assignedAt: ts('assigned_at'),
    startedAt: ts('started_at'),
    completedAt: ts('completed_at'),
    completedByName: text('completed_by_name'),
  },
  (t) => [
    uniqueIndex('job_stages_job_pos_uq').on(t.jobId, t.position),
    index('job_stages_org_person_state_idx').on(t.organizationId, t.personId, t.state),
  ],
);

export const jobScanLogs = pgTable(
  'job_scan_logs',
  {
    id: pk(),
    organizationId: orgRef(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    stageKey: text('stage_key').notNull(),
    scannerName: text('scanner_name'),
    scannedByUserId: text('scanned_by_user_id'),
    source: text('source').notNull(), // qr | portal
    action: text('action').notNull(),
    ip: text('ip'),
    scannedAt: ts('scanned_at').notNull().defaultNow(),
  },
  (t) => [index('job_scan_logs_job_idx').on(t.jobId)],
);

export const jobHistory = pgTable(
  'job_history',
  {
    id: pk(),
    organizationId: orgRef(),
    jobId: uuid('job_id')
      .notNull()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    action: text('action').notNull(),
    details: text('details'),
    actorName: text('actor_name'),
    actorUserId: text('actor_user_id'),
    ...timestamps(),
  },
  (t) => [index('job_history_job_idx').on(t.jobId)],
);

export const outsourcingVendors = pgTable('outsourcing_vendors', {
  id: pk(),
  organizationId: orgRef(),
  name: text('name').notNull(),
  mobile: text('mobile'),
  specialization: text('specialization'),
  address: text('address'),
  notes: text('notes'),
  isActive: boolean('is_active').notNull().default(true),
  ...timestamps(),
});

export const outsourcingJobs = pgTable(
  'outsourcing_jobs',
  {
    id: pk(),
    organizationId: orgRef(),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
    garmentId: uuid('garment_id').references(() => garments.id, { onDelete: 'set null' }),
    vendorId: uuid('vendor_id')
      .notNull()
      .references(() => outsourcingVendors.id),
    description: text('description'),
    givenDate: date('given_date', { mode: 'string' }).notNull(),
    expectedDate: date('expected_date', { mode: 'string' }),
    returnedDate: date('returned_date', { mode: 'string' }),
    status: text('status').notNull().default('given'),
    amountPaise: money('amount_paise'),
    imageKey: text('image_key'),
    notes: text('notes'),
    createdBy: createdBy(),
    ...timestamps(),
  },
  (t) => [index('outsourcing_order_idx').on(t.orderId)],
);

export const sourcingItems = pgTable('sourcing_items', {
  id: pk(),
  organizationId: orgRef(),
  orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
  clientLabel: text('client_label'),
  productName: text('product_name').notNull(),
  type: text('type').notNull().default('fabric'),
  quantity: numeric('quantity', { mode: 'number' }).notNull().default(1),
  unit: text('unit'),
  amountPaise: money('amount_paise'),
  status: text('status').notNull().default('to_start'),
  priority: text('priority').notNull().default('normal'),
  supplier: text('supplier'),
  deliveryDate: date('delivery_date', { mode: 'string' }),
  notes: text('notes'),
  createdBy: createdBy(),
  ...timestamps(),
});
