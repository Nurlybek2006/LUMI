import type { SQLiteDatabase } from 'expo-sqlite';

type CalendarEntry = { id: string; title: string; entry_date: string; notebook_id: string };
type CalendarTask = { id: string; title: string; task_date: string; completed: number; due_time: string | null };
export type DayActivity = { entries: CalendarEntry[]; tasks: CalendarTask[] };

export async function readCalendarActivity(db: Pick<SQLiteDatabase, 'getAllAsync'>, from: string, through: string) {
  const [entries, tasks] = await Promise.all([
    db.getAllAsync<CalendarEntry>('SELECT id,entry_date,title,notebook_id FROM entries WHERE entry_date BETWEEN ? AND ? ORDER BY entry_date,updated_at DESC', from, through),
    db.getAllAsync<CalendarTask>('SELECT id,task_date,title,completed,due_time FROM tasks WHERE task_date BETWEEN ? AND ? ORDER BY task_date,sort_order,created_at', from, through)
  ]);
  const days: Record<string, DayActivity> = {};
  const day = (date: string) => days[date] ??= { entries: [], tasks: [] };
  for (const entry of entries) day(entry.entry_date).entries.push(entry);
  for (const task of tasks) day(task.task_date).tasks.push(task);
  return days;
}
