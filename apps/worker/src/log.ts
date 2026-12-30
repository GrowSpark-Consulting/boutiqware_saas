import * as Sentry from '@sentry/node';

type Fields = Record<string, unknown>;

function line(level: string, msg: string, fields?: Fields) {
  const out = JSON.stringify({ t: new Date().toISOString(), level, msg, ...fields });
  if (level === 'error') console.error(out);
  else console.log(out);
}

/** Structured JSON logs (orgId, eventId, job in the fields); errors also go to Sentry when configured. */
export const log = {
  info: (msg: string, f?: Fields) => line('info', msg, f),
  warn: (msg: string, f?: Fields) => line('warn', msg, f),
  error: (msg: string, err: unknown, f?: Fields) => {
    line('error', msg, { ...f, error: err instanceof Error ? err.message : String(err) });
    Sentry.captureException(err, { extra: f });
  },
};
