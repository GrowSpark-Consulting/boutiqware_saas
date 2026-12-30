'use client';

import { fmtDateTime, fmtDue, StageTimeline, type JobCardData } from './shared';

/** Splits free text into short instruction lines (new lines, bullets and semicolons; hyphens inside words are kept). */
export function parseNotes(text: string | null | undefined): string[] {
  if (!text) return [];
  return text.split(/[\n•;]+/).map((s) => s.trim()).filter(Boolean);
}

const Field = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div>
    <p className="text-[10px] font-bold text-ink-500 uppercase">{label}</p>
    <p className="font-semibold break-words leading-tight">{value || '-'}</p>
  </div>
);

/**
 * The printable job card. One component for the job page, the print dialog and the public QR page
 * (which passes a card without customer details). The server PDF carries the same sections.
 */
export function JobCardView({ card, showQr = true }: { card: JobCardData; showQr?: boolean }) {
  const notes = [...parseNotes(card.additionalInfo), ...parseNotes(card.cuttingNotes), ...parseNotes(card.tailorNotes)];
  const history = card.stages.filter((s) => s.completedAt || s.state === 'active');
  const status = card.lifecycleStatus === 'completed' ? 'Completed' : card.lifecycleStatus === 'cancelled' ? 'Cancelled' : 'In production';
  const fabric = card.fabricSource === 'shop' ? `${card.fabricName ?? 'Shop fabric'}${card.fabricMeters ? ` · ${card.fabricMeters} m` : ''}` : `Customer's${card.fabricMeters ? ` · ${card.fabricMeters} m` : ''}`;

  return (
    <div id="job-card-print" className="bg-white text-ink-900 p-5 sm:p-8 max-w-2xl mx-auto">
      <div className="jc-section border-b-2 border-secondary-900 pb-4 mb-5 flex justify-between items-start gap-4">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-widest text-secondary-700">{card.shop.name} — Job Card</p>
          <h1 className="text-2xl font-bold text-ink-900 mt-1 break-words">{card.garmentName}</h1>
          <p className="text-sm text-ink-600 mt-1">
            Order <span className="font-mono font-bold">#{card.orderCode}</span> · Work <span className="font-mono">{card.code}</span>
          </p>
          <p className="text-xs text-secondary-700 font-bold mt-2">{card.lifecycleStatus === 'open' ? `Active stage: ${card.currentStageLabel}` : card.currentStageLabel}</p>
        </div>
        {showQr && card.qrDataUrl && (
          <div className="shrink-0 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={card.qrDataUrl} alt="Job QR code" width={120} height={120} className="rounded-lg border border-ink-200" />
            <p className="text-[9px] text-ink-500 mt-1">Scan to complete a stage</p>
          </div>
        )}
      </div>

      <div className="jc-section grid grid-cols-3 gap-3 text-sm mb-5">
        <Field label="Work ID" value={<span className="font-mono text-xs">{card.code}</span>} />
        <Field label="Due date" value={fmtDue(card.estimatedDelivery ?? card.deliveryDate)} />
        <Field label="Priority" value={<span className="capitalize">{card.priority || 'normal'}{card.isRush ? ' · Rush' : ''}</span>} />
        <Field label="Category" value={card.categoryName} />
        <Field label="Item" value={card.itemName} />
        <Field label="Status" value={<span className="text-secondary-700">{status}</span>} />
        <Field label="Quantity" value={card.quantity} />
        <Field label="Fabric" value={fabric} />
        {card.customerName !== undefined && <Field label="Customer" value={card.customerName} />}
      </div>

      <div className="jc-section mb-5">
        <p className="text-[10px] font-bold text-ink-500 uppercase mb-2 border-b border-ink-100 pb-1.5">Worker responsibilities</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-sm">
          {card.stages.map((s, i) => (
            <div key={`${s.stageKey}-${i}`} className="rounded-lg bg-ink-50 border border-ink-100 p-2.5 min-w-0">
              <p className="text-[9px] font-bold text-ink-500 uppercase tracking-wider break-words">{s.label}</p>
              <p className="font-semibold text-ink-800 mt-0.5 break-words text-xs leading-tight">{s.personName ?? 'Unassigned'}</p>
              {s.state === 'completed' && <span className="inline-block mt-0.5 text-[8px] font-bold bg-success-100 text-success-700 px-1 py-0.5 rounded uppercase">Done</span>}
              {s.state === 'active' && <span className="inline-block mt-0.5 text-[8px] font-bold bg-secondary-100 text-secondary-700 px-1 py-0.5 rounded uppercase">Active</span>}
            </div>
          ))}
        </div>
      </div>

      {card.measurementList.length > 0 && (
        <div className="jc-section mb-5">
          <div className="flex items-center justify-between border-b border-ink-100 pb-1.5 mb-2.5">
            <p className="text-[10px] font-bold text-ink-500 uppercase tracking-wider">Measurements</p>
            <div className="flex items-center gap-1.5">
              {card.templateName && <span className="text-[8px] font-bold bg-secondary-100 text-secondary-700 px-1.5 py-0.5 rounded-full uppercase">{card.templateName}</span>}
              {card.measurementSource && card.measurementSource !== 'none' && <span className="text-[8px] font-bold bg-ink-100 text-ink-500 px-1.5 py-0.5 rounded-full capitalize">{card.measurementSource}</span>}
            </div>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
            {card.measurementList.map((m) => (
              <div key={m.key} className="rounded-lg border border-secondary-100 bg-secondary-50 px-2 py-2 text-center min-w-0">
                <p className="text-[8px] font-bold text-secondary-400 uppercase break-words leading-tight">{m.label}</p>
                <p className="font-bold text-secondary-900 text-[13px] leading-tight mt-1 break-all">
                  {m.value}
                  <span className="text-[8px] font-normal text-secondary-400 ml-0.5 whitespace-nowrap">{m.unit}</span>
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {(notes.length > 0 || card.priority === 'high') && (
        <div className="jc-section mb-5">
          <p className="text-[10px] font-bold text-ink-500 uppercase mb-2 border-b border-ink-100 pb-1.5 tracking-wider">Special instructions</p>
          {notes.length > 0 && (
            <div className="rounded-xl border border-warning-200 bg-warning-50 p-3">
              <ul className="space-y-1.5">
                {notes.map((n, i) => (
                  <li key={i} className="flex items-start gap-1.5 text-xs text-warning-900">
                    <span className="mt-0.5 shrink-0 h-3.5 w-3.5 rounded-full bg-warning-200 flex items-center justify-center text-[8px] font-bold text-warning-700">{i + 1}</span>
                    <span className="leading-snug">{n}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {card.priority === 'high' && (
            <div className="mt-1.5 rounded-lg bg-danger-50 border border-danger-200 px-2.5 py-1.5 flex items-center gap-2">
              <span className="text-[8px] font-bold bg-danger-600 text-white px-1 py-0.5 rounded uppercase">Urgent</span>
              <p className="text-[10px] font-semibold text-danger-700">High priority — complete as soon as possible</p>
            </div>
          )}
        </div>
      )}

      {card.images.some((i) => i.url) && (
        <div className="jc-section mb-5">
          <p className="text-[10px] font-bold text-ink-500 uppercase mb-2">Reference images</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {card.images.filter((i) => i.url).slice(0, 6).map((i) => (
              <div key={i.id} className="aspect-square rounded-lg border border-ink-200 overflow-hidden bg-ink-50">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={i.url!} alt="" loading="eager" className="h-full w-full object-contain" />
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="jc-section mb-5">
        <p className="text-[10px] font-bold text-ink-500 uppercase mb-2">Workflow pipeline</p>
        <StageTimeline stages={card.stages} showWorker={false} />
      </div>

      {history.length > 0 && (
        <div className="jc-section mb-5">
          <p className="text-[10px] font-bold text-ink-500 uppercase mb-1.5">Stage history</p>
          <ul className="space-y-1 text-xs">
            {history.map((h, i) => (
              <li key={`${h.stageKey}-${i}`} className="flex flex-wrap gap-1.5 text-ink-700">
                <span className="font-semibold">{h.label}</span>
                <span className="text-ink-500 capitalize">{h.state}</span>
                {h.completedAt && <span className="text-ink-500">{fmtDateTime(h.completedAt)}</span>}
                {(h.completedByName || h.personName) && <span className="text-secondary-700">· {h.completedByName ?? h.personName}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="text-[9px] text-ink-500 border-t pt-2 font-mono break-all">Tracking: {card.code}</div>
    </div>
  );
}
