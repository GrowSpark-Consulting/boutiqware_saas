import { env } from './env';

export interface SendResult {
  providerId: string;
}

/** Thrown for failures worth retrying (network, rate limit, provider 5xx). */
export class RetryableSendError extends Error {}

/** One interface so Meta Cloud API or Gupshup can replace Twilio later (spec: MessagingProvider). */
export interface MessagingProvider {
  readonly name: string;
  configured(): boolean;
  sendWhatsApp(toE164: string, body: string): Promise<SendResult>;
}

/** Twilio REST API (no SDK): POST /Messages.json with Basic auth. */
export class TwilioProvider implements MessagingProvider {
  readonly name = 'twilio';

  configured(): boolean {
    return !!(env.twilio.accountSid && env.twilio.authToken && env.twilio.number);
  }

  async sendWhatsApp(toE164: string, body: string): Promise<SendResult> {
    const { accountSid, authToken, number } = env.twilio;
    const from = number.startsWith('whatsapp:') ? number : `whatsapp:${number}`;
    const form = new URLSearchParams({ From: from, To: `whatsapp:${toE164}`, Body: body });
    let res: Response;
    try {
      res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`, {
        method: 'POST',
        headers: {
          authorization: 'Basic ' + Buffer.from(`${accountSid}:${authToken}`).toString('base64'),
          'content-type': 'application/x-www-form-urlencoded',
        },
        body: form,
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      throw new RetryableSendError(`WhatsApp provider unreachable: ${err instanceof Error ? err.message : String(err)}`);
    }
    const data = (await res.json().catch(() => ({}))) as { sid?: string; message?: string; code?: number };
    if (res.status === 429 || res.status >= 500) throw new RetryableSendError(`Twilio ${res.status}: ${data.message ?? 'temporary error'}`);
    if (!res.ok || !data.sid) throw new Error(`Twilio ${res.status}${data.code ? ` (${data.code})` : ''}: ${data.message ?? 'message rejected'}`);
    return { providerId: data.sid };
  }
}

export const messaging: MessagingProvider = new TwilioProvider();
