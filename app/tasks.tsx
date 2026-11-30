import { format, currentMessage as msg, useTranslation } from '@/localization/useLanguage';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { CheckCircle2, Circle, ListTodo } from 'lucide-react-native';
import { AppScreen, Card, usePaletteStyles, useAppAppearance, ThemedText as Text, ThemedView as View } from '@/components/ui';

import type { Palette } from '@/services/appearance';

type Task = { id: string; task_date: string; title: string; completed: number; due_time: string | null };
type Filter = 'all' | 'open' | 'done';

export default function TasksScreen() {
  const t = useTranslation();
  const db = useSQLiteContext();
  const { palette } = useAppAppearance();
  const styles = usePaletteStyles(createStyles);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const refresh = useCallback(async () => {
    setTasks(await db.getAllAsync<Task>('SELECT id,task_date,title,completed,due_time FROM tasks ORDER BY task_date DESC, completed ASC, due_time ASC, sort_order ASC'));
  }, [db]);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  const shown = useMemo(() => tasks.filter((task) => filter === 'all' || (filter === 'done' ? Boolean(task.completed) : !task.completed)), [tasks, filter]);
  const filters: [Filter, string][] = [['all', msg('uiSeeAll')], ['open', msg('uiIncomplete')], ['done', msg('uiCompleted')]];
  return <AppScreen title={t('allTasks')} subtitle={format('taskCount', shown.length)}>
    <View style={styles.filters}>{filters.map(([key, label]) => <Pressable key={key} onPress={() => setFilter(key)} style={[styles.filter, { backgroundColor: filter === key ? palette.selectedBackground : palette.accentSoft }]} accessibilityRole="button" accessibilityState={{ selected: filter === key }}><Text style={[styles.filterText, { color: filter === key ? palette.selectedText : palette.ink }]}>{label}</Text></Pressable>)}</View>
    {shown.map((task) => <Pressable key={task.id} onPress={() => router.push({ pathname: '/task/[id]', params: { id: task.id } })} accessibilityRole="button" accessibilityLabel={`${task.title}, ${task.task_date}${task.completed ? msg('uiCompletedLabel') : msg('uiIncompleteLabel')}`}><Card style={styles.row}><View style={[styles.icon, { backgroundColor: palette.accentSoft }]}>{task.completed ? <CheckCircle2 size={19} color={palette.green} /> : <Circle size={19} color={palette.accent} />}</View><View style={{ flex: 1 }}><Text style={[styles.title, { color: palette.ink }, Boolean(task.completed) && { color: palette.muted, textDecorationLine: 'line-through' }]}>{task.title}</Text><Text style={[styles.meta, { color: palette.muted }]}>{task.task_date}{task.due_time ? ` · ${task.due_time}` : ''}</Text></View></Card></Pressable>)}
    {!shown.length ? <Card style={styles.empty}><ListTodo size={24} color={palette.muted} /><Text style={styles.meta}>{msg('uiNoTasksMatchThisFilter')}</Text></Card> : null}
  </AppScreen>;
}

const createStyles = (palette: Palette) => StyleSheet.create({ filters: { flexDirection: 'row', gap: 7, marginBottom: 14 }, filter: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 13, borderRadius: 13, backgroundColor: palette.accentSoft }, filterText: { color: palette.muted, fontSize: 12, fontWeight: '600' }, row: { flexDirection: 'row', alignItems: 'center', gap: 11, marginBottom: 8, minHeight: 64 }, icon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: palette.iconContainer }, title: { color: palette.ink, fontWeight: '700', fontSize: 14 }, done: { color: palette.muted, textDecorationLine: 'line-through' }, meta: { color: palette.muted, fontSize: 11, marginTop: 4 }, empty: { alignItems: 'center', gap: 10, padding: 24 } });
