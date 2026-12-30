import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  ArrowRight, BarChart3, Boxes, Check, ClipboardList, FileText, History, Lock, MessageCircle, QrCode, Receipt, Ruler, ShieldCheck, Users,
} from 'lucide-react';
import { TRIAL_ORDER_LIMIT } from '@bw/domain';
import { MarketingFooter, MarketingHeader } from '@/components/marketing/site-chrome';

export const metadata: Metadata = {
  title: { absolute: 'BoutiqueWare: run your boutique from one place' },
  description: 'Orders and measurements, production with QR job cards, billing, WhatsApp updates, staff and payroll for boutiques and tailoring shops.',
};

const FEATURES = [
  { icon: Ruler, title: 'Orders and measurements', text: 'Take an order with every garment, its measurements, fabric, photos and the advance in one flow. Saved size profiles make repeat customers quick.' },
  { icon: QrCode, title: 'Production with QR job cards', text: 'Each garment gets a job card. Staff scan its QR code to finish a stage, so you always know what is in cutting, stitching or finishing.' },
  { icon: Receipt, title: 'Billing and invoices', text: 'Lock the final price, raise an invoice with discount and tax, collect payments by cash, UPI, card or bank transfer, and share a link the customer can open.' },
  { icon: MessageCircle, title: 'WhatsApp updates', text: 'Order confirmations, payment receipts and ready-for-delivery messages go out from your own templates, with one-tap WhatsApp chat from any order.' },
  { icon: Users, title: 'Staff, attendance and payroll', text: 'Keep tailors, cutting masters and helpers in one place, mark attendance and leave, and generate salary with slips each month.' },
  { icon: Boxes, title: 'Fabrics, inventory and sourcing', text: 'Track fabric and item stock, vendors and outsourced work, and see what needs reordering before it runs out.' },
  { icon: BarChart3, title: 'Reports and banking', text: 'Sales, finance, production, staff performance, customer and inventory reports, plus an income and expense ledger with CSV export.' },
  { icon: History, title: 'Activity log and notifications', text: 'Every change is recorded with who made it and when, and new orders, payments and finished stages show up as notifications.' },
];

const STEPS = [
  { icon: ClipboardList, title: 'Take the order', text: 'Customer, garments, measurements, delivery date and advance. The customer gets a WhatsApp confirmation with a link to their order card.' },
  { icon: QrCode, title: 'Track production', text: 'Assign stages to your staff. Each scan of the job card moves the garment on, and the customer can follow its progress.' },
  { icon: FileText, title: 'Bill and deliver', text: 'Raise the invoice, collect the balance and send the ready-for-delivery message. Mark it delivered and it is in your reports.' },
];

const TRUST = [
  { icon: Lock, title: 'Your shop’s data stays yours', text: 'Every shop’s records are kept apart from every other shop’s at the database level.' },
  { icon: ShieldCheck, title: 'Exact money', text: 'Prices, payments and salaries are calculated in whole paise, so totals always add up.' },
  { icon: History, title: 'A full history', text: 'The activity log shows every change, so nothing is lost or edited without a trace.' },
];

