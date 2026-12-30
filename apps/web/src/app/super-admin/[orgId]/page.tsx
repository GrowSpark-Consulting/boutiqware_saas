'use client';

import { ORDER_STATUSES, type OrderStatus } from '@bw/domain';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeft, CreditCard, Edit3, Loader2, Save, Search, ShoppingBag, UserCog } from 'lucide-react';
import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { get, patch } from '@/lib/api';
import { dateShort, dateTime, inrExact, inrExactRange, ORDER_STATUS_BG, PAYMENT_BADGE, statusLabel } from '@/lib/format';
import { errorMessage, useDebounced } from '@/lib/hooks';
import { useMe } from '@/lib/queries';
import { btnPrimary, btnSecondary, card, inp, lbl, selectCls } from '@/lib/styles';
import { FieldError } from '@/components/ui/field-error';
import { Modal } from '@/components/ui/modal';
import { Pagination } from '@/components/ui/pagination';
import { ORG_PLAN_BADGE, ORG_STATUS_BADGE, ORG_STATUS_LABEL, PLAN_LABEL, SuperAdminShell } from '@/components/super-admin/shell';

interface PlanRow {
  plan: string;
  label: string;
  pricePaise: number;
  maxBranches: number;
  maxStaff: number;
  whatsappPerMonth: number;
}

interface AdminOrgDetail {
  id: string;
  name: string;
  slug: string;
  plan: string;
  status: string;
  trialEndsAt: string | null;
  onboardingDone: boolean;
  businessType: string | null;
  ownerUserId: string;
  ownerAccountName: string | null;
  ownerEmail: string | null;
  ownerEmailVerified: boolean | null;
  ownerName: string | null;
  phone: string | null;
  contactEmail: string | null;
  address: string | null;
  gstin: string | null;
  timezone: string | null;
  currency: string | null;
  pricingMode: 'range' | 'fixed' | null;
  invoicePrefix: string | null;
  invoiceTaxPercent: number;
  customers: number;
  orders: number;
  totalOrdersTaken: number;
  staff: number;
  branches: number;
  lastActivityAt: string | null;
  createdAt: string;
  trial: { orderLimit: number; ordersUsed: number; ordersLeft: number; ended: boolean } | null;
  subscription: {
    id: string;
    plan: string;
    status: string;
    razorpaySubscriptionId: string | null;
    currentPeriodEnd: string | null;
    createdAt: string;
  } | null;
  plans: PlanRow[];
}

interface AdminOrderRow {
  id: string;
  code: string;
  status: OrderStatus;
  paymentStatus: string;
  orderDate: string;
  deliveryDate: string | null;
  totalMinPaise: number;
  totalMaxPaise: number;
  finalAmountPaise: number | null;
  totalPaidPaise: number;
  pricingLocked: boolean;
  isRush: boolean;
  cancelReason: string | null;
  cancelledAt: string | null;
  deliveredAt: string | null;
  updatedAt: string;
  customerName: string;
  customerPhone: string | null;
  garmentCount: number;
}

type TabKey = 'subscription' | 'profile' | 'orders';

