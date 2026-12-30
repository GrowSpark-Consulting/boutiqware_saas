import { daysBetween } from './dates';

/** Delivery pipeline (port of getOrdersPipeline): due within 3 days or overdue. */
export type PipelineBucket = 'overdue' | 'upcoming' | null;

export function classifyDelivery(deliveryDate: string | null, today: string, windowDays = 3) {
  if (!deliveryDate) return { bucket: null as PipelineBucket, daysLeft: null as number | null, delayDays: 0 };
  const daysLeft = daysBetween(today, deliveryDate);
  if (daysLeft < 0) return { bucket: 'overdue' as PipelineBucket, daysLeft, delayDays: -daysLeft };
  if (daysLeft <= windowDays) return { bucket: 'upcoming' as PipelineBucket, daysLeft, delayDays: 0 };
  return { bucket: null as PipelineBucket, daysLeft, delayDays: 0 };
}

export function sortPipeline<T extends { priority?: string | null; deliveryDate: string | null }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const pa = a.priority === 'high' ? 0 : 1;
    const pb = b.priority === 'high' ? 0 : 1;
    if (pa !== pb) return pa - pb;
    return String(a.deliveryDate ?? '9999').localeCompare(String(b.deliveryDate ?? '9999'));
  });
}
