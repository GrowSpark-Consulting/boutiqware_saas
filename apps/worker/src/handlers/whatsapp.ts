import { DEFAULT_WHATSAPP_TEMPLATES, sql, whatsappMessages, type Tx } from '@bw/db';
import { formatDateIN, formatINR, formatRange, PAYMENT_METHOD_LABELS, renderTemplate, toE164 } from '@bw/domain';
import { tenant } from '../db';
import { env } from '../env';
import { log } from '../log';
import { messaging, RetryableSendError } from '../messaging';

export type TemplateKey = 'ORDER_CONFIRMED' | 'PAYMENT_RECEIVED' | 'READY_FOR_DELIVERY';

export interface WhatsAppRequest {
  orgId: string;
  key: TemplateKey;
  orderId: string;
  /** payment.received: the payment the message is about (one message per payment). */
  paymentId?: string;
}

type Prepared =
  | { kind: 'none' } // already sent: nothing to do
  | { kind: 'skip'; reason: string; to: string; body: string }
  | { kind: 'send'; to: string; body: string };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

/**
 * Sends one automatic WhatsApp message. Runs as: read and check in a tenant transaction, send
 * outside any transaction, then log the result in a second tenant transaction. Safe to run twice:
 * a message already sent for the same order (or payment) is not sent again.
 */
export async function sendWhatsApp(req: WhatsAppRequest, attempt: { final: boolean }): Promise<string> {
  const refType = req.paymentId ? 'payment' : 'order';
  const refId = req.paymentId ?? req.orderId;
  const prepared = await tenant(req.orgId, (tx) => prepare(tx, req, refType, refId));

  if (prepared.kind === 'none') return 'already sent';
  if (prepared.kind === 'skip') {
    await record(req, refType, refId, { to: prepared.to, body: prepared.body, status: 'skipped', error: prepared.reason });
    return `skipped: ${prepared.reason}`;
  }
  try {
    const { providerId } = await messaging.sendWhatsApp(prepared.to, prepared.body);
    await record(req, refType, refId, { to: prepared.to, body: prepared.body, status: 'sent', providerId });
    return 'sent';
  } catch (err) {
    // Temporary failures are retried; the failure is logged once retries run out.
    if (err instanceof RetryableSendError && !attempt.final) throw err;
    const message = err instanceof Error ? err.message : String(err);
    await record(req, refType, refId, { to: prepared.to, body: prepared.body, status: 'failed', error: message });
    log.warn('whatsapp send failed', { orgId: req.orgId, key: req.key, refId, error: message });
    return `failed: ${message}`;
  }
}

async function prepare(tx: Tx, req: WhatsAppRequest, refType: string, refId: string): Promise<Prepared> {
  const sent = await tx.execute(sql`
    select 1 from whatsapp_messages
    where template_key = ${req.key} and ref_type = ${refType} and ref_id = ${refId} and status = 'sent' limit 1`);
  if (sent.rows.length) return { kind: 'none' };

  const res = await tx.execute<Row>(sql`
    select o.code, o.status, o.delivery_date, o.public_token, o.pricing_locked, o.final_amount_paise,
           o.total_min_paise, o.total_max_paise, o.total_paid_paise, o.deleted_at,
           c.name as customer_name, coalesce(nullif(c.whatsapp, ''), c.phone) as phone,
           org.name as shop_name, org.plan, coalesce(s.timezone, 'Asia/Kolkata') as tz,
           (select count(*)::int from garments g where g.order_id = o.id) as garment_count
    from orders o
    join customers c on c.id = o.customer_id
    join organizations org on org.id = o.organization_id
    left join org_settings s on s.organization_id = o.organization_id
    where o.id = ${req.orderId}`);
  const o = res.rows[0];
  if (!o || o.deleted_at) return { kind: 'none' };

  const to = toE164(o.phone, env.whatsappCountryCode);
  const { min, max } =
    o.pricing_locked && o.final_amount_paise != null
      ? { min: Number(o.final_amount_paise), max: Number(o.final_amount_paise) }
      : { min: Number(o.total_min_paise), max: Number(o.total_max_paise) };
  const paid = Number(o.total_paid_paise);
  const balance = formatRange(Math.max(0, min - paid), Math.max(0, max - paid));
  const vars: Record<string, string | number> = {
    customerName: o.customer_name,
    shopName: o.shop_name,
    orderCode: o.code,
    garmentCount: o.garment_count,
    deliveryDate: formatDateIN(o.delivery_date) || 'to be confirmed',
    orderCardUrl: `${env.webUrl}/order-card/${o.public_token}`,
    balance,
  };

  if (req.key === 'PAYMENT_RECEIVED') {
    const p = (
      await tx.execute<Row>(sql`select amount_paise, method, deleted_at from payments where id = ${req.paymentId!} and order_id = ${req.orderId}`)
    ).rows[0];
    if (!p || p.deleted_at) return { kind: 'none' };
    vars.amount = formatINR(Number(p.amount_paise));
    vars.method = PAYMENT_METHOD_LABELS[p.method] ?? p.method;
  }

  const tpl = (
    await tx.execute<{ body: string; is_active: boolean }>(sql`select body, is_active from whatsapp_templates where key = ${req.key}`)
  ).rows[0];
  const body = renderTemplate(tpl?.body ?? DEFAULT_WHATSAPP_TEMPLATES[req.key]!, vars);
  const toText = to ?? String(o.phone ?? '');

  if (o.status === 'cancelled') return { kind: 'skip', reason: 'Order was cancelled', to: toText, body };
  if (tpl && !tpl.is_active) return { kind: 'skip', reason: 'Message turned off in WhatsApp settings', to: toText, body };
  if (!to) return { kind: 'skip', reason: 'Customer has no valid WhatsApp number', to: toText, body };
  if (!messaging.configured()) return { kind: 'skip', reason: 'WhatsApp sending is not set up', to, body };

  const usage = await tx.execute<{ sent: number; lim: number | null }>(sql`
    select (select count(*)::int from whatsapp_messages
            where status = 'sent' and date_trunc('month', created_at at time zone ${o.tz}) = date_trunc('month', now() at time zone ${o.tz})) as sent,
           (select whatsapp_per_month from plan_limits where plan = ${o.plan}) as lim`);
  const u = usage.rows[0]!;
  if (u.lim != null && Number(u.sent) >= Number(u.lim))
    return { kind: 'skip', reason: `Monthly WhatsApp limit of ${u.lim} messages reached`, to, body };

  return { kind: 'send', to, body };
}

async function record(
  req: WhatsAppRequest,
  refType: string,
  refId: string,
  m: { to: string; body: string; status: 'sent' | 'failed' | 'skipped'; providerId?: string; error?: string },
) {
  await tenant(req.orgId, (tx) =>
    tx.insert(whatsappMessages).values({
      organizationId: req.orgId,
      templateKey: req.key,
      to: m.to,
      body: m.body,
      status: m.status,
      providerId: m.providerId ?? null,
      error: m.error ?? null,
      refType,
      refId,
    }),
  );
}
