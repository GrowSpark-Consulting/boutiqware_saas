import { Injectable } from '@nestjs/common';
import { and, eq, isNull, ne, sql, organizations, orgSettings, users, orders, auditLogs, planLimits } from '@bw/db';
import { ORDER_STATUS_LABEL, TRIAL_ORDER_LIMIT, trialUsage, type OrderStatus } from '@bw/domain';
import type { adminOrderStatusUpdate, adminOrgOrdersQuery, adminOrgProfileUpdate, adminOrgsQuery, adminOrgUpdate, z } from '@bw/contracts';
import { DbService } from '../../common/db.service';
import { AppError, conflict, notFound } from '../../common/errors';
import { camelRow, camelRows, likeTerm, paged } from '../../common/helpers';
import { invalidateMembership } from '../../common/auth.guard';
import { RealtimeService } from '../../common/realtime.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
interface Staff {
  id: string;
  name: string;
  email: string;
  ip?: string;
  userAgent?: string;
}

function assertTimezone(tz: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
  } catch {
    throw new AppError('VALIDATION', `Unknown timezone: ${tz}`, 400);
  }
}

/**
 * Super admin (platform staff listed in SUPER_ADMIN_EMAILS). Uses the owner connection, which sees every shop;
 * each change is written to that shop's own activity log.
 */
@Injectable()
export class AdminService {
  constructor(
    private readonly dbs: DbService,
    private readonly realtime: RealtimeService,
  ) {}

  listOrgs(q: z.infer<typeof adminOrgsQuery>) {
    return this.dbs.admin.transaction(async (tx) => {
      const page = Math.max(1, Number(q.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(q.pageSize) || 20));
      const parts = [sql`true`];
      if (q.search?.trim()) {
        const s = likeTerm(q.search.trim());
        parts.push(sql`(o.name ilike ${s} or o.slug ilike ${s} or u.email ilike ${s} or u.name ilike ${s})`);
      }
      if (q.plan && q.plan !== 'all') parts.push(sql`o.plan = ${q.plan}`);
      if (q.status && q.status !== 'all') parts.push(sql`o.status = ${q.status}`);
      const where = sql.join(parts, sql` and `);
      const rows = await tx.execute(sql`
        select o.id, o.name, o.slug, o.plan, o.status, o.trial_ends_at, o.onboarding_done, o.business_type, o.created_at,
               u.name owner_name, u.email owner_email, s.phone, s.address, s.pricing_mode, s.timezone, s.gstin,
               (select count(*) from customers c where c.organization_id = o.id and c.deleted_at is null)::int customers,
               (select count(*) from orders x where x.organization_id = o.id and x.deleted_at is null)::int orders,
               (select count(*) from orders x where x.organization_id = o.id)::int total_orders_taken,
               (select count(*) from people p where p.organization_id = o.id and p.deleted_at is null)::int staff,
               (select count(*) from branches b where b.organization_id = o.id and b.is_active)::int branches,
               (select max(a.created_at) from audit_logs a where a.organization_id = o.id) last_activity_at,
               (select sb.status from subscriptions sb where sb.organization_id = o.id order by sb.created_at desc limit 1) subscription_status
        from organizations o left join users u on u.id = o.owner_user_id left join org_settings s on s.organization_id = o.id
        where ${where} order by o.created_at desc limit ${pageSize} offset ${(page - 1) * pageSize}`);
      const [{ total }] = (
        await tx.execute<{ total: number }>(sql`select count(*)::int total from organizations o left join users u on u.id = o.owner_user_id where ${where}`)
      ).rows;
      const [stats] = (
        await tx.execute(sql`
          select count(*)::int shops, count(*) filter (where status = 'active')::int active, count(*) filter (where status = 'suspended')::int suspended,
                 count(*) filter (where status = 'past_due')::int past_due,
                 count(*) filter (where plan = 'trial')::int on_trial, count(*) filter (where plan <> 'trial')::int paying
          from organizations`)
      ).rows as Row[];
      const data = camelRows<Row>(rows.rows).map((r) => ({
        ...r,
        trial: r.plan === 'trial' ? trialUsage(Number(r.totalOrdersTaken ?? 0), TRIAL_ORDER_LIMIT) : null,
      }));
      return { ...paged(data, Number(total), page, pageSize), stats: camelRow(stats!) };
    });
  }

