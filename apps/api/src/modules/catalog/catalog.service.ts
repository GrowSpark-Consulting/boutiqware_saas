import { Injectable } from '@nestjs/common';
import {
  and, asc, desc, eq, ilike, inArray, sql,
  categories, items, fabrics, inventoryItems, inventoryMovements, sizeFields, sizeTemplates, sizeTemplateFields,
  workflowStageDefs, workflowTemplates, workflowTemplateStages, type Tx,
} from '@bw/db';
import { mapStageToOrderStatus, normalizeStageKey } from '@bw/domain';
import type {
  categoryInput, itemInput, fabricInput, inventoryItemInput, inventoryMovementInput, sizeFieldInput, sizeTemplateInput,
  stageDefInput, workflowTemplateInput, z,
} from '@bw/contracts';
import { DbService } from '../../common/db.service';
import { StorageService } from '../../common/storage.service';
import type { TenantContext } from '../../common/context';
import { AppError, conflict, notFound } from '../../common/errors';
import { audit, camelRow, likeTerm } from '../../common/helpers';

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyTable = any;

export interface CatalogQuery {
  search?: string;
  active?: 'true' | 'false' | 'all';
  categoryId?: string;
  stock?: 'low' | 'out';
}

@Injectable()
export class CatalogService {
  constructor(
    private readonly dbs: DbService,
    private readonly storage: StorageService,
  ) {}

  // ---------- generic helpers ----------
  private async insert(tx: Tx, ctx: TenantContext, table: AnyTable, entity: string, values: Record<string, unknown>) {
    const [row] = (await tx.insert(table).values({ organizationId: ctx.orgId, ...values } as any).returning()) as any[];
    await audit(tx, ctx, 'CREATE', entity, row.id, { after: row });
    return row;
  }

  private async patch(tx: Tx, ctx: TenantContext, table: AnyTable, entity: string, id: string, values: Record<string, unknown>) {
    const [row] = (await tx.update(table).set(values as any).where(eq(table.id, id)).returning()) as any[];
    if (!row) throw notFound(entity);
    await audit(tx, ctx, 'UPDATE', entity, id, { after: row });
    return row;
  }

  private async remove(tx: Tx, ctx: TenantContext, table: AnyTable, entity: string, id: string) {
    const [row] = (await tx.delete(table).where(eq(table.id, id)).returning()) as any[];
    if (!row) throw notFound(entity);
    await audit(tx, ctx, 'DELETE', entity, id, { before: row });
    return { ok: true };
  }

  private async toggle(tx: Tx, ctx: TenantContext, table: AnyTable, entity: string, id: string) {
    const [row] = (await tx
      .update(table)
      .set({ isActive: sql`not is_active` } as any)
      .where(eq(table.id, id))
      .returning()) as any[];
    if (!row) throw notFound(entity);
    await audit(tx, ctx, row.isActive ? 'ACTIVATE' : 'DEACTIVATE', entity, id);
    return row;
  }

