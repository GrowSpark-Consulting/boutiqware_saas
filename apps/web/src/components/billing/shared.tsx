'use client';

import { useQueryClient } from '@tanstack/react-query';
import { formatINR, invoiceShareMessage, whatsappChatUrl } from '@bw/domain';
import { TONES, type Tone } from '@/lib/theme';

export type InvoiceStatus = 'draft' | 'issued' | 'paid' | 'cancelled';
export type PayState = 'paid' | 'partial' | 'pending' | 'overdue';

export interface InvoiceRow {
  id: string;
  number: string;
  status: InvoiceStatus;
  grandTotalPaise: number;
  paidPaise: number;
  duePaise: number;
  dueDate: string | null;
  createdAt: string;
  issuedAt: string | null;
  publicToken: string | null;
  overdue: boolean;
  orderId: string;
  orderCode: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerWhatsapp: string | null;
}

export interface InvoicePayment { id: string; amountPaise: number; method: string; type: string; paidAt: string; referenceNumber: string | null }
export interface InvoiceItem { id: string; description: string; qty: number; unitPricePaise: number; amountPaise: number }

export interface InvoiceDetail extends InvoiceRow {
  subtotalPaise: number;
  discountType: 'none' | 'flat' | 'percentage';
  discountValue: number | string;
  discountPaise: number;
  taxPercent: number | string;
  taxPaise: number;
  notes: string | null;
  paidAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  orderStatus: string;
  orderDate: string | null;
  deliveryDate: string | null;
  customerCode: string | null;
  snapshot: {
    costs?: { materialCostPaise: number; labourCostPaise: number; outsourcingCostPaise: number };
    estimatedProfitPaise?: number;
  } | null;
  items: InvoiceItem[];
  payments: InvoicePayment[];
}

export interface BillingStats {
  totalSalesPaise: number;
  outstandingPaise: number;
  settledPaise: number;
  overduePaise: number;
  invoices: number;
  paid: number;
  issued: number;
  draft: number;
  cancelled: number;
  unpaid: number;
  overdue: number;
  todayCollectionPaise: number;
  cashPaise: number;
  upiPaise: number;
  bankTransferPaise: number;
  cardPaise: number;
  readyToBill: number;
}

export interface BillableOrder {
  id: string;
  code: string;
  status: string;
  deliveryDate: string | null;
  isRush: boolean;
  pricingLocked: boolean;
  totalMinPaise: number;
  totalMaxPaise: number;
  totalPaidPaise: number;
  customerName: string;
  customerPhone: string;
  garments: number;
}

export interface Paged<T> { data: T[]; total: number; page: number; pageSize: number }

export const DOC_STATUS: Record<InvoiceStatus, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'ink' },
  issued: { label: 'Issued', tone: 'secondary' },
  paid: { label: 'Paid', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
};

export const PAY_STATE: Record<PayState, { label: string; tone: Tone }> = {
  paid: { label: 'Paid', tone: 'success' },
  partial: { label: 'Part paid', tone: 'warning' },
  pending: { label: 'Unpaid', tone: 'ink' },
  overdue: { label: 'Overdue', tone: 'danger' },
};

/** Payment state of an invoice; null for a cancelled one. */
export function payState(i: Pick<InvoiceRow, 'status' | 'paidPaise' | 'duePaise' | 'overdue'>): PayState | null {
  if (i.status === 'cancelled') return null;
  if (Number(i.duePaise) === 0) return 'paid';
  if (i.overdue) return 'overdue';
  return Number(i.paidPaise) > 0 ? 'partial' : 'pending';
}

export function Pill({ tone, children, testid }: { tone: Tone; children: React.ReactNode; testid?: string }) {
  const t = TONES[tone];
  return (
    <span data-testid={testid} className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-bold"
      style={{ background: t.bg, borderColor: t.border, color: t.text }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: t.dot }} aria-hidden />
      {children}
    </span>
  );
}

export function DocBadge({ status }: { status: InvoiceStatus }) {
  const s = DOC_STATUS[status] ?? DOC_STATUS.issued;
  return <Pill tone={s.tone} testid="doc-status">{s.label}</Pill>;
}

export function PayBadge({ inv }: { inv: Pick<InvoiceRow, 'status' | 'paidPaise' | 'duePaise' | 'overdue'> }) {
  const st = payState(inv);
  if (!st) return null;
  return <Pill tone={PAY_STATE[st].tone} testid="pay-status">{PAY_STATE[st].label}</Pill>;
}

/** Click-to-chat link that sends the customer the invoice and its public link. */
export function invoiceWhatsappUrl(
  inv: Pick<InvoiceRow, 'number' | 'orderCode' | 'customerName' | 'customerPhone' | 'customerWhatsapp' | 'grandTotalPaise' | 'paidPaise' | 'duePaise' | 'dueDate' | 'publicToken' | 'status'>,
  shopName: string,
): string | null {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const msg = invoiceShareMessage({
    shopName,
    invoiceNumber: inv.number,
    orderCode: inv.orderCode,
    customerName: inv.customerName,
    total: formatINR(inv.grandTotalPaise),
    paid: formatINR(inv.paidPaise),
    due: formatINR(inv.duePaise),
    dueDate: Number(inv.duePaise) > 0 ? inv.dueDate : null,
    invoiceUrl: inv.publicToken ? `${origin}/invoice/${inv.publicToken}` : null,
  });
  return whatsappChatUrl(inv.customerWhatsapp || inv.customerPhone, msg);
}

export function useRefreshBilling() {
  const qc = useQueryClient();
  return () =>
    Promise.all(
      ['invoices', 'billing', 'orders', 'order', 'transactions', 'banking', 'dashboard', 'customers'].map((k) => qc.invalidateQueries({ queryKey: [k] })),
    );
}
