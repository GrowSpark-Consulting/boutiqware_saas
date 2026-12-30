import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Response, Request } from 'express';
import { ZodError } from 'zod';
import { ScanConflict } from '@bw/domain';

/** Business error with a stable code. Shape: { error: { code, message, details } } */
export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
    public readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export const notFound = (what = 'Record') => new AppError('NOT_FOUND', `${what} not found`, 404);
export const conflict = (code: string, message: string, details: Record<string, unknown> = {}) =>
  new AppError(code, message, 409, details);

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly log = new Logger('Error');

  catch(raw: unknown, host: ArgumentsHost) {
    const exception = unwrapDbError(raw);
    const res = host.switchToHttp().getResponse<Response>();
    const req = host.switchToHttp().getRequest<Request & { requestId?: string; ctx?: { orgId: string } }>();
    let status = 500;
    let body: { code: string; message: string; details: Record<string, unknown> } = {
      code: 'INTERNAL',
      message: 'Something went wrong. Please try again.',
      details: {},
    };

    if (exception instanceof AppError) {
      status = exception.status;
      body = { code: exception.code, message: exception.message, details: exception.details };
    } else if (exception instanceof ScanConflict) {
      status = 409;
      body = { code: exception.code, message: exception.message, details: exception.details };
    } else if (exception instanceof ZodError) {
      status = 400;
      const first = exception.issues[0];
      body = {
        code: 'VALIDATION_ERROR',
        message: first ? `${first.path.join('.') || 'input'}: ${first.message}` : 'Invalid input',
        details: { issues: exception.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) },
      };
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      body = { code: status === 404 ? 'NOT_FOUND' : 'HTTP_ERROR', message: exception.message, details: {} };
    } else if (isPgError(exception)) {
      const pgErr = exception;
      if (pgErr.code === '23505') {
        status = 409;
        body = { code: 'DUPLICATE', message: duplicateMessage(pgErr.constraint), details: { constraint: pgErr.constraint } };
      } else if (pgErr.code === '23503') {
        status = 409;
        body = { code: 'IN_USE', message: 'This record is linked to other records and cannot be changed this way.', details: {} };
      } else if (pgErr.code === '22P02') {
        status = 400;
        body = { code: 'BAD_ID', message: 'Invalid identifier', details: {} };
      }
    }

    if (status >= 500) {
      this.log.error(
        JSON.stringify({ requestId: req.requestId, orgId: req.ctx?.orgId, path: req.url }),
        [raw instanceof Error ? raw.stack : String(raw), isPgError(exception) ? `pg ${exception.code}: ${(exception as unknown as Error).message}` : '']
          .filter(Boolean)
          .join('\n'),
      );
    }
    res.status(status).json({ error: body });
  }
}

interface PgError {
  code: string;
  constraint?: string;
}
function isPgError(e: unknown): e is PgError {
  const err = e as { code?: unknown; cause?: unknown };
  return !!err && typeof err.code === 'string' && /^\d{2}[0-9A-Z]{3}$/.test(err.code);
}

function duplicateMessage(constraint?: string): string {
  if (!constraint) return 'This record already exists.';
  if (constraint.includes('phone')) return 'A customer with this phone number already exists.';
  if (constraint.includes('code')) return 'This code is already in use.';
  if (constraint.includes('attendance')) return 'Attendance for this person and date already exists.';
  if (constraint.includes('name')) return 'This name is already in use.';
  return 'This record already exists.';
}

/** Drizzle wraps pg errors; unwrap so the filter sees the pg code. */
export function unwrapDbError(e: unknown): unknown {
  const err = e as { cause?: unknown };
  return err?.cause && isPgError(err.cause) ? err.cause : e;
}
