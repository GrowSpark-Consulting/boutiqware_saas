import { Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, sql, people, salaries, salaryPayments, payrollConfigs, attendance, transactions, type Tx } from '@bw/db';
import { calculateSalary, daysInMonth, salaryPaymentStatus, tallyAttendance, STAFF_TYPE_LABEL, type StaffType } from '@bw/domain';
import { SALARY_PAYMENT_TYPE_LABELS, type payrollConfigInput, type payrollPeriod, type salaryPayInput, type z } from '@bw/contracts';
import { DbService } from '../../common/db.service';
import { StorageService } from '../../common/storage.service';
import type { TenantContext } from '../../common/context';
import { AppError, conflict, notFound } from '../../common/errors';
import { audit, camelRow, camelRows, likeTerm, todayInTz } from '../../common/helpers';
import { DEPARTMENT } from './hr.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

/** Live defaults when a shop has saved no payroll settings. */
const BUILTIN = {
  workingDays: 26,
  weeklyOffs: [0],
  holidays: [] as { date: string; name: string }[],
  overtimeRatePaise: 100_00,
  latePenaltyPaise: 50_00,
  taxPercent: 0,
  minOvertimeThreshold: 0.5,
  maxOvertimePerDay: 4,
};
const rupees = (p: number) => '₹' + (p / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const mm = (m: number) => String(m).padStart(2, '0');

/** Payroll: settings, monthly generation, salary payments (posted to Banking), history, slips, lock/unlock. */
@Injectable()
export class PayrollService {
  constructor(
    private readonly dbs: DbService,
    private readonly storage: StorageService,
  ) {}

  // ---------------- settings ----------------
  /** Month settings, else the shop default (month 0), else the live built-in defaults. */
  private async configFor(tx: Tx, month?: number | null, year?: number | null): Promise<Row> {
    const r = await tx.execute(sql`
      select * from payroll_configs
      where (month = 0 and year = 0) ${month && year ? sql`or (month = ${month} and year = ${year})` : sql``}
      order by month desc limit 1`);
    const c = r.rows[0] ? camelRow<Row>(r.rows[0]) : null;
    if (!c) return { ...BUILTIN, month: month ?? null, year: year ?? null, scope: 'builtin' };
    return { ...c, scope: c.month === 0 ? 'default' : 'month', month: c.month || null, year: c.year || null };
  }

  getConfig(ctx: TenantContext, month?: number, year?: number) {
    return this.dbs.tx(ctx, (tx) => this.configFor(tx, month, year));
  }

  saveConfig(ctx: TenantContext, b: z.infer<typeof payrollConfigInput>) {
    return this.dbs.tx(ctx, async (tx) => {
      const month = b.month && b.year ? b.month : 0;
      const year = b.month && b.year ? b.year : 0;
      const values = {
        workingDays: b.workingDays,
        weeklyOffs: b.weeklyOffs,
        holidays: b.holidays,
        overtimeRatePaise: b.overtimeRatePaise,
        latePenaltyPaise: b.latePenaltyPaise,
        taxPercent: b.taxPercent,
        minOvertimeThreshold: b.minOvertimeThreshold,
        maxOvertimePerDay: b.maxOvertimePerDay,
      };
      const [row] = await tx
        .insert(payrollConfigs)
        .values({ organizationId: ctx.orgId, month, year, ...values })
        .onConflictDoUpdate({ target: [payrollConfigs.organizationId, payrollConfigs.year, payrollConfigs.month], set: { ...values, updatedAt: new Date() } })
        .returning();
      await audit(tx, ctx, 'UPDATE', 'payroll_config', row!.id, { description: month ? `Payroll settings for ${mm(month)}/${year} saved` : 'Default payroll settings saved', after: row });
      return this.configFor(tx, month || null, year || null);
    });
  }

  /** Active staff with their basic salary (live getActiveEmployees). */
  employees(ctx: TenantContext) {
    return this.dbs.tx(ctx, async (tx) => {
      const r = await tx.execute(sql`
        select id person_id, code person_code, name person_name, type person_type, phone, basic_salary_paise
        from people where deleted_at is null and is_active order by name`);
      return camelRows<Row>(r.rows).map((p) => this.dept(p));
    });
  }

  private dept(r: Row): Row {
    return { ...r, department: DEPARTMENT[r.personType] ?? r.personType, typeLabel: STAFF_TYPE_LABEL[r.personType as StaffType] ?? r.personType };
  }

  // ---------------- generation ----------------
  private compute(basicPaise: number, rows: { status: string; overtimeHours: number | null }[], cfg: Row, month: number, year: number) {
    const stats = tallyAttendance(rows);
    const c = calculateSalary(basicPaise, stats, cfg as never, month, year);
    return {
      basicPaise,
      grossPaise: c.grossPaise,
      netPaise: c.netPaise,
      components: {
        perDayPaise: c.perDayPaise,
        perHourPaise: c.perHourPaise,
        earnedRegularPaise: c.earnedRegularPaise,
        overtimePaise: c.overtimePaise,
        bonusesPaise: 0,
        latePenaltyPaise: c.latePenaltyPaise,
        absentDeductionPaise: c.absentDeductionPaise,
        halfDayDeductionPaise: c.halfDayDeductionPaise,
        taxPaise: c.taxPaise,
        payableDays: c.payableDays,
        totalHoursWorked: c.totalHoursWorked,
      },
      attendance: {
        present: stats.present,
        absent: stats.absent,
        leave: stats.leave,
        halfDay: stats.halfDay,
        late: stats.late,
        overtimeHours: stats.overtimeHours,
        attendanceDays: stats.attendanceDays,
      },
    };
  }

  private monthRange(month: number, year: number) {
    return { from: `${year}-${mm(month)}-01`, to: `${year}-${mm(month)}-${mm(daysInMonth(year, month))}` };
  }

  /** Live generateMonthlySalary: every active staff member; locked records are left as they are. */
  generate(ctx: TenantContext, b: z.infer<typeof payrollPeriod>) {
    return this.dbs.tx(ctx, async (tx) => {
      const { month, year } = b;
      const cfg = await this.configFor(tx, month, year);
      const staff = await tx
        .select()
        .from(people)
        .where(and(isNull(people.deletedAt), eq(people.isActive, true), b.personIds?.length ? inArray(people.id, b.personIds) : undefined));
      if (!staff.length) throw new AppError('NO_STAFF', 'There are no active staff to generate salary for', 400);
      const existing = await tx
        .select()
        .from(salaries)
        .where(and(eq(salaries.month, month), eq(salaries.year, year), inArray(salaries.personId, staff.map((p) => p.id))))
        .for('update');
      const byPerson = new Map(existing.map((s) => [s.personId, s]));
      const { from, to } = this.monthRange(month, year);
      const att = await tx
        .select({ personId: attendance.personId, status: attendance.status, overtimeHours: attendance.overtimeHours })
        .from(attendance)
        .where(and(inArray(attendance.personId, staff.map((p) => p.id)), sql`${attendance.date} between ${from}::date and ${to}::date`));
      let generated = 0;
      const skippedLocked: string[] = [];
      for (const p of staff) {
        const prev = byPerson.get(p.id);
        if (prev?.locked) {
          skippedLocked.push(p.name);
          continue;
        }
        const v = this.compute(p.basicSalaryPaise, att.filter((a) => a.personId === p.id), cfg, month, year);
        const status = salaryPaymentStatus(v.netPaise, prev?.paidPaise ?? 0);
        await tx
          .insert(salaries)
          .values({ organizationId: ctx.orgId, personId: p.id, month, year, ...v, paidPaise: prev?.paidPaise ?? 0, status })
          .onConflictDoUpdate({ target: [salaries.personId, salaries.year, salaries.month], set: { ...v, status, updatedAt: new Date() } });
        generated++;
      }
      await audit(tx, ctx, 'GENERATE_PAYROLL', 'payroll', null, {
        description: `Salary generated for ${generated} employees (${mm(month)}/${year})`,
        after: { month, year, generated, skippedLocked },
      });
      return { message: `Salary generated for ${generated} employees`, count: generated, skippedLocked, month, year };
    });
  }

  // ---------------- reads ----------------
  private readonly select = sql`select s.*, p.code person_code, p.name person_name, p.type person_type, p.phone person_phone,
      p.basic_salary_paise current_basic_paise, p.joining_date
    from salaries s join people p on p.id = s.person_id`;

  private shape(r: Row): Row {
    const net = Number(r.netPaise);
    const paid = Number(r.paidPaise);
    return { ...this.dept(r), totalSalaryPaise: net, remainingPaise: Math.max(0, net - paid), paymentStatus: salaryPaymentStatus(net, paid) };
  }

  private async payments(tx: Tx, salaryIds: string[]): Promise<Row[]> {
    if (!salaryIds.length) return [];
    const r = await tx.execute(sql`
      select sp.*, t.id transaction_id from salary_payments sp left join transactions t on t.salary_payment_id = sp.id
      where sp.salary_id in ${sql`(${sql.join(salaryIds.map((i) => sql`${i}::uuid`), sql`, `)})`} order by sp.paid_at desc`);
    return camelRows<Row>(r.rows).map((p) => ({ ...p, typeLabel: SALARY_PAYMENT_TYPE_LABELS[p.type] ?? p.type }));
  }

  /** Live getAllSalaryReports plus page totals; defaults to this month. */
  list(ctx: TenantContext, q: { month?: string; year?: string; type?: string; locked?: string; status?: string; search?: string }) {
    return this.dbs.tx(ctx, async (tx) => {
      const today = todayInTz(ctx.timezone);
      const month = Number(q.month) || Number(today.slice(5, 7));
      const year = Number(q.year) || Number(today.slice(0, 4));
      const parts = [sql`s.month = ${month} and s.year = ${year}`];
      if (q.type && q.type !== 'all') parts.push(sql`p.type = ${q.type}`);
      if (q.locked === 'true' || q.locked === 'false') parts.push(sql`s.locked = ${q.locked === 'true'}`);
      if (q.status && q.status !== 'all') parts.push(sql`s.status = ${q.status}`);
      if (q.search?.trim()) parts.push(sql`(p.name ilike ${likeTerm(q.search.trim())} or p.code ilike ${likeTerm(q.search.trim())})`);
      const r = await tx.execute(sql`${this.select} where ${sql.join(parts, sql` and `)} order by p.name`);
      const data = camelRows<Row>(r.rows).map((x) => this.shape(x));
      const [{ n }] = (
        await tx.execute<{ n: number }>(sql`
          select count(*)::int n from people p where p.deleted_at is null and p.is_active
            and not exists (select 1 from salaries s where s.person_id = p.id and s.month = ${month} and s.year = ${year})`)
      ).rows;
      const sum = (k: string) => data.reduce((a, x) => a + Number(x[k]), 0);
      return {
        month,
        year,
        data,
        totals: {
          employees: data.length,
          grossPaise: sum('grossPaise'),
          netPaise: sum('netPaise'),
          paidPaise: sum('paidPaise'),
          remainingPaise: sum('remainingPaise'),
          locked: data.filter((x) => x.locked).length,
          paid: data.filter((x) => x.paymentStatus === 'paid').length,
          partial: data.filter((x) => x.paymentStatus === 'partial').length,
          unpaid: data.filter((x) => x.paymentStatus === 'unpaid').length,
          notGenerated: Number(n),
        },
      };
    });
  }

  private async detail(tx: Tx, id: string): Promise<Row> {
    const r = await tx.execute(sql`${this.select} where s.id = ${id}::uuid`);
    if (!r.rows[0]) throw notFound('Payroll record');
    const row = this.shape(camelRow<Row>(r.rows[0]));
    return { ...row, paymentHistory: await this.payments(tx, [id]) };
  }

  get(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, (tx) => this.detail(tx, id));
  }

  /** Live getLiveSalaryRecalculation: recompute an unlocked record from today's basic and attendance; `save` stores it. */
  live(ctx: TenantContext, id: string, save: boolean) {
    return this.dbs.tx(ctx, async (tx) => {
      const row = await this.detail(tx, id);
      if (row.locked) return { ...row, isLive: false };
      const cfg = await this.configFor(tx, row.month, row.year);
      const { from, to } = this.monthRange(row.month, row.year);
      const att = await tx
        .select({ status: attendance.status, overtimeHours: attendance.overtimeHours })
        .from(attendance)
        .where(and(eq(attendance.personId, row.personId), sql`${attendance.date} between ${from}::date and ${to}::date`));
      const v = this.compute(Number(row.currentBasicPaise), att, cfg, row.month, row.year);
      if (save) {
        await tx
          .update(salaries)
          .set({ ...v, status: salaryPaymentStatus(v.netPaise, Number(row.paidPaise)) })
          .where(and(eq(salaries.id, id), eq(salaries.locked, false)));
        return { ...(await this.detail(tx, id)), isLive: true };
      }
      return { ...this.shape({ ...row, ...v }), paymentHistory: row.paymentHistory, isLive: true };
    });
  }

  private async byPersonPeriod(tx: Tx, personId: string, month: number, year: number) {
    const r = await tx.execute(sql`${this.select} where s.person_id = ${personId}::uuid and s.month = ${month} and s.year = ${year}`);
    return r.rows[0] ? this.shape(camelRow<Row>(r.rows[0])) : null;
  }

  /** Live getPayrollSummary for the pay-salary form. */
  summary(ctx: TenantContext, personId: string, month: number, year: number) {
    return this.dbs.tx(ctx, async (tx) => {
      const row = await this.byPersonPeriod(tx, personId, month, year);
      if (!row) throw new AppError('PAYROLL_NOT_FOUND', 'No payroll record found for this employee and period. Please generate salary first.', 404);
      return { ...row, paymentHistory: await this.payments(tx, [row.id]) };
    });
  }

  /** Live getSalaryHistory: a person's salary records for a year, newest month first. */
  history(ctx: TenantContext, personId: string, year?: number) {
    return this.dbs.tx(ctx, async (tx) => {
      const y = year || Number(todayInTz(ctx.timezone).slice(0, 4));
      const [p] = await tx.select().from(people).where(eq(people.id, personId));
      if (!p) throw notFound('Staff member');
      const r = await tx.execute(sql`${this.select} where s.person_id = ${personId}::uuid and s.year = ${y} order by s.month desc`);
      const rows = camelRows<Row>(r.rows).map((x) => this.shape(x));
      const pays = await this.payments(tx, rows.map((x) => x.id));
      return {
        year: y,
        person: this.dept({ personId: p.id, personCode: p.code, personName: p.name, personType: p.type, basicSalaryPaise: p.basicSalaryPaise, phone: p.phone }),
        data: rows.map((x) => ({ ...x, paymentHistory: pays.filter((sp) => sp.salaryId === x.id) })),
        totals: {
          netPaise: rows.reduce((a, x) => a + Number(x.netPaise), 0),
          paidPaise: rows.reduce((a, x) => a + Number(x.paidPaise), 0),
          remainingPaise: rows.reduce((a, x) => a + Number(x.remainingPaise), 0),
        },
      };
    });
  }

  // ---------------- payments ----------------
  /**
   * Live paySalary: amount cannot exceed what is left of the net salary; a fully paid locked record takes no more.
   * Posts a salary expense to Banking in the same transaction.
   */
  pay(ctx: TenantContext, b: z.infer<typeof salaryPayInput>) {
    return this.dbs.tx(ctx, async (tx) => {
      const [s] = await tx.select().from(salaries).where(eq(salaries.id, b.salaryId)).for('update');
      if (!s) throw notFound('Payroll record');
      const [p] = await tx.select().from(people).where(eq(people.id, s.personId));
      const [{ paid }] = (await tx.execute<{ paid: number }>(sql`select coalesce(sum(amount_paise),0)::bigint paid from salary_payments where salary_id = ${s.id}`)).rows;
      const paidNow = Number(paid);
      const remaining = Math.max(0, s.netPaise - paidNow);
      if (s.locked && salaryPaymentStatus(s.netPaise, paidNow) === 'paid') throw conflict('PAYROLL_LOCKED', 'Payroll is fully paid and locked');
      if (b.amountPaise > remaining)
        throw new AppError('EXCEEDS_REMAINING', `Payment amount ${rupees(b.amountPaise)} exceeds remaining salary of ${rupees(remaining)}`, 400, { remainingPaise: remaining });
      const [{ n }] = (await tx.execute<{ n: number }>(sql`select count(*)::int n from salary_payments where salary_id = ${s.id}`)).rows;
      const refNumber = `SAL/${s.year}/${mm(s.month)}/${p!.code}/${String(Number(n) + 1).padStart(3, '0')}`;
      const paidAt = new Date();
      const [sp] = await tx
        .insert(salaryPayments)
        .values({ organizationId: ctx.orgId, salaryId: s.id, personId: s.personId, type: b.type, amountPaise: b.amountPaise, method: b.method, refNumber, paidAt, notes: b.notes || null, createdBy: ctx.userId })
        .returning();
      const label = SALARY_PAYMENT_TYPE_LABELS[b.type] ?? b.type;
      await tx.insert(transactions).values({
        organizationId: ctx.orgId,
        type: 'expense',
        category: 'salary',
        amountPaise: b.amountPaise,
        method: b.method,
        account: b.method === 'cash' ? 'hand-cash' : 'bank',
        personId: s.personId,
        salaryPaymentId: sp!.id,
        referenceNumber: refNumber,
        description: `${label} - ${p!.name} (${refNumber})`,
        occurredAt: paidAt,
        createdBy: ctx.userId,
      });
      const newPaid = paidNow + b.amountPaise;
      const status = salaryPaymentStatus(s.netPaise, newPaid);
      await tx.update(salaries).set({ paidPaise: newPaid, status }).where(eq(salaries.id, s.id));
      await audit(tx, ctx, 'SALARY_PAYMENT', 'payroll', s.id, {
        description: `${label} ${rupees(b.amountPaise)} paid to ${p!.name} for ${mm(s.month)}/${s.year} (${refNumber})`,
        after: sp,
      });
      return {
        transaction: { ...sp!, typeLabel: label },
        updatedPayroll: { paidPaise: newPaid, remainingPaise: Math.max(0, s.netPaise - newPaid), paymentStatus: status },
      };
    });
  }

  /** Live lockPayroll: needs at least one payment. */
  lock(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [s] = await tx.select().from(salaries).where(eq(salaries.id, id)).for('update');
      if (!s) throw notFound('Payroll record');
      if (s.paidPaise <= 0) throw new AppError('PAYROLL_UNPAID', 'Cannot lock unpaid payroll. Make at least one payment first.', 400);
      if (s.locked) return this.detail(tx, id);
      await tx.update(salaries).set({ locked: true, lockedAt: new Date() }).where(eq(salaries.id, id));
      const [p] = await tx.select({ name: people.name }).from(people).where(eq(people.id, s.personId));
      await audit(tx, ctx, 'LOCK_PAYROLL', 'payroll', id, { description: `Payroll locked for ${p?.name} - ${s.month}/${s.year}` });
      return this.detail(tx, id);
    });
  }

  unlock(ctx: TenantContext, id: string, reason: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [s] = await tx.select().from(salaries).where(eq(salaries.id, id)).for('update');
      if (!s) throw notFound('Payroll record');
      await tx.update(salaries).set({ locked: false, lockedAt: null }).where(eq(salaries.id, id));
      const [p] = await tx.select({ name: people.name }).from(people).where(eq(people.id, s.personId));
      await audit(tx, ctx, 'UNLOCK_PAYROLL', 'payroll', id, { description: `Payroll unlocked for ${p?.name} - ${s.month}/${s.year}. Reason: ${reason}` });
      return this.detail(tx, id);
    });
  }

  // ---------------- slip ----------------
  /** Live getSalarySlip, with the shop's own name, address and logo. */
  slip(ctx: TenantContext, personId: string, month: number, year: number) {
    return this.dbs.tx(ctx, async (tx) => {
      const row = await this.byPersonPeriod(tx, personId, month, year);
      if (!row) throw new AppError('PAYROLL_NOT_FOUND', 'Payroll record not found', 404);
      const shopR = await tx.execute(sql`
        select o.name, s.logo_url, s.address, s.phone, s.email, s.gstin
        from organizations o left join org_settings s on s.organization_id = o.id
        where o.id = nullif(current_setting('app.org_id', true), '')::uuid`);
      const shop = camelRow<Row>(shopR.rows[0] ?? {});
      const c = row.components as Row;
      const a = row.attendance as Row;
      const deductions = [
        { label: 'Absence Deduction', amountPaise: c.absentDeductionPaise ?? 0 },
        { label: 'Half Day Deduction', amountPaise: c.halfDayDeductionPaise ?? 0 },
        { label: 'Late Penalty', amountPaise: c.latePenaltyPaise ?? 0 },
        { label: 'Tax', amountPaise: c.taxPaise ?? 0 },
      ].filter((d) => d.amountPaise > 0);
      return {
        employee: {
          personId,
          name: row.personName,
          code: row.personCode,
          department: row.department,
          typeLabel: row.typeLabel,
          basicSalaryPaise: Number(row.basicPaise),
          phone: row.personPhone ?? '',
          joiningDate: row.joiningDate ?? null,
        },
        company: { name: shop.name, address: shop.address ?? '', phone: shop.phone ?? '', email: shop.email ?? '', gstin: shop.gstin ?? '', logoUrl: await this.storage.downloadUrl(shop.logoUrl).catch(() => null) },
        payroll: {
          id: row.id,
          month,
          year,
          totalSalaryPaise: row.totalSalaryPaise,
          paidPaise: Number(row.paidPaise),
          remainingPaise: row.remainingPaise,
          paymentStatus: row.paymentStatus,
          isLocked: row.locked,
          payableDays: c.payableDays ?? 0,
        },
        earnings: [
          { label: 'Basic Salary', amountPaise: Number(row.basicPaise) },
          { label: 'Overtime Pay', amountPaise: c.overtimePaise ?? 0 },
          { label: 'Bonus', amountPaise: c.bonusesPaise ?? 0 },
        ].filter((e) => e.amountPaise > 0),
        deductions,
        grossEarningsPaise: Number(row.grossPaise),
        totalDeductionsPaise: deductions.reduce((s2, d) => s2 + d.amountPaise, 0),
        netPayablePaise: row.totalSalaryPaise,
        attendance: {
          present: a.present ?? 0,
          absent: a.absent ?? 0,
          leave: a.leave ?? 0,
          halfDay: a.halfDay ?? 0,
          late: a.late ?? 0,
          workHours: c.totalHoursWorked ?? 0,
          overtime: a.overtimeHours ?? 0,
          totalDays: c.payableDays ?? 0,
        },
        transactions: await this.payments(tx, [row.id]),
        slipRefNumber: `PAY/${year}/${mm(month)}/${row.personCode}`,
        generatedAt: new Date().toISOString(),
      };
    });
  }
}
