import { Injectable } from '@nestjs/common';
import QRCode from 'qrcode';
import {
  and, eq, inArray, sql, onCommit, orgForPublicToken,
  jobs, jobStages, jobScanLogs, jobHistory, people, workflowStageDefs, orgSettings,
  type Tx,
} from '@bw/db';
import {
  planCompleteStage, ScanConflict, stageLabel, stageShortLabel, formatTimeInTz, ORDER_STATUS_WEIGHT, type JobStageLike,
  DEFAULT_CAPACITY_HOURS, departmentsForType, workingDates, daysBetween, type WorkingCalendar,
} from '@bw/domain';
import { DbService } from '../../common/db.service';
import { RealtimeService } from '../../common/realtime.service';
import { StorageService } from '../../common/storage.service';
import type { PublicContext, TenantContext } from '../../common/context';
import { AppError, conflict, notFound } from '../../common/errors';
import { audit, camelRow, camelRows, emitEvent, hashPin, likeTerm, notify, paged, todayInTz } from '../../common/helpers';
import { rateLimit } from '../../common/rate-limit';
import { env } from '../../env';

/** Live department tabs on the Tasks page, matched against the job's active stage key. */
const DEPARTMENTS: Record<string, string[]> = {
  embroidery: ['embroidery'],
  cutting: ['cutting'],
  sewing: ['stitching', 'sewing'],
  finishes: ['finishing', 'ironing', 'packing'],
  marking: ['marking'],
  aari: ['aari'],
};

/** SQL CASE giving the live status weight (never move an order backwards). */
const weightSql = (col: ReturnType<typeof sql>) =>
  sql`(case ${col} ${sql.join(Object.entries(ORDER_STATUS_WEIGHT).map(([k, w]) => sql`when ${k} then ${w}`), sql` `)} else 0 end)`;

interface Actor {
  orgId: string;
  name: string;
  userId: string | null;
  source: 'qr' | 'portal';
  ip?: string;
  timezone: string;
}

export interface JobListQuery {
  page: number;
  pageSize: number;
  tab?: 'unassigned' | 'assigned' | 'completed' | 'open' | 'all';
  department?: string;
  stage?: string;
  due?: 'overdue' | 'today' | 'tomorrow';
  priority?: 'high' | 'normal';
  search?: string;
  personId?: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

@Injectable()
export class ProductionService {
  constructor(
    private readonly dbs: DbService,
    private readonly realtime: RealtimeService,
    private readonly storage: StorageService,
  ) {}

  private async stageDefs(tx: Tx) {
    return tx.select({ key: workflowStageDefs.key, label: workflowStageDefs.label, shortLabel: workflowStageDefs.shortLabel }).from(workflowStageDefs);
  }

  // =====================================================================
  // Tasks list
  // =====================================================================