  getOrg(id: string) {
    return this.dbs.admin.transaction(async (tx) => {
      const [row] = (
        await tx.execute(sql`
          select o.id, o.name, o.slug, o.plan, o.status, o.trial_ends_at, o.onboarding_done, o.onboarding_step, o.business_type, o.owner_user_id, o.created_at, o.updated_at,
                 u.name owner_account_name, u.email owner_email, u.email_verified owner_email_verified,
                 s.owner_name, s.phone, s.email contact_email, s.address, s.gstin, s.timezone, s.currency, s.pricing_mode, s.invoice_prefix, s.invoice_tax_percent,
                 (select count(*) from customers c where c.organization_id = o.id and c.deleted_at is null)::int customers,
                 (select count(*) from orders x where x.organization_id = o.id and x.deleted_at is null)::int orders,
                 (select count(*) from orders x where x.organization_id = o.id)::int total_orders_taken,
                 (select count(*) from people p where p.organization_id = o.id and p.deleted_at is null)::int staff,
                 (select count(*) from branches b where b.organization_id = o.id and b.is_active)::int branches,
                 (select max(a.created_at) from audit_logs a where a.organization_id = o.id) last_activity_at
          from organizations o
          left join users u on u.id = o.owner_user_id
          left join org_settings s on s.organization_id = o.id
          where o.id = ${id}
          limit 1`)
      ).rows as Row[];
      if (!row) throw notFound('Shop');
      const [sub] = (
        await tx.execute(sql`
          select id, plan, status, razorpay_subscription_id, current_period_end, created_at
          from subscriptions where organization_id = ${id} order by created_at desc limit 1`)
      ).rows as Row[];
      const plans = await tx.select().from(planLimits).orderBy(sql`${planLimits.pricePaise} asc`);
      const org = camelRow<Row>(row);
      return {
        ...org,
        invoiceTaxPercent: Number(org.invoiceTaxPercent ?? 0),
        trial: org.plan === 'trial' ? trialUsage(Number(org.totalOrdersTaken ?? 0), TRIAL_ORDER_LIMIT) : null,
        subscription: sub ? camelRow(sub) : null,
        plans,
      };
    });
  }

  updateOrg(staff: Staff, id: string, b: z.infer<typeof adminOrgUpdate>) {
    return this.dbs.admin.transaction(async (tx) => {
      const [before] = await tx.select().from(organizations).where(eq(organizations.id, id)).for('update');
      if (!before) throw notFound('Shop');
      const set: Partial<typeof organizations.$inferInsert> = {};
      if (b.plan !== undefined) set.plan = b.plan;
      if (b.status !== undefined) set.status = b.status;
      if (b.trialEndsAt !== undefined) {
        if (b.trialEndsAt && Number.isNaN(Date.parse(b.trialEndsAt))) throw new AppError('VALIDATION', 'Invalid trial end date', 400);
        set.trialEndsAt = b.trialEndsAt ? new Date(b.trialEndsAt) : null;
      }
      if (!Object.keys(set).length) throw new AppError('VALIDATION', 'Nothing to change', 400);
      const [after] = await tx.update(organizations).set(set).where(eq(organizations.id, id)).returning();
      await tx.insert(auditLogs).values({
        organizationId: id,
        userId: staff.id,
        userName: `${staff.name} (platform support)`,
        action: b.status === 'suspended' ? 'SUSPEND_ORG' : b.status === 'active' && before.status === 'suspended' ? 'REACTIVATE_ORG' : 'UPDATE_ORG',
        entityType: 'organization',
        entityId: id,
        description: `Subscription updated by platform support (${Object.keys(set).join(', ')})`,
        before: { plan: before.plan, status: before.status, trialEndsAt: before.trialEndsAt },
        after: { plan: after!.plan, status: after!.status, trialEndsAt: after!.trialEndsAt },
        ip: staff.ip ?? null,
        userAgent: staff.userAgent ?? null,
      });
      invalidateMembership(id);
      return after;
    });
  }

