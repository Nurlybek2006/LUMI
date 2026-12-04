import { currentMessage as msg } from '../localization/useLanguage.ts';
import type { SQLiteDatabase } from 'expo-sqlite';
import { planReminders, type ReminderTask } from '@/utils/reminderPlan';
import { getNotificationChannelAsync, getAllScheduledNotificationsAsync, cancelScheduledNotificationAsync, AndroidImportance, getPermissionsAsync, requestPermissionsAsync, scheduleNotificationAsync, SchedulableTriggerInputTypes, setNotificationChannelAsync, setNotificationHandler } from 'expo-notifications';
import { Platform } from 'react-native';

setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }) });

export async function scheduleDailyReminder(): Promise<string> {
  if (Platform.OS === 'android') await setNotificationChannelAsync('lumi-reminders', { name: 'LUMI', importance: AndroidImportance.DEFAULT });
  const permissions = await getPermissionsAsync();
  const requested = permissions.granted ? permissions : await requestPermissionsAsync();
  if (!requested.granted) throw new Error(msg('permissionDenied'));
  return scheduleNotificationAsync({
    identifier: 'lumi-daily',
    content: { title: msg('dailyTitle'), body: msg('dailyBody') },
    trigger: { type: SchedulableTriggerInputTypes.DAILY, hour: 20, minute: 30, ...(Platform.OS === 'android' ? { channelId: 'lumi-reminders' } : {}) }
  });
}
async function ensurePlannerChannel() {
  if (Platform.OS === 'android') await setNotificationChannelAsync('planner', { name: 'LUMI Planner', importance: AndroidImportance.DEFAULT });
}

async function channelEnabled() {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 26) return true;
  const channel = await getNotificationChannelAsync('planner');
  return Boolean(channel && channel.importance !== AndroidImportance.NONE);
}

export async function requestTaskPermission() {
  await ensurePlannerChannel();
  const current = await getPermissionsAsync();
  return (current.granted || (current.canAskAgain && (await requestPermissionsAsync()).granted)) && await channelEnabled();
}

let pending = Promise.resolve();
export function syncTaskReminders(db: SQLiteDatabase) {
  const sync = async () => {
    const scheduled = (await getAllScheduledNotificationsAsync()).map(n => ({ identifier: n.identifier, fireAt: n.content.data?.fireAt, body: n.content.body }));
    const tasks = await db.getAllAsync<ReminderTask>('SELECT id,reminder_id,title,task_date,due_time FROM tasks WHERE reminder_id IS NOT NULL AND completed=0');
    if (tasks.length) await ensurePlannerChannel();
    const allowed = (await getPermissionsAsync()).granted && await channelEnabled();
    const plan = planReminders(tasks, scheduled, allowed, Date.now());
    const cancellations = await Promise.allSettled(plan.cancel.map(identifier => cancelScheduledNotificationAsync(identifier)));
    const schedules = await Promise.allSettled(plan.schedule.map(async ({ task, when }) => {
      try {
        await scheduleNotificationAsync({
          identifier: task.reminder_id,
          content: { title: 'LUMI', body: task.title, data: { taskId: task.id, fireAt: when.getTime() } },
          trigger: { type: SchedulableTriggerInputTypes.DATE, date: when, channelId: 'planner' }
        });
      } catch (error) {
        // Expo may have persisted the request before the Android alarm failed.
        await cancelScheduledNotificationAsync(task.reminder_id).catch(() => { });
        throw error;
      }
    }));
    const failure = [...cancellations, ...schedules].find(result => result.status === 'rejected');
    if (failure?.status === 'rejected') throw failure.reason;
    return allowed;
  };
  const result = pending.then(sync);
  pending = result.then(() => { }, () => { });
  return result;
}
