'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Live list pagination: "Showing a to b of n", prev/next and up to five page buttons. */
export function Pagination({
  page,
  pageSize,
  total,
  noun,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  noun: string;
  onPage: (p: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const start = (page - 1) * pageSize;
  const nums = Array.from({ length: Math.min(5, pages) }, (_, i) =>
    pages <= 5 || page <= 3 ? i + 1 : page >= pages - 2 ? pages - 4 + i : page - 2 + i,
  );
  const go = (p: number) => onPage(Math.max(1, Math.min(p, pages)));
  return (
    <div className="px-4 sm:px-6 py-4 border-t border-ink-100 flex flex-col sm:flex-row items-center justify-between gap-3">
      <div className="text-xs sm:text-sm text-ink-500">
        Showing <span className="font-medium">{start + 1}</span> to <span className="font-medium">{Math.min(start + pageSize, total)}</span> of{' '}
        <span className="font-medium">{total}</span> {noun}
      </div>
      <div className="flex items-center gap-1 sm:gap-2">
        <button
          onClick={() => go(page - 1)}
          disabled={page === 1}
          aria-label="Previous page"
          className="p-1.5 sm:p-2 rounded-lg border border-ink-200 hover:bg-ink-50 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
        >
          <ChevronLeft size={16} />
        </button>
        <div className="flex items-center gap-1">
          {nums.map((n) => (
            <button
              key={n}
              onClick={() => go(n)}
              className={cn(
                'w-8 h-8 sm:w-9 sm:h-9 rounded-lg font-medium text-sm transition-all',
                page === n ? 'bg-primary-600 text-white shadow-md' : 'hover:bg-ink-100 text-ink-600',
              )}
            >
              {n}
            </button>
          ))}
        </div>
        <button
          onClick={() => go(page + 1)}
          disabled={page === pages}
          aria-label="Next page"
          className="p-1.5 sm:p-2 rounded-lg border border-ink-200 hover:bg-ink-50 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
        >
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  );
}
