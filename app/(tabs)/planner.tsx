import { noun, format, currentMessage as msg, useLanguage, useTranslation } from '@/localization/useLanguage';
import { useCallback, useRef, useState } from 'react';
import { TimeControl } from '@/components/TimeControl';
import { parseTime, reminderTiming } from '@/utils/taskTime';
import { requestTaskPermission, syncTaskReminders } from '@/services/notifications';
import { FlatList, Keyboard, Linking, Switch, StyleSheet, TouchableOpacity } from 'react-native';
import { useFocusEffect, useLocalSearchParams, usePathname, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Circle, Clock3, CopyPlus, ListTodo, Plus, Star } from 'lucide-react-native';
import { AppScreen, Card, PrimaryButton, TextField, ThemedText as Text, useAppAppearance, usePaletteStyles, ThemedView as View } from '@/components/ui';
import type { Palette } from '@/services/appearance';
import { addTask, deleteTask, listTasks, moveTask, reorderTask, updateTask } from '@/database/repository';
import { addLocalDays, localDate } from '@/utils/core';
import { isLocalDateKey } from '@/utils/calendar';
import type { PlannerTask } from '@/types/models';
import { LumiConfirmDialog } from '@/components/LumiModal';
import { KeyboardSheet } from '@/components/KeyboardSheet';

export default function PlannerScreen() {
  const params = useLocalSearchParams<{ date?: string; notebookId?: string; add?: string; taskId?: string }>();
  const initialDate = isLocalDateKey(params.date) ? params.date : localDate();
  const dayView = usePathname() === '/planner-day';
  const notebookId = params.notebookId ?? (dayView ? undefined : 'plans');
  return <PlannerForDate key={`${initialDate}:${notebookId}:${params.add ?? ''}:${params.taskId ?? ''}`} initialDate={initialDate} notebookId={notebookId} openAddOnMount={params.add === '1'} {...(params.taskId ? { requestedTask: params.taskId } : {})} />;
}

