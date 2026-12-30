import { date, index, jsonb, numeric, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdBy, money, pk, timestamps, ts } from './_columns';
import { orgRef } from './identity';
import { customers } from './customers';
import { orders, payments } from './orders';
import { people } from './people';

export const invoices = pgTable(
  'invoices',
  {
    id: pk(),
    organizationId: orgRef(),
    number: text('number').notNull(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    status: text('status').notNull().default('issued'), // draft | issued | paid | cancelled
    subtotalPaise: money('subtotal_paise').notNull().default(0),
    discountType: text('discount_type').notNull().default('none'),
    discountValue: numeric('discount_value', { mode: 'number' }).notNull().default(0),
    discountPaise: money('discount_paise').notNull().default(0),
    taxPercent: numeric('tax_percent', { mode: 'number' }).notNull().default(0),
    taxPaise: money('tax_paise').notNull().default(0),
    grandTotalPaise: money('grand_total_paise').notNull().default(0),
    paidPaise: money('paid_paise').notNull().default(0),
    duePaise: money('due_paise').notNull().default(0),
    dueDate: date('due_date', { mode: 'string' }),
    notes: text('notes'),
    snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull().default({}),
    publicToken: text('public_token').notNull(),
    issuedAt: ts('issued_at'),
    paidAt: ts('paid_at'),
    cancelledAt: ts('cancelled_at'),
    cancelReason: text('cancel_reason'),
    createdBy: createdBy(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('invoices_org_number_uq').on(t.organizationId, t.number),
    uniqueIndex('invoices_public_token_uq').on(t.publicToken),
    index('invoices_order_idx').on(t.orderId),
  ],
);

export const invoiceItems = pgTable('invoice_items', {
  id: pk(),
  organizationId: orgRef(),
  invoiceId: uuid('invoice_id')
    .notNull()
    .references(() => invoices.id, { onDelete: 'cascade' }),
  garmentId: uuid('garment_id'),
  description: text('description').notNull(),
  qty: numeric('qty', { mode: 'number' }).notNull().default(1),
  unitPricePaise: money('unit_price_paise').notNull(),
  amountPaise: money('amount_paise').notNull(),
});

export const invoicePayments = pgTable('invoice_payments', {
  id: pk(),
  organizationId: orgRef(),
  invoiceId: uuid('invoice_id')
    .notNull()
    .references(() => invoices.id, { onDelete: 'cascade' }),
  paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'set null' }),
  amountPaise: money('amount_paise').notNull(),
  method: text('method').notNull(),
  paidAt: ts('paid_at').notNull().defaultNow(),
  ...timestamps(),
});

/** Banking ledger. Customer payments and salary payments post here automatically. */
export const transactions = pgTable(
  'transactions',
  {
    id: pk(),
    organizationId: orgRef(),
    type: text('type').notNull(), // income | expense
    category: text('category').notNull(),
    customCategory: text('custom_category'), // name typed for other-income / other-expense
    amountPaise: money('amount_paise').notNull(),
    method: text('method').notNull(),
    account: text('account').notNull().default('hand-cash'),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
    customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'set null' }),
    personId: uuid('person_id').references(() => people.id, { onDelete: 'set null' }),
    paymentId: uuid('payment_id'),
    salaryPaymentId: uuid('salary_payment_id'),
    referenceNumber: text('reference_number'),
    occurredAt: ts('occurred_at').notNull().defaultNow(),
    description: text('description'),
    createdBy: createdBy(),
    ...timestamps(),
  },
  (t) => [index('transactions_org_date_idx').on(t.organizationId, t.occurredAt), index('transactions_payment_idx').on(t.paymentId)],
);
