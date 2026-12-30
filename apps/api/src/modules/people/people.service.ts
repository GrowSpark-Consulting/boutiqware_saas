import { Injectable } from '@nestjs/common';
import {
  and, asc, desc, eq, ilike, isNull, or, sql, nextCounter,
  people, jobStages, jobs, garments, orders, branches, type Tx,
} from '@bw/db';
import { counterKeys, formatStaffCode, type StaffType } from '@bw/domain';
import type { personInput, personUpdate, personLeaveUpdate, z } from '@bw/contracts';
import { DbService } from '../../common/db.service';
import type { TenantContext } from '../../common/context';
import { audit, camelRow, likeTerm, paged, todayInTz } from '../../common/helpers';
import { AppError, conflict, notFound } from '../../common/errors';
import { assertWithinPlan } from '../../common/limits';

type PersonInput = z.infer<typeof personInput>;

/** Live work counts per person from job_stages (indexed by org, person, state). */
const statsSql = sql`
  select person_id,
         count(*)::int as assigned,
         count(*) filter (where state = 'completed')::int as completed,
         count(*) filter (where state <> 'completed')::int as pending,
         count(*) filter (where state = 'active')::int as active
  from job_stages js
  join jobs j on j.id = js.job_id and j.overall_status <> 'cancelled'
  where js.person_id is not null
  group by person_id`;

@Injectable()
export class PeopleService {
  constructor(private readonly dbs: DbService) {}

  async list(ctx: TenantContext, q: { type?: string; search?: string; active?: string; page: number; pageSize: number }) {
    return this.dbs.tx(ctx, async (tx) => {
      const where = and(
        isNull(people.deletedAt),
        q.type && q.type !== 'all' ? eq(people.type, q.type) : undefined,
        q.active === 'true' ? eq(people.isActive, true) : q.active === 'false' ? eq(people.isActive, false) : undefined,
        q.search ? or(ilike(people.name, likeTerm(q.search)), ilike(people.code, likeTerm(q.search)), ilike(people.phone, likeTerm(q.search))) : undefined,
      );
      const rows = await tx.execute(sql`
        with stats as (${statsSql})
        select p.*, coalesce(s.assigned,0) as assigned, coalesce(s.completed,0) as completed,
               coalesce(s.pending,0) as pending, coalesce(s.active,0) as active_now,
               ${this.onLeaveSql(ctx)} as on_leave_today
        from people p left join stats s on s.person_id = p.id
        where p.id in (select id from people where ${where})
        order by p.created_at desc
        limit ${q.pageSize} offset ${(q.page - 1) * q.pageSize}`);
      const [{ total }] = (await tx.select({ total: sql<number>`count(*)::int` }).from(people).where(where)) as { total: number }[];
      return paged(rows.rows.map(camelRow), total, q.page, q.pageSize);
    });
  }

  /** True when an approved leave covers today in the shop's time zone. */
  private onLeaveSql(ctx: TenantContext) {
    return sql`exists (select 1 from leaves l where l.person_id = p.id and l.status = 'approved'
      and ${todayInTz(ctx.timezone)}::date between l.start_date and l.end_date)`;
  }

  /** The branch must belong to this shop (row-level security hides other shops' branches). */
  private async assertBranch(tx: Tx, branchId: string | null | undefined) {
    if (!branchId) return;
    const [b] = await tx.select({ id: branches.id }).from(branches).where(eq(branches.id, branchId));
    if (!b) throw new AppError('BRANCH_NOT_FOUND', 'Branch not found', 400, { field: 'branchId' });
  }

