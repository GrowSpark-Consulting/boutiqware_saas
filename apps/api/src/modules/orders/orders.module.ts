import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  orderCreate, orderUpdate, orderCancel, lockPriceInput, draftInput, garmentInput, garmentUpdate, garmentImageInput, paymentInput, listQuery, z, patchOf } from '@bw/contracts';
import { Ctx, type TenantContext } from '../../common/context';
import { Zod } from '../../common/zod';
import { CustomersModule } from '../customers/customers.module';
import { OrdersService } from './orders.service';
import { PaymentsService } from './payments.service';
import { DraftsService } from './drafts.service';

const Id = (name = 'id') => Param(name, ParseUUIDPipe);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const orderFilters = z.object({
  search: z.string().trim().optional(),
  status: z.string().optional(),
  paymentStatus: z.enum(['all', 'pending', 'partial', 'paid']).optional(),
  timeFilter: z.enum(['all', 'week', 'month', '3m']).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  customerId: z.string().uuid().optional(),
});
const orderList = listQuery.merge(orderFilters);
const version = z.object({ pricingVersion: z.coerce.number().int().optional() });
const orderPatch = orderUpdate.merge(version);
const lockBody = lockPriceInput.extend({ reason: z.string().trim().max(300).optional().nullable() }).merge(version);
const unlockBody = z.object({ reason: z.string().trim().max(300).optional().nullable() }).merge(version);
const deliverBody = z.object({ force: z.boolean().optional() });
const garmentsBody = z.union([garmentInput, z.object({ garments: z.array(garmentInput).min(1) })]);
const calendarQuery = z.object({ from: isoDate, to: isoDate });
const statsQuery = z.object({ range: z.string().optional(), from: isoDate.optional(), to: isoDate.optional() });

@Controller('orders')
export class OrdersController {
  constructor(
    private readonly s: OrdersService,
    private readonly payments: PaymentsService,
  ) {}

  @Get() list(@Ctx() c: TenantContext, @Query(new Zod(orderList)) q: z.infer<typeof orderList>) { return this.s.list(c, q); }
  @Get('kpis') kpis(@Ctx() c: TenantContext, @Query(new Zod(orderFilters)) q: z.infer<typeof orderFilters>) { return this.s.kpis(c, q); }
  @Get('delivery-calendar') calendar(@Ctx() c: TenantContext, @Query(new Zod(calendarQuery)) q: z.infer<typeof calendarQuery>) { return this.s.deliveryCalendar(c, q.from, q.to); }
  @Get('availability') availability(@Ctx() c: TenantContext, @Query(new Zod(z.object({ date: isoDate }))) q: { date: string }) { return this.s.availability(c, q.date); }
  @Post() create(@Ctx() c: TenantContext, @Body(new Zod(orderCreate)) b: z.infer<typeof orderCreate>) { return this.s.create(c, b); }
  @Get(':id') get(@Ctx() c: TenantContext, @Id() id: string) { return this.s.get(c, id); }
  @Patch(':id') update(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(orderPatch)) b: z.infer<typeof orderPatch>) { return this.s.update(c, id, b); }
  @Delete(':id') remove(@Ctx() c: TenantContext, @Id() id: string) { return this.s.remove(c, id); }
  @Post(':id/cancel') cancel(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(orderCancel)) b: z.infer<typeof orderCancel>) { return this.s.cancel(c, id, b.reason); }
  @Post(':id/deliver') deliver(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(deliverBody)) b: z.infer<typeof deliverBody>) { return this.s.deliver(c, id, b.force); }
  @Post(':id/lock-price') lock(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(lockBody)) b: z.infer<typeof lockBody>) { return this.s.lockPrice(c, id, b); }
  @Post(':id/unlock-price') unlock(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(unlockBody)) b: z.infer<typeof unlockBody>) { return this.s.unlockPrice(c, id, b); }
  @Post(':id/garments') addGarments(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(garmentsBody)) b: z.infer<typeof garmentsBody>) {
    return this.s.addGarments(c, id, 'garments' in b ? b.garments : [b]);
  }
  @Get(':id/payments') listPayments(@Ctx() c: TenantContext, @Id() id: string) { return this.payments.listForOrder(c, id); }
  @Post(':id/payments') addPayment(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(paymentInput)) b: z.infer<typeof paymentInput>) { return this.payments.add(c, id, b); }
}

@Controller('garments')
export class GarmentsController {
  constructor(private readonly s: OrdersService) {}
  @Get(':id') get(@Ctx() c: TenantContext, @Id() id: string) { return this.s.getGarment(c, id); }
  @Patch(':id') update(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(garmentUpdate)) b: z.infer<typeof garmentUpdate>) { return this.s.updateGarment(c, id, b); }
  @Delete(':id') remove(@Ctx() c: TenantContext, @Id() id: string) { return this.s.removeGarment(c, id); }
  @Post(':id/images') addImage(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(garmentImageInput)) b: z.infer<typeof garmentImageInput>) { return this.s.addGarmentImage(c, id, b); }
  @Delete(':id/images/:imageId') removeImage(@Ctx() c: TenantContext, @Id() id: string, @Id('imageId') imageId: string) { return this.s.removeGarmentImage(c, id, imageId); }
}

@Controller('payments')
export class PaymentsController {
  constructor(private readonly s: PaymentsService) {}
  @Get('stats') stats(@Ctx() c: TenantContext, @Query(new Zod(statsQuery)) q: z.infer<typeof statsQuery>) { return this.s.stats(c, q); }
  @Get(':id') get(@Ctx() c: TenantContext, @Id() id: string) { return this.s.get(c, id); }
  @Patch(':id') update(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(patchOf(paymentInput))) b: Partial<z.infer<typeof paymentInput>>) { return this.s.update(c, id, b); }
  @Delete(':id') remove(@Ctx() c: TenantContext, @Id() id: string) { return this.s.remove(c, id); }
}

@Controller('drafts')
export class DraftsController {
  constructor(private readonly s: DraftsService) {}
  @Get() list(@Ctx() c: TenantContext, @Query(new Zod(listQuery)) q: z.infer<typeof listQuery>) { return this.s.list(c, q); }
  @Post() create(@Ctx() c: TenantContext, @Body(new Zod(draftInput)) b: z.infer<typeof draftInput>) { return this.s.create(c, b); }
  @Get(':id') get(@Ctx() c: TenantContext, @Id() id: string) { return this.s.get(c, id); }
  @Patch(':id') update(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(patchOf(draftInput))) b: Partial<z.infer<typeof draftInput>>) { return this.s.update(c, id, b); }
  @Delete(':id') remove(@Ctx() c: TenantContext, @Id() id: string) { return this.s.remove(c, id); }
  @Post(':id/duplicate') duplicate(@Ctx() c: TenantContext, @Id() id: string) { return this.s.duplicate(c, id); }
  @Post(':id/convert') convert(@Ctx() c: TenantContext, @Id() id: string) { return this.s.convert(c, id); }
}

@Module({
  imports: [CustomersModule],
  controllers: [OrdersController, GarmentsController, PaymentsController, DraftsController],
  providers: [OrdersService, PaymentsService, DraftsService],
  exports: [OrdersService, PaymentsService],
})
export class OrdersModule {}
