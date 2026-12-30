'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { EyeIcon, EyeOffIcon, LockIcon, MailIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { AuthShell, authButton, authInput, authLabel, FieldError, Spinner } from '@/components/auth/auth-shell';
import { ApiError, authCall } from '@/lib/api';

const schema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
  rememberMe: z.boolean(),
});
type Form = z.infer<typeof schema>;

/** Only same-site paths, so a crafted ?next= cannot send the user to another site. */
function safeNext(next: string | null): string {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/app/dashboard';
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const { register, handleSubmit, formState } = useForm<Form>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '', rememberMe: true } });
  const loading = formState.isSubmitting;

  const onSubmit = async (v: Form) => {
    setError('');
    try {
      await authCall('/sign-in/email', { email: v.email, password: v.password, rememberMe: v.rememberMe });
      router.replace(safeNext(params.get('next')));
    } catch (e) {
      const code = e instanceof ApiError ? e.code : '';
      setError(
        code === 'INVALID_EMAIL_OR_PASSWORD'
          ? 'Email or password is incorrect.'
          : code === 'EMAIL_NOT_VERIFIED'
            ? 'Please verify your email first. We sent you a link.'
            : e instanceof Error
              ? e.message
              : 'Could not sign in. Please try again.',
      );
    }
  };

  return (
    <AuthShell
      title="Welcome Back! 👋"
      subtitle="Access your dashboard using your credentials."
      footer={
        <p className="mt-6 text-center text-sm text-ink-500 font-medium">
          New to BoutiqueWare?{' '}
          <Link href="/signup" className="font-bold text-primary-600 hover:text-primary-700 hover:underline">
            Start your free trial
          </Link>
        </p>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 sm:space-y-5" noValidate>
        {error && <div className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm font-semibold text-danger-700" role="alert">{error}</div>}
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
            <input
              id="password"
              type={show ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="••••••••"
              className={`${authInput} pr-12`}
              disabled={loading}
              {...register('password')}
            />
            <button
              type="button"
              className="absolute right-4 top-1/2 -translate-y-1/2 text-ink-500 hover:text-primary-600 transition-colors"
              onClick={() => setShow((s) => !s)}
              aria-label={show ? 'Hide password' : 'Show password'}
            >
              {show ? <EyeOffIcon size={20} /> : <EyeIcon size={20} />}
            </button>
          </div>
          <FieldError message={formState.errors.password?.message} />
        </div>

        <div className="flex flex-col xs:flex-row xs:items-center justify-between text-sm gap-3 xs:gap-0">
          <label className="flex items-center cursor-pointer group">
            <input type="checkbox" className="h-4 w-4 text-primary-600 border-ink-300 rounded focus:ring-primary-500" disabled={loading} {...register('rememberMe')} />
            <span className="ml-2 text-ink-600 group-hover:text-ink-900 transition-colors font-medium text-xs sm:text-sm">Remember me</span>
          </label>
          <Link href="/forgot-password" className="font-bold text-primary-600 hover:text-primary-700 hover:underline text-xs sm:text-sm">
            Forgot password?
          </Link>
        </div>

        <button type="submit" disabled={loading} className={authButton}>
          {loading ? (
            <span className="flex items-center justify-center gap-3">
              <Spinner />
              Authenticating...
            </span>
          ) : (
            'Sign In'
          )}
        </button>
      </form>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
