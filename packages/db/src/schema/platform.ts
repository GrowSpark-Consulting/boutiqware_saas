import { boolean, index, integer, jsonb, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { pk, timestamps, ts } from './_columns';
import { orgRef } from './identity';

export const notifications = pgTable(
  'notifications',
  {
    id: pk(),
    organizationId: orgRef(),
    userId: text('user_id'), // null = all admins of the shop
    type: text('type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    refType: text('ref_type'),
    refId: text('ref_id'),
    readAt: ts('read_at'),
    ...timestamps(),
  },
  (t) => [index('notifications_org_created_idx').on(t.organizationId, t.createdAt)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: pk(),
    organizationId: orgRef(),
    userId: text('user_id'),
    userName: text('user_name'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    description: text('description'),
    before: jsonb('before'),
    after: jsonb('after'),
    ip: text('ip'),
    userAgent: text('user_agent'),
    ...timestamps(),
  },
  (t) => [index('audit_logs_org_created_idx').on(t.organizationId, t.createdAt), index('audit_logs_entity_idx').on(t.entityType, t.entityId)],
);

export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: pk(),
    organizationId: orgRef(),
    type: text('type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    status: text('status').notNull().default('pending'), // pending | processing | done | failed
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    availableAt: ts('available_at').notNull().defaultNow(),
    processedAt: ts('processed_at'),
    ...timestamps(),
  },
  (t) => [index('outbox_status_available_idx').on(t.status, t.availableAt)],
);

export const files = pgTable('files', {
  id: pk(),
  organizationId: orgRef(),
  key: text('key').notNull(),
  mime: text('mime').notNull(),
  size: integer('size').notNull(),
  fileName: text('file_name'),
  entityType: text('entity_type'),
  entityId: text('entity_id'),
  ...timestamps(),
});

export const whatsappTemplates = pgTable(
  'whatsapp_templates',
  {
    id: pk(),
    organizationId: orgRef(),
    key: text('key').notNull(), // ORDER_CONFIRMED | PAYMENT_RECEIVED | READY_FOR_DELIVERY
    body: text('body').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    ...timestamps(),
  },
  (t) => [uniqueIndex('wa_templates_org_key_uq').on(t.organizationId, t.key)],
);

export const whatsappMessages = pgTable(
  'whatsapp_messages',
  {
    id: pk(),
    organizationId: orgRef(),
    templateKey: text('template_key').notNull(),
    to: text('to').notNull(),
    body: text('body').notNull(),
    status: text('status').notNull(), // sent | failed | skipped
    providerId: text('provider_id'),
    error: text('error'),
    refType: text('ref_type'),
    refId: text('ref_id'),
    ...timestamps(),
  },
  (t) => [index('wa_messages_org_created_idx').on(t.organizationId, t.createdAt)],
);

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: pk(),
    organizationId: orgRef(),
    plan: text('plan').notNull(),
    status: text('status').notNull(), // created | active | halted | cancelled
    razorpaySubscriptionId: text('razorpay_subscription_id'),
    razorpayPlanId: text('razorpay_plan_id'),
    currentPeriodEnd: ts('current_period_end'),
    ...timestamps(),
  },
  (t) => [index('subscriptions_org_idx').on(t.organizationId)],
);

/** Global (not tenant-scoped): limits per plan. */
export const planLimits = pgTable('plan_limits', {
  plan: text('plan').primaryKey(),
  label: text('label').notNull(),
  pricePaise: integer('price_paise').notNull().default(0),
  maxBranches: integer('max_branches').notNull(),
  maxStaff: integer('max_staff').notNull(),
  whatsappPerMonth: integer('whatsapp_per_month').notNull(),
  razorpayPlanId: text('razorpay_plan_id'),
  features: jsonb('features').$type<string[]>().notNull().default([]),
});