  /** Minimal list for pickers (assign workers, attendance, payroll). */
  async options(ctx: TenantContext, type?: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const rows = await tx.execute(sql`
        with stats as (${statsSql})
        select p.id, p.name, p.code, p.type, p.phone, p.is_available, p.basic_salary_paise,
               coalesce(s.pending,0) as pending, coalesce(s.completed,0) as completed
        from people p left join stats s on s.person_id = p.id
        where p.deleted_at is null and p.is_active = true ${type ? sql`and p.type = ${type}` : sql``}
        order by p.name asc`);
      return rows.rows.map(camelRow);
    });
  }

  async stats(ctx: TenantContext) {
    return this.dbs.tx(ctx, async (tx) => {
      const rows = await tx.execute<{ type: string; total: number; active: number; available: number }>(sql`
        select type, count(*)::int as total,
               count(*) filter (where is_active)::int as active,
               count(*) filter (where is_active and is_available)::int as available,
               count(*) filter (where is_active and ${this.onLeaveSql(ctx)})::int as on_leave
        from people p where deleted_at is null group by type`);
      const byType = Object.fromEntries(rows.rows.map((r) => [r.type, r]));
      const sum = (k: 'total' | 'active' | 'available') => rows.rows.reduce((a, r) => a + Number(r[k]), 0);
      const tailorUnit = ['tailor', 'cutting_master', 'aari', 'embroidery'].reduce((a, t) => a + Number(byType[t]?.active ?? 0), 0);
      const operations = ['helper', 'store_keeper', 'staff'].reduce((a, t) => a + Number(byType[t]?.active ?? 0), 0);
      const onLeave = rows.rows.reduce((a, r) => a + Number((r as unknown as { on_leave: number }).on_leave), 0);
      return { total: sum('total'), active: sum('active'), available: sum('available'), onLeave, tailorUnit, operations, byType };
    });
  }

  async get(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [p] = await tx.select().from(people).where(and(eq(people.id, id), isNull(people.deletedAt)));
      if (!p) throw notFound('Staff member');
      const st = await tx.execute(sql`with stats as (${statsSql}) select * from stats where person_id = ${id}`);
      const work = await tx
        .select({
          stageKey: jobStages.stageKey, state: jobStages.state, assignedAt: jobStages.assignedAt, completedAt: jobStages.completedAt,
          jobId: jobs.id, jobCode: jobs.code, garmentName: garments.name, orderId: orders.id, orderCode: orders.code, deliveryDate: orders.deliveryDate,
        })
        .from(jobStages)
        .innerJoin(jobs, eq(jobs.id, jobStages.jobId))
        .innerJoin(garments, eq(garments.id, jobs.garmentId))
        .innerJoin(orders, eq(orders.id, jobs.orderId))
        .where(eq(jobStages.personId, id))
        .orderBy(desc(jobStages.assignedAt))
        .limit(50);
      const s = (st.rows[0] ?? {}) as Record<string, number>;
      const lv = await tx.execute(sql`
        select id, type, to_char(start_date,'YYYY-MM-DD') start_date, to_char(end_date,'YYYY-MM-DD') end_date, days, status, reason
        from leaves where person_id = ${id} order by start_date desc limit 10`);
      const [{ onLeave }] = (await tx.execute<{ onLeave: boolean }>(sql`select ${this.onLeaveSql(ctx)} as "onLeave" from people p where p.id = ${id}`)).rows;
      return { ...p, onLeaveToday: !!onLeave, leaves: lv.rows.map(camelRow), stats: { assigned: s.assigned ?? 0, completed: s.completed ?? 0, pending: s.pending ?? 0, active: s.active ?? 0 }, work };
    });
  }

  async performance(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const monthly = await tx.execute(sql`
        select to_char(date_trunc('month', completed_at at time zone ${ctx.timezone}), 'YYYY-MM') as month,
               count(*)::int as completed
        from job_stages where person_id = ${id} and state = 'completed' and completed_at is not null
        group by 1 order by 1 desc limit 12`);
      const byStage = await tx.execute(sql`
        select stage_key, count(*)::int as completed from job_stages
        where person_id = ${id} and state = 'completed' group by 1 order by 2 desc`);
      return { monthly: monthly.rows, byStage: byStage.rows.map(camelRow) };
    });
  }

  async createInTx(tx: Tx, ctx: TenantContext, input: PersonInput) {
    await assertWithinPlan(tx, ctx.orgId, 'staff');
    await this.assertBranch(tx, input.branchId);
    const now = new Date();
    const ck = counterKeys.staff(input.type as StaffType, now, ctx.timezone);
    const seq = await nextCounter(tx, ctx.orgId, ck.key, ck.period);
    const [row] = await tx
      .insert(people)
      .values({
        organizationId: ctx.orgId,
        branchId: input.branchId ?? ctx.branchId,
        type: input.type,
        code: formatStaffCode(input.type as StaffType, now, seq, ctx.timezone),
        name: input.name,
        phone: input.phone || null,
        email: input.email || null,
        address: input.address || null,
        specialization: input.specialization || null,
        experienceYears: input.experienceYears ?? null,
        joiningDate: input.joiningDate || null,
        basicSalaryPaise: input.basicSalaryPaise ?? 0,
        isActive: input.isActive ?? true,
        isAvailable: input.isAvailable ?? true,
        leaveCasual: input.leaveCasual ?? 12,
        leaveSick: input.leaveSick ?? 6,
        leavePaid: input.leavePaid ?? 12,
        notes: input.notes || null,
        createdBy: ctx.userId,
      })
      .returning();
    await audit(tx, ctx, 'CREATE', 'person', row!.id, { description: `Added ${row!.name} (${row!.code})`, after: row });
    return row!;
  }

  create(ctx: TenantContext, input: PersonInput) {
    return this.dbs.tx(ctx, (tx) => this.createInTx(tx, ctx, input));
  }

  update(ctx: TenantContext, id: string, input: z.infer<typeof personUpdate>) {
    return this.dbs.tx(ctx, async (tx) => {
      const [before] = await tx.select().from(people).where(and(eq(people.id, id), isNull(people.deletedAt)));
      if (!before) throw notFound('Staff member');
      await this.assertBranch(tx, input.branchId);
      const patch: Partial<typeof people.$inferInsert> = { ...input, updatedAt: new Date() } as never;
      if (input.joiningDate === '') patch.joiningDate = null;
      if (input.email === '') patch.email = null;
      delete (patch as Record<string, unknown>).type; // type (and code) never change
      const [row] = await tx.update(people).set(patch).where(eq(people.id, id)).returning();
      await audit(tx, ctx, 'UPDATE', 'person', id, { before, after: row });
      return row;
    });
  }

  updateLeave(ctx: TenantContext, id: string, input: z.infer<typeof personLeaveUpdate>) {
    return this.dbs.tx(ctx, async (tx) => {
      const [row] = await tx.update(people).set({ ...input, updatedAt: new Date() }).where(and(eq(people.id, id), isNull(people.deletedAt))).returning();
      if (!row) throw notFound('Staff member');
      await audit(tx, ctx, 'UPDATE_LEAVE_BALANCE', 'person', id, { after: input });
      return row;
    });
  }

  /** Soft delete. Refused while the person still has unfinished work, so no open stage points at someone removed. */
  remove(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [{ open }] = (
        await tx.execute<{ open: number }>(sql`
          select count(*)::int open from job_stages js join jobs j on j.id = js.job_id and j.overall_status <> 'cancelled'
          where js.person_id = ${id} and js.state <> 'completed'`)
      ).rows;
      if (Number(open) > 0)
        throw conflict('HAS_OPEN_WORK', `This person still has ${open} unfinished job stage${Number(open) === 1 ? '' : 's'}. Reassign or finish them first, or turn the person off instead.`, { open: Number(open) });
      const [row] = await tx.update(people).set({ deletedAt: new Date(), isActive: false }).where(and(eq(people.id, id), isNull(people.deletedAt))).returning();
      if (!row) throw notFound('Staff member');
      await audit(tx, ctx, 'DELETE', 'person', id, { description: `Removed ${row.name}` });
      return { ok: true };
    });
  }
}

