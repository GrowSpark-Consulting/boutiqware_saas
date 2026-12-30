import { STANDARD_STAGES, STANDARD_TEMPLATES, mapStageToOrderStatus } from '@bw/domain';
import type { DbOrTx } from './client';
import * as s from './schema';

/** Ready-made catalogs loaded by onboarding ("business type"). Prices are paise. */
type CatalogSeed = { category: string; items: [name: string, min: number, max: number][] }[];

const WOMENS: CatalogSeed = [
  {
    category: 'Blouses',
    items: [
      ['Simple Blouse', 450_00, 650_00],
      ['3 Dart Blouse', 1100_00, 1100_00],
      ['Princess Cut Blouse', 900_00, 1400_00],
      ['Lining Blouse', 700_00, 1000_00],
      ['Designer Blouse', 1500_00, 3500_00],
      ['Aari Work Blouse', 2500_00, 9000_00],
    ],
  },
  {
    category: 'Chudidar / Salwar',
    items: [
      ['Chudidar Set', 650_00, 1000_00],
      ['Salwar Kameez', 700_00, 1100_00],
      ['Anarkali', 1200_00, 2500_00],
    ],
  },
  { category: 'Kurti', items: [['Straight Kurti', 450_00, 700_00], ['A-Line Kurti', 550_00, 850_00]] },
  { category: 'Lehenga', items: [['Lehenga Skirt', 1500_00, 4000_00], ['Bridal Lehenga', 5000_00, 15000_00]] },
  { category: 'Gowns', items: [['Party Gown', 2000_00, 5000_00], ['Kids Frock', 600_00, 1200_00]] },
  { category: 'Saree Services', items: [['Saree Fall & Pico', 150_00, 250_00], ['Saree Pre-Pleating', 300_00, 500_00]] },
  { category: 'Alterations', items: [['Blouse Alteration', 150_00, 400_00], ['Dress Alteration', 150_00, 500_00]] },
];

const MENS: CatalogSeed = [
  { category: 'Shirts', items: [['Formal Shirt', 550_00, 800_00], ['Casual Shirt', 500_00, 750_00]] },
  { category: 'Trousers', items: [['Formal Trouser', 600_00, 900_00], ['Pleated Trouser', 700_00, 1000_00]] },
  { category: 'Ethnic', items: [['Kurta', 700_00, 1200_00], ['Kurta Pyjama', 1000_00, 1600_00], ['Sherwani', 4000_00, 12000_00]] },
  { category: 'Suits & Blazers', items: [['Blazer', 3500_00, 7000_00], ['Two-piece Suit', 5500_00, 11000_00]] },
  { category: 'Alterations', items: [['Shirt Alteration', 100_00, 300_00], ['Trouser Alteration', 100_00, 300_00]] },
];

const WOMENS_FIELDS: [string, string, string][] = [
  ['bust', 'Bust', 'upper'],
  ['upper_chest', 'Upper Chest', 'upper'],
  ['waist', 'Waist', 'upper'],
  ['hip', 'Hip', 'lower'],
  ['shoulder', 'Shoulder', 'upper'],
  ['armhole', 'Armhole', 'upper'],
  ['sleeve_length', 'Sleeve Length', 'upper'],
  ['sleeve_round', 'Sleeve Round', 'upper'],
  ['blouse_length', 'Blouse Length', 'upper'],
  ['front_neck_depth', 'Front Neck Depth', 'upper'],
  ['back_neck_depth', 'Back Neck Depth', 'upper'],
  ['apex_point', 'Apex Point', 'upper'],
  ['top_length', 'Top Length', 'upper'],
  ['bottom_length', 'Bottom Length', 'lower'],
  ['thigh', 'Thigh', 'lower'],
  ['knee', 'Knee', 'lower'],
  ['ankle', 'Ankle', 'lower'],
];
const MENS_FIELDS: [string, string, string][] = [
  ['chest', 'Chest', 'upper'],
  ['waist', 'Waist', 'upper'],
  ['seat', 'Seat / Hip', 'lower'],
  ['shoulder', 'Shoulder', 'upper'],
  ['neck', 'Neck', 'upper'],
  ['sleeve_length', 'Sleeve Length', 'upper'],
  ['bicep', 'Bicep', 'upper'],
  ['cuff', 'Cuff', 'upper'],
  ['shirt_length', 'Shirt Length', 'upper'],
  ['trouser_length', 'Trouser Length', 'lower'],
  ['thigh', 'Thigh', 'lower'],
  ['knee', 'Knee', 'lower'],
  ['bottom', 'Bottom', 'lower'],
  ['inseam', 'Inseam', 'lower'],
];

