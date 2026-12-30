import { sql } from 'drizzle-orm';
import { boolean, date, index, integer, jsonb, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdBy, deletedAt, money, pk, timestamps, ts } from './_columns';
import { branches, orgRef } from './identity';
import { sizeTemplates } from './catalog';

export const customers = pgTable(
  'customers',
  {
    id: pk(),
    organizationId: orgRef(),
    branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    code: text('code').notNull(),
    salutation: text('salutation'),
    firstName: text('first_name').notNull(),
    lastName: text('last_name'),
    name: text('name').notNull(), // "Mrs. Abinaya R", kept in sync by the service
    dob: date('dob', { mode: 'string' }),
    phone: text('phone').notNull(),
    whatsapp: text('whatsapp'),
    email: text('email'),
    addressLine1: text('address_line1'),
    addressLine2: text('address_line2'),
    city: text('city'),
    state: text('state'),
    pincode: text('pincode'),
    notes: text('notes'),
    isBlacklisted: boolean('is_blacklisted').notNull().default(false),
    createdBy: createdBy(),
    deletedAt: deletedAt(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('customers_org_phone_uq').on(t.organizationId, t.phone).where(sql`deleted_at is null`),
    uniqueIndex('customers_org_code_uq').on(t.organizationId, t.code),
    index('customers_org_name_idx').on(t.organizationId, t.name),
  ],
);

export const customerBlacklistEvents = pgTable('customer_blacklist_events', {
  id: pk(),
  organizationId: orgRef(),
  customerId: uuid('customer_id')
    .notNull()
    .references(() => customers.id, { onDelete: 'cascade' }),
  action: text('action').notNull(), // blacklisted | unblacklisted
  reason: text('reason'),
  notes: text('notes'),
  byUserId: text('by_user_id'),
  ...timestamps(),
});

export const customerSizeProfiles = pgTable(
  'customer_size_profiles',
  {
    id: pk(),
    organizationId: orgRef(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    templateId: uuid('template_id').references(() => sizeTemplates.id, { onDelete: 'set null' }),
    garmentType: text('garment_type').notNull(),
    name: text('name').notNull(),
    measurements: jsonb('measurements').$type<Record<string, string | number>>().notNull().default({}),
    notes: text('notes'),
    version: integer('version').notNull().default(1),
    lastUsedAt: ts('last_used_at'),
    usageCount: integer('usage_count').notNull().default(0),
    deletedAt: deletedAt(),
    ...timestamps(),
  },
  (t) => [index('csp_customer_idx').on(t.customerId)],
);

export const customerSizeProfileHistory = pgTable('customer_size_profile_history', {
  id: pk(),
  organizationId: orgRef(),
  profileId: uuid('profile_id')
    .notNull()
    .references(() => customerSizeProfiles.id, { onDelete: 'cascade' }),
  version: integer('version').notNull(),
  measurements: jsonb('measurements').$type<Record<string, string | number>>().notNull(),
  changedBy: text('changed_by'),
  changedByName: text('changed_by_name'),
  reason: text('reason'),
  ...timestamps(),
});

export const customerMetrics = pgTable(
  'customer_metrics',
  {
    id: pk(),
    organizationId: orgRef(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    totalOrders: integer('total_orders').notNull().default(0),
    deliveredOrders: integer('delivered_orders').notNull().default(0),
    deliveredLast30d: integer('delivered_last_30d').notNull().default(0),
    deliveredThisMonth: integer('delivered_this_month').notNull().default(0),
    totalSpentPaise: money('total_spent_paise').notNull().default(0),
    totalPaidPaise: money('total_paid_paise').notNull().default(0),
    paymentsCount: integer('payments_count').notNull().default(0),
    firstOrderAt: ts('first_order_at'),
    lastOrderAt: ts('last_order_at'),
    lastPaymentAt: ts('last_payment_at'),
    lastPaymentPaise: money('last_payment_paise'),
    segment: text('segment').notNull().default('New'),
    loyaltyPoints: integer('loyalty_points').notNull().default(0),
    tier: text('tier').notNull().default('Member'),
    refreshedAt: ts('refreshed_at'),
  },
  (t) => [uniqueIndex('customer_metrics_customer_uq').on(t.customerId), index('customer_metrics_segment_idx').on(t.organizationId, t.segment)],
);