  list(ctx: TenantContext, q: JobListQuery) {
    return this.dbs.tx(ctx, async (tx) => {
      const parts = [sql`j.is_active`, sql`o.deleted_at is null`, sql`g.deleted_at is null`];
      if (q.tab === 'completed') parts.push(sql`j.overall_status = 'completed'`);
      else if (q.tab !== 'all') parts.push(sql`j.overall_status = 'open' and o.status not in ('delivered','cancelled')`);
      if (q.tab === 'unassigned') parts.push(sql`a.person_id is null`);
      if (q.tab === 'assigned') parts.push(sql`a.person_id is not null`);
      if (ctx.branchId) parts.push(sql`(o.branch_id = ${ctx.branchId} or o.branch_id is null)`);
      const dept = q.department && DEPARTMENTS[q.department];
      if (dept) parts.push(sql`(${sql.join(dept.map((d) => sql`a.stage_key like ${'%' + d + '%'}`), sql` or `)})`);
      if (q.personId) parts.push(sql`exists (select 1 from job_stages x where x.job_id = j.id and x.person_id = ${q.personId})`);
      const today = todayInTz(ctx.timezone);
      const dueDate = sql`coalesce(j.estimated_delivery, o.delivery_date)`;
      if (q.stage) parts.push(sql`a.stage_key = ${q.stage}`);
      if (q.priority) parts.push(sql`g.priority = ${q.priority}`);
      if (q.due) parts.push(q.due === 'overdue' ? sql`${dueDate} < ${today}::date` : q.due === 'today' ? sql`${dueDate} = ${today}::date` : sql`${dueDate} = ${today}::date + 1`);
      if (q.search) {
        const t = likeTerm(q.search);
        parts.push(sql`(j.code ilike ${t} or o.code ilike ${t} or g.name ilike ${t} or c.name ilike ${t} or c.phone ilike ${t}
          or exists (select 1 from job_stages x join people p on p.id = x.person_id where x.job_id = j.id and p.name ilike ${t}))`);
      }
      const where = sql.join(parts, sql` and `);
      const from = sql`
        from jobs j
        join orders o on o.id = j.order_id
        join garments g on g.id = j.garment_id
        join customers c on c.id = o.customer_id
        left join lateral (select s.stage_key, s.person_id from job_stages s where s.job_id = j.id and s.state = 'active' limit 1) a on true`;
      const rows = await tx.execute(sql`
        select j.id, j.code, j.qr_token, j.current_stage_key, j.overall_status, j.estimated_delivery, j.created_at, j.completed_at,
               o.id order_id, o.code order_code, o.status order_status, o.delivery_date, o.is_rush,
               g.id garment_id, g.name garment_name, g.priority, c.name customer_name, c.phone customer_phone,
               a.person_id active_person_id
        ${from} where ${where}
        order by (g.priority = 'high') desc, coalesce(j.estimated_delivery, o.delivery_date) asc nulls last, j.created_at asc
        limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`);
      const counts = await tx.execute<{ unassigned: number; assigned: number; completed: number }>(sql`
        select count(*) filter (where j.overall_status = 'open' and o.status not in ('delivered','cancelled') and a.person_id is null)::int unassigned,
               count(*) filter (where j.overall_status = 'open' and o.status not in ('delivered','cancelled') and a.person_id is not null)::int assigned,
               count(*) filter (where j.overall_status = 'completed')::int completed
        ${from} where j.is_active and o.deleted_at is null and g.deleted_at is null
          ${ctx.branchId ? sql`and (o.branch_id = ${ctx.branchId} or o.branch_id is null)` : sql``}`);
      const [{ total }] = (await tx.execute<{ total: number }>(sql`select count(*)::int total ${from} where ${where}`)).rows;
      const list = camelRows<Row>(rows.rows);
      const stagesBy = await this.stagesFor(tx, list.map((r) => r.id));
      const defs = await this.stageDefs(tx);
      const data = list.map(({ qrToken, ...r }) => ({
        ...r,
        qrUrl: `${env.webUrl}/qr/${qrToken}`,
        currentStageLabel: stageLabel(r.currentStageKey ?? '', defs),
        isOverdue: !!(r.estimatedDelivery ?? r.deliveryDate) && (r.estimatedDelivery ?? r.deliveryDate) < today && r.overallStatus === 'open',
        stages: (stagesBy.get(r.id) ?? []).map((s) => ({ ...s, label: stageLabel(s.stageKey, defs), shortLabel: stageShortLabel(s.stageKey, defs) })),
      }));
      return { ...paged(data, Number(total), q.page, q.pageSize), counts: counts.rows[0] };
    });
  }

  private async stagesFor(tx: Tx, jobIds: string[]) {
    const map = new Map<string, Row[]>();
    if (!jobIds.length) return map;
    const rows = await tx.execute(sql`
      select s.job_id, s.id, s.stage_key, s.position, s.state, s.person_id, p.name person_name, p.type person_type, p.code person_code,
             s.assigned_at, s.started_at, s.completed_at, s.completed_by_name
      from job_stages s left join people p on p.id = s.person_id
      where s.job_id in (${sql.join(jobIds.map((id) => sql`${id}`), sql`, `)}) order by s.position`);
    for (const r of camelRows<Row>(rows.rows)) {
      const { jobId, ...rest } = r;
      if (!map.has(jobId)) map.set(jobId, []);
      map.get(jobId)!.push(rest);
    }
    return map;
  }

  // =====================================================================
  // Job card
  // =====================================================================

  private async shop(tx: Tx) {
    const r = await tx.execute(sql`
      select o.name, s.logo_url, s.address, s.phone, s.email, s.gstin, s.scan_pin_required
      from organizations o left join org_settings s on s.organization_id = o.id
      where o.id = nullif(current_setting('app.org_id', true), '')::uuid`);
    return camelRow<Row>(r.rows[0] ?? {});
  }

