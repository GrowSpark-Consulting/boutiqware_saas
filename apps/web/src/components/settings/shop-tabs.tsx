'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Building2, FileText, ImagePlus, Trash2, Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import { patch } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { qk, type Me } from '@/lib/queries';
import { uploadFile } from '@/lib/upload';
import { Card, Field, SaveButton, inputCls } from './ui';

type Settings = NonNullable<Me['settings']>;
type Org = NonNullable<Me['organization']>;

/** PATCH /org/settings, then refresh the shell (sidebar name, logo, invoice defaults). */
export function useSaveSettings(done: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => patch('/org/settings', body),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: qk.me });
      toast.success(done);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

const TIMEZONES = [
  ['Asia/Kolkata', 'India (IST, UTC+5:30)'],
  ['Asia/Dubai', 'UAE (GST, UTC+4)'],
  ['Asia/Kathmandu', 'Nepal (UTC+5:45)'],
  ['Asia/Dhaka', 'Bangladesh (UTC+6)'],
  ['Asia/Colombo', 'Sri Lanka (UTC+5:30)'],
  ['Asia/Singapore', 'Singapore (UTC+8)'],
  ['Europe/London', 'United Kingdom'],
  ['America/New_York', 'US Eastern'],
  ['Australia/Sydney', 'Sydney'],
  ['UTC', 'UTC'],
] as const;

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;

export function ShopProfileTab({ org, settings }: { org: Org; settings: Settings }) {
  const save = useSaveSettings('Shop profile saved');
  const fileRef = useRef<HTMLInputElement>(null);
  const [f, setF] = useState({
    name: org.name,
    ownerName: settings.ownerName ?? '',
    phone: settings.phone ?? '',
    email: settings.email ?? '',
    address: settings.address ?? '',
    gstin: settings.gstin ?? '',
    timezone: settings.timezone,
  });
  // logoKey: undefined = unchanged, null = removed, string = newly uploaded key
  const [logoKey, setLogoKey] = useState<string | null | undefined>(undefined);
  const [preview, setPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));

  const shownLogo = logoKey === null ? null : (preview ?? settings.logoDisplayUrl);
  const dirty =
    logoKey !== undefined ||
    f.name !== org.name ||
    f.ownerName !== (settings.ownerName ?? '') ||
    f.phone !== (settings.phone ?? '') ||
    f.email !== (settings.email ?? '') ||
    f.address !== (settings.address ?? '') ||
    f.gstin !== (settings.gstin ?? '') ||
    f.timezone !== settings.timezone;

  const pickLogo = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) return toast.error('Logo must be an image (PNG, JPG, WEBP).');
    setUploading(true);
    try {
      const { key } = await uploadFile(file, 'logo');
      setLogoKey(key);
      setPreview(URL.createObjectURL(file));
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (f.name.trim().length < 2) err.name = 'Enter your shop name.';
    if (f.email && !/^\S+@\S+\.\S+$/.test(f.email)) err.email = 'Enter a valid email.';
    if (f.phone && f.phone.replace(/\D/g, '').length < 10) err.phone = 'Enter a valid phone number.';
    if (f.gstin && !GSTIN.test(f.gstin.toUpperCase())) err.gstin = 'GSTIN should look like 29ABCDE1234F1Z5.';
    setErrors(err);
    if (Object.keys(err).length) return;
    save.mutate(
      {
        name: f.name.trim(),
        ownerName: f.ownerName.trim() || null,
        phone: f.phone.trim() || null,
        email: f.email.trim() || '',
        address: f.address.trim() || null,
        gstin: f.gstin.trim().toUpperCase() || null,
        timezone: f.timezone,
        ...(logoKey !== undefined ? { logoUrl: logoKey } : {}),
      },
      { onSuccess: () => { setLogoKey(undefined); setPreview(null); } },
    );
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <Card title="Shop logo" hint="Shown in the sidebar, on invoices, order cards and job cards." icon={<ImagePlus size={20} />}>
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="w-24 h-24 rounded-2xl border-2 border-dashed border-ink-200 bg-ink-50 flex items-center justify-center overflow-hidden shrink-0">
            {shownLogo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={shownLogo} alt="Shop logo" className="w-full h-full object-contain" />
            ) : (
              <Building2 size={32} className="text-ink-300" />
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => pickLogo(e.target.files?.[0])} />
            <button type="button" disabled={uploading} onClick={() => fileRef.current?.click()} className="px-4 py-2.5 bg-primary-50 text-primary-700 hover:bg-primary-100 rounded-xl font-bold text-sm flex items-center gap-2 disabled:opacity-50">
              <Upload size={16} /> {uploading ? 'Uploading...' : shownLogo ? 'Change logo' : 'Upload logo'}
            </button>
            {shownLogo && (
              <button type="button" onClick={() => { setLogoKey(null); setPreview(null); }} className="px-4 py-2.5 bg-danger-50 text-danger-600 hover:bg-danger-100 rounded-xl font-bold text-sm flex items-center gap-2">
                <Trash2 size={16} /> Remove
              </button>
            )}
            <p className="w-full text-xs text-ink-500">PNG, JPG or WEBP up to 10 MB. A square logo looks best.</p>
          </div>
        </div>
      </Card>

      <Card title="Shop details" hint="These appear on invoices and customer messages." icon={<Building2 size={20} />}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
          <Field label="Shop name *" error={errors.name}>
            <input className={inputCls(errors.name)} value={f.name} onChange={set('name')} maxLength={120} />
          </Field>
          <Field label="Owner name">
            <input className={inputCls()} value={f.ownerName} onChange={set('ownerName')} maxLength={120} />
          </Field>
          <Field label="Phone" error={errors.phone}>
            <input className={inputCls(errors.phone)} value={f.phone} onChange={set('phone')} inputMode="tel" maxLength={20} />
          </Field>
          <Field label="Email" error={errors.email}>
            <input className={inputCls(errors.email)} value={f.email} onChange={set('email')} type="email" maxLength={120} />
          </Field>
          <Field label="Address" className="sm:col-span-2">
            <textarea className={inputCls()} rows={3} value={f.address} onChange={set('address')} maxLength={500} />
          </Field>
          <Field label="GSTIN" error={errors.gstin} hint="Optional. Printed on invoices.">
            <input className={inputCls(errors.gstin)} value={f.gstin} onChange={(e) => setF((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))} maxLength={15} />
          </Field>
          <Field label="Time zone" hint="Used for order codes, due dates and daily reports.">
            <select className={inputCls()} value={f.timezone} onChange={set('timezone')}>
              {!TIMEZONES.some(([v]) => v === f.timezone) && <option value={f.timezone}>{f.timezone}</option>}
              {TIMEZONES.map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </select>
          </Field>
        </div>
      </Card>

      <div className="flex justify-end">
        <SaveButton busy={save.isPending} disabled={!dirty || uploading} />
      </div>
    </form>
  );
}

