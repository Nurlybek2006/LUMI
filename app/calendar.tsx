import { format, currentMessage as msg, useLanguage, useTranslation } from '@/localization/useLanguage';
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, TouchableOpacity } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { ArrowLeft, ArrowRight, BookOpen, CalendarDays, CheckCircle2, Circle, Plus } from 'lucide-react-native';
import { AppScreen, Card, PrimaryButton, useAppAppearance, ThemedText as Text, ThemedView as View } from '@/components/ui';
import { addLocalDays, localDate } from '@/utils/core';
import { isLocalDateKey, monthGrid, moveCalendarSelection, visibleCalendarDates, weekStart, type CalendarMode } from '@/utils/calendar';

import { readCalendarActivity, type DayActivity } from '@/database/calendarActivity';


const emptyActivity = (): DayActivity => ({ entries: [], tasks: [] });

export default function CalendarScreen() {
  const t = useTranslation();
  const locale = useLanguage(s => s.language);
  const weekday = new Intl.DateTimeFormat(locale, { weekday:'short' });
  const weekDays = Array.from({length:7}, (_,i) => weekday.format(new Date(2024,0,1+i)));
  const db = useSQLiteContext();
  const params = useLocalSearchParams<{ date?: string }>();
  const { palette } = useAppAppearance();
  const [mode, setMode] = useState<CalendarMode>('month');
  const [selected, setSelected] = useState(() => isLocalDateKey(params.date) ? params.date : localDate());
  const month = selected.slice(0, 7);
  const [activity, setActivity] = useState<Record<string, DayActivity>>({});
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retry, setRetry] = useState(0);
  const dates = useMemo(() => visibleCalendarDates(mode, selected, month), [mode, month, selected]);
  const rangeStart = dates[0] ?? localDate();
  const rangeEnd = dates.at(-1) ?? rangeStart;
  useFocusEffect(useCallback(() => {
    let active = true;
    setStatus('loading');
    void readCalendarActivity(db, rangeStart, rangeEnd).then((days) => {
      if (active) { setActivity(days); setStatus('ready'); }
    }).catch((error: unknown) => {
      if (active) {
        if (__DEV__) console.error('[LUMI calendar]', error);
        setStatus('error');
      }
    });
    return () => { active = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- retry is an explicit refetch signal from the error card.
  }, [db, rangeStart, rangeEnd, retry]));

  const movePeriod = (delta: -1 | 1) => setSelected((date) => moveCalendarSelection(date, mode, delta));
  const openPlanner = (notebookId?: string, add = false) => router.push({ pathname: '/planner-day', params: { date: selected, ...(notebookId ? { notebookId } : {}), ...(add ? { add: '1' } : {}) } });
  const openJournal = (notebookId?: string) => router.push({ pathname: '/journal-day', params: { date: selected, ...(notebookId ? { notebookId } : {}) } });
  const selectedActivity = activity[selected] ?? emptyActivity();
  const periodTitle = mode === 'month'
    ? new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(new Date(`${month}-15T12:00:00`))
    : `${new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(new Date(`${weekStart(selected)}T12:00:00`))} – ${new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${addLocalDays(weekStart(selected), 6)}T12:00:00`))}`;
  const visibleGrid = mode === 'month' ? monthGrid(month) : dates;

  return <AppScreen title={t('calendar')} subtitle={msg('uiViewYourJournalAndPlansTogether')} right={<TouchableOpacity style={[styles.todayButton, { backgroundColor: palette.accentSoft }]} onPress={() => setSelected(localDate())} accessibilityRole="button"><Text style={[styles.todayText, { color: palette.ink }]}>{t('today')}</Text></TouchableOpacity>}>
    <View style={[styles.modeSwitch, { backgroundColor: palette.accentSoft }]}>
      {(['week', 'month'] as const).map((value) => <TouchableOpacity key={value} onPress={() => setMode(value)} style={[styles.modeButton, mode === value ? { backgroundColor: palette.paper } : null]} accessibilityRole="button" accessibilityState={{ selected: mode === value }}><Text style={[styles.modeText, { color: mode === value ? palette.ink : palette.muted }]}>{value === 'week' ? t('week') : t('month')}</Text></TouchableOpacity>)}
    </View>
    <Card style={styles.calendarCard}>
      <View style={styles.monthBar}><TouchableOpacity onPress={() => movePeriod(-1)} style={[styles.monthArrow, { backgroundColor: palette.accentSoft }]} accessibilityRole="button" accessibilityLabel={msg('uiPreviousPeriod')}><ArrowLeft size={17} color={palette.ink} /></TouchableOpacity><Text style={[styles.monthTitle, { color: palette.ink }]}>{periodTitle}</Text><TouchableOpacity onPress={() => movePeriod(1)} style={[styles.monthArrow, { backgroundColor: palette.accentSoft }]} accessibilityRole="button" accessibilityLabel={msg('uiNextPeriod')}><ArrowRight size={17} color={palette.ink} /></TouchableOpacity></View>
      <View style={styles.grid}>{weekDays.map((day) => <Text key={day} style={[styles.weekday, { color: palette.muted }]}>{day}</Text>)}</View>
      <View style={styles.grid}>{visibleGrid.map((date, index) => {
        if (date === null) return <View key={`blank-${index}`} style={styles.dayCell} />;
        const day = Number(date.slice(-2)); const item = status === 'ready' ? activity[date] : undefined; const isToday = date === localDate(); const isSelected = date === selected;
        return <TouchableOpacity key={date} onPress={() => setSelected(date)} style={styles.dayCell} accessibilityRole="button" accessibilityState={{ selected: isSelected }} accessibilityLabel={`${date}${item?.tasks.length ? format('calendarTasks', item.tasks.length) : ''}${item?.entries.length ? msg('uiHasJournalEntry') : ''}`}>
          <View style={[styles.dayNumber, { backgroundColor: isSelected ? palette.selectedBackground : 'transparent', borderColor: isToday ? palette.accent : 'transparent' }, isToday ? styles.todayCircle : null]}><Text style={[styles.dayText, { color: isSelected ? palette.selectedText : isToday ? palette.accent : palette.ink, fontWeight: isToday || isSelected ? '800' : '500' }]}>{day}</Text></View>
          <View style={styles.dots}>{item?.entries.length ? <View style={[styles.dot, { backgroundColor: palette.accent }]} /> : null}{item?.tasks.some((task) => !task.completed) ? <View style={[styles.dot, { backgroundColor: palette.green }]} /> : null}{item?.tasks.some((task) => task.completed) ? <View style={[styles.dot, { backgroundColor: palette.muted }]} /> : null}</View>
        </TouchableOpacity>;
      })}</View>
    </Card>
    <View style={styles.legend}><View style={styles.legendItem}><View style={[styles.dot, { backgroundColor: palette.accent }]} /><Text style={[styles.legendText, { color: palette.muted }]}>{t('journal')}</Text></View><View style={styles.legendItem}><View style={[styles.dot, { backgroundColor: palette.green }]} /><Text style={[styles.legendText, { color: palette.muted }]}>{t('task')}</Text></View><View style={styles.legendItem}><View style={[styles.dot, { backgroundColor: palette.muted }]} /><Text style={[styles.legendText, { color: palette.muted }]}>{msg('uiCompleted')}</Text></View></View>
    <Text style={[styles.sectionTitle, { color: palette.ink }]}>{new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', weekday: 'long', year: 'numeric' }).format(new Date(`${selected}T12:00:00`))}</Text>
    {status === 'loading' ? <Text style={[styles.loading, { color: palette.muted }]}>{msg('uiLoadingDays')}</Text> : status === 'error' ? <Card><Text style={{ color: palette.danger }}>{msg('uiCouldNotLoadCalendar')}</Text><PrimaryButton title={msg('uiReload')} onPress={() => setRetry((value) => value + 1)} /></Card> : <Card style={styles.selectedCard}>
      <View style={styles.detailHeading}><CalendarDays size={17} color={palette.accent} /><Text style={[styles.activityTitle, { color: palette.ink }]}>{msg('uiJournalEntries')}</Text></View>
      {selectedActivity.entries.length ? selectedActivity.entries.map((entry) => <TouchableOpacity key={entry.id} style={[styles.activityRow, { borderBottomColor: palette.line }]} onPress={() => openJournal(entry.notebook_id)}><View style={[styles.activityIcon, { backgroundColor: palette.accentSoft }]}><BookOpen size={17} color={palette.accent} /></View><View style={{ flex: 1 }}><Text style={[styles.activityTitle, { color: palette.ink }]}>{entry.title || msg('uiUntitledEntry')}</Text><Text style={[styles.activitySub, { color: palette.muted }]}>{msg('uiGoToJournal')}</Text></View><ArrowRight size={17} color={palette.muted} /></TouchableOpacity>) : <Text style={[styles.emptyText, { color: palette.muted }]}>{msg('uiNoEntriesForThisDay')}</Text>}
      <View style={styles.detailHeading}><CheckCircle2 size={17} color={palette.green} /><Text style={[styles.activityTitle, { color: palette.ink }]}>{msg('uiTasksLabel') + " "}{selectedActivity.tasks.filter((task) => task.completed).length}/{selectedActivity.tasks.length}</Text></View>
      {selectedActivity.tasks.length ? selectedActivity.tasks.map((task) => <TouchableOpacity key={task.id} style={[styles.taskRow, { borderBottomColor: palette.line }]} onPress={() => router.push({ pathname: '/task/[id]', params: { id: task.id } })}><View style={{ width: 23 }}>{task.completed ? <CheckCircle2 size={18} color={palette.green} /> : <Circle size={18} color={palette.muted} />}</View><Text style={[styles.taskTitle, { color: palette.ink }, task.completed ? styles.completedTask : null]}>{task.title}</Text>{task.due_time ? <Text style={[styles.taskTime, { color: palette.muted }]}>{task.due_time}</Text> : null}</TouchableOpacity>) : <Text style={[styles.emptyText, { color: palette.muted }]}>{msg('uiNoTasksForThisDay')}</Text>}
      <View style={styles.actions}><TouchableOpacity onPress={() => openPlanner(undefined, true)} style={[styles.actionButton, { backgroundColor: palette.accentSoft }]}><Plus size={15} color={palette.accent} /><Text style={[styles.actionText, { color: palette.ink }]}>{t('addTask')}</Text></TouchableOpacity><TouchableOpacity onPress={() => openJournal()} style={[styles.actionButton, { backgroundColor: palette.accentSoft }]}><BookOpen size={15} color={palette.accent} /><Text style={[styles.actionText, { color: palette.ink }]}>{msg('uiOpenJournal')}</Text></TouchableOpacity></View>
    </Card>}
    <PrimaryButton title={msg('uiOpenDayPlanner')} onPress={() => openPlanner()} style={{ marginTop: 12 }} />
  </AppScreen>;
}

const styles = StyleSheet.create({ todayButton: { minHeight: 48, justifyContent: 'center', paddingVertical: 9, paddingHorizontal: 13, borderRadius: 12 }, todayText: { fontSize: 12, fontWeight: '700' }, modeSwitch: { flexDirection: 'row', alignSelf: 'center', borderRadius: 12, padding: 4, marginBottom: 12, gap: 4 }, modeButton: { minHeight: 48, justifyContent: 'center', minWidth: 82, alignItems: 'center', paddingVertical: 8, paddingHorizontal: 15, borderRadius: 9 }, modeText: { fontSize: 12, fontWeight: '700' }, calendarCard: { paddingHorizontal: 10, paddingVertical: 15 }, monthBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }, monthArrow: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }, monthTitle: { fontFamily: 'serif', fontSize: 18, textTransform: 'capitalize', fontWeight: '700' }, grid: { flexDirection: 'row', flexWrap: 'wrap' }, weekday: { width: `${100 / 7}%`, textAlign: 'center', fontSize: 10, fontWeight: '700', paddingBottom: 8 }, dayCell: { width: `${100 / 7}%`, height: 48, alignItems: 'center', justifyContent: 'center' }, dayNumber: { width: 31, height: 31, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1 }, todayCircle: { borderWidth: 1 }, dayText: { fontSize: 12 }, dots: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 7 }, dot: { width: 4, height: 4, borderRadius: 2 }, legend: { flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 12 }, legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 }, legendText: { fontSize: 9 }, sectionTitle: { fontFamily: 'serif', fontSize: 17, fontWeight: '700', marginTop: 9, marginBottom: 10, textTransform: 'capitalize' }, selectedCard: { paddingVertical: 8 }, detailHeading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 9, paddingBottom: 4 }, activityRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth }, activityIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' }, activityTitle: { fontSize: 13, fontWeight: '700' }, activitySub: { fontSize: 10, marginTop: 3 }, taskRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, borderBottomWidth: StyleSheet.hairlineWidth }, taskTitle: { flex: 1, fontSize: 12 }, completedTask: { textDecorationLine: 'line-through', opacity: 0.75 }, taskTime: { fontSize: 10 }, emptyText: { fontSize: 11, paddingVertical: 9 }, actions: { flexDirection: 'row', gap: 8, paddingTop: 12 }, actionButton: { minHeight: 48, flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderRadius: 11, paddingHorizontal: 6 }, actionText: { fontSize: 10, fontWeight: '700' }, loading: { fontSize: 10, textAlign: 'center', marginTop: 8 } });
