import { Body, Controller, Delete, Get, Module, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import {
  attendanceInput,
  attendanceUpdate,
  attendanceBulk,
  leaveInput,
  leaveDecision,
  payrollConfigInput,
  payrollPeriod,
  salaryPayInput,
  payrollUnlock,
  LEAVE_STATUSES,
  LEAVE_TYPES,
  z,
} from '@bw/contracts';
import { ATTENDANCE_STATUSES, STAFF_TYPES } from '@bw/domain';
import { Ctx, type TenantContext } from '../../common/context';
import { Zod } from '../../common/zod';
import { HrService } from './hr.service';
import { PayrollService } from './payroll.service';
import { renderSalarySlipPdf } from '../../pdf/salary-slip';

const Id = (name = 'id') => Param(name, ParseUUIDPipe);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Q = Record<string, any>;
const salaryRef = z.object({ salaryId: z.string().uuid() });
const opt = <T extends z.ZodType>(t: T) => t.optional().or(z.literal('').transform(() => undefined));
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').refine((v) => { const d = new Date(`${v}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v; }, 'Not a real date');
const staffType = z.enum([...STAFF_TYPES, 'all']);
const pageQ = { page: opt(z.coerce.number().int().min(1).max(100000)), pageSize: opt(z.coerce.number().int().min(1).max(500)), search: opt(z.string().trim().max(100)) };
/** Query filters are checked here so a bad id or date gives a 400, not a database error. */
const attendanceQuery = z.object({
  date: opt(day), from: opt(day), to: opt(day),
  month: opt(z.coerce.number().int().min(1).max(12)), year: opt(z.coerce.number().int().min(2000).max(2100)),
  status: opt(z.enum([...ATTENDANCE_STATUSES, 'not_marked', 'all'])), type: opt(staffType), personId: opt(z.string().uuid()), ...pageQ,
});
const leaveQuery = z.object({
  status: opt(z.enum([...LEAVE_STATUSES, 'all'])), type: opt(staffType), leaveType: opt(z.enum([...LEAVE_TYPES, 'all'])), personId: opt(z.string().uuid()), ...pageQ,
});
const payrollQuery = z.object({
  month: opt(z.coerce.number().int().min(1).max(12)), year: opt(z.coerce.number().int().min(2000).max(2100)), type: opt(staffType),
  locked: opt(z.enum(['true', 'false', 'all'])), status: opt(z.enum(['paid', 'partial', 'unpaid', 'all'])), search: opt(z.string().trim().max(100)),
});
const salaryUnlock = payrollUnlock.extend({ salaryId: z.string().uuid() });

@Controller('attendance')
export class AttendanceController {
  constructor(private readonly s: HrService) {}

  @Get() list(@Ctx() c: TenantContext, @Query(new Zod(attendanceQuery)) q: Q) { return this.s.listAttendance(c, q); }
  @Get('stats') stats(@Ctx() c: TenantContext, @Query('date') date?: string) { return this.s.attendanceStats(c, date); }
  @Get('employees') employees(@Ctx() c: TenantContext) { return this.s.employees(c); }
  @Post('bulk') bulk(@Ctx() c: TenantContext, @Body(new Zod(attendanceBulk)) b: z.infer<typeof attendanceBulk>) { return this.s.bulkAttendance(c, b.records); }
  @Post() create(@Ctx() c: TenantContext, @Body(new Zod(attendanceInput)) b: z.infer<typeof attendanceInput>) { return this.s.createAttendance(c, b); }
  @Patch(':id') update(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(attendanceUpdate)) b: z.infer<typeof attendanceUpdate>) { return this.s.updateAttendance(c, id, b); }
  @Delete(':id') remove(@Ctx() c: TenantContext, @Id() id: string) { return this.s.removeAttendance(c, id); }
}

@Controller('leaves')
export class LeavesController {
  constructor(private readonly s: HrService) {}

