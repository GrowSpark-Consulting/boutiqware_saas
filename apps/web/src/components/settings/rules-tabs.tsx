'use client';

import { useState, type FormEvent } from 'react';
import { Award, QrCode, RotateCcw, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import { DEFAULT_CRM_RULES, formatINR, paiseToRupees, rupeesToPaise } from '@bw/domain';
import type { Me } from '@/lib/queries';
import { Card, Field, SaveButton, Toggle, inputCls } from './ui';
import { useSaveSettings } from './shop-tabs';

type Settings = NonNullable<Me['settings']>;

/** QR scan PIN: when on, staff must enter a 4-digit PIN after scanning a job QR. */
export function ScanTab({ settings }: { settings: Settings }) {
  const save = useSaveSettings('Scan settings saved');
  const [required, setRequired] = useState(settings.scanPinRequired);
  const [pin, setPin] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const needsPin = required && !settings.scanPinSet && !pin;
  const dirty = required !== settings.scanPinRequired || pin.length > 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (pin && !/^\d{4}$/.test(pin)) return setErr('PIN must be exactly 4 digits.');
    if (needsPin) return setErr('Set a 4-digit PIN to turn this on.');
    setErr(null);
    save.mutate({ scanPinRequired: required, ...(pin ? { scanPin: pin } : {}) }, { onSuccess: () => setPin('') });
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <Card title="Production QR scanning" hint="Each job card has a QR code. Workers scan it to start and finish a stage without logging in." icon={<QrCode size={20} />}>
        <div className="space-y-5">
          <label className="flex items-start gap-3">
            <Toggle checked={required} onChange={setRequired} label="Require PIN on scan" />
            <span>
              <span className="block font-bold text-ink-800 text-sm">Ask for a PIN before a scan changes anything</span>
              <span className="block text-xs text-ink-500 mt-0.5">Stops anyone who finds a printed job card from moving the job along.</span>
            </span>
          </label>
          <Field label={settings.scanPinSet ? 'Change PIN (leave empty to keep the current one)' : 'Set a 4-digit PIN'} error={err} hint={settings.scanPinSet ? 'A PIN is set. It is stored hashed and cannot be viewed.' : undefined}>
            <input
              className={inputCls(err) + ' sm:max-w-xs tracking-[0.5em] font-bold'}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              inputMode="numeric"
              autoComplete="off"
              placeholder="••••"
              type="password"
            />
          </Field>
        </div>
      </Card>
      <div className="flex justify-end">
        <SaveButton busy={save.isPending} disabled={!dirty} />
      </div>
    </form>
  );
}

const NUMBER_FIELDS = [
  { key: 'inactiveDays', label: 'Inactive after (days)', hint: 'No order in this many days marks a customer Inactive.' },
  { key: 'newDays', label: 'New customer for (days)', hint: 'Customers who joined within this period are New.' },
  { key: 'vipDeliveredIn30d', label: 'VIP: orders delivered in 30 days', hint: 'Delivered orders in the last 30 days to become VIP.' },
  { key: 'highValueOrders', label: 'High value: minimum orders', hint: 'Orders needed, together with the spend below.' },
  { key: 'loyaltyRupeesPerPoint', label: 'Rupees per loyalty point', hint: 'Spend this much to earn 1 point.' },
  { key: 'silverPoints', label: 'Silver tier at (points)', hint: 'Points needed for the Silver badge.' },
  { key: 'goldPoints', label: 'Gold tier at (points)', hint: 'Points needed for the Gold badge.' },
] as const;
const MONEY_FIELDS = [
  { key: 'vipSpendPaise', label: 'VIP: total spend (₹)', hint: 'Lifetime spend that also makes a customer VIP.' },
  { key: 'highValueSpendPaise', label: 'High value: total spend (₹)', hint: 'Lifetime spend for the High Value tag.' },
] as const;

type Rules = Settings['crmRules'];

