'use client';

import { useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, Ban, Banknote, Bookmark, Cake, Calendar, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CreditCard, Download, Edit, Eye,
  FileText, Hash, History, IndianRupee, Landmark, Mail, MapPin, MessageCircle, Phone, PlusCircle, Ruler, Scissors, ShieldAlert,
  ShoppingBag, Smartphone, Star, Trash2, TrendingUp, User,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { whatsappChatUrl } from '@bw/domain';
import { del, get, patch } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import { dateShort, dateTime, formatRange, inr, paiseDecimal, saveCsv, statusLabel } from '@/lib/format';
import { Modal } from '@/components/ui/modal';
import { Spinner } from '@/components/auth/auth-shell';
import { BlacklistModal, type BlacklistTarget } from '@/components/customers/blacklist-modal';
import { CustomerForm, customerPayload, type CustomerFormValues } from '@/components/customers/customer-form';

interface Customer {
  id: string; code: string; salutation: string | null; firstName: string; lastName: string | null; name: string; dob: string | null;
  phone: string; whatsapp: string | null; email: string | null; addressLine1: string | null; addressLine2: string | null;
  city: string | null; state: string | null; pincode: string | null; notes: string | null; isBlacklisted: boolean;
  createdAt: string; updatedAt: string; branchName: string | null;
  metrics: { segment: string; totalOrders: number; deliveredOrders: number } | null;
  loyalty: { points: number; tier: string; discountPercent: number };
  blacklistHistory: { id: string; action: string; reason: string | null; notes: string | null; createdAt: string; byName: string | null }[];
}
interface Payment {
  id: string; orderId: string | null; orderCode: string | null; amountPaise: number; type: string; method: string;
  referenceNumber: string | null; paidAt: string; receivedByName: string | null; notes: string | null;
}
interface Order {
  id: string; code: string; orderDate: string; deliveryDate: string | null; status: string; paymentStatus: string;
  totalMinPaise: number; totalMaxPaise: number; finalAmountPaise: number | null; totalPaidPaise: number; garmentCount: number;
}
interface Stats {
  totalPaidPaise: number; paymentCount: number; lastPaymentAt: string | null; lastPaymentPaise: number | null;
  byMethod: Record<string, { amountPaise: number; count: number }>;
}
interface Profile {
  id: string; name: string; garmentType: string; measurements: Record<string, string | number>; notes: string | null;
  version: number; usageCount: number; lastUsedAt: string | null; updatedAt: string;
}
interface AuditRow { id: string; action: string; description: string | null; userName: string | null; createdAt: string }

type Tab = 'overview' | 'payments' | 'orders' | 'measurements' | 'history';
const METHOD_LABEL: Record<string, string> = { cash: 'Cash', upi: 'UPI', bank_transfer: 'Bank transfer', card: 'Card' };
const isFull = (t: string) => t === 'full' || t === 'final_settlement';
const isAdvance = (t: string) => t === 'advance' || t === 'partial';
const PER_PAGE = 5;

function ageFrom(dob: string | null): number | null {
  if (!dob) return null;
  const b = new Date(dob + 'T00:00:00');
  const n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
  return a >= 0 ? a : null;
}

function toForm(c: Customer): CustomerFormValues {
  return {
    salutation: c.salutation || 'Mr.', firstName: c.firstName, lastName: c.lastName ?? '', dob: c.dob ?? '', phone: c.phone,
    whatsapp: c.whatsapp ?? '', email: c.email ?? '', addressLine1: c.addressLine1 ?? '', addressLine2: c.addressLine2 ?? '',
    city: c.city ?? '', state: c.state ?? '', pincode: c.pincode ?? '', notes: c.notes ?? '',
  };
}

export default function CustomerDetailsPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('overview');
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [blacklist, setBlacklist] = useState<BlacklistTarget | null>(null);

  const customer = useQuery({ queryKey: ['customers', id], queryFn: () => get<Customer>(`/customers/${id}`) });
  const stats = useQuery({ queryKey: ['customers', id, 'payment-stats'], queryFn: () => get<Stats>(`/customers/${id}/payment-stats`) });
  const payments = useQuery({ queryKey: ['customers', id, 'payments'], queryFn: () => get<Payment[]>(`/customers/${id}/payments`) });
  const orders = useQuery({ queryKey: ['customers', id, 'orders'], queryFn: () => get<Order[]>(`/customers/${id}/orders`) });
  const profiles = useQuery({ queryKey: ['customers', id, 'size-profiles'], queryFn: () => get<Profile[]>(`/customers/${id}/size-profiles`) });

  const remove = useMutation({
    mutationFn: () => del(`/customers/${id}`),
    onSuccess: async () => {
      toast.success('Customer deleted');
      await qc.invalidateQueries({ queryKey: ['customers'] });
      router.push('/app/customers');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const back = () => router.push('/app/customers');
  const newOrder = () => router.push(`/app/orders/new?customerId=${id}`);
  const measurements = () => router.push(`/app/measurements?customerId=${id}`);

  if (customer.isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-24">
        <div className="w-10 h-10 border-4 border-primary-600 border-t-transparent rounded-full animate-spin mb-4" />
        <p className="text-ink-500 font-medium">Loading customer...</p>
      </div>
    );
  }
  if (customer.isError || !customer.data) {
    return (
      <div className="max-w-md mx-auto text-center py-16 bg-white rounded-2xl border border-ink-100 shadow-sm mt-8 px-6">
        <User size={48} className="text-ink-300 mx-auto mb-4" />
        <h2 className="text-xl sm:text-2xl font-bold text-ink-800 mb-2">Customer Not Found</h2>
        <p className="text-sm text-ink-500 mb-6">{customer.error ? errorMessage(customer.error) : 'This customer does not exist or was deleted.'}</p>
        <button onClick={back} className="bg-primary-600 hover:bg-primary-700 text-white px-6 py-3 rounded-xl font-bold">Back to Customers</button>
      </div>
    );
  }
  const c = customer.data;
  const s = stats.data;
  const orderList = orders.data ?? [];
  const age = ageFrom(c.dob);
  const waNumber = c.whatsapp || c.phone;
  const waUrl = whatsappChatUrl(waNumber, `Hello ${c.firstName},`);
  const hdrBtn = 'text-white px-4 xl:px-5 py-3 rounded-xl font-bold flex items-center gap-2 shadow-lg transition-all';

  return (
    <div className="max-w-7xl mx-auto">
      {/* Top bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <button onClick={back} className="flex items-center gap-2 text-ink-600 hover:text-primary-600 transition-colors group">
          <ChevronLeft size={20} className="group-hover:-translate-x-1 transition-transform" />
          <span className="font-bold">Back to Customers</span>
        </button>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {!editing && (
            <>
              <button onClick={() => setEditing(true)} className={cn(hdrBtn, 'bg-primary-600 hover:bg-primary-700')}>
                <Edit size={18} /> Edit
              </button>
              <button onClick={() => setDeleting(true)} className={cn(hdrBtn, 'bg-danger-600 hover:bg-danger-700')}>
                <Trash2 size={18} /> Delete
              </button>
            </>
          )}
          <button onClick={newOrder} className={cn(hdrBtn, 'bg-success-600 hover:bg-success-700 hover:scale-105')}>
            <PlusCircle size={18} /> New Order
          </button>
          <button onClick={measurements} className={cn(hdrBtn, 'bg-secondary-600 hover:bg-secondary-700 hover:scale-105')}>
            <Ruler size={18} /> Measurements
          </button>
        </div>
      </div>

      {editing ? (
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-ink-800 mb-4">Edit Customer</h2>
          <CustomerForm
            initial={toForm(c)}
            showPreview={false}
            submitLabel="Save Changes"
            busyLabel="Saving..."
            onCancel={() => setEditing(false)}
            onSubmit={async (v) => {
              await patch(`/customers/${id}`, customerPayload(v));
              toast.success('Customer updated');
              await qc.invalidateQueries({ queryKey: ['customers'] });
              setEditing(false);
            }}
          />
        </div>
      ) : (
        <div className="bg-white rounded-2xl sm:rounded-2xl shadow-sm border border-ink-100 overflow-hidden">
          <div className="p-4 sm:p-6 lg:p-8">
            {c.isBlacklisted && (
              <div className="mb-6 bg-danger-50 border-l-4 border-danger-500 p-4 sm:p-6 rounded-r-xl flex flex-col sm:flex-row gap-4 sm:items-center">
                <div className="w-12 h-12 bg-danger-100 rounded-full flex items-center justify-center flex-shrink-0">
                  <ShieldAlert size={24} className="text-danger-600" />
                </div>
                <div className="flex-1">
                  <h3 className="text-danger-800 font-bold text-lg flex items-center gap-2"><Ban size={18} /> BLACKLISTED CUSTOMER</h3>
                  <p className="text-danger-600 text-sm mt-1"><span className="font-bold">Reason:</span> {c.blacklistHistory.find((h) => h.action === 'blacklisted')?.reason || 'Not specified'}</p>
                  {c.blacklistHistory.find((h) => h.action === 'blacklisted')?.notes && (
                    <p className="text-danger-500 text-xs mt-1 italic">&quot;{c.blacklistHistory.find((h) => h.action === 'blacklisted')?.notes}&quot;</p>
                  )}
                </div>
                <button onClick={() => setBlacklist({ id: c.id, name: c.name, phone: c.phone, isBlacklisted: true })}
                  className="self-start sm:self-center bg-white border border-success-200 text-success-700 hover:bg-success-50 px-4 py-2 rounded-xl text-sm font-bold">
                  Remove from blacklist
                </button>
              </div>
            )}
            {c.metrics?.segment === 'VIP' && (
              <div className="mb-4">
                <span className="bg-warning-100 text-warning-700 px-2 sm:px-3 py-1 rounded-full text-xs font-bold inline-flex items-center gap-1"><Star size={12} /> VIP CUSTOMER</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-4 sm:gap-6 mb-6 sm:mb-8">
              <div className="w-16 h-16 sm:w-20 sm:h-20 lg:w-24 lg:h-24 bg-primary-600 rounded-xl sm:rounded-2xl flex items-center justify-center text-white shadow-xl mx-auto sm:mx-0 shrink-0">
                <span className="text-2xl sm:text-3xl lg:text-4xl font-bold">{c.firstName.charAt(0).toUpperCase() || 'C'}</span>
              </div>
              <div className="flex-1 text-center sm:text-left min-w-0">
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 sm:gap-3 mb-2">
                  <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-ink-800 break-words">{c.name}</h1>
                  {c.loyalty && c.loyalty.tier !== 'Member' && (
                    <span className="bg-warning-50 text-warning-700 border border-warning-200 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase">{c.loyalty.tier}</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  <div className="flex items-center gap-2 text-secondary-600 bg-secondary-50 px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg w-fit">
                    <Hash size={14} /> <span className="font-mono font-bold text-xs sm:text-sm">{c.code}</span>
                  </div>
                  {!c.isBlacklisted && (
                    <button onClick={() => setBlacklist({ id: c.id, name: c.name, phone: c.phone, isBlacklisted: false })}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-white border border-danger-200 text-danger-600 hover:bg-danger-50">
                      <Ban size={12} /> Blacklist
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Stat tiles */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6 sm:mb-8">
              <StatTile tone="blue" icon={<IndianRupee size={16} className="text-primary-600" />} label="Total Paid"
                value={inr(s?.totalPaidPaise ?? 0)} sub={`${s?.paymentCount ?? 0} payments`} />
              <StatTile tone="green" icon={<CreditCard size={16} className="text-success-600" />} label="Last Payment"
                value={s?.lastPaymentPaise ? inr(s.lastPaymentPaise) : '₹0'} sub={s?.lastPaymentAt ? dateTime(s.lastPaymentAt) : 'No payments'} />
              <StatTile tone="purple" icon={<ShoppingBag size={16} className="text-secondary-600" />} label="Total Orders"
                value={String(orderList.length)} sub={`${orderList.filter((o) => o.status === 'delivered').length} completed`} />
              <div className="bg-warning-50 p-3 sm:p-4 rounded-xl border border-warning-100 sm:col-span-2 lg:col-span-1">
                <div className="flex items-center gap-2 sm:gap-3 mb-2">
                  <div className="w-8 h-8 sm:w-10 sm:h-10 bg-warning-100 rounded-lg flex items-center justify-center"><TrendingUp size={16} className="text-warning-600" /></div>
                  <p className="text-[10px] sm:text-xs text-warning-600 font-bold uppercase">Payment Methods</p>
                </div>
                <div className="space-y-1">
                  {Object.entries(s?.byMethod ?? {}).filter(([, v]) => v.amountPaise > 0).map(([m, v]) => (
                    <div key={m} className="flex justify-between text-[10px] sm:text-xs">
                      <span className="text-ink-600">{METHOD_LABEL[m] ?? m}:</span>
                      <span className="font-bold text-warning-700">{inr(v.amountPaise)}</span>
                    </div>
                  ))}
                  {!Object.keys(s?.byMethod ?? {}).length && <p className="text-[10px] sm:text-xs text-warning-500">No payments yet</p>}
                </div>
              </div>
            </div>

            {/* Tabs */}
            <div className="border-b border-ink-200 mb-6 overflow-x-auto">
              <div className="flex gap-4 sm:gap-6 min-w-max">
                {([
                  ['overview', 'Overview', User],
                  ['payments', `Payments (${payments.data?.length ?? 0})`, IndianRupee],
                  ['orders', `Orders (${orderList.length})`, ShoppingBag],
                  ['measurements', `Measurements (${profiles.data?.length ?? 0})`, Ruler],
                  ['history', 'Audit History', History],
                ] as const).map(([k, label, Icon]) => (
                  <button key={k} onClick={() => setTab(k)}
                    className={cn('pb-3 px-1 font-bold text-xs sm:text-sm uppercase tracking-wider transition-all whitespace-nowrap',
                      tab === k ? 'text-primary-600 border-b-2 border-primary-600' : 'text-ink-500 hover:text-ink-600')}>
                    <Icon size={16} className="inline mr-1 sm:mr-2" /> {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="min-h-[300px] sm:min-h-[400px]">
              {tab === 'overview' && (
                <div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 mb-6 sm:mb-8">
                    <InfoTile tone="blue" icon={<Phone size={20} className="text-primary-600" />} label="Phone" value={c.phone}
                      action={<a href={`tel:${c.phone}`} className="text-xs font-bold text-primary-600 hover:underline">Call</a>} />
                    <InfoTile tone="green" icon={<MessageCircle size={20} className="text-success-600" />} label="WhatsApp" value={waNumber}
                      action={waUrl ? (
                        <a href={waUrl} target="_blank" rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg bg-success-600 hover:bg-success-700 px-3 py-1.5 text-xs font-bold text-white">
                          <MessageCircle size={12} /> Chat
                        </a>
                      ) : null} />
                    <InfoTile tone="purple" icon={<Mail size={20} className="text-secondary-600" />} label="Email" value={c.email || '—'} breakAll />
                    {c.dob && (
                      <InfoTile tone="pink" icon={<Cake size={20} className="text-secondary-600" />} label="Date of Birth"
                        value={<>{dateShort(c.dob)}{age !== null && <span className="text-xs sm:text-sm font-normal text-ink-500 ml-1 sm:ml-2">({age} years)</span>}</>} />
                    )}
                  </div>
                  {(c.addressLine1 || c.city) && (
                    <div className="mb-6 sm:mb-8">
                      <h2 className="text-base sm:text-lg font-bold text-ink-800 mb-3 sm:mb-4 flex items-center gap-2"><MapPin size={18} className="text-primary-600" /> Address</h2>
                      <div className="bg-ink-50 p-4 sm:p-6 rounded-xl border border-ink-200">
                        {c.addressLine1 && <p className="text-sm sm:text-base text-ink-700 font-medium break-words">{c.addressLine1}</p>}
                        {c.addressLine2 && <p className="text-sm text-ink-600 mt-1 break-words">{c.addressLine2}</p>}
                        {(c.city || c.state || c.pincode) && <p className="text-sm text-ink-600 mt-1 break-words">{[c.city, c.state, c.pincode].filter(Boolean).join(', ')}</p>}
                      </div>
                    </div>
                  )}
                  {c.notes && (
                    <div className="mb-6 sm:mb-8">
                      <h2 className="text-base sm:text-lg font-bold text-ink-800 mb-3 sm:mb-4 flex items-center gap-2"><FileText size={18} className="text-primary-600" /> Notes</h2>
                      <div className="bg-warning-50 p-4 sm:p-6 rounded-xl border border-warning-200">
                        <p className="text-sm sm:text-base text-warning-800 italic break-words">&quot;{c.notes}&quot;</p>
                      </div>
                    </div>
                  )}
                  <div className="text-xs sm:text-sm text-ink-500 border-t border-ink-100 pt-4 sm:pt-6 space-y-1">
                    <p>Customer since: {dateShort(c.createdAt)}{c.branchName ? ` · ${c.branchName} branch` : ''}</p>
                    {c.updatedAt !== c.createdAt && <p>Last updated: {dateShort(c.updatedAt)}</p>}
                    {c.loyalty && <p>Loyalty: {c.loyalty.points} points · {c.loyalty.tier}{c.loyalty.discountPercent ? ` (${c.loyalty.discountPercent}% discount)` : ''}</p>}
                  </div>
                </div>
              )}
              {tab === 'payments' && <PaymentsTab rows={payments.data ?? []} customerCode={c.code} onNewOrder={newOrder} />}
              {tab === 'orders' && <OrdersTab rows={orderList} onNewOrder={newOrder} />}
              {tab === 'measurements' && <ProfilesTab rows={profiles.data} loading={profiles.isLoading} error={profiles.error} onManage={measurements} onRetry={() => profiles.refetch()} />}
              {tab === 'history' && <HistoryTab customer={c} />}
            </div>
          </div>
        </div>
      )}

      <BlacklistModal customer={blacklist} onClose={() => setBlacklist(null)} />
      <Modal open={deleting} onClose={() => setDeleting(false)} tone="danger" icon={<AlertTriangle />} title="Delete Customer" size="sm">
        <div className="p-6">
          <p className="text-sm text-ink-600 mb-2">
            Delete <span className="font-bold text-ink-800">{c.name}</span> ({c.code})?
          </p>
          <p className="text-xs text-ink-500 mb-6">Their orders and payments stay in your records. A customer with open orders cannot be deleted.</p>
          <div className="flex justify-end gap-3">
            <button onClick={() => setDeleting(false)} className="px-4 py-2 text-ink-700 bg-ink-100 hover:bg-ink-200 rounded-lg font-medium">Cancel</button>
            <button onClick={() => remove.mutate()} disabled={remove.isPending}
              className="px-4 py-2 rounded-lg font-medium text-white bg-danger-600 hover:bg-danger-700 disabled:bg-danger-400 flex items-center gap-2">
              {remove.isPending && <Spinner />} Delete
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

const TONES = {
  blue: ['bg-primary-50 border-primary-100', 'bg-primary-100', 'text-primary-600', 'text-primary-700', 'text-primary-500'],
  green: ['bg-success-50 border-success-100', 'bg-success-100', 'text-success-600', 'text-success-700', 'text-success-500'],
  purple: ['bg-secondary-50 border-secondary-100', 'bg-secondary-100', 'text-secondary-600', 'text-secondary-700', 'text-secondary-500'],
  pink: ['bg-secondary-50 border-secondary-100', 'bg-secondary-100', 'text-secondary-600', 'text-secondary-700', 'text-secondary-500'],
} as const;

function StatTile({ tone, icon, label, value, sub }: { tone: keyof typeof TONES; icon: React.ReactNode; label: string; value: string; sub: string }) {
  const t = TONES[tone];
  return (
    <div className={cn('p-3 sm:p-4 rounded-xl border', t[0])}>
      <div className="flex items-center gap-2 sm:gap-3 mb-2">
        <div className={cn('w-8 h-8 sm:w-10 sm:h-10 rounded-lg flex items-center justify-center', t[1])}>{icon}</div>
        <p className={cn('text-[10px] sm:text-xs font-bold uppercase', t[2])}>{label}</p>
      </div>
      <p className={cn('text-lg sm:text-xl lg:text-2xl font-bold break-words', t[3])}>{value}</p>
      <p className={cn('text-[10px] sm:text-xs mt-1 truncate', t[4])}>{sub}</p>
    </div>
  );
}

function InfoTile({ tone, icon, label, value, action, breakAll }: {
  tone: keyof typeof TONES; icon: React.ReactNode; label: string; value: React.ReactNode; action?: React.ReactNode; breakAll?: boolean;
}) {
  const t = TONES[tone];
  return (
    <div className={cn('flex items-center gap-3 sm:gap-4 p-3 sm:p-4 rounded-xl', t[0].split(' ')[0])}>
      <div className={cn('w-10 h-10 sm:w-12 sm:h-12 rounded-lg sm:rounded-xl flex items-center justify-center flex-shrink-0', t[1])}>{icon}</div>
      <div className="min-w-0 flex-1">
        <p className={cn('text-[10px] sm:text-xs font-bold uppercase', t[2])}>{label}</p>
        <p className={cn('text-sm sm:text-base lg:text-xl font-bold text-ink-800', breakAll ? 'break-all' : 'break-words')}>{value}</p>
      </div>
      {action}
    </div>
  );
}

function Pager({ page, pages, total, noun, onPage }: { page: number; pages: number; total: number; noun: string; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  const start = (page - 1) * PER_PAGE;
  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mt-4 pt-4 border-t border-ink-200">
      <p className="text-[10px] sm:text-xs text-ink-500 order-2 sm:order-1">Showing {start + 1} to {Math.min(start + PER_PAGE, total)} of {total} {noun}</p>
      <div className="flex gap-2 order-1 sm:order-2">
        <button onClick={() => onPage(Math.max(1, page - 1))} disabled={page === 1} className="px-2 sm:px-3 py-1 rounded bg-ink-100 disabled:opacity-50 flex items-center gap-1 text-xs">
          <ChevronLeft size={12} /> <span className="hidden xs:inline">Prev</span>
        </button>
        <span className="px-2 sm:px-3 py-1 bg-primary-600 text-white rounded text-xs">{page} / {pages}</span>
        <button onClick={() => onPage(Math.min(pages, page + 1))} disabled={page === pages} className="px-2 sm:px-3 py-1 rounded bg-ink-100 disabled:opacity-50 flex items-center gap-1 text-xs">
          <span className="hidden xs:inline">Next</span> <ChevronRight size={12} />
        </button>
      </div>
    </div>
  );
}

function EmptyBox({ icon, title, text, action }: { icon: React.ReactNode; title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="text-center py-8 sm:py-12 bg-ink-50 rounded-xl px-4">
      <div className="flex justify-center mb-3 sm:mb-4 text-ink-300">{icon}</div>
      <p className="text-base sm:text-lg font-bold text-ink-500">{title}</p>
      <p className="text-xs sm:text-sm text-ink-500 mt-2">{text}</p>
      {action}
    </div>
  );
}

function PaymentsTab({ rows, customerCode, onNewOrder }: { rows: Payment[]; customerCode: string; onNewOrder: () => void }) {
  const router = useRouter();
  const [filter, setFilter] = useState<'all' | 'advance' | 'full'>('all');
  const [page, setPage] = useState(1);
  const list = useMemo(() => rows.filter((p) => filter === 'all' || (filter === 'advance' ? isAdvance(p.type) : isFull(p.type))), [rows, filter]);
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  const shown = list.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const exportCsv = () => {
    if (!list.length) return toast.error('No payments to export');
    saveCsv(`${customerCode}_payments.csv`, ['Date', 'Order', 'Amount (₹)', 'Type', 'Method', 'Reference', 'Received by', 'Notes'],
      list.map((p) => [dateTime(p.paidAt), p.orderCode, paiseDecimal(p.amountPaise), p.type, METHOD_LABEL[p.method] ?? p.method, p.referenceNumber, p.receivedByName, p.notes]));
  };
  const MethodIcon = ({ m }: { m: string }) =>
    m === 'cash' ? <Banknote size={12} className="text-success-600 flex-shrink-0" /> : m === 'upi' ? <Smartphone size={12} className="text-primary-600 flex-shrink-0" />
      : m === 'card' ? <CreditCard size={12} className="text-warning-600 flex-shrink-0" /> : <Landmark size={12} className="text-secondary-600 flex-shrink-0" />;
  return (
    <div>
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-4 sm:mb-6">
        <div className="flex flex-wrap gap-1 sm:gap-2 bg-ink-100 p-1 rounded-lg w-full sm:w-auto">
          {(['all', 'advance', 'full'] as const).map((k) => (
            <button key={k} onClick={() => { setFilter(k); setPage(1); }}
              className={cn('flex-1 sm:flex-none px-2 sm:px-4 py-1.5 sm:py-2 rounded-lg font-bold text-xs sm:text-sm transition-all capitalize',
                filter === k ? 'bg-white text-primary-600 shadow-sm' : 'text-ink-500 hover:text-ink-700')}>
              {k}
            </button>
          ))}
        </div>
        <button onClick={exportCsv} className="flex items-center gap-2 text-xs sm:text-sm text-ink-500 hover:text-primary-600 px-3 py-2 bg-ink-50 rounded-lg w-full sm:w-auto justify-center">
          <Download size={14} /> Export
        </button>
      </div>
      {list.length === 0 ? (
        <EmptyBox icon={<IndianRupee size={40} />} title="No Payments Found" text="This customer hasn't made any payments yet."
          action={<button onClick={onNewOrder} className="mt-4 bg-primary-600 hover:bg-primary-700 text-white px-4 sm:px-6 py-2.5 sm:py-3 rounded-xl font-bold text-sm">Create Order</button>} />
      ) : (
        <>
          <div className="space-y-3 sm:space-y-4">
            {shown.map((p) => (
              <div key={p.id} onClick={() => p.orderId && router.push(`/app/orders/${p.orderId}`)}
                className="bg-white p-3 sm:p-5 rounded-xl border border-ink-200 hover:shadow-lg transition-all cursor-pointer">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-3 mb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-lg sm:text-xl lg:text-2xl text-success-600">{inr(p.amountPaise)}</span>
                    <span className={cn('text-[10px] sm:text-xs px-2 sm:px-3 py-1 rounded-full font-bold whitespace-nowrap',
                      isFull(p.type) ? 'bg-success-100 text-success-700' : isAdvance(p.type) ? 'bg-primary-100 text-primary-700' : 'bg-ink-100 text-ink-700')}>
                      {isFull(p.type) ? 'FULL' : isAdvance(p.type) ? 'ADVANCE' : p.type.toUpperCase()}
                    </span>
                  </div>
                  {p.orderCode && (
                    <div className="bg-secondary-50 px-2 sm:px-3 py-1 rounded-lg w-fit">
                      <span className="text-[10px] sm:text-xs font-bold text-secondary-600">Order:</span>
                      <span className="ml-1 sm:ml-2 font-mono font-bold text-secondary-700 text-xs">{p.orderCode}</span>
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
                  <Cell icon={<Calendar size={12} className="text-primary-500 flex-shrink-0" />} label="Date & Time" value={dateTime(p.paidAt)} />
                  <Cell icon={<MethodIcon m={p.method} />} label="Method" value={METHOD_LABEL[p.method] ?? p.method} />
                  {p.referenceNumber && <Cell tone="bg-secondary-50" icon={<Hash size={12} className="text-secondary-500 flex-shrink-0" />} label="Reference" value={p.referenceNumber} mono />}
                  {p.receivedByName && <Cell tone="bg-primary-50" icon={<User size={12} className="text-primary-500 flex-shrink-0" />} label="Received By" value={p.receivedByName} />}
                </div>
                {p.notes && <div className="mt-2 sm:mt-3 p-2 bg-warning-50 rounded-lg"><p className="text-[10px] sm:text-xs text-warning-600 italic break-words">&quot;{p.notes}&quot;</p></div>}
                {p.orderId && (
                  <div className="mt-2 sm:mt-3 flex justify-end">
                    <span className="text-primary-600 hover:text-primary-800 text-[10px] sm:text-xs font-bold flex items-center gap-1"><Eye size={12} /> View Order</span>
                  </div>
                )}
              </div>
            ))}
          </div>
          <Pager page={page} pages={pages} total={list.length} noun="payments" onPage={setPage} />
        </>
      )}
    </div>
  );
}

function Cell({ icon, label, value, tone = 'bg-ink-50', mono }: { icon: React.ReactNode; label: string; value: string; tone?: string; mono?: boolean }) {
  return (
    <div className={cn('flex items-center gap-2 p-2 rounded-lg', tone)}>
      {icon}
      <div className="min-w-0 flex-1">
        <p className="text-[10px] text-ink-500">{label}</p>
        <p className={cn('text-[10px] sm:text-xs font-medium break-words', mono && 'font-mono')}>{value}</p>
      </div>
    </div>
  );
}

const ORDER_BADGE: Record<string, string> = {
  delivered: 'bg-success-100 text-success-700', confirmed: 'bg-primary-100 text-primary-700', 'in-progress': 'bg-warning-100 text-warning-700',
  draft: 'bg-ink-100 text-ink-700', cancelled: 'bg-danger-100 text-danger-700',
};

function OrdersTab({ rows, onNewOrder }: { rows: Order[]; onNewOrder: () => void }) {
  const router = useRouter();
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
  if (!rows.length) {
    return <EmptyBox icon={<ShoppingBag size={40} />} title="No Orders Found" text="This customer hasn't placed any orders yet."
      action={<button onClick={onNewOrder} className="mt-4 bg-primary-600 hover:bg-primary-700 text-white px-4 sm:px-6 py-2.5 sm:py-3 rounded-xl font-bold text-sm">Create First Order</button>} />;
  }
  return (
    <>
      <div className="space-y-3 sm:space-y-4">
        {rows.slice((page - 1) * PER_PAGE, page * PER_PAGE).map((o) => {
          const min = o.finalAmountPaise ?? o.totalMinPaise;
          const max = o.finalAmountPaise ?? o.totalMaxPaise;
          const balMin = Math.max(0, min - o.totalPaidPaise);
          const balMax = Math.max(0, max - o.totalPaidPaise);
          return (
            <div key={o.id} onClick={() => router.push(`/app/orders/${o.id}`)}
              className="bg-white p-3 sm:p-5 rounded-xl border border-ink-200 hover:shadow-lg transition-all cursor-pointer">
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span className="font-mono font-bold text-secondary-600 text-xs sm:text-sm">{o.code}</span>
                <span className={cn('text-[10px] sm:text-xs px-2 py-1 rounded-full font-bold whitespace-nowrap', ORDER_BADGE[o.status] ?? 'bg-secondary-100 text-secondary-700')}>{statusLabel(o.status)}</span>
                <span className="text-[10px] sm:text-xs text-ink-500">{o.garmentCount} garment{o.garmentCount === 1 ? '' : 's'}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                <div className="flex items-center gap-2 bg-ink-50 p-2 rounded-lg"><Calendar size={12} className="text-ink-500 flex-shrink-0" /><span className="text-ink-600 text-[10px] sm:text-xs">Order: {dateShort(o.orderDate)}</span></div>
                <div className="flex items-center gap-2 bg-ink-50 p-2 rounded-lg"><Calendar size={12} className="text-ink-500 flex-shrink-0" /><span className="text-ink-600 text-[10px] sm:text-xs">Delivery: {dateShort(o.deliveryDate)}</span></div>
                <div className="flex items-center gap-2 bg-ink-50 p-2 rounded-lg sm:col-span-2 lg:col-span-1"><IndianRupee size={12} className="text-ink-500 flex-shrink-0" /><span className="text-ink-600 text-[10px] sm:text-xs">{formatRange(min, max)}</span></div>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-[10px] sm:text-xs bg-success-50 text-success-700 px-2 py-1 rounded-full">Paid: {inr(o.totalPaidPaise)}</span>
                {o.status !== 'cancelled' && (balMax > 0
                  ? <span className="text-[10px] sm:text-xs bg-warning-50 text-warning-700 px-2 py-1 rounded-full">Balance: {formatRange(balMin, balMax)}</span>
                  : <span className="text-[10px] sm:text-xs bg-success-50 text-success-700 px-2 py-1 rounded-full">Fully paid</span>)}
              </div>
            </div>
          );
        })}
      </div>
      <Pager page={page} pages={pages} total={rows.length} noun="orders" onPage={setPage} />
    </>
  );
}

function ProfilesTab({ rows, loading, error, onManage, onRetry }: { rows?: Profile[]; loading: boolean; error: unknown; onManage: () => void; onRetry: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  if (loading) {
    return (
      <div className="space-y-3 sm:space-y-4" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="bg-white border border-ink-200 rounded-xl p-3 sm:p-4 bg-ink-50 flex items-center gap-3">
            <div className="w-10 h-10 bg-ink-200 rounded-lg animate-pulse" />
            <div className="flex-1 space-y-2"><div className="h-3.5 bg-ink-200 rounded animate-pulse w-1/3" /><div className="h-2.5 bg-ink-100 rounded animate-pulse w-1/2" /></div>
          </div>
        ))}
      </div>
    );
  }
  if (error) {
    return (
      <div className="text-center py-8 sm:py-12 bg-danger-50 rounded-xl px-4 border border-danger-100">
        <Ruler size={40} className="text-danger-300 mx-auto mb-3 sm:mb-4" />
        <p className="text-base sm:text-lg font-bold text-danger-500">Couldn&apos;t load measurement profiles</p>
        <p className="text-xs sm:text-sm text-danger-400 mt-2">{errorMessage(error)}</p>
        <button onClick={onRetry} className="mt-4 bg-danger-100 text-danger-700 hover:bg-danger-200 px-6 py-2.5 rounded-xl font-bold">Try Again</button>
      </div>
    );
  }
  const list = rows ?? [];
  if (!list.length) {
    return <EmptyBox icon={<Ruler size={40} />} title="No Saved Profiles" text="This customer hasn't saved any measurement profiles yet."
      action={<button onClick={onManage} className="mt-4 bg-secondary-100 text-secondary-700 hover:bg-secondary-200 px-6 py-2.5 rounded-xl font-bold">Manage Measurement Profiles</button>} />;
  }
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  return (
    <>
      <div className="flex items-center justify-between gap-3 mb-3 sm:mb-4">
        <p className="text-xs sm:text-sm text-ink-500">{list.length} saved {list.length === 1 ? 'profile' : 'profiles'}</p>
        <button onClick={onManage} className="bg-secondary-100 text-secondary-700 hover:bg-secondary-200 px-4 py-2 rounded-xl font-bold text-xs sm:text-sm">Manage Measurement Profiles</button>
      </div>
      <div className="space-y-3 sm:space-y-4">
        {list.slice((page - 1) * PER_PAGE, page * PER_PAGE).map((p) => {
          const entries = Object.entries(p.measurements ?? {}).filter(([, v]) => v !== '' && v !== null);
          return (
            <div key={p.id} className="bg-white border border-ink-200 rounded-xl overflow-hidden hover:shadow-md transition-all">
              <button onClick={() => setOpen(open === p.id ? null : p.id)}
                className="w-full text-left p-3 sm:p-4 bg-secondary-50 flex items-center justify-between gap-2">
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  <div className="w-8 h-8 sm:w-10 sm:h-10 bg-secondary-600 rounded-lg flex items-center justify-center text-white flex-shrink-0"><Bookmark size={14} /></div>
                  <div className="min-w-0 flex-1">
                    <h4 className="font-bold text-sm sm:text-base text-ink-800 truncate">{p.name}</h4>
                    <div className="flex flex-wrap items-center gap-2 text-[10px] sm:text-xs text-ink-500">
                      <span>{p.garmentType}</span><span>•</span><span>Used {p.usageCount} times</span><span>•</span>
                      <span>Updated: {dateShort(p.lastUsedAt || p.updatedAt)}</span>
                    </div>
                  </div>
                </div>
                <span className="p-1.5 sm:p-2 bg-white text-secondary-600 rounded-lg shadow-sm">{open === p.id ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</span>
              </button>
              {open === p.id && (
                <div className="p-3 sm:p-4 border-t border-ink-200 bg-ink-50">
                  <h5 className="text-xs sm:text-sm font-bold text-ink-700 mb-2 sm:mb-3 flex items-center gap-2"><Scissors size={12} className="text-secondary-600" /> Measurements</h5>
                  {entries.length ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-3">
                      {entries.map(([k, v]) => (
                        <div key={k} className="bg-white p-2 sm:p-3 rounded-lg border border-ink-200">
                          <p className="text-[10px] text-ink-500 capitalize mb-1 break-words">{k}</p>
                          <p className="text-xs sm:text-sm font-bold text-secondary-700 break-words">{String(v)}</p>
                        </div>
                      ))}
                    </div>
                  ) : <p className="text-xs text-ink-500 italic">No measurement values recorded on this profile.</p>}
                  {p.notes && (
                    <div className="mt-3 sm:mt-4 p-2 sm:p-3 bg-warning-50 rounded-lg">
                      <p className="text-[10px] text-warning-600 font-bold mb-1">Notes</p>
                      <p className="text-xs sm:text-sm text-warning-800 italic break-words">&quot;{p.notes}&quot;</p>
                    </div>
                  )}
                  {p.version > 1 && <div className="mt-2 text-[10px] sm:text-xs text-secondary-600"><span className="font-medium">Version:</span> v{p.version}</div>}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <Pager page={page} pages={pages} total={list.length} noun="profiles" onPage={setPage} />
    </>
  );
}

function HistoryTab({ customer }: { customer: Customer }) {
  const audit = useQuery({ queryKey: ['customers', customer.id, 'audit'], queryFn: () => get<AuditRow[]>(`/customers/${customer.id}/audit`) });
  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-ink-200 p-4 sm:p-6">
        <h3 className="text-lg font-bold text-ink-800 mb-4 flex items-center gap-2"><History size={20} className="text-ink-500" /> Account Activity</h3>
        {customer.blacklistHistory.length === 0 ? (
          <div className="text-center py-8"><p className="text-ink-500">No notable activity recorded.</p></div>
        ) : (
          <div className="space-y-4">
            {customer.blacklistHistory.map((r) => (
              <div key={r.id} className={cn('p-4 rounded-lg border-l-4', r.action === 'blacklisted' ? 'bg-danger-50 border-danger-500' : 'bg-success-50 border-success-500')}>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                  <span className={cn('font-bold uppercase text-xs px-2 py-1 rounded-md w-fit', r.action === 'blacklisted' ? 'bg-danger-200 text-danger-800' : 'bg-success-200 text-success-800')}>
                    {r.action === 'blacklisted' ? 'Blacklisted' : 'Unblacklisted'}
                  </span>
                  <span className="text-xs text-ink-500 font-medium">{dateTime(r.createdAt)}</span>
                </div>
                <p className="text-sm text-ink-700 font-medium mb-1"><span className="text-ink-500">By:</span> {r.byName || 'Shop admin'}</p>
                {r.reason && <p className="text-sm text-ink-800"><span className="font-bold">Reason:</span> {r.reason}</p>}
                {r.notes && <p className="text-xs text-ink-500 italic mt-1 bg-white/50 p-2 rounded">&quot;{r.notes}&quot;</p>}
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="bg-white rounded-xl border border-ink-200 p-4 sm:p-6">
        <h3 className="text-lg font-bold text-ink-800 mb-4 flex items-center gap-2"><FileText size={20} className="text-ink-500" /> Change Log</h3>
        {audit.isLoading ? <p className="text-sm text-ink-500">Loading…</p> : (audit.data ?? []).length === 0 ? (
          <p className="text-sm text-ink-500">No changes recorded.</p>
        ) : (
          <ul className="divide-y divide-ink-100">
            {audit.data!.map((a) => (
              <li key={a.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase bg-ink-100 text-ink-600 px-2 py-0.5 rounded mr-2">{a.action}</span>
                  <span className="text-sm text-ink-700">{a.description}</span>
                </div>
                <span className="text-xs text-ink-500 shrink-0">{a.userName ?? 'System'} · {dateTime(a.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

