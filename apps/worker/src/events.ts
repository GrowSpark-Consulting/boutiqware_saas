import { sendWhatsApp } from './handlers/whatsapp';
import { refreshPersonStats } from './handlers/stats';

export interface OutboxEvent {
  id: string;
  organizationId: string;
  type: string;
  payload: Record<string, unknown>;
}

const str = (v: unknown) => (typeof v === 'string' && v ? v : null);

/**
 * Consumers per event (spec: events table). CRM metrics, banking entries and in-app notifications
 * are already written by the API in the same transaction as the change, so they are not repeated here.
 * Every consumer is safe to run more than once.
 */
export async function handleEvent(e: OutboxEvent, attempt: { final: boolean }): Promise<string> {
  const p = e.payload ?? {};
  const orgId = e.organizationId;
  switch (e.type) {
    case 'order.created': {
      const orderId = str(p.orderId);
      return orderId ? sendWhatsApp({ orgId, key: 'ORDER_CONFIRMED', orderId }, attempt) : 'no order';
    }
    case 'payment.received': {
      const orderId = str(p.orderId);
      const paymentId = str(p.paymentId);
      return orderId && paymentId ? sendWhatsApp({ orgId, key: 'PAYMENT_RECEIVED', orderId, paymentId }, attempt) : 'no payment';
    }
    case 'job.completed': {
      const orderId = str(p.orderId);
      const out: string[] = [];
      if (orderId && p.allJobsDone === true) out.push('ready: ' + (await sendWhatsApp({ orgId, key: 'READY_FOR_DELIVERY', orderId }, attempt)));
      out.push(`stats: ${await refreshPersonStats(orgId)}`);
      return out.join('; ');
    }
    case 'job.assigned':
    case 'job.stage_completed':
      return `stats: ${await refreshPersonStats(orgId)}`;
    default:
      return 'no consumer';
  }
}
