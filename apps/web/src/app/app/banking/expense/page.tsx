'use client';

import { Suspense } from 'react';
import { Ledger } from '@/components/banking/ledger';

export default function ExpensePage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-ink-500">Loading...</div>}>
      <Ledger type="expense" />
    </Suspense>
  );
}
