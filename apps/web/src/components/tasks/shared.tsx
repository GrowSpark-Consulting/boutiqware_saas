'use client';

import { Check } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { STAFF_TYPE_LABEL, type StaffType } from '@bw/domain';
import { qk } from '@/lib/queries';
import { cn } from '@/lib/utils';

export type StageState = 'pending' | 'active' | 'completed';

export interface JobStage {
  id?: string;
  stageKey: string;
  position: number;
  state: StageState;
  label: string;
  shortLabel: string;
  personId?: string | null;
  personName: string | null;
  personType?: string | null;
  assignedAt?: string | null;
  startedAt?: string | null;
  completedAt: string | null;
  completedByName: string | null;
}

export interface TaskRow {
  id: string;
  code: string;
  currentStageKey: string | null;
  currentStageLabel: string;
  overallStatus: string;
  estimatedDelivery: string | null;
  deliveryDate: string | null;
  completedAt: string | null;
  orderId: string;
  orderCode: string;
  orderStatus: string;
  isRush: boolean;
  garmentId: string;
  garmentName: string;
  priority: string;
  customerName: string;
  customerPhone: string | null;
  activePersonId: string | null;
  isOverdue: boolean;
  stages: JobStage[];
}

export interface TaskList {
  data: TaskRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: { unassigned: number; assigned: number; completed: number };
}

export interface MeasurementRow { key: string; label: string; unit: string; value: string | number }

