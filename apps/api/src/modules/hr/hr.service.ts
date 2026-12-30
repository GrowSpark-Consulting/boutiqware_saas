import { Injectable } from '@nestjs/common';
import { and, between, eq, inArray, sql, attendance, leaves, people, type Tx } from '@bw/db';
import { leaveDays, STAFF_TYPE_LABEL, type StaffType } from '@bw/domain';
import { LEAVE_TYPE_LABELS, type attendanceInput, type attendanceUpdate, type leaveInput, type z } from '@bw/contracts';
import { DbService } from '../../common/db.service';
import type { TenantContext } from '../../common/context';
import { AppError, conflict, notFound } from '../../common/errors';
import { audit, camelRow, camelRows, likeTerm, paged, todayInTz } from '../../common/helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

/** Department names the live attendance and leave screens show for each staff type. */
export const DEPARTMENT: Record<string, string> = {
  tailor: 'Tailoring',
  cutting_master: 'Cutting',
  store_keeper: 'Store',
  aari: 'Aari Work',
  embroidery: 'Embroidery',
  helper: 'Helper',
  staff: 'Staff',
};
const withDept = (r: Row): Row => ({ ...r, department: DEPARTMENT[r.personType] ?? r.personType, typeLabel: STAFF_TYPE_LABEL[r.personType as StaffType] ?? r.personType });
const BALANCE_COL = { casual: 'leaveCasual', sick: 'leaveSick', paid: 'leavePaid' } as const;

/** Attendance and leave (live attendance.controller and leave.controller). */
@Injectable()
export class HrService {
  constructor(private readonly dbs: DbService) {}

  // ---------------- attendance ----------------
  /**
   * With `date`: every active staff member for that day, unmarked ones as status `not_marked` (live "ghost" rows).
   * Otherwise: attendance records for a month, a range or one person.
   */
  listAttendance(
    ctx: TenantContext,
    q: { date?: string; month?: string; year?: string; from?: string; to?: string; status?: string; type?: string; personId?: string; search?: string; page?: string; pageSize?: string },
  ) {
    return this.dbs.tx(ctx, async (tx) => {
      const page = Math.max(1, Number(q.page) || 1);
      const pageSize = Math.min(500, Math.max(1, Number(q.pageSize) || 10));
      const s = q.search?.trim() ? likeTerm(q.search.trim()) : null;
      const status = q.status && q.status !== 'all' ? q.status : null;
      const type = q.type && q.type !== 'all' ? q.type : null;
      if (q.date && /^\d{4}-\d{2}-\d{2}$/.test(q.date)) {
        const where = sql`p.deleted_at is null and p.is_active
          ${type ? sql`and p.type = ${type}` : sql``}
          ${q.personId ? sql`and p.id = ${q.personId}::uuid` : sql``}
          ${s ? sql`and (p.name ilike ${s} or p.code ilike ${s})` : sql``}
          ${status ? sql`and coalesce(a.status, 'not_marked') = ${status}` : sql``}`;
        const base = sql`from people p left join attendance a on a.person_id = p.id and a.date = ${q.date}::date where ${where}`;
        const rows = await tx.execute(sql`
          select a.id, p.id person_id, p.code person_code, p.name person_name, p.type person_type, ${q.date}::text date,
                 coalesce(a.status, 'not_marked') status, a.check_in, a.check_out, coalesce(a.overtime_hours, 0) overtime_hours,
                 a.remarks, a.source, a.created_by, a.updated_at, (a.id is null) is_ghost
          ${base} order by p.name limit ${pageSize} offset ${(page - 1) * pageSize}`);
        const [{ total }] = (await tx.execute<{ total: number }>(sql`select count(*)::int total ${base}`)).rows;
        return paged(camelRows<Row>(rows.rows).map(withDept), Number(total), page, pageSize);
      }
      const parts = [sql`p.deleted_at is null`];
      if (q.month && q.year) parts.push(sql`extract(month from a.date) = ${Number(q.month)} and extract(year from a.date) = ${Number(q.year)}`);
      if (q.from) parts.push(sql`a.date >= ${q.from}::date`);
      if (q.to) parts.push(sql`a.date <= ${q.to}::date`);
      if (status) parts.push(sql`a.status = ${status}`);
      if (type) parts.push(sql`p.type = ${type}`);
      if (q.personId) parts.push(sql`a.person_id = ${q.personId}::uuid`);
      if (s) parts.push(sql`(p.name ilike ${s} or p.code ilike ${s})`);
      const where = sql.join(parts, sql` and `);
      const rows = await tx.execute(sql`
        select a.*, to_char(a.date, 'YYYY-MM-DD') date, p.code person_code, p.name person_name, p.type person_type, false is_ghost
        from attendance a join people p on p.id = a.person_id where ${where}
        order by a.date desc, p.name limit ${pageSize} offset ${(page - 1) * pageSize}`);
      const [{ total }] = (await tx.execute<{ total: number }>(sql`select count(*)::int total from attendance a join people p on p.id = a.person_id where ${where}`)).rows;
      return paged(camelRows<Row>(rows.rows).map(withDept), Number(total), page, pageSize);
    });
  }

