import { DEFAULT_WORKFLOW, garmentBreakdown, rupeesToPaise, type DiscountType, type GarmentBreakdown } from '@bw/domain';

export type ImageKind = 'reference' | 'customer' | 'cloth';
export interface GarmentImage {
  id?: string; // saved image (edit order)
  kind: ImageKind;
  key: string;
  url?: string | null; // preview (object URL or signed URL), never saved
  name?: string;
}

export type MeasurementMode = 'template' | 'profile' | 'manual';
export type FabricSufficiency = 'unknown' | 'sufficient' | 'insufficient';

/** Garment as edited in the form. Money typed by the user stays as text (rupees) until saved. */
export interface GarmentDraft {
  tempId: string;
  id?: string; // existing garment (edit order)
  name: string;
  categoryId: string;
  categoryName?: string;
  itemId: string;
  itemName?: string;
  priority: 'normal' | 'high';
  estimatedDelivery: string;
  fabricSource: 'customer' | 'shop';
  fabricId: string;
  fabricMeters: string;
  fabricPricePerMeterPaise: number;
  fabricSufficiency: FabricSufficiency;
  fabricNotes: string;
  priceMinPaise: number; // item range when chosen
  priceMaxPaise: number;
  customMin: string; // rupees
  customMax: string;
  quantity: string;
  additionalCharges: string; // rupees
  discountType: DiscountType;
  discountValue: string; // rupees when flat, % when percentage
  measurementMode: MeasurementMode;
  templateId: string;
  sizeProfileId: string;
  measurements: Record<string, string>;
  stages: string[];
  images: GarmentImage[];
  additionalInfo: string;
}

export const FABRIC_SUFFICIENCY: { value: FabricSufficiency; label: string }[] = [
  { value: 'unknown', label: 'To Be Verified' },
  { value: 'sufficient', label: 'Sufficient' },
  { value: 'insufficient', label: 'Additional Fabric Required' },
];

export const newTempId = () => Math.random().toString(36).slice(2, 10);

export function emptyGarment(deliveryDate: string, stages: string[] = DEFAULT_WORKFLOW): GarmentDraft {
  return {
    tempId: newTempId(),
    name: '',
    categoryId: '',
    itemId: '',
    priority: 'normal',
    estimatedDelivery: deliveryDate,
    fabricSource: 'customer',
    fabricId: '',
    fabricMeters: '',
    fabricPricePerMeterPaise: 0,
    fabricSufficiency: 'unknown',
    fabricNotes: '',
    priceMinPaise: 0,
    priceMaxPaise: 0,
    customMin: '',
    customMax: '',
    quantity: '1',
    additionalCharges: '',
    discountType: 'none',
    discountValue: '',
    measurementMode: 'manual',
    templateId: '',
    sizeProfileId: '',
    measurements: {},
    stages: [...stages],
    images: [],
    additionalInfo: '',
  };
}

/** Fabric cost per piece in paise: price per metre x metres, rounded to the paisa. */
export function fabricPricePaise(g: Pick<GarmentDraft, 'fabricSource' | 'fabricPricePerMeterPaise' | 'fabricMeters'>): number {
  if (g.fabricSource !== 'shop') return 0;
  const m = Math.round((Number(g.fabricMeters) || 0) * 100);
  return Math.round((g.fabricPricePerMeterPaise * m) / 100);
}

const optPaise = (v: string) => (v.trim() === '' ? null : rupeesToPaise(v));

export function garmentPricing(g: GarmentDraft) {
  return {
    priceMinPaise: g.priceMinPaise,
    priceMaxPaise: g.priceMaxPaise,
    customMinPaise: optPaise(g.customMin),
    customMaxPaise: optPaise(g.customMax),
    fabricPricePaise: g.fabricSource === 'shop' ? fabricPricePaise(g) : null,
    additionalChargesPaise: optPaise(g.additionalCharges),
    quantity: Math.max(0.01, Number(g.quantity) || 1),
    discountType: g.discountType,
    discountValue: g.discountType === 'flat' ? rupeesToPaise(g.discountValue) : Number(g.discountValue) || 0,
  };
}

export function garmentTotals(g: GarmentDraft): GarmentBreakdown {
  return garmentBreakdown(garmentPricing(g));
}