/** What the job page, the PDF and the public QR page show. The public one has fewer fields (no ids, customer or contact details). */
export interface JobCardData {
  id?: string;
  code: string;
  orderId?: string;
  orderCode: string;
  orderStatus?: string;
  customerName?: string;
  customerPhone?: string | null;
  garmentName: string;
  categoryName: string | null;
  itemName: string | null;
  templateName: string | null;
  priority: string;
  quantity: number | string | null;
  isRush: boolean;
  estimatedDelivery: string | null;
  deliveryDate?: string | null;
  measurementSource: string | null;
  measurementList: MeasurementRow[];
  additionalInfo: string | null;
  cuttingNotes: string | null;
  tailorNotes: string | null;
  fabricSource: string | null;
  fabricName: string | null;
  fabricMeters: number | string | null;
  fabricNotes: string | null;
  overallStatus: string;
  lifecycleStatus: string;
  currentStageKey: string | null;
  currentStageLabel: string;
  assignmentStatus: 'assigned' | 'unassigned';
  stages: JobStage[];
  images: { id: string; kind: string; url: string | null }[];
  shop: { name: string; scanPinRequired?: boolean };
  qrDataUrl?: string;
  history?: { action: string; details: string | null; actorName: string | null; createdAt: string }[];
  scans?: { stageKey: string; scannerName: string | null; source: string; action: string; scannedAt: string }[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "18 Dec 2026" from a date-only string or a timestamp (shown in the viewer's timezone for timestamps). */
export function fmtDue(v: string | null | undefined): string {
  if (!v) return '-';
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  const d = dateOnly ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3])) : new Date(v);
  if (Number.isNaN(d.getTime())) return '-';
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function fmtDateTime(v: string | null | undefined): string {
  if (!v) return '-';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '-';
  return `${fmtDue(v)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const personTypeLabel = (t: string | null | undefined) => (t ? STAFF_TYPE_LABEL[t as StaffType] ?? t : '');

/** Staff types that normally do a stage; used only to list likely people first in the assign dialog. */
export function suggestedTypes(stageKey: string): string[] {
  const k = stageKey.toLowerCase();
  if (k.includes('purchase')) return ['store_keeper'];
  if (k.includes('aari')) return ['aari'];
  if (k.includes('embroider')) return ['embroidery', 'aari'];
  if (k.includes('marking')) return ['aari', 'helper'];
  if (k.includes('cutting')) return ['cutting_master'];
  if (k.includes('stitch') || k.includes('sewing') || k.includes('alteration')) return ['tailor'];
  if (k.includes('finish') || k.includes('iron') || k.includes('pack')) return ['helper', 'staff'];
  if (k.includes('trial')) return ['staff', 'tailor'];
  return [];
}

export const DEPARTMENTS = [
  { key: 'all', label: 'All' },
  { key: 'embroidery', label: 'Embroidery' },
  { key: 'cutting', label: 'Cutting' },
  { key: 'sewing', label: 'Sewing' },
  { key: 'finishes', label: 'Finishes' },
  { key: 'marking', label: 'Marking' },
  { key: 'aari', label: 'Aari work' },
] as const;

/** Refresh everything a stage change or assignment can alter. */
export function useRefreshJobs() {
  const qc = useQueryClient();
  return () => {
    for (const key of [['tasks'], ['job'], ['orders'], ['order'], ['production'], ['workload'], qk.unread as unknown as string[]]) {
      qc.invalidateQueries({ queryKey: key });
    }
  };
}

/** Step-by-step progress: done (tick), active (filled ring) and pending (grey) dots with a label under each. */
export function StageTimeline({ stages, showWorker = true }: { stages: JobStage[]; showWorker?: boolean }) {
  if (!stages.length) return <p className="text-xs text-ink-500 text-center py-2">No workflow stages configured</p>;
  return (
    <div className="overflow-x-auto pb-1">
      <div className="flex items-start min-w-max">
        {stages.map((s, i) => (
          <div key={`${s.stageKey}-${i}`} className="flex items-start">
            <div className="flex flex-col items-center w-[84px]">
              <span
                className={cn(
                  'h-8 w-8 rounded-full flex items-center justify-center text-[10px] font-bold border-2',
                  s.state === 'completed' && 'bg-success-500 border-success-500 text-white',
                  s.state === 'active' && 'bg-secondary-600 border-secondary-500 text-white ring-4 ring-secondary-200/70',
                  s.state === 'pending' && 'bg-ink-50 border-ink-200 text-ink-500',
                )}
              >
                {s.state === 'completed' ? <Check size={15} strokeWidth={3} /> : i + 1}
              </span>
              <span className={cn('mt-1 text-[10px] font-bold text-center leading-tight', s.state === 'active' ? 'text-secondary-700' : s.state === 'completed' ? 'text-success-700' : 'text-ink-500')}>{s.label}</span>
              {showWorker && <span className="text-[9px] text-ink-500 text-center truncate max-w-[78px]">{s.personName ?? (s.state === 'pending' || s.state === 'active' ? 'Unassigned' : '')}</span>}
            </div>
            {i < stages.length - 1 && <span className={cn('mt-4 h-0.5 w-3', s.state === 'completed' ? 'bg-success-400' : 'bg-ink-200')} />}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Vertical list used on the scan screens, one row per stage. */
export function StageList({ stages }: { stages: JobStage[] }) {
  return (
    <ul className="space-y-2 text-left" aria-label="Production workflow">
      {stages.map((s, i) => (
        <li
          key={`${s.stageKey}-${i}`}
          className={cn(
            'flex items-center gap-3 rounded-xl px-3 py-2.5 border',
            s.state === 'completed' && 'border-success-200 bg-success-50/80',
            s.state === 'active' && 'border-secondary-300 bg-secondary-50 ring-2 ring-secondary-200/60',
            s.state === 'pending' && 'border-ink-100 bg-ink-50/50',
          )}
        >
          <span
            className={cn(
              'h-8 w-8 shrink-0 rounded-full flex items-center justify-center text-xs font-bold border-2',
              s.state === 'completed' && 'border-success-500 bg-success-500 text-white',
              s.state === 'active' && 'border-secondary-500 bg-secondary-600 text-white',
              s.state === 'pending' && 'border-ink-200 bg-white text-ink-300',
            )}
          >
            {s.state === 'completed' ? <Check size={15} strokeWidth={3} /> : i + 1}
          </span>
          <div className="min-w-0 flex-1">
            <p className={cn('text-sm font-bold truncate', s.state === 'completed' ? 'text-success-800' : s.state === 'active' ? 'text-secondary-900' : 'text-ink-500')}>{s.label}</p>
            <p className={cn('text-[10px] font-semibold uppercase tracking-wide', s.state === 'completed' ? 'text-success-600' : s.state === 'active' ? 'text-secondary-600' : 'text-ink-500')}>
              {s.state === 'completed' ? 'Completed' : s.state === 'active' ? 'Active' : 'Pending'}
            </p>
            <p className="text-xs text-ink-600 mt-0.5 truncate">{s.personName ?? 'Unassigned'}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function PriorityBadge({ priority }: { priority: string }) {
  return priority === 'high' ? <span className="text-[10px] font-bold text-danger-700 bg-danger-50 ring-1 ring-danger-100 px-2 py-0.5 rounded-full">Priority</span> : null;
}
