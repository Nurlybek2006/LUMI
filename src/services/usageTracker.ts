// Foreground usage tracking core. Pure logic with an injected clock and store so it can be
// tested with controlled timestamps. React Native wiring lives in usageTracking.ts.

export type UsageSlice = { date: string; ms: number };
export type UsageStore = { add(slices: UsageSlice[], now: number): Promise<void> };

/** How often foreground time is persisted while LUMI stays open. A crash loses at most this much. */
export const CHECKPOINT_MS = 60_000;
/**
 * The longest interval credited between two observations. If the JS thread was frozen
 * (process suspended without a background event, device sleep, clock jump forward), the
 * unobserved gap is not counted, so recovery is always conservative.
 */
export const MAX_SEGMENT_MS = 2 * CHECKPOINT_MS;
export const DAY_MS = 86_400_000;

export function localDateKey(time: number): string {
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** Splits [start, end) into local calendar days, so sessions crossing midnight are credited to both dates. */
export function splitByLocalDay(start: number, end: number): UsageSlice[] {
  const slices: UsageSlice[] = [];
  let cursor = start;
  while (cursor < end) {
    const date = new Date(cursor);
    const nextMidnight = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
    const stop = Math.min(end, nextMidnight > cursor ? nextMidnight : end);
    const key = localDateKey(cursor);
    const last = slices[slices.length - 1];
    if (last?.date === key) last.ms += stop - cursor; else slices.push({ date: key, ms: stop - cursor });
    cursor = stop;
  }
  return slices;
}

export class UsageTracker {
  private activeSince: number | null = null;
  private writes: Promise<void> = Promise.resolve();

  private readonly store: UsageStore;
  private readonly now: () => number;

  constructor(store: UsageStore, now: () => number = Date.now) { this.store = store; this.now = now; }

  get isActive(): boolean { return this.activeSince !== null; }

  /** App became visible. Repeated `active` events never open a second, overlapping session. */
  resume(): void {
    if (this.activeSince === null) this.activeSince = this.now();
  }

  /** App left the foreground (background, inactive, locked screen). Flushes elapsed time. */
  pause(): Promise<void> {
    if (this.activeSince === null) return this.writes;
    const result = this.commit(this.now());
    this.activeSince = null;
    return result;
  }

  /** Periodic save while foregrounded; the open session continues from now. */
  checkpoint(): Promise<void> {
    if (this.activeSince === null) return this.writes;
    const now = this.now();
    const result = this.commit(now);
    this.activeSince = now;
    return result;
  }

  /** Waits until queued SQLite writes have finished (used by tests and shutdown). */
  settle(): Promise<void> { return this.writes; }

  private commit(now: number): Promise<void> {
    const start = this.activeSince;
    if (start === null || now <= start) return this.writes; // clock moved backwards: drop the interval
    const end = Math.min(now, start + MAX_SEGMENT_MS);
    const slices = splitByLocalDay(start, end);
    this.writes = this.writes.then(() => this.store.add(slices, now)).catch(() => undefined);
    return this.writes;
  }
}