/** Public landing page. Signed-in owners go straight to their dashboard. */
export default async function Root() {
  const jar = await cookies();
  if (jar.has('better-auth.session_token') || jar.has('__Secure-better-auth.session_token')) redirect('/app/dashboard');

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <MarketingHeader />
      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden bg-primary-900 text-white">
          <div aria-hidden className="absolute -left-32 -top-32 h-96 w-96 rounded-full border border-white/10" />
          <div aria-hidden className="absolute -bottom-40 right-0 h-[28rem] w-[28rem] rounded-full border border-white/10 bg-white/[0.03]" />
          <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 sm:px-6 md:py-24 lg:grid-cols-[1.1fr_1fr]">
            <div>
              <p className="mb-4 flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.2em] text-accent-300">
                <span aria-hidden className="h-px w-8 bg-accent-400/60" /> For boutiques and tailoring shops
              </p>
              <h1 className="text-4xl font-bold leading-tight tracking-tight sm:text-5xl">Run your boutique from one place</h1>
              <p className="mt-5 max-w-xl text-lg text-primary-100">
                Orders and measurements, production with QR job cards, billing, WhatsApp updates, staff and payroll: everything your shop does every day, in one app.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/signup" className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 font-semibold text-primary-900 shadow-sm hover:bg-primary-50">
                  Start free trial <ArrowRight size={18} aria-hidden />
                </Link>
                <Link href="/pricing" className="inline-flex items-center gap-2 rounded-xl border border-white/30 px-5 py-3 font-semibold text-white hover:bg-white/10">See pricing</Link>
              </div>
              <p className="mt-4 text-sm text-primary-200">Your first {TRIAL_ORDER_LIMIT} orders are free, with every feature. Works on phone, tablet and computer.</p>
            </div>

            {/* Illustration of the order card a customer receives (sample content, not real data) */}
            <figure aria-label="Example of a customer's order card" className="mx-auto w-full max-w-md rounded-2xl bg-white p-5 text-ink-800 shadow-2xl ring-1 ring-black/5">
              <div className="flex items-start justify-between border-b border-ink-100 pb-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Order card</p>
                  <p className="font-mono text-lg font-bold text-ink-900">18122026-0004</p>
                </div>
                <span className="rounded-full bg-primary-50 px-2.5 py-0.5 text-xs font-bold text-primary-700">In progress</span>
              </div>
              <div className="py-4">
                <p className="font-bold text-ink-900">Silk blouse</p>
                <p className="text-xs text-ink-500">Blouse · Princess cut</p>
                <p className="mt-3 text-sm font-semibold text-secondary-700">Now: Stitching</p>
                <ol className="mt-3 flex items-center" aria-label="Stages">
                  {[['Cutting', 'done'], ['Stitching', 'now'], ['Finishing', 'next'], ['Trial', 'next']].map(([s, st], i, a) => (
                    <li key={s} className="flex flex-1 items-center last:flex-none">
                      <span className="flex flex-col items-center gap-1">
                        <span className={`flex h-7 w-7 items-center justify-center rounded-full border-2 text-[10px] font-bold ${st === 'done' ? 'border-success-500 bg-success-500 text-white' : st === 'now' ? 'border-secondary-500 bg-secondary-600 text-white ring-4 ring-secondary-200/70' : 'border-ink-200 bg-ink-50 text-ink-500'}`}>
                          {st === 'done' ? <Check size={13} strokeWidth={3} aria-hidden /> : i + 1}
                        </span>
                        <span className="text-[10px] font-bold text-ink-600">{s}</span>
                      </span>
                      {i < a.length - 1 && <span aria-hidden className={`mx-1 mb-4 h-0.5 flex-1 ${st === 'done' ? 'bg-success-400' : 'bg-ink-200'}`} />}
                    </li>
                  ))}
                </ol>
              </div>
              <div className="grid grid-cols-4 gap-2 border-t border-ink-100 pt-3">
                {[['Bust', '36'], ['Waist', '30'], ['Shoulder', '14'], ['Sleeve', '11']].map(([k, v]) => (
                  <div key={k} className="rounded-lg border border-ink-200 p-2">
                    <p className="text-[10px] font-semibold text-ink-500">{k}</p>
                    <p className="text-sm font-bold text-ink-900">{v}</p>
                  </div>
                ))}
              </div>
              <figcaption className="mt-3 text-center text-[11px] text-ink-400">What your customer sees from their WhatsApp link</figcaption>
            </figure>
          </div>
        </section>

        {/* Features */}
        <section id="features" aria-labelledby="features-title" className="scroll-mt-16 bg-ink-50 py-16 md:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-2xl">
              <h2 id="features-title" className="text-3xl font-bold tracking-tight text-ink-900">Everything a boutique runs on</h2>
              <p className="mt-3 text-ink-600">Built around how tailoring shops work: an order is many garments, each garment moves through stages, and the bill is final only when the work is.</p>
            </div>
            <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {FEATURES.map((f) => (
                <li key={f.title} className="rounded-2xl border border-ink-200 bg-white p-5 shadow-sm">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-50 text-primary-700"><f.icon size={20} aria-hidden /></span>
                  <h3 className="mt-4 font-bold text-ink-900">{f.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-ink-600">{f.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" aria-labelledby="how-title" className="scroll-mt-16 py-16 md:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 id="how-title" className="text-3xl font-bold tracking-tight text-ink-900">From order to delivery</h2>
            <ol className="mt-10 grid gap-6 md:grid-cols-3">
              {STEPS.map((s, i) => (
                <li key={s.title} className="relative rounded-2xl border border-ink-200 p-6">
                  <span className="absolute -top-3 left-6 rounded-full bg-accent-600 px-2.5 py-0.5 text-xs font-bold text-white">Step {i + 1}</span>
                  <s.icon size={24} className="text-accent-600" aria-hidden />
                  <h3 className="mt-3 text-lg font-bold text-ink-900">{s.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-ink-600">{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Trust */}
        <section aria-labelledby="trust-title" className="border-y border-ink-200 bg-ink-50 py-14">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 id="trust-title" className="sr-only">Built to be trusted</h2>
            <ul className="grid gap-8 md:grid-cols-3">
              {TRUST.map((t) => (
                <li key={t.title} className="flex gap-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-primary-700 ring-1 ring-ink-200"><t.icon size={20} aria-hidden /></span>
                  <div>
                    <h3 className="font-bold text-ink-900">{t.title}</h3>
                    <p className="mt-1 text-sm text-ink-600">{t.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Call to action */}
        <section className="py-16 md:py-20">
          <div className="mx-auto max-w-4xl px-4 text-center sm:px-6">
            <h2 className="text-3xl font-bold tracking-tight text-ink-900">Ready to try it in your shop?</h2>
            <p className="mx-auto mt-3 max-w-xl text-ink-600">Set up your shop, add your first order and send your first job card in a few minutes.</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link href="/signup" className="inline-flex items-center gap-2 rounded-xl bg-primary-700 px-5 py-3 font-semibold text-white shadow-sm hover:bg-primary-800">Start free trial <ArrowRight size={18} aria-hidden /></Link>
              <Link href="/pricing" className="inline-flex items-center gap-2 rounded-xl border border-ink-300 px-5 py-3 font-semibold text-ink-700 hover:border-primary-300 hover:text-primary-700">Compare plans</Link>
            </div>
          </div>
        </section>
      </main>
      <MarketingFooter />
    </div>
  );
}
