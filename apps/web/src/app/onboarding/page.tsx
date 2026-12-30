'use client';

import { TRIAL_ORDER_LIMIT } from '@bw/domain';
import { onboardingBranch, onboardingOrganization } from '@bw/contracts';
import { STAFF_TYPE_LABEL, STAFF_TYPES, type StaffType } from '@bw/domain';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Check, ChevronLeft, LogOut, Plus, Shirt, Sparkles, Store, Trash2, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Spinner } from '@/components/auth/auth-shell';
import { ApiError, authCall, post } from '@/lib/api';
import { qk, useMe, type Me } from '@/lib/queries';
import { cn } from '@/lib/utils';

const STEPS = ['Shop details', 'First branch', 'Business type', 'Staff'];

const label = 'block text-xs font-bold uppercase text-ink-500 mb-2 tracking-wider';
const input =
  'w-full px-4 py-3 bg-ink-50 border border-ink-200 rounded-xl focus:ring-4 focus:ring-primary-500/10 focus:border-primary-500 outline-none transition-all font-medium text-sm disabled:opacity-60';
const primary =
  'inline-flex items-center justify-center gap-2 bg-primary-600 hover:bg-primary-700 text-white px-6 py-3 rounded-xl font-semibold text-sm shadow-lg transition-all active:scale-[0.98] disabled:opacity-70 disabled:cursor-not-allowed';
const secondary = 'inline-flex items-center gap-1 px-4 py-3 rounded-xl text-sm font-bold text-ink-600 hover:bg-ink-100 transition-colors';

function errorText(e: unknown) {
  return e instanceof ApiError || e instanceof Error ? e.message : 'Something went wrong. Please try again.';
}

function Err({ message }: { message?: string }) {
  return message ? <p className="mt-1.5 text-xs font-semibold text-danger-600">{message}</p> : null;
}

function Alert({ message }: { message: string }) {
  return message ? (
    <div className="mb-5 rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm font-semibold text-danger-700" role="alert">
      {message}
    </div>
  ) : null;
}

// ---------------- step 1 ----------------
type ShopForm = z.input<typeof onboardingOrganization>;

