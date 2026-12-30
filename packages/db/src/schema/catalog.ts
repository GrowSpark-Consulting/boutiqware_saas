import { boolean, index, integer, numeric, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { createdBy, money, pk, timestamps } from './_columns';
import { orgRef } from './identity';

export const categories = pgTable(
  'categories',
  {
    id: pk(),
    organizationId: orgRef(),
    name: text('name').notNull(),
    description: text('description'),
    isActive: boolean('is_active').notNull().default(true),
    sort: integer('sort').notNull().default(0),
    ...timestamps(),
  },
  (t) => [index('categories_org_idx').on(t.organizationId)],
);

/** "Sub-categories" in the UI: items with a price range. */
export const items = pgTable(
  'items',
  {
    id: pk(),
    organizationId: orgRef(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    priceMinPaise: money('price_min_paise').notNull().default(0),
    priceMaxPaise: money('price_max_paise').notNull().default(0),
    imageKey: text('image_key'),
    isActive: boolean('is_active').notNull().default(true),
    ...timestamps(),
  },
  (t) => [index('items_org_cat_idx').on(t.organizationId, t.categoryId)],
);

export const fabrics = pgTable('fabrics', {
  id: pk(),
  organizationId: orgRef(),
  name: text('name').notNull(),
  color: text('color'),
  pricePerMeterPaise: money('price_per_meter_paise').notNull().default(0),
  imageKey: text('image_key'),
  description: text('description'),
  isActive: boolean('is_active').notNull().default(true),
  ...timestamps(),
});

export const inventoryItems = pgTable('inventory_items', {
  id: pk(),
  organizationId: orgRef(),
  name: text('name').notNull(),
  unit: text('unit').notNull().default('pcs'),
  qty: numeric('qty', { mode: 'number' }).notNull().default(0),
  reorderLevel: numeric('reorder_level', { mode: 'number' }),
  unitCostPaise: money('unit_cost_paise'),
  notes: text('notes'),
  isActive: boolean('is_active').notNull().default(true),
  ...timestamps(),
});

export const inventoryMovements = pgTable(
  'inventory_movements',
  {
    id: pk(),
    organizationId: orgRef(),
    itemId: uuid('item_id')
      .notNull()
      .references(() => inventoryItems.id, { onDelete: 'cascade' }),
    qty: numeric('qty', { mode: 'number' }).notNull(),
    balanceAfter: numeric('balance_after', { mode: 'number' }),
    source: text('source').notNull(),
    referenceId: text('reference_id'),
    notes: text('notes'),
    createdBy: createdBy(),
    ...timestamps(),
  },
  (t) => [index('inv_mov_item_idx').on(t.itemId)],
);

export const sizeFields = pgTable('size_fields', {
  id: pk(),
  organizationId: orgRef(),
  name: text('name').notNull(),
  displayName: text('display_name').notNull(),
  category: text('category'),
  unit: text('unit').default('in'),
  sort: integer('sort').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  ...timestamps(),
});

export const sizeTemplates = pgTable('size_templates', {
  id: pk(),
  organizationId: orgRef(),
  name: text('name').notNull(),
  description: text('description'),
  garmentType: text('garment_type'),
  isActive: boolean('is_active').notNull().default(true),
  ...timestamps(),
});

export const sizeTemplateFields = pgTable(
  'size_template_fields',
  {
    id: pk(),
    organizationId: orgRef(),
    templateId: uuid('template_id')
      .notNull()
      .references(() => sizeTemplates.id, { onDelete: 'cascade' }),
    fieldId: uuid('field_id')
      .notNull()
      .references(() => sizeFields.id, { onDelete: 'cascade' }),
    required: boolean('required').notNull().default(false),
    sort: integer('sort').notNull().default(0),
  },
  (t) => [uniqueIndex('stf_template_field_uq').on(t.templateId, t.fieldId)],
);

export const workflowStageDefs = pgTable(
  'workflow_stage_defs',
  {
    id: pk(),
    organizationId: orgRef(),
    key: text('key').notNull(),
    label: text('label').notNull(),
    shortLabel: text('short_label'),
    defaultPersonType: text('default_person_type'),
    orderStatusOnReach: text('order_status_on_reach'),
    sort: integer('sort').notNull().default(0),
    isSystem: boolean('is_system').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    ...timestamps(),
  },
  (t) => [uniqueIndex('wsd_org_key_uq').on(t.organizationId, t.key)],
);

export const workflowTemplates = pgTable(
  'workflow_templates',
  {
    id: pk(),
    organizationId: orgRef(),
    name: text('name').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    ...timestamps(),
  },
  (t) => [uniqueIndex('wt_org_name_uq').on(t.organizationId, t.name)],
);

export const workflowTemplateStages = pgTable(
  'workflow_template_stages',
  {
    id: pk(),
    organizationId: orgRef(),
    templateId: uuid('template_id')
      .notNull()
      .references(() => workflowTemplates.id, { onDelete: 'cascade' }),
    stageKey: text('stage_key').notNull(),
    position: integer('position').notNull(),
  },
  (t) => [uniqueIndex('wts_template_pos_uq').on(t.templateId, t.position)],
);
