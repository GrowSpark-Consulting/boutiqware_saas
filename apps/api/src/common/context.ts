import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { AppError } from './errors';

/** Tenant context for one request. Never read tenant from request bodies. */
export interface TenantContext {
  orgId: string;
  branchId: string | null;
  userId: string;
  userName: string;
  userEmail: string;
  timezone: string;
  orgName: string;
  plan: string;
  isSuperAdmin: boolean;
  ip?: string;
  userAgent?: string;
}

/** Context for public (token) endpoints: tenant comes from the record behind the token. */
export interface PublicContext {
  orgId: string;
  userId: null;
  userName: string;
  timezone: string;
}

export const IS_PUBLIC = 'bw:public';
export const ALLOW_NO_ORG = 'bw:allowNoOrg';
export const SUPER_ADMIN = 'bw:superAdmin';

/** No session needed (QR scan, public invoice, order card, webhooks). */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Logged-in admin who may not have a shop yet (onboarding, /me). */
export const AllowNoOrg = () => SetMetadata(ALLOW_NO_ORG, true);
/** Platform staff only. */
export const SuperAdminOnly = () => SetMetadata(SUPER_ADMIN, true);
/** Marker kept for the "every route is @RequireAdmin or @Public" check; the guard enforces it globally. */
export const RequireAdmin = () => SetMetadata('bw:requireAdmin', true);

export const Ctx = createParamDecorator((_: unknown, ctx: ExecutionContext): TenantContext => {
  const req = ctx.switchToHttp().getRequest();
  if (!req.ctx) throw new AppError('NO_ORGANIZATION', 'Finish setting up your shop first.', 403);
  return req.ctx as TenantContext;
});

export const SessionUser = createParamDecorator((_: unknown, ctx: ExecutionContext) => {
  return ctx.switchToHttp().getRequest().user as { id: string; email: string; name: string };
});
