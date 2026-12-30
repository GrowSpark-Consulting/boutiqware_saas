import type { OrderStatus } from './status';
import type { StaffType } from './ids';

/** Workflow stages, scan rules and stage-to-order-status mapping, ported from the live code. */

export interface StageDef {
  key: string;
  label: string;
  shortLabel: string;
  defaultPersonType: StaffType | null;
  sort: number;
}

/** The 11 standard stages (live PIPELINE_STAGE_DEFS). */
export const STANDARD_STAGES: StageDef[] = [
  { key: 'purchase', label: 'Purchase', shortLabel: 'Buy', defaultPersonType: 'store_keeper', sort: 1 },
  { key: 'marking', label: 'Marking', shortLabel: 'Mark', defaultPersonType: 'cutting_master', sort: 2 },
  { key: 'aari_started', label: 'Aari Work Started', shortLabel: 'Aari S', defaultPersonType: 'aari', sort: 3 },
  { key: 'aari_completed', label: 'Aari Work Completed', shortLabel: 'Aari C', defaultPersonType: 'aari', sort: 4 },
  { key: 'cutting', label: 'Cutting', shortLabel: 'Cut', defaultPersonType: 'cutting_master', sort: 5 },
  { key: 'stitching', label: 'Stitching', shortLabel: 'Stitch', defaultPersonType: 'tailor', sort: 6 },
  { key: 'final_finishing', label: 'Final Finishing', shortLabel: 'Finish', defaultPersonType: 'helper', sort: 7 },
  { key: 'ironing_packing', label: 'Ironing & Packing', shortLabel: 'Pack', defaultPersonType: 'helper', sort: 8 },
  { key: 'trial', label: 'Trial', shortLabel: 'Trial', defaultPersonType: 'tailor', sort: 9 },
  { key: 'alteration', label: 'Alteration', shortLabel: 'Alter', defaultPersonType: 'tailor', sort: 10 },
  { key: 'delivered', label: 'Delivered', shortLabel: 'Done', defaultPersonType: 'store_keeper', sort: 11 },
];

/** Default pipeline for new garments (live DEFAULT_WORKFLOW_STAGES). */
export const DEFAULT_WORKFLOW = [
  'cutting',
  'stitching',
  'final_finishing',
  'ironing_packing',
  'trial',
  'alteration',
  'delivered',
];

export const STANDARD_TEMPLATES: { name: string; stages: string[] }[] = [
  { name: 'standard', stages: DEFAULT_WORKFLOW },
  { name: 'purchase', stages: ['purchase', ...DEFAULT_WORKFLOW] },
  {
    name: 'aari',
    stages: ['marking', 'aari_started', 'aari_completed', ...DEFAULT_WORKFLOW],
  },
];

/** lowercase, spaces to _; aari_work/aariwork -> aari; sewing -> stitching */
export function normalizeStageKey(key: unknown): string {
  const k = String(key ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_');
  if (k === 'aari_work' || k === 'aariwork') return 'aari';
  if (k === 'sewing') return 'stitching';
  return k;
}

export function titleCaseKey(key: string): string {
  return String(key)
    .trim()
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Label from the shop's stage defs; unknown keys are title-cased. */
export function stageLabel(key: string, defs?: { key: string; label: string }[]): string {
  const found = defs?.find((d) => d.key === key) ?? STANDARD_STAGES.find((d) => d.key === key);
  return found ? found.label : titleCaseKey(key);
}

export function stageShortLabel(key: string, defs?: { key: string; shortLabel?: string | null }[]): string {
  const found = defs?.find((d) => d.key === key) ?? STANDARD_STAGES.find((d) => d.key === key);
  return found?.shortLabel || titleCaseKey(key);
}

/** Ported from mapStageToOrderStatus (workflowSync.service.js). */
export function mapStageToOrderStatus(stageKey: string): OrderStatus {
  const key = String(stageKey || '')
    .trim()
    .toLowerCase();
  if (key.includes('marking')) return 'confirmed';
  if (key.includes('cutting')) return 'cutting';
  if (key.includes('stitching') || key.includes('sewing')) return 'stitching';
  if (key.includes('trial')) return 'trial';
  if (key.includes('ironing') || key.includes('packing') || key.includes('packed') || key.includes('finishing'))
    return 'ready-to-delivery';
  // The production stage "delivered" never delivers the order; only Mark as Delivered does.
  if (key.includes('delivered') || key === 'delivery') return 'ready-to-delivery';
  return 'in-progress';
}

export type StageState = 'pending' | 'active' | 'completed';

export interface JobStageLike {
  stageKey: string;
  position: number;
  state: StageState;
  personId?: string | null;
  personName?: string | null;
}

export class ScanConflict extends Error {
  constructor(
    public readonly code: 'ALREADY_COMPLETED' | 'STAGE_ALREADY_COMPLETED' | 'NO_STAGES',
    message: string,
    public readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export interface CompletionPlan {
  active: JobStageLike;
  next: JobStageLike | null;
  isLast: boolean;
  /** stage key the order status sync should use */
  reachedStageKey: string;
  orderStatus: OrderStatus;
  completedByName: string;
}

/**
 * Pure part of completeStage (spec "Complete stage / scan"). The caller runs the guarded
 * SQL update (where current_stage_key = active) so concurrent scans complete a stage once.
 */
export function planCompleteStage(
  job: { overallStatus: string },
  stages: JobStageLike[],
  expectedStageKey: string | null | undefined,
  actorName: string,
): CompletionPlan {
  if (job.overallStatus === 'completed') {
    throw new ScanConflict('ALREADY_COMPLETED', 'This job is already completed.');
  }
  const ordered = [...stages].sort((a, b) => a.position - b.position);
  if (!ordered.length) throw new ScanConflict('NO_STAGES', 'This job has no workflow stages.');
  const active = ordered.find((s) => s.state === 'active') ?? ordered.find((s) => s.state === 'pending') ?? ordered[0]!;
  if (expectedStageKey && expectedStageKey !== active.stageKey) {
    throw new ScanConflict('STAGE_ALREADY_COMPLETED', 'This stage has already been completed.', {
      currentStage: active.stageKey,
    });
  }
  const next = ordered.find((s) => s.position > active.position && s.state !== 'completed') ?? null;
  const isLast = !next;
  const reachedStageKey = next?.stageKey ?? active.stageKey;
  return {
    active,
    next,
    isLast,
    reachedStageKey,
    orderStatus: isLast ? 'ready-to-delivery' : mapStageToOrderStatus(reachedStageKey),
    completedByName: active.personName || actorName,
  };
}
