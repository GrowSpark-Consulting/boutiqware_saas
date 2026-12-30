import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { listQuery, personInput, personLeaveUpdate, personUpdate, z } from '@bw/contracts';
import { STAFF_TYPES } from '@bw/domain';
import { Ctx, type TenantContext } from '../../common/context';
import { Zod } from '../../common/zod';
import { PeopleService } from './people.service';

const peopleQuery = listQuery.extend({
  type: z.enum([...STAFF_TYPES, 'all']).optional().or(z.literal('').transform(() => undefined)),
  active: z.enum(['true', 'false', 'all']).optional().or(z.literal('').transform(() => undefined)),
});

@Controller('people')
export class PeopleController {
  constructor(private readonly svc: PeopleService) {}

  @Get()
  list(@Ctx() ctx: TenantContext, @Query(new Zod(peopleQuery)) q: z.infer<typeof peopleQuery>) {
    return this.svc.list(ctx, q);
  }

  @Get('options')
  options(@Ctx() ctx: TenantContext, @Query('type') type?: string) {
    return this.svc.options(ctx, type && (STAFF_TYPES as readonly string[]).includes(type) ? type : undefined);
  }

  @Get('stats')
  stats(@Ctx() ctx: TenantContext) {
    return this.svc.stats(ctx);
  }

  @Get(':id')
  get(@Ctx() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.get(ctx, id);
  }

  @Get(':id/performance')
  performance(@Ctx() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.performance(ctx, id);
  }

  @Post()
  create(@Ctx() ctx: TenantContext, @Body(new Zod(personInput)) body: z.infer<typeof personInput>) {
    return this.svc.create(ctx, body);
  }

  @Patch(':id')
  update(@Ctx() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(personUpdate)) body: z.infer<typeof personUpdate>) {
    return this.svc.update(ctx, id, body);
  }

  @Patch(':id/leave')
  leave(@Ctx() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(personLeaveUpdate)) body: z.infer<typeof personLeaveUpdate>) {
    return this.svc.updateLeave(ctx, id, body);
  }

  @Delete(':id')
  remove(@Ctx() ctx: TenantContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.remove(ctx, id);
  }
}

@Module({ controllers: [PeopleController], providers: [PeopleService], exports: [PeopleService] })
export class PeopleModule {}