  /** Live attendance cards for one day (default today in the shop's time zone). */
  attendanceStats(ctx: TenantContext, date?: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const t = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`).getTime() : NaN;
      const real = !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === date;
      const d = real ? date! : todayInTz(ctx.timezone);
      const r = await tx.execute(sql`
        select (select count(*) from people where deleted_at is null and is_active)::int active,
               count(distinct a.person_id)::int marked,
               count(*) filter (where a.status = 'present')::int present_today,
               count(*) filter (where a.status = 'absent')::int absent_today,
               count(*) filter (where a.status = 'late')::int late_employees,
               count(*) filter (where a.status = 'leave')::int on_leave,
               count(*) filter (where a.status = 'half_day')::int half_day
        from attendance a where a.date = ${d}::date`);
      const s = camelRow<Row>(r.rows[0]!);
      const totalEmployees = Math.max(s.active, s.marked);
      return { date: d, totalEmployees, ...s, notMarked: Math.max(0, s.active - s.marked) };
    });
  }

  /** Active staff for the attendance and leave pickers. */
  employees(ctx: TenantContext) {
    return this.dbs.tx(ctx, async (tx) => {
      const r = await tx.execute(sql`
        select id person_id, code person_code, name person_name, type person_type, phone, basic_salary_paise,
               leave_casual, leave_sick, leave_paid
        from people where deleted_at is null and is_active order by name`);
      return camelRows<Row>(r.rows).map(withDept);
    });
  }

  /** Attendance is a record of what happened: no future days, and check-out after check-in. */
  private checkMark(ctx: TenantContext, b: { date?: string; checkIn?: string | null; checkOut?: string | null }) {
    if (b.date && b.date > todayInTz(ctx.timezone)) throw new AppError('FUTURE_DATE', 'Attendance cannot be marked for a future date', 400, { field: 'date', date: b.date });
    if (b.checkIn && b.checkOut && b.checkOut <= b.checkIn) throw new AppError('VALIDATION', 'Check-out must be after check-in', 400, { field: 'checkOut' });
  }

  private async person(tx: Tx, id: string) {
    const [p] = await tx.select().from(people).where(eq(people.id, id));
    if (!p || p.deletedAt) throw new AppError('BAD_PERSON', 'Staff member not found', 400);
    return p;
  }

  private async attendanceRow(tx: Tx, id: string): Promise<Row> {
    const r = await tx.execute(sql`
      select a.*, to_char(a.date, 'YYYY-MM-DD') date, p.code person_code, p.name person_name, p.type person_type
      from attendance a join people p on p.id = a.person_id where a.id = ${id}::uuid`);
    if (!r.rows[0]) throw notFound('Attendance record');
    return withDept(camelRow<Row>(r.rows[0]));
  }

  createAttendance(ctx: TenantContext, b: z.infer<typeof attendanceInput>) {
    this.checkMark(ctx, b);
    return this.dbs.tx(ctx, async (tx) => {
      const p = await this.person(tx, b.personId);
      const [dup] = await tx.select({ id: attendance.id }).from(attendance).where(and(eq(attendance.personId, b.personId), eq(attendance.date, b.date)));
      if (dup) throw conflict('ATTENDANCE_EXISTS', `Attendance for ${p.name} on this date already exists`, { id: dup.id });
      const [row] = await tx
        .insert(attendance)
        .values({
          organizationId: ctx.orgId,
          personId: b.personId,
          date: b.date,
          status: b.status,
          checkIn: b.checkIn || null,
          checkOut: b.checkOut || null,
          overtimeHours: b.overtimeHours ?? 0,
          remarks: b.remarks || null,
          source: 'manual',
          createdBy: ctx.userId,
        })
        .returning();
      await audit(tx, ctx, 'CREATE', 'attendance', row!.id, { description: `${p.name} marked ${b.status.replace('_', ' ')} on ${b.date}`, after: row });
      return this.attendanceRow(tx, row!.id);
    });
  }

  updateAttendance(ctx: TenantContext, id: string, b: z.infer<typeof attendanceUpdate>) {
    return this.dbs.tx(ctx, async (tx) => {
      const [before] = await tx.select().from(attendance).where(eq(attendance.id, id)).for('update');
      if (!before) throw notFound('Attendance record');
      this.checkMark(ctx, {
        date: b.date,
        checkIn: b.checkIn !== undefined ? b.checkIn : before.checkIn,
        checkOut: b.checkOut !== undefined ? b.checkOut : before.checkOut,
      });
      if (b.date && b.date !== before.date) {
        const [dup] = await tx.select({ id: attendance.id }).from(attendance).where(and(eq(attendance.personId, before.personId), eq(attendance.date, b.date)));
        if (dup) throw conflict('ATTENDANCE_EXISTS', 'An attendance record already exists for this new date');
      }
      const set: Record<string, unknown> = { source: 'manual' };
      if (b.date) set.date = b.date;
      if (b.status) set.status = b.status;
      if (b.checkIn !== undefined) set.checkIn = b.checkIn || null;
      if (b.checkOut !== undefined) set.checkOut = b.checkOut || null;
      if (b.overtimeHours !== undefined) set.overtimeHours = b.overtimeHours ?? 0;
      if (b.remarks !== undefined) set.remarks = b.remarks || null;
      const [after] = await tx.update(attendance).set(set).where(eq(attendance.id, id)).returning();
      await audit(tx, ctx, 'UPDATE', 'attendance', id, { description: 'Attendance updated', before, after });
      return this.attendanceRow(tx, id);
    });
  }

  removeAttendance(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [before] = await tx.delete(attendance).where(eq(attendance.id, id)).returning();
      if (!before) throw notFound('Attendance record');
      await audit(tx, ctx, 'DELETE', 'attendance', id, { description: `Attendance on ${before.date} deleted`, before });
      return { ok: true };
    });
  }

  /** Mark many at once; a person's existing mark for that day is replaced. */
  bulkAttendance(ctx: TenantContext, records: z.infer<typeof attendanceInput>[]) {
    return this.dbs.tx(ctx, async (tx) => {
      const seen = new Set<string>();
      for (const r of records) {
        this.checkMark(ctx, r);
        const k = `${r.personId}|${r.date}`;
        if (seen.has(k)) throw new AppError('VALIDATION', 'The same person appears twice for one day', 400, { personId: r.personId, date: r.date });
        seen.add(k);
      }
      const ids = [...new Set(records.map((r) => r.personId))];
      const found = await tx.select({ id: people.id, deletedAt: people.deletedAt }).from(people).where(inArray(people.id, ids));
      if (found.filter((f) => !f.deletedAt).length !== ids.length) throw new AppError('BAD_PERSON', 'Staff member not found', 400);
      const rows = await tx
        .insert(attendance)
        .values(
          records.map((r) => ({
            organizationId: ctx.orgId,
            personId: r.personId,
            date: r.date,
            status: r.status,
            checkIn: r.checkIn || null,
            checkOut: r.checkOut || null,
            overtimeHours: r.overtimeHours ?? 0,
            remarks: r.remarks || null,
            source: 'manual',
            createdBy: ctx.userId,
          })),
        )
        .onConflictDoUpdate({
          target: [attendance.personId, attendance.date],
          set: {
            status: sql`excluded.status`,
            checkIn: sql`excluded.check_in`,
            checkOut: sql`excluded.check_out`,
            overtimeHours: sql`excluded.overtime_hours`,
            remarks: sql`excluded.remarks`,
            source: sql`'manual'`,
            updatedAt: sql`now()`,
          },
        })
        .returning({ id: attendance.id });
      await audit(tx, ctx, 'BULK_ATTENDANCE', 'attendance', null, { description: `Attendance marked for ${rows.length} staff`, after: { count: rows.length, dates: [...new Set(records.map((r) => r.date))] } });
      return { count: rows.length };
    });
  }

  // ---------------- leave ----------------
  listLeaves(ctx: TenantContext, q: { status?: string; type?: string; leaveType?: string; personId?: string; search?: string; page?: string; pageSize?: string }) {
    return this.dbs.tx(ctx, async (tx) => {
      const page = Math.max(1, Number(q.page) || 1);
      const pageSize = Math.min(200, Math.max(1, Number(q.pageSize) || 10));
      const parts = [sql`true`];
      if (q.status && q.status !== 'all') parts.push(sql`l.status = ${q.status}`);
      if (q.type && q.type !== 'all') parts.push(sql`p.type = ${q.type}`);
      if (q.leaveType && q.leaveType !== 'all') parts.push(sql`l.type = ${q.leaveType}`);
      if (q.personId) parts.push(sql`l.person_id = ${q.personId}::uuid`);
      if (q.search?.trim()) parts.push(sql`(p.name ilike ${likeTerm(q.search.trim())} or p.code ilike ${likeTerm(q.search.trim())})`);
      const where = sql.join(parts, sql` and `);
      const rows = await tx.execute(sql`
        select l.*, to_char(l.start_date,'YYYY-MM-DD') start_date, to_char(l.end_date,'YYYY-MM-DD') end_date,
               p.code person_code, p.name person_name, p.type person_type, p.leave_casual, p.leave_sick, p.leave_paid
        from leaves l join people p on p.id = l.person_id where ${where}
        order by l.created_at desc limit ${pageSize} offset ${(page - 1) * pageSize}`);
      const [{ total }] = (await tx.execute<{ total: number }>(sql`select count(*)::int total from leaves l join people p on p.id = l.person_id where ${where}`)).rows;
      const counts = await tx.execute<{ status: string; n: number }>(sql`select status, count(*)::int n from leaves group by status`);
      return {
        ...paged(camelRows<Row>(rows.rows).map((r) => ({ ...withDept(r), typeLabel: LEAVE_TYPE_LABELS[r.type] ?? r.type })), Number(total), page, pageSize),
        counts: Object.fromEntries(['pending', 'approved', 'rejected', 'cancelled'].map((s) => [s, Number(counts.rows.find((c) => c.status === s)?.n ?? 0)])),
      };
    });
  }

  private async leaveRow(tx: Tx, id: string): Promise<Row> {
    const r = await tx.execute(sql`
      select l.*, to_char(l.start_date,'YYYY-MM-DD') start_date, to_char(l.end_date,'YYYY-MM-DD') end_date,
             p.code person_code, p.name person_name, p.type person_type, p.leave_casual, p.leave_sick, p.leave_paid
      from leaves l join people p on p.id = l.person_id where l.id = ${id}::uuid`);
    if (!r.rows[0]) throw notFound('Leave request');
    const row = camelRow<Row>(r.rows[0]);
    return { ...withDept(row), typeLabel: LEAVE_TYPE_LABELS[row.type] ?? row.type };
  }

  createLeave(ctx: TenantContext, b: z.infer<typeof leaveInput>) {
    return this.dbs.tx(ctx, async (tx) => {
      const p = await this.person(tx, b.personId);
      const [overlap] = (
        await tx.execute<{ status: string }>(sql`
          select status from leaves where person_id = ${b.personId} and status in ('pending','approved')
            and start_date <= ${b.endDate}::date and end_date >= ${b.startDate}::date limit 1`)
      ).rows;
      if (overlap) throw conflict('LEAVE_OVERLAP', `Already has a ${overlap.status} leave request for this date range.`);
      const [row] = await tx
        .insert(leaves)
        .values({
          organizationId: ctx.orgId,
          personId: b.personId,
          type: b.type,
          startDate: b.startDate,
          endDate: b.endDate,
          days: leaveDays(b.startDate, b.endDate),
          reason: b.reason,
          status: 'pending',
          createdBy: ctx.userId,
        })
        .returning();
      await audit(tx, ctx, 'CREATE', 'leave', row!.id, { description: `${LEAVE_TYPE_LABELS[b.type]} leave requested for ${p.name} (${b.startDate} to ${b.endDate})`, after: row });
      return this.leaveRow(tx, row!.id);
    });
  }

  private async lockLeave(tx: Tx, id: string) {
    const [l] = await tx.select().from(leaves).where(eq(leaves.id, id)).for('update');
    if (!l) throw notFound('Leave request');
    const [p] = await tx.select().from(people).where(eq(people.id, l.personId)).for('update');
    if (!p) throw notFound('Staff member');
    return { l, p };
  }

  /** Approve: checks and deducts the leave balance, then marks each day as Leave (live syncLeaveAttendance). */
  approveLeave(ctx: TenantContext, id: string, note?: string | null) {
    return this.dbs.tx(ctx, async (tx) => {
      const { l, p } = await this.lockLeave(tx, id);
      if (l.status !== 'pending') throw conflict('LEAVE_NOT_PENDING', 'Only pending requests can be approved or rejected');
      const col = BALANCE_COL[l.type as keyof typeof BALANCE_COL];
      if (col) {
        if (p[col] < l.days)
          throw new AppError('INSUFFICIENT_LEAVE_BALANCE', `Insufficient ${LEAVE_TYPE_LABELS[l.type]} balance. Remaining: ${p[col]}`, 400, { remaining: p[col], requested: l.days });
        await tx.update(people).set({ [col]: p[col] - l.days }).where(eq(people.id, p.id));
      }
      const remark = `Auto-generated from Approved Leave: ${l.reason ?? ''}`.trim();
      const existing = await tx
        .select({ id: attendance.id, date: attendance.date, status: attendance.status, source: attendance.source })
        .from(attendance)
        .where(and(eq(attendance.personId, l.personId), between(attendance.date, l.startDate, l.endDate)));
      const byDate = new Map(existing.map((a) => [a.date, a]));
      let skipped = 0;
      const toInsert: (typeof attendance.$inferInsert)[] = [];
      for (let d = new Date(l.startDate + 'T00:00:00Z'); d <= new Date(l.endDate + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) {
        const day = d.toISOString().slice(0, 10);
        const a = byDate.get(day);
        if (!a) toInsert.push({ organizationId: ctx.orgId, personId: l.personId, date: day, status: 'leave', source: 'auto_leave', remarks: remark, createdBy: ctx.userId });
        else if (a.status === 'absent' || a.source === 'system')
          await tx.update(attendance).set({ status: 'leave', source: 'auto_leave', remarks: remark }).where(eq(attendance.id, a.id));
        else skipped++;
      }
      if (toInsert.length) await tx.insert(attendance).values(toInsert);
      const warning = skipped > 0 ? `${skipped} date(s) had existing 'Present/Manual' records and were skipped.` : null;
      const decisionNote = warning ? `${note ?? ''} (Warning: ${warning})`.trim() : (note ?? null);
      await tx.update(leaves).set({ status: 'approved', decisionNote, approvedBy: ctx.userName, decidedAt: new Date() }).where(eq(leaves.id, id));
      await audit(tx, ctx, 'APPROVE', 'leave', id, { description: `Leave approved for ${p.name} (${l.days} day${l.days === 1 ? '' : 's'})`, before: l });
      return { ...(await this.leaveRow(tx, id)), warning };
    });
  }

  rejectLeave(ctx: TenantContext, id: string, note?: string | null) {
    return this.dbs.tx(ctx, async (tx) => {
      const { l, p } = await this.lockLeave(tx, id);
      if (l.status !== 'pending') throw conflict('LEAVE_NOT_PENDING', 'Only pending requests can be approved or rejected');
      await tx.update(leaves).set({ status: 'rejected', decisionNote: note ?? null, approvedBy: ctx.userName, decidedAt: new Date() }).where(eq(leaves.id, id));
      await audit(tx, ctx, 'REJECT', 'leave', id, { description: `Leave rejected for ${p.name}`, before: l });
      return this.leaveRow(tx, id);
    });
  }

  /** Cancel: an approved leave gives the days back and removes the Leave marks it created. */
  cancelLeave(ctx: TenantContext, id: string, note?: string | null) {
    return this.dbs.tx(ctx, async (tx) => {
      const { l, p } = await this.lockLeave(tx, id);
      if (l.status === 'cancelled') throw conflict('LEAVE_CANCELLED', 'This leave request is already cancelled');
      if (l.status === 'approved') {
        const col = BALANCE_COL[l.type as keyof typeof BALANCE_COL];
        if (col) await tx.update(people).set({ [col]: p[col] + l.days }).where(eq(people.id, p.id));
        await tx.execute(sql`delete from attendance where person_id = ${l.personId} and source = 'auto_leave' and date between ${l.startDate}::date and ${l.endDate}::date`);
      }
      await tx.update(leaves).set({ status: 'cancelled', decisionNote: note ?? l.decisionNote, decidedAt: new Date() }).where(eq(leaves.id, id));
      await audit(tx, ctx, 'CANCEL', 'leave', id, { description: `Leave cancelled for ${p.name}`, before: l });
      return this.leaveRow(tx, id);
    });
  }
}
