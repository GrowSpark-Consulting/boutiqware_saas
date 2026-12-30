import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { invoiceCreate, invoiceUpdate, invoiceCancel, paymentInput, listQuery, isoDate, z } from '@bw/contracts';
import { INVOICE_STATUSES } from '@bw/domain';
import { Ctx, Public, type TenantContext } from '../../common/context';
import { Zod } from '../../common/zod';
import { OrdersModule } from '../orders/orders.module';
import { renderInvoicePdf } from '../../pdf/invoice';
import { BillingService } from './billing.service';

const Id = () => Param('id', ParseUUIDPipe);
/** Query values: absent or '' both mean "no filter". */
const opt = <T extends z.ZodTypeAny>(t: T) => t.optional().or(z.literal('').transform(() => undefined));
const invoiceList = listQuery.extend({
  status: opt(z.enum([...INVOICE_STATUSES, 'all'])),
  paymentStatus: opt(z.enum(['all', 'paid', 'partial', 'pending', 'overdue'])),
  from: opt(isoDate),
  to: opt(isoDate),
});
const billableQuery = listQuery.extend({ scope: opt(z.enum(['ready', 'all'])) });

type DiscountFields = { discountType: string; discountValue: number };
const pctRule = (b: DiscountFields) => b.discountType !== 'percentage' || b.discountValue <= 100;
const flatRule = (b: DiscountFields) => b.discountType !== 'flat' || Number.isInteger(b.discountValue);
const pctMsg = { message: 'A percentage discount cannot be more than 100.', path: ['discountValue'] };
const flatMsg = { message: 'A flat discount is in paise and must be a whole number.', path: ['discountValue'] };
const createBody = invoiceCreate.omit({ orderId: true }).refine(pctRule, pctMsg).refine(flatRule, flatMsg);
const previewQuery = z
  .object({
    discountType: z.enum(['none', 'flat', 'percentage']).default('none'),
    discountValue: z.coerce.number().min(0).max(1e11).default(0),
    taxPercent: opt(z.coerce.number().min(0).max(100)),
  })
  .refine(pctRule, pctMsg)
  .refine(flatRule, flatMsg);
const clientIp = (req: Request) => req.ip ?? req.socket.remoteAddress ?? 'unknown';

@Controller('invoices')
export class InvoicesController {
  constructor(private readonly s: BillingService) {}
  @Get() list(@Ctx() c: TenantContext, @Query(new Zod(invoiceList)) q: z.infer<typeof invoiceList>) { return this.s.list(c, q); }
  @Get('stats') stats(@Ctx() c: TenantContext) { return this.s.stats(c); }
  @Get('billable') billable(@Ctx() c: TenantContext, @Query(new Zod(billableQuery)) q: z.infer<typeof billableQuery>) { return this.s.billable(c, q); }
  @Get(':id') get(@Ctx() c: TenantContext, @Id() id: string) { return this.s.get(c, id); }
  @Patch(':id') update(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(invoiceUpdate)) b: z.infer<typeof invoiceUpdate>) { return this.s.update(c, id, b); }
  @Post(':id/payments') collect(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(paymentInput)) b: z.infer<typeof paymentInput>) { return this.s.collect(c, id, b); }
  @Post(':id/cancel') cancel(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(invoiceCancel)) b: z.infer<typeof invoiceCancel>) { return this.s.cancel(c, id, b.reason); }
  @Get(':id/pdf')
  async pdf(@Ctx() c: TenantContext, @Id() id: string, @Res() res: Response) {
    const data = await this.s.pdfData(c, id);
    const buf = await renderInvoicePdf(data);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${data.inv.number}.pdf"`);
    res.send(buf);
  }
}

/** POST /orders/:id/invoice (spec). */
@Controller('orders')
export class OrderInvoiceController {
  constructor(private readonly s: BillingService) {}
  @Get(':id/invoice-preview') preview(@Ctx() c: TenantContext, @Id() id: string, @Query(new Zod(previewQuery)) q: z.infer<typeof previewQuery>) { return this.s.preview(c, id, q); }
  @Post(':id/invoice') create(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(createBody)) b: z.infer<typeof createBody>) { return this.s.createForOrder(c, id, b); }
}

@Controller('public')
export class PublicBillingController {
  constructor(private readonly s: BillingService) {}
  @Public() @Get('invoice/:token') invoice(@Param('token') t: string, @Req() req: Request) { return this.s.publicInvoice(t, clientIp(req)); }
  @Public() @Get('order-card/:token') orderCard(@Param('token') t: string, @Req() req: Request) { return this.s.publicOrderCard(t, clientIp(req)); }
}

@Module({
  imports: [OrdersModule],
  controllers: [InvoicesController, OrderInvoiceController, PublicBillingController],
  providers: [BillingService],
})
export class BillingModule {}
