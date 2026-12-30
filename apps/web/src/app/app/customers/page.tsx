'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Calendar, Download, Eye, Hash, IndianRupee, MapPin, Package, Phone, PlusCircle, Ruler, Search, ShoppingBag, Upload, User } from 'lucide-react';
import toast from 'react-hot-toast';
import { download, get, uploadRaw } from '@/lib/api';
import { errorMessage, useDebounced } from '@/lib/hooks';
import { dateShort, inr } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Pagination } from '@/components/ui/pagination';
import { BlacklistModal, type BlacklistTarget } from '@/components/customers/blacklist-modal';

interface CustomerRow {
  id: string; code: string; name: string; phone: string; city: string | null; isBlacklisted: boolean; createdAt: string;
  addressLine1: string | null; addressLine2: string | null; state: string | null; pincode: string | null;
  totalOrders: number; pendingOrders: number; totalPaidPaise: number; paymentsCount: number; lastPaymentPaise: number | null;
}
interface PaymentStats { byMethod: Record<string, { amountPaise: number; count: number }> }

const METHOD_LABEL: Record<string, string> = { cash: 'Cash', upi: 'UPI', bank_transfer: 'Bank transfer', card: 'Card' };

function address(c: CustomerRow) {
  return [c.addressLine1, c.addressLine2, c.city, c.state, c.pincode].filter(Boolean).join(', ');
}

