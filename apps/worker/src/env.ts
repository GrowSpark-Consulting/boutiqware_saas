import { config } from 'dotenv';
import { resolve } from 'node:path';

config({ path: resolve(__dirname, '../../../.env'), quiet: true });

function req(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') throw new Error(`Missing required env var ${name}`);
  return v;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  /** bw_app role: Row-Level Security applies. All per-shop work runs here. */
  databaseUrl: req('DATABASE_URL'),
  /** Owner role: only to claim outbox events and list shops (cross-tenant bookkeeping). */
  databaseUrlAdmin: req('DATABASE_URL_ADMIN', process.env.DATABASE_URL),
  /** Set: BullMQ queues and repeatable jobs. Empty: events and schedules run in this process. */
  redisUrl: process.env.REDIS_URL || '',
  webUrl: req('WEB_URL', 'http://localhost:3000'),
  sentryDsn: process.env.SENTRY_DSN || '',
  pollMs: Math.max(500, Number(process.env.OUTBOX_POLL_MS) || 3000),
  batchSize: 25,
  maxAttempts: 5,
  /** Day of the month (1-28) on which owners are reminded to generate last month's payroll. */
  payrollReminderDay: Math.min(28, Math.max(1, Number(process.env.PAYROLL_REMINDER_DAY) || 1)),
  whatsappCountryCode: process.env.WHATSAPP_DEFAULT_COUNTRY_CODE || '91',
  twilio: {
    accountSid: process.env.TWILIO_ACCOUNT_SID || '',
    authToken: process.env.TWILIO_AUTH_TOKEN || '',
    number: process.env.TWILIO_WHATSAPP_NUMBER || '',
  },
};
