import { CheckCircle2 } from 'lucide-react';

const FEATURES = ['Orders, measurements and QR job cards', 'Production tracking for every garment', 'Billing, banking and payroll', 'WhatsApp updates to customers'];

/**
 * Live login layout: branding panel on the left (md and up), form card on the right. The panel
 * shows the product, not a shop, because the shop is only known after sign-in.
 */
export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="min-h-screen grid grid-cols-1 md:grid-cols-2 font-sans">
      <div className="hidden md:flex bg-primary-900 items-center justify-center p-12 relative overflow-hidden">
        <div className="absolute -top-28 -left-28 h-80 w-80 rounded-full border border-white/10" />
        <div className="absolute -top-16 -left-16 h-56 w-56 rounded-full border border-white/5" />
        <div className="absolute -bottom-36 -right-24 h-[26rem] w-[26rem] rounded-full bg-white/[0.03] border border-white/10" />
        <div className="max-w-md relative z-10 text-center flex flex-col items-center">
          <div className="mb-8 flex h-20 w-20 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/20 text-3xl font-bold text-white">B</div>
          <h2 className="font-serif text-5xl lg:text-6xl text-white tracking-wide whitespace-nowrap">BoutiqueWare</h2>
          <div className="flex items-center justify-center gap-3 mt-3 mb-8">
            <div className="h-px w-12 bg-accent-400/60" />
            <span className="text-accent-300 text-sm font-medium tracking-[0.2em] uppercase">Run your boutique</span>
            <div className="h-px w-12 bg-accent-400/60" />
          </div>
          <div className="border border-white/15 bg-white/5 text-white px-8 py-4 rounded-2xl mb-10 w-72 text-center">
            <p className="text-lg italic border-b border-white/15 pb-1 mb-1 font-serif text-primary-100">Made for</p>
            <p className="text-xs font-semibold uppercase tracking-[0.2em]">Boutiques &amp; Tailoring</p>
          </div>
          <ul className="space-y-3 text-left">
            {FEATURES.map((f) => (
              <li key={f} className="flex items-center gap-3 text-base font-medium text-primary-50">
                <CheckCircle2 size={20} className="text-accent-400 flex-shrink-0" />
                {f}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="flex items-start md:items-center justify-center bg-ink-50 p-4 sm:p-6 md:p-8 min-h-screen md:min-h-0">
        <div className="w-full max-w-[420px] bg-white p-6 sm:p-8 md:p-10 rounded-2xl shadow-lg border border-ink-200 mt-4 md:mt-0">
          <div className="md:hidden flex justify-center mb-6">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary-900 text-2xl font-bold text-white">B</div>
          </div>
          <div className="mb-6 md:mb-8 text-center md:text-left">
            <h1 className="text-2xl sm:text-3xl font-bold text-ink-900 mb-2 tracking-tight">{title}</h1>
            <p className="text-sm sm:text-base text-ink-500 font-medium">{subtitle}</p>
          </div>
          {children}
          {footer}
          <p className="mt-6 text-center text-[10px] text-ink-500 border-t border-ink-100 pt-4 font-medium">
            &copy; {new Date().getFullYear()} BoutiqueWare. All rights reserved.
          </p>
        </div>
      </div>
    </div>
  );
}

export const authInput =
  'w-full pl-12 pr-4 py-3 sm:py-3.5 bg-ink-50 border border-ink-200 rounded-xl focus:ring-4 focus:ring-primary-500/10 focus:border-primary-500 outline-none transition-all font-medium text-sm sm:text-base disabled:opacity-60';
export const authLabel = 'block text-xs font-semibold uppercase text-ink-600 mb-2 tracking-wider';
export const authButton =
  'w-full bg-primary-700 hover:bg-primary-800 text-white py-3.5 sm:py-4 rounded-xl font-semibold shadow-sm transition-all active:scale-[0.99] text-sm sm:text-base disabled:opacity-70 disabled:cursor-not-allowed';

export function Spinner() {
  return (
    <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" aria-hidden="true">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
    </svg>
  );
}

export function FieldError({ message }: { message?: string }) {
  return message ? <p className="mt-1.5 text-xs font-semibold text-danger-600">{message}</p> : null;
}
