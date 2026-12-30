import { Controller, Get, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { CommonModule } from './common/common.module';
import { AuthGuard } from './common/auth.guard';
import { Public } from './common/context';
import { IdentityModule } from './modules/identity/identity.module';
import { PeopleModule } from './modules/people/people.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { CustomersModule } from './modules/customers/customers.module';
import { OrdersModule } from './modules/orders/orders.module';
import { ProductionModule } from './modules/production/production.module';
import { BillingModule } from './modules/billing/billing.module';
import { FinanceModule } from './modules/finance/finance.module';
import { HrModule } from './modules/hr/hr.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { PlatformModule } from './modules/platform/platform.module';

@Controller('health')
class HealthController {
  @Get()
  @Public()
  health() {
    return { ok: true, time: new Date().toISOString() };
  }
}

@Module({
  imports: [CommonModule, IdentityModule, PeopleModule, CatalogModule, CustomersModule, OrdersModule, ProductionModule, BillingModule, FinanceModule, HrModule, DashboardModule, PlatformModule],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }],
})
export class AppModule {}
