import type { Metadata } from 'next';

// The link carries the order's secret token: keep it out of search results and out of Referer headers.
export const metadata: Metadata = {
  title: 'Order card',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function OrderCardLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
