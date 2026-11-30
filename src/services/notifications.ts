import type { SQLiteDatabase } from 'expo-sqlite';
import { planReminders, type ReminderTask } from '@/utils/reminderPlan';
import { getAllScheduledNotificationsAsync, cancelScheduledNotificationAsync, AndroidImportance, getPermissionsAsync, requestPermissionsAsync, scheduleNotificationAsync, SchedulableTriggerInputTypes, setNotificationChannelAsync, setNotificationHandler } from 'expo-notifications';
import { Platform } from 'react-native';

setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }) });

export async function scheduleDailyReminder(): Promise<string> {
  if (Platform.OS === 'android') await setNotificationChannelAsync('lumi-reminders', { name:'LUMI', importance:AndroidImportance.DEFAULT });
  const permissions = await getPermissionsAsync();
  const requested = permissions.granted ? permissions : await requestPermissionsAsync();
  if (!requested.granted) throw new Error('Еске салуға рұқсат берілмеді. Құрылғы баптауынан қосыңыз.');
  return scheduleNotificationAsync({
    identifier:'lumi-daily',
    content: { title: 'LUMI — өзіңізге бір сәт', body: 'Бүгінгі ойыңызды жазып, ертеңгі жоспарыңызды қараңыз.' },
    trigger: { type: SchedulableTriggerInputTypes.DAILY, hour: 20, minute: 30, ...(Platform.OS === 'android' ? { channelId: 'lumi-reminders' } : {}) }
  });
}
export async function requestTaskPermission() {
  if (Platform.OS === 'android') await setNotificationChannelAsync('planner', { name: 'LUMI Planner', importance: AndroidImportance.DEFAULT });
  const current = await getPermissionsAsync();
  return current.granted || (current.canAskAgain && (await requestPermissionsAsync()).granted);
}

let pending = Promise.resolve();
export function syncTaskReminders(db: SQLiteDatabase) {
  const sync = async () => {
    const allowed = (await getPermissionsAsync()).granted;
    const scheduled = (await getAllScheduledNotificationsAsync()).map(n => ({identifier:n.identifier, fireAt:n.content.data?.fireAt, body:n.content.body}));
    const tasks = await db.getAllAsync<ReminderTask>('SELECT id,reminder_id,title,task_date,due_time FROM tasks WHERE reminder_id IS NOT NULL AND completed=0');
    const plan = planReminders(tasks,scheduled,allowed,Date.now());
    for (const identifier of plan.cancel) await cancelScheduledNotificationAsync(identifier);
    for (const { task, when } of plan.schedule) {
      await scheduleNotificationAsync({ identifier:task.reminder_id, content:{ title:'LUMI', body:task.title,data:{ taskId:task.id,fireAt:when.getTime() } }, trigger:{type:SchedulableTriggerInputTypes.DATE,date:when,channelId:'planner'} });
    }

  };
  pending = pending.catch(() => {}).then(sync);
  return pending;
}
