'use client';

import { useQuery } from '@tanstack/react-query';
import { get } from '@/lib/api';

export interface SizeField {
  id: string;
  name: string;
  displayName: string;
  unit: string | null;
  category: string | null;
  sort: number;
  isActive: boolean;
}

export interface TemplateField {
  fieldId: string;
  name: string;
  displayName: string;
  unit: string | null;
  category: string | null;
  required: boolean;
  sort: number;
}

export interface SizeTemplate {
  id: string;
  name: string;
  description: string | null;
  garmentType: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  fields: TemplateField[];
}

export type MeasurementValues = Record<string, string | number>;

export interface SizeProfile {
  id: string;
  customerId: string;
  templateId: string | null;
  garmentType: string;
  name: string;
  measurements: MeasurementValues;
  notes: string | null;
  version: number;
  usageCount: number;
  lastUsedAt: string | null;
  updatedAt: string;
}

/** A profile in the all-customers list, with the customer it belongs to. */
export interface ProfileRow extends SizeProfile {
  customerName: string;
  customerCode: string;
  customerPhone: string;
  measurementCount: number;
}

export interface ProfileHistoryEntry {
  id: string;
  version: number;
  measurements: MeasurementValues;
  changedByName: string | null;
  reason: string | null;
  createdAt: string;
}

export const CATEGORY_ORDER = ['upper', 'lower', 'full', 'other'] as const;
export const CATEGORY_TITLES: Record<string, string> = { upper: 'Upper Body', lower: 'Lower Body', full: 'Full Body', other: 'Other' };
export const CATEGORY_HINT: Record<string, string> = {
  upper: 'Chest, shoulders, arms, neck',
  lower: 'Waist, hips, thighs, legs',
  full: 'Full-length pieces such as dresses and gowns',
  other: 'Special measurements for specific garments',
};

/** Groups by category in the live order (upper, lower, full, other), unknown categories last. */
export function groupByCategory<T extends { category: string | null }>(items: T[]): Array<[string, T[]]> {
  const map = new Map<string, T[]>();
  for (const it of items) {
    const k = it.category && CATEGORY_TITLES[it.category] ? it.category : it.category || 'other';
    map.set(k, [...(map.get(k) ?? []), it]);
  }
  const known = CATEGORY_ORDER.filter((c) => map.has(c)).map((c) => [c, map.get(c)!] as [string, T[]]);
  const rest = [...map.entries()].filter(([k]) => !(CATEGORY_ORDER as readonly string[]).includes(k));
  return [...known, ...rest];
}

export const categoryTitle = (c: string) => CATEGORY_TITLES[c] ?? c.charAt(0).toUpperCase() + c.slice(1);

// Same query keys as the order form, so both screens share one cache.
export const useSizeFields = () => useQuery({ queryKey: ['size-fields'], queryFn: () => get<SizeField[]>('/size-fields'), staleTime: 60_000 });
export const useAllTemplates = () => useQuery({ queryKey: ['size-templates', 'all'], queryFn: () => get<SizeTemplate[]>('/size-templates'), staleTime: 30_000 });

/** A measurement value is a number, a decimal, or a fraction such as 14 1/2. */
export const MEASURE_RE = /^(\d{1,3}([.,]\d{1,2})?(\s+\d{1,2}\/\d{1,2})?|\d{1,2}\/\d{1,2})$/;

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

/** Orders measurement keys the way the measurement list is ordered (bust, waist, hip...); unknown keys go last. */
export function byFieldOrder<T extends string | [string, unknown]>(items: T[], fields: SizeField[] | undefined): T[] {
  const idx = new Map((fields ?? []).map((f, i) => [f.name, i]));
  const key = (x: T) => (typeof x === 'string' ? x : x[0]);
  return [...items].sort((a, b) => (idx.get(key(a)) ?? 9999) - (idx.get(key(b)) ?? 9999));
}
