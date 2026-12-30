import { Controller, Get, Module, Query } from '@nestjs/common';
import { Ctx, type TenantContext } from '../../common/context';
import { DashboardService } from './dashboard.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Q = Record<string, any>;

/** ?range=today|week|month|year or ?from=YYYY-MM-DD&to=YYYY-MM-DD (live dashboard periods). */
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly s: DashboardService) {}

  @Get('summary') summary(@Ctx() c: TenantContext, @Query() q: Q) { return this.s.summary(c, q); }
  @Get('revenue-trend') revenueTrend(@Ctx() c: TenantContext, @Query() q: Q) { return this.s.revenueTrend(c, q); }
  @Get('recent-orders') recentOrders(@Ctx() c: TenantContext, @Query() q: Q) { return this.s.recentOrders(c, q); }
  @Get('delivery-pipeline') deliveryPipeline(@Ctx() c: TenantContext, @Query() q: Q) { return this.s.deliveryPipeline(c, q); }
  @Get('worker-summary') workerSummary(@Ctx() c: TenantContext, @Query() q: Q) { return this.s.workerSummary(c, q); }
  @Get('ready-to-deliver') readyToDeliver(@Ctx() c: TenantContext, @Query() q: Q) { return this.s.readyToDeliver(c, q); }
}

@Module({ controllers: [DashboardController], providers: [DashboardService] })
export class DashboardModule {}
