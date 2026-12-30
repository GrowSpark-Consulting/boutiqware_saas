'use client';

import { TRIAL_ORDER_LIMIT } from '@bw/domain';
import { zodResolver } from '@hookform/resolvers/zod';
import { EyeIcon, EyeOffIcon, LockIcon, MailIcon, UserIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AuthShell, authButton, authInput, authLabel, FieldError, Spinner } from '@/components/auth/auth-shell';
import { ApiError, authCall } from '@/lib/api';

const schema = z.object({
  name: z.string().trim().min(2, 'Enter your name'),
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(8, 'Use at least 8 characters'),
});
type Form = z.infer<typeof schema>;

/** New shop owner: account first, then the onboarding wizard creates the shop (free trial: first 50 orders). */
export default function SignupPage() {
  const router = useRouter();
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [checkEmail, setCheckEmail] = useState('');
  const { register, handleSubmit, formState } = useForm<Form>({ resolver: zodResolver(schema), defaultValues: { name: '', email: '', password: '' } });
  const loading = formState.isSubmitting;

  const onSubmit = async (v: Form) => {
    setError('');
    try {
      const res = await authCall<{ token: string | null }>('/sign-up/email', { ...v, callbackURL: '/onboarding' });
      // No session token means the email must be verified first.
      if (res?.token) router.replace('/onboarding');
      else setCheckEmail(v.email);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : '';
      setError(code.includes('USER_ALREADY_EXISTS') ? 'An account with this email already exists. Sign in instead.' : e instanceof Error ? e.message : 'Could not create your account.');
    }
  };

  if (checkEmail) {
    return (
      <AuthShell title="Check your email" subtitle={`We sent a verification link to ${checkEmail}. Open it to set up your shop.`}>
        <Link href="/login" className={`${authButton} block text-center`}>
          Back to sign in
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Start your free trial"
      subtitle={`Your first ${TRIAL_ORDER_LIMIT} orders are free. No card needed.`}
      footer={
        <p className="mt-6 text-center text-sm text-ink-500 font-medium">
          Already have an account?{' '}
          <Link href="/login" className="font-bold text-primary-600 hover:text-primary-700 hover:underline">
            Sign in
          </Link>
        </p>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 sm:space-y-5" noValidate>
        {error && <div className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm font-semibold text-danger-700" role="alert">{error}</div>}
        <div>
          <label htmlFor="name" className={authLabel}>
            Your Name <span className="text-danger-500">*</span>
          </label>
          <div className="relative">
            <UserIcon className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-500" size={18} />
            <input id="name" autoComplete="name" placeholder="Full name" className={authInput} disabled={loading} {...register('name')} />
          </div>
          <FieldError message={formState.errors.name?.message} />
        </div>
        <div>
          <label htmlFor="email" className={authLabel}>
            Email Address <span className="text-danger-500">*</span>
          </label>
          <div className="relative">
            <MailIcon className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-500" size={18} />
            <input id="email" type="email" autoComplete="email" placeholder="name@company.com" className={authInput} disabled={loading} {...register('email')} />
          </div>
          <FieldError message={formState.errors.email?.message} />
        </div>
        <div>
          <label htmlFor="password" className={authLabel}>
            Password <span className="text-danger-500">*</span>
          </label>
          <div className="relative">
            <LockIcon className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-500" size={18} />
            <input id="password" type={show ? 'text' : 'password'} autoComplete="new-password" placeholder="At least 8 characters" className={`${authInput} pr-12`} disabled={loading} {...register('password')} />
            <button type="button" className="absolute right-4 top-1/2 -translate-y-1/2 text-ink-500 hover:text-primary-600" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>
              {show ? <EyeOffIcon size={20} /> : <EyeIcon size={20} />}
            </button>
          </div>
          <FieldError message={formState.errors.password?.message} />
        </div>
        <button type="submit" disabled={loading} className={authButton}>
          {loading ? (
            <span className="flex items-center justify-center gap-3">
              <Spinner />
              Creating account...
            </span>
          ) : (
            'Create Account'
          )}
        </button>
      </form>
    </AuthShell>
  );
}
