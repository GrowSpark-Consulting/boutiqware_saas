'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp, Edit, Image as ImageIcon, Trash2 } from 'lucide-react';
import { formatINR } from '@bw/domain';
import { displayDate } from './delivery-date-picker';
import { garmentTotals, type GarmentDraft, type ImageKind } from './garment-types';

const KIND: Record<ImageKind, { label: string; border: string; text: string }> = {
  reference: { label: 'Studio Reference', border: 'border-secondary-200 hover:border-secondary-400', text: 'text-secondary-600' },
  customer: { label: 'Customer Digital', border: 'border-success-200 hover:border-success-400', text: 'text-success-600' },
  cloth: { label: 'Reference Cloth', border: 'border-warning-200 hover:border-warning-400', text: 'text-warning-600' },
};

export function RangeBadge({ min, max, className = '' }: { min: number; max: number; className?: string }) {
  return (
    <span className={`inline-flex items-center rounded-lg bg-primary-100 text-primary-800 font-bold px-2 py-0.5 text-xs ${className}`}>
      {min === max ? formatINR(min) : `${formatINR(min)} - ${formatINR(max)}`}
    </span>
  );
}

/** Garment summary card on the order form (live layout): chips, category/item, delivery, range, images. */
export function GarmentCard({ g, onEdit, onDelete, onPreview }: { g: GarmentDraft; onEdit: () => void; onDelete: () => void; onPreview?: (url: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const t = garmentTotals(g);
  const shown = g.images.slice(0, 5);
  return (
    <div className="bg-ink-50 rounded-xl p-4 border border-ink-200 hover:shadow-md transition-all">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-2">
            <h3 className="font-bold text-ink-800 truncate">{g.name}</h3>
            <span className={`text-xs px-2 py-1 rounded-full ${g.priority === 'high' ? 'bg-danger-100 text-danger-700' : 'bg-ink-200 text-ink-700'}`}>{g.priority === 'high' ? 'High' : 'Normal'}</span>
            {g.images.length > 0 && (
              <span className="text-xs px-2 py-1 bg-secondary-100 text-secondary-700 rounded-full flex items-center gap-1">
                <ImageIcon size={12} /> {g.images.length} images
              </span>
            )}
            {Number(g.quantity) > 1 && <span className="text-xs px-2 py-1 bg-primary-100 text-primary-700 rounded-full">Qty {g.quantity}</span>}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mt-2 text-sm">
            <div className="min-w-0">
              <p className="text-xs text-ink-500">Category/Item</p>
              <p className="font-medium text-primary-700 truncate">
                {g.categoryName ?? '—'} / {g.itemName ?? '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-ink-500">Garment Delivery</p>
              <p className="font-medium text-secondary-600">{displayDate(g.estimatedDelivery, '—')}</p>
            </div>
            <div>
              <p className="text-xs text-ink-500">{t.totalMin === t.totalMax ? 'Price' : 'Price Range'}</p>
              <RangeBadge min={t.totalMin} max={t.totalMax} />
            </div>
          </div>
          {g.images.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 mt-3">
              {shown.map((img) => (
                <button key={img.key} type="button" onClick={() => img.url && onPreview?.(img.url)} title={KIND[img.kind].label} className={`w-12 h-12 rounded-lg border-2 overflow-hidden bg-white transition-all ${KIND[img.kind].border}`}>
                  {img.url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={img.url} alt={KIND[img.kind].label} className="w-full h-full object-cover" />
                  ) : (
                    <ImageIcon size={16} className="mx-auto text-ink-300" />
                  )}
                </button>
              ))}
              {g.images.length > shown.length && <div className="w-12 h-12 bg-ink-200 rounded-lg flex items-center justify-center text-sm font-bold text-ink-600">+{g.images.length - shown.length}</div>}
              <button type="button" onClick={() => setExpanded((e) => !e)} className="text-xs font-bold text-primary-600 hover:text-primary-700 flex items-center gap-1 ml-1">
                {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />} {expanded ? 'Hide images' : 'View all images'}
              </button>
            </div>
          )}
          {expanded && (
            <div className="mt-3 space-y-3">
              {(Object.keys(KIND) as ImageKind[]).map((k) => {
                const list = g.images.filter((i) => i.kind === k);
                if (!list.length) return null;
                return (
                  <div key={k}>
                    <p className={`text-sm font-bold mb-2 ${KIND[k].text}`}>
                      {KIND[k].label} ({list.length})
                    </p>
                    <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                      {list.map((img) => (
                        <button key={img.key} type="button" onClick={() => img.url && onPreview?.(img.url)} className={`aspect-square rounded-lg border-2 overflow-hidden bg-white ${KIND[k].border}`}>
                          {img.url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={img.url} alt={KIND[k].label} className="w-full h-full object-contain" />
                          ) : (
                            <ImageIcon size={16} className="mx-auto text-ink-300" />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {g.additionalInfo && <p className="text-sm text-ink-500 mt-2 italic">{g.additionalInfo}</p>}
        </div>
        <div className="flex gap-2 shrink-0">
          <button type="button" onClick={onEdit} className="p-2 bg-primary-100 text-primary-600 rounded-lg hover:bg-primary-200" title="Edit garment" aria-label="Edit garment">
            <Edit size={16} />
          </button>
          <button type="button" onClick={onDelete} className="p-2 bg-danger-100 text-danger-600 rounded-lg hover:bg-danger-200" title="Delete garment" aria-label="Delete garment">
            <Trash2 size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Full-screen image preview. */
export function ImagePreview({ url, onClose }: { url: string | null; onClose: () => void }) {
  if (!url) return null;
  return (
    <div className="fixed inset-0 z-[70] bg-black/80 flex items-center justify-center p-4" onClick={onClose}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="Preview" className="max-w-full max-h-full rounded-lg shadow-2xl" />
    </div>
  );
}
