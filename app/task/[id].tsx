import { currentMessage as msg, useTranslation } from '@/localization/useLanguage';
import { useCallback, useState } from 'react';
import { TouchableOpacity } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { CalendarDays, Edit3 } from 'lucide-react-native';
import { AppScreen, Card, ThemedText as Text, useAppAppearance, ThemedView as View } from '@/components/ui';
import { getTask } from '@/database/repository';
import type { PlannerTask } from '@/types/models';

export default function TaskReader() {
  const t = useTranslation();
  const { palette } = useAppAppearance();
  const { id } = useLocalSearchParams<{ id: string }>(); const db = useSQLiteContext(); const [task, setTask] = useState<PlannerTask | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  useFocusEffect(useCallback(() => {
    let active = true;
    void getTask(db, id).then((row) => {
      if (active) { setTask(row); setStatus('ready'); }
    }).catch(() => { if (active) setStatus('error'); });
    return () => { active = false; };
  }, [db, id]));
  if (status !== 'ready') return <AppScreen title={t('task')} subtitle={status === 'error' ? msg('uiCouldNotLoadTask') : t('loading')} />;
  if (!task) return <AppScreen title={t('task')} subtitle={msg('uiTaskNotFound')} />;
  return <AppScreen title={t('task')} subtitle={task.completed ? msg('uiDone') : msg('uiIncomplete')} right={<TouchableOpacity accessibilityRole="button" accessibilityLabel={msg('uiEditInPlanner')} style={{ width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.iconContainer }} onPress={() => router.push({ pathname: '/planner-day', params: { date: task.date, taskId: task.id, ...(task.notebookId ? { notebookId: task.notebookId } : {}) } })}><Edit3 size={17} color={palette.ink} /></TouchableOpacity>}>
    <Card style={{ marginTop: 12, padding: 18 }}><Text style={{ color: palette.ink, fontFamily: 'serif', fontSize: 24, fontWeight: '700' }}>{task.title}</Text><View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 15 }}><CalendarDays size={16} color={palette.accent} /><Text style={{ color: palette.muted }}>{task.date}{task.dueTime ? ` · ${task.dueTime}` : ''}</Text></View><Text style={{ color: palette.accent, marginTop: 11 }}>{task.completed ? msg('uiDone') : msg('uiIncomplete')}</Text><Text style={{ color: palette.muted, marginTop: 7 }}>{msg('uiPriority') + " "}{task.priority}</Text></Card>
  </AppScreen>;
}
