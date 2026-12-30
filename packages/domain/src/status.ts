/** Order status machine, ported from statusMachine.js and workflowSync.service.js. */

export const ORDER_STATUSES = [
  'draft',
  'confirmed',
  'in-progress',
  'cutting',
  'stitching',
  'trial',
  'finishing',
  'ready-to-delivery',
  'delivered',
  'cancelled',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Weights 0-9 in order; an order never moves backwards. */
export const ORDER_STATUS_WEIGHT: Record<OrderStatus, number> = {
  draft: 0,
  confirmed: 1,
  'in-progress': 2,
  cutting: 3,
  stitching: 4,
  trial: 5,
  finishing: 6,
  'ready-to-delivery': 7,
  delivered: 8,
  cancelled: 9,
};

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  draft: 'Draft',
  confirmed: 'Confirmed',
  'in-progress': 'In Progress',
  cutting: 'Cutting',
  stitching: 'Stitching',
  trial: 'Trial',
  finishing: 'Finishing',
  'ready-to-delivery': 'Ready to Deliver',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

/** Statuses where production is still running (KPI "In Production"). */
export const IN_PRODUCTION_STATUSES: OrderStatus[] = [
  'confirmed',
  'in-progress',
  'cutting',
  'stitching',
  'trial',
  'finishing',
];

export const OPEN_STATUSES: OrderStatus[] = [...IN_PRODUCTION_STATUSES, 'draft', 'ready-to-delivery'];

/** Apply a status reached by production only when it does not move the order backwards. */
export function shouldAdvanceOrderStatus(current: OrderStatus, next: OrderStatus): boolean {
  if (current === 'delivered' || current === 'cancelled') return false;
  if (next === 'delivered' || next === 'cancelled') return false;
  return ORDER_STATUS_WEIGHT[next] >= ORDER_STATUS_WEIGHT[current];
}

export function canCancelOrder(current: OrderStatus): boolean {
  return current !== 'delivered' && current !== 'cancelled';
}

export function canDeliverOrder(current: OrderStatus): boolean {
  return current !== 'delivered' && current !== 'cancelled' && current !== 'draft';
}

export const INVOICE_STATUSES = ['draft', 'issued', 'paid', 'cancelled'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

const INVOICE_TRANSITIONS: Record<InvoiceStatus, InvoiceStatus[]> = {
  draft: ['issued', 'cancelled'],
  issued: ['paid', 'cancelled'],
  paid: ['cancelled'],
  cancelled: [],
};

export function canTransitionInvoice(from: InvoiceStatus, to: InvoiceStatus): boolean {
  return from === to || INVOICE_TRANSITIONS[from].includes(to);
}
