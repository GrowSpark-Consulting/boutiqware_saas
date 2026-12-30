'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface AppState {
  /** Branch chosen in the header; null = the shop's default branch. */
  branchId: string | null;
  setBranchId: (id: string | null) => void;
  /** Desktop sidebar expanded (live: open by default). */
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      branchId: null,
      setBranchId: (branchId) => set({ branchId }),
      sidebarOpen: true,
      setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
    }),
    { name: 'bw-app' },
  ),
);