function ShopStep({ me, onDone }: { me: Me; onDone: () => Promise<void> }) {
  const [error, setError] = useState('');
  const s = me.settings;
  const { register, handleSubmit, formState } = useForm<ShopForm>({
    resolver: zodResolver(onboardingOrganization),
    defaultValues: {
      shopName: me.organization?.name ?? '',
      ownerName: s?.ownerName ?? me.user.name ?? '',
      phone: s?.phone ?? '',
      email: s?.email ?? me.user.email ?? '',
      address: s?.address ?? '',
      gstin: s?.gstin ?? '',
    },
  });
  const busy = formState.isSubmitting;
  const submit = async (v: ShopForm) => {
    setError('');
    try {
      await post('/onboarding/organization', { ...v, address: v.address || null, gstin: v.gstin || null });
      await onDone();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <form onSubmit={handleSubmit(submit)} noValidate>
      <Alert message={error} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <div className="sm:col-span-2">
          <label htmlFor="shopName" className={label}>
            Shop name <span className="text-danger-500">*</span>
          </label>
          <input id="shopName" className={input} placeholder="As customers know it" disabled={busy} {...register('shopName')} />
          <p className="mt-1.5 text-xs text-ink-500">Shown in your sidebar, invoices, order cards and WhatsApp messages.</p>
          <Err message={formState.errors.shopName && 'Enter your shop name (at least 2 letters)'} />
        </div>
        <div>
          <label htmlFor="ownerName" className={label}>
            Your name <span className="text-danger-500">*</span>
          </label>
          <input id="ownerName" className={input} disabled={busy} {...register('ownerName')} />
          <Err message={formState.errors.ownerName && 'Enter your name'} />
        </div>
        <div>
          <label htmlFor="phone" className={label}>
            Shop phone <span className="text-danger-500">*</span>
          </label>
          <input id="phone" type="tel" className={input} placeholder="98765 43210" disabled={busy} {...register('phone')} />
          <Err message={formState.errors.phone?.message} />
        </div>
        <div>
          <label htmlFor="email" className={label}>
            Shop email <span className="text-danger-500">*</span>
          </label>
          <input id="email" type="email" className={input} disabled={busy} {...register('email')} />
          <Err message={formState.errors.email && 'Enter a valid email address'} />
        </div>
        <div>
          <label htmlFor="gstin" className={label}>
            GSTIN <span className="font-semibold normal-case tracking-normal text-ink-500">(optional)</span>
          </label>
          <input id="gstin" className={cn(input, 'uppercase')} placeholder="For GST invoices" disabled={busy} {...register('gstin')} />
          <Err message={formState.errors.gstin && 'GSTIN is too long'} />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="address" className={label}>
            Address <span className="font-semibold normal-case tracking-normal text-ink-500">(optional)</span>
          </label>
          <textarea id="address" rows={2} className={input} disabled={busy} {...register('address')} />
        </div>
      </div>
      <div className="mt-8 flex justify-end">
        <button type="submit" className={primary} disabled={busy}>
          {busy && <Spinner />} Continue
        </button>
      </div>
    </form>
  );
}

// ---------------- step 2 ----------------
type BranchForm = z.input<typeof onboardingBranch>;

function BranchStep({ me, onBack, onDone }: { me: Me; onBack: () => void; onDone: () => Promise<void> }) {
  const [error, setError] = useState('');
  const b = me.branches[0];
  const { register, handleSubmit, formState } = useForm<BranchForm>({
    resolver: zodResolver(onboardingBranch),
    defaultValues: { name: b?.name ?? 'Main branch', address: b?.address ?? me.settings?.address ?? '', phone: b?.phone ?? me.settings?.phone ?? '' },
  });
  const busy = formState.isSubmitting;
  const submit = async (v: BranchForm) => {
    setError('');
    try {
      await post('/onboarding/branch', { name: v.name, address: v.address || null, phone: v.phone || null });
      await onDone();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <form onSubmit={handleSubmit(submit)} noValidate>
      <Alert message={error} />
      <p className="mb-5 text-sm text-ink-500">Orders, staff and daily capacity are kept per branch. You can add more branches later in Settings.</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <div>
          <label htmlFor="name" className={label}>
            Branch name <span className="text-danger-500">*</span>
          </label>
          <input id="name" className={input} placeholder="e.g. the area name" disabled={busy} {...register('name')} />
          <Err message={formState.errors.name && 'Enter a branch name'} />
        </div>
        <div>
          <label htmlFor="bphone" className={label}>
            Branch phone <span className="font-semibold normal-case tracking-normal text-ink-500">(optional)</span>
          </label>
          <input id="bphone" type="tel" className={input} disabled={busy} {...register('phone')} />
          <Err message={formState.errors.phone?.message} />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="baddress" className={label}>
            Branch address <span className="font-semibold normal-case tracking-normal text-ink-500">(optional)</span>
          </label>
          <textarea id="baddress" rows={2} className={input} disabled={busy} {...register('address')} />
        </div>
      </div>
      <div className="mt-8 flex items-center justify-between">
        <button type="button" onClick={onBack} className={secondary}>
          <ChevronLeft size={16} /> Back
        </button>
        <button type="submit" className={primary} disabled={busy}>
          {busy && <Spinner />} Continue
        </button>
      </div>
    </form>
  );
}

// ---------------- step 3 ----------------
const TYPES = [
  { id: 'womens', title: "Women's boutique", icon: Sparkles, items: 'Blouses, chudidar and salwar, kurtis, lehengas, gowns, saree services, alterations' },
  { id: 'mens', title: "Men's tailoring", icon: Shirt, items: 'Shirts, trousers, ethnic wear, suits and blazers, alterations' },
  { id: 'mixed', title: 'Both', icon: Store, items: "Everything from the women's and men's lists" },
] as const;

function TypeStep({ me, onBack, onDone }: { me: Me; onBack: () => void; onDone: () => Promise<void> }) {
  const [type, setType] = useState<string>(me.organization?.businessType ?? 'womens');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await post('/onboarding/seed', { businessType: type });
      await onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <Alert message={error} />
      <p className="mb-5 text-sm text-ink-500">
        We load a starting catalogue of garments with price ranges, measurement fields and measurement templates. You can change all of it later in Products and Measurements.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4" role="radiogroup" aria-label="Business type">
        {TYPES.map((t) => {
          const on = type === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => setType(t.id)}
              className={cn(
                'relative flex flex-col items-start justify-start text-left rounded-2xl border-2 p-5 transition-all',
                on ? 'border-primary-600 bg-primary-50/60 shadow-md' : 'border-ink-200 bg-white hover:border-primary-300',
              )}
            >
              {on && (
                <span className="absolute right-3 top-3 flex h-6 w-6 items-center justify-center rounded-full bg-primary-600 text-white">
                  <Check size={14} />
                </span>
              )}
              <span className={cn('mb-3 flex h-11 w-11 items-center justify-center rounded-xl', on ? 'bg-primary-600 text-white' : 'bg-ink-100 text-ink-500')}>
                <t.icon size={22} />
              </span>
              <span className="block text-base font-bold text-ink-800">{t.title}</span>
              <span className="mt-1 block text-xs leading-relaxed text-ink-500">{t.items}</span>
            </button>
          );
        })}
      </div>
      <div className="mt-8 flex items-center justify-between">
        <button type="button" onClick={onBack} className={secondary}>
          <ChevronLeft size={16} /> Back
        </button>
        <button type="button" onClick={submit} className={primary} disabled={busy}>
          {busy && <Spinner />} Continue
        </button>
      </div>
    </div>
  );
}