  /** Everything the job card page, its PDF and the public QR page show. `forPublic` drops contact details. */
  async cardInTx(tx: Tx, where: { id?: string; code?: string; token?: string }, forPublic = false): Promise<Row> {
    const cond = where.id ? sql`j.id = ${where.id}` : where.code ? sql`j.code = ${where.code}` : sql`j.qr_token = ${where.token!}`;
    const r = await tx.execute(sql`
      select j.*, o.id order_id, o.code order_code, o.status order_status, o.delivery_date, o.is_rush, o.order_date,
             c.name customer_name, c.phone customer_phone,
             g.name garment_name, g.code garment_code, g.priority, g.quantity, g.measurements, g.measurement_source,
             g.additional_info, g.fabric_source, g.fabric_meters, g.fabric_notes, g.estimated_delivery garment_due,
             cat.name category_name, it.name item_name, f.name fabric_name, t.name template_name
      from jobs j join orders o on o.id = j.order_id join garments g on g.id = j.garment_id join customers c on c.id = o.customer_id
      left join categories cat on cat.id = g.category_id left join items it on it.id = g.item_id
      left join fabrics f on f.id = g.fabric_id left join size_templates t on t.id = g.template_id
      where ${cond}`);
    if (!r.rows[0]) throw notFound('Job');
    const job = camelRow<Row>(r.rows[0]);
    const defs = await this.stageDefs(tx);
    const stages: Row[] = ((await this.stagesFor(tx, [job.id])).get(job.id) ?? []).map((s) => ({
      ...s,
      label: stageLabel(s.stageKey, defs),
      shortLabel: stageShortLabel(s.stageKey, defs),
      ...(forPublic ? { personCode: undefined } : {}),
    }));
    const active = stages.find((s) => s.state === 'active') ?? null;
    const images = await tx.execute(sql`select id, kind, key from garment_images where garment_id = ${job.garmentId} order by created_at`);
    const signed = (await this.storage.signMany(camelRows<{ id: string; kind: string; key: string }>(images.rows))).map(({ key: _k, ...i }) => i);
    const measurementList = await this.measurementList(tx, job.measurements);
    const currentStageKey = active?.stageKey ?? job.currentStageKey;
    const currentStageLabel = active ? active.label : job.overallStatus === 'completed' ? 'Workflow completed' : stageLabel(job.currentStageKey ?? '', defs);
    const shop = await this.shop(tx);

    if (forPublic) {
      // The public page gets a fixed list of fields. Internal ids, the shop id, who created the job,
      // contact details and the customer's name never leave through the QR link.
      return {
        code: job.code,
        orderCode: job.orderCode,
        garmentName: job.garmentName,
        categoryName: job.categoryName,
        itemName: job.itemName,
        templateName: job.templateName,
        priority: job.priority,
        quantity: job.quantity,
        isRush: job.isRush,
        estimatedDelivery: job.estimatedDelivery ?? job.garmentDue ?? job.deliveryDate,
        measurementSource: job.measurementSource,
        measurementList,
        additionalInfo: job.additionalInfo,
        cuttingNotes: job.cuttingNotes,
        tailorNotes: job.tailorNotes,
        fabricSource: job.fabricSource,
        fabricName: job.fabricName,
        fabricMeters: job.fabricMeters,
        fabricNotes: job.fabricNotes,
        overallStatus: job.overallStatus,
        lifecycleStatus: job.overallStatus,
        currentStageKey,
        currentStageLabel,
        assignmentStatus: active?.personId ? 'assigned' : 'unassigned',
        stages: stages.map((s) => ({
          stageKey: s.stageKey, position: s.position, state: s.state, label: s.label, shortLabel: s.shortLabel,
          personName: s.personName, completedAt: s.completedAt, completedByName: s.completedByName,
        })),
        images: signed.map((i) => ({ id: i.id, kind: i.kind, url: (i as { url?: string | null }).url ?? null })),
        shop: { name: shop.name, scanPinRequired: !!shop.scanPinRequired },
      };
    }

    const history = camelRows((await tx.execute(sql`select action, details, actor_name, created_at from job_history where job_id = ${job.id} order by created_at desc limit 100`)).rows);
    const scans = camelRows((await tx.execute(sql`select stage_key, scanner_name, source, action, scanned_at from job_scan_logs where job_id = ${job.id} order by scanned_at desc limit 100`)).rows);
    const { qrToken, ...rest } = job;
    const qrUrl = `${env.webUrl}/qr/${qrToken}`;
    return {
      ...rest,
      qrToken,
      qrUrl,
      qrDataUrl: await QRCode.toDataURL(qrUrl, { margin: 1, width: 300 }),
      shop,
      stages,
      measurementList,
      currentStageKey,
      currentStageLabel,
      assignmentStatus: active?.personId ? 'assigned' : 'unassigned',
      lifecycleStatus: job.overallStatus,
      images: signed,
      history,
      scans,
    };
  }

