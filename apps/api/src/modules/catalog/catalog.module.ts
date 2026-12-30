import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  categoryInput, itemInput, fabricInput, inventoryItemInput, inventoryMovementInput, sizeFieldInput, sizeTemplateInput,
  stageDefInput, workflowTemplateInput, z, patchOf } from '@bw/contracts';
import { Ctx, type TenantContext } from '../../common/context';
import { Zod } from '../../common/zod';
import { CatalogService } from './catalog.service';

const Id = () => Param('id', ParseUUIDPipe);
const catalogQuery = z.object({
  search: z.string().trim().max(100).optional(),
  active: z.enum(['true', 'false', 'all']).optional(),
  categoryId: z.string().uuid().optional().or(z.literal('').transform(() => undefined)),
  stock: z.enum(['low', 'out']).optional().or(z.literal('').transform(() => undefined)),
});
const Q = () => Query(new Zod(catalogQuery));
type Q = z.infer<typeof catalogQuery>;
const itemPatch = z.object({
  categoryId: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().max(500).optional().nullable(),
  priceMinPaise: z.coerce.number().int().min(0).optional(),
  priceMaxPaise: z.coerce.number().int().min(0).optional(),
  imageKey: z.string().max(500).optional().nullable(),
  isActive: z.boolean().optional(),
});

@Controller('categories')
export class CategoriesController {
  constructor(private readonly s: CatalogService) {}
  @Get() list(@Ctx() c: TenantContext, @Q() q: Q) { return this.s.listCategories(c, q); }
  @Get(':id') get(@Ctx() c: TenantContext, @Id() id: string) { return this.s.getCategory(c, id); }
  @Post() create(@Ctx() c: TenantContext, @Body(new Zod(categoryInput)) b: z.infer<typeof categoryInput>) { return this.s.createCategory(c, b); }
  @Patch(':id/toggle') toggle(@Ctx() c: TenantContext, @Id() id: string) { return this.s.toggleCategory(c, id); }
  @Patch(':id') update(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(patchOf(categoryInput))) b: Partial<z.infer<typeof categoryInput>>) { return this.s.updateCategory(c, id, b); }
  @Delete(':id') remove(@Ctx() c: TenantContext, @Id() id: string) { return this.s.deleteCategory(c, id); }
}

@Controller('items')
export class ItemsController {
  constructor(private readonly s: CatalogService) {}
  @Get() list(@Ctx() c: TenantContext, @Q() q: Q) { return this.s.listItems(c, q); }
  @Get(':id') get(@Ctx() c: TenantContext, @Id() id: string) { return this.s.getItem(c, id); }
  @Post() create(@Ctx() c: TenantContext, @Body(new Zod(itemInput)) b: z.infer<typeof itemInput>) { return this.s.createItem(c, b); }
  @Patch(':id/toggle') toggle(@Ctx() c: TenantContext, @Id() id: string) { return this.s.toggleItem(c, id); }
  @Patch(':id') update(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(itemPatch)) b: z.infer<typeof itemPatch>) { return this.s.updateItem(c, id, b); }
  @Delete(':id') remove(@Ctx() c: TenantContext, @Id() id: string) { return this.s.deleteItem(c, id); }
}

@Controller('fabrics')
export class FabricsController {
  constructor(private readonly s: CatalogService) {}
  @Get() list(@Ctx() c: TenantContext, @Q() q: Q) { return this.s.listFabrics(c, q); }
  @Get(':id') get(@Ctx() c: TenantContext, @Id() id: string) { return this.s.getFabric(c, id); }
  @Post() create(@Ctx() c: TenantContext, @Body(new Zod(fabricInput)) b: z.infer<typeof fabricInput>) { return this.s.createFabric(c, b); }
  @Patch(':id/toggle') toggle(@Ctx() c: TenantContext, @Id() id: string) { return this.s.toggleFabric(c, id); }
  @Patch(':id') update(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(patchOf(fabricInput))) b: Partial<z.infer<typeof fabricInput>>) { return this.s.updateFabric(c, id, b); }
  @Delete(':id') remove(@Ctx() c: TenantContext, @Id() id: string) { return this.s.deleteFabric(c, id); }
}

