'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { isoDateInTz, pad, daysInMonth } from '@bw/domain';
import { get } from '@/lib/api';

interface CalendarDay {
  date: string;
  orders: number;
  garments: number;
  rush: number;
  isBusy: boolean;
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/** "Mon, 15 Dec 2026" for a YYYY-MM-DD date. */
export function displayDate(iso: string | null | undefined, empty = 'Select delivery date'): string {
  if (!iso) return empty;
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.valueOf())) return empty;
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Date button with a month calendar, as on live: red dots mark days that already have
 * deliveries booked (all customers), past days are disabled.
 */
export function DeliveryDatePicker({
  value,
  onChange,
  compact = false,
  busyLabel = 'Busy delivery days',
}: {
  value: string;
  onChange: (iso: string) => void;
  compact?: boolean;
  busyLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const today = useMemo(() => isoDateInTz(new Date()), []);
  const start = value || today;
  const [ym, setYm] = useState(() => ({ y: Number(start.slice(0, 4)), m: Number(start.slice(5, 7)) }));
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const from = `${ym.y}-${pad(ym.m, 2)}-01`;
  const to = `${ym.y}-${pad(ym.m, 2)}-${pad(daysInMonth(ym.y, ym.m), 2)}`;
  const cal = useQuery({
    queryKey: ['delivery-calendar', from, to],
    queryFn: () => get<{ capacity: number; days: CalendarDay[] }>('/orders/delivery-calendar', { from, to }),
    enabled: open,
    staleTime: 60_000,
  });
  const byDate = useMemo(() => new Map((cal.data?.days ?? []).map((d) => [d.date, d])), [cal.data]);

  const firstDow = new Date(ym.y, ym.m - 1, 1).getDay();
  const total = daysInMonth(ym.y, ym.m);
  const cells: (string | null)[] = [...Array(firstDow).fill(null), ...Array.from({ length: total }, (_, i) => `${ym.y}-${pad(ym.m, 2)}-${pad(i + 1, 2)}`)];
  const monthLabel = new Date(ym.y, ym.m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const shift = (n: number) =>
    setYm(({ y, m }) => {
      const t = m + n;
      return t < 1 ? { y: y - 1, m: 12 } : t > 12 ? { y: y + 1, m: 1 } : { y, m: t };
    });
  const canGoBack = `${ym.y}-${pad(ym.m, 2)}` > today.slice(0, 7);
  const busyCount = (cal.data?.days ?? []).filter((d) => d.orders > 0).length;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`w-full flex items-center gap-3 ${compact ? 'px-3 py-2.5 bg-white' : 'px-4 py-3 bg-ink-50'} border border-ink-200 rounded-xl focus:ring-2 focus:ring-primary-500 outline-none transition-all text-left`}
      >
        <Calendar size={compact ? 16 : 18} className="text-ink-500 shrink-0" />
        <span className={`truncate text-sm ${value ? 'text-ink-800' : 'text-ink-500'}`}>{displayDate(value)}</span>
        {cal.isFetching && <span className="ml-auto w-4 h-4 border-2 border-primary-600 border-t-transparent rounded-full animate-spin" />}
      </button>
      {open && (
        <div className="absolute z-30 mt-2 w-72 bg-white border border-ink-200 rounded-xl shadow-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <button type="button" disabled={!canGoBack} onClick={() => shift(-1)} className="p-1.5 rounded-lg hover:bg-ink-100 disabled:opacity-30" aria-label="Previous month">
              <ChevronLeft size={16} />
            </button>
            <span className="text-sm font-bold text-ink-800">{monthLabel}</span>
            <button type="button" onClick={() => shift(1)} className="p-1.5 rounded-lg hover:bg-ink-100" aria-label="Next month">
              <ChevronRight size={16} />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS.map((w) => (
              <span key={w} className="text-[10px] font-bold text-ink-500 py-1">
                {w}
              </span>
            ))}
            {cells.map((iso, i) => {
              if (!iso) return <span key={`e${i}`} />;
              const past = iso < today;
              const day = byDate.get(iso);
              const selected = iso === value;
              return (
                <button
                  key={iso}
                  type="button"
                  disabled={past}
                  title={day ? `${day.orders} order(s), ${day.garments} garment(s)${day.isBusy ? ' - fully booked' : ''}` : undefined}
                  onClick={() => {
                    onChange(iso);
                    setOpen(false);
                  }}
                  className={`relative h-8 rounded-lg text-xs font-semibold transition-all ${
                    selected ? 'bg-primary-600 text-white' : past ? 'text-ink-300 cursor-not-allowed' : iso === today ? 'bg-primary-50 text-primary-700 hover:bg-primary-100' : 'text-ink-700 hover:bg-ink-100'
                  }`}
                >
                  {Number(iso.slice(8))}
                  {day && day.orders > 0 && (
                    <span className={`absolute bottom-0.5 left-1/2 -translate-x-1/2 rounded-full ${day.isBusy ? 'w-2 h-2' : 'w-1.5 h-1.5'} ${selected ? 'bg-white' : 'bg-danger-500'}`} />
                  )}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-4 mt-3 pt-3 border-t border-ink-100 text-xs">
            <span className="flex items-center gap-2 text-ink-600">
              <span className="w-3 h-3 rounded-full bg-danger-500" />
              {busyLabel}
            </span>
            <span className="flex items-center gap-2 text-ink-600">
              <span className="w-3 h-3 rounded-full border border-ink-300" />
              Free days
            </span>
          </div>
          {busyCount > 0 && <p className="text-xs text-primary-600 mt-2">{busyCount} day(s) have orders this month</p>}
        </div>
      )}
    </div>
  );
}
