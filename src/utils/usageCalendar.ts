// Calendar heatmap and duration helpers for the Statistics screen.

export type HeatLevel = 0 | 1 | 2 | 3 | 4;
export type HeatCell = { date: string; ms: number; level: HeatLevel; future: boolean } | null;
export type WeekStart = 0 | 1; // 0 = Sunday, 1 = Monday

const MINUTE = 60_000;

/** Activity buckets: none, under 15 min, under 45 min, under 1.5 h, 1.5 h or more. */
export function usageLevel(ms: number): HeatLevel {
  if (!(ms > 0)) return 0;
  if (ms < 15 * MINUTE) return 1;
  if (ms < 45 * MINUTE) return 2;
  if (ms < 90 * MINUTE) return 3;
  return 4;
}

export function weekStartFor(language: string): WeekStart {
  // Sunday-first matches common English (US) and Portuguese (BR) calendars; elsewhere Monday.
  return language === 'en' || language === 'pt' ? 0 : 1;
}

export function daysInMonth(monthKey: string): number {
  const [year, month] = monthKey.split('-').map(Number);
  return new Date(year ?? 2000, month ?? 1, 0, 12).getDate();
}

/**
 * Builds a GitHub-style grid for one month: `columns[week][weekdayRow]`, 7 rows per column.
 * Cells outside the month are `null`; dates after `today` are marked `future` and never carry activity.
 */
export function monthHeatmap(monthKey: string, totals: Record<string, number>, today: string, weekStart: WeekStart): HeatCell[][] {
  const [year, month] = monthKey.split('-').map(Number);
  const first = new Date(year ?? 2000, (month ?? 1) - 1, 1, 12).getDay();
  const offset = (first - weekStart + 7) % 7;
  const count = daysInMonth(monthKey);
  const cells: HeatCell[] = Array.from({ length: offset }, () => null);
  for (let day = 1; day <= count; day += 1) {
    const date = `${monthKey}-${String(day).padStart(2, '0')}`;
    const future = date > today;
    const ms = future ? 0 : Math.max(0, totals[date] ?? 0);
    cells.push({ date, ms, level: usageLevel(ms), future });
  }
  while (cells.length % 7) cells.push(null);
  const columns: HeatCell[][] = [];
  for (let index = 0; index < cells.length; index += 7) columns.push(cells.slice(index, index + 7));
  return columns;
}

export type MonthUsageSummary = { total: number; activeDays: number; trackedDays: number; average: number };

/** Total and per-day average over days that were actually trackable (not future, not before tracking began). */
export function summarizeMonth(monthKey: string, totals: Record<string, number>, today: string, trackedSince: string | null): MonthUsageSummary {
  let total = 0; let activeDays = 0; let trackedDays = 0;
  for (let day = 1; day <= daysInMonth(monthKey); day += 1) {
    const date = `${monthKey}-${String(day).padStart(2, '0')}`;
    const ms = Math.max(0, totals[date] ?? 0);
    if (date > today) break;
    if (ms > 0) activeDays += 1;
    if (ms > 0 || !trackedSince || date >= trackedSince) trackedDays += 1;
    total += ms;
  }
  return { total, activeDays, trackedDays, average: trackedDays ? Math.floor(total / trackedDays) : 0 };
}

const units = {
  kk: { hour: 'сағ', minute: 'мин', underMinute: '<1 мин' },
  ru: { hour: 'ч', minute: 'мин', underMinute: '<1 мин' },
  en: { hour: 'hr', minute: 'min', underMinute: '<1 min' }
} as const;

/** Readable duration that never rounds up: 0 → "0 min", 40 s → "<1 min", 91 min → "1 hr 31 min". */
export function formatDuration(language: string, ms: number): string {
  const unit = language === 'kk' ? units.kk : language === 'ru' ? units.ru : units.en;
  const safe = Number.isFinite(ms) && ms > 0 ? ms : 0;
  if (safe > 0 && safe < MINUTE) return unit.underMinute;
  const minutes = Math.floor(safe / MINUTE);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} ${unit.minute}`;
  return rest ? `${hours} ${unit.hour} ${rest} ${unit.minute}` : `${hours} ${unit.hour}`;
}
