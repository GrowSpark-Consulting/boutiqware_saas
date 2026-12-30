import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { transactionInput, transactionUpdate, transactionBulkDelete, z } from '@bw/contracts';
import { PAYMENT_METHODS } from '@bw/domain';
import { Ctx, type TenantContext } from '../../common/context';
import { Zod } from '../../common/zod';
import { FinanceService, type TxQuery } from './finance.service';
import { ReportsService } from './reports.service';

const Id = () => Param('id', ParseUUIDPipe);
const opt = <T extends z.ZodType>(t: T) => t.optional().or(z.literal('').transform(() => undefined));
const ymd = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((v) => { const d = new Date(`${v}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v; }, 'Not a real date');
/** Ledger filters: ids must be real uuids and dates real dates, so a bad link gives a 400, not a database error. */
const txQuery = z.object({
  type: opt(z.enum(['income', 'expense'])),
  account: opt(z.enum(['hand-cash', 'bank'])),
  category: opt(z.string().trim().max(60)),
  method: opt(z.enum(PAYMENT_METHODS)),
  period: opt(z.enum(['today', 'week', 'month', 'year', 'all'])),
  from: opt(ymd),
  to: opt(ymd),
  month: opt(z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM')),
  orderId: opt(z.string().uuid()),
  customerId: opt(z.string().uuid()),
  personId: opt(z.string().uuid()),
  source: opt(z.enum(['manual', 'payment', 'salary'])),
  search: opt(z.string().trim().max(100)),
  sort: opt(z.enum(['newest', 'oldest', 'amount_desc', 'amount_asc'])),
  page: opt(z.coerce.number().int().min(1).max(100000)),
  pageSize: opt(z.coerce.number().int().min(1).max(500)),
});
const PERIODS = ['today', 'week', 'month', 'year', 'all', 'custom'] as const;
/** Banking summary and reports: a known period, or a real from/to range (from first, at most ten years). */
const range = z
  .object({ range: opt(z.enum(PERIODS)), period: opt(z.enum(PERIODS)), from: opt(ymd), to: opt(ymd) })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: 'The start date is after the end date.', path: ['from'] })
  .refine((q) => !q.from || !q.to || Date.parse(q.to) - Date.parse(q.from) <= 3660 * 86_400_000, { message: 'Pick a range of ten years or less.', path: ['to'] });

@Controller('transactions')
export class TransactionsController {
  constructor(private readonly s: FinanceService) {}

  @Get() list(@Ctx() c: TenantContext, @Query(new Zod(txQuery)) q: TxQuery) { return this.s.list(c, q); }
  @Get('summary') summary(@Ctx() c: TenantContext, @Query(new Zod(range)) q: z.infer<typeof range>) { return this.s.summary(c, q); }
  @Get('months') months(@Ctx() c: TenantContext, @Query(new Zod(txQuery.pick({ type: true, account: true }))) q: TxQuery) { return this.s.months(c, q); }

  @Get('export')
  async export(@Ctx() c: TenantContext, @Query(new Zod(txQuery)) q: TxQuery, @Res() res: Response) {
    const buf = await this.s.exportXlsx(c, q);
    const name = q.type === 'income' ? 'Income' : q.type === 'expense' ? 'Expenses' : 'Transactions';
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${name}_${new Date().toISOString().slice(0, 10)}.xlsx"`);
    res.send(buf);
  }

  @Post('bulk-delete') bulkDelete(@Ctx() c: TenantContext, @Body(new Zod(transactionBulkDelete)) b: z.infer<typeof transactionBulkDelete>) { return this.s.bulkRemove(c, b.ids); }
  @Post() create(@Ctx() c: TenantContext, @Body(new Zod(transactionInput)) b: z.infer<typeof transactionInput>) { return this.s.create(c, b); }
  @Get(':id') get(@Ctx() c: TenantContext, @Id() id: string) { return this.s.get(c, id); }
  @Patch(':id') update(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(transactionUpdate)) b: z.infer<typeof transactionUpdate>) { return this.s.update(c, id, b); }
  @Delete(':id') remove(@Ctx() c: TenantContext, @Id() id: string) { return this.s.remove(c, id); }
}

@Controller('reports')
export class ReportsController {
  constructor(private readonly s: ReportsService) {}

  /** sales | production | staff-performance | financial | customer-analytics | inventory; ?range=today|week|month|year|all or ?from&to */
  @Get(':type') run(@Ctx() c: TenantContext, @Param('type') type: string, @Query(new Zod(range)) q: z.infer<typeof range>) { return this.s.run(c, type, q); }
}

@Module({
  controllers: [TransactionsController, ReportsController],
  providers: [FinanceService, ReportsService],
  exports: [FinanceService],
})
export class FinanceModule {}