/** Body for POST /orders garments[] (contracts garmentInput). */
export function toGarmentInput(g: GarmentDraft) {
  const measurements = Object.fromEntries(Object.entries(g.measurements).filter(([, v]) => String(v).trim() !== ''));
  const hasMeasurements = Object.keys(measurements).length > 0;
  return {
    name: g.name.trim(),
    categoryId: g.categoryId || null,
    itemId: g.itemId || null,
    categoryName: g.categoryName, // kept in drafts for display; ignored by the API
    itemName: g.itemName,
    priority: g.priority,
    estimatedDelivery: g.estimatedDelivery || null,
    measurementSource: !hasMeasurements ? ('none' as const) : g.measurementMode === 'profile' ? ('profile' as const) : ('manual' as const),
    sizeProfileId: g.measurementMode === 'profile' ? g.sizeProfileId || null : null,
    templateId: g.measurementMode === 'template' ? g.templateId || null : null,
    measurements: hasMeasurements ? measurements : null,
    fabricSource: g.fabricSource,
    fabricId: g.fabricSource === 'shop' ? g.fabricId || null : null,
    fabricMeters: g.fabricMeters.trim() === '' ? null : Number(g.fabricMeters),
    fabricSufficiency: g.fabricSufficiency,
    fabricNotes: g.fabricNotes.trim() || null,
    additionalInfo: g.additionalInfo.trim() || null,
    ...garmentPricing(g),
    // Shop fabric is priced by the API from the fabric's rate x metres, not by the browser.
    ...(g.fabricSource === 'shop' && g.fabricId ? { fabricPricePaise: undefined } : {}),
    stages: g.stages,
    images: g.images.map((i) => ({ kind: i.kind, key: i.key })),
  };
}
export type GarmentInputBody = ReturnType<typeof toGarmentInput>;

const rupees = (p: number | null | undefined) => (p === null || p === undefined ? '' : String(Number(p) / 100));

/** Rebuilds the form state from a saved draft garment or an existing order garment. */
export function fromGarmentInput(x: Record<string, unknown>, fallbackDate: string): GarmentDraft {
  const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));
  const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
  const fabricSource = x.fabricSource === 'shop' ? 'shop' : 'customer';
  const meters = Number(x.fabricMeters) || 0;
  const fabricPrice = n(x.fabricPricePaise);
  const dType = (['none', 'flat', 'percentage'].includes(String(x.discountType)) ? x.discountType : 'none') as DiscountType;
  const measurements = Object.fromEntries(Object.entries((x.measurements as Record<string, unknown>) ?? {}).map(([k, v]) => [k, s(v)]));
  return {
    tempId: newTempId(),
    id: typeof x.id === 'string' ? x.id : undefined,
    name: s(x.name),
    categoryId: s(x.categoryId),
    categoryName: s(x.categoryName) || undefined,
    itemId: s(x.itemId),
    itemName: s(x.itemName) || undefined,
    priority: x.priority === 'high' ? 'high' : 'normal',
    estimatedDelivery: s(x.estimatedDelivery).slice(0, 10) || fallbackDate,
    fabricSource,
    fabricId: s(x.fabricId),
    fabricMeters: x.fabricMeters === null || x.fabricMeters === undefined ? '' : String(x.fabricMeters),
    fabricPricePerMeterPaise: fabricSource === 'shop' && meters > 0 ? Math.round(fabricPrice / meters) : 0,
    fabricSufficiency: (['unknown', 'sufficient', 'insufficient'].includes(String(x.fabricSufficiency)) ? x.fabricSufficiency : 'unknown') as FabricSufficiency,
    fabricNotes: s(x.fabricNotes),
    priceMinPaise: n(x.priceMinPaise),
    priceMaxPaise: n(x.priceMaxPaise),
    customMin: rupees(x.customMinPaise as number | null),
    customMax: rupees(x.customMaxPaise as number | null),
    quantity: x.quantity ? String(x.quantity) : '1',
    additionalCharges: rupees(x.additionalChargesPaise as number | null),
    discountType: dType,
    discountValue: dType === 'flat' ? rupees(x.discountValue as number) : dType === 'percentage' ? s(x.discountValue) : '',
    measurementMode: x.measurementSource === 'profile' ? 'profile' : x.templateId ? 'template' : 'manual',
    templateId: s(x.templateId),
    sizeProfileId: s(x.sizeProfileId),
    measurements,
    stages: Array.isArray(x.stages) && x.stages.length ? (x.stages as string[]) : [...DEFAULT_WORKFLOW],
    images: Array.isArray(x.images) ? (x.images as GarmentImage[]).map((i) => ({ id: i.id, kind: i.kind, key: i.key, url: i.url ?? null })) : [],
    additionalInfo: s(x.additionalInfo),
  };
}