export function InvoiceTab({ settings }: { settings: Settings }) {
  const save = useSaveSettings('Invoice settings saved');
  const [f, setF] = useState({ invoicePrefix: settings.invoicePrefix, invoiceTaxPercent: String(settings.invoiceTaxPercent), invoiceFooter: settings.invoiceFooter ?? '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const dirty = f.invoicePrefix !== settings.invoicePrefix || Number(f.invoiceTaxPercent) !== settings.invoiceTaxPercent || f.invoiceFooter !== (settings.invoiceFooter ?? '');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const err: Record<string, string> = {};
    const tax = Number(f.invoiceTaxPercent);
    if (f.invoiceTaxPercent.trim() === '' || !Number.isFinite(tax) || tax < 0 || tax > 100) err.tax = 'Enter a tax rate between 0 and 100.';
    if (!/^[A-Za-z0-9]{0,10}$/.test(f.invoicePrefix)) err.prefix = 'Use up to 10 letters or digits.';
    setErrors(err);
    if (Object.keys(err).length) return;
    save.mutate({ invoicePrefix: f.invoicePrefix.trim().toUpperCase() || 'INV', invoiceTaxPercent: tax, invoiceFooter: f.invoiceFooter.trim() || null });
  };

  const year = new Date().getFullYear();
  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <Card title="Invoice numbering & tax" hint="Applies to invoices created from now on. Existing invoices keep their number and tax." icon={<FileText size={20} />}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
          <Field label="Invoice prefix" error={errors.prefix} hint={`Next invoice looks like ${(f.invoicePrefix || 'INV').toUpperCase()}-${year}-0001`}>
            <input className={inputCls(errors.prefix)} value={f.invoicePrefix} onChange={(e) => setF((p) => ({ ...p, invoicePrefix: e.target.value.toUpperCase() }))} maxLength={10} />
          </Field>
          <Field label="Default tax / GST (%)" error={errors.tax} hint="Added on top after any discount. Use 0 for no tax.">
            <input className={inputCls(errors.tax)} value={f.invoiceTaxPercent} onChange={(e) => setF((p) => ({ ...p, invoiceTaxPercent: e.target.value }))} inputMode="decimal" />
          </Field>
          <Field label="Invoice footer" className="sm:col-span-2" hint="Printed at the bottom of every invoice, e.g. bank details or terms.">
            <textarea className={inputCls()} rows={4} maxLength={2000} value={f.invoiceFooter} onChange={(e) => setF((p) => ({ ...p, invoiceFooter: e.target.value }))} />
          </Field>
        </div>
      </Card>
      <div className="flex justify-end">
        <SaveButton busy={save.isPending} disabled={!dirty} />
      </div>
    </form>
  );
}