/** Customer segment and loyalty thresholds. Money fields are edited in rupees and stored as paise. */
export function CrmTab({ settings }: { settings: Settings }) {
  const save = useSaveSettings('Customer rules saved');
  const toForm = (r: Rules) => ({
    ...Object.fromEntries(NUMBER_FIELDS.map(({ key }) => [key, String(r[key])])),
    ...Object.fromEntries(MONEY_FIELDS.map(({ key }) => [key, String(paiseToRupees(r[key]))])),
  }) as Record<string, string>;
  const [f, setF] = useState(() => toForm(settings.crmRules));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const saved = toForm(settings.crmRules);
  const dirty = Object.keys(saved).some((k) => saved[k] !== f[k]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const err: Record<string, string> = {};
    for (const { key } of NUMBER_FIELDS) {
      const n = Number(f[key]);
      if (f[key]?.trim() === '' || !Number.isInteger(n) || n < 1) err[key] = 'Enter a whole number, 1 or more.';
    }
    for (const { key } of MONEY_FIELDS) {
      const n = Number(f[key]);
      if (f[key]?.trim() === '' || !Number.isFinite(n) || n < 0) err[key] = 'Enter an amount, 0 or more.';
    }
    if (!err.silverPoints && !err.goldPoints && Number(f.goldPoints) <= Number(f.silverPoints)) err.goldPoints = 'Gold must need more points than Silver.';
    setErrors(err);
    if (Object.keys(err).length) return toast.error('Please fix the highlighted fields.');
    // Send only the rules that changed, so untouched ones keep following the platform defaults.
    const next: Record<string, number> = {
      ...Object.fromEntries(NUMBER_FIELDS.map(({ key }) => [key, Number(f[key])])),
      ...Object.fromEntries(MONEY_FIELDS.map(({ key }) => [key, rupeesToPaise(f[key])])),
    };
    const changed = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== settings.crmRules[k as keyof Rules]));
    save.mutate({ crmRules: changed });
  };

  const reset = () => {
    setF(toForm(DEFAULT_CRM_RULES));
    setErrors({});
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <Card title="Customer segments" hint="Decide when a customer shows up as VIP, High Value, New or Inactive on the Customers page." icon={<Users size={20} />}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
          {NUMBER_FIELDS.slice(0, 4).map(({ key, label, hint }) => (
            <Field key={key} label={label} hint={hint} error={errors[key]}>
              <input className={inputCls(errors[key])} inputMode="numeric" value={f[key] ?? ''} onChange={(e) => setF({ ...f, [key]: e.target.value })} />
            </Field>
          ))}
          {MONEY_FIELDS.map(({ key, label, hint }) => (
            <Field key={key} label={label} hint={`${hint} Now ${formatINR(rupeesToPaise(f[key]))}.`} error={errors[key]}>
              <input className={inputCls(errors[key])} inputMode="decimal" value={f[key] ?? ''} onChange={(e) => setF({ ...f, [key]: e.target.value })} />
            </Field>
          ))}
        </div>
      </Card>
      <Card title="Loyalty points" hint="Customers earn points on what they spend, and move up tiers." icon={<Award size={20} />}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5">
          {NUMBER_FIELDS.slice(4).map(({ key, label, hint }) => (
            <Field key={key} label={label} hint={hint} error={errors[key]}>
              <input className={inputCls(errors[key])} inputMode="numeric" value={f[key] ?? ''} onChange={(e) => setF({ ...f, [key]: e.target.value })} />
            </Field>
          ))}
        </div>
      </Card>
      <div className="flex flex-col-reverse sm:flex-row sm:justify-between gap-3">
        <button type="button" onClick={reset} className="px-5 py-3 bg-white border-2 border-ink-200 hover:bg-ink-50 text-ink-700 rounded-xl font-semibold text-sm flex items-center justify-center gap-2">
          <RotateCcw size={16} /> Reset to defaults
        </button>
        <SaveButton busy={save.isPending} disabled={!dirty} />
      </div>
    </form>
  );
}
