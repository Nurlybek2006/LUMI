import { AppState, type AppStateStatus, type NativeEventSubscription } from 'react-native';
import type { SQLiteDatabase } from 'expo-sqlite';
import { addUsage, ensureUsageStartDate } from '@/database/appUsage';
import { CHECKPOINT_MS, UsageTracker } from './usageTracker';

let running: { stop: () => void; flush: () => Promise<void> } | null = null;

/** Persists the open foreground interval now (e.g. before Statistics reads today's total). */
export function flushUsageNow(): Promise<void> { return running?.flush() ?? Promise.resolve(); }

/**
 * Starts the single app-wide foreground usage tracker. Counting happens only while
 * AppState is `active`; a checkpoint timer runs only in the foreground, so nothing
 * wakes the device in the background. Returns a cleanup function.
 */
export function startUsageTracking(db: SQLiteDatabase): () => void {
  running?.stop();
  const tracker = new UsageTracker({ add: (slices, now) => addUsage(db, slices, now) });
  let timer: ReturnType<typeof setInterval> | null = null;
  const stopTimer = () => { if (timer !== null) { clearInterval(timer); timer = null; } };
  const apply = (state: AppStateStatus) => {
    if (state === 'active') {
      tracker.resume();
      if (timer === null) timer = setInterval(() => { void tracker.checkpoint(); }, CHECKPOINT_MS);
    } else {
      stopTimer();
      void tracker.pause();
    }
  };
  void ensureUsageStartDate(db, Date.now()).catch(() => undefined);
  // This runs from the rendered UI, so an unknown initial state means the app is visible.
  const initial = AppState.currentState;
  apply(initial === 'background' || initial === 'inactive' ? initial : 'active');
  const subscription: NativeEventSubscription = AppState.addEventListener('change', apply);
  const handle = {
    stop: () => {
      subscription.remove();
      stopTimer();
      void tracker.pause();
      if (running === handle) running = null;
    },
    flush: () => tracker.checkpoint()
  };
  running = handle;
  return handle.stop;
}
