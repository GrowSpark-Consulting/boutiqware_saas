import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import {
  accountUpdate, branchInput, onboardingBranch, onboardingOrganization, onboardingSeed, onboardingStaff, orgSettingsUpdate, z, patchOf } from '@bw/contracts';
import { AllowNoOrg, Ctx, SessionUser, type TenantContext } from '../../common/context';
import { Zod } from '../../common/zod';
import { auth } from '../../common/auth';
import { AppError } from '../../common/errors';
import { PeopleModule } from '../people/people.module';
import { IdentityService } from './identity.service';

type User = { id: string; name: string; email: string };

@Controller()
export class IdentityController {
  constructor(private readonly svc: IdentityService) {}

  @Get('me')
  @AllowNoOrg()
  me(@SessionUser() user: User, @Req() req: Request & { ctx?: TenantContext; isSuperAdmin?: boolean }) {
    return this.svc.me({ id: user.id, name: user.name, email: user.email }, !!req.isSuperAdmin, req.ctx);
  }

  @Post('onboarding/organization')
  @AllowNoOrg()
  createOrg(@SessionUser() user: User, @Body(new Zod(onboardingOrganization)) body: z.infer<typeof onboardingOrganization>) {
    return this.svc.createOrganization(user, body);
  }

  @Post('onboarding/branch')
  branch(@Ctx() ctx: TenantContext, @Body(new Zod(onboardingBranch)) body: z.infer<typeof onboardingBranch>) {
    return this.svc.createFirstBranch(ctx, body);
  }

  @Post('onboarding/seed')
  seed(@Ctx() ctx: TenantContext, @Body(new Zod(onboardingSeed)) body: z.infer<typeof onboardingSeed>) {
    return this.svc.seed(ctx, body);
  }

  @Post('onboarding/staff')
  staff(@Ctx() ctx: TenantContext, @Body(new Zod(onboardingStaff)) body: z.infer<typeof onboardingStaff>) {
    return this.svc.addStaff(ctx, body);
  }

  @Post('onboarding/complete')
  complete(@Ctx() ctx: TenantContext) {
    return this.svc.complete(ctx);
  }

  @Get('org/settings')
  async settings(@SessionUser() user: User, @Ctx() ctx: TenantContext) {
    const me = await this.svc.me(user, ctx.isSuperAdmin, ctx);
    return { organization: me.organization, settings: me.settings };
  }

  @Patch('org/settings')
  updateSettings(@Ctx() ctx: TenantContext, @Body(new Zod(orgSettingsUpdate)) body: z.infer<typeof orgSettingsUpdate>) {
    return this.svc.updateSettings(ctx, body);
  }

  @Get('branches')
  branches(@Ctx() ctx: TenantContext) {
    return this.svc.listBranches(ctx);
  }

  @Post('branches')
  createBranch(@Ctx() ctx: TenantContext, @Body(new Zod(branchInput)) body: z.infer<typeof branchInput>) {
    return this.svc.createBranch(ctx, body);
  }

  @Patch('branches/:id')
  updateBranch(
    @Ctx() ctx: TenantContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new Zod(patchOf(branchInput).extend({ isActive: z.boolean().optional() }))) body: Partial<z.infer<typeof branchInput>> & { isActive?: boolean },
  ) {
    return this.svc.updateBranch(ctx, id, body);
  }

  @Patch('account')
  async account(@Ctx() ctx: TenantContext, @Req() req: Request, @Body(new Zod(accountUpdate)) body: z.infer<typeof accountUpdate>) {
    if (body.newPassword) {
      if (!body.currentPassword) throw new AppError('CURRENT_PASSWORD_REQUIRED', 'Enter your current password.', 400);
      try {
        await auth.api.changePassword({
          headers: fromNodeHeaders(req.headers),
          body: { currentPassword: body.currentPassword, newPassword: body.newPassword, revokeOtherSessions: true },
        });
      } catch {
        throw new AppError('INVALID_PASSWORD', 'Current password is incorrect.', 400);
      }
    }
    return this.svc.updateAccount(ctx, body);
  }
}

@Module({ imports: [PeopleModule], controllers: [IdentityController], providers: [IdentityService] })
export class IdentityModule {}
