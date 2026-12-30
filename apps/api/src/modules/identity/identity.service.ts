import { Injectable } from '@nestjs/common';
import { uuidv7 } from 'uuidv7';
import {
  and, asc, count, eq, ne, sql, withTenant,
  organizations, orgSettings, branches, memberships, categories, users, planLimits, subscriptions,
  seedOrgBasics, seedCatalog, type BusinessType,
} from '@bw/db';
import type {
  onboardingOrganization, onboardingBranch, onboardingSeed, onboardingStaff, orgSettingsUpdate, branchInput, accountUpdate, z,
} from '@bw/contracts';
import { DEFAULT_CRM_RULES } from '@bw/domain';
import { trialUsage } from '@bw/domain';
import { ordersTaken } from '../../common/limits';
import { DbService } from '../../common/db.service';
import { StorageService } from '../../common/storage.service';
import type { TenantContext } from '../../common/context';
import { AppError, notFound } from '../../common/errors';
import { audit, camelRows, hashPin } from '../../common/helpers';
import { invalidateMembership } from '../../common/auth.guard';
import { assertWithinPlan } from '../../common/limits';
import { PeopleService } from '../people/people.service';

interface SessionUser {
  id: string;
  name: string;
  email: string;
}


/** A logo is a web URL or a key under this shop's own storage prefix, never another shop's file. */
function safeLogo(orgId: string, logo: string | null | undefined): string | null | undefined {
  if (logo === undefined) return undefined;
  if (!logo) return null;
  if (/^https:\/\//.test(logo) || logo.startsWith(`org/${orgId}/`)) return logo;
  throw new AppError('BAD_FILE_KEY', 'Invalid logo file.', 400);
}

function slugify(name: string) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'shop'
  );
}

@Injectable()
export class IdentityService {
  constructor(
    private readonly dbs: DbService,
    private readonly peopleSvc: PeopleService,
    private readonly storage: StorageService,
  ) {}

  private async membershipFor(userId: string) {
    const rows = await this.dbs.asUser(userId, (tx) => tx.select().from(memberships).where(eq(memberships.userId, userId)).limit(1));
    return rows[0] ?? null;
  }

  /** Everything the portal shell needs: admin, shop, settings, branches, onboarding state. */
  async me(user: SessionUser, isSuperAdmin: boolean, ctx?: TenantContext) {
    const m = ctx ? { organizationId: ctx.orgId } : await this.membershipFor(user.id);
    if (!m) return { user, isSuperAdmin, organization: null, settings: null, branches: [], currentBranchId: null, limits: null };
    return withTenant(this.dbs.db, { orgId: m.organizationId, userId: user.id }, async (tx) => {
      const [org] = await tx.select().from(organizations).where(eq(organizations.id, m.organizationId));
      const [settings] = await tx.select().from(orgSettings).where(eq(orgSettings.organizationId, m.organizationId));
      const brs = await tx.select().from(branches).where(eq(branches.organizationId, m.organizationId)).orderBy(asc(branches.createdAt));
      const [limits] = org ? await tx.select().from(planLimits).where(eq(planLimits.plan, org.plan)) : [];
      const trial = org?.plan === 'trial' ? trialUsage(await ordersTaken(tx, m.organizationId)) : null;
      const { scanPinHash, ...safeSettings } = settings ?? ({} as typeof orgSettings.$inferSelect);
      return {
        user,
        isSuperAdmin,
        organization: org ?? null,
        settings: settings
          ? {
              ...safeSettings,
              // logoUrl holds the storage key; the shell shows this short-lived signed URL.
              logoDisplayUrl: await this.storage.downloadUrl(settings.logoUrl).catch(() => null),
              scanPinSet: !!scanPinHash,
              crmRules: { ...DEFAULT_CRM_RULES, ...(settings.crmRules ?? {}) },
            }
          : null,
        branches: brs,
        currentBranchId: ctx?.branchId ?? brs.find((b) => b.isDefault)?.id ?? brs[0]?.id ?? null,
        limits: limits ?? null,
        trial,
      };
    });
  }

  // ---------------- onboarding ----------------

