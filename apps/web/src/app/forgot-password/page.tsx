'use client';

import { MailIcon } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { AuthShell, authButton, authInput, authLabel, Spinner } from '@/components/auth/auth-shell';
import { authCall } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter a valid email address');
    setBusy(true);
    setError('');
    try {
      await authCall('/request-password-reset', { email: email.trim(), redirectTo: '/reset-password' });
    } catch {
      // Same message either way, so the page does not reveal which emails have accounts.
    } finally {
      setBusy(false);
      setSent(true);
    }
  };

  return (
    <AuthShell
      title="Forgot password?"
      subtitle={sent ? 'If an account exists for that email, a reset link is on its way.' : 'Enter your email and we will send you a reset link.'}
      footer={
        <p className="mt-6 text-center text-sm font-medium">
          <Link href="/login" className="font-bold text-primary-600 hover:underline">
            Back to sign in
          </Link>
        </p>
      }
    >
      {!sent && (
        <form onSubmit={submit} className="space-y-5" noValidate>
          <div>
            <label htmlFor="email" className={authLabel}>
              Email Address <span className="text-danger-500">*</span>
            </label>
            <div className="relative">
              <MailIcon className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-500" size={18} />
              <input id="email" type="email" autoComplete="email" placeholder="name@company.com" className={authInput} value={email} onChange={(e) => setEmail(e.target.value)} disabled={busy} />
            </div>
            {error && <p className="mt-1.5 text-xs font-semibold text-danger-600">{error}</p>}
          </div>
          <button type="submit" disabled={busy} className={authButton}>
            {busy ? (
              <span className="flex items-center justify-center gap-3">
                <Spinner />
                Sending...
              </span>
            ) : (
              'Send Reset Link'
            )}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