  /** Garment measurements as labelled rows, in the order the shop set its size fields. */
  private async measurementList(tx: Tx, raw: unknown): Promise<{ key: string; label: string; unit: string; value: string | number }[]> {
    if (!raw || typeof raw !== 'object') return [];
    const entries = Object.entries(raw as Record<string, string | number | null>).filter(([, v]) => v !== null && v !== undefined && v !== '');
    if (!entries.length) return [];
    const fields = camelRows<{ name: string; displayName: string; unit: string | null; sort: number }>(
      (await tx.execute(sql`select name, display_name, unit, sort from size_fields`)).rows,
    );
    const by = new Map(fields.map((f) => [f.name, f]));
    const title = (k: string) => k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    return entries
      .map(([key, value]) => ({ key, label: by.get(key)?.displayName ?? title(key), unit: by.get(key)?.unit ?? 'in', value: value as string | number, sort: by.get(key)?.sort ?? 9999 }))
      .sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label))
      .map(({ sort: _s, ...m }) => m);
  }

  card(ctx: TenantContext, code: string) {
    // A work ID (14122026-0001.01), a job id, or a scanned QR token / link.
    const token = code.includes('/qr/') ? code.split('/qr/')[1]!.split(/[?#]/)[0]! : code;
    const where = /^[0-9a-f-]{36}$/i.test(token)
      ? { id: token }
      : /^\d{8}-\d{4}\.\d{2}$/.test(token)
        ? { code: token }
        : token.length >= 20 && /^[\w-]+$/.test(token)
          ? { token }
          : { code: token };
    return this.dbs.tx(ctx, (tx) => this.cardInTx(tx, where));
  }

  // =====================================================================
  // Assign workers (all stages, saved at once)
  // =====================================================================

  assign(ctx: TenantContext, jobId: string, assignments: { stageKey: string; personId: string | null }[]) {
    return this.dbs.tx(ctx, async (tx) => {
      const [job] = await tx.select().from(jobs).where(eq(jobs.id, jobId)).for('update');
      if (!job) throw notFound('Job');
      if (!job.isActive || job.overallStatus === 'cancelled') throw conflict('JOB_CANCELLED', 'This job has been cancelled.');
      const stages = await tx.select().from(jobStages).where(eq(jobStages.jobId, jobId));
      const personIds = [...new Set(assignments.map((a) => a.personId).filter((x): x is string => !!x))];
      const ppl = personIds.length
        ? await tx.select({ id: people.id, name: people.name, isActive: people.isActive, deletedAt: people.deletedAt }).from(people).where(inArray(people.id, personIds))
        : [];
      const byId = new Map(ppl.map((p) => [p.id, p]));
      for (const id of personIds) {
        const p = byId.get(id);
        if (!p || p.deletedAt || !p.isActive) throw new AppError('BAD_PERSON', 'One of the selected workers is not an active staff member.', 400);
      }
      const defs = await this.stageDefs(tx);
      const now = new Date();
      const changes: string[] = [];
      for (const a of assignments) {
        const targets = stages.filter((s) => s.stageKey === a.stageKey && s.state !== 'completed');
        for (const s of targets) {
          if ((s.personId ?? null) === (a.personId ?? null)) continue;
          await tx.update(jobStages).set({ personId: a.personId, assignedAt: a.personId ? now : null }).where(eq(jobStages.id, s.id));
          const label = stageLabel(s.stageKey, defs);
          const name = a.personId ? byId.get(a.personId)!.name : null;
          const detail = name ? `${name} assigned to ${label}` : `${label} unassigned`;
          changes.push(detail);
          await tx.insert(jobHistory).values({ organizationId: ctx.orgId, jobId, action: name ? 'WORKER_ASSIGNED' : 'WORKER_UNASSIGNED', details: detail, actorName: ctx.userName, actorUserId: ctx.userId });
        }
      }
      if (changes.length) {
        await audit(tx, ctx, 'ASSIGN', 'job', jobId, { description: `Job ${job.code}: ${changes.join('; ')}` });
        await emitEvent(tx, ctx, 'job.assigned', { jobId, personIds });
        onCommit(() => {
          this.realtime.toOrg(ctx.orgId, 'job.updated', { jobId, orderId: job.orderId });
          this.realtime.toJob(job.qrToken, 'job.updated', {});
        });
      }
      return this.cardInTx(tx, { id: jobId });
    });
  }

  // =====================================================================
  // Complete stage (portal button and public QR scan share this)
  // =====================================================================

  private async completeInTx(tx: Tx, jobWhere: { id?: string; token?: string }, expectedStage: string | null | undefined, actor: Actor) {
    const [job] = await tx.select().from(jobs).where(jobWhere.id ? eq(jobs.id, jobWhere.id) : eq(jobs.qrToken, jobWhere.token!));
    if (!job) throw notFound('Job');
    if (!job.isActive || job.overallStatus === 'cancelled') throw conflict('JOB_CANCELLED', 'This job has been cancelled.');
    const stageRows = await tx.execute(sql`
      select s.id, s.stage_key, s.position, s.state, s.person_id, p.name person_name
      from job_stages s left join people p on p.id = s.person_id where s.job_id = ${job.id} order by s.position`);
    const stages = camelRows<JobStageLike & { id: string }>(stageRows.rows);
    const scannerFallback = actor.source === 'qr' ? 'QR Scanner' : actor.name;
    const plan = planCompleteStage(job, stages, expectedStage ? expectedStage : null, scannerFallback);
    const active = plan.active as JobStageLike & { id: string };
    const next = plan.next as (JobStageLike & { id: string }) | null;
    const now = new Date();
    const defs = await this.stageDefs(tx);
    const activeLabel = stageLabel(active.stageKey, defs);

    // Guarded update: only one of several simultaneous scans finds the observed stage.
    const updated = await tx
      .update(jobs)
      .set({
        currentStageKey: next?.stageKey ?? active.stageKey,
        overallStatus: next ? 'open' : 'completed',
        statusText: next ? `${active.stageKey}-completed` : 'ready-to-deliver',
        completedAt: next ? null : now,
      })
      .where(and(eq(jobs.id, job.id), eq(jobs.overallStatus, 'open'), sql`${jobs.currentStageKey} is not distinct from ${job.currentStageKey}`))
      .returning({ id: jobs.id });
    if (!updated.length) {
      const [fresh] = await tx.select({ k: jobs.currentStageKey }).from(jobs).where(eq(jobs.id, job.id));
      throw new ScanConflict('STAGE_ALREADY_COMPLETED', 'This stage has already been completed by another scan.', { currentStage: fresh?.k ?? null });
    }
    await tx.update(jobStages).set({ state: 'completed', completedAt: now, completedByName: plan.completedByName }).where(eq(jobStages.id, active.id));
    if (next) await tx.update(jobStages).set({ state: 'active', startedAt: now }).where(eq(jobStages.id, next.id));
    await tx.insert(jobScanLogs).values({
      organizationId: actor.orgId,
      jobId: job.id,
      stageKey: active.stageKey,
      scannerName: plan.completedByName,
      scannedByUserId: actor.userId,
      source: actor.source,
      action: `COMPLETED_${active.stageKey.toUpperCase()}`,
      ip: actor.ip ?? null,
    });
    await tx.insert(jobHistory).values({
      organizationId: actor.orgId,
      jobId: job.id,
      action: actor.source === 'qr' ? 'STAGE_COMPLETED_VIA_QR' : 'STAGE_COMPLETED_VIA_PORTAL',
      details: `${activeLabel} completed via ${actor.source === 'qr' ? 'QR scan' : 'portal'}`,
      actorName: plan.completedByName,
      actorUserId: actor.userId,
    });

    // Order status follows the stage reached; weights never go backwards; delivered/cancelled untouched.
    const ord = await tx.execute<{ id: string; code: string; customer_id: string; status: string }>(sql`
      update orders set status = ${plan.orderStatus}
      where id = ${job.orderId} and status not in ('delivered','cancelled')
        and ${weightSql(sql`status`)} <= ${ORDER_STATUS_WEIGHT[plan.orderStatus]}
      returning id, code, customer_id, status`);
    const [order] = ord.rows.length
      ? ord.rows
      : (await tx.execute<{ id: string; code: string; customer_id: string; status: string }>(sql`select id, code, customer_id, status from orders where id = ${job.orderId}`)).rows;

    const time = formatTimeInTz(now, actor.timezone);
    await notify(tx, actor.orgId, {
      type: 'work-status-update',
      title: `${activeLabel} Completed`,
      message: `${plan.completedByName} completed the ${activeLabel} stage for Order #${order!.code} at ${time}.`,
      refType: 'job',
      refId: job.id,
    });
    await emitEvent(tx, { orgId: actor.orgId }, 'job.stage_completed', { jobId: job.id, orderId: job.orderId, stageKey: active.stageKey, by: plan.completedByName });
    if (plan.isLast) {
      const [{ open }] = (
        await tx.execute<{ open: number }>(sql`select count(*)::int open from jobs where order_id = ${job.orderId} and is_active and overall_status = 'open'`)
      ).rows;
      await emitEvent(tx, { orgId: actor.orgId }, 'job.completed', { jobId: job.id, orderId: job.orderId, customerId: order!.customer_id, allJobsDone: Number(open) === 0 });
    }
    onCommit(() => {
      this.realtime.toOrg(actor.orgId, 'job.updated', { jobId: job.id, orderId: job.orderId });
      this.realtime.toOrg(actor.orgId, 'order.updated', { orderId: job.orderId });
      this.realtime.toOrg(actor.orgId, 'notification.new', {});
      this.realtime.toJob(job.qrToken, 'job.updated', {});
    });
    const nextLabel = next ? stageLabel(next.stageKey, defs) : null;
    return {
      message: nextLabel ? `${activeLabel} completed. ${nextLabel} is now active.` : `${activeLabel} completed. Garment is ready for delivery.`,
      activeKey: active.stageKey,
      nextStage: next?.stageKey ?? null,
      completedBy: plan.completedByName,
      orderStatus: order!.status,
      jobId: job.id,
    };
  }

  completeFromPortal(ctx: TenantContext, jobId: string, expectedStage?: string | null) {
    return this.dbs.tx(ctx, async (tx) => {
      const res = await this.completeInTx(tx, { id: jobId }, expectedStage, { orgId: ctx.orgId, name: ctx.userName, userId: ctx.userId, source: 'portal', ip: ctx.ip, timezone: ctx.timezone });
      await audit(tx, ctx, 'STAGE_COMPLETE', 'job', jobId, { description: res.message });
      return { ...res, job: await this.cardInTx(tx, { id: jobId }) };
    });
  }

  // =====================================================================
  // Public QR page (no session; tenant from the token)
  // =====================================================================

  private async publicCtx(token: string, ip: string): Promise<PublicContext> {
    rateLimit(`qr-ip:${ip}`, 120);
    rateLimit(`qr-token:${token}`, 60);
    if (!token || token.length < 20 || token.length > 100) throw notFound('Job');
    const orgId = await orgForPublicToken(this.dbs.db, 'job', token);
    if (!orgId) throw new AppError('NOT_FOUND', 'Job not found for this QR code.', 404);
    const r = await this.dbs.publicTx({ orgId, userId: null, userName: 'QR Scanner', timezone: 'Asia/Kolkata' }, (tx) =>
      tx.select({ tz: orgSettings.timezone }).from(orgSettings),
    );
    return { orgId, userId: null, userName: 'QR Scanner', timezone: r[0]?.tz || 'Asia/Kolkata' };
  }

  async publicCard(token: string, ip: string) {
    const pctx = await this.publicCtx(token, ip);
    return this.dbs.publicTx(pctx, (tx) => this.cardInTx(tx, { token }, true));
  }

  async publicScan(token: string, ip: string, b: { expectedStage: string; pin?: string | null }) {
    const pctx = await this.publicCtx(token, ip);
    rateLimit(`qr-scan:${ip}`, 30);
    return this.dbs.publicTx(pctx, async (tx) => {
      const [s] = await tx.select({ required: orgSettings.scanPinRequired, hash: orgSettings.scanPinHash }).from(orgSettings);
      if (s?.required) {
        rateLimit(`qr-pin:${token}`, 10, 10 * 60_000);
        if (!b.pin || !s.hash || hashPin(pctx.orgId, b.pin) !== s.hash) throw new AppError('INVALID_PIN', 'Incorrect worker PIN.', 403);
      }
      const res = await this.completeInTx(tx, { token }, b.expectedStage, { orgId: pctx.orgId, name: 'QR Scanner', userId: null, source: 'qr', ip, timezone: pctx.timezone });
      return { ...res, job: await this.cardInTx(tx, { token }, true) };
    });
  }

  // =====================================================================
  // Production desk (cutting master dashboard, now an admin page)
  // =====================================================================

  desk(ctx: TenantContext) {
    return this.dbs.tx(ctx, async (tx) => {
      const today = todayInTz(ctx.timezone);
      const due = sql`coalesce(j.estimated_delivery, o.delivery_date)`;
      const base = sql`from jobs j join orders o on o.id = j.order_id join garments g on g.id = j.garment_id join customers c on c.id = o.customer_id
        left join lateral (select s.stage_key, s.person_id, s.started_at from job_stages s where s.job_id = j.id and s.state = 'active' limit 1) a on true
        left join people p on p.id = a.person_id
        where j.is_active and j.overall_status = 'open' and o.deleted_at is null and g.deleted_at is null and o.status not in ('delivered','cancelled')
          ${ctx.branchId ? sql`and (o.branch_id = ${ctx.branchId} or o.branch_id is null)` : sql``}`;
      const cols = sql`j.id, j.code, j.current_stage_key, ${due} due_date, o.code order_code, o.id order_id,
        g.name garment_name, g.priority, c.name customer_name, p.name person_name, a.person_id active_person_id, a.started_at,
        (${today}::date - ${due}) days_overdue`;
      const order = sql`order by (g.priority = 'high') desc, ${due} asc nulls last, j.created_at asc`;
      const [summary, todayDue, tomorrowDue, byStage, staff, performance, defs] = await Promise.all([
        tx.execute(sql`
          select (select count(*)::int ${base}) open_jobs,
                 (select count(*)::int ${base} and a.person_id is null) unassigned,
                 (select count(*)::int ${base} and ${due} < ${today}::date) overdue,
                 (select count(*)::int ${base} and ${due} = ${today}::date) due_today,
                 (select count(*)::int ${base} and ${due} = ${today}::date + 1) due_tomorrow,
                 (select count(*)::int ${base} and g.priority = 'high') high_priority,
                 (select count(*)::int from job_scan_logs where (scanned_at at time zone ${ctx.timezone})::date = ${today}::date) stages_completed_today,
                 (select count(*)::int from jobs where overall_status = 'completed' and (completed_at at time zone ${ctx.timezone})::date = ${today}::date) jobs_completed_today,
                 (select count(*)::int from jobs where is_active and (created_at at time zone ${ctx.timezone})::date = ${today}::date) new_jobs_today`),
        tx.execute(sql`select ${cols} ${base} and ${due} = ${today}::date ${order} limit 50`),
        tx.execute(sql`select ${cols} ${base} and ${due} = ${today}::date + 1 ${order} limit 50`),
        tx.execute(sql`select a.stage_key, count(*)::int jobs, count(*) filter (where a.person_id is null)::int unassigned ${base} group by a.stage_key order by 2 desc, 1`),
        tx.execute(sql`
          select p.id, p.name, p.code, p.type, p.is_available,
                 count(s.id) filter (where s.state = 'active')::int active_now,
                 count(s.id) filter (where s.state = 'pending')::int queued
          from people p left join job_stages s on s.person_id = p.id
            and exists (select 1 from jobs j where j.id = s.job_id and j.is_active and j.overall_status = 'open')
          where p.deleted_at is null and p.is_active and p.type in ('tailor','cutting_master','aari','embroidery')
          group by p.id order by active_now asc, queued asc, p.name`),
        tx.execute(sql`
          select p.id, p.name, p.type,
                 count(s.id) filter (where s.state = 'completed' and s.completed_at >= now() - interval '30 days')::int completed_30d,
                 count(s.id) filter (where s.state = 'completed' and (s.completed_at at time zone ${ctx.timezone})::date = ${today}::date)::int completed_today,
                 count(s.id) filter (where s.state <> 'completed')::int pending
          from people p join job_stages s on s.person_id = p.id
          where p.deleted_at is null group by p.id order by completed_30d desc, p.name limit 20`),
        this.stageDefs(tx),
      ]);
      const withStage = (r: Row) => ({ ...r, currentStageLabel: stageLabel(r.currentStageKey ?? '', defs) });
      return {
        summary: camelRow(summary.rows[0]!),
        todayDue: camelRows<Row>(todayDue.rows).map(withStage),
        tomorrowDue: camelRows<Row>(tomorrowDue.rows).map(withStage),
        byStage: camelRows<Row>(byStage.rows).map((r) => ({ ...r, label: stageLabel(r.stageKey ?? '', defs) })),
        availableStaff: camelRows(staff.rows),
        performance: camelRows(performance.rows),
      };
    });
  }

  /** Workload panel on the Tasks page: per person active and queued stages. */
  workload(ctx: TenantContext) {
    return this.dbs.tx(ctx, async (tx) => {
      const r = await tx.execute(sql`
        select p.id, p.name, p.type, p.code,
               count(s.id) filter (where s.state = 'active')::int active,
               count(s.id) filter (where s.state = 'pending')::int queued,
               count(s.id) filter (where s.state = 'completed')::int completed
        from people p left join job_stages s on s.person_id = p.id
        where p.deleted_at is null and p.is_active group by p.id order by active desc, queued desc, p.name`);
      return camelRows(r.rows);
    });
  }

  /**
   * Check availability: how many hours each person can give before `date`, and how much they already carry.
   * Capacity = working days from today to `date` (payroll weekly offs and holidays) minus approved leave, times the day length.
   * The planner itself runs in the browser (@bw/domain planAvailability) so the user can edit the proposed tasks freely.
   */
  capacity(ctx: TenantContext, q: { date: string; hoursPerStage: number }) {
    const today = todayInTz(ctx.timezone);
    if (q.date < today) throw new AppError('DATE_IN_PAST', 'Choose today or a later delivery date', 400);
    if (daysBetween(today, q.date) > 366) throw new AppError('DATE_TOO_FAR', 'Choose a date within the next year', 400);
    return this.dbs.tx(ctx, async (tx) => {
      const cfgRows = (await tx.execute(sql`select month, year, weekly_offs, holidays from payroll_configs`)).rows as Row[];
      const BUILT_IN: WorkingCalendar = { weeklyOffs: [0], holidays: [] };
      const toCal = (r: Row): WorkingCalendar => ({
        weeklyOffs: (r.weekly_offs as number[]) ?? [0],
        holidays: ((r.holidays as { date: string }[]) ?? []).map((h) => h.date),
      });
      const def = cfgRows.find((r) => r.month === 0 && r.year === 0);
      const calFor = (date: string): WorkingCalendar => {
        const y = Number(date.slice(0, 4));
        const m = Number(date.slice(5, 7));
        const row = cfgRows.find((r) => r.month === m && r.year === y) ?? def;
        return row ? toCal(row) : BUILT_IN;
      };
      const days = workingDates(today, q.date, calFor);
      const daySet = new Set(days);

      const staffRows = (await tx.execute(sql`
        select p.id, p.name, p.code, p.type, p.is_available,
               count(s.id) filter (where s.state = 'active')::int active_stages,
               count(s.id) filter (where s.state = 'pending')::int queued_stages
        from people p
        left join job_stages s on s.person_id = p.id
          and s.state in ('active', 'pending')
          and exists (select 1 from jobs j where j.id = s.job_id and j.is_active and j.overall_status <> 'completed')
        where p.deleted_at is null and p.is_active
        group by p.id order by p.name`)).rows as Row[];

      const leaveRows = (await tx.execute(sql`
        select person_id, start_date::text start_date, end_date::text end_date from leaves
        where status = 'approved' and end_date >= ${today}::date and start_date <= ${q.date}::date`)).rows as Row[];
      const leaveDays = new Map<string, Set<string>>();
      for (const l of leaveRows) {
        const set = leaveDays.get(l.person_id as string) ?? new Set<string>();
        for (const d of days) if (d >= (l.start_date as string) && d <= (l.end_date as string)) set.add(d);
        leaveDays.set(l.person_id as string, set);
      }

      const staff = staffRows
        .map((r) => {
          const departments = departmentsForType(r.type as string);
          const onLeave = leaveDays.get(r.id as string)?.size ?? 0;
          const free = r.is_available ? Math.max(0, daySet.size - onLeave) : 0;
          const stages = (r.active_stages as number) + (r.queued_stages as number);
          return {
            id: r.id as string,
            name: r.name as string,
            code: r.code as string,
            type: r.type as string,
            departments,
            isAvailable: r.is_available as boolean,
            workingDays: daySet.size,
            leaveDays: onLeave,
            capacityHours: free * DEFAULT_CAPACITY_HOURS,
            openStages: stages,
            existingHours: Math.round(stages * q.hoursPerStage * 100) / 100,
          };
        })
        .filter((p) => p.departments.length > 0);
      return { date: q.date, today, workingDays: daySet.size, dayHours: DEFAULT_CAPACITY_HOURS, hoursPerStage: q.hoursPerStage, staff };
    });
  }
}
