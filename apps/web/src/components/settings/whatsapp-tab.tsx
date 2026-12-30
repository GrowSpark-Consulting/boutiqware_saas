'use client';

import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Info, MessageCircle, RotateCcw } from 'lucide-react';
import toast from 'react-hot-toast';
import { renderTemplate } from '@bw/domain';
import { get, patch } from '@/lib/api';
import { errorMessage } from '@/lib/hooks';
import { Badge, Card, SaveButton, Toggle, inputCls } from './ui';

interface Template {
  key: string;
  label: string;
  body: string;
  defaultBody: string;
  isActive: boolean;
  isDefault: boolean;
  placeholders: string[];
}
interface WaData {
  templates: Template[];
  usage: { month: string; sent: number; failed: number; skipped: number; limit: number | null };
  provider: { configured: boolean };
}

const SAMPLE: Record<string, string> = {
  customerName: 'Meera',
  shopName: 'Your Boutique',
  orderCode: '14122026-0001',
  garmentCount: '2',
  deliveryDate: '20 Dec 2026',
  orderCardUrl: 'https://yourshop.app/order-card/abc123',
  amount: '₹2,000',
  method: 'UPI',
  balance: '₹1,500',
};

const WHEN: Record<string, string> = {
  ORDER_CONFIRMED: 'Sent when a new order is created.',
  PAYMENT_RECEIVED: 'Sent when a payment is recorded on an order.',
  READY_FOR_DELIVERY: 'Sent when every garment in an order is finished.',
};

export function WhatsAppTab() {
  const q = useQuery({ queryKey: ['whatsapp', 'templates'], queryFn: () => get<WaData>('/whatsapp/templates') });
  if (q.isLoading) return <div className="h-64 rounded-2xl bg-ink-100 animate-pulse" />;
  if (q.isError || !q.data) return <p className="text-sm text-danger-600">{errorMessage(q.error)}</p>;
  const { templates, usage, provider } = q.data;
  const pct = usage.limit ? Math.min(100, Math.round((usage.sent / usage.limit) * 100)) : 0;
  return (
    <div className="space-y-6">
      <Card title="WhatsApp messages" icon={<MessageCircle size={20} />} hint="Automatic messages sent to customers from your shop's WhatsApp number.">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2">
            <div className="flex items-center justify-between text-sm mb-2">
              <span className="font-bold text-ink-700">Sent this month</span>
              <span className="font-bold text-ink-800">
                {usage.sent}
                {usage.limit ? ` / ${usage.limit}` : ''}
              </span>
            </div>
            <div className="h-2.5 rounded-full bg-ink-100 overflow-hidden">
              <div className={`h-full rounded-full ${pct >= 90 ? 'bg-danger-500' : pct >= 70 ? 'bg-warning-500' : 'bg-success-500'}`} style={{ width: `${pct}%` }} />
            </div>
            <p className="text-xs text-ink-500 mt-2">
              {usage.failed} failed · {usage.skipped} skipped · counts reset on the 1st of every month.
            </p>
          </div>
          <div className="flex lg:justify-end items-start">
            {provider.configured ? <Badge tone="green">WhatsApp connected</Badge> : <Badge tone="amber">Not connected yet</Badge>}
          </div>
        </div>
        {!provider.configured && (
          <p className="mt-4 text-sm text-warning-800 bg-warning-50 border border-warning-200 rounded-xl p-3 flex gap-2">
            <Info size={16} className="shrink-0 mt-0.5" />
            Automatic sending is switched on once WhatsApp (Twilio) is connected for this platform. Until then these messages are skipped, and the WhatsApp buttons on orders and invoices still open a chat with the message ready to send.
          </p>
        )}
      </Card>
      {templates.map((t) => (
        <TemplateCard key={t.key} t={t} />
      ))}
    </div>
  );
}

function TemplateCard({ t }: { t: Template }) {
  const qc = useQueryClient();
  const [body, setBody] = useState(t.body);
  const [active, setActive] = useState(t.isActive);
  const area = useRef<HTMLTextAreaElement>(null);
  const dirty = body !== t.body || active !== t.isActive;
  const save = useMutation({
    mutationFn: (b: { body?: string; isActive?: boolean }) => patch(`/whatsapp/templates/${t.key}`, b),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['whatsapp', 'templates'] });
      toast.success(`${t.label} template saved`);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const insert = (name: string) => {
    const el = area.current;
    const tag = `{{${name}}}`;
    if (!el) return setBody((b) => b + tag);
    const s = el.selectionStart ?? body.length;
    const e = el.selectionEnd ?? body.length;
    const next = body.slice(0, s) + tag + body.slice(e);
    setBody(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(s + tag.length, s + tag.length);
    });
  };

  // Placeholders not known for this template would be sent as blanks; warn before saving.
  const unknown = [...body.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]!).filter((n) => !t.placeholders.includes(n));

  const submit = () => {
    if (!body.trim()) return toast.error('The message cannot be empty.');
    if (unknown.length) return toast.error(`Unknown field: {{${unknown[0]}}}. Use the buttons to insert fields.`);
    save.mutate({ body: body.trim(), isActive: active });
  };

  return (
    <Card title={t.label} hint={WHEN[t.key]}>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-[10px] sm:text-xs font-bold uppercase text-ink-500 tracking-wider">Message</label>
            <label className="flex items-center gap-2 text-xs font-bold text-ink-500">
              {active ? 'On' : 'Off'}
              <Toggle checked={active} onChange={setActive} label={`${t.label} on`} />
            </label>
          </div>
          <textarea ref={area} className={inputCls(unknown.length ? 'x' : null)} rows={6} maxLength={1600} value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="flex flex-wrap gap-1.5 mt-2">
            {t.placeholders.map((p) => (
              <button key={p} type="button" onClick={() => insert(p)} className="px-2.5 py-1 rounded-lg bg-primary-50 hover:bg-primary-100 text-primary-700 text-xs font-bold">
                {`{{${p}}}`}
              </button>
            ))}
          </div>
          {unknown.length > 0 && <p className="text-xs text-danger-500 mt-2">Unknown field: {unknown.map((u) => `{{${u}}}`).join(', ')}</p>}
        </div>
        <div>
          <label className="block text-[10px] sm:text-xs font-bold uppercase text-ink-500 tracking-wider mb-2">Preview</label>
          <div className={`rounded-2xl rounded-tl-sm p-4 text-sm leading-relaxed whitespace-pre-wrap break-words min-h-[9.5rem] ${active ? 'bg-success-50 border border-success-100 text-ink-800' : 'bg-ink-50 border border-ink-200 text-ink-500'}`}>
            {renderTemplate(body, SAMPLE) || 'Nothing to preview'}
          </div>
          <p className="text-xs text-ink-500 mt-2">Sample values shown. {body.length}/1600 characters.</p>
        </div>
      </div>
      <div className="flex flex-col-reverse sm:flex-row sm:justify-between gap-3 mt-5">
        <button type="button" disabled={body === t.defaultBody} onClick={() => setBody(t.defaultBody)} className="px-5 py-3 bg-white border-2 border-ink-200 hover:bg-ink-50 text-ink-700 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-40">
          <RotateCcw size={16} /> Reset to default
        </button>
        <SaveButton type="button" onClick={submit} busy={save.isPending} disabled={!dirty} />
      </div>
    </Card>
  );
}
