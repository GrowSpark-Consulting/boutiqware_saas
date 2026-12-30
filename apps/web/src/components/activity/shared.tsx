import { formatINR } from '@bw/domain';
import type { Tone } from '@/lib/theme';

export interface LogEntry {
  id: string;
  userId: string | null;
  userName: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  description: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
}
export interface Facet { value: string; count: number; label?: string }
export interface LogPage { data: LogEntry[]; total: number; page: number; pageSize: number; today: number; entityTypes: Facet[]; actions: Facet[]; users: Facet[] }

const ENTITY: Record<string, string> = {
  order: 'Order', order_draft: 'Order draft', garment: 'Garment', customer: 'Customer', size_profile: 'Size profile',
  size_template: 'Measurement template', size_field: 'Measurement field', invoice: 'Invoice', transaction: 'Banking entry',
  person: 'Staff', attendance: 'Attendance', leave: 'Leave', payroll: 'Payroll', payroll_config: 'Payroll settings',
  job: 'Work (job)', outsourcing: 'Outsourcing', vendor: 'Vendor', sourcing: 'Sourcing', category: 'Category', item: 'Sub-category',
  fabric: 'Fabric', inventory_item: 'Stock item', branch: 'Branch', settings: 'Shop settings', organization: 'Shop', account: 'Account',
  whatsapp_template: 'WhatsApp template', subscription: 'Subscription', workflow_stage: 'Workflow stage', workflow_template: 'Workflow template',
};
const ACTION: Record<string, string> = {
  CREATE: 'Created', UPDATE: 'Updated', DELETE: 'Deleted', CANCEL: 'Cancelled', DELIVER: 'Delivered', APPROVE: 'Approved', REJECT: 'Rejected',
  ASSIGN: 'Assigned', STAGE_COMPLETE: 'Stage completed', PAYMENT_ADD: 'Payment added', PAYMENT_EDIT: 'Payment edited', PAYMENT_DELETE: 'Payment deleted',
  PRICE_LOCK: 'Price locked', PRICE_UNLOCK: 'Price unlocked', ORDER_UNLOCKED: 'Order unlocked', ADD_GARMENT: 'Garment added', ADD_IMAGE: 'Photo added',
  DELETE_IMAGE: 'Photo removed', DUPLICATE: 'Duplicated', FINAL_BILL_GENERATED: 'Invoice generated', COLLECT_PAYMENT: 'Payment collected',
  CANCEL_INVOICE: 'Invoice cancelled', BLACKLIST: 'Blacklisted', UNBLACKLIST: 'Removed from blacklist', BULK_ATTENDANCE: 'Attendance marked',
  GENERATE_PAYROLL: 'Payroll generated', LOCK_PAYROLL: 'Payroll locked', UNLOCK_PAYROLL: 'Payroll unlocked', SALARY_PAYMENT: 'Salary paid',
  STOCK_MOVEMENT: 'Stock moved', DEACTIVATE: 'Turned off', ACTIVATE: 'Turned on', UPDATE_LEAVE_BALANCE: 'Leave balance changed',
  UPDATE_ORG: 'Shop updated', IMPERSONATE: 'Support sign-in',
};

const words = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());
export const entityLabel = (t: string) => ENTITY[t] ?? words(t);
export const actionLabel = (a: string) => ACTION[a] ?? words(a);

export function actionTone(a: string): Tone {
  if (/DELETE|CANCEL|REJECT|BLACKLIST$|DEACTIVATE/.test(a) && a !== 'UNBLACKLIST') return 'danger';
  if (/^CREATE|APPROVE|DELIVER|STAGE_COMPLETE|ACTIVATE|GENERATE|FINAL_BILL/.test(a)) return 'success';
  if (/PAYMENT|SALARY|COLLECT/.test(a)) return 'accent';
  if (/LOCK|IMPERSONATE/.test(a)) return 'warning';
  return 'secondary';
}