  // ---------- shared checks ----------
  /** Uploaded files are stored under org/<id>/; anything else is refused. */
  private ownKey(ctx: TenantContext, key?: string | null) {
    if (key === undefined) return undefined;
    if (!key) return null;
    if (/^https?:\/\//.test(key) || key.startsWith(`org/${ctx.orgId}/`)) return key;
    throw new AppError('BAD_FILE_KEY', 'Invalid file reference.', 400);
  }

  private async unique(tx: Tx, label: string, query: ReturnType<typeof sql>) {
    const r = await tx.execute(query);
    if (r.rows.length) throw conflict('DUPLICATE_NAME', `${label} already exists.`);
  }

  /** Garments (not deleted) that point at a category, item or fabric. */
  private async garmentUses(tx: Tx, column: 'category_id' | 'item_id' | 'fabric_id', id: string) {
    const r = await tx.execute(sql`select count(*)::int n from garments where ${sql.raw(column)} = ${id} and deleted_at is null`);
    return Number((r.rows[0] as { n: number }).n);
  }

  private async blockIfUsed(tx: Tx, column: 'category_id' | 'item_id' | 'fabric_id', id: string, what: string) {
    const n = await this.garmentUses(tx, column, id);
    if (n > 0) throw conflict('IN_USE', `This ${what} is used on ${n} garment${n === 1 ? '' : 's'}. Turn it off instead, so old orders keep their details.`);
  }

  // ---------- categories ----------
  listCategories(ctx: TenantContext, q: CatalogQuery) {
    return this.dbs.tx(ctx, async (tx) => {
      const rows = await tx.execute(sql`
        select c.*,
               (select count(*)::int from items i where i.category_id = c.id) as item_count,
               (select count(*)::int from items i where i.category_id = c.id and i.is_active) as active_item_count,
               (select count(*)::int from garments g where g.category_id = c.id and g.deleted_at is null) as garment_count
        from categories c
        where true ${q.search ? sql`and c.name ilike ${likeTerm(q.search)}` : sql``}
          ${q.active === 'true' ? sql`and c.is_active` : q.active === 'false' ? sql`and not c.is_active` : sql``}
        order by c.sort asc, c.name asc`);
      return rows.rows.map((r) => camelRow(r));
    });
  }
  getCategory(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [c] = await tx.select().from(categories).where(eq(categories.id, id));
      if (!c) throw notFound('Category');
      const its = await tx.execute(sql`
        select i.*, (select count(*)::int from garments g where g.item_id = i.id and g.deleted_at is null) garment_count
        from items i where i.category_id = ${id} order by i.name`);
      return { ...c, items: its.rows.map((r) => camelRow(r)), garmentCount: await this.garmentUses(tx, 'category_id', id) };
    });
  }
  createCategory = (ctx: TenantContext, b: z.infer<typeof categoryInput>) =>
    this.dbs.tx(ctx, async (tx) => {
      await this.unique(tx, `A category called "${b.name}"`, sql`select 1 from categories where lower(name) = lower(${b.name})`);
      return this.insert(tx, ctx, categories, 'category', b);
    });
  updateCategory = (ctx: TenantContext, id: string, b: Partial<z.infer<typeof categoryInput>>) =>
    this.dbs.tx(ctx, async (tx) => {
      if (b.name) await this.unique(tx, `A category called "${b.name}"`, sql`select 1 from categories where lower(name) = lower(${b.name}) and id <> ${id}`);
      return this.patch(tx, ctx, categories, 'category', id, b);
    });
  deleteCategory = (ctx: TenantContext, id: string) =>
    this.dbs.tx(ctx, async (tx) => {
      const r = await tx.execute(sql`select count(*)::int n from items where category_id = ${id}`);
      const n = Number((r.rows[0] as { n: number }).n);
      if (n > 0) throw conflict('CATEGORY_HAS_ITEMS', `This category has ${n} sub-categor${n === 1 ? 'y' : 'ies'}. Delete or move them first, or turn the category off.`);
      await this.blockIfUsed(tx, 'category_id', id, 'category');
      return this.remove(tx, ctx, categories, 'category', id);
    });
  toggleCategory = (ctx: TenantContext, id: string) => this.dbs.tx(ctx, (tx) => this.toggle(tx, ctx, categories, 'category', id));

  // ---------- items (sub-categories with price range) ----------
  listItems(ctx: TenantContext, q: CatalogQuery) {
    return this.dbs.tx(ctx, async (tx) => {
      const r = await tx.execute(sql`
        select i.*, c.name category_name, c.is_active category_active,
               (select count(*)::int from garments g where g.item_id = i.id and g.deleted_at is null) garment_count
        from items i join categories c on c.id = i.category_id
        where true
          ${q.categoryId ? sql`and i.category_id = ${q.categoryId}` : sql``}
          ${q.search ? sql`and (i.name ilike ${likeTerm(q.search)} or c.name ilike ${likeTerm(q.search)})` : sql``}
          ${q.active === 'true' ? sql`and i.is_active` : q.active === 'false' ? sql`and not i.is_active` : sql``}
        order by c.sort, c.name, i.name`);
      return Promise.all(r.rows.map(async (x) => {
        const row = camelRow<Record<string, any>>(x);
        return { ...row, imageUrl: await this.storage.downloadUrl(row.imageKey) };
      }));
    });
  }
  getItem(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [r] = await tx.select({ item: items, categoryName: categories.name }).from(items).innerJoin(categories, eq(categories.id, items.categoryId)).where(eq(items.id, id));
      if (!r) throw notFound('Item');
      return { ...r.item, categoryName: r.categoryName, imageUrl: await this.storage.downloadUrl(r.item.imageKey), garmentCount: await this.garmentUses(tx, 'item_id', id) };
    });
  }
  /** The category must be this shop's: foreign keys do not see row-level security. */
  private async assertCategory(tx: Tx, categoryId: string) {
    const [c] = await tx.select({ id: categories.id }).from(categories).where(eq(categories.id, categoryId));
    if (!c) throw new AppError('CATEGORY_NOT_FOUND', 'Choose a category from your list.', 400);
  }
  createItem = (ctx: TenantContext, b: z.infer<typeof itemInput>) =>
    this.dbs.tx(ctx, async (tx) => {
      await this.assertCategory(tx, b.categoryId);
      await this.unique(tx, `"${b.name}" in this category`, sql`select 1 from items where category_id = ${b.categoryId} and lower(name) = lower(${b.name})`);
      return this.insert(tx, ctx, items, 'item', { ...b, imageKey: this.ownKey(ctx, b.imageKey) ?? null });
    });
  updateItem = (ctx: TenantContext, id: string, b: Record<string, any>) =>
    this.dbs.tx(ctx, async (tx) => {
      const [cur] = await tx.select().from(items).where(eq(items.id, id));
      if (!cur) throw notFound('Item');
      if (b.categoryId) await this.assertCategory(tx, b.categoryId);
      const min = b.priceMinPaise ?? cur.priceMinPaise;
      const max = b.priceMaxPaise ?? cur.priceMaxPaise;
      if (Number(max) < Number(min)) throw new AppError('VALIDATION', 'Max price must be at least the min price', 400);
      const name = b.name ?? cur.name;
      const cat = b.categoryId ?? cur.categoryId;
      if (b.name || b.categoryId) await this.unique(tx, `"${name}" in this category`, sql`select 1 from items where category_id = ${cat} and lower(name) = lower(${name}) and id <> ${id}`);
      const values = { ...b };
      if ('imageKey' in b) values.imageKey = this.ownKey(ctx, b.imageKey);
      return this.patch(tx, ctx, items, 'item', id, values);
    });
  deleteItem = (ctx: TenantContext, id: string) =>
    this.dbs.tx(ctx, async (tx) => {
      await this.blockIfUsed(tx, 'item_id', id, 'sub-category');
      return this.remove(tx, ctx, items, 'item', id);
    });
  toggleItem = (ctx: TenantContext, id: string) => this.dbs.tx(ctx, (tx) => this.toggle(tx, ctx, items, 'item', id));

  // ---------- fabrics ----------
  listFabrics(ctx: TenantContext, q: CatalogQuery) {
    return this.dbs.tx(ctx, async (tx) => {
      const r = await tx.execute(sql`
        select f.*, (select count(*)::int from garments g where g.fabric_id = f.id and g.deleted_at is null) garment_count
        from fabrics f
        where true
          ${q.search ? sql`and (f.name ilike ${likeTerm(q.search)} or f.color ilike ${likeTerm(q.search)})` : sql``}
          ${q.active === 'true' ? sql`and f.is_active` : q.active === 'false' ? sql`and not f.is_active` : sql``}
        order by f.name, f.color`);
      return Promise.all(r.rows.map(async (x) => {
        const row = camelRow<Record<string, any>>(x);
        return { ...row, imageUrl: await this.storage.downloadUrl(row.imageKey) };
      }));
    });
  }
  getFabric(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [f] = await tx.select().from(fabrics).where(eq(fabrics.id, id));
      if (!f) throw notFound('Fabric');
      return { ...f, imageUrl: await this.storage.downloadUrl(f.imageKey), garmentCount: await this.garmentUses(tx, 'fabric_id', id) };
    });
  }
  createFabric = (ctx: TenantContext, b: z.infer<typeof fabricInput>) =>
    this.dbs.tx(ctx, async (tx) => {
      await this.unique(tx, `"${b.name}"${b.color ? ` in ${b.color}` : ''}`, sql`select 1 from fabrics where lower(name) = lower(${b.name}) and lower(coalesce(color, '')) = lower(${b.color ?? ''})`);
      return this.insert(tx, ctx, fabrics, 'fabric', { ...b, imageKey: this.ownKey(ctx, b.imageKey) ?? null });
    });
  updateFabric = (ctx: TenantContext, id: string, b: Partial<z.infer<typeof fabricInput>>) =>
    this.dbs.tx(ctx, async (tx) => {
      const [cur] = await tx.select().from(fabrics).where(eq(fabrics.id, id));
      if (!cur) throw notFound('Fabric');
      if (b.name !== undefined || b.color !== undefined) {
        const name = b.name ?? cur.name;
        const color = (b.color !== undefined ? b.color : cur.color) ?? '';
        await this.unique(tx, `"${name}"${color ? ` in ${color}` : ''}`, sql`select 1 from fabrics where lower(name) = lower(${name}) and lower(coalesce(color, '')) = lower(${color}) and id <> ${id}`);
      }
      const values: Record<string, unknown> = { ...b };
      if ('imageKey' in b) values.imageKey = this.ownKey(ctx, b.imageKey);
      return this.patch(tx, ctx, fabrics, 'fabric', id, values);
    });
  deleteFabric = (ctx: TenantContext, id: string) =>
    this.dbs.tx(ctx, async (tx) => {
      await this.blockIfUsed(tx, 'fabric_id', id, 'fabric');
      return this.remove(tx, ctx, fabrics, 'fabric', id);
    });
  toggleFabric = (ctx: TenantContext, id: string) => this.dbs.tx(ctx, (tx) => this.toggle(tx, ctx, fabrics, 'fabric', id));

  // ---------- inventory ----------
  listInventory(ctx: TenantContext, q: CatalogQuery) {
    return this.dbs.tx(ctx, async (tx) => {
      const r = await tx.execute(sql`
        select i.*, (select max(m.created_at) from inventory_movements m where m.item_id = i.id) last_movement_at
        from inventory_items i
        where true
          ${q.search ? sql`and i.name ilike ${likeTerm(q.search)}` : sql``}
          ${q.active === 'true' ? sql`and i.is_active` : q.active === 'false' ? sql`and not i.is_active` : sql``}
          ${q.stock === 'low' ? sql`and i.qty > 0 and i.reorder_level is not null and i.qty <= i.reorder_level` : q.stock === 'out' ? sql`and i.qty <= 0` : sql``}
        order by i.name`);
      return r.rows.map((x) => camelRow(x));
    });
  }
  getInventory(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [it] = await tx.select().from(inventoryItems).where(eq(inventoryItems.id, id));
      if (!it) throw notFound('Inventory item');
      const movements = await tx.select().from(inventoryMovements).where(eq(inventoryMovements.itemId, id)).orderBy(desc(inventoryMovements.createdAt)).limit(200);
      return { ...it, movements };
    });
  }
  createInventory(ctx: TenantContext, b: z.infer<typeof inventoryItemInput>) {
    return this.dbs.tx(ctx, async (tx) => {
      if (b.qty !== undefined && b.qty < 0) throw new AppError('VALIDATION', 'Opening stock cannot be negative.', 400);
      await this.unique(tx, `A stock item called "${b.name}"`, sql`select 1 from inventory_items where lower(name) = lower(${b.name})`);
      const row = await this.insert(tx, ctx, inventoryItems, 'inventory_item', { ...b, qty: b.qty ?? 0 });
      if (b.qty) await tx.insert(inventoryMovements).values({ organizationId: ctx.orgId, itemId: row.id, qty: b.qty, balanceAfter: b.qty, source: 'adjustment', notes: 'Opening stock', createdBy: ctx.userId });
      return row;
    });
  }
  updateInventory = (ctx: TenantContext, id: string, b: Partial<z.infer<typeof inventoryItemInput>>) => {
    const { qty: _ignored, ...rest } = b; // stock changes only through movements
    return this.dbs.tx(ctx, async (tx) => {
      if (rest.name) await this.unique(tx, `A stock item called "${rest.name}"`, sql`select 1 from inventory_items where lower(name) = lower(${rest.name}) and id <> ${id}`);
      return this.patch(tx, ctx, inventoryItems, 'inventory_item', id, rest);
    });
  };
  deleteInventory = (ctx: TenantContext, id: string) => this.dbs.tx(ctx, (tx) => this.remove(tx, ctx, inventoryItems, 'inventory_item', id));
  toggleInventory = (ctx: TenantContext, id: string) => this.dbs.tx(ctx, (tx) => this.toggle(tx, ctx, inventoryItems, 'inventory_item', id));

  addMovement(ctx: TenantContext, itemId: string, b: z.infer<typeof inventoryMovementInput>) {
    if ((b.source === 'purchase' || b.source === 'return') && b.qty < 0) throw new AppError('VALIDATION', 'A purchase or return adds stock: use a positive quantity.', 400);
    if ((b.source === 'consumption' || b.source === 'order') && b.qty > 0) throw new AppError('VALIDATION', 'Used stock is taken out: use a negative quantity.', 400);
    return this.dbs.tx(ctx, async (tx) => {
      const [it] = await tx
        .update(inventoryItems)
        .set({ qty: sql`${inventoryItems.qty} + ${b.qty}`, updatedAt: new Date() })
        .where(eq(inventoryItems.id, itemId))
        .returning();
      if (!it) throw notFound('Inventory item');
      if (Number(it.qty) < 0) throw new AppError('INSUFFICIENT_STOCK', `Only ${Number(it.qty) - b.qty} ${it.unit} in stock.`, 400);
      const [mv] = await tx
        .insert(inventoryMovements)
        .values({ organizationId: ctx.orgId, itemId, qty: b.qty, balanceAfter: it.qty, source: b.source, referenceId: b.referenceId ?? null, notes: b.notes ?? null, createdBy: ctx.userId })
        .returning();
      await audit(tx, ctx, 'STOCK_MOVEMENT', 'inventory_item', itemId, { description: `${b.qty > 0 ? '+' : ''}${b.qty} ${it.unit} ${it.name} (${b.source})`, after: mv });
      return { item: it, movement: mv };
    });
  }

  listMovements(ctx: TenantContext) {
    return this.dbs.tx(ctx, (tx) =>
      tx
        .select({ m: inventoryMovements, itemName: inventoryItems.name, unit: inventoryItems.unit })
        .from(inventoryMovements)
        .innerJoin(inventoryItems, eq(inventoryItems.id, inventoryMovements.itemId))
        .orderBy(desc(inventoryMovements.createdAt))
        .limit(300)
        .then((rows) => rows.map((r) => ({ ...r.m, itemName: r.itemName, unit: r.unit }))),
    );
  }

  // ---------- size fields & templates ----------
  listSizeFields = (ctx: TenantContext) => this.dbs.tx(ctx, (tx) => tx.select().from(sizeFields).orderBy(asc(sizeFields.sort), asc(sizeFields.displayName)));
  /** The field key (e.g. "sleeve_length") is fixed once created: saved measurements are stored under it. */
  createSizeField = (ctx: TenantContext, b: z.infer<typeof sizeFieldInput>) =>
    this.dbs.tx(ctx, async (tx) => {
      const key = (b.name || b.displayName).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
      if (!key) throw new AppError('VALIDATION', 'Enter a name for this measurement.', 400);
      const [dup] = await tx.select({ id: sizeFields.id }).from(sizeFields).where(eq(sizeFields.name, key));
      if (dup) throw conflict('DUPLICATE_FIELD', `A measurement called "${key.replace(/_/g, ' ')}" already exists.`);
      const [max] = await tx.select({ n: sql<number>`coalesce(max(${sizeFields.sort}), -1)::int` }).from(sizeFields);
      return this.insert(tx, ctx, sizeFields, 'size_field', { ...b, name: key, sort: b.sort ?? (max?.n ?? -1) + 1 });
    });
  updateSizeField = (ctx: TenantContext, id: string, b: Partial<z.infer<typeof sizeFieldInput>>) => {
    const { name: _fixedKey, ...rest } = b;
    return this.dbs.tx(ctx, (tx) => this.patch(tx, ctx, sizeFields, 'size_field', id, rest));
  };
  deleteSizeField = (ctx: TenantContext, id: string) =>
    this.dbs.tx(ctx, async (tx) => {
      const [used] = await tx.select({ n: sql<number>`count(*)::int` }).from(sizeTemplateFields).where(eq(sizeTemplateFields.fieldId, id));
      if (used && used.n > 0)
        throw conflict('FIELD_IN_USE', `This measurement is used by ${used.n} template${used.n === 1 ? '' : 's'}. Remove it from them first, or turn it off instead.`);
      return this.remove(tx, ctx, sizeFields, 'size_field', id);
    });
  toggleSizeField = (ctx: TenantContext, id: string) => this.dbs.tx(ctx, (tx) => this.toggle(tx, ctx, sizeFields, 'size_field', id));

  private async templateFields(tx: Tx, templateIds: string[]) {
    if (!templateIds.length) return [];
    return tx
      .select({ templateId: sizeTemplateFields.templateId, fieldId: sizeFields.id, name: sizeFields.name, displayName: sizeFields.displayName, unit: sizeFields.unit, category: sizeFields.category, required: sizeTemplateFields.required, sort: sizeTemplateFields.sort })
      .from(sizeTemplateFields)
      .innerJoin(sizeFields, eq(sizeFields.id, sizeTemplateFields.fieldId))
      .where(inArray(sizeTemplateFields.templateId, templateIds))
      .orderBy(asc(sizeTemplateFields.sort));
  }

  listSizeTemplates(ctx: TenantContext, q: { active?: string }) {
    return this.dbs.tx(ctx, async (tx) => {
      const tpls = await tx.select().from(sizeTemplates).where(q.active === 'true' ? eq(sizeTemplates.isActive, true) : undefined).orderBy(asc(sizeTemplates.name));
      const fields = await this.templateFields(tx, tpls.map((t) => t.id));
      return tpls.map((t) => ({ ...t, fields: fields.filter((f) => f.templateId === t.id) }));
    });
  }
  getSizeTemplate(ctx: TenantContext, id: string) {
    return this.dbs.tx(ctx, async (tx) => {
      const [t] = await tx.select().from(sizeTemplates).where(eq(sizeTemplates.id, id));
      if (!t) throw notFound('Measurement template');
      return { ...t, fields: await this.templateFields(tx, [id]) };
    });
  }
  saveSizeTemplate(ctx: TenantContext, id: string | null, b: Partial<z.infer<typeof sizeTemplateInput>>) {
    return this.dbs.tx(ctx, async (tx) => {
      const { fields: rawFields, ...rest } = b;
      // One row per field; every field must be one of this shop's (RLS hides other shops' rows).
      const fields = rawFields ? [...new Map(rawFields.map((f) => [f.fieldId, f])).values()] : undefined;
      if (fields?.length) {
        const found = await tx.select({ id: sizeFields.id }).from(sizeFields).where(inArray(sizeFields.id, fields.map((f) => f.fieldId)));
        if (found.length !== fields.length) throw new AppError('VALIDATION', 'One of the selected measurements no longer exists.', 400);
      }
      const row = id ? await this.patch(tx, ctx, sizeTemplates, 'size_template', id, rest) : await this.insert(tx, ctx, sizeTemplates, 'size_template', rest);
      if (fields) {
        await tx.delete(sizeTemplateFields).where(eq(sizeTemplateFields.templateId, row.id));
        if (fields.length)
          await tx.insert(sizeTemplateFields).values(fields.map((f, i) => ({ organizationId: ctx.orgId, templateId: row.id, fieldId: f.fieldId, required: f.required, sort: f.sort ?? i })));
      }
      return { ...row, fields: await this.templateFields(tx, [row.id]) };
    });
  }
  deleteSizeTemplate = (ctx: TenantContext, id: string) => this.dbs.tx(ctx, (tx) => this.remove(tx, ctx, sizeTemplates, 'size_template', id));
  toggleSizeTemplate = (ctx: TenantContext, id: string) => this.dbs.tx(ctx, (tx) => this.toggle(tx, ctx, sizeTemplates, 'size_template', id));

  // ---------- workflow stage defs & templates ----------
  listStageDefs = (ctx: TenantContext) => this.dbs.tx(ctx, (tx) => tx.select().from(workflowStageDefs).orderBy(asc(workflowStageDefs.sort)));
  createStageDef(ctx: TenantContext, b: z.infer<typeof stageDefInput>) {
    const key = normalizeStageKey(b.key);
    return this.dbs.tx(ctx, async (tx) => {
      const [{ max }] = (await tx.execute<{ max: number }>(sql`select coalesce(max(sort),0)::int as max from workflow_stage_defs`)).rows;
      return this.insert(tx, ctx, workflowStageDefs, 'workflow_stage_def', {
        ...b,
        key,
        sort: b.sort ?? Number(max) + 1,
        orderStatusOnReach: mapStageToOrderStatus(key),
        isSystem: false,
      });
    });
  }
  updateStageDef(ctx: TenantContext, id: string, b: Partial<z.infer<typeof stageDefInput>>) {
    const { key: _k, ...rest } = b; // keys are stable once used by jobs
    return this.dbs.tx(ctx, (tx) => this.patch(tx, ctx, workflowStageDefs, 'workflow_stage_def', id, rest));
  }

  listWorkflowTemplates(ctx: TenantContext) {
    return this.dbs.tx(ctx, async (tx) => {
      const tpls = await tx.select().from(workflowTemplates).orderBy(desc(workflowTemplates.isDefault), asc(workflowTemplates.name));
      const stages = tpls.length
        ? await tx.select().from(workflowTemplateStages).where(inArray(workflowTemplateStages.templateId, tpls.map((t) => t.id))).orderBy(asc(workflowTemplateStages.position))
        : [];
      return tpls.map((t) => ({ ...t, stages: stages.filter((s) => s.templateId === t.id).map((s) => s.stageKey) }));
    });
  }
  saveWorkflowTemplate(ctx: TenantContext, id: string | null, b: Partial<z.infer<typeof workflowTemplateInput>> & { isDefault?: boolean }) {
    return this.dbs.tx(ctx, async (tx) => {
      const { stages, ...rest } = b;
      if (rest.isDefault) await tx.update(workflowTemplates).set({ isDefault: false });
      const row = id ? await this.patch(tx, ctx, workflowTemplates, 'workflow_template', id, rest) : await this.insert(tx, ctx, workflowTemplates, 'workflow_template', rest);
      if (stages) {
        await tx.delete(workflowTemplateStages).where(eq(workflowTemplateStages.templateId, row.id));
        await tx.insert(workflowTemplateStages).values(stages.map((k, i) => ({ organizationId: ctx.orgId, templateId: row.id, stageKey: normalizeStageKey(k), position: i + 1 })));
      }
      return { ...row, stages: (stages ?? []).map(normalizeStageKey) };
    });
  }
  deleteWorkflowTemplate = (ctx: TenantContext, id: string) => this.dbs.tx(ctx, (tx) => this.remove(tx, ctx, workflowTemplates, 'workflow_template', id));
}