function SubscriptionTab({ org }: { org: AdminOrgDetail }) {
  const qc = useQueryClient();
  const [plan, setPlan] = useState(org.plan);
  const [status, setStatus] = useState(org.status);
  const [trialEndsAt, setTrialEndsAt] = useState(org.trialEndsAt ? org.trialEndsAt.slice(0, 10) : '');

  useEffect(() => {
    setPlan(org.plan);
    setStatus(org.status);
    setTrialEndsAt(org.trialEndsAt ? org.trialEndsAt.slice(0, 10) : '');
  }, [org.plan, org.status, org.trialEndsAt]);

  const save = useMutation({
    mutationFn: () =>
      patch(`/admin/orgs/${org.id}`, {
        plan,
        status,
        trialEndsAt: trialEndsAt ? new Date(`${trialEndsAt}T23:59:59Z`).toISOString() : null,
      }),
    onSuccess: () => {
      toast.success('Subscription updated');
      void qc.invalidateQueries({ queryKey: ['super-admin'] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const selectedPlan = org.plans.find((p) => p.plan === plan);
  const dirty = plan !== org.plan || status !== org.status || trialEndsAt !== (org.trialEndsAt ? org.trialEndsAt.slice(0, 10) : '');

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className={`${card} p-5 sm:p-6 lg:col-span-2 space-y-5`}>
        <div>
          <h2 className="text-base font-bold text-ink-900">Subscription & access</h2>
          <p className="text-xs text-ink-500 mt-0.5">Changes take effect immediately and are logged in this shop&apos;s activity log.</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="sa-plan" className={lbl}>Plan</label>
            <select id="sa-plan" value={plan} onChange={(e) => setPlan(e.target.value)} className={inp}>
              <option value="trial">Free Trial (50 orders)</option>
              <option value="starter">Starter</option>
              <option value="growth">Growth</option>
              <option value="pro">Pro</option>
            </select>
          </div>
          <div>
            <label htmlFor="sa-status" className={lbl}>Account status</label>
            <select id="sa-status" value={status} onChange={(e) => setStatus(e.target.value)} className={inp}>
              <option value="active">Active (full access)</option>
              <option value="past_due">Past due (view-only until renewed)</option>
              <option value="suspended">Suspended (blocked from login)</option>
            </select>
          </div>
        </div>

        {selectedPlan && (
          <div className="rounded-xl border border-ink-200 bg-ink-50 p-3.5 text-xs text-ink-700 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <p className="text-ink-500">Monthly price</p>
              <p className="font-bold text-ink-900 mt-0.5">{selectedPlan.pricePaise ? inrExact(selectedPlan.pricePaise) : 'Free'}</p>
            </div>
            <div>
              <p className="text-ink-500">Branches</p>
              <p className="font-bold text-ink-900 mt-0.5">{selectedPlan.maxBranches}</p>
            </div>
            <div>
              <p className="text-ink-500">Staff</p>
              <p className="font-bold text-ink-900 mt-0.5">{selectedPlan.maxStaff}</p>
            </div>
            <div>
              <p className="text-ink-500">WhatsApp / mo</p>
              <p className="font-bold text-ink-900 mt-0.5">{selectedPlan.whatsappPerMonth}</p>
            </div>
          </div>
        )}

        <div>
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="sa-trial-end" className={lbl}>Legacy trial end date (optional)</label>
            {trialEndsAt && (
              <button type="button" onClick={() => setTrialEndsAt('')} className="text-xs font-semibold text-primary-600 hover:underline mb-1">
                Clear date
              </button>
            )}
          </div>
          <input id="sa-trial-end" type="date" value={trialEndsAt} onChange={(e) => setTrialEndsAt(e.target.value)} className={inp} />
          <p className="text-xs text-ink-500 mt-1">Free trials are currently limited by order count (50 orders). This date is kept for reference only.</p>
        </div>

        <div className="flex items-center justify-end gap-3 pt-2 border-t border-ink-100">
          <button type="button" onClick={() => save.mutate()} disabled={!dirty || save.isPending} className={btnPrimary}>
            {save.isPending ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            Save subscription
          </button>
        </div>
      </div>

      <div className="space-y-4">
        <div className={`${card} p-5 space-y-3`}>
          <h3 className="text-sm font-bold text-ink-900">Trial order usage</h3>
          {org.trial ? (
            <>
              <div className="flex items-baseline justify-between text-sm">
                <span className="font-bold text-ink-900 tabular-nums">{org.trial.ordersUsed} / {org.trial.orderLimit}</span>
                <span className={org.trial.ended ? 'text-xs font-semibold text-danger-600' : 'text-xs text-ink-500'}>
                  {org.trial.ended ? 'Limit reached' : `${org.trial.ordersLeft} left`}
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-ink-100 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${org.trial.ended ? 'bg-danger-500' : org.trial.ordersLeft <= 10 ? 'bg-warning-500' : 'bg-accent-500'}`}
                  style={{ width: `${Math.min(100, (org.trial.ordersUsed / org.trial.orderLimit) * 100)}%` }}
                />
              </div>
              <p className="text-xs text-ink-500">Every non-draft order counts, including cancelled and deleted ones.</p>
            </>
          ) : (
            <p className="text-xs text-ink-600">
              On <span className="font-semibold">{PLAN_LABEL[org.plan] ?? org.plan}</span> plan. Total orders taken: <span className="font-semibold tabular-nums">{org.totalOrdersTaken}</span>.
            </p>
          )}
        </div>

        <div className={`${card} p-5 space-y-2 text-xs`}>
          <h3 className="text-sm font-bold text-ink-900">Latest Razorpay subscription</h3>
          {org.subscription ? (
            <dl className="space-y-1.5 text-ink-700">
              <div className="flex justify-between gap-2"><dt className="text-ink-500">Plan</dt><dd className="font-semibold capitalize">{org.subscription.plan}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-ink-500">Status</dt><dd className="font-semibold capitalize">{org.subscription.status}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-ink-500">Period end</dt><dd>{org.subscription.currentPeriodEnd ? dateShort(org.subscription.currentPeriodEnd) : '—'}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-ink-500">ID</dt><dd className="truncate font-mono text-[11px]">{org.subscription.razorpaySubscriptionId || '—'}</dd></div>
            </dl>
          ) : (
            <p className="text-ink-500">No Razorpay subscription on file yet.</p>
          )}
        </div>
      </div>
    </div>
  );
}

function ProfileTab({ org }: { org: AdminOrgDetail }) {
  const qc = useQueryClient();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [form, setForm] = useState({
    shopName: org.name ?? '',
    businessType: org.businessType ?? '',
    ownerAccountName: org.ownerAccountName ?? '',
    ownerEmail: org.ownerEmail ?? '',
    ownerName: org.ownerName ?? '',
    phone: org.phone ?? '',
    email: org.contactEmail ?? '',
    address: org.address ?? '',
    gstin: org.gstin ?? '',
    timezone: org.timezone ?? 'Asia/Kolkata',
    currency: org.currency ?? 'INR',
    pricingMode: (org.pricingMode ?? 'range') as 'range' | 'fixed',
    invoicePrefix: org.invoicePrefix ?? 'INV',
    invoiceTaxPercent: String(org.invoiceTaxPercent ?? 0),
  });

  useEffect(() => {
    setForm({
      shopName: org.name ?? '',
      businessType: org.businessType ?? '',
      ownerAccountName: org.ownerAccountName ?? '',
      ownerEmail: org.ownerEmail ?? '',
      ownerName: org.ownerName ?? '',
      phone: org.phone ?? '',
      email: org.contactEmail ?? '',
      address: org.address ?? '',
      gstin: org.gstin ?? '',
      timezone: org.timezone ?? 'Asia/Kolkata',
      currency: org.currency ?? 'INR',
      pricingMode: (org.pricingMode ?? 'range') as 'range' | 'fixed',
      invoicePrefix: org.invoicePrefix ?? 'INV',
      invoiceTaxPercent: String(org.invoiceTaxPercent ?? 0),
    });
    setErrors({});
  }, [org]);

  const setField = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => {
    setForm((prev) => ({ ...prev, [k]: v }));
    setErrors((prev) => {
      if (!prev[k]) return prev;
      const next = { ...prev };
      delete next[k];
      return next;
    });
  };

  const save = useMutation({
    mutationFn: () =>
      patch(`/admin/orgs/${org.id}/profile`, {
        shopName: form.shopName.trim(),
        businessType: form.businessType.trim() || null,
        ownerAccountName: form.ownerAccountName.trim(),
        ownerEmail: form.ownerEmail.trim(),
        ownerName: form.ownerName.trim() || null,
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        address: form.address.trim() || null,
        gstin: form.gstin.trim() || null,
        timezone: form.timezone.trim(),
        currency: form.currency.trim().toUpperCase(),
        pricingMode: form.pricingMode,
        invoicePrefix: form.invoicePrefix.trim().toUpperCase(),
        invoiceTaxPercent: Number(form.invoiceTaxPercent),
      }),
    onSuccess: () => {
      toast.success('Account profile updated');
      void qc.invalidateQueries({ queryKey: ['super-admin'] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (form.shopName.trim().length < 2) nextErrors.shopName = 'Shop name must be at least 2 characters.';
    if (form.ownerAccountName.trim().length < 2) nextErrors.ownerAccountName = 'Owner account name must be at least 2 characters.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.ownerEmail.trim())) nextErrors.ownerEmail = 'Enter a valid login email.';
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) nextErrors.email = 'Enter a valid contact email.';
    const tax = Number(form.invoiceTaxPercent);
    if (Number.isNaN(tax) || tax < 0 || tax > 100) nextErrors.invoiceTaxPercent = 'Tax must be between 0 and 100.';
    if (!form.invoicePrefix.trim()) nextErrors.invoicePrefix = 'Invoice prefix is required.';
    if (Object.keys(nextErrors).length) {
      setErrors(nextErrors);
      return;
    }
    save.mutate();
  };

  return (
    <form onSubmit={onSubmit} className={`${card} p-5 sm:p-6 space-y-6`}>
      <div>
        <h2 className="text-base font-bold text-ink-900">Account profile details</h2>
        <p className="text-xs text-ink-500 mt-0.5">Edit shop identity, owner login details, and billing defaults. All changes are logged.</p>
      </div>

      <section className="space-y-4">
        <h3 className="text-xs font-bold uppercase tracking-wider text-ink-500 border-b border-ink-100 pb-1.5">Owner login account</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="pf-owner-acct" className={lbl}>Account name *</label>
            <input id="pf-owner-acct" value={form.ownerAccountName} onChange={(e) => setField('ownerAccountName', e.target.value)} className={inp} />
            <FieldError msg={errors.ownerAccountName} />
          </div>
          <div>
            <label htmlFor="pf-owner-email" className={lbl}>Login email *</label>
            <input id="pf-owner-email" type="email" value={form.ownerEmail} onChange={(e) => setField('ownerEmail', e.target.value)} className={inp} />
            <FieldError msg={errors.ownerEmail} />
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <h3 className="text-xs font-bold uppercase tracking-wider text-ink-500 border-b border-ink-100 pb-1.5">Shop details</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="pf-shop-name" className={lbl}>Shop name *</label>
            <input id="pf-shop-name" value={form.shopName} onChange={(e) => setField('shopName', e.target.value)} className={inp} />
            <FieldError msg={errors.shopName} />
          </div>
          <div>
            <label htmlFor="pf-owner-name" className={lbl}>Display owner name</label>
            <input id="pf-owner-name" value={form.ownerName} onChange={(e) => setField('ownerName', e.target.value)} className={inp} />
          </div>
          <div>
            <label htmlFor="pf-btype" className={lbl}>Business type</label>
            <input id="pf-btype" value={form.businessType} onChange={(e) => setField('businessType', e.target.value)} placeholder="e.g. boutique, menswear, tailoring" className={inp} />
          </div>
          <div>
            <label htmlFor="pf-phone" className={lbl}>Shop phone</label>
            <input id="pf-phone" value={form.phone} onChange={(e) => setField('phone', e.target.value)} className={inp} />
          </div>
          <div>
            <label htmlFor="pf-email" className={lbl}>Contact email</label>
            <input id="pf-email" type="email" value={form.email} onChange={(e) => setField('email', e.target.value)} className={inp} />
            <FieldError msg={errors.email} />
          </div>
          <div>
            <label htmlFor="pf-gstin" className={lbl}>GSTIN</label>
            <input id="pf-gstin" value={form.gstin} onChange={(e) => setField('gstin', e.target.value)} className={inp} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="pf-address" className={lbl}>Address</label>
            <textarea id="pf-address" rows={2} value={form.address} onChange={(e) => setField('address', e.target.value)} className={inp} />
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <h3 className="text-xs font-bold uppercase tracking-wider text-ink-500 border-b border-ink-100 pb-1.5">Locale & billing defaults</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label htmlFor="pf-pricing" className={lbl}>Order pricing mode</label>
            <select id="pf-pricing" value={form.pricingMode} onChange={(e) => setField('pricingMode', e.target.value as 'range' | 'fixed')} className={inp}>
              <option value="range">Price range (min–max)</option>
              <option value="fixed">Fixed price</option>
            </select>
          </div>
          <div>
            <label htmlFor="pf-prefix" className={lbl}>Invoice prefix *</label>
            <input id="pf-prefix" maxLength={10} value={form.invoicePrefix} onChange={(e) => setField('invoicePrefix', e.target.value)} className={inp} />
            <FieldError msg={errors.invoicePrefix} />
          </div>
          <div>
            <label htmlFor="pf-tax" className={lbl}>Default tax (%)</label>
            <input id="pf-tax" type="number" step="0.01" min="0" max="100" value={form.invoiceTaxPercent} onChange={(e) => setField('invoiceTaxPercent', e.target.value)} className={inp} />
            <FieldError msg={errors.invoiceTaxPercent} />
          </div>
          <div>
            <label htmlFor="pf-currency" className={lbl}>Currency</label>
            <input id="pf-currency" maxLength={8} value={form.currency} onChange={(e) => setField('currency', e.target.value)} className={inp} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="pf-tz" className={lbl}>Timezone</label>
            <input id="pf-tz" value={form.timezone} onChange={(e) => setField('timezone', e.target.value)} placeholder="Asia/Kolkata" className={inp} />
          </div>
        </div>
      </section>

      <div className="flex items-center justify-end gap-3 pt-2 border-t border-ink-100">
        <button type="submit" disabled={save.isPending} className={btnPrimary}>
          {save.isPending ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
          Save profile
        </button>
      </div>
    </form>
  );
}

function OrdersTab({ orgId }: { orgId: string }) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const debounced = useDebounced(search, 350);

  const [editing, setEditing] = useState<AdminOrderRow | null>(null);
  const [nextStatus, setNextStatus] = useState<OrderStatus>('confirmed');
  const [reason, setReason] = useState('');

  const q = useQuery({
    queryKey: ['super-admin', 'org-orders', orgId, { search: debounced, status: statusFilter, page }],
    queryFn: () =>
      get<{ data: AdminOrderRow[]; total: number; page: number; pageSize: number }>(`/admin/orgs/${orgId}/orders`, {
        search: debounced || undefined,
        status: statusFilter !== 'all' ? statusFilter : undefined,
        page,
        pageSize: 20,
      }),
  });

  const updateStatus = useMutation({
    mutationFn: () =>
      patch(`/admin/orgs/${orgId}/orders/${editing!.id}/status`, {
        status: nextStatus,
        reason: reason.trim() || undefined,
      }),
    onSuccess: () => {
      toast.success(`Order #${editing!.code} updated to ${statusLabel(nextStatus)}`);
      setEditing(null);
      setReason('');
      void qc.invalidateQueries({ queryKey: ['super-admin', 'org-orders', orgId] });
      void qc.invalidateQueries({ queryKey: ['super-admin', 'org', orgId] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const openModal = (order: AdminOrderRow) => {
    setEditing(order);
    setNextStatus(order.status);
    setReason('');
  };

  const rows = q.data?.data ?? [];

  return (
    <div className="space-y-4">
      <div className={`${card} p-4 flex flex-col sm:flex-row gap-3`}>
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-400 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search order code, customer name or phone…"
            className={`${inp} pl-9`}
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className={selectCls}
          aria-label="Filter orders by status"
        >
          <option value="all">All statuses</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>{statusLabel(s)}</option>
          ))}
        </select>
      </div>

      <div className={`${card} overflow-hidden`}>
        {q.isLoading ? (
          <div className="flex items-center justify-center py-16 text-ink-500">
            <Loader2 className="animate-spin mr-2" size={18} /> Loading orders…
          </div>
        ) : q.isError ? (
          <div className="p-6 text-sm font-semibold text-danger-700 bg-danger-50">Could not load orders. Please try again.</div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center text-sm text-ink-500">No orders found.</div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-ink-50 border-b border-ink-200 text-xs font-semibold text-ink-600 uppercase tracking-wide">
                  <tr>
                    <th className="text-left px-4 py-3">Order</th>
                    <th className="text-left px-4 py-3">Customer</th>
                    <th className="text-left px-4 py-3">Delivery</th>
                    <th className="text-right px-4 py-3">Total</th>
                    <th className="text-left px-4 py-3">Payment</th>
                    <th className="text-left px-4 py-3">Status</th>
                    <th className="text-right px-4 py-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100">
                  {rows.map((o) => {
                    const pay = PAYMENT_BADGE[o.paymentStatus] ?? { label: o.paymentStatus, cls: 'bg-ink-100 text-ink-700' };
                    const total = o.finalAmountPaise !== null ? inrExact(o.finalAmountPaise) : inrExactRange(o.totalMinPaise, o.totalMaxPaise);
                    return (
                      <tr key={o.id} className="hover:bg-ink-50/70 transition-colors">
                        <td className="px-4 py-3">
                          <div className="font-mono font-semibold text-ink-900">#{o.code}</div>
                          <div className="text-xs text-ink-500">{o.garmentCount} garment(s) · {dateShort(o.orderDate)}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-ink-800 font-medium">{o.customerName}</div>
                          <div className="text-xs text-ink-500">{o.customerPhone || '—'}</div>
                        </td>
                        <td className="px-4 py-3 text-ink-700 whitespace-nowrap">{o.deliveryDate ? dateShort(o.deliveryDate) : '—'}</td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          <div className="font-semibold text-ink-900">{total}</div>
                          <div className="text-xs text-ink-500">Paid {inrExact(o.totalPaidPaise)}</div>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${pay.cls}`}>{pay.label}</span>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${ORDER_STATUS_BG[o.status] ?? 'bg-ink-100 text-ink-700'}`}>
                            {statusLabel(o.status)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => openModal(o)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-primary-50 hover:bg-primary-100 text-primary-700 px-3 py-1.5 text-xs font-semibold transition"
                          >
                            <Edit3 size={13} /> Edit status
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="md:hidden divide-y divide-ink-100">
              {rows.map((o) => {
                const total = o.finalAmountPaise !== null ? inrExact(o.finalAmountPaise) : inrExactRange(o.totalMinPaise, o.totalMaxPaise);
                return (
                  <div key={o.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono font-semibold text-ink-900 text-sm">#{o.code}</p>
                        <p className="text-xs text-ink-600">{o.customerName} · {total}</p>
                      </div>
                      <span className={`shrink-0 inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${ORDER_STATUS_BG[o.status] ?? 'bg-ink-100 text-ink-700'}`}>
                        {statusLabel(o.status)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-ink-500">
                      <span>Due {o.deliveryDate ? dateShort(o.deliveryDate) : '—'}</span>
                      <button
                        type="button"
                        onClick={() => openModal(o)}
                        className="inline-flex items-center gap-1 rounded-lg bg-primary-50 hover:bg-primary-100 text-primary-700 px-2.5 py-1 text-xs font-semibold"
                      >
                        <Edit3 size={12} /> Edit status
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {q.data && (
              <Pagination page={q.data.page} pageSize={q.data.pageSize} total={q.data.total} noun="orders" onPage={setPage} />
            )}
          </>
        )}
      </div>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing ? `Edit status · Order #${editing.code}` : 'Edit status'}
        tone={nextStatus === 'cancelled' ? 'danger' : 'default'}
      >
        {editing && (
          <div className="p-5 space-y-4">
            <div className="rounded-lg bg-ink-50 border border-ink-200 px-3.5 py-2.5 text-xs text-ink-700 flex items-center justify-between gap-2">
              <span>Customer: <strong className="text-ink-900">{editing.customerName}</strong></span>
              <span className={`inline-flex rounded-full px-2 py-0.5 font-semibold ${ORDER_STATUS_BG[editing.status] ?? 'bg-ink-100 text-ink-700'}`}>
                Now: {statusLabel(editing.status)}
              </span>
            </div>

            <div>
              <label htmlFor="sa-order-status" className={lbl}>New status</label>
              <select
                id="sa-order-status"
                value={nextStatus}
                onChange={(e) => setNextStatus(e.target.value as OrderStatus)}
                className={inp}
              >
                {ORDER_STATUSES.map((s) => (
                  <option key={s} value={s}>{statusLabel(s)}</option>
                ))}
              </select>
            </div>

            {(nextStatus === 'cancelled' || editing.status === 'delivered' || editing.status === 'cancelled') && nextStatus !== editing.status && (
              <div className="rounded-lg border border-warning-200 bg-warning-50 p-3 flex items-start gap-2 text-xs text-warning-800">
                <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                <span>
                  This overrides the normal order workflow and will be pushed live to the shop dashboard and logged in their activity log.
                </span>
              </div>
            )}

            <div>
              <label htmlFor="sa-order-reason" className={lbl}>Reason / support note (optional)</label>
              <textarea
                id="sa-order-reason"
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Updated per shop owner support request"
                className={inp}
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-ink-100">
              <button type="button" onClick={() => setEditing(null)} className={btnSecondary}>Cancel</button>
              <button
                type="button"
                onClick={() => updateStatus.mutate()}
                disabled={nextStatus === editing.status || updateStatus.isPending}
                className={btnPrimary}
              >
                {updateStatus.isPending ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
                Update status
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function ShopDetail({ orgId }: { orgId: string }) {
  const { data: me } = useMe();
  const [tab, setTab] = useState<TabKey>('subscription');

  const q = useQuery({
    queryKey: ['super-admin', 'org', orgId],
    queryFn: () => get<AdminOrgDetail>(`/admin/orgs/${orgId}`),
    enabled: !!me?.isSuperAdmin,
  });

  if (q.isLoading) {
    return (
      <div className="flex items-center justify-center py-20 text-ink-500">
        <Loader2 className="animate-spin mr-2" size={20} /> Loading shop…
      </div>
    );
  }
  if (q.isError || !q.data) {
    return (
      <div className={`${card} p-8 text-center space-y-3`}>
        <p className="text-sm font-semibold text-danger-700">Could not load this shop.</p>
        <Link href="/super-admin" className={btnSecondary}>Back to shops</Link>
      </div>
    );
  }

  const org = q.data;
  const tabs: { key: TabKey; label: string; icon: React.ReactNode }[] = [
    { key: 'subscription', label: 'Subscription', icon: <CreditCard size={15} /> },
    { key: 'profile', label: 'Account Profile', icon: <UserCog size={15} /> },
    { key: 'orders', label: `Orders (${org.orders})`, icon: <ShoppingBag size={15} /> },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3">
        <Link href="/super-admin" className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-600 hover:text-primary-700 w-fit">
          <ArrowLeft size={14} /> All shops
        </Link>

        <div className={`${card} p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4`}>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-bold text-ink-900 truncate">{org.name}</h1>
              <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${ORG_PLAN_BADGE[org.plan] ?? 'bg-ink-100 text-ink-700'}`}>
                {PLAN_LABEL[org.plan] ?? org.plan}
              </span>
              <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${ORG_STATUS_BADGE[org.status] ?? 'bg-ink-100 text-ink-700'}`}>
                {ORG_STATUS_LABEL[org.status] ?? org.status}
              </span>
            </div>
            <p className="text-xs text-ink-500 mt-1">
              {org.ownerEmail || 'No owner email'} · Slug: <span className="font-mono">{org.slug}</span> · Last activity: {org.lastActivityAt ? dateTime(org.lastActivityAt) : '—'}
            </p>
          </div>

          <div className="grid grid-cols-4 gap-3 text-center shrink-0">
            {[
              { label: 'Customers', value: org.customers },
              { label: 'Orders', value: org.orders },
              { label: 'Staff', value: org.staff },
              { label: 'Branches', value: org.branches },
            ].map((s) => (
              <div key={s.label} className="rounded-xl bg-ink-50 border border-ink-100 px-3 py-2">
                <p className="text-base font-bold text-ink-900 tabular-nums">{s.value}</p>
                <p className="text-[10px] font-medium text-ink-500 uppercase tracking-wide">{s.label}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto border-b border-ink-200 pb-px">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 transition whitespace-nowrap ${
              tab === t.key ? 'border-primary-700 text-primary-800' : 'border-transparent text-ink-500 hover:text-ink-800'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'subscription' && <SubscriptionTab org={org} />}
      {tab === 'profile' && <ProfileTab org={org} />}
      {tab === 'orders' && <OrdersTab orgId={org.id} />}
    </div>
  );
}

export default function SuperAdminOrgPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = use(params);
  return (
    <SuperAdminShell>
      <ShopDetail orgId={orgId} />
    </SuperAdminShell>
  );
}
