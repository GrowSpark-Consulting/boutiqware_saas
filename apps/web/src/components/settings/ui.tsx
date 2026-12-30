'use client';

import { type ReactNode } from 'react';
import { AlertCircle, Loader2, Save } from 'lucide-react';
import { cn } from '@/lib/utils';

export const labelCls = 'block text-[10px] sm:text-xs font-bold uppercase text-ink-500 mb-1 sm:mb-2 tracking-wider';

export const inputCls = (err?: string | null) =>
  cn(
    'w-full px-3 sm:px-4 py-3 bg-ink-50 border rounded-lg sm:rounded-xl focus:ring-2 sm:focus:ring-4 focus:ring-primary-500/10 focus:border-primary-500 outline-none transition-all font-medium text-sm sm:text-base disabled:opacity-60',
    err ? 'border-danger-300 bg-danger-50' : 'border-ink-200',
  );

/** White section card with a heading, used by every settings tab. */
export function Card({ title, hint, icon, children, className }: { title: string; hint?: ReactNode; icon?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('bg-white rounded-2xl shadow-sm border border-ink-100 overflow-hidden', className)}>
      <div className="px-4 sm:px-6 py-4 border-b border-ink-100 flex items-start gap-3">
        {icon && <div className="mt-0.5 text-primary-600">{icon}</div>}
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-bold text-ink-800 tracking-tight">{title}</h2>
          {hint && <p className="text-xs sm:text-sm text-ink-500 mt-0.5">{hint}</p>}
        </div>
      </div>
      <div className="p-4 sm:p-6">{children}</div>
    </section>
  );
}

export function Field({ label, error, hint, children, className }: { label: string; error?: string | null; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label className={labelCls}>{label}</label>
      {children}
      {hint && !error && <p className="text-[11px] sm:text-xs text-ink-500 mt-1">{hint}</p>}
      {error && (
        <p className="text-danger-500 text-[10px] sm:text-xs mt-1 flex items-center gap-1">
          <AlertCircle size={10} /> {error}
        </p>
      )}
    </div>
  );
}

export function SaveButton({ busy, disabled, label = 'Save Changes', onClick, type = 'submit' }: { busy?: boolean; disabled?: boolean; label?: string; onClick?: () => void; type?: 'submit' | 'button' }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={busy || disabled}
      className="px-6 py-3 bg-primary-600 hover:bg-primary-700 text-white rounded-xl font-semibold shadow-lg transition-all active:scale-[0.98] disabled:opacity-50 disabled:shadow-none flex items-center justify-center gap-2 text-sm"
    >
      {busy ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
      {busy ? 'Saving...' : label}
    </button>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn('relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50', checked ? 'bg-primary-600' : 'bg-ink-300')}
    >
      <span className={cn('inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform', checked ? 'translate-x-5' : 'translate-x-0.5')} />
    </button>
  );
}

export function Badge({ tone, children }: { tone: 'green' | 'amber' | 'red' | 'blue' | 'slate'; children: ReactNode }) {
  const t = {
    green: 'bg-success-50 text-success-700 border-success-200',
    amber: 'bg-warning-50 text-warning-700 border-warning-200',
    red: 'bg-danger-50 text-danger-700 border-danger-200',
    blue: 'bg-primary-50 text-primary-700 border-primary-200',
    slate: 'bg-ink-50 text-ink-600 border-ink-200',
  }[tone];
  return <span className={cn('inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide border', t)}>{children}</span>;
}