// ---------------- step 4 ----------------
interface StaffRow {
  name: string;
  phone: string;
  type: StaffType;
}

function StaffStep({ onBack, onFinish }: { onBack: () => void; onFinish: (staff: StaffRow[]) => Promise<void> }) {
  const [rows, setRows] = useState<StaffRow[]>([{ name: '', phone: '', type: 'tailor' }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (i: number, patch: Partial<StaffRow>) => setRows((r) => r.map((row, j) => (j === i ? { ...row, ...patch } : row)));
  const filled = rows.filter((r) => r.name.trim() || r.phone.trim());

  const finish = async (withStaff: boolean) => {
    setError('');
    const staff = withStaff ? filled : [];
    if (staff.some((r) => r.name.trim().length < 2)) return setError('Each staff member needs a name (at least 2 letters), or remove the row.');
    setBusy(true);
    try {
      await onFinish(staff);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <div>
      <Alert message={error} />
      <p className="mb-5 text-sm text-ink-500">
        Add the people who cut, stitch and finish garments, so you can assign work from day one. Staff do not need a login; they scan the QR job card. You can skip this and add them later.
      </p>
      <div className="space-y-3">
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_1fr_auto] gap-3 rounded-xl border border-ink-200 bg-ink-50/60 p-3">
            <input aria-label="Name" className={input} placeholder="Name" value={r.name} onChange={(e) => set(i, { name: e.target.value })} disabled={busy} />
            <input aria-label="Phone" type="tel" className={input} placeholder="Phone (optional)" value={r.phone} onChange={(e) => set(i, { phone: e.target.value })} disabled={busy} />
            <select aria-label="Role" className={input} value={r.type} onChange={(e) => set(i, { type: e.target.value as StaffType })} disabled={busy}>
              {STAFF_TYPES.map((t) => (
                <option key={t} value={t}>
                  {STAFF_TYPE_LABEL[t]}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setRows((rs) => (rs.length === 1 ? [{ name: '', phone: '', type: 'tailor' }] : rs.filter((_, j) => j !== i)))}
              className="flex items-center justify-center rounded-xl px-3 text-ink-500 hover:bg-danger-50 hover:text-danger-500"
              aria-label="Remove row"
              disabled={busy}
            >
              <Trash2 size={18} />
            </button>
          </div>
        ))}
      </div>
      {rows.length < 15 && (
        <button
          type="button"
          onClick={() => setRows((r) => [...r, { name: '', phone: '', type: 'tailor' }])}
          className="mt-3 inline-flex items-center gap-2 rounded-xl border border-dashed border-primary-300 px-4 py-2 text-sm font-bold text-primary-600 hover:bg-primary-50"
          disabled={busy}
        >
          <Plus size={16} /> Add another
        </button>
      )}
      <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <button type="button" onClick={onBack} className={secondary} disabled={busy}>
          <ChevronLeft size={16} /> Back
        </button>
        <div className="flex flex-col-reverse gap-3 sm:flex-row">
          <button type="button" onClick={() => finish(false)} className={cn(secondary, 'justify-center')} disabled={busy}>
            Skip for now
          </button>
          <button type="button" onClick={() => finish(true)} className={primary} disabled={busy || filled.length === 0}>
            {busy && <Spinner />} Save and finish
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------- page ----------------
export default function OnboardingPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const { data: me, isLoading, isError } = useMe();
  const [step, setStep] = useState<number | null>(null);
  const [staffSaved, setStaffSaved] = useState(false);

  // Resume where the owner left off; a finished shop goes to its dashboard.
  useEffect(() => {
    if (!me) return;
    if (me.organization?.onboardingDone) return router.replace('/app/dashboard');
    if (step === null) setStep(me.organization ? Math.min(Math.max(me.organization.onboardingStep, 1), 4) : 1);
  }, [me, step, router]);

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: qk.me });
    await qc.refetchQueries({ queryKey: qk.me });
  };
  const next = async () => {
    await refresh();
    setStep((s) => Math.min((s ?? 1) + 1, 4));
  };
  const finish = async (staff: StaffRow[]) => {
    // Staff are saved once, so a retry after a failed finish does not add them twice.
    if (staff.length && !staffSaved) {
      await post('/onboarding/staff', { staff: staff.map((s) => ({ name: s.name.trim(), phone: s.phone.trim() || null, type: s.type })) });
      setStaffSaved(true);
    }
    await post('/onboarding/complete');
    await refresh();
    router.replace('/app/dashboard');
  };
  const logout = async () => {
    try {
      await authCall('/sign-out', {});
    } finally {
      qc.clear();
      router.replace('/login');
    }
  };

  return (
    <div className="min-h-screen bg-ink-50">
      <header className="flex h-16 items-center justify-between border-b border-ink-100 bg-white/80 px-4 sm:px-8 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-600 text-sm font-bold text-white">B</div>
          <span className="text-sm font-bold uppercase tracking-widest text-ink-700">Set up your shop</span>
        </div>
        <button type="button" onClick={logout} className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold text-ink-500 hover:bg-danger-50 hover:text-danger-500">
          <LogOut size={16} /> Log out
        </button>
      </header>

      <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:py-12">
        {/* Stepper */}
        <ol className="mb-8 grid grid-cols-4 gap-2">
          {STEPS.map((s, i) => {
            const n = i + 1;
            const done = step !== null && n < step;
            const current = n === step;
            return (
              <li key={s} className="flex flex-col items-center gap-2 text-center">
                <span
                  className={cn(
                    'flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold transition-all',
                    done && 'bg-success-500 text-white',
                    current && 'bg-primary-600 text-white shadow-md',
                    !done && !current && 'bg-white text-ink-500 border border-ink-200',
                  )}
                  aria-current={current ? 'step' : undefined}
                >
                  {done ? <Check size={16} /> : n}
                </span>
                <span className={cn('text-[11px] font-bold uppercase tracking-wide', current ? 'text-ink-800' : 'text-ink-500')}>{s}</span>
              </li>
            );
          })}
        </ol>

        <div className="rounded-2xl border border-ink-100 bg-white p-6 shadow-xl sm:p-10">
          {isError && <Alert message="Could not load your account. Refresh the page to try again." />}
          {(isLoading || step === null) && !isError ? (
            <div className="flex justify-center py-16">
              <span className="h-8 w-8 animate-spin rounded-full border-4 border-primary-600 border-t-transparent" aria-label="Loading" />
            </div>
          ) : me && step !== null ? (
            <>
              <div className="mb-6 flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-50 text-primary-600">
                  {step === 1 ? <Store size={20} /> : step === 2 ? <Store size={20} /> : step === 3 ? <Shirt size={20} /> : <Users size={20} />}
                </span>
                <div>
                  <p className="text-xs font-bold uppercase tracking-widest text-ink-500">Step {step} of 4</p>
                  <h1 className="text-2xl font-bold text-ink-900">{STEPS[step - 1]}</h1>
                </div>
              </div>
              {step === 1 && <ShopStep me={me} onDone={next} />}
              {step === 2 && <BranchStep me={me} onBack={() => setStep(1)} onDone={next} />}
              {step === 3 && <TypeStep me={me} onBack={() => setStep(2)} onDone={next} />}
              {step === 4 && <StaffStep onBack={() => setStep(3)} onFinish={finish} />}
            </>
          ) : null}
        </div>
        <p className="mt-6 text-center text-xs text-ink-500">Your free trial (your first {TRIAL_ORDER_LIMIT} orders) starts when you save your shop details.</p>
      </main>
    </div>
  );
}