  updateOrgProfile(staff: Staff, id: string, b: z.infer<typeof adminOrgProfileUpdate>) {
    return this.dbs.admin.transaction(async (tx) => {
      const [org] = await tx.select().from(organizations).where(eq(organizations.id, id)).for('update');
      if (!org) throw notFound('Shop');
      const [owner] = await tx.select().from(users).where(eq(users.id, org.ownerUserId)).for('update');
      const [settings] = await tx.select().from(orgSettings).where(eq(orgSettings.organizationId, id)).for('update');

      if (b.timezone !== undefined) assertTimezone(b.timezone);

      const orgSet: Partial<typeof organizations.$inferInsert> = {};
      if (b.shopName !== undefined) orgSet.name = b.shopName;
      if (b.businessType !== undefined) orgSet.businessType = b.businessType || null;

      const userSet: Partial<typeof users.$inferInsert> = {};
      if (b.ownerAccountName !== undefined) userSet.name = b.ownerAccountName;
      if (b.ownerEmail !== undefined) {
        const nextEmail = b.ownerEmail.toLowerCase();
        if (!owner) throw notFound('Owner account');
        if (nextEmail !== owner.email.toLowerCase()) {
          const [dup] = await tx
            .select({ id: users.id })
            .from(users)
            .where(and(sql`lower(${users.email}) = ${nextEmail}`, ne(users.id, owner.id)))
            .limit(1);
          if (dup) throw conflict('EMAIL_EXISTS', 'Another account already uses that email address.');
          userSet.email = nextEmail;
        }
      }

      const settingsSet: Partial<typeof orgSettings.$inferInsert> = {};
      if (b.ownerName !== undefined) settingsSet.ownerName = b.ownerName || null;
      if (b.phone !== undefined) settingsSet.phone = b.phone || null;
      if (b.email !== undefined) settingsSet.email = b.email || null;
      if (b.address !== undefined) settingsSet.address = b.address || null;
      if (b.gstin !== undefined) settingsSet.gstin = b.gstin || null;
      if (b.timezone !== undefined) settingsSet.timezone = b.timezone;
      if (b.currency !== undefined) settingsSet.currency = b.currency.toUpperCase();
      if (b.pricingMode !== undefined) settingsSet.pricingMode = b.pricingMode;
      if (b.invoicePrefix !== undefined) settingsSet.invoicePrefix = b.invoicePrefix.toUpperCase();
      if (b.invoiceTaxPercent !== undefined) settingsSet.invoiceTaxPercent = b.invoiceTaxPercent;

      const changedKeys = [...Object.keys(orgSet), ...Object.keys(userSet).map((k) => `account.${k}`), ...Object.keys(settingsSet)];
      if (!changedKeys.length) throw new AppError('VALIDATION', 'Nothing to change', 400);

      if (Object.keys(orgSet).length) await tx.update(organizations).set(orgSet).where(eq(organizations.id, id));
      if (Object.keys(userSet).length && owner) await tx.update(users).set({ ...userSet, updatedAt: new Date() }).where(eq(users.id, owner.id));
      if (Object.keys(settingsSet).length) {
        if (settings) {
          await tx.update(orgSettings).set(settingsSet).where(eq(orgSettings.organizationId, id));
        } else {
          await tx.insert(orgSettings).values({ organizationId: id, ...settingsSet });
        }
      }

      await tx.insert(auditLogs).values({
        organizationId: id,
        userId: staff.id,
        userName: `${staff.name} (platform support)`,
        action: 'UPDATE_PROFILE',
        entityType: 'organization',
        entityId: id,
        description: `Account profile updated by platform support (${changedKeys.join(', ')})`,
        before: {
          name: org.name,
          businessType: org.businessType,
          ownerAccountName: owner?.name ?? null,
          ownerEmail: owner?.email ?? null,
          ownerName: settings?.ownerName ?? null,
          phone: settings?.phone ?? null,
          email: settings?.email ?? null,
          address: settings?.address ?? null,
          gstin: settings?.gstin ?? null,
          timezone: settings?.timezone ?? null,
          currency: settings?.currency ?? null,
          pricingMode: settings?.pricingMode ?? null,
          invoicePrefix: settings?.invoicePrefix ?? null,
          invoiceTaxPercent: settings ? Number(settings.invoiceTaxPercent) : null,
        },
        after: {
          ...orgSet,
          ownerAccountName: userSet.name ?? owner?.name ?? null,
          ownerEmail: userSet.email ?? owner?.email ?? null,
          ...settingsSet,
        },
        ip: staff.ip ?? null,
        userAgent: staff.userAgent ?? null,
      });
      invalidateMembership(id);
      if (org.ownerUserId) invalidateMembership(org.ownerUserId);
      return this.getOrgInTx(tx, id);
    });
  }

