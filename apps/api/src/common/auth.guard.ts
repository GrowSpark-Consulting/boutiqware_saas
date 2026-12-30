import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { fromNodeHeaders } from 'better-auth/node';
import { eq, memberships, sql, withTenant } from '@bw/db';
import { auth } from './auth';
import { DbService } from './db.service';
import { ALLOW_NO_ORG, IS_PUBLIC, SUPER_ADMIN, type TenantContext } from './context';
import { TRIAL_ORDER_LIMIT } from '@bw/domain';
import { AppError } from './errors';
import { env } from '../env';

interface CachedMembership {
  orgId: string;
  orgName: string;
  status: string;
  plan: string;
  /** Orders taken so far while on the free trial; null on a paid plan. */
  trialOrdersUsed: number | null;
  timezone: string;
  defaultBranchId: string | null;
  branchIds: string[];
  at: number;
}

const CACHE_MS = 30_000;
const cache = new Map<string, CachedMembership>();

/** Drop cached membership/org info (after onboarding, branch changes, suspension). */
export function invalidateMembership(userIdOrOrg?: string) {
  if (!userIdOrOrg) return cache.clear();
  for (const [k, v] of cache) if (k === userIdOrOrg || k.endsWith(`:${userIdOrOrg}`) || v.orgId === userIdOrOrg) cache.delete(k);
}

/**
 * The one guard on every route: valid admin session -> membership -> tenant context.
 * There are no roles in this version; the shop admin can do everything.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly dbs: DbService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest();
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) throw new AppError('UNAUTHENTICATED', 'Please log in to continue.', 401);
    const user = session.user;
    const isSuperAdmin = env.superAdminEmails.includes(user.email.toLowerCase());
    req.user = user;
    req.isSuperAdmin = isSuperAdmin;

    if (this.reflector.getAllAndOverride<boolean>(SUPER_ADMIN, targets)) {
      if (!isSuperAdmin) throw new AppError('FORBIDDEN', 'Platform staff only.', 403);
      return true;
    }

    const impersonateOrg = isSuperAdmin ? (req.headers['x-impersonate-org'] as string | undefined) : undefined;
    const m = await this.loadMembership(user.id, impersonateOrg);
    if (!m) {
      if (this.reflector.getAllAndOverride<boolean>(ALLOW_NO_ORG, targets)) return true;
      throw new AppError('NO_ORGANIZATION', 'Finish setting up your shop first.', 403);
    }
    if (m.status === 'suspended' && !isSuperAdmin) {
      throw new AppError('ORG_SUSPENDED', 'This shop has been suspended. Contact support.', 403);
    }
    // After the trial ends (or a subscription payment fails) the shop keeps read access; changes need a plan.
    const isWrite = req.method !== 'GET' && req.method !== 'HEAD';
    const path: string = req.originalUrl ?? req.url ?? '';
    if (isWrite && !isSuperAdmin && !/^\/api\/v1\/(billing|account)(\/|\?|$)/.test(path)) {
      if (m.plan === 'trial' && m.trialOrdersUsed !== null && m.trialOrdersUsed >= TRIAL_ORDER_LIMIT)
        throw new AppError('TRIAL_EXPIRED', `Your ${TRIAL_ORDER_LIMIT} free orders are used up. You can still view everything; choose a plan to keep adding and changing records.`, 402);
      if (m.status === 'past_due')
        throw new AppError('SUBSCRIPTION_INACTIVE', 'Your subscription payment did not go through. Renew it to keep making changes.', 402);
    }

    const requestedBranch = req.headers['x-branch-id'] as string | undefined;
    const branchId = requestedBranch && m.branchIds.includes(requestedBranch) ? requestedBranch : m.defaultBranchId;

    const ctx: TenantContext = {
      orgId: m.orgId,
      branchId,
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      timezone: m.timezone,
      orgName: m.orgName,
      plan: m.plan,
      isSuperAdmin,
      ip: req.ip,
      userAgent: req.headers['user-agent'],
    };
    req.ctx = ctx;
    return true;
  }

  private async loadMembership(userId: string, impersonateOrg?: string): Promise<CachedMembership | null> {
    const key = impersonateOrg ? `imp:${impersonateOrg}` : userId;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit;

    let orgId: string | undefined = impersonateOrg;
    let defaultBranchId: string | null = null;
    if (!orgId) {
      const rows = await this.dbs.asUser(userId, (tx) =>
        tx.select().from(memberships).where(eq(memberships.userId, userId)).limit(1),
      );
      if (!rows[0]) return null;
      orgId = rows[0].organizationId;
      defaultBranchId = rows[0].defaultBranchId;
    }

    const loaded = await withTenant(this.dbs.db, { orgId, userId }, async (tx) => {
      const [row] = (
        await tx.execute<{
          name: string | null;
          status: string | null;
          plan: string | null;
          timezone: string | null;
          branches: Array<{ id: string; isDefault: boolean }>;
          trial_orders_used: number | null;
        }>(sql`
          select
            o.name,
            o.status,
            o.plan,
            s.timezone,
            coalesce((select json_agg(json_build_object('id', b.id, 'isDefault', b.is_default))
              from branches b where b.organization_id = ${orgId!} and b.is_active), '[]'::json) as branches,
            case when o.plan = 'trial' then (select count(*)::int from orders where organization_id = ${orgId!}) else null end as trial_orders_used
          from organizations o
          left join org_settings s on s.organization_id = o.id
          where o.id = ${orgId!}
          limit 1
        `)
      ).rows;
      return row ?? null;
    });
    if (!loaded?.name || !loaded.status || !loaded.plan) return null;
    const brs = loaded.branches ?? [];
    const fallbackBranch = brs.find((b) => b.isDefault)?.id ?? brs[0]?.id ?? null;
    const entry: CachedMembership = {
      orgId,
      orgName: loaded.name,
      status: loaded.status,
      plan: loaded.plan,
      trialOrdersUsed: loaded.trial_orders_used === null ? null : Number(loaded.trial_orders_used),
      timezone: loaded.timezone ?? 'Asia/Kolkata',
      defaultBranchId: defaultBranchId && brs.some((b) => b.id === defaultBranchId) ? defaultBranchId : fallbackBranch,
      branchIds: brs.map((b) => b.id),
      at: Date.now(),
    };
    cache.set(key, entry);
    return entry;
  }
}
