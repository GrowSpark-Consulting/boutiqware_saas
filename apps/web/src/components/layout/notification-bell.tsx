'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Bell, RefreshCw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { patch } from '@/lib/api';
import { qk, useUnreadCount } from '@/lib/queries';
import { cn } from '@/lib/utils';

/** Live NotificationBell: bell with red count (opens Notifications), refresh, hover "N unread · Mark all read". */
export function NotificationBell({ onDark = false }: { onDark?: boolean }) {
  const router = useRouter();
  const qc = useQueryClient();
  const { data, isFetching, refetch } = useUnreadCount();
  const [hover, setHover] = useState(false);
  const unread = data?.count ?? 0;

  const markAll = async (e: React.MouseEvent) => {
    e.stopPropagation();
    await patch('/notifications/read-all');
    await qc.invalidateQueries({ queryKey: ['notifications'] });
  };

  return (
    <div className="relative inline-flex items-center" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => router.push('/app/notifications')}
          className={cn('relative p-2 rounded-xl transition-all cursor-pointer', onDark ? 'text-primary-100 hover:text-white hover:bg-white/10' : 'text-ink-600 hover:text-primary-600 hover:bg-primary-50')}
          aria-label={unread ? `${unread} unread notifications` : 'Notifications'}
        >
          <Bell size={20} className={isFetching ? 'animate-pulse' : ''} />
          {unread > 0 && (
            <span className={cn('absolute -top-1 -right-1 min-w-[1.25rem] h-5 bg-danger-500 text-white text-[10px] font-bold flex items-center justify-center rounded-full px-1.5 border-2', onDark ? 'border-primary-900' : 'border-white')}>
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => void refetch()}
          disabled={isFetching}
          className={cn('p-2 rounded-xl transition-all flex items-center justify-center', onDark ? 'text-primary-200 hover:text-white hover:bg-white/10' : 'text-ink-500 hover:text-primary-600 hover:bg-primary-50')}
          title="Refresh notifications"
          aria-label="Refresh notifications"
        >
          <RefreshCw size={18} className={isFetching ? cn('animate-spin', onDark ? 'text-white' : 'text-primary-600') : ''} />
        </button>
      </div>

      {hover && unread > 0 && (
        <div className="absolute top-full right-0 mt-2 bg-white shadow-xl rounded-lg py-2 px-3 text-xs whitespace-nowrap border border-ink-200 z-[100] hidden sm:block">
          <div className="flex items-center gap-3">
            <span className="text-ink-700 font-semibold">{unread} unread</span>
            <button
              type="button"
              onClick={markAll}
              className="text-primary-600 hover:text-primary-700 text-[10px] font-bold bg-primary-50 hover:bg-primary-100 px-2 py-1 rounded transition-colors"
            >
              Mark all read
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