  async createOrganization(user: SessionUser, input: z.infer<typeof onboardingOrganization>) {
    const existing = await this.membershipFor(user.id);
    if (existing) {
      // Re-submitting step 1 updates the shop details.
      return withTenant(this.dbs.db, { orgId: existing.organizationId, userId: user.id }, async (tx) => {
        await tx.update(organizations).set({ name: input.shopName, onboardingStep: 2 }).where(eq(organizations.id, existing.organizationId));
        await tx
          .update(orgSettings)
          .set({ ownerName: input.ownerName, phone: input.phone, email: input.email, address: input.address ?? null, gstin: input.gstin ?? null, logoUrl: safeLogo(existing.organizationId, input.logoUrl) ?? null })
          .where(eq(orgSettings.organizationId, existing.organizationId));
        invalidateMembership(user.id);
        return { organizationId: existing.organizationId };
      });
    }

    const orgId = uuidv7();
    await withTenant(this.dbs.db, { orgId, userId: user.id }, async (tx) => {
      await tx.insert(organizations).values({
        id: orgId,
        name: input.shopName,
        slug: `${slugify(input.shopName)}-${orgId.slice(-6)}`,
        ownerUserId: user.id,
        plan: 'trial',
        trialEndsAt: null, // the free trial is order-based (TRIAL_ORDER_LIMIT), not time-based
        status: 'active',
        onboardingStep: 2,
      });
      await tx.insert(orgSettings).values({
        organizationId: orgId,
        ownerName: input.ownerName,
        phone: input.phone,
        email: input.email,
        address: input.address ?? null,
        gstin: input.gstin ?? null,
        logoUrl: safeLogo(orgId, input.logoUrl) ?? null,
        crmRules: {},
      });
      await tx.insert(memberships).values({ organizationId: orgId, userId: user.id, role: 'owner' });
      await tx.insert(subscriptions).values({ organizationId: orgId, plan: 'trial', status: 'active', currentPeriodEnd: null });
      await seedOrgBasics(tx, orgId);
      await audit(tx, { orgId, userId: user.id, userName: user.name }, 'CREATE', 'organization', orgId, { description: `Shop "${input.shopName}" created` });
    });
    invalidateMembership(user.id);
    return { organizationId: orgId };
  }

  async createFirstBranch(ctx: TenantContext, input: z.infer<typeof onboardingBranch>) {
    return this.dbs.tx(ctx, async (tx) => {
      const [existing] = await tx.select().from(branches).where(eq(branches.organizationId, ctx.orgId)).limit(1);
      let branch;
      if (existing) {
        [branch] = await tx.update(branches).set({ name: input.name, address: input.address ?? null, phone: input.phone ?? null }).where(eq(branches.id, existing.id)).returning();
      } else {
        [branch] = await tx.insert(branches).values({ organizationId: ctx.orgId, name: input.name, address: input.address ?? null, phone: input.phone ?? null, isDefault: true }).returning();
      }
      await tx.update(memberships).set({ defaultBranchId: branch!.id }).where(and(eq(memberships.organizationId, ctx.orgId), eq(memberships.userId, ctx.userId)));
      await tx.update(organizations).set({ onboardingStep: 3 }).where(eq(organizations.id, ctx.orgId));
      invalidateMembership(ctx.orgId);
      return branch;
    });
  }

  async seed(ctx: TenantContext, input: z.infer<typeof onboardingSeed>) {
    return this.dbs.tx(ctx, async (tx) => {
      const [{ n }] = await tx.select({ n: count() }).from(categories).where(eq(categories.organizationId, ctx.orgId));
      if (n === 0) await seedCatalog(tx, ctx.orgId, input.businessType as BusinessType);
      await tx.update(organizations).set({ businessType: input.businessType, onboardingStep: 4 }).where(eq(organizations.id, ctx.orgId));
      return { seeded: n === 0 };
    });
  }

  async addStaff(ctx: TenantContext, input: z.infer<typeof onboardingStaff>) {
    return this.dbs.tx(ctx, async (tx) => {
      const created = [];
      for (const s of input.staff) created.push(await this.peopleSvc.createInTx(tx, ctx, { type: s.type, name: s.name, phone: s.phone ?? null }));
      await tx.update(organizations).set({ onboardingStep: 5 }).where(eq(organizations.id, ctx.orgId));
      return { created: created.length };
    });
  }

  async complete(ctx: TenantContext) {
    return this.dbs.tx(ctx, async (tx) => {
      const [{ n }] = await tx.select({ n: count() }).from(branches).where(eq(branches.organizationId, ctx.orgId));
      if (n === 0) throw new AppError('BRANCH_REQUIRED', 'Add your first branch before finishing.', 400);
      await tx.update(organizations).set({ onboardingDone: true, onboardingStep: 6 }).where(eq(organizations.id, ctx.orgId));
      invalidateMembership(ctx.orgId);
      return { ok: true };
    });
  }

  // ---------------- settings & branches ----------------

