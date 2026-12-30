import { boolean, integer, jsonb, numeric, pgTable, text, uniqueIndex, uuid, index } from 'drizzle-orm/pg-core';
import { pk, timestamps, ts } from './_columns';

export const organizations = pgTable('organizations', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  ownerUserId: text('owner_user_id').notNull(),
  businessType: text('business_type'),
  plan: text('plan').notNull().default('trial'),
  trialEndsAt: ts('trial_ends_at'),
  status: text('status').notNull().default('active'),
  onboardingDone: boolean('onboarding_done').notNull().default(false),
  onboardingStep: integer('onboarding_step').notNull().default(1),
  ...timestamps(),
});

export const orgRef = () =>
  uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'cascade' });

export const orgSettings = pgTable(
  'org_settings',
  {
    id: pk(),
    organizationId: orgRef(),
    ownerName: text('owner_name'),
    logoUrl: text('logo_url'),
    address: text('address'),
    phone: text('phone'),
    email: text('email'),
    gstin: text('gstin'),
    invoiceFooter: text('invoice_footer'),
    invoiceTaxPercent: numeric('invoice_tax_percent', { mode: 'number' }).notNull().default(0),
    invoicePrefix: text('invoice_prefix').notNull().default('INV'),
    timezone: text('timezone').notNull().default('Asia/Kolkata'),
    currency: text('currency').notNull().default('INR'),
    crmRules: jsonb('crm_rules').$type<Record<string, number>>().notNull().default({}),
    scanPinRequired: boolean('scan_pin_required').notNull().default(false),
    scanPinHash: text('scan_pin_hash'),
    /** 'range' = min-max estimates (default), 'fixed' = one price per item and garment. */
    pricingMode: text('pricing_mode').$type<'range' | 'fixed'>().notNull().default('range'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('org_settings_org_uq').on(t.organizationId)],
);

export const branches = pgTable(
  'branches',
  {
    id: pk(),
    organizationId: orgRef(),
    name: text('name').notNull(),
    address: text('address'),
    phone: text('phone'),
    isDefault: boolean('is_default').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    maxOrdersPerDay: integer('max_orders_per_day').default(10),
    ...timestamps(),
  },
  (t) => [index('branches_org_idx').on(t.organizationId)],
);

export const memberships = pgTable(
  'memberships',
  {
    id: pk(),
    organizationId: orgRef(),
    userId: text('user_id').notNull(),
    role: text('role').notNull().default('owner'),
    defaultBranchId: uuid('default_branch_id'),
    ...timestamps(),
  },
  (t) => [uniqueIndex('memberships_user_org_uq').on(t.userId, t.organizationId), index('memberships_user_idx').on(t.userId)],
);

export const orgCounters = pgTable(
  'org_counters',
  {
    id: pk(),
    organizationId: orgRef(),
    key: text('key').notNull(),
    period: text('period').notNull().default(''),
    value: integer('value').notNull().default(0),
  },
  (t) => [uniqueIndex('org_counters_uq').on(t.organizationId, t.key, t.period)],
);
