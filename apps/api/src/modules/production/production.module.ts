import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { assignmentsInput, completeStageInput, publicScanInput, listQuery, vendorInput, outsourcingInput, sourcingInput, SOURCING_STATUSES, z, patchOf } from '@bw/contracts';
import { Ctx, Public, type TenantContext } from '../../common/context';
import { Zod } from '../../common/zod';
import { StorageService } from '../../common/storage.service';
import { renderJobCardPdf } from '../../pdf/job-card';
import { ProductionService } from './production.service';
import { OutsourcingService } from './outsourcing.service';
import { renderSourcingPdf } from '../../pdf/sourcing';

const capacityQuery = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-31'),
  hoursPerStage: z.coerce.number().min(0.25).max(24).default(2),
});

const jobList = listQuery.extend({
  tab: z.enum(['unassigned', 'assigned', 'completed', 'open', 'all']).default('unassigned'),
  department: z.string().optional(),
  stage: z.string().trim().max(60).optional(),
  due: z.enum(['overdue', 'today', 'tomorrow']).optional(),
  priority: z.enum(['high', 'normal']).optional(),
  personId: z.string().uuid().optional(),
});
const clientIp = (req: Request) => req.ip ?? req.socket.remoteAddress ?? 'unknown';

@Controller('jobs')
export class JobsController {
  constructor(
    private readonly s: ProductionService,
    private readonly storage: StorageService,
  ) {}

  @Get() list(@Ctx() c: TenantContext, @Query(new Zod(jobList)) q: z.infer<typeof jobList>) { return this.s.list(c, q); }

  @Get(':id/card.pdf')
  async pdf(@Ctx() c: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const card = await this.s.card(c, id);
    const logo = await this.storage.downloadUrl(card.shop?.logoUrl ?? null).catch(() => null);
    const buf = await renderJobCardPdf(card, logo);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="JobCard_${card.code}.pdf"`);
    res.send(buf);
  }

  /** By work ID (14122026-0001.01) or job id. */
  @Get(':code') card(@Ctx() c: TenantContext, @Param('code') code: string) { return this.s.card(c, code); }

  @Put(':id/assignments')
  assign(@Ctx() c: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(assignmentsInput)) b: z.infer<typeof assignmentsInput>) {
    return this.s.assign(c, id, b.assignments);
  }

  @Post(':id/complete-stage')
  complete(@Ctx() c: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(completeStageInput)) b: z.infer<typeof completeStageInput>) {
    return this.s.completeFromPortal(c, id, b.expectedStage);
  }
}

@Controller('production')
export class ProductionController {
  constructor(private readonly s: ProductionService) {}
  @Get('desk') desk(@Ctx() c: TenantContext) { return this.s.desk(c); }
  @Get('workload') workload(@Ctx() c: TenantContext) { return this.s.workload(c); }
  @Get('capacity') capacity(@Ctx() c: TenantContext, @Query(new Zod(capacityQuery)) q: z.infer<typeof capacityQuery>) { return this.s.capacity(c, q); }
}

/** Public QR scan page API. No session: the shop is found from the job's random token. */
@Controller('public/qr')
export class PublicQrController {
  constructor(private readonly s: ProductionService) {}

  @Public()
  @Get(':token')
  get(@Param('token') token: string, @Req() req: Request) { return this.s.publicCard(token, clientIp(req)); }

  @Public()
  @Post(':token/scan')
  scan(@Param('token') token: string, @Req() req: Request, @Body(new Zod(publicScanInput)) b: z.infer<typeof publicScanInput>) {
    return this.s.publicScan(token, clientIp(req), b);
  }
}

const Id = () => Param('id', ParseUUIDPipe);
const outsourcingList = listQuery.extend({ status: z.string().optional(), vendorId: z.string().uuid().optional() });
const sourcingFilters = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.enum(SOURCING_STATUSES).optional().or(z.literal('').transform(() => undefined)),
  priority: z.enum(['low', 'medium', 'high']).optional().or(z.literal('').transform(() => undefined)),
  type: z.enum(['fabrics', 'trims', 'accessories', 'embroidery']).optional().or(z.literal('').transform(() => undefined)),
  due: z.enum(['overdue', 'urgent', 'soon']).optional().or(z.literal('').transform(() => undefined)),
});
const sourcingList = sourcingFilters.extend({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20) });

@Controller('vendors')
export class VendorsController {
  constructor(private readonly s: OutsourcingService) {}
  @Get() list(@Ctx() c: TenantContext, @Query('search') search?: string, @Query('active') active?: string) { return this.s.listVendors(c, { search, active }); }
  @Post() create(@Ctx() c: TenantContext, @Body(new Zod(vendorInput)) b: z.infer<typeof vendorInput>) { return this.s.createVendor(c, b); }
  @Patch(':id') update(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(patchOf(vendorInput))) b: Partial<z.infer<typeof vendorInput>>) { return this.s.updateVendor(c, id, b); }
  @Delete(':id') remove(@Ctx() c: TenantContext, @Id() id: string) { return this.s.removeVendor(c, id); }
}

@Controller('outsourcing')
export class OutsourcingController {
  constructor(private readonly s: OutsourcingService) {}
  @Get() list(@Ctx() c: TenantContext, @Query(new Zod(outsourcingList)) q: z.infer<typeof outsourcingList>) { return this.s.listOutsourcing(c, q); }
  @Post() create(@Ctx() c: TenantContext, @Body(new Zod(outsourcingInput)) b: z.infer<typeof outsourcingInput>) { return this.s.createOutsourcing(c, b); }
  @Patch(':id') update(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(patchOf(outsourcingInput))) b: Partial<z.infer<typeof outsourcingInput>>) { return this.s.updateOutsourcing(c, id, b); }
  @Delete(':id') remove(@Ctx() c: TenantContext, @Id() id: string) { return this.s.removeOutsourcing(c, id); }
}

@Controller('sourcing')
export class SourcingController {
  constructor(private readonly s: OutsourcingService) {}
  @Get() list(@Ctx() c: TenantContext, @Query(new Zod(sourcingList)) q: z.infer<typeof sourcingList>) { return this.s.listSourcing(c, q); }
  @Get('export.pdf')
  async pdf(@Ctx() c: TenantContext, @Query(new Zod(sourcingFilters)) q: z.infer<typeof sourcingFilters>, @Res() res: Response) {
    const [data, shop] = await Promise.all([this.s.exportSourcing(c, q), this.s.shopName(c)]);
    const buf = await renderSourcingPdf(shop, data);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="Sourcing_${new Date().toISOString().slice(0, 10)}.pdf"`);
    res.send(buf);
  }
  @Post() create(@Ctx() c: TenantContext, @Body(new Zod(sourcingInput)) b: z.infer<typeof sourcingInput>) { return this.s.createSourcing(c, b); }
  @Patch(':id') update(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(patchOf(sourcingInput))) b: Partial<z.infer<typeof sourcingInput>>) { return this.s.updateSourcing(c, id, b); }
  @Delete(':id') remove(@Ctx() c: TenantContext, @Id() id: string) { return this.s.removeSourcing(c, id); }
}

@Module({
  controllers: [JobsController, ProductionController, PublicQrController, VendorsController, OutsourcingController, SourcingController],
  providers: [ProductionService, OutsourcingService],
  exports: [ProductionService],
})
export class ProductionModule {}