function PlannerForDate({ initialDate, notebookId, openAddOnMount, requestedTask }: { initialDate: string; notebookId: string | undefined; openAddOnMount: boolean; requestedTask?: string }) {
  const t = useTranslation();
  const locale = useLanguage(s => s.language);
  const { palette } = useAppAppearance();
  const styles = usePaletteStyles(createStyles);
  const db = useSQLiteContext();
  const router = useRouter();
  const [date, setDate] = useState(initialDate);
  const [loadedTasks, setLoadedTasks] = useState<{ scope: string; rows: PlannerTask[] }>();
  const [modal, setModal] = useState(openAddOnMount);
  const [editing, setEditing] = useState<PlannerTask | null>(null);
  const [title, setTitle] = useState('');
  const [time, setTime] = useState('');
  const [remind, setRemind] = useState(false);
  const [requestingPermission, setRequestingPermission] = useState(false);
  const permissionPending = useRef(false);
  const [denied, setDenied] = useState(false);
  const [priority, setPriority] = useState(0);
  const [saving, setSaving] = useState(false);
  const savePending = useRef(false);
  const [message, setMessage] = useState('');
  const [discard, setDiscard] = useState(false);
  const editOnLoad = useRef(requestedTask);
  const request = useRef(0);
  const [deleteTaskTarget, setDeleteTaskTarget] = useState<PlannerTask | null>(null);
  const [carryConfirm, setCarryConfirm] = useState(false);
  const dateTitle = date === localDate() ? t('today') : date === addLocalDays(localDate(), 1) ? t('tomorrow') : new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', weekday: 'long' }).format(new Date(`${date}T12:00:00`));

  const openEdit = useCallback((task: PlannerTask) => {
    setMessage(''); setEditing(task); setRemind(Boolean(task.reminderId)); setDenied(false); setTitle(task.title); setTime(task.dueTime ?? ''); setPriority(task.priority); setModal(true);
  }, []);
  const scope = JSON.stringify([date, notebookId]);
  const tasks = loadedTasks?.scope === scope ? loadedTasks.rows : [];
  const done = tasks.filter((task) => task.completed).length;
  const ratio = tasks.length ? done / tasks.length : 0;
  const refresh = useCallback(async () => {
    const ticket = ++request.current;
    try {
      const rows = await listTasks(db, date, notebookId);
      if (ticket !== request.current) return;
      setLoadedTasks({ scope, rows });
      if (editOnLoad.current) {
        const task = rows.find((row) => row.id === editOnLoad.current);
        editOnLoad.current = undefined;
        if (task) openEdit(task);
        else setMessage(msg('uiTaskNotFoundOnThisDate'));
      }
    } catch {
      if (ticket === request.current) setMessage(msg('uiCouldNotLoadPlanner'));
    }
  }, [db, date, notebookId, openEdit, scope]);
  useFocusEffect(useCallback(() => {
    void refresh();
    return () => { ++request.current; };
  }, [refresh]));
  const stepDate = (days: number) => setDate((value) => addLocalDays(value, days));
  const openAdd = () => { setMessage(''); setEditing(null); setRemind(false); setDenied(false); setTitle(''); setTime(''); setPriority(0); setModal(true); };
  const closeForm = () => {
    if (savePending.current || permissionPending.current) return;
    Keyboard.dismiss();
    if (remind !== Boolean(editing?.reminderId) || title !== (editing?.title ?? '') || time !== (editing?.dueTime ?? '') || priority !== (editing?.priority ?? 0)) setDiscard(true);
    else { setModal(false); setMessage(''); }
  };
  const save = async () => {
    if (!title.trim() || savePending.current || permissionPending.current) return;
    if (time && !parseTime(time)) { setMessage(msg('uiUseATimeInHhMmFormat')); return; }
    const timing = reminderTiming(date, time, editing?.reminderId ? editing.dueTime : undefined, Date.now());
    if (remind && !editing?.completed && timing === 'invalid') { setMessage(t('future')); return; }
    savePending.current = true;
    setMessage('');
    setSaving(true);
    try {
      if (editing) await updateTask(db, editing.id, { title: title.trim(), priority, remind, dueTime: time || null });
      else await addTask(db, date, title.trim(), priority, time || null, notebookId, remind);
      setModal(false); await refresh();
      try { const enabled = await syncTaskReminders(db); if (remind && !editing?.completed && timing === 'upcoming') setMessage(enabled ? t('scheduled') : t('permissionDenied')); } catch { setMessage(msg('uiTaskSavedCouldNotScheduleReminder')); }
    } catch { setMessage(msg('uiCouldNotSavePlanTryAgain')); }
    finally { savePending.current = false; setSaving(false); }
  };
  const applyChange = async (change: () => Promise<unknown>) => {
    setMessage('');
    try { await change(); }
    catch { setMessage(msg('uiCouldNotSaveChangesTryAgain')); return; }
    await refresh();
    try { await syncTaskReminders(db); }
    catch { setMessage(msg('uiTaskSavedCouldNotScheduleReminder')); }
  };
  const toggleReminder = async (enabled: boolean) => {
    if (permissionPending.current || savePending.current) return;
    setDenied(false);
    if (!enabled) { setRemind(false); return; }
    permissionPending.current = true;
    setRequestingPermission(true);
    try {
      const allowed = await requestTaskPermission();
      setRemind(allowed);
      setDenied(!allowed);
    } catch { setDenied(true); }
    finally {
      permissionPending.current = false;
      setRequestingPermission(false);
    }
  };
  const carryForward = () => {
    const unfinished = tasks.filter((task) => !task.completed);
    if (!unfinished.length) return;
    setCarryConfirm(true);
  };

  return <View style={{ flex: 1 }}><AppScreen scroll={false} title={t('dayPlan')} subtitle={format('taskProgress', tasks.length, done)} right={<TouchableOpacity onPress={() => router.push('/tasks')} style={[styles.headerButton, { backgroundColor: palette.iconContainer }]} accessibilityRole="button" accessibilityLabel={msg('uiOpenAllTasks')}><ListTodo size={18} color={palette.icon} /></TouchableOpacity>}>
    <FlatList data={tasks} keyExtractor={(task) => task.id} keyboardShouldPersistTaps="handled" initialNumToRender={10}
      ListHeaderComponent={<>
    {!modal && message ? <Text accessibilityRole="alert" style={{ color: palette.danger }}>{message}</Text> : null}
    <View style={styles.daySwitch}><TouchableOpacity accessibilityLabel={msg('uiPreviousDay')} onPress={() => stepDate(-1)} style={[styles.dayArrow, { backgroundColor: palette.iconContainer }]}><ArrowLeft size={18} color={palette.icon} /></TouchableOpacity><View style={styles.dayTitleWrap}><Text style={styles.dayTitle}>{dateTitle}</Text><Text style={styles.dayDate}>{new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${date}T12:00:00`))}</Text></View><TouchableOpacity onPress={() => stepDate(1)} style={[styles.dayArrow, { backgroundColor: palette.iconContainer }]} accessibilityLabel={msg('uiNextDay')}><ArrowRight size={18} color={palette.icon} /></TouchableOpacity></View>
    <View style={[styles.quickDays, { backgroundColor: palette.accentSurface }]}><TouchableOpacity onPress={() => setDate(localDate())} style={[styles.quickDay, date === localDate() ? [styles.quickDayActive, { backgroundColor: palette.paper }] : null]}><Text style={[styles.quickText, { color: palette.secondaryText }, date === localDate() ? styles.quickTextActive : null]}>{t('today')}</Text></TouchableOpacity><TouchableOpacity onPress={() => setDate(addLocalDays(localDate(), 1))} style={[styles.quickDay, date === addLocalDays(localDate(), 1) ? [styles.quickDayActive, { backgroundColor: palette.paper }] : null]}><Text style={[styles.quickText, { color: palette.secondaryText }, date === addLocalDays(localDate(), 1) ? styles.quickTextActive : null]}>{t('tomorrow')}</Text></TouchableOpacity><TouchableOpacity onPress={() => router.push({ pathname: '/calendar', params: { date } })} style={styles.quickDay}><Text style={[styles.quickText, { color: palette.secondaryText }]}>{t('calendar')}</Text></TouchableOpacity></View>
    <Card style={styles.progressCard} color={palette.accentSurface}><View style={styles.progressHeader}><View><Text style={styles.progressTitle}>{t('progress')}</Text><Text style={styles.progressSub}>{done} / {tasks.length} {" " + msg('uiTasksCompleted')}</Text></View><View style={[styles.progressCircle, { backgroundColor: palette.paper }]}><Text style={styles.progressPercent}>{Math.round(ratio * 100)}%</Text></View></View><View style={[styles.progressTrack, { backgroundColor: palette.line }]}><View style={[styles.progressFill, { width: `${Math.round(ratio * 100)}%`, backgroundColor: palette.accent }]} /></View></Card>
    <View style={styles.tasksHeader}><Text style={styles.sectionTitle}>{t('taskList')}</Text><Text style={styles.count}>{tasks.length} {noun('tasks',tasks.length)}</Text></View>
      </>}
    renderItem={({ item: task, index }) => <Card key={task.id} style={[styles.taskCard, task.completed ? styles.doneCard : null]}>
      <TouchableOpacity onPress={() => void applyChange(() => updateTask(db, task.id, { completed: !task.completed }))} style={styles.checkButton} accessibilityRole="checkbox" accessibilityState={{ checked: task.completed }} accessibilityLabel={task.completed ? msg('uiCompletedTask') : msg('uiCompleteTask')}>{task.completed ? <CheckCircle2 size={23} color={palette.green} /> : <Circle size={23} color={palette.icon} />}</TouchableOpacity>
      <TouchableOpacity style={{ flex: 1, minHeight: 48, justifyContent: 'center' }} onPress={() => openEdit(task)} onLongPress={() => setDeleteTaskTarget(task)} accessibilityRole="button" accessibilityLabel={format('editTaskHint', task.title)}>
        <Text style={[styles.taskTitle, task.completed ? styles.taskTitleDone : null]}>{task.title}</Text><View style={styles.taskMeta}>{task.dueTime ? <View style={styles.timeRow}><Clock3 size={12} color={palette.muted} /><Text style={styles.timeText}>{task.dueTime}</Text></View> : null}{task.priority ? <View style={styles.priorityRow}><Star size={12} color={palette.accent} fill={palette.accent} /><Text style={styles.priorityText}>{t('important')}</Text></View> : null}</View>
      </TouchableOpacity>
      <View style={styles.orderButtons}><TouchableOpacity onPress={() => void applyChange(() => reorderTask(db, date, task.id, -1))} disabled={index === 0} style={styles.orderAction} accessibilityLabel={msg('uiMoveUp')}><ArrowLeft size={15} color={index === 0 ? palette.disabledText : palette.muted} style={{ transform: [{ rotate: '90deg' }] }} /></TouchableOpacity><TouchableOpacity onPress={() => void applyChange(() => reorderTask(db, date, task.id, 1))} disabled={index === tasks.length - 1} style={styles.orderAction} accessibilityLabel={msg('uiMoveDown')}><ArrowRight size={15} color={index === tasks.length - 1 ? palette.disabledText : palette.muted} style={{ transform: [{ rotate: '90deg' }] }} /></TouchableOpacity></View>
    </Card>}
      ListEmptyComponent={<Card style={styles.emptyCard}><View style={styles.emptyIcon}><Check size={24} color={palette.green} /></View><Text style={styles.emptyTitle}>{t('noTasks')}</Text></Card>}
      ListFooterComponent={<>
    <PrimaryButton title={t('addTask')} icon={<Plus size={18} color={palette.selectedText} />} onPress={openAdd} style={{ marginTop: 14 }} />
    {tasks.some((task) => !task.completed) ? <TouchableOpacity style={styles.carry} onPress={carryForward}><CopyPlus size={16} color={palette.accent} /><Text style={styles.carryText}>{t('carry')}</Text></TouchableOpacity> : null}
    <TouchableOpacity onPress={() => router.push('/statistics')} style={styles.history}><Text style={styles.historyText}>{t('history')}</Text><ArrowRight size={15} color={palette.accent} /></TouchableOpacity>
      </>}
    />

    <LumiConfirmDialog visible={discard} title={t('unsaved')} message={t('discardPrompt')} confirmLabel={t('discard')} onClose={() => setDiscard(false)} onConfirm={() => { setDiscard(false); setModal(false); setMessage(''); }} />
    <LumiConfirmDialog visible={Boolean(deleteTaskTarget)} title={t('deleteTask')} message={deleteTaskTarget?.title ?? ''} confirmLabel={t('delete')} onClose={() => setDeleteTaskTarget(null)} onConfirm={() => { const target = deleteTaskTarget; setDeleteTaskTarget(null); if (target) void applyChange(() => deleteTask(db, target.id)); }} />
    <LumiConfirmDialog visible={carryConfirm} title={msg('uiMoveTasksToTomorrow')} message={format('carryTasks', tasks.filter((task) => !task.completed).length, addLocalDays(date, 1))} confirmLabel={msg('uiMove')} onClose={() => setCarryConfirm(false)} onConfirm={() => { setCarryConfirm(false); void applyChange(() => db.withTransactionAsync(async () => { for (const task of tasks.filter((item) => !item.completed)) await moveTask(db, task, addLocalDays(date, 1)); })); }} />
  </AppScreen>
    <KeyboardSheet visible={modal} title={editing ? t('editTask') : t('newTask')} dismissible={!saving && !requestingPermission} onClose={closeForm}
      footer={<><PrimaryButton secondary title={t('cancel')} onPress={closeForm} disabled={saving || requestingPermission} style={{ flex: 1 }} /><PrimaryButton title={saving ? t('saving') : t('save')} onPress={() => void save()} disabled={saving || requestingPermission || !title.trim()} style={{ flex: 1.4 }} /></>}>
      {message ? <Text accessibilityRole="alert" style={{ color: palette.danger }}>{message}</Text> : null}<TextField label={t('taskName')} value={title} onChangeText={setTitle} placeholder={t('taskExample')} importantForAutofill="no" returnKeyType="done" onSubmitEditing={() => void save()} /><TimeControl value={time} change={setTime} /><View style={styles.priorityToggle}><Text style={{color:palette.ink}}>{t('remind')}</Text><Switch accessibilityLabel={t('remind')} disabled={saving || requestingPermission || Boolean(editing?.completed)} value={remind} onValueChange={value => void toggleReminder(value)} /></View>{denied ? <Text accessibilityRole="link" style={{color:palette.accent}} onPress={() => void Linking.openSettings()}>{t('permission')}</Text> : null}{remind ? <Text style={{color:palette.secondaryText}}>{t('late')}</Text> : null}<TouchableOpacity onPress={() => setPriority((v) => v ? 0 : 1)} style={styles.priorityToggle}><Star size={16} color={priority ? palette.accent : palette.muted} fill={priority ? palette.accent : 'transparent'} /><Text style={{ color: palette.ink, fontSize: 13 }}>{t('importantTask')}</Text><View style={[styles.switch, priority ? styles.switchOn : null]}><View style={[styles.switchKnob, priority ? styles.switchKnobOn : null]} /></View></TouchableOpacity>
    </KeyboardSheet>
  </View>;
}

const createStyles = (palette: Palette) => StyleSheet.create({ headerButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.iconContainer, borderRadius: 14 }, daySwitch: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 }, dayArrow: { width: 48, height: 48, borderRadius: 13, backgroundColor: palette.iconContainer, alignItems: 'center', justifyContent: 'center' }, dayTitleWrap: { alignItems: 'center' }, dayTitle: { color: palette.ink, fontFamily: 'serif', fontSize: 20, fontWeight: '700', textTransform: 'capitalize' }, dayDate: { color: palette.muted, fontSize: 11, marginTop: 3 }, quickDays: { flexDirection: 'row', alignSelf: 'center', borderRadius: 13, backgroundColor: palette.accentSoft, padding: 4, gap: 3, marginTop: 7 }, quickDay: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 }, quickDayActive: { backgroundColor: palette.paper, shadowColor: palette.ink, shadowOpacity: 0.08, shadowRadius: 4, elevation: 1 }, quickText: { color: palette.muted, fontSize: 12, fontWeight: '600' }, quickTextActive: { color: palette.ink, fontWeight: '700' }, progressCard: { borderWidth: 0, marginTop: 18, padding: 15 }, progressHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, progressTitle: { color: palette.ink, fontWeight: '700', fontSize: 14 }, progressSub: { color: palette.muted, fontSize: 11, marginTop: 4 }, progressCircle: { width: 47, height: 47, borderRadius: 24, backgroundColor: palette.paper, alignItems: 'center', justifyContent: 'center' }, progressPercent: { color: palette.accent, fontWeight: '800', fontSize: 12 }, progressTrack: { height: 6, borderRadius: 5, backgroundColor: palette.line, marginTop: 14, overflow: 'hidden' }, progressFill: { height: '100%', backgroundColor: palette.accent, borderRadius: 5 }, tasksHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 24, marginBottom: 10 }, sectionTitle: { color: palette.ink, fontFamily: 'serif', fontWeight: '700', fontSize: 18 }, count: { color: palette.muted, fontSize: 11 }, taskCard: { flexDirection: 'row', alignItems: 'center', paddingVertical: 13, paddingHorizontal: 12, marginBottom: 8, gap: 11 }, doneCard: { backgroundColor: palette.surface }, checkButton: { width: 48, height: 48, justifyContent: 'center', alignItems: 'center' }, taskTitle: { color: palette.ink, fontSize: 14, fontWeight: '600' }, taskTitleDone: { color: palette.muted, textDecorationLine: 'line-through' }, taskMeta: { flexDirection: 'row', gap: 11, marginTop: 5 }, time: { color: palette.muted, fontSize: 10 }, priority: { color: palette.accent, fontSize: 10 }, timeRow: { flexDirection: 'row', alignItems: 'center', gap: 4 }, timeText: { color: palette.muted, fontSize: 10 }, priorityRow: { flexDirection: 'row', alignItems: 'center', gap: 4 }, priorityText: { color: palette.accent, fontSize: 10 }, orderButtons: { gap: 2 }, orderAction: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' }, emptyCard: { alignItems: 'center', paddingVertical: 26, marginTop: 3 }, emptyIcon: { width: 51, height: 51, backgroundColor: palette.iconContainer, borderRadius: 19, alignItems: 'center', justifyContent: 'center' }, emptyTitle: { color: palette.ink, fontFamily: 'serif', fontWeight: '700', fontSize: 17, marginTop: 12 }, emptyText: { color: palette.muted, fontSize: 12, marginTop: 5 }, carry: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, padding: 13 }, carryText: { color: palette.accent, fontSize: 12, fontWeight: '700' }, history: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 5, marginTop: 10, padding: 10 }, historyText: { color: palette.accent, fontSize: 12, fontWeight: '700' }, modalShade: { flex: 1, backgroundColor: palette.overlay, justifyContent: 'center', padding: 22 }, modalCard: { backgroundColor: palette.background, borderRadius: 22, padding: 20, gap: 15 }, modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, modalTitle: { color: palette.ink, fontFamily: 'serif', fontSize: 19, fontWeight: '700' }, priorityToggle: { flexDirection: 'row', alignItems: 'center', gap: 9 }, switch: { marginLeft: 'auto', width: 38, height: 22, backgroundColor: palette.border, borderRadius: 12, justifyContent: 'center', paddingHorizontal: 2 }, switchOn: { backgroundColor: palette.accent }, switchKnob: { width: 18, height: 18, borderRadius: 9, backgroundColor: palette.paper }, switchKnobOn: { alignSelf: 'flex-end' }
});