const WOMENS_TEMPLATES: [string, string, string[]][] = [
  ['Blouse', 'Blouse', ['bust', 'upper_chest', 'waist', 'shoulder', 'armhole', 'sleeve_length', 'sleeve_round', 'blouse_length', 'front_neck_depth', 'back_neck_depth', 'apex_point']],
  ['Chudidar', 'Chudidar', ['bust', 'waist', 'hip', 'shoulder', 'armhole', 'sleeve_length', 'sleeve_round', 'top_length', 'front_neck_depth', 'back_neck_depth', 'bottom_length', 'thigh', 'knee', 'ankle']],
  ['Kurti', 'Kurti', ['bust', 'waist', 'hip', 'shoulder', 'armhole', 'sleeve_length', 'top_length', 'front_neck_depth']],
  ['Lehenga', 'Lehenga', ['waist', 'hip', 'bottom_length']],
];
const MENS_TEMPLATES: [string, string, string[]][] = [
  ['Shirt', 'Shirt', ['chest', 'waist', 'seat', 'shoulder', 'neck', 'sleeve_length', 'bicep', 'cuff', 'shirt_length']],
  ['Trouser', 'Trouser', ['waist', 'seat', 'trouser_length', 'thigh', 'knee', 'bottom', 'inseam']],
  ['Kurta', 'Kurta', ['chest', 'waist', 'seat', 'shoulder', 'sleeve_length', 'shirt_length']],
];

export const DEFAULT_WHATSAPP_TEMPLATES: Record<string, string> = {
  ORDER_CONFIRMED:
    'Hello {{customerName}}, thank you for your order at {{shopName}}! Order #{{orderCode}} is confirmed with {{garmentCount}} garment(s). Expected delivery: {{deliveryDate}}. Track it here: {{orderCardUrl}}',
  PAYMENT_RECEIVED:
    'Hello {{customerName}}, we have received your payment of {{amount}} for Order #{{orderCode}} ({{method}}). Balance: {{balance}}. Thank you - {{shopName}}',
  READY_FOR_DELIVERY:
    'Hello {{customerName}}, good news! Your Order #{{orderCode}} is ready for delivery at {{shopName}}. Balance due: {{balance}}. See you soon!',
};

export type BusinessType = 'womens' | 'mens' | 'mixed';

/** Workflow stage defs, templates and WhatsApp templates. Run for every new shop. */
export async function seedOrgBasics(tx: DbOrTx, orgId: string): Promise<void> {
  await tx
    .insert(s.workflowStageDefs)
    .values(
      STANDARD_STAGES.map((st) => ({
        organizationId: orgId,
        key: st.key,
        label: st.label,
        shortLabel: st.shortLabel,
        defaultPersonType: st.defaultPersonType,
        orderStatusOnReach: mapStageToOrderStatus(st.key),
        sort: st.sort,
        isSystem: true,
      })),
    )
    .onConflictDoNothing();

  const insertedTpls = await tx
    .insert(s.workflowTemplates)
    .values(STANDARD_TEMPLATES.map((tpl) => ({ organizationId: orgId, name: tpl.name, isDefault: tpl.name === 'standard' })))
    .onConflictDoNothing()
    .returning();
  const stageValues = insertedTpls.flatMap((row) => {
    const tpl = STANDARD_TEMPLATES.find((t) => t.name === row.name);
    return tpl ? tpl.stages.map((key, i) => ({ organizationId: orgId, templateId: row.id, stageKey: key, position: i + 1 })) : [];
  });
  if (stageValues.length) await tx.insert(s.workflowTemplateStages).values(stageValues);

  await tx
    .insert(s.whatsappTemplates)
    .values(Object.entries(DEFAULT_WHATSAPP_TEMPLATES).map(([key, body]) => ({ organizationId: orgId, key, body })))
    .onConflictDoNothing();
}