  private async getOrgInTx(tx: Parameters<Parameters<DbService['admin']['transaction']>[0]>[0], id: string) {
    const [row] = (
      await tx.execute(sql`
        select o.id, o.name, o.slug, o.plan, o.status, o.trial_ends_at, o.onboarding_done, o.onboarding_step, o.business_type, o.owner_user_id, o.created_at, o.updated_at,
               u.name owner_account_name, u.email owner_email, u.email_verified owner_email_verified,
               s.owner_name, s.phone, s.email contact_email, s.address, s.gstin, s.timezone, s.currency, s.pricing_mode, s.invoice_prefix, s.invoice_tax_percent,
               (select count(*) from customers c where c.organization_id = o.id and c.deleted_at is null)::int customers,
               (select count(*) from orders x where x.organization_id = o.id and x.deleted_at is null)::int orders,
               (select count(*) from orders x where x.organization_id = o.id)::int total_orders_taken,
               (select count(*) from people p where p.organization_id = o.id and p.deleted_at is null)::int staff,
               (select count(*) from branches b where b.organization_id = o.id and b.is_active)::int branches,
               (select max(a.created_at) from audit_logs a where a.organization_id = o.id) last_activity_at
        from organizations o
        left join users u on u.id = o.owner_user_id
        left join org_settings s on s.organization_id = o.id
        where o.id = ${id}
        limit 1`)
    ).rows as Row[];
    if (!row) throw notFound('Shop');
    const org = camelRow<Row>(row);
    return {
      ...org,
      invoiceTaxPercent: Number(org.invoiceTaxPercent ?? 0),
      trial: org.plan === 'trial' ? trialUsage(Number(org.totalOrdersTaken ?? 0), TRIAL_ORDER_LIMIT) : null,
    };
  }

  listOrgOrders(orgId: string, q: z.infer<typeof adminOrgOrdersQuery>) {
    return this.dbs.admin.transaction(async (tx) => {
      const [org] = await tx.select({ id: organizations.id }).from(organizations).where(eq(organizations.id, orgId));
      if (!org) throw notFound('Shop');
      const page = Math.max(1, Number(q.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(q.pageSize) || 20));
      const parts = [sql`x.organization_id = ${orgId}`, sql`x.deleted_at is null`];
      if (q.status && q.status !== 'all') parts.push(sql`x.status = ${q.status}`);
      if (q.search?.trim()) {
        const s = likeTerm(q.search.trim());
        parts.push(sql`(x.code ilike ${s} or c.name ilike ${s} or c.phone ilike ${s})`);
      }
      const where = sql.join(parts, sql` and `);
      const rows = await tx.execute(sql`
        select x.id, x.code, x.status, x.payment_status, x.order_date, x.delivery_date,
               x.total_min_paise, x.total_max_paise, x.final_amount_paise, x.total_paid_paise,
               x.pricing_locked, x.is_rush, x.cancel_reason, x.cancelled_at, x.delivered_at, x.updated_at,
               c.name customer_name, c.phone customer_phone,
               (select count(*) from garments g where g.order_id = x.id and g.deleted_at is null)::int garment_count
        from orders x
        join customers c on c.id = x.customer_id
        where ${where}
        order by x.order_date desc
        limit ${pageSize} offset ${(page - 1) * pageSize}`);
      const [{ total }] = (
        await tx.execute<{ total: number }>(sql`
          select count(*)::int total from orders x join customers c on c.id = x.customer_id where ${where}`)
      ).rows;
      return paged(
        camelRows<Row>(rows.rows).map((r) => ({
          ...r,
          totalMinPaise: Number(r.totalMinPaise ?? 0),
          totalMaxPaise: Number(r.totalMaxPaise ?? 0),
          finalAmountPaise: r.finalAmountPaise === null || r.finalAmountPaise === undefined ? null : Number(r.finalAmountPaise),
          totalPaidPaise: Number(r.totalPaidPaise ?? 0),
        })),
        Number(total),
        page,
        pageSize,
      );
    });
  }

