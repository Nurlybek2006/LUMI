import { reminderDate } from './taskTime.ts';

export interface ReminderTask { id:string; reminder_id:string; task_date:string; due_time:string|null; title:string }
export interface ScheduledTask { identifier:string; fireAt:unknown; body:string|null }
export function planReminders(tasks:ReminderTask[], scheduled:ScheduledTask[], allowed:boolean, now:number) {
  const existing = new Map(scheduled.filter(item => item.identifier.startsWith('lumi-task-')).map(item => [item.identifier,item]));
  const schedule:{task:ReminderTask;when:Date}[] = [];
  for (const task of tasks) {
    const when = reminderDate(task.task_date,task.due_time);
    if (!allowed || !when || when.getTime() <= now) continue;
    const old = existing.get(task.reminder_id);
    existing.delete(task.reminder_id);
    if (old?.fireAt !== when.getTime() || old.body !== task.title) schedule.push({task,when});
  }
  return { schedule, cancel:[...existing.keys()] };
}
