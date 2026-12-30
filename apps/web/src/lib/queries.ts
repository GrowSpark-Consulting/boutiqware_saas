'use client';

import type { TrialUsage } from '@bw/domain';

import { useQuery } from '@tanstack/react-query';
import { get } from './api';

export interface Branch {
  id: string;
  name: string;
  isDefault: boolean;
  isActive: boolean;
}

export interface CrmRulesValue {
  inactiveDays: number;
  vipDeliveredIn30d: number;
  vipSpendPaise: number;
  highValueSpendPaise: number;
  highValueOrders: number;
  newDays: number;
  loyaltyRupeesPerPoint: number;
  silverPoints: number;
  goldPoints: number;
}

export interface Me {
  user: { id: string; name: string; email: string; image?: string | null };
  isSuperAdmin: boolean;
  organization: {
    id: string;
    name: string;
    plan: string;
    status: string;
    trialEndsAt: string | null;
    onboardingDone: boolean;
    onboardingStep: number;
    businessType: string | null;
  } | null;
  settings: {
    logoUrl: string | null;
    logoDisplayUrl: string | null;
    timezone: string;
    currency: string;
    ownerName: string | null;
    phone: string | null;
    email: string | null;
    address: string | null;
    gstin: string | null;
    invoiceFooter: string | null;
    invoiceTaxPercent: number;
    invoicePrefix: string;
    scanPinRequired: boolean;
    scanPinSet: boolean;
    crmRules: CrmRulesValue;
    /** How prices are entered and shown: min-max estimates or one fixed price. */
    pricingMode: PricingMode;
  } | null;
  branches: Array<Branch & { address: string | null; phone: string | null; maxOrdersPerDay: number | null }>;
  currentBranchId: string | null;
  limits: { label: string } | null;
  /** Free-trial order usage; null on a paid plan. */
  trial: TrialUsage | null;
}

export const qk = {
  me: ['me'] as const,
  unread: ['notifications', 'unread'] as const,
};

export function useMe() {
  return useQuery({ queryKey: qk.me, queryFn: () => get<Me>('/me'), staleTime: 60_000 });
}

export type PricingMode = 'range' | 'fixed';

/** The shop's pricing setting (Settings > Order Pricing); 'range' until /me has loaded. */
export function usePricingMode(): PricingMode {
  return useMe().data?.settings?.pricingMode ?? 'range';
}

/** Live updates arrive via socket.io; 60 s poll and focus refetch remain as fallback. */
export function useUnreadCount() {
  return useQuery({
    queryKey: qk.unread,
    queryFn: () => get<{ count: number }>('/notifications/unread-count'),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
}
