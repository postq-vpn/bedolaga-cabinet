import { create } from 'zustand';
import { safeLocal } from '@/utils/safeStorage';

export const SNOW_STORAGE_KEY = 'postq_snow_enabled';

function readInitialSnow(): boolean {
  const stored = safeLocal.getItem(SNOW_STORAGE_KEY);
  return stored !== 'false';
}

function applySnowClass(enabled: boolean): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('snow', enabled);
}

interface SnowState {
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
  toggle: () => void;
}

export const useSnowStore = create<SnowState>((set) => ({
  enabled: readInitialSnow(),
  setEnabled: (enabled) => {
    safeLocal.setItem(SNOW_STORAGE_KEY, String(enabled));
    applySnowClass(enabled);
    set({ enabled });
  },
  toggle: () =>
    set((state) => {
      const next = !state.enabled;
      safeLocal.setItem(SNOW_STORAGE_KEY, String(next));
      applySnowClass(next);
      return { enabled: next };
    }),
}));

export function syncSnowClass(enabled: boolean): void {
  applySnowClass(enabled);
}
