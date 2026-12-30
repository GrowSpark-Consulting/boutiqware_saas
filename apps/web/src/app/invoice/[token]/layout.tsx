import type { Metadata } from 'next';

// The link carries a secret token: keep it out of search results and out of Referer headers.
export const metadata: Metadata = {
  title: 'Invoice',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function InvoiceLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
