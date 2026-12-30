import * as Sentry from '@sentry/node';
import { env } from './env';

if (env.sentryDsn) Sentry.init({ dsn: env.sentryDsn, environment: env.nodeEnv });

import { Queue, Worker, type Job } from 'bullmq';
import IORedis from 'ioredis';
import { closeDb, listTimezones } from './db';
import { handleEvent, type OutboxEvent } from './events';
import { log } from './log';
import { messaging } from './messaging';
import { claimEvents, markDone, markFailed, markRetry, release } from './relay';
import { runScheduled, type ScheduledKind } from './scheduled';

const EVENTS_QUEUE = 'bw-events';
const SCHEDULED_QUEUE = 'bw-scheduled';

/** Daily and monthly jobs, in each shop's time zone (spec: scheduled jobs). */
const SCHEDULES: Array<{ kind: ScheduledKind; pattern: string; perTz: boolean }> = [
  { kind: 'crm-nightly', pattern: '15 0 * * *', perTz: true },
  { kind: 'overdue-alert', pattern: '0 8 * * *', perTz: true },
  { kind: 'payroll-reminder', pattern: `0 9 ${env.payrollReminderDay} * *`, perTz: true },
  { kind: 'hourly', pattern: '5 * * * *', perTz: false },
];

let stopping = false;
const stoppers: Array<() => Promise<unknown>> = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Polls the outbox until shutdown. `take` returns how many events it handled; a full batch polls again at once. */
async function pollLoop(take: () => Promise<number>) {
  while (!stopping) {
    let n = 0;
    try {
      n = await take();
    } catch (err) {
      log.error('outbox poll failed', err);
    }
    if (n < env.batchSize) await sleep(env.pollMs);
  }
}

// ---------------- BullMQ mode (REDIS_URL set) ----------------
async function startQueues() {
  const connection = new IORedis(env.redisUrl, { maxRetriesPerRequest: null });
  const events = new Queue(EVENTS_QUEUE, { connection });
  const scheduled = new Queue(SCHEDULED_QUEUE, { connection });

  const syncSchedules = async () => {
    const tzs = await listTimezones();
    for (const s of SCHEDULES) {
      for (const tz of s.perTz ? tzs : ['UTC']) {
        await scheduled.upsertJobScheduler(
          s.perTz ? `${s.kind}@${tz}` : s.kind,
          { pattern: s.pattern, tz },
          { name: s.kind, data: { kind: s.kind, tz: s.perTz ? tz : undefined } },
        );
      }
    }
    return tzs;
  };

  const eventWorker = new Worker(
    EVENTS_QUEUE,
    async (job: Job<OutboxEvent>) => {
      const final = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
      const note = await handleEvent(job.data, { final });
      await markDone(job.data.id);
      log.info('event done', { eventId: job.data.id, orgId: job.data.organizationId, type: job.data.type, note });
      return note;
    },
    { connection, concurrency: 5 },
  );
  eventWorker.on('failed', (job, err) => {
    if (!job) return;
    const final = job.attemptsMade >= (job.opts.attempts ?? 1);
    log.error(final ? 'event failed' : 'event will retry', err, { eventId: job.data.id, orgId: job.data.organizationId, type: job.data.type });
    if (final) void markFailed(job.data.id, err.message).catch((e) => log.error('mark failed', e));
  });

  const scheduledWorker = new Worker(
    SCHEDULED_QUEUE,
    async (job: Job<{ kind: ScheduledKind; tz?: string }>) => {
      const note = await runScheduled(job.data.kind, job.data.tz);
      if (job.data.kind === 'hourly') await syncSchedules(); // pick up time zones of new shops
      log.info('scheduled done', { job: job.name, note });
      return note;
    },
    { connection, concurrency: 1 },
  );
  scheduledWorker.on('failed', (job, err) => log.error('scheduled job failed', err, { job: job?.name }));

  const tzs = await syncSchedules();
  log.info('worker started', { mode: 'bullmq', timezones: tzs, whatsapp: messaging.configured() ? messaging.name : 'not configured' });

  void pollLoop(async () => {
    const batch = await claimEvents(env.batchSize);
    if (!batch.length) return 0;
    try {
      await events.addBulk(
        batch.map(({ attempts: _a, ...e }) => ({
          name: e.type,
          data: e,
          opts: {
            jobId: e.id, // a re-claimed event is not queued twice
            attempts: env.maxAttempts,
            backoff: { type: 'exponential', delay: 30_000 },
            removeOnComplete: { count: 1000 },
            removeOnFail: { count: 5000 },
          },
        })),
      );
    } catch (err) {
      await release(batch.map((e) => e.id));
      throw err;
    }
    return batch.length;
  });

  stoppers.push(
    () => eventWorker.close(),
    () => scheduledWorker.close(),
    () => events.close(),
    () => scheduled.close(),
    async () => connection.quit(),
  );
}

// ---------------- inline mode (no Redis: local development) ----------------
async function startInline() {
  log.info('worker started', { mode: 'inline', whatsapp: messaging.configured() ? messaging.name : 'not configured' });

  void pollLoop(async () => {
    const batch = await claimEvents(env.batchSize);
    for (const e of batch) {
      try {
        const note = await handleEvent(e, { final: e.attempts >= env.maxAttempts });
        await markDone(e.id);
        log.info('event done', { eventId: e.id, orgId: e.organizationId, type: e.type, note });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (e.attempts >= env.maxAttempts) await markFailed(e.id, message);
        else await markRetry(e.id, e.attempts, message);
        log.error(e.attempts >= env.maxAttempts ? 'event failed' : 'event will retry', err, { eventId: e.id, orgId: e.organizationId, type: e.type });
      }
    }
    return batch.length;
  });

  // Each job runs once its local time has passed and it has not yet run for that day (or month, or hour).
  const lastRun = new Map<string, string>();
  const tick = async () => {
    const tzs = await listTimezones();
    for (const s of SCHEDULES) {
      for (const tz of s.perTz ? tzs : ['UTC']) {
        const t = localParts(tz);
        const [min, hour, dom] = s.pattern.split(' ');
        let slot: string | null = null;
        if (s.kind === 'hourly') slot = t.minute >= Number(min) ? `${t.date} ${t.hour}` : null;
        else if (dom !== '*') slot = t.day === Number(dom) && t.hour * 60 + t.minute >= Number(hour) * 60 + Number(min) ? t.date.slice(0, 7) : null;
        else slot = t.hour * 60 + t.minute >= Number(hour) * 60 + Number(min) ? t.date : null;
        const key = `${s.kind}@${tz}`;
        if (!slot || lastRun.get(key) === slot) continue;
        lastRun.set(key, slot);
        try {
          log.info('scheduled done', { job: s.kind, note: await runScheduled(s.kind, s.perTz ? tz : undefined) });
        } catch (err) {
          log.error('scheduled job failed', err, { job: s.kind, tz });
        }
      }
    }
  };
  const timer = setInterval(() => void tick().catch((err) => log.error('schedule tick failed', err)), 30_000);
  void tick().catch((err) => log.error('schedule tick failed', err));
  stoppers.push(async () => clearInterval(timer));
}

function localParts(tz: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, day: Number(parts.day), hour: Number(parts.hour), minute: Number(parts.minute) };
}

async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  log.info('worker stopping', { signal });
  for (const stop of stoppers) await stop().catch(() => undefined);
  await closeDb();
  await Sentry.flush(2000).catch(() => undefined);
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

(env.redisUrl ? startQueues() : startInline()).catch((err) => {
  log.error('worker failed to start', err);
  process.exit(1);
});
