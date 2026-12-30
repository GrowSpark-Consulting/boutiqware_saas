'use client';

import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { KeyRound, ShieldCheck, UserCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import { patch } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { qk, type Me } from '@/lib/queries';
import { Card, Field, SaveButton, inputCls } from './ui';

export function AccountTab({ user }: { user: Me['user'] }) {
  const qc = useQueryClient();
  const [p, setP] = useState({ name: user.name, email: user.email });
  const [pErr, setPErr] = useState<Record<string, string>>({});
  const profile = useMutation({
    mutationFn: (body: Record<string, unknown>) => patch('/account', body),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: qk.me });
      toast.success('Account updated');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const [w, setW] = useState({ current: '', next: '', confirm: '' });
  const [wErr, setWErr] = useState<Record<string, string>>({});
  const password = useMutation({
    mutationFn: (body: Record<string, unknown>) => patch('/account', body),
    onSuccess: () => {
      setW({ current: '', next: '', confirm: '' });
      toast.success('Password changed. Other devices were signed out.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const submitProfile = (e: FormEvent) => {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (p.name.trim().length < 2) err.name = 'Enter your name.';
    if (!/^\S+@\S+\.\S+$/.test(p.email)) err.email = 'Enter a valid email.';
    setPErr(err);
    if (Object.keys(err).length) return;
    profile.mutate({ name: p.name.trim(), email: p.email.trim() });
  };

  const submitPassword = (e: FormEvent) => {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (!w.current) err.current = 'Enter your current password.';
    if (w.next.length < 8) err.next = 'Use at least 8 characters.';
    else if (w.next === w.current) err.next = 'Choose a password different from the current one.';
    if (w.confirm !== w.next) err.confirm = 'Passwords do not match.';
    setWErr(err);
    if (Object.keys(err).length) return;
    password.mutate({ currentPassword: w.current, newPassword: w.next });
  };

  return (
    <div className="space-y-6">
      <form onSubmit={submitProfile} noValidate>
        <Card title="Your account" hint="The admin login for this shop." icon={<UserCircle size={20} />}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
            <Field label="Name" error={pErr.name}>
              <input className={inputCls(pErr.name)} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} maxLength={120} />
            </Field>
            <Field label="Login email" error={pErr.email} hint="You will use this email to sign in.">
              <input className={inputCls(pErr.email)} type="email" value={p.email} onChange={(e) => setP({ ...p, email: e.target.value })} maxLength={120} />
            </Field>
          </div>
          <div className="flex justify-end mt-5">
            <SaveButton busy={profile.isPending} disabled={p.name === user.name && p.email === user.email} />
          </div>
        </Card>
      </form>

      <form onSubmit={submitPassword} noValidate>
        <Card title="Change password" hint="You will stay signed in here; other devices are signed out." icon={<KeyRound size={20} />}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5">
            <Field label="Current password" error={wErr.current}>
              <input className={inputCls(wErr.current)} type="password" autoComplete="current-password" value={w.current} onChange={(e) => setW({ ...w, current: e.target.value })} />
            </Field>
            <Field label="New password" error={wErr.next} hint="At least 8 characters.">
              <input className={inputCls(wErr.next)} type="password" autoComplete="new-password" value={w.next} onChange={(e) => setW({ ...w, next: e.target.value })} />
            </Field>
            <Field label="Confirm new password" error={wErr.confirm}>
              <input className={inputCls(wErr.confirm)} type="password" autoComplete="new-password" value={w.confirm} onChange={(e) => setW({ ...w, confirm: e.target.value })} />
            </Field>
          </div>
          <div className="flex justify-end mt-5">
            <SaveButton busy={password.isPending} label="Change Password" disabled={!w.current && !w.next && !w.confirm} />
          </div>
        </Card>
      </form>

      <p className="text-xs text-ink-500 flex items-center gap-1.5">
        <ShieldCheck size={14} /> Passwords are stored hashed and are never shown anywhere in the app.
      </p>
    </div>
  );
}
