'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';

const SOCKET_PATH = '/socket.io';
const FLUSH_DELAY_MS = 150;

function socketUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SOCKET_URL?.trim();
  if (configured) return configured.replace(/\/$/, '');
  return window.location.origin;
}

const ORG_EVENT_KEYS: Record<string, readonly string[]> = {
  'notification.new': ['notifications'],
  'order.created': [
    'orders',
    'dashboard',
    'tasks',
    'production',
    'workload',
    'billing',
    'delivery-calendar',
    'customers',
    'me',
    'audit-logs',
  ],
  'order.updated': [
    'orders',
    'order',
    'dashboard',
    'billing',
    'invoices',
    'transactions',
    'banking',
    'customers',
    'delivery-calendar',
    'reports',
    'audit-logs',
  ],
  'job.updated': [
    'tasks',
    'job',
    'production',
    'workload',
    'orders',
    'order',
    'dashboard',
    'audit-logs',
  ],
};

const ALL_ORG_KEYS = Array.from(new Set(Object.values(ORG_EVENT_KEYS).flat()));

/**
 * Connects to the API's socket.io gateway with the session cookie and invalidates affected
 * React Query caches when shop events arrive (debounced so burst events merge into one refetch).
 */
export function useOrgRealtime(orgId: string | null | undefined) {
  const qc = useQueryClient();

  useEffect(() => {
    if (!orgId) return;

    const pending = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let hadDisconnect = false;

    const flush = () => {
      timer = null;
      const keys = Array.from(pending);
      pending.clear();
      for (const key of keys) void qc.invalidateQueries({ queryKey: [key] });
    };

    const schedule = (keys: readonly string[]) => {
      for (const key of keys) pending.add(key);
      if (!timer) timer = setTimeout(flush, FLUSH_DELAY_MS);
    };

    const socket: Socket = io(socketUrl(), {
      path: SOCKET_PATH,
      withCredentials: true,
      autoConnect: true,
      reconnection: true,
      reconnectionDelay: 1_000,
      reconnectionDelayMax: 15_000,
    });

    for (const [event, keys] of Object.entries(ORG_EVENT_KEYS)) {
      socket.on(event, () => schedule(keys));
    }

    socket.on('disconnect', () => {
      hadDisconnect = true;
    });

    socket.on('connect', () => {
      if (hadDisconnect) {
        hadDisconnect = false;
        schedule(ALL_ORG_KEYS);
      }
    });

    return () => {
      if (timer) clearTimeout(timer);
      socket.disconnect();
    };
  }, [orgId, qc]);
}

/**
 * Connects a public QR job-card page to only its hashed job room and refreshes the card
 * whenever a stage is completed or workers are reassigned.
 */
export function useJobRealtime(qrToken: string, enabled: boolean) {
  const qc = useQueryClient();

  useEffect(() => {
    if (!enabled || !qrToken) return;

    let hadDisconnect = false;

    const socket: Socket = io(socketUrl(), {
      path: SOCKET_PATH,
      auth: { qrToken },
      withCredentials: false,
      autoConnect: true,
      reconnection: true,
      reconnectionDelay: 1_000,
      reconnectionDelayMax: 15_000,
    });

    const refresh = () => {
      void qc.invalidateQueries({ queryKey: ['public-qr', qrToken] });
    };

    socket.on('job.updated', refresh);
    socket.on('disconnect', () => {
      hadDisconnect = true;
    });
    socket.on('connect', () => {
      if (hadDisconnect) {
        hadDisconnect = false;
        refresh();
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [qrToken, enabled, qc]);
}
