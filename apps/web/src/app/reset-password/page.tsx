'use client';

import { LockIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { AuthShell, authButton, authInput, authLabel, Spinner } from '@/components/auth/auth-shell';
import { authCall } from '@/lib/api';

function ResetForm() {
  const router = useRouter();
  const token = useSearchParams().get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) return setError('Use at least 8 characters');
    if (password !== confirm) return setError('The two passwords do not match');
    setBusy(true);
    setError('');
    try {
      await authCall('/reset-password', { newPassword: password, token });
      router.replace('/login');
    } catch {
      setError('This reset link has expired or was already used. Ask for a new one.');
    } finally {
      setBusy(false);
    }
  };

  if (!token) {
    return (
      <AuthShell title="Reset link missing" subtitle="Open the link from your email again, or ask for a new one.">
        <Link href="/forgot-password" className={`${authButton} block text-center`}>
          Get a new link
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Choose a new password" subtitle="You will sign in with it from now on.">
      <form onSubmit={submit} className="space-y-5" noValidate>
        {error && <div className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm font-semibold text-danger-700" role="alert">{error}</div>}
        {[
          { id: 'password', label: 'New Password', value: password, set: setPassword },
          { id: 'confirm', label: 'Confirm Password', value: confirm, set: setConfirm },
        ].map((f) => (
          <div key={f.id}>
            <label htmlFor={f.id} className={authLabel}>
              {f.label} <span className="text-danger-500">*</span>
            </label>
            <div className="relative">
              <LockIcon className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-500" size={18} />
              <input id={f.id} type="password" autoComplete="new-password" className={authInput} value={f.value} onChange={(e) => f.set(e.target.value)} disabled={busy} />
            </div>
          </div>
        ))}
        <button type="submit" disabled={busy} className={authButton}>
          {busy ? (
            <span className="flex items-center justify-center gap-3">
              <Spinner />
              Saving...
            </span>
          ) : (
            'Save Password'
          )}
        </button>
      </form>
    </AuthShell>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetForm />
    </Suspense>
  );
}
