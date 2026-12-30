import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import { fromNodeHeaders } from 'better-auth/node';
import { eq, memberships } from '@bw/db';
import { auth } from './auth';
import { DbService } from './db.service';
import { env } from '../env';
import { tokenRoom } from './helpers';

/**
 * socket.io gateway. Clients authenticate with the session cookie and join org:<id> and user:<id>.
 * The public QR page joins only its own job room. With REDIS_URL the Redis adapter lets several
 * API instances (and the worker, via the emitter) share rooms.
 */
@Injectable()
export class RealtimeService implements OnModuleDestroy {
  private io?: Server;
  private readonly log = new Logger('Realtime');
  private redis: Redis[] = [];

  constructor(private readonly dbs: DbService) {}

  attach(server: HttpServer) {
    this.io = new Server(server, {
      path: '/socket.io',
      cors: { origin: [env.webUrl], credentials: true },
    });
    if (env.redisUrl) {
      const pub = new Redis(env.redisUrl, { maxRetriesPerRequest: null, lazyConnect: false });
      const sub = pub.duplicate();
      pub.on('error', (e) => this.log.warn(`redis: ${e.message}`));
      sub.on('error', (e) => this.log.warn(`redis: ${e.message}`));
      this.redis = [pub, sub];
      this.io.adapter(createAdapter(pub, sub));
    }
    this.io.on('connection', async (socket) => {
      const qrToken = socket.handshake.auth?.qrToken as string | undefined;
      if (qrToken) {
        socket.join(tokenRoom(qrToken));
        return;
      }
      try {
        const session = await auth.api.getSession({ headers: fromNodeHeaders(socket.handshake.headers) });
        if (!session) return socket.disconnect(true);
        const rows = await this.dbs.asUser(session.user.id, (tx) =>
          tx.select().from(memberships).where(eq(memberships.userId, session.user.id)).limit(1),
        );
        const orgId = rows[0]?.organizationId;
        socket.join(`user:${session.user.id}`);
        if (orgId) socket.join(`org:${orgId}`);
      } catch (e) {
        this.log.warn(`socket auth failed: ${(e as Error).message}`);
        socket.disconnect(true);
      }
    });
    this.log.log(`socket.io ready${env.redisUrl ? ' (redis adapter)' : ''}`);
  }

  toOrg(orgId: string, event: string, data: unknown) {
    this.io?.to(`org:${orgId}`).emit(event, data);
  }

  toJob(qrToken: string, event: string, data: unknown) {
    this.io?.to(tokenRoom(qrToken)).emit(event, data);
  }

  async onModuleDestroy() {
    await Promise.allSettled(this.redis.map((r) => r.quit()));
    this.io?.close();
  }
}
