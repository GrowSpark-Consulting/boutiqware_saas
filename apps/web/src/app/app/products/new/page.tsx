'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** Header "Add product" shortcut: opens the add form on the Products page. */
export default function NewProductPage() {
  const router = useRouter();
  useEffect(() => router.replace('/app/products?tab=fabric&add=1'), [router]);
  return <div className="p-8 text-sm text-ink-500">Opening...</div>;
}