  async updateOrderStatus(staff: Staff, orgId: string, orderId: string, b: z.infer<typeof adminOrderStatusUpdate>) {
    const result = await this.dbs.admin.transaction(async (tx) => {
      const [before] = await tx
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.organizationId, orgId), isNull(orders.deletedAt)))
        .for('update');
      if (!before) throw notFound('Order');
      if (before.status === b.status) return before;

      const now = new Date();
      const set: Partial<typeof orders.$inferInsert> = { status: b.status };
      if (b.status === 'delivered') {
        set.deliveredAt = now;
        set.cancelledAt = null;
        set.cancelReason = null;
      } else if (b.status === 'cancelled') {
        set.cancelledAt = now;
        set.cancelReason = b.reason?.trim() || 'Cancelled by platform support';
        set.deliveredAt = null;
      } else {
        if (before.status === 'delivered') set.deliveredAt = null;
        if (before.status === 'cancelled') {
          set.cancelledAt = null;
          set.cancelReason = null;
        }
      }

      const [after] = await tx.update(orders).set(set).where(and(eq(orders.id, orderId), eq(orders.organizationId, orgId))).returning();
      const fromLabel = ORDER_STATUS_LABEL[before.status as OrderStatus] ?? before.status;
      const toLabel = ORDER_STATUS_LABEL[b.status as OrderStatus] ?? b.status;
      await tx.insert(auditLogs).values({
        organizationId: orgId,
        userId: staff.id,
        userName: `${staff.name} (platform support)`,
        action: 'ADMIN_ORDER_STATUS',
        entityType: 'order',
        entityId: orderId,
        description: `Order #${before.code} status changed from ${fromLabel} to ${toLabel} by platform support${b.reason?.trim() ? `: ${b.reason.trim()}` : ''}`,
        before: { status: before.status, deliveredAt: before.deliveredAt, cancelledAt: before.cancelledAt, cancelReason: before.cancelReason },
        after: { status: after!.status, deliveredAt: after!.deliveredAt, cancelledAt: after!.cancelledAt, cancelReason: after!.cancelReason },
        ip: staff.ip ?? null,
        userAgent: staff.userAgent ?? null,
      });
      return after!;
    });
    this.realtime.toOrg(orgId, 'order.updated', { orderId });
    return result;
  }

  /** Records the impersonation in the shop's activity log; the web app then sends x-impersonate-org on each request. */
  impersonate(staff: Staff, id: string) {
    return this.dbs.admin.transaction(async (tx) => {
      const [org] = await tx.select().from(organizations).where(eq(organizations.id, id));
      if (!org) throw notFound('Shop');
      await tx.insert(auditLogs).values({
        organizationId: id,
        userId: staff.id,
        userName: `${staff.name} (platform support)`,
        action: 'IMPERSONATE',
        entityType: 'organization',
        entityId: id,
        description: `Platform support (${staff.email}) opened this shop`,
        ip: staff.ip ?? null,
        userAgent: staff.userAgent ?? null,
      });
      return { orgId: org.id, orgName: org.name, header: 'x-impersonate-org', value: org.id };
    });
  }
}