@Controller('inventory')
export class InventoryController {
  constructor(private readonly s: CatalogService) {}
  @Get() list(@Ctx() c: TenantContext, @Q() q: Q) { return this.s.listInventory(c, q); }
  @Get('movements') movements(@Ctx() c: TenantContext) { return this.s.listMovements(c); }
  @Get(':id') get(@Ctx() c: TenantContext, @Id() id: string) { return this.s.getInventory(c, id); }
  @Post() create(@Ctx() c: TenantContext, @Body(new Zod(inventoryItemInput)) b: z.infer<typeof inventoryItemInput>) { return this.s.createInventory(c, b); }
  @Post(':id/movements') move(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(inventoryMovementInput)) b: z.infer<typeof inventoryMovementInput>) { return this.s.addMovement(c, id, b); }
  @Patch(':id/toggle') toggle(@Ctx() c: TenantContext, @Id() id: string) { return this.s.toggleInventory(c, id); }
  @Patch(':id') update(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(patchOf(inventoryItemInput))) b: Partial<z.infer<typeof inventoryItemInput>>) { return this.s.updateInventory(c, id, b); }
  @Delete(':id') remove(@Ctx() c: TenantContext, @Id() id: string) { return this.s.deleteInventory(c, id); }
}

@Controller('size-fields')
export class SizeFieldsController {
  constructor(private readonly s: CatalogService) {}
  @Get() list(@Ctx() c: TenantContext) { return this.s.listSizeFields(c); }
  @Post() create(@Ctx() c: TenantContext, @Body(new Zod(sizeFieldInput)) b: z.infer<typeof sizeFieldInput>) { return this.s.createSizeField(c, b); }
  @Patch(':id/toggle') toggle(@Ctx() c: TenantContext, @Id() id: string) { return this.s.toggleSizeField(c, id); }
  @Patch(':id') update(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(patchOf(sizeFieldInput))) b: Partial<z.infer<typeof sizeFieldInput>>) { return this.s.updateSizeField(c, id, b); }
  @Delete(':id') remove(@Ctx() c: TenantContext, @Id() id: string) { return this.s.deleteSizeField(c, id); }
}

@Controller('size-templates')
export class SizeTemplatesController {
  constructor(private readonly s: CatalogService) {}
  @Get() list(@Ctx() c: TenantContext, @Q() q: Q) { return this.s.listSizeTemplates(c, q); }
  @Get(':id') get(@Ctx() c: TenantContext, @Id() id: string) { return this.s.getSizeTemplate(c, id); }
  @Post() create(@Ctx() c: TenantContext, @Body(new Zod(sizeTemplateInput)) b: z.infer<typeof sizeTemplateInput>) { return this.s.saveSizeTemplate(c, null, b); }
  @Patch(':id/toggle') toggle(@Ctx() c: TenantContext, @Id() id: string) { return this.s.toggleSizeTemplate(c, id); }
  @Patch(':id') update(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(patchOf(sizeTemplateInput))) b: Partial<z.infer<typeof sizeTemplateInput>>) { return this.s.saveSizeTemplate(c, id, b); }
  @Delete(':id') remove(@Ctx() c: TenantContext, @Id() id: string) { return this.s.deleteSizeTemplate(c, id); }
}

const templatePatch = patchOf(workflowTemplateInput).extend({ isDefault: z.boolean().optional() });

@Controller('workflow')
export class WorkflowController {
  constructor(private readonly s: CatalogService) {}
  @Get('stage-defs') defs(@Ctx() c: TenantContext) { return this.s.listStageDefs(c); }
  @Post('stage-defs') createDef(@Ctx() c: TenantContext, @Body(new Zod(stageDefInput)) b: z.infer<typeof stageDefInput>) { return this.s.createStageDef(c, b); }
  @Patch('stage-defs/:id') updateDef(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(patchOf(stageDefInput))) b: Partial<z.infer<typeof stageDefInput>>) { return this.s.updateStageDef(c, id, b); }
  @Get('templates') templates(@Ctx() c: TenantContext) { return this.s.listWorkflowTemplates(c); }
  @Post('templates') createTpl(@Ctx() c: TenantContext, @Body(new Zod(templatePatch)) b: z.infer<typeof templatePatch>) { return this.s.saveWorkflowTemplate(c, null, b); }
  @Patch('templates/:id') updateTpl(@Ctx() c: TenantContext, @Id() id: string, @Body(new Zod(templatePatch)) b: z.infer<typeof templatePatch>) { return this.s.saveWorkflowTemplate(c, id, b); }
  @Delete('templates/:id') deleteTpl(@Ctx() c: TenantContext, @Id() id: string) { return this.s.deleteWorkflowTemplate(c, id); }
}

@Module({
  controllers: [CategoriesController, ItemsController, FabricsController, InventoryController, SizeFieldsController, SizeTemplatesController, WorkflowController],
  providers: [CatalogService],
  exports: [CatalogService],
})
export class CatalogModule {}
