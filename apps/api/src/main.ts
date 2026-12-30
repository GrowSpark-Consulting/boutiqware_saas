import 'reflect-metadata';
import { env } from './env';
import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';
import { toNodeHandler } from 'better-auth/node';
import * as Sentry from '@sentry/node';
import { AppModule } from './app.module';
import { auth } from './common/auth';
import { ErrorFilter } from './common/errors';
import { RealtimeService } from './common/realtime.service';

if (env.sentryDsn) Sentry.init({ dsn: env.sentryDsn, environment: env.nodeEnv, tracesSampleRate: 0.1 });

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false, logger: ['log', 'warn', 'error'] });
  const server = app.getHttpAdapter().getInstance();
  server.set('trust proxy', 1);
  server.disable('x-powered-by');

  // request id + structured access log (orgId added once the guard has run)
  const log = new Logger('HTTP');
  app.use((req: express.Request & { requestId?: string; ctx?: { orgId: string } }, res: express.Response, next: express.NextFunction) => {
    req.requestId = (req.headers['x-request-id'] as string) || randomUUID();
    res.setHeader('x-request-id', req.requestId);
    const started = Date.now();
    res.on('finish', () => {
      if (req.url.startsWith('/api/v1/health')) return;
      log.log(JSON.stringify({ requestId: req.requestId, orgId: req.ctx?.orgId, method: req.method, path: req.originalUrl.split('?')[0], status: res.statusCode, ms: Date.now() - started }));
    });
    next();
  });

  // Better Auth must see the raw body, so it is mounted before the JSON parser.
  server.all('/api/auth/{*splat}', toNodeHandler(auth));

  // Razorpay webhook signature is computed over the raw body.
  app.use('/api/v1/webhooks', express.raw({ type: '*/*', limit: '1mb' }));
  app.use('/api/v1/files/local-upload', express.raw({ type: '*/*', limit: '12mb' }));
  app.use('/api/v1/customers/import', express.raw({ type: '*/*', limit: '10mb' }));
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  app.enableCors({ origin: [env.webUrl], credentials: true });
  app.setGlobalPrefix('api/v1');
  app.useGlobalFilters(new ErrorFilter());
  app.enableShutdownHooks();

  await app.init();
  app.get(RealtimeService).attach(app.getHttpServer());
  // Keep idle connections open longer than the web proxy / load balancer does, so a reused
  // socket is never closed under an in-flight request (ECONNRESET at the proxy).
  const httpServer = app.getHttpServer() as import('node:http').Server;
  httpServer.keepAliveTimeout = 65_000;
  httpServer.headersTimeout = 66_000;
  await app.listen(env.port);
  new Logger('Bootstrap').log(`API listening on http://localhost:${env.port}/api/v1`);
}

bootstrap().catch((err) => {
  console.error(err);
  process.exit(1);
});