export default function CustomersPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim(), 500);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [blacklist, setBlacklist] = useState<BlacklistTarget | null>(null);
  const [busy, setBusy] = useState<'export' | 'import' | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const list = useQuery({
    queryKey: ['customers', 'list', { term, page, pageSize }],
    queryFn: () => get<{ data: CustomerRow[]; total: number }>('/customers', { search: term, page, pageSize }),
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.data ?? [];
  const total = list.data?.total ?? 0;

  const onExport = async () => {
    setBusy('export');
    try {
      await download('/customers/export', `Customers_${new Date().toISOString().slice(0, 10)}.xlsx`);
      toast.success('Customers exported');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const onImport = async (file: File | undefined) => {
    if (!file) return;
    if (!/\.(xlsx|xls)$/i.test(file.name)) return toast.error('Please upload a valid Excel file (.xlsx or .xls)');
    if (file.size > 5 * 1024 * 1024) return toast.error('File size should be less than 5MB');
    setBusy('import');
    try {
      const r = await uploadRaw<{ importedCount: number; errorCount: number; errors: string[] }>('/customers/import', file);
      toast.success(`${r.importedCount} customer${r.importedCount === 1 ? '' : 's'} imported`);
      if (r.errorCount) toast.error(`${r.errorCount} row${r.errorCount === 1 ? '' : 's'} skipped. ${r.errors.slice(0, 3).join(' ')}`, { duration: 8000 });
      await qc.invalidateQueries({ queryKey: ['customers'] });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const btn = 'flex-1 lg:flex-none flex items-center justify-center gap-2 text-white px-4 sm:px-6 py-2 sm:py-3 rounded-xl sm:rounded-2xl font-bold text-sm sm:text-base transition-all shadow-lg disabled:opacity-50';

  return (
    <div className="max-w-7xl mx-auto">
      <div className="bg-white rounded-2xl sm:rounded-2xl shadow-sm border border-ink-100 p-4 sm:p-6 lg:p-8 mb-4 sm:mb-6 lg:mb-8">
        {/* Title, then the toolbar on its own row (five actions no longer fit beside the title). */}
        <div className="space-y-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-ink-800 tracking-tighter uppercase">Customers</h1>
            <p className="text-sm sm:text-base text-ink-500 font-medium mt-1">Search, view, and manage your customers</p>
          </div>
          <div className="space-y-3 sm:space-y-4 lg:space-y-0 lg:flex lg:items-center lg:gap-3">
            <form onSubmit={(e) => { e.preventDefault(); setPage(1); }} className="flex gap-2 w-full lg:flex-1 lg:min-w-0">
              <div className="relative flex-1 min-w-0">
                <Search className="absolute left-3 sm:left-4 top-2.5 sm:top-3.5 text-ink-500" size={16} />
                <input
                  type="text"
                  placeholder="Search by Name, Phone or ID..."
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                  className="w-full pl-9 sm:pl-12 pr-3 sm:pr-4 py-2 sm:py-3 bg-ink-50 border border-ink-200 rounded-xl sm:rounded-2xl outline-none focus:ring-2 focus:ring-primary-500/20 text-sm sm:text-base"
                />
              </div>
              <button type="submit" disabled={list.isFetching}
                className="px-4 sm:px-6 py-2 sm:py-3 bg-primary-600 hover:bg-primary-700 text-white rounded-xl sm:rounded-2xl font-bold text-sm sm:text-base transition-all shadow-lg disabled:opacity-50 whitespace-nowrap">
                {list.isFetching ? '...' : 'Search'}
              </button>
            </form>
            <div className="flex gap-2 w-full lg:w-auto">
              <button onClick={onExport} disabled={busy !== null} title="Export customers to Excel" className={cn(btn, 'bg-success-600 hover:bg-success-700')}>
                <Download size={18} /> <span className="hidden xs:inline">Export</span>
              </button>
              <label title="Import customers from Excel" className={cn(btn, 'bg-secondary-600 hover:bg-secondary-700 cursor-pointer', busy === 'import' && 'opacity-50 pointer-events-none')}>
                <Upload size={18} /> <span className="hidden xs:inline">{busy === 'import' ? 'Importing…' : 'Import'}</span>
                <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden" disabled={busy !== null} onChange={(e) => onImport(e.target.files?.[0])} />
              </label>
              <button onClick={() => router.push('/app/measurements')} title="Measurement fields, templates and customer size profiles" className={cn(btn, 'bg-secondary-600 hover:bg-secondary-700')}>
                <Ruler size={18} /> <span className="hidden xs:inline">Measurements</span>
              </button>
              <button onClick={() => router.push('/app/customers/new')} className={cn(btn, 'bg-primary-600 hover:bg-primary-700')}>
                <PlusCircle size={18} /> <span className="hidden xs:inline">Add New</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {term && (
        <div className="bg-primary-50 border border-primary-200 rounded-xl p-3 sm:p-4 mb-4 sm:mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2">
            <Search size={16} className="text-primary-600" />
            <span className="text-xs sm:text-sm font-medium text-ink-700">
              Search results for <span className="font-bold text-primary-600">{term}</span>
            </span>
          </div>
          <span className="text-xs bg-primary-100 text-primary-700 px-2 sm:px-3 py-1 rounded-full font-bold self-start sm:self-auto">{total} found</span>
        </div>
      )}

      <div className={cn('bg-white rounded-2xl sm:rounded-2xl shadow-sm border border-ink-100 overflow-hidden transition-all duration-300',
        list.isFetching && !list.isLoading ? 'opacity-60' : 'opacity-100')}>
        <div className="p-4 sm:p-6 border-b border-ink-100 flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-2 sm:gap-3">
            <User size={20} className="text-primary-600" />
            <h2 className="text-lg sm:text-xl font-bold text-ink-800 uppercase tracking-tight">All Customers</h2>
          </div>
          <div className="flex items-center gap-3">
            <span className="bg-ink-100 text-ink-600 px-3 sm:px-4 py-1 sm:py-2 rounded-full text-xs sm:text-sm font-bold">{total} Total</span>
            <select value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
              className="bg-ink-100 text-ink-700 px-2 sm:px-3 py-1 sm:py-2 rounded-lg text-xs sm:text-sm font-medium border border-ink-200 focus:outline-none focus:ring-2 focus:ring-primary-500">
              {[5, 10, 20, 50].map((n) => <option key={n} value={n}>{n} per page</option>)}
            </select>
          </div>
        </div>

        {list.isLoading ? (
          <div className="flex flex-col items-center justify-center py-12 sm:py-16">
            <div className="w-8 h-8 sm:w-10 sm:h-10 border-4 border-primary-600 border-t-transparent rounded-full animate-spin mb-3 sm:mb-4" />
            <p className="text-sm sm:text-base text-ink-500 font-medium">Loading customers...</p>
          </div>
        ) : list.isError ? (
          <div className="p-8 text-center text-sm font-semibold text-danger-600">{errorMessage(list.error)}</div>
        ) : rows.length > 0 ? (
          <>
            <div className="divide-y divide-ink-100">
              {rows.map((c) => (
                <CustomerItem
                  key={c.id}
                  c={c}
                  open={!!open[c.id]}
                  onToggle={() => setOpen((o) => ({ ...o, [c.id]: !o[c.id] }))}
                  onBlacklist={() => setBlacklist({ id: c.id, name: c.name, phone: c.phone, isBlacklisted: c.isBlacklisted })}
                />
              ))}
            </div>
            <Pagination page={page} pageSize={pageSize} total={total} noun="customers" onPage={setPage} />
          </>
        ) : (
          <div className="text-center py-12 sm:py-16 px-4">
            <User size={40} className="text-ink-300 mx-auto mb-3 sm:mb-4" />
            <p className="text-lg sm:text-xl font-bold text-ink-500">No Customers Found</p>
            <p className="text-sm sm:text-base text-ink-300 mt-2 max-w-sm mx-auto">
              {term ? `No customer matches "${term}"` : 'Register your first customer to get started'}
            </p>
            <button onClick={() => router.push('/app/customers/new')}
              className="mt-4 sm:mt-6 bg-primary-600 hover:bg-primary-700 text-white px-6 sm:px-8 py-3 sm:py-4 rounded-xl sm:rounded-2xl font-bold uppercase tracking-wider shadow-lg transition-all text-sm sm:text-base">
              Add New Customer
            </button>
          </div>
        )}
      </div>

      <BlacklistModal customer={blacklist} onClose={() => setBlacklist(null)} />
    </div>
  );
}

function CustomerItem({ c, open, onToggle, onBlacklist }: { c: CustomerRow; open: boolean; onToggle: () => void; onBlacklist: () => void }) {
  const router = useRouter();
  const view = () => router.push(`/app/customers/${c.id}`);
  const stats = useQuery({
    queryKey: ['customers', c.id, 'payment-stats'],
    queryFn: () => get<PaymentStats>(`/customers/${c.id}/payment-stats`),
    enabled: open,
  });
  const addr = address(c);
  const methods = Object.entries(stats.data?.byMethod ?? {}).filter(([, v]) => v.amountPaise > 0);
  const act = 'flex items-center justify-center gap-1 px-2 sm:px-3 lg:px-4 py-1.5 sm:py-2 rounded-lg sm:rounded-xl font-bold transition-all shadow-lg text-xs sm:text-sm whitespace-nowrap';
  return (
    <div className="p-3 sm:p-4 lg:p-5 hover:bg-ink-50 transition-all cursor-pointer" onClick={view}>
      <div className="space-y-3 sm:space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 sm:gap-4">
          <div className="flex items-start gap-3 sm:gap-4 w-full min-w-0">
            <div className="w-10 h-10 sm:w-12 sm:h-12 lg:w-14 lg:h-14 bg-primary-500 text-white rounded-lg sm:rounded-xl flex items-center justify-center shadow-lg flex-shrink-0">
              <span className="text-base sm:text-lg lg:text-xl font-bold">{c.name.replace(/^(Mr|Mrs|Ms|Miss|Dr)\.?\s+/i, '').charAt(0) || 'C'}</span>
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="font-bold text-ink-800 text-sm sm:text-base lg:text-lg mb-1 truncate">{c.name}</h3>
              {c.isBlacklisted && (
                <div className="mb-2">
                  <span className="inline-block bg-danger-100 text-danger-600 border border-danger-300 px-2 py-0.5 rounded-md text-[10px] sm:text-xs font-bold shadow-sm">🔴 BLACKLISTED</span>
                </div>
              )}
              <div className="flex items-center gap-1 mb-2">
                <Hash size={10} className="text-primary-500" />
                <span className="text-[10px] sm:text-xs font-mono text-primary-600 bg-primary-50 px-1.5 sm:px-2 py-0.5 rounded-full truncate max-w-[150px] sm:max-w-none">{c.code}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <span className="inline-flex items-center gap-1 bg-ink-100 px-2 sm:px-3 py-1 rounded-full">
                  <Phone size={10} className="text-primary-600" />
                  <span className="text-[10px] sm:text-xs font-medium text-ink-700">{c.phone}</span>
                </span>
                <span className="inline-flex items-center gap-1 bg-secondary-50 px-2 sm:px-3 py-1 rounded-full" title="Orders">
                  <Package size={10} className="text-secondary-600" />
                  <span className="text-[10px] sm:text-xs font-medium text-secondary-700">{c.totalOrders}</span>
                </span>
                <button onClick={(e) => { e.stopPropagation(); onToggle(); }} title="Payment details"
                  className="inline-flex items-center gap-1 bg-success-50 px-2 sm:px-3 py-1 rounded-full hover:bg-success-100">
                  <IndianRupee size={10} className="text-success-600" />
                  <span className="text-[10px] sm:text-xs font-medium text-success-700">{inr(c.totalPaidPaise)}</span>
                </button>
                <span className="hidden xs:flex items-center gap-1 text-[10px] sm:text-xs text-ink-500">
                  <Calendar size={10} /> {dateShort(c.createdAt)}
                </span>
              </div>
              {addr && (
                <p className="hidden sm:flex text-[10px] sm:text-xs text-ink-500 mt-2 items-center gap-1 truncate">
                  <MapPin size={10} className="flex-shrink-0" /> <span className="truncate">{addr}</span>
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 sm:self-center">
            <button onClick={(e) => { e.stopPropagation(); onBlacklist(); }} title={c.isBlacklisted ? 'Remove from blacklist' : 'Blacklist Customer'}
              className={cn(act, c.isBlacklisted ? 'bg-danger-600 hover:bg-danger-700 text-white' : 'bg-white border border-danger-200 text-danger-600 hover:bg-danger-50 hover:border-danger-300')}>
              <Ban size={12} /> <span className="hidden xs:inline">Blacklist</span>
            </button>
            <button onClick={(e) => { e.stopPropagation(); router.push(`/app/measurements?customerId=${c.id}`); }} title="Measurements" className={cn(act, 'bg-white border border-secondary-200 text-secondary-600 hover:bg-secondary-50 hover:border-secondary-300')}>
              <Ruler size={12} /> <span className="hidden xs:inline">Sizes</span>
            </button>
            <button onClick={(e) => { e.stopPropagation(); router.push(`/app/orders/new?customerId=${c.id}`); }} className={cn(act, 'bg-success-600 hover:bg-success-700 text-white')}>
              <ShoppingBag size={12} /> <span className="hidden xs:inline">New</span>
            </button>
            <button onClick={(e) => { e.stopPropagation(); view(); }} className={cn(act, 'bg-primary-600 hover:bg-primary-700 text-white')}>
              <Eye size={12} /> <span className="hidden xs:inline">View</span>
            </button>
          </div>
        </div>
        {open && (
          <div className="mt-3 pt-3 border-t border-ink-100" onClick={(e) => e.stopPropagation()}>
            {methods.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 sm:gap-2 mb-3">
                {methods.map(([m, v]) => (
                  <div key={m} className="bg-ink-50 p-1.5 sm:p-2 rounded-lg">
                    <p className="text-[10px] text-ink-500">{METHOD_LABEL[m] ?? m}</p>
                    <p className="text-xs sm:text-sm font-bold text-ink-700">{inr(v.amountPaise)}</p>
                  </div>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
              {[
                { l: 'Total Paid', v: inr(c.totalPaidPaise), cls: 'bg-primary-50', t: 'text-primary-600', b: 'text-primary-700' },
                { l: 'Last Payment', v: inr(c.lastPaymentPaise ?? 0), cls: 'bg-success-50', t: 'text-success-600', b: 'text-success-700' },
                { l: 'Payments', v: String(c.paymentsCount), cls: 'bg-secondary-50', t: 'text-secondary-600', b: 'text-secondary-700' },
                { l: 'Pending', v: String(c.pendingOrders), cls: 'bg-warning-50', t: 'text-warning-600', b: 'text-warning-700' },
              ].map((x) => (
                <div key={x.l} className={cn('p-2 sm:p-3 rounded-lg sm:rounded-xl', x.cls)}>
                  <p className={cn('text-[10px] font-bold mb-0.5', x.t)}>{x.l}</p>
                  <p className={cn('text-sm sm:text-base font-bold', x.b)}>{x.v}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
