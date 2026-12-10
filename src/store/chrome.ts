import { create } from 'zustand';

/** Counts open full-height sheets so the tab bar can step aside while a form is being edited. */
export const useChrome = create<{ sheets: number; openSheet: () => void; closeSheet: () => void }>(set => ({
  sheets: 0,
  openSheet: () => set(state => ({ sheets: state.sheets + 1 })),
  closeSheet: () => set(state => ({ sheets: Math.max(0, state.sheets - 1) }))
}));
