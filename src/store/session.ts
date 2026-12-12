import { create } from 'zustand';
import { DEFAULT_AUTO_LOCK_MINUTES } from '@/services/lockPolicy';

interface SessionState { locked: boolean; pinConfigured: boolean; delayMinutes: number; lock: () => void; unlock: () => void }
export const useSession = create<SessionState>((set) => ({
  locked: false, pinConfigured: false, delayMinutes: DEFAULT_AUTO_LOCK_MINUTES,
  lock: () => set({ locked: true }), unlock: () => set({ locked: false }),
}));
