import { boolean, date, index, integer, jsonb, numeric, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdBy, deletedAt, money, pk, timestamps, ts } from './_columns';
import { branches, orgRef } from './identity';
import { customers, customerSizeProfiles } from './customers';
import { categories, fabrics, items, sizeTemplates } from './catalog';

export const orders = pgTable(
  'orders',
  {
    id: pk(),
    organizationId: orgRef(),
    branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    code: text('code').notNull(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    orderDate: ts('order_date').notNull().defaultNow(),
    deliveryDate: date('delivery_date', { mode: 'string' }),
    status: text('status').notNull().default('confirmed'),
    paymentStatus: text('payment_status').notNull().default('pending'),
    billNotes: text('bill_notes'),
    totalMinPaise: money('total_min_paise').notNull().default(0),
    totalMaxPaise: money('total_max_paise').notNull().default(0),
    finalAmountPaise: money('final_amount_paise'),
    totalPaidPaise: money('total_paid_paise').notNull().default(0),
    pricingLocked: boolean('pricing_locked').notNull().default(false),
    lockedAt: ts('locked_at'),
    lockedBy: text('locked_by'),
    lockReason: text('lock_reason'),
    pricingVersion: integer('pricing_version').notNull().default(0),
    isRush: boolean('is_rush').notNull().default(false),
    cancelReason: text('cancel_reason'),
    cancelledAt: ts('cancelled_at'),
    deliveredAt: ts('delivered_at'),
    publicToken: text('public_token').notNull(),
    createdBy: createdBy(),
    deletedAt: deletedAt(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('orders_org_code_uq').on(t.organizationId, t.code),
    uniqueIndex('orders_public_token_uq').on(t.publicToken),
    index('orders_org_status_delivery_idx').on(t.organizationId, t.status, t.deliveryDate),
    index('orders_customer_idx').on(t.customerId),
    index('orders_org_date_idx').on(t.organizationId, t.orderDate),
  ],
);

export const orderDrafts = pgTable('order_drafts', {
  id: pk(),
  organizationId: orgRef(),
  customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'set null' }),
  data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
  progressPercent: integer('progress_percent').notNull().default(0),
  lastEditedBy: text('last_edited_by'),
  createdBy: createdBy(),
  ...timestamps(),
});

export const garments = pgTable(
  'garments',
  {
    id: pk(),
    organizationId: orgRef(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    position: integer('position').notNull(),
    name: text('name').notNull(),
    categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'set null' }),
    itemId: uuid('item_id').references(() => items.id, { onDelete: 'set null' }),
    priority: text('priority').notNull().default('normal'),
    estimatedDelivery: date('estimated_delivery', { mode: 'string' }),
    measurementSource: text('measurement_source').notNull().default('none'),
    sizeProfileId: uuid('size_profile_id').references(() => customerSizeProfiles.id, { onDelete: 'set null' }),
    templateId: uuid('template_id').references(() => sizeTemplates.id, { onDelete: 'set null' }),
    measurements: jsonb('measurements').$type<Record<string, string | number>>(),
    fabricSource: text('fabric_source').notNull().default('customer'),
    fabricId: uuid('fabric_id').references(() => fabrics.id, { onDelete: 'set null' }),
    fabricMeters: numeric('fabric_meters', { mode: 'number' }),
    fabricPricePaise: money('fabric_price_paise'),
    fabricSufficiency: text('fabric_sufficiency'),
    fabricNotes: text('fabric_notes'),
    additionalInfo: text('additional_info'),
    priceMinPaise: money('price_min_paise').notNull().default(0),
    priceMaxPaise: money('price_max_paise').notNull().default(0),
    customMinPaise: money('custom_min_paise'),
    customMaxPaise: money('custom_max_paise'),
    additionalChargesPaise: money('additional_charges_paise'),
    quantity: numeric('quantity', { mode: 'number' }).notNull().default(1),
    discountType: text('discount_type').notNull().default('none'),
    discountValue: numeric('discount_value', { mode: 'number' }).notNull().default(0),
    totalMinPaise: money('total_min_paise').notNull().default(0),
    totalMaxPaise: money('total_max_paise').notNull().default(0),
    finalPricePaise: money('final_price_paise'),
    status: text('status').notNull().default('active'),
    createdBy: createdBy(),
    deletedAt: deletedAt(),
    ...timestamps(),
  },
  (t) => [uniqueIndex('garments_org_code_uq').on(t.organizationId, t.code), index('garments_order_idx').on(t.orderId)],
);

export const garmentImages = pgTable(
  'garment_images',
  {
    id: pk(),
    organizationId: orgRef(),
    garmentId: uuid('garment_id')
      .notNull()
      .references(() => garments.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(), // reference | customer | cloth
    key: text('key').notNull(),
    ...timestamps(),
  },
  (t) => [index('garment_images_garment_idx').on(t.garmentId)],
);

/** The planned workflow of a garment. */
export const garmentStages = pgTable(
  'garment_stages',
  {
    id: pk(),
    organizationId: orgRef(),
    garmentId: uuid('garment_id')
      .notNull()
      .references(() => garments.id, { onDelete: 'cascade' }),
    stageKey: text('stage_key').notNull(),
    position: integer('position').notNull(),
  },
  (t) => [uniqueIndex('garment_stages_pos_uq').on(t.garmentId, t.position)],
);

export const payments = pgTable(
  'payments',
  {
    id: pk(),
    organizationId: orgRef(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    invoiceId: uuid('invoice_id'),
    amountPaise: money('amount_paise').notNull(),
    type: text('type').notNull(), // advance | full | final_settlement
    method: text('method').notNull(), // cash | upi | bank_transfer | card
    referenceNumber: text('reference_number'),
    paidAt: ts('paid_at').notNull().defaultNow(),
    receivedBy: text('received_by'),
    receivedByName: text('received_by_name'),
    notes: text('notes'),
    balanceMinAfter: money('balance_min_after'),
    balanceMaxAfter: money('balance_max_after'),
    deletedAt: deletedAt(),
    ...timestamps(),
  },
  (t) => [index('payments_order_idx').on(t.orderId), index('payments_org_paid_idx').on(t.organizationId, t.paidAt)],
);
