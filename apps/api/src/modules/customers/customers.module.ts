import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { customerInput, customerUpdate, blacklistInput, sizeProfileInput, sizeProfileUpdate, listQuery, z } from '@bw/contracts';
import { Ctx, type TenantContext } from '../../common/context';
import { Zod } from '../../common/zod';
import { CustomersService } from './customers.service';

const Id = (name = 'id') => Param(name, ParseUUIDPipe);
const customerList = listQuery.extend({ segment: z.string().optional(), blacklisted: z.enum(['true', 'false']).optional() });
const unblacklist = z.object({ reason: z.string().trim().max(200).optional(), notes: z.string().max(500).optional().nullable() });

@Controller('customers')
export class CustomersController {
  constructor(private readonly s: CustomersService) {}

  @Get() list(@Ctx() c: TenantContext, @Query(new Zod(customerList)) q: z.infer<typeof customerList>) { return this.s.list(c, q); }
  @Get('options') options(@Ctx() c: TenantContext, @Query('search') search?: string) { return this.s.options(c, search); }
  @Get('stats') stats(@Ctx() c: TenantContext) { return this.s.stats(c); }
  @Get('by-phone/:phone') byPhone(@Ctx() c: TenantContext, @Param('phone') phone: string) { return this.s.findByPhone(c, phone); }
  @Get('crm-summary') crmSummary(@Ctx() c: TenantContext, @Query('segment') segment?: string, @Query('search') search?: string) { return this.s.crm(c, { segment, search }); }
  @Get('crm') crm(@Ctx() c: TenantContext, @Query('segment') segment?: string, @Query('search') search?: string) { return this.s.crm(c, { segment, search }); }
  @Post('crm/refresh') refreshCrm(@Ctx() c: TenantContext) { return this.s.refreshCrm(c); }

  @Get('export')
  async export(@Ctx() c: TenantContext, @Res() res: Response) {
    const buf = await this.s.exportXlsx(c);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Customers_${new Date().toISOString().slice(0, 10)}.xlsx"`);
    res.send(buf);
  }

  /** Body is the raw .xlsx file (see main.ts). */
  @Post('import') import(@Ctx() c: TenantContext, @Req() req: Request) { return this.s.importXlsx(c, req.body as Buffer); }

  @Post() create(@Ctx() c: TenantContext, @Body(new Zod(customerInput)) b: z.infer<typeof customerInput>) { return this.s.create(c, b); }
  @Get(':id') get(@Ctx() c: TenantContext, @Id() id: string) { return this.s.get(c, id); }
  @Patch(':id') update(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(customerUpdate)) b: z.infer<typeof customerUpdate>) { return this.s.update(c, id, b); }
  @Delete(':id') remove(@Ctx() c: TenantContext, @Id() id: string) { return this.s.remove(c, id); }

  @Post(':id/blacklist') blacklist(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(blacklistInput)) b: z.infer<typeof blacklistInput>) { return this.s.setBlacklist(c, id, true, b); }
  @Post(':id/unblacklist') unblacklist(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(unblacklist)) b: z.infer<typeof unblacklist>) { return this.s.setBlacklist(c, id, false, b); }

  @Get(':id/orders') orders(@Ctx() c: TenantContext, @Id() id: string) { return this.s.orders(c, id); }
  @Get(':id/payments') payments(@Ctx() c: TenantContext, @Id() id: string) { return this.s.payments(c, id); }
  @Get(':id/payment-stats') paymentStats(@Ctx() c: TenantContext, @Id() id: string) { return this.s.paymentStats(c, id); }
  @Get(':id/audit') auditTrail(@Ctx() c: TenantContext, @Id() id: string) { return this.s.auditTrail(c, id); }

  @Get(':id/size-profiles') profiles(@Ctx() c: TenantContext, @Id() id: string) { return this.s.sizeProfiles(c, id); }
  @Post(':id/size-profiles') createProfile(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(sizeProfileInput)) b: z.infer<typeof sizeProfileInput>) { return this.s.createSizeProfile(c, id, b); }
}

@Controller('size-profiles')
export class SizeProfilesController {
  constructor(private readonly s: CustomersService) {}
  @Get() list(@Ctx() c: TenantContext, @Query() q: { search?: string; garmentType?: string; page?: string; pageSize?: string }) { return this.s.listAllSizeProfiles(c, { ...q, page: Number(q.page), pageSize: Number(q.pageSize) }); }
  @Get(':id') get(@Ctx() c: TenantContext, @Id() id: string) { return this.s.getSizeProfile(c, id); }
  @Get(':id/history') history(@Ctx() c: TenantContext, @Id() id: string) { return this.s.getSizeProfile(c, id).then((p) => p.history); }
  @Patch(':id') update(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(sizeProfileUpdate)) b: z.infer<typeof sizeProfileUpdate>) { return this.s.updateSizeProfile(c, id, b); }
  @Post(':id/use') use(@Ctx() c: TenantContext, @Id() id: string) { return this.s.useSizeProfile(c, id); }
  @Delete(':id') remove(@Ctx() c: TenantContext, @Id() id: string) { return this.s.removeSizeProfile(c, id); }
}

@Module({
  controllers: [CustomersController, SizeProfilesController],
  providers: [CustomersService],
  exports: [CustomersService],
})
export class CustomersModule {}