/** Page for a log entry's record: a detail page when one exists, else the list it lives in. */
export function entityHref(type: string, id: string | null): string | null {
  const byId: Record<string, string> = {
    order: '/app/orders/', customer: '/app/customers/', invoice: '/app/billing/invoices/', person: '/app/staff/', job: '/app/tasks/job/',
    fabric: '/app/products/fabrics/', category: '/app/products/categories/', item: '/app/products/items/',
  };
  const lists: Record<string, string> = {
    payroll: '/app/payroll', payroll_config: '/app/payroll', leave: '/app/leave', attendance: '/app/attendance', outsourcing: '/app/outsourcing',
    vendor: '/app/vendors', sourcing: '/app/sourcing', transaction: '/app/banking/overview', inventory_item: '/app/products', size_template: '/app/measurements',
    size_field: '/app/measurements', size_profile: '/app/measurements', settings: '/app/settings', branch: '/app/settings', whatsapp_template: '/app/settings',
    order_draft: '/app/orders', subscription: '/app/settings',
  };
  if (byId[type] && id && /^[0-9a-f-]{36}$/i.test(id)) return byId[type] + id;
  return lists[type] ?? null;
}

const NOISE = new Set(['id', 'organizationId', 'createdAt', 'updatedAt', 'createdBy', 'version']);
const fieldLabel = (k: string) => words(k.replace(/Paise$/, '').replace(/([a-z0-9])([A-Z])/g, '$1_$2'));

function fmt(k: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (/Paise$/.test(k) && (typeof v === 'number' || /^-?\d+$/.test(String(v)))) return formatINR(Number(v));
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) return d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  }
  if (Array.isArray(v)) {
    // Lists of rows (e.g. garments on a price lock): "Final price ₹1,000; …", ids left out.
    const parts = v.map((x) =>
      x && typeof x === 'object'
        ? Object.entries(x as Record<string, unknown>).filter(([kk]) => !/(^id|Id)$/.test(kk)).map(([kk, vv]) => `${fieldLabel(kk)} ${fmt(kk, vv)}`).join(', ')
        : fmt(k, x),
    );
    const s = parts.filter(Boolean).join('; ') || `${v.length} ${v.length === 1 ? 'item' : 'items'}`;
    return s.length > 160 ? `${s.slice(0, 157)}…` : s;
  }
  if (typeof v === 'object') {
    const s = Object.entries(v as Record<string, unknown>).filter(([kk]) => !/(^id|Id)$/.test(kk)).map(([kk, vv]) => `${fieldLabel(kk)}: ${fmt(kk, vv)}`).join(', ');
    return s.length > 160 ? `${s.slice(0, 157)}…` : s || '—';
  }
  const s = String(v);
  return s.length > 160 ? `${s.slice(0, 157)}…` : s;
}

/** Fields to show for an entry: what changed for an update, the saved values for a create, what was removed for a delete. */
export function changes(e: LogEntry): { field: string; before?: string; after?: string }[] {
  const b = (e.before && typeof e.before === 'object' ? e.before : {}) as Record<string, unknown>;
  const a = (e.after && typeof e.after === 'object' ? e.after : {}) as Record<string, unknown>;
  const both = !!e.before && !!e.after;
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => !NOISE.has(k));
  const out: { field: string; before?: string; after?: string }[] = [];
  for (const k of keys) {
    if (both) {
      if (!(k in a) || JSON.stringify(b[k]) === JSON.stringify(a[k])) continue;
      out.push({ field: fieldLabel(k), before: fmt(k, b[k]), after: fmt(k, a[k]) });
    } else if (e.after) {
      if (a[k] === null || a[k] === undefined || a[k] === '') continue;
      out.push({ field: fieldLabel(k), after: fmt(k, a[k]) });
    } else {
      if (b[k] === null || b[k] === undefined || b[k] === '') continue;
      out.push({ field: fieldLabel(k), before: fmt(k, b[k]) });
    }
  }
  return out.slice(0, 40);
}

/** "Chrome on Windows" from a user-agent string; null when unknown. */
export function device(ua: string | null): string | null {
  if (!ua) return null;
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /curl|node|undici|playwright/i.test(ua) ? 'Script' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iOS/.test(ua) ? 'iPhone / iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : null;
  return os ? `${browser} on ${os}` : browser;
}
