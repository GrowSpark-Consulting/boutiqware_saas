import { Body, Controller, Delete, Get, Headers, HttpCode, Module, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { uploadUrlInput, whatsappTemplateUpdate, subscriptionCreate, adminOrgUpdate, adminOrgProfileUpdate, adminOrderStatusUpdate, adminOrgsQuery, adminOrgOrdersQuery, z } from '@bw/contracts';
import { Ctx, Public, SuperAdminOnly, type TenantContext } from '../../common/context';
import { Zod } from '../../common/zod';
import { PlatformService } from './platform.service';
import { AdminService } from './admin.service';

const Id = () => Param('id', ParseUUIDPipe);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Q = Record<string, any>;

const opt = <T extends z.ZodType>(t: T) => t.optional().or(z.literal('').transform(() => undefined));
const ymd = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((v) => { const d = new Date(`${v}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v; }, 'Not a real date');
/** Activity log filters: plain identifiers only, real dates, bounded paging. */
const auditQuery = z
  .object({
    entityType: opt(z.string().regex(/^[a-z_]{1,40}$|^all$/, 'Unknown record type')),
    entityId: opt(z.string().trim().max(100)),
    action: opt(z.string().regex(/^[A-Z_]{1,40}$|^all$/, 'Unknown action')),
    userId: opt(z.string().trim().max(100)),
    search: opt(z.string().trim().max(100)),
    from: opt(ymd),
    to: opt(ymd),
    page: opt(z.coerce.number().int().min(1).max(100000)),
    pageSize: opt(z.coerce.number().int().min(1).max(200)),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: 'The start date is after the end date.', path: ['from'] });

/** Notification list filters: read state, type, search, bounded paging. */
const notifQuery = z.object({
  status: opt(z.enum(['all', 'unread', 'read'])),
  type: opt(z.string().regex(/^[a-z][a-z-]{0,39}$/, 'Unknown type')),
  search: opt(z.string().trim().max(100)),
  page: opt(z.coerce.number().int().min(1).max(100000)),
  pageSize: opt(z.coerce.number().int().min(1).max(100)),
});
const notifBulk = z.object({ ids: z.array(z.string().uuid()).min(1).max(100), action: z.enum(['read', 'delete']) });

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly s: PlatformService) {}

  @Get() list(@Ctx() c: TenantContext, @Query(new Zod(notifQuery)) q: z.infer<typeof notifQuery>) { return this.s.listNotifications(c, q); }
  @Get('unread-count') unread(@Ctx() c: TenantContext) { return this.s.unreadCount(c); }
  @Patch('read-all') readAll(@Ctx() c: TenantContext) { return this.s.markAllRead(c); }
  @Post('bulk') @HttpCode(200) bulk(@Ctx() c: TenantContext, @Body(new Zod(notifBulk)) b: z.infer<typeof notifBulk>) { return this.s.bulkNotifications(c, b); }
  @Patch(':id/read') read(@Ctx() c: TenantContext, @Id() id: string) { return this.s.markRead(c, id); }
  @Delete(':id') remove(@Ctx() c: TenantContext, @Id() id: string) { return this.s.deleteNotification(c, id); }
}

@Controller('audit-logs')
export class AuditLogsController {
  constructor(private readonly s: PlatformService) {}

  @Get() list(@Ctx() c: TenantContext, @Query(new Zod(auditQuery)) q: z.infer<typeof auditQuery>) { return this.s.auditLogs(c, q); }
}

@Controller('files')
export class FilesController {
  constructor(private readonly s: PlatformService) {}

  @Post('upload-url') uploadUrl(@Ctx() c: TenantContext, @Body(new Zod(uploadUrlInput)) b: z.infer<typeof uploadUrlInput>) { return this.s.uploadUrl(c, b); }
  @Get('url') url(@Ctx() c: TenantContext, @Query('key') key: string) { return this.s.downloadUrl(c, key); }

  /** Local storage only (no R2): signed, so no session is needed; raw body is set up in main.ts. */
  @Public() @Put('local-upload') localUpload(@Query() q: Q, @Req() req: Request) { return this.s.localUpload(q, req.body); }

  @Public()
  @Get('local')
  async local(@Query() q: Q, @Res() res: Response) {
    const f = await this.s.localDownload(q);
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(f.bytes);
  }
}

@Controller('whatsapp')
export class WhatsappController {
  constructor(private readonly s: PlatformService) {}

  @Get('templates') templates(@Ctx() c: TenantContext) { return this.s.whatsappTemplates(c); }
  @Patch('templates/:key') update(@Ctx() c: TenantContext, @Param('key') key: string, @Body(new Zod(whatsappTemplateUpdate)) b: z.infer<typeof whatsappTemplateUpdate>) {
    return this.s.updateWhatsappTemplate(c, key, b);
  }
  @Get('messages') messages(@Ctx() c: TenantContext, @Query() q: Q) { return this.s.whatsappMessages(c, q); }
}

/** Public price list (no session), read by the marketing pricing page. */
@Controller('plans')
export class PlansController {
  constructor(private readonly s: PlatformService) {}

  @Public() @Get() list(@Req() req: Request) { return this.s.publicPlans(req.ip ?? req.socket.remoteAddress ?? 'unknown'); }
}

@Controller('billing')
export class SubscriptionController {
  constructor(private readonly s: PlatformService) {}

  @Get('subscription') get(@Ctx() c: TenantContext) { return this.s.subscription(c); }
  @Post('subscription') create(@Ctx() c: TenantContext, @Body(new Zod(subscriptionCreate)) b: z.infer<typeof subscriptionCreate>) { return this.s.createSubscription(c, b.plan); }
}

@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly s: PlatformService) {}

  @Public() @Post('razorpay') @HttpCode(200)
  razorpay(@Req() req: Request, @Headers('x-razorpay-signature') sig?: string) { return this.s.razorpayWebhook(req.body, sig); }
}

@Controller('admin')
export class AdminController {
  constructor(private readonly s: AdminService) {}

  private staff(req: Request) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const u = (req as any).user as { id: string; name: string; email: string };
    return { id: u.id, name: u.name, email: u.email, ip: req.ip, userAgent: req.headers['user-agent'] };
  }

  @SuperAdminOnly() @Get('orgs') list(@Query(new Zod(adminOrgsQuery)) q: z.infer<typeof adminOrgsQuery>) { return this.s.listOrgs(q); }
  @SuperAdminOnly() @Get('orgs/:id') get(@Id() id: string) { return this.s.getOrg(id); }
  @SuperAdminOnly() @Patch('orgs/:id') update(@Req() req: Request, @Id() id: string, @Body(new Zod(adminOrgUpdate)) b: z.infer<typeof adminOrgUpdate>) { return this.s.updateOrg(this.staff(req), id, b); }
  @SuperAdminOnly() @Patch('orgs/:id/profile') updateProfile(@Req() req: Request, @Id() id: string, @Body(new Zod(adminOrgProfileUpdate)) b: z.infer<typeof adminOrgProfileUpdate>) { return this.s.updateOrgProfile(this.staff(req), id, b); }
  @SuperAdminOnly() @Get('orgs/:id/orders') listOrders(@Id() id: string, @Query(new Zod(adminOrgOrdersQuery)) q: z.infer<typeof adminOrgOrdersQuery>) { return this.s.listOrgOrders(id, q); }
  @SuperAdminOnly() @Patch('orgs/:id/orders/:orderId/status') updateOrderStatus(@Req() req: Request, @Id() id: string, @Param('orderId', ParseUUIDPipe) orderId: string, @Body(new Zod(adminOrderStatusUpdate)) b: z.infer<typeof adminOrderStatusUpdate>) { return this.s.updateOrderStatus(this.staff(req), id, orderId, b); }
  @SuperAdminOnly() @Post('orgs/:id/impersonate') impersonate(@Req() req: Request, @Id() id: string) { return this.s.impersonate(this.staff(req), id); }
}

@Module({
  controllers: [PlansController, NotificationsController, AuditLogsController, FilesController, WhatsappController, SubscriptionController, WebhooksController, AdminController],
  providers: [PlatformService, AdminService],
  exports: [PlatformService],
})
export class PlatformModule {}
