import { Injectable, Logger } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { and, eq, sql, notifications, files, whatsappTemplates, subscriptions, organizations, planLimits, auditLogs, DEFAULT_WHATSAPP_TEMPLATES } from '@bw/db';
import type { uploadUrlInput, whatsappTemplateUpdate, z } from '@bw/contracts';
import { DbService } from '../../common/db.service';
import { StorageService } from '../../common/storage.service';
import type { TenantContext } from '../../common/context';
import { AppError, notFound } from '../../common/errors';
import { rateLimit } from '../../common/rate-limit';
import { TRIAL_ORDER_LIMIT, trialUsage } from '@bw/domain';
import { ordersTaken } from '../../common/limits';
import { audit, camelRow, camelRows, likeTerm, paged, redactSecrets, todayInTz } from '../../common/helpers';
import { invalidateMembership } from '../../common/auth.guard';
import { env } from '../../env';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

export const WHATSAPP_PLACEHOLDERS: Record<string, string[]> = {
  ORDER_CONFIRMED: ['customerName', 'shopName', 'orderCode', 'garmentCount', 'deliveryDate', 'orderCardUrl'],
  PAYMENT_RECEIVED: ['customerName', 'shopName', 'orderCode', 'amount', 'method', 'balance'],
  READY_FOR_DELIVERY: ['customerName', 'shopName', 'orderCode', 'balance'],
};
const WA_LABELS: Record<string, string> = { ORDER_CONFIRMED: 'Order confirmed', PAYMENT_RECEIVED: 'Payment received', READY_FOR_DELIVERY: 'Ready for delivery' };

/** Notifications, activity log, file uploads, WhatsApp templates and the shop's SaaS subscription. */
@Injectable()
export class PlatformService {
  private readonly log = new Logger('Platform');

  constructor(
    private readonly dbs: DbService,
    private readonly storage: StorageService,
  ) {}

  // ---------------- notifications ----------------
  private mine(ctx: TenantContext) {
    return sql`(n.user_id is null or n.user_id = ${ctx.userId})`;
  }

  listNotifications(ctx: TenantContext, q: { status?: 'all' | 'unread' | 'read'; type?: string; search?: string; page?: number; pageSize?: number }) {
    return this.dbs.tx(ctx, async (tx) => {
      const page = q.page ?? 1;
      const pageSize = q.pageSize ?? 20;
      const state = q.status === 'unread' ? sql`and n.read_at is null` : q.status === 'read' ? sql`and n.read_at is not null` : sql``;
      const term = q.search ? likeTerm(q.search) : null;
      const where = sql`${this.mine(ctx)} ${state} ${q.type ? sql`and n.type = ${q.type}` : sql``} ${term ? sql`and (n.title ilike ${term} or n.message ilike ${term})` : sql``}`;
      const rows = await tx.execute(sql`select n.* from notifications n where ${where} order by n.created_at desc, n.id desc limit ${pageSize} offset ${(page - 1) * pageSize}`);
      const [c] = (
        await tx.execute<{ matching: number; total: number; unread: number }>(sql`
          select (select count(*) from notifications n where ${where})::int matching,
                 count(*)::int total, count(*) filter (where n.read_at is null)::int unread
          from notifications n where ${this.mine(ctx)}`)
      ).rows;
      const types = (
        await tx.execute<{ type: string; n: number; unread: number }>(sql`
          select n.type, count(*)::int n, count(*) filter (where n.read_at is null)::int unread
          from notifications n where ${this.mine(ctx)} group by n.type order by n desc`)
      ).rows;
      return {
        ...paged(camelRows<Row>(rows.rows), Number(c!.matching), page, pageSize),
        counts: { total: Number(c!.total), unread: Number(c!.unread), read: Number(c!.total) - Number(c!.unread) },
        unread: Number(c!.unread),
        types: types.map((t) => ({ value: t.type, count: Number(t.n), unread: Number(t.unread) })),
      };
    });
  }

  unreadCount(ctx: TenantContext) {
    return this.dbs.tx(ctx, async (tx) => {
      const [{ n }] = (await tx.execute<{ n: number }>(sql`select count(*)::int n from notifications n where ${this.mine(ctx)} and n.read_at is null`)).rows;
      return { count: Number(n) };
    });
  }