  @Get() list(@Ctx() c: TenantContext, @Query(new Zod(leaveQuery)) q: Q) { return this.s.listLeaves(c, q); }
  @Post() create(@Ctx() c: TenantContext, @Body(new Zod(leaveInput)) b: z.infer<typeof leaveInput>) { return this.s.createLeave(c, b); }
  @Post(':id/approve') approve(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(leaveDecision)) b: z.infer<typeof leaveDecision>) { return this.s.approveLeave(c, id, b.note); }
  @Post(':id/reject') reject(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(leaveDecision)) b: z.infer<typeof leaveDecision>) { return this.s.rejectLeave(c, id, b.note); }
  @Post(':id/cancel') cancel(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(leaveDecision)) b: z.infer<typeof leaveDecision>) { return this.s.cancelLeave(c, id, b.note); }
}

@Controller('payroll')
export class PayrollController {
  constructor(private readonly s: PayrollService) {}

  @Get('config') config(@Ctx() c: TenantContext, @Query('month') month?: string, @Query('year') year?: string) { return this.s.getConfig(c, Number(month) || undefined, Number(year) || undefined); }
  @Put('config') saveConfig(@Ctx() c: TenantContext, @Body(new Zod(payrollConfigInput)) b: z.infer<typeof payrollConfigInput>) { return this.s.saveConfig(c, b); }
  @Get('employees') employees(@Ctx() c: TenantContext) { return this.s.employees(c); }
  @Post('generate') generate(@Ctx() c: TenantContext, @Body(new Zod(payrollPeriod)) b: z.infer<typeof payrollPeriod>) { return this.s.generate(c, b); }
  @Get() list(@Ctx() c: TenantContext, @Query(new Zod(payrollQuery)) q: Q) { return this.s.list(c, q); }
  @Get('summary') summary(@Ctx() c: TenantContext, @Query('personId', ParseUUIDPipe) personId: string, @Query('month', ParseIntPipe) month: number, @Query('year', ParseIntPipe) year: number) {
    return this.s.summary(c, personId, month, year);
  }
  @Post('pay') pay(@Ctx() c: TenantContext, @Body(new Zod(salaryPayInput)) b: z.infer<typeof salaryPayInput>) { return this.s.pay(c, b); }
  @Get('history/:personId') history(@Ctx() c: TenantContext, @Id('personId') personId: string, @Query('year') year?: string) { return this.s.history(c, personId, Number(year) || undefined); }
  @Get('slip/:personId/:month/:year') slip(@Ctx() c: TenantContext, @Id('personId') personId: string, @Param('month', ParseIntPipe) month: number, @Param('year', ParseIntPipe) year: number) {
    return this.s.slip(c, personId, month, year);
  }
  @Get('slip/:personId/:month/:year/pdf')
  async slipPdf(@Ctx() c: TenantContext, @Id('personId') personId: string, @Param('month', ParseIntPipe) month: number, @Param('year', ParseIntPipe) year: number, @Res() res: Response) {
    const slip = await this.s.slip(c, personId, month, year);
    const buf = await renderSalarySlipPdf(slip);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="Salary_${slip.employee.code}_${year}-${String(month).padStart(2, '0')}.pdf"`);
    res.send(buf);
  }
  /** Spec form: POST /payroll/lock {salaryId} and /payroll/unlock {salaryId, reason}. */
  @Post('lock') lockBody(@Ctx() c: TenantContext, @Body(new Zod(salaryRef)) b: z.infer<typeof salaryRef>) { return this.s.lock(c, b.salaryId); }
  @Post('unlock') unlockBody(@Ctx() c: TenantContext, @Body(new Zod(salaryUnlock)) b: z.infer<typeof salaryUnlock>) { return this.s.unlock(c, b.salaryId, b.reason); }
  @Get(':id') get(@Ctx() c: TenantContext, @Id() id: string) { return this.s.get(c, id); }
  @Get(':id/live') live(@Ctx() c: TenantContext, @Id() id: string, @Query('save') save?: string) { return this.s.live(c, id, save === 'true'); }
  @Post(':id/lock') lock(@Ctx() c: TenantContext, @Id() id: string) { return this.s.lock(c, id); }
  @Post(':id/unlock') unlock(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(payrollUnlock)) b: z.infer<typeof payrollUnlock>) { return this.s.unlock(c, id, b.reason); }
}

@Module({
  controllers: [AttendanceController, LeavesController, PayrollController],
  providers: [HrService, PayrollService],
  exports: [HrService, PayrollService],
})
export class HrModule {}
