import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, Check, Sparkles } from 'lucide-react';
import { formatINR } from '@bw/domain';
import { MarketingFooter, MarketingHeader } from '@/components/marketing/site-chrome';

export const metadata: Metadata = {
  title: 'Pricing',
  description: 'Simple monthly plans for boutiques and tailoring shops. Your first orders are free, with every feature included.',
};
// Prices come from the plan table; refresh the page at most every 5 minutes.
export const revalidate = 300;

interface Plan { plan: string; label: string; pricePaise: number; maxBranches: number; maxStaff: number; whatsappPerMonth: number; features: string[] }

async function loadPlans(): Promise<{ trialOrders: number; plans: Plan[] } | null> {
  const api = (process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '');
  try {
    const r = await fetch(`${api}/api/v1/plans`, { next: { revalidate: 300 } });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

const EVERY_PLAN = [
  'Orders, garments, measurements and size profiles',
  'Production stages with QR job cards',
  'Invoices, payments and shareable customer links',
  'WhatsApp templates and one-tap chat',
  'Staff, attendance, leave and payroll',
  'Fabrics, inventory, vendors and outsourcing',
  'Reports, banking ledger and CSV export',
  'Activity log and notifications',
];

const n = (v: number) => v.toLocaleString('en-IN');

export default async function PricingPage() {
  const data = await loadPlans();
  const paid = (data?.plans ?? []).filter((p) => p.plan !== 'trial' && p.pricePaise > 0);

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <MarketingHeader />
      <main className="flex-1">
        <section className="bg-ink-50 py-14 md:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="mx-auto max-w-2xl text-center">
              <h1 className="text-4xl font-bold tracking-tight text-ink-900">Simple monthly pricing</h1>
              <p className="mt-3 text-lg text-ink-600">Every plan has every feature. Plans differ only in branches, staff and WhatsApp messages.</p>
              {data && (
                <p data-testid="trial-note" className="mt-5 inline-flex items-center gap-2 rounded-full bg-accent-50 px-4 py-1.5 text-sm font-semibold text-accent-800 ring-1 ring-accent-200">
                  <Sparkles size={15} aria-hidden /> Your first {data.trialOrders} orders are free, with every feature
                </p>
              )}
            </div>

            {!paid.length ? (
              <div role="status" className="mx-auto mt-10 max-w-md rounded-2xl border border-ink-200 bg-white p-6 text-center shadow-sm">
                <p className="font-semibold text-ink-900">Prices are not available right now.</p>
                <p className="mt-1 text-sm text-ink-500">Please try again in a few minutes, or start your free trial and choose a plan later.</p>
                <Link href="/signup" className="mt-4 inline-flex items-center gap-2 rounded-xl bg-primary-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-primary-800">Start free trial</Link>
              </div>
            ) : (
              <ul className={`mx-auto mt-12 grid gap-5 ${paid.length >= 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'} ${paid.length < 3 ? 'max-w-3xl' : ''}`}>
                {paid.map((p) => (
                  <li key={p.plan} data-testid="plan-card" className="flex flex-col rounded-2xl border border-ink-200 bg-white p-6 shadow-sm">
                    <h2 className="text-lg font-bold text-ink-900">{p.label}</h2>
                    <p className="mt-3 flex items-baseline gap-1">
                      <span data-testid="plan-price" className="text-4xl font-bold tracking-tight text-ink-900">{formatINR(p.pricePaise)}</span>
                      <span className="text-sm font-medium text-ink-500">/ month</span>
                    </p>
                    <dl className="mt-5 space-y-2.5 border-t border-ink-100 pt-5 text-sm">
                      <div className="flex justify-between gap-3"><dt className="text-ink-600">Branches</dt><dd className="font-semibold text-ink-900">{n(p.maxBranches)}</dd></div>
                      <div className="flex justify-between gap-3"><dt className="text-ink-600">Staff</dt><dd className="font-semibold text-ink-900">{n(p.maxStaff)}</dd></div>
                      <div className="flex justify-between gap-3"><dt className="text-ink-600">WhatsApp messages / month</dt><dd className="font-semibold text-ink-900">{n(p.whatsappPerMonth)}</dd></div>
                    </dl>
                    {p.features.some((f) => !/branch|staff|whatsapp/i.test(f)) && (
                      <ul className="mt-4 space-y-2 text-sm text-ink-700">
                        {p.features.filter((f) => !/branch|staff|whatsapp/i.test(f)).map((f) => (
                          <li key={f} className="flex items-start gap-2"><Check size={16} className="mt-0.5 shrink-0 text-success-600" aria-hidden /> {f}</li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-auto pt-6">
                      <Link href="/signup" className="flex items-center justify-center gap-2 rounded-xl bg-primary-700 px-4 py-2.5 font-semibold text-white hover:bg-primary-800">
                        Start free trial <ArrowRight size={16} aria-hidden />
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-6 text-center text-sm text-ink-500">Prices are per shop, per month, in Indian rupees.</p>
          </div>
        </section>

        <section aria-labelledby="every-plan" className="py-14 md:py-20">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 sm:px-6 md:grid-cols-[1fr_1.4fr]">
            <div>
              <h2 id="every-plan" className="text-2xl font-bold tracking-tight text-ink-900">Included in every plan</h2>
              <p className="mt-2 text-ink-600">No feature is locked to a bigger plan. Choose by the size of your shop.</p>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2">
              {EVERY_PLAN.map((f) => (
                <li key={f} className="flex items-start gap-2.5 text-sm text-ink-700"><Check size={18} className="mt-0.5 shrink-0 text-success-600" aria-hidden /> {f}</li>
              ))}
            </ul>
          </div>
        </section>

        <section aria-labelledby="faq" className="border-t border-ink-200 bg-ink-50 py-14 md:py-20">
          <div className="mx-auto max-w-3xl px-4 sm:px-6">
            <h2 id="faq" className="text-2xl font-bold tracking-tight text-ink-900">Questions</h2>
            <dl className="mt-6 divide-y divide-ink-200 rounded-2xl border border-ink-200 bg-white">
              {[
                ['Who counts as staff?', 'Everyone you add under Employee Management: tailors, cutting masters, helpers and other workers. Staff do not need their own login; they complete their work by scanning job cards.'],
                ['What counts as a WhatsApp message?', 'Each message the app sends to a customer, such as an order confirmation or a payment receipt, counted per calendar month. Opening a WhatsApp chat yourself from an order is not counted.'],
                ['How does the free trial work?', 'There is no time limit: your first orders are free, with every feature. Every order you take counts, including ones you later cancel. After the last free order you can still view everything, and you choose a plan to keep adding and changing records.'],
                ['Can I change plans later?', 'Yes. You can see your usage and choose a plan from Settings in the app at any time.'],
              ].map(([q, a]) => (
                <div key={q} className="p-5">
                  <dt className="font-semibold text-ink-900">{q}</dt>
                  <dd className="mt-1.5 text-sm text-ink-600">{a}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      </main>
      <MarketingFooter />
    </div>
  );
}