  markRead(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const r = await tx.execute(sql`update notifications n set read_at = coalesce(n.read_at, now()) where n.id = ${id}::uuid and ${this.mine(ctx)} returning n.*`);
      if (!r.rows[0]) throw notFound('Notification');
      return camelRow(r.rows[0]);
    });
  }

  /** Deletes for everyone who can see it: shop-wide notifications (no user) are shared by the shop's admins. */
  deleteNotification(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const r = await tx.execute(sql`delete from notifications n where n.id = ${id}::uuid and ${this.mine(ctx)} returning n.id`);
      if (!r.rows[0]) throw notFound('Notification');
      return { deleted: 1 };
    });
  }

  bulkNotifications(ctx: TenantContext, b: { ids: string[]; action: 'read' | 'delete' }) {
    return this.dbs.tx(ctx, async (tx) => {
      const ids = sql.join(b.ids.map((id) => sql`${id}::uuid`), sql`, `);
      const r =
        b.action === 'read'
          ? await tx.execute(sql`update notifications n set read_at = coalesce(n.read_at, now()) where n.id in (${ids}) and ${this.mine(ctx)}`)
          : await tx.execute(sql`delete from notifications n where n.id in (${ids}) and ${this.mine(ctx)}`);
      return { updated: r.rowCount ?? 0 };
    });
  }

  markAllRead(ctx: TenantContext) {
    return this.dbs.tx(ctx, async (tx) => {
      const r = await tx.execute(sql`update notifications n set read_at = now() where n.read_at is null and ${this.mine(ctx)}`);
      return { updated: r.rowCount ?? 0 };
    });
  }

  // ---------------- activity log ----------------
  auditLogs(
    ctx: TenantContext,
    q: { entityType?: string; entityId?: string; action?: string; userId?: string; search?: string; from?: string; to?: string; page?: number; pageSize?: number },
  ) {
    return this.dbs.tx(ctx, async (tx) => {
      const page = q.page ?? 1;
      const pageSize = q.pageSize ?? 20;
      const day = sql`(a.created_at at time zone ${ctx.timezone})::date`;
      const parts = [sql`true`];
      if (q.entityType && q.entityType !== 'all') parts.push(sql`a.entity_type = ${q.entityType}`);
      if (q.entityId) parts.push(sql`a.entity_id = ${q.entityId}`);
      if (q.action && q.action !== 'all') parts.push(sql`a.action = ${q.action}`);
      if (q.userId) parts.push(sql`a.user_id = ${q.userId}`);
      if (q.from) parts.push(sql`${day} >= ${q.from}::date`);
      if (q.to) parts.push(sql`${day} <= ${q.to}::date`);
      if (q.search?.trim()) {
        const s = likeTerm(q.search.trim());
        parts.push(sql`(a.description ilike ${s} or a.user_name ilike ${s} or a.entity_id ilike ${s} or a.action ilike ${s})`);
      }
      const where = sql.join(parts, sql` and `);
      const rows = await tx.execute(sql`
        select a.id, a.user_id, a.user_name, a.action, a.entity_type, a.entity_id, a.description, a.before, a.after, a.ip, a.user_agent, a.created_at
        from audit_logs a where ${where} order by a.created_at desc limit ${pageSize} offset ${(page - 1) * pageSize}`);
      const [{ total }] = (await tx.execute<{ total: number }>(sql`select count(*)::int total from audit_logs a where ${where}`)).rows;
      const facets = await tx.execute<{ kind: string; value: string; n: number }>(sql`
        select 'entityType' kind, entity_type value, count(*)::int n from audit_logs group by entity_type
        union all select 'action', action, count(*)::int from audit_logs group by action order by 1, 3 desc`);
      const [{ today }] = (await tx.execute<{ today: number }>(sql`select count(*)::int today from audit_logs a where ${day} = ${todayInTz(ctx.timezone)}::date`)).rows;
      const users = await tx.execute<{ user_id: string; user_name: string; n: number }>(sql`
        select a.user_id, (array_agg(a.user_name order by a.created_at desc))[1] user_name, count(*)::int n from audit_logs a where a.user_id is not null group by a.user_id order by n desc limit 50`);
      // Older entries may hold a share-link token in their snapshot; never send it out.
      const data = camelRows<Row>(rows.rows).map((r) => ({ ...r, before: redactSecrets(r.before), after: redactSecrets(r.after) }));
      return {
        ...paged(data, Number(total), page, pageSize),
        users: users.rows.map((u) => ({ value: u.user_id, label: u.user_name || 'Unknown', count: Number(u.n) })),
        today: Number(today),
        entityTypes: facets.rows.filter((f) => f.kind === 'entityType').map((f) => ({ value: f.value, count: Number(f.n) })),
        actions: facets.rows.filter((f) => f.kind === 'action').map((f) => ({ value: f.value, count: Number(f.n) })),
      };
    });
  }

  // ---------------- files ----------------
  /** Signed upload URL; the key is always under this shop's prefix, so other shops' files cannot be targeted. */
  uploadUrl(ctx: TenantContext, b: z.infer<typeof uploadUrlInput>) {
    return this.dbs.tx(ctx, async (tx) => {
      const key = this.storage.newKey(ctx.orgId, b.fileName);
      const up = await this.storage.uploadUrl(key, b.mime);
      const [f] = await tx
        .insert(files)
        .values({ organizationId: ctx.orgId, key, mime: b.mime, size: b.size, fileName: b.fileName, entityType: b.entityType ?? null, entityId: b.entityId ?? null })
        .returning();
      return { fileId: f!.id, key, uploadUrl: up.url, method: up.method, headers: up.headers, maxBytes: b.size, mode: this.storage.mode };
    });
  }

  /** Signed download URL for one of this shop's files. */
  async downloadUrl(ctx: TenantContext, key: string) {
    if (!key?.startsWith(`org/${ctx.orgId}/`)) throw new AppError('FORBIDDEN', 'That file belongs to another shop.', 403);
    return { url: await this.storage.downloadUrl(key) };
  }

  /** Local development only: the browser PUTs the file to the signed URL. */
  async localUpload(q: { key?: string; exp?: string; sig?: string }, body: unknown) {
    if (this.storage.mode !== 'local') throw new AppError('NOT_FOUND', 'Not found', 404);
    const key = String(q.key ?? '');
    const exp = Number(q.exp);
    if (!key.startsWith('org/') || !exp || exp < Date.now() / 1000 || !this.storage.verify('put', key, exp, String(q.sig ?? '')))
      throw new AppError('FORBIDDEN', 'Upload link is invalid or has expired.', 403);
    if (!Buffer.isBuffer(body) || body.length === 0) throw new AppError('VALIDATION', 'The file is empty.', 400);
    if (body.length > 10 * 1024 * 1024) throw new AppError('VALIDATION', 'Max file size is 10 MB', 400);
    await this.storage.writeLocal(key, body);
    return { ok: true, key, size: body.length };
  }

  async localDownload(q: { key?: string; exp?: string; sig?: string }): Promise<{ bytes: Buffer; mime: string }> {
    const key = String(q.key ?? '');
    const exp = Number(q.exp);
    if (this.storage.mode !== 'local' || !key.startsWith('org/') || !exp || exp < Date.now() / 1000 || !this.storage.verify('get', key, exp, String(q.sig ?? '')))
      throw new AppError('FORBIDDEN', 'Download link is invalid or has expired.', 403);
    const bytes = await this.storage.getBytes(key);
    if (!bytes) throw notFound('File');
    const ext = key.split('.').pop()?.toLowerCase() ?? '';
    const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf' }[ext] ?? 'application/octet-stream';
    return { bytes, mime };
  }

  // ---------------- WhatsApp templates ----------------
  whatsappTemplates(ctx: TenantContext) {
    return this.dbs.tx(ctx, async (tx) => {
      const rows = await tx.select().from(whatsappTemplates);
      const month = todayInTz(ctx.timezone).slice(0, 7);
      const usage = await tx.execute<{ status: string; n: number }>(sql`
        select status, count(*)::int n from whatsapp_messages where to_char(created_at at time zone ${ctx.timezone}, 'YYYY-MM') = ${month} group by status`);
      const [org] = await tx.select({ plan: organizations.plan }).from(organizations).where(eq(organizations.id, ctx.orgId));
      const [limits] = await tx.select().from(planLimits).where(eq(planLimits.plan, org?.plan ?? 'trial'));
      return {
        templates: Object.keys(DEFAULT_WHATSAPP_TEMPLATES).map((key) => {
          const t = rows.find((r) => r.key === key);
          return {
            key,
            label: WA_LABELS[key] ?? key,
            body: t?.body ?? DEFAULT_WHATSAPP_TEMPLATES[key],
            isActive: t?.isActive ?? true,
            isDefault: !t || t.body === DEFAULT_WHATSAPP_TEMPLATES[key],
            defaultBody: DEFAULT_WHATSAPP_TEMPLATES[key],
            placeholders: WHATSAPP_PLACEHOLDERS[key] ?? [],
            updatedAt: t?.updatedAt ?? null,
          };
        }),
        usage: {
          month,
          sent: Number(usage.rows.find((u) => u.status === 'sent')?.n ?? 0),
          failed: Number(usage.rows.find((u) => u.status === 'failed')?.n ?? 0),
          skipped: Number(usage.rows.find((u) => u.status === 'skipped')?.n ?? 0),
          limit: limits?.whatsappPerMonth ?? null,
        },
        provider: { configured: !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_WHATSAPP_NUMBER) },
      };
    });
  }

  updateWhatsappTemplate(ctx: TenantContext, key: string, b: z.infer<typeof whatsappTemplateUpdate>) {
    return this.dbs.tx(ctx, async (tx) => {
      if (!(key in DEFAULT_WHATSAPP_TEMPLATES)) throw notFound('WhatsApp template');
      if (b.body !== undefined) {
        const used = [...b.body.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]!);
        const unknown = used.filter((u) => !(WHATSAPP_PLACEHOLDERS[key] ?? []).includes(u));
        if (unknown.length) throw new AppError('VALIDATION', `Unknown placeholder: {{${unknown[0]}}}`, 400, { allowed: WHATSAPP_PLACEHOLDERS[key] });
      }
      const [before] = await tx.select().from(whatsappTemplates).where(eq(whatsappTemplates.key, key));
      const values = { body: b.body ?? before?.body ?? DEFAULT_WHATSAPP_TEMPLATES[key]!, isActive: b.isActive ?? before?.isActive ?? true };
      await tx
        .insert(whatsappTemplates)
        .values({ organizationId: ctx.orgId, key, ...values })
        .onConflictDoUpdate({ target: [whatsappTemplates.organizationId, whatsappTemplates.key], set: { ...values, updatedAt: new Date() } });
      await audit(tx, ctx, 'UPDATE', 'whatsapp_template', key, { description: `WhatsApp template "${WA_LABELS[key]}" updated`, before, after: values });
      return (await this.whatsappTemplates(ctx)).templates.find((t) => t.key === key);
    });
  }

  whatsappMessages(ctx: TenantContext, q: { status?: string; page?: string; pageSize?: string }) {
    return this.dbs.tx(ctx, async (tx) => {
      const page = Math.max(1, Number(q.page) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(q.pageSize) || 20));
      const where = q.status && q.status !== 'all' ? sql`status = ${q.status}` : sql`true`;
      const rows = await tx.execute(sql`select * from whatsapp_messages where ${where} order by created_at desc limit ${pageSize} offset ${(page - 1) * pageSize}`);
      const [{ total }] = (await tx.execute<{ total: number }>(sql`select count(*)::int total from whatsapp_messages where ${where}`)).rows;
      return paged(camelRows<Row>(rows.rows), Number(total), page, pageSize);
    });
  }

  // ---------------- SaaS subscription ----------------
  /** Public price list for the pricing page: names, prices, limits and features only (no Razorpay ids). */
  async publicPlans(ip: string) {
    rateLimit(`plans-ip:${ip}`, 120);
    const plans = await this.dbs.db.select().from(planLimits).orderBy(planLimits.pricePaise);
    return {
      trialOrders: TRIAL_ORDER_LIMIT,
      plans: plans.map((p) => ({ plan: p.plan, label: p.label, pricePaise: p.pricePaise, maxBranches: p.maxBranches, maxStaff: p.maxStaff, whatsappPerMonth: p.whatsappPerMonth, features: p.features ?? [] })),
    };
  }

  subscription(ctx: TenantContext) {
    return this.dbs.tx(ctx, async (tx) => {
      const [org] = await tx.select().from(organizations).where(eq(organizations.id, ctx.orgId));
      const [current] = await tx.select().from(subscriptions).orderBy(sql`${subscriptions.createdAt} desc`).limit(1);
      const plans = await tx.select().from(planLimits).orderBy(planLimits.pricePaise);
      const month = todayInTz(ctx.timezone).slice(0, 7);
      const [u] = (
        await tx.execute(sql`
          select (select count(*) from branches where is_active)::int branches,
                 (select count(*) from people where deleted_at is null)::int staff,
                 (select count(*) from whatsapp_messages where status = 'sent' and to_char(created_at at time zone ${ctx.timezone}, 'YYYY-MM') = ${month})::int whatsapp_this_month`)
      ).rows as Row[];
      const trial = org?.plan === 'trial' ? trialUsage(await ordersTaken(tx, ctx.orgId)) : null;
      return {
        plan: org?.plan,
        status: org?.status,
        trial,
        trialExpired: !!trial?.ended,
        current: current ?? null,
        plans: plans.map(({ razorpayPlanId, ...p }) => ({ ...p, purchasable: p.plan !== 'trial' && !!razorpayPlanId })),
        usage: camelRow(u!),
        paymentsEnabled: !!(env.razorpay.keyId && env.razorpay.keySecret),
      };
    });
  }

  /** Starts a Razorpay subscription; the plan becomes active when the webhook confirms payment. */
  createSubscription(ctx: TenantContext, plan: string) {
    return this.dbs.tx(ctx, async (tx) => {
      if (!env.razorpay.keyId || !env.razorpay.keySecret)
        throw new AppError('PAYMENTS_NOT_CONFIGURED', 'Online payments are not set up yet. Contact support to change your plan.', 503);
      const [limits] = await tx.select().from(planLimits).where(eq(planLimits.plan, plan));
      if (!limits?.razorpayPlanId) throw new AppError('PLAN_NOT_AVAILABLE', 'This plan cannot be bought online yet.', 400);
      const res = await fetch('https://api.razorpay.com/v1/subscriptions', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Basic ' + Buffer.from(`${env.razorpay.keyId}:${env.razorpay.keySecret}`).toString('base64'),
        },
        body: JSON.stringify({ plan_id: limits.razorpayPlanId, total_count: 120, customer_notify: 1, notes: { org_id: ctx.orgId, plan } }),
      });
      const data = (await res.json().catch(() => ({}))) as Row;
      if (!res.ok || !data.id) {
        this.log.error(`Razorpay subscription create failed: ${res.status} ${JSON.stringify(data?.error ?? data)}`);
        throw new AppError('PAYMENT_PROVIDER_ERROR', 'Could not start the payment. Please try again.', 502);
      }
      const [row] = await tx
        .insert(subscriptions)
        .values({ organizationId: ctx.orgId, plan, status: 'created', razorpaySubscriptionId: data.id, razorpayPlanId: limits.razorpayPlanId })
        .returning();
      await audit(tx, ctx, 'CREATE', 'subscription', row!.id, { description: `Subscription to ${limits.label} started`, after: row });
      return { subscriptionId: data.id, shortUrl: data.short_url ?? null, keyId: env.razorpay.keyId, plan };
    });
  }

  /**
   * Razorpay webhook (no session; signature over the raw body). Runs on the owner connection because the
   * subscription row has to be found before the shop is known.
   */
  async razorpayWebhook(raw: unknown, signature: string | undefined) {
    if (!env.razorpay.webhookSecret) throw new AppError('NOT_CONFIGURED', 'Webhook is not configured', 503);
    const body = Buffer.isBuffer(raw) ? raw : Buffer.from(typeof raw === 'string' ? raw : JSON.stringify(raw ?? {}));
    const expected = createHmac('sha256', env.razorpay.webhookSecret).update(body).digest('hex');
    const sig = Buffer.from(String(signature ?? ''));
    if (sig.length !== expected.length || !timingSafeEqual(sig, Buffer.from(expected))) throw new AppError('FORBIDDEN', 'Bad signature', 400);
    const evt = JSON.parse(body.toString('utf8')) as Row;
    const sub = evt?.payload?.subscription?.entity as Row | undefined;
    if (!sub?.id) return { ok: true, ignored: true };
    const status =
      evt.event === 'subscription.activated' || evt.event === 'subscription.charged' || evt.event === 'subscription.resumed'
        ? 'active'
        : evt.event === 'subscription.halted' || evt.event === 'subscription.pending'
          ? 'halted'
          : evt.event === 'subscription.cancelled' || evt.event === 'subscription.completed'
            ? 'cancelled'
            : null;
    if (!status) return { ok: true, ignored: true };
    return this.dbs.admin.transaction(async (tx) => {
      const [row] = await tx.select().from(subscriptions).where(eq(subscriptions.razorpaySubscriptionId, sub.id)).for('update');
      if (!row) return { ok: true, ignored: true };
      const periodEnd = sub.current_end ? new Date(Number(sub.current_end) * 1000) : row.currentPeriodEnd;
      await tx.update(subscriptions).set({ status, currentPeriodEnd: periodEnd }).where(eq(subscriptions.id, row.id));
      if (status === 'active') await tx.update(organizations).set({ plan: row.plan, status: 'active' }).where(eq(organizations.id, row.organizationId));
      else if (status === 'halted') await tx.update(organizations).set({ status: 'past_due' }).where(and(eq(organizations.id, row.organizationId), sql`${organizations.status} <> 'suspended'`));
      await tx.insert(auditLogs).values({
        organizationId: row.organizationId,
        userId: null,
        userName: 'Razorpay',
        action: 'SUBSCRIPTION_' + status.toUpperCase(),
        entityType: 'subscription',
        entityId: row.id,
        description: `Subscription ${status} (${evt.event})`,
      });
      invalidateMembership(row.organizationId);
      return { ok: true };
    });
  }
}
