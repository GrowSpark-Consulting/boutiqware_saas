/** WhatsApp message helpers shared by the API (template editor) and the worker (sending). */

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'Cash',
  upi: 'UPI',
  bank_transfer: 'Bank transfer',
  card: 'Card',
};

/** Fills {{placeholder}} slots. Unknown or empty values become an empty string. */
export function renderTemplate(body: string, vars: Record<string, string | number | null | undefined>): string {
  return body.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, key: string) => {
    const v = vars[key];
    return v === null || v === undefined ? '' : String(v);
  });
}

/** Placeholder names used in a template body, in order of first use. */
export function templatePlaceholders(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(/\{\{\s*(\w+)\s*\}\}/g)) if (!out.includes(m[1]!)) out.push(m[1]!);
  return out;
}

/**
 * Phone number in international form (+<country><number>), as live formats it for WhatsApp:
 * a 10-digit number gets the default country code, a number already starting with that code
 * or with + is kept. Returns null when it cannot be a valid number.
 */
export function toE164(phone: string | null | undefined, countryCode = '91'): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;
  if (trimmed.startsWith('+')) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  if (digits.length === 10) return `+${countryCode}${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `+${countryCode}${digits.slice(1)}`;
  if (digits.length === 10 + countryCode.length && digits.startsWith(countryCode)) return `+${digits}`;
  return null;
}

/** 'YYYY-MM-DD' to 'DD/MM/YYYY' (the en-IN date live uses in messages). */
export function formatDateIN(isoDate: string | null | undefined): string {
  if (!isoDate) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : isoDate;
}

/**
 * WhatsApp Click-to-Chat link (https://wa.me/<number>?text=<message>): opens the WhatsApp app
 * on phones and WhatsApp Web / Desktop on computers, with the chat and message ready to send.
 * Returns null when the phone number is missing or invalid, so the button can be disabled.
 */
export function whatsappChatUrl(phone: string | null | undefined, message?: string | null, countryCode = '91'): string | null {
  const e164 = toE164(phone, countryCode);
  if (!e164) return null;
  const text = message?.trim();
  return `https://wa.me/${e164.slice(1)}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

/** 'YYYY-MM-DD' (or ISO) to '20 Dec 2026', as in the live order share message. */
export function formatDateLong(isoDate: string | null | undefined): string {
  if (!isoDate) return 'Not specified';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!m) return 'Not specified';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${m[3]} ${months[Number(m[2]) - 1]} ${m[1]}`;
}

/** Order summary for the order page's WhatsApp Share button (live layout, the shop's own name). */
export function orderShareMessage(o: {
  shopName: string;
  orderCode: string;
  customerName: string;
  phone: string;
  amountPaid: string;
  deliveryDate: string | null;
  statusLabel: string;
  invoiceUrl?: string | null;
  orderCardUrl?: string | null;
}): string {
  const lines = [
    o.shopName,
    '',
    `Order ID: ${o.orderCode}`,
    `Customer: ${o.customerName || 'Customer'}`,
    `Phone: ${o.phone || 'N/A'}`,
    '',
    `Amount Paid: ${o.amountPaid}`,
    '',
    `Delivery Date: ${formatDateLong(o.deliveryDate)}`,
    '',
    `Status: ${o.statusLabel || 'Unknown'}`,
  ];
  if (o.invoiceUrl) lines.push('', 'Invoice:', o.invoiceUrl);
  if (o.orderCardUrl) lines.push('', 'Order Card:', o.orderCardUrl);
  lines.push('', `Thank you for choosing ${o.shopName}.`);
  return lines.join('\n');
}

/** WhatsApp text for sharing an invoice with the customer (click-to-chat). Amounts are already formatted. */
export function invoiceShareMessage(o: {
  shopName: string;
  invoiceNumber: string;
  orderCode: string;
  customerName: string;
  total: string;
  paid: string;
  due: string;
  dueDate?: string | null;
  invoiceUrl?: string | null;
}): string {
  const lines = [
    o.shopName,
    '',
    `Hello ${o.customerName || 'Customer'},`,
    `Here is your invoice ${o.invoiceNumber} for order ${o.orderCode}.`,
    '',
    `Total: ${o.total}`,
    `Paid: ${o.paid}`,
    `Balance due: ${o.due}`,
  ];
  if (o.dueDate) lines.push(`Due by: ${formatDateLong(o.dueDate)}`);
  if (o.invoiceUrl) lines.push('', 'View invoice:', o.invoiceUrl);
  lines.push('', `Thank you for choosing ${o.shopName}.`);
  return lines.join('\n');
}