  async updateSettings(ctx: TenantContext, input: z.infer<typeof orgSettingsUpdate>) {
    return this.dbs.tx(ctx, async (tx) => {
      const [before] = await tx.select().from(orgSettings).where(eq(orgSettings.organizationId, ctx.orgId));
      if (!before) throw notFound('Settings');
      const { name, scanPin, crmRules, email, ...rest } = input;
      const patch: Partial<typeof orgSettings.$inferInsert> = { ...rest, logoUrl: safeLogo(ctx.orgId, rest.logoUrl), invoicePrefix: rest.invoicePrefix || undefined };
      if (email !== undefined) patch.email = email || null;
      if (crmRules) patch.crmRules = { ...(before.crmRules ?? {}), ...crmRules } as Record<string, number>;
      if (scanPin) patch.scanPinHash = hashPin(ctx.orgId, scanPin);
      if (input.scanPinRequired && !scanPin && !before.scanPinHash) throw new AppError('PIN_REQUIRED', 'Set a 4-digit PIN to require it on scans.', 400);
      const [after] = await tx.update(orgSettings).set(patch).where(eq(orgSettings.organizationId, ctx.orgId)).returning();
      if (name) await tx.update(organizations).set({ name }).where(eq(organizations.id, ctx.orgId));
      const { scanPinHash: _a, ...beforeSafe } = before;
      const { scanPinHash: _b, ...afterSafe } = after!;
      await audit(tx, ctx, 'UPDATE', 'settings', ctx.orgId, { before: beforeSafe, after: afterSafe });
      invalidateMembership(ctx.orgId);
      return afterSafe;
    });
  }

  listBranches(ctx: TenantContext) {
    return this.dbs.tx(ctx, async (tx) => {
      const rows = await tx.execute(sql`
        select b.*, (select count(*)::int from orders o where o.branch_id = b.id and o.status not in ('delivered','cancelled')) as open_orders
        from branches b order by b.created_at asc`);
      return camelRows(rows.rows);
    });
  }

  createBranch(ctx: TenantContext, input: z.infer<typeof branchInput>) {
    return this.dbs.tx(ctx, async (tx) => {
      await assertWithinPlan(tx, ctx.orgId, 'branches');
      if (input.isDefault) await tx.update(branches).set({ isDefault: false }).where(eq(branches.organizationId, ctx.orgId));
      const [row] = await tx.insert(branches).values({ organizationId: ctx.orgId, ...input, isDefault: !!input.isDefault }).returning();
      await audit(tx, ctx, 'CREATE', 'branch', row!.id, { after: row });
      invalidateMembership(ctx.orgId);
      return row;
    });
  }

  updateBranch(ctx: TenantContext, id: string, input: Partial<z.infer<typeof branchInput>> & { isActive?: boolean }) {
    return this.dbs.tx(ctx, async (tx) => {
      const [current] = await tx.select().from(branches).where(eq(branches.id, id));
      if (!current) throw notFound('Branch');
      if (input.isActive === false && (current.isDefault || input.isDefault))
        throw new AppError('DEFAULT_BRANCH', 'The default branch cannot be turned off. Make another branch the default first.', 400);
      if (input.isDefault && (input.isActive === false || (!current.isActive && input.isActive !== true)))
        throw new AppError('BRANCH_INACTIVE', 'Turn this branch on before making it the default.', 400);
      if (input.isDefault) await tx.update(branches).set({ isDefault: false }).where(and(eq(branches.organizationId, ctx.orgId), ne(branches.id, id)));
      const [row] = await tx.update(branches).set(input).where(eq(branches.id, id)).returning();
      if (!row) throw notFound('Branch');
      await audit(tx, ctx, 'UPDATE', 'branch', id, { after: row });
      invalidateMembership(ctx.orgId);
      return row;
    });
  }

  /** Admin name/email. Password changes go through Better Auth (verifies the current password). */
  async updateAccount(ctx: TenantContext, input: z.infer<typeof accountUpdate>) {
    const patch: Partial<typeof users.$inferInsert> = {};
    if (input.name) patch.name = input.name;
    if (input.email && input.email.toLowerCase() !== ctx.userEmail.toLowerCase()) {
      const [taken] = await this.dbs.db.select({ id: users.id }).from(users).where(eq(users.email, input.email.toLowerCase()));
      if (taken) throw new AppError('EMAIL_TAKEN', 'This email is already used by another account.', 409);
      patch.email = input.email.toLowerCase();
    }
    if (Object.keys(patch).length) {
      await this.dbs.db.update(users).set({ ...patch, updatedAt: new Date() }).where(eq(users.id, ctx.userId));
      await this.dbs.tx(ctx, (tx) => audit(tx, ctx, 'UPDATE', 'account', ctx.userId, { after: patch }));
    }
    return { ok: true };
  }
}
