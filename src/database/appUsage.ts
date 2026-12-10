import type { SQLiteDatabase } from 'expo-sqlite';
import type { UsageSlice } from '../services/usageTracker.ts';
import { DAY_MS, localDateKey } from '../services/usageTracker.ts';

type UsageDb = Pick<SQLiteDatabase, 'runAsync'>;

export const USAGE_STARTED_KEY = 'usage_tracking_started_on';

/**
 * Adds foreground time per local date with one multi-row upsert. A single statement is atomic
 * without an explicit transaction, so it can never collide with autosave or import transactions.
 * The primary key keeps exactly one row per date.
 */
export async function addUsage(db: UsageDb, slices: UsageSlice[], now: number): Promise<void> {
  const merged = new Map<string, number>();
  for (const slice of slices) {
    if (slice.ms > 0 && /^\d{4}-\d{2}-\d{2}$/u.test(slice.date)) merged.set(slice.date, (merged.get(slice.date) ?? 0) + slice.ms);
  }
  if (!merged.size) return;
  const stamp = new Date(now).toISOString();
  const params: (string | number)[] = [];
  for (const [date, ms] of merged) params.push(date, Math.min(DAY_MS, Math.round(ms)), stamp);
  await db.runAsync(`INSERT INTO app_usage_daily(usage_date,foreground_ms,updated_at) VALUES ${Array.from(merged, () => '(?,?,?)').join(',')}
    ON CONFLICT(usage_date) DO UPDATE SET foreground_ms=MIN(${DAY_MS}, foreground_ms + excluded.foreground_ms), updated_at=excluded.updated_at`, ...params);
}

/** Totals keyed by local date, inclusive range. Uses the primary key for an efficient range scan. */
export async function readUsage(db: Pick<SQLiteDatabase, 'getAllAsync'>, from: string, through: string): Promise<Record<string, number>> {
  const rows = await db.getAllAsync<{ usage_date: string; foreground_ms: number }>(
    'SELECT usage_date,foreground_ms FROM app_usage_daily WHERE usage_date BETWEEN ? AND ? ORDER BY usage_date', from, through);
  const totals: Record<string, number> = {};
  for (const row of rows) totals[row.usage_date] = Number(row.foreground_ms) || 0;
  return totals;
}

/** Records the first day tracking was available, once. Earlier days have no data by definition. */
export async function ensureUsageStartDate(db: Pick<SQLiteDatabase, 'runAsync' | 'getFirstAsync'>, now: number): Promise<string> {
  await db.runAsync('INSERT OR IGNORE INTO app_settings(key,value) VALUES(?,?)', USAGE_STARTED_KEY, localDateKey(now));
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key=?', USAGE_STARTED_KEY);
  return row?.value ?? localDateKey(now);
}

/** First day with tracking available: the recorded start date or the earliest stored day, whichever is older. */
export async function readUsageStartDate(db: Pick<SQLiteDatabase, 'getFirstAsync'>): Promise<string | null> {
  const row = await db.getFirstAsync<{ started: string | null; first: string | null }>(
    'SELECT (SELECT value FROM app_settings WHERE key=?) AS started, (SELECT MIN(usage_date) FROM app_usage_daily) AS first', USAGE_STARTED_KEY);
  const dates = [row?.started, row?.first].filter((value): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value));
  return dates.length ? dates.sort()[0]! : null;
}
