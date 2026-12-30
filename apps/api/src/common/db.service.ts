import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { createDb, createPool, withTenant, withUser, type Db, type Tx } from '@bw/db';
import { env } from '../env';
import type { PublicContext, TenantContext } from './context';

@Injectable()
export class DbService implements OnModuleDestroy {
  /** RLS-restricted role (bw_app). All tenant traffic goes through here. */
  readonly pool = createPool(env.databaseUrl, 15);
  readonly db: Db = createDb(this.pool);
  /** Owner role (bw_service member). Super admin and cross-tenant platform tasks only. */
  readonly adminPool = createPool(env.databaseUrlAdmin, 3);
  readonly admin: Db = createDb(this.adminPool);

  tx<T>(ctx: Pick<TenantContext, 'orgId'> & { userId?: string | null }, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return withTenant(this.db, { orgId: ctx.orgId, userId: ctx.userId ?? null }, fn);
  }

  publicTx<T>(ctx: PublicContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return withTenant(this.db, { orgId: ctx.orgId, userId: null }, fn);
  }

  asUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return withUser(this.db, userId, fn);
  }

  async onModuleDestroy() {
    await Promise.allSettled([this.pool.end(), this.adminPool.end()]);
  }
}
