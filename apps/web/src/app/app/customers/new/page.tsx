'use client';

import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { post } from '@/lib/api';
import { CustomerForm, customerPayload } from '@/components/customers/customer-form';

export default function AddCustomerPage() {
  const router = useRouter();
  const qc = useQueryClient();
  // Opened from the order form ("+ Create new customer"): go back there with the new customer.
  const fromOrder = () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('returnTo') === 'order';
  const cancel = () => router.push(fromOrder() ? '/app/orders/new' : '/app/customers');
  return (
    <div className="max-w-4xl mx-auto">
      <div className="flex items-center justify-between bg-white p-4 sm:p-6 rounded-2xl shadow-sm border border-ink-100 mb-6">
        <div>
          <div className="flex items-center gap-2 text-sm text-ink-500 mb-1">
            <span onClick={cancel} className="hover:text-primary-600 cursor-pointer transition-colors">Customers</span>
            <ChevronRight size={14} />
            <span className="text-primary-600 font-bold">Add New Customer</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-ink-800 tracking-tight">Add Customer</h1>
        </div>
        <button onClick={cancel} className="p-3 hover:bg-ink-100 rounded-xl transition-all" title="Close" aria-label="Close">
          <X size={20} className="text-ink-500" />
        </button>
      </div>
      <CustomerForm
        submitLabel="Create Customer"
        busyLabel="Creating..."
        onCancel={cancel}
        onSubmit={async (v) => {
          const c = await post<{ id: string; code: string }>('/customers', customerPayload(v));
          toast.success(`Customer ${c.code} created`);
          await qc.invalidateQueries({ queryKey: ['customers'] });
          router.push(fromOrder() ? `/app/orders/new?customerId=${c.id}` : `/app/customers/${c.id}`);
        }}
      />
    </div>
  );
}
