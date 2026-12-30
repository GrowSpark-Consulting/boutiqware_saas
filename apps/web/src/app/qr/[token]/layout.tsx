import type { Metadata } from 'next';

// The link carries the job's secret token: keep it out of search results and out of Referer headers.
export const metadata: Metadata = {
  title: 'Job card',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function QrLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
