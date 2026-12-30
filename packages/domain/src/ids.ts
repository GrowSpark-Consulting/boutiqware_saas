import { datePartsInTz, pad, DEFAULT_TZ } from './dates';

/**
 * Readable codes. Sequences come from org_counters inside the creating transaction;
 * these functions only format them so the visible format matches the live app.
 */

export const STAFF_TYPES = [
  'tailor',
  'cutting_master',
  'aari',
  'embroidery',
  'helper',
  'store_keeper',
  'staff',
] as const;
export type StaffType = (typeof STAFF_TYPES)[number];

export const STAFF_PREFIX: Record<StaffType, string> = {
  tailor: 'TLR',
  cutting_master: 'CM',
  aari: 'AAR',
  embroidery: 'EMB',
  helper: 'HLP',
  store_keeper: 'SK',
  staff: 'STF',
};

export const STAFF_TYPE_LABEL: Record<StaffType, string> = {
  tailor: 'Tailor',
  cutting_master: 'Cutting Master',
  aari: 'Aari Worker',
  embroidery: 'Embroidery Worker',
  helper: 'Helper',
  store_keeper: 'Store Keeper',
  staff: 'General Staff',
};

/** Counter keys and periods, used for org_counters rows. */
export const counterKeys = {
  customer: (now: Date, tz = DEFAULT_TZ) => ({ key: 'customer', period: String(datePartsInTz(now, tz).year) }),
  order: (now: Date, tz = DEFAULT_TZ) => {
    const p = datePartsInTz(now, tz);
    return { key: 'order', period: `${p.year}${pad(p.month, 2)}${pad(p.day, 2)}` };
  },
  garment: (now: Date, tz = DEFAULT_TZ) => {
    const p = datePartsInTz(now, tz);
    return { key: 'garment', period: `${p.year}${pad(p.month, 2)}${pad(p.day, 2)}` };
  },
  invoice: (now: Date, tz = DEFAULT_TZ) => ({ key: 'invoice', period: String(datePartsInTz(now, tz).year) }),
  staff: (type: StaffType, now: Date, tz = DEFAULT_TZ) => {
    const p = datePartsInTz(now, tz);
    return { key: `staff:${STAFF_PREFIX[type]}`, period: `${String(p.year).slice(-2)}${pad(p.month, 2)}` };
  },
};

/** CUST-2026-00582 */
export function formatCustomerCode(year: number | string, seq: number): string {
  return `CUST-${year}-${pad(seq, 5)}`;
}

/** 14122026-0001 (DDMMYYYY-NNNN, sequence per shop per day) */
export function formatOrderCode(now: Date, seq: number, tz = DEFAULT_TZ): string {
  const p = datePartsInTz(now, tz);
  return `${pad(p.day, 2)}${pad(p.month, 2)}${p.year}-${pad(seq, 4)}`;
}

/** GRM20261212-0001-1399 */
export function formatGarmentCode(now: Date, seq: number, rand4: number, tz = DEFAULT_TZ): string {
  const p = datePartsInTz(now, tz);
  return `GRM${p.year}${pad(p.month, 2)}${pad(p.day, 2)}-${pad(seq, 4)}-${pad(rand4 % 10000, 4)}`;
}

/** 28072026-9380.02 */
export function formatJobCode(orderCode: string, position: number): string {
  return `${orderCode}.${position < 100 ? pad(position, 2) : String(position)}`;
}

/** TLR26060005 */
export function formatStaffCode(type: StaffType, now: Date, seq: number, tz = DEFAULT_TZ): string {
  const p = datePartsInTz(now, tz);
  return `${STAFF_PREFIX[type]}${String(p.year).slice(-2)}${pad(p.month, 2)}${pad(seq, 4)}`;
}

/** INV-2026-0001 (live invoice.service.js) */
export function formatInvoiceNumber(year: number | string, seq: number): string {
  return `INV-${year}-${pad(seq, 4)}`;
}