/** Categories, items with price ranges, size fields and measurement templates for the business type. */
export async function seedCatalog(tx: DbOrTx, orgId: string, type: BusinessType): Promise<void> {
  const catalog = type === 'mens' ? MENS : type === 'womens' ? WOMENS : [...WOMENS, ...MENS.filter((c) => c.category !== 'Alterations')];
  const insertedCats = await tx
    .insert(s.categories)
    .values(catalog.map((c, i) => ({ organizationId: orgId, name: c.category, sort: i })))
    .returning();
  const catIdByName = new Map(insertedCats.map((c) => [c.name, c.id]));
  const itemValues = catalog.flatMap((c) => {
    const catId = catIdByName.get(c.category);
    return catId ? c.items.map(([name, min, max]) => ({ organizationId: orgId, categoryId: catId, name, priceMinPaise: min, priceMaxPaise: max })) : [];
  });
  if (itemValues.length) await tx.insert(s.items).values(itemValues);

  const fieldDefs = type === 'mens' ? MENS_FIELDS : type === 'womens' ? WOMENS_FIELDS : [...WOMENS_FIELDS, ...MENS_FIELDS.filter((f) => !WOMENS_FIELDS.some((w) => w[0] === f[0]))];
  const fields = await tx
    .insert(s.sizeFields)
    .values(fieldDefs.map(([name, displayName, category], i) => ({ organizationId: orgId, name, displayName, category, sort: i })))
    .returning();
  const byName = new Map(fields.map((f) => [f.name, f.id]));

  const templates = type === 'mens' ? MENS_TEMPLATES : type === 'womens' ? WOMENS_TEMPLATES : [...WOMENS_TEMPLATES, ...MENS_TEMPLATES];
  const insertedSizeTpls = await tx
    .insert(s.sizeTemplates)
    .values(templates.map(([name, garmentType]) => ({ organizationId: orgId, name, garmentType })))
    .returning();
  const tplIdByName = new Map(insertedSizeTpls.map((t) => [t.name, t.id]));
  const tplFieldValues = templates.flatMap(([name, , fieldNames]) => {
    const templateId = tplIdByName.get(name);
    if (!templateId) return [];
    return fieldNames
      .filter((f) => byName.has(f))
      .map((f, i) => ({ organizationId: orgId, templateId, fieldId: byName.get(f)!, required: i < 3, sort: i }));
  });
  if (tplFieldValues.length) await tx.insert(s.sizeTemplateFields).values(tplFieldValues);
}

export const PLAN_LIMITS = [
  { plan: 'trial', label: 'Free trial', pricePaise: 0, maxBranches: 1, maxStaff: 15, whatsappPerMonth: 100, features: ['All features for your first 50 orders'] },
  { plan: 'starter', label: 'Starter', pricePaise: 999_00, maxBranches: 1, maxStaff: 10, whatsappPerMonth: 300, features: ['1 branch', '10 staff', '300 WhatsApp messages / month'] },
  { plan: 'growth', label: 'Growth', pricePaise: 1999_00, maxBranches: 3, maxStaff: 40, whatsappPerMonth: 1500, features: ['3 branches', '40 staff', '1,500 WhatsApp messages / month'] },
  { plan: 'pro', label: 'Pro', pricePaise: 3999_00, maxBranches: 10, maxStaff: 200, whatsappPerMonth: 6000, features: ['10 branches', '200 staff', '6,000 WhatsApp messages / month', 'Priority support'] },
];
