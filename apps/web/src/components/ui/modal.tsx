'use client';

import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Centered dialog with a dimmed backdrop (live modal style). Closes on Escape and backdrop click. */
export function Modal({
  open,
  onClose,
  title,
  icon,
  tone = 'default',
  size = 'md',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  icon?: ReactNode;
  tone?: 'default' | 'danger' | 'success';
  size?: 'sm' | 'md' | 'lg' | 'xl';
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        onMouseDown={(e) => e.stopPropagation()}
        className={cn(
          'bg-white rounded-xl shadow-2xl w-full overflow-hidden max-h-[90vh] flex flex-col',
          { sm: 'max-w-sm', md: 'max-w-md', lg: 'max-w-2xl', xl: 'max-w-4xl' }[size],
        )}
      >
        <div
          className={cn(
            'p-4 border-b flex justify-between items-center shrink-0',
            tone === 'danger' ? 'bg-danger-50' : tone === 'success' ? 'bg-success-50' : 'bg-white',
          )}
        >
          <h2
            className={cn(
              'text-lg font-bold flex items-center gap-2',
              tone === 'danger' ? 'text-danger-700' : tone === 'success' ? 'text-success-700' : 'text-ink-800',
            )}
          >
            {icon}
            {title}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="text-ink-500 hover:text-ink-700 transition-colors">
            <X size={24} />
          </button>
        </div>
        <div className="overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
