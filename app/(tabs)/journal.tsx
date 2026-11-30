import { format, currentMessage as msg, useTranslation, useLanguage } from '@/localization/useLanguage';
import type { Palette as AppPalette } from '@/services/appearance';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, type TextInputInstance } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import * as ImagePicker from 'expo-image-picker';
import { ArrowLeft, ArrowRight, Bold, CalendarDays, CheckSquare, Code2, Heading2, ImagePlus, Italic, List, Quote, Save, Trash2 } from 'lucide-react-native';
import { AppScreen, PrimaryButton, TextField, useAppAppearance, usePaletteStyles, useNotebookTheme } from '@/components/ui';
import { createNotebook, deleteEntry, getEntry, listNotebooks, saveEntry } from '@/database/repository';
import { LumiConfirmDialog } from '@/components/LumiModal';
import { isLocalDateKey } from '@/utils/calendar';
import { SaveQueue } from '@/services/autosave';
import { withExternalActivity } from '@/services/externalActivity';
import { mediaUri, pruneUnusedMedia, storeImage } from '@/services/media';
import { addLocalDays, localDate } from '@/utils/core';
import type { EntryBlock, ThemeId } from '@/types/models';
import { randomUUID } from 'expo-crypto';

type SavePayload = { notebookId: string; date: string; title: string; content: string; blocks: EntryBlock[]; mood: string | null; tags: string[] };
const moods = ['😊', '😌', '🤔', '😔', '🔥'];


export default function JournalScreen() {
  const params = useLocalSearchParams<{ date?: string; notebookId?: string }>();
  const initialDate = isLocalDateKey(params.date) ? params.date : localDate();
  const requestedNotebookId = typeof params.notebookId === 'string' ? params.notebookId : undefined;
  return <JournalEditor key={`${initialDate}:${requestedNotebookId ?? ''}`} initialDate={initialDate} requestedNotebookId={requestedNotebookId} />;
}

function JournalEditor({ initialDate, requestedNotebookId }: { initialDate: string; requestedNotebookId: string | undefined }) {
  const blockKinds = [
  { type: 'paragraph', label: msg('uiText'), icon: List }, { type: 'list', label: msg('uiList'), icon: List }, { type: 'heading', label: msg('uiTheme'), icon: Heading2 },
  { type: 'quote', label: msg('uiQuote'), icon: Quote }, { type: 'checklist', label: msg('uiList'), icon: CheckSquare }, { type: 'code', label: msg('uiCode'), icon: Code2 }
] as const;
  const t = useTranslation();
  const locale = useLanguage(state => state.language);
  const styles = usePaletteStyles(createStyles);
  const { palette } = useAppAppearance();
  const db = useSQLiteContext();
  const [date, setDate] = useState(initialDate);
  const [notebookId, setNotebookId] = useState('');
  const [journalName, setJournalName] = useState('');
  const creatingJournal = useRef(false);
  const [themeId, setThemeId] = useState<ThemeId>('classic');
  const [blocks, setBlocks] = useState<EntryBlock[]>([{ id: randomUUID(), type: 'paragraph', text: '' }]);
  const [title, setTitle] = useState('');
  const [mood, setMood] = useState<string | null>(null);
  const [tagsText, setTagsText] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [saveState, setSaveState] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [entryId, setEntryId] = useState<string | null>(null);
  const queueRef = useRef<SaveQueue<SavePayload> | null>(null);
  const loadSequence = useRef(0);
  const latestPayload = useRef<SavePayload | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRefs = useRef<Record<string, TextInputInstance | null>>({});
  const selectionRef = useRef<Record<string, { start: number; end: number }>>({});
  const dateLabel = useMemo(() => new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${date}T12:00:00`)), [date, locale]);

  if (queueRef.current === null) queueRef.current = new SaveQueue(async (value) => {
    const hasContent = value.title.trim() || value.tags.length || value.blocks.some((block) => block.type === 'image' || Boolean(block.text?.trim()));
    if (!hasContent && !(await getEntry(db, value.notebookId, value.date))) { setSaveState(msg('uiNewEntry')); return; }
    const id = await saveEntry(db, value, entryId ?? undefined);
    try { await pruneUnusedMedia(db); } catch { /* A media cleanup failure must not invalidate a saved journal entry. */ }
    setEntryId(id); setSaveState(msg('uiSaved'));
  });
  const reportSaveFailure = useCallback((error: unknown) => setSaveState(error instanceof Error ? format('saveError', error.message) : msg('uiSaveError')), []);

  const load = useCallback(async (newDate: string) => {
    const requestId = ++loadSequence.current;
    const books = await listNotebooks(db);
    if (requestId !== loadSequence.current) return;
    const chosen = books.find((item) => item.type === 'journal' && (!requestedNotebookId || item.id === requestedNotebookId));
    if (!chosen) { setNotebookId(''); setLoaded(true); return; }
    setNotebookId(chosen.id);
    setThemeId(chosen.themeId);
    const entry = await getEntry(db, chosen.id, newDate);
    if (requestId !== loadSequence.current) return;
    setTitle(entry?.title ?? ''); setMood(entry?.mood ?? null); setTagsText(entry?.tags.join(', ') ?? '');
    setBlocks(entry?.blocks.length ? entry.blocks : [{ id: randomUUID(), type: 'paragraph', text: '' }]);
    setEntryId(entry?.id ?? null); setLoaded(true); setSaveState(entry ? msg('uiSaved') : msg('uiNewEntry'));
  }, [db, requestedNotebookId]);

  // Rehydrate the selected entry from SQLite whenever the user changes journal dates.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(date); return () => { loadSequence.current += 1; }; }, [date, load]);
  useEffect(() => {
    if (!loaded || !notebookId) return;
    const payload: SavePayload = { notebookId, date, title, content: blocks.map((item) => item.text ?? '').join('\n'), blocks, mood, tags: tagsText.split(',').map((tag) => tag.trim()).filter(Boolean) };
    latestPayload.current = payload;
    const timer = setTimeout(() => {
      saveTimerRef.current = null;
      setSaveState(msg('uiSavingChanges'));
      void queueRef.current?.enqueue(payload).catch(reportSaveFailure);
    }, 650);
    saveTimerRef.current = timer;
    return () => { clearTimeout(timer); if (saveTimerRef.current === timer) saveTimerRef.current = null; };
  }, [loaded, notebookId, date, title, blocks, mood, tagsText, reportSaveFailure]);
  const flushLatest = useCallback(async () => {
    if (latestPayload.current) await queueRef.current?.enqueue(latestPayload.current);
    await queueRef.current?.flush();
  }, []);
  useFocusEffect(useCallback(() => () => { void flushLatest().catch(reportSaveFailure); }, [flushLatest, reportSaveFailure]));
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => { if (state !== 'active') void flushLatest().catch(reportSaveFailure); });
    return () => sub.remove();
  }, [flushLatest, reportSaveFailure]);

  const changeDate = async (next: string) => {
    try { await flushLatest(); setLoaded(false); setDate(next); }
    catch (error) { reportSaveFailure(error); Alert.alert(msg('uiCouldNotSaveEntry'), error instanceof Error ? error.message : msg('uiTryAgain')); }
  };
  const addBlock = (type: EntryBlock['type']) => setBlocks((items) => [...items, { id: randomUUID(), type, text: '', ...(type === 'checklist' ? { checked: false } : {}) }]);
  const updateBlock = (id: string, text: string) => setBlocks((items) => items.map((block) => block.id === id ? { ...block, text } : block));
  const deleteBlock = (id: string) => setBlocks((items) => items.length > 1 ? items.filter((block) => block.id !== id) : [{ id: randomUUID(), type: 'paragraph', text: '' }]);

  const addImage = async () => {
    const picked = await withExternalActivity(() => ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: false, quality: 0.85 }));
    const asset = picked.canceled ? null : picked.assets[0];
    if (!asset) return;
    try { const relativePath = await storeImage(asset.uri); setBlocks((items) => [...items, { id: randomUUID(), type: 'image', uri: relativePath }]); }
    catch (error) { Alert.alert(msg('uiCouldNotAddImage'), error instanceof Error ? error.message : msg('uiTryAgain')); }
  };

  const formatSelection = (block: EntryBlock, marker: string) => {
    const text = block.text ?? ''; const selection = selectionRef.current[block.id] ?? { start: text.length, end: text.length };
    const start = Math.min(selection.start, selection.end); const end = Math.max(selection.start, selection.end);
    const selected = text.slice(start, end);
    const replacement = selected ? `${marker}${selected}${marker}` : `${marker}${marker}`;
    const next = text.slice(0, start) + replacement + text.slice(end);
    updateBlock(block.id, next);
    requestAnimationFrame(() => inputRefs.current[block.id]?.setNativeProps({ selection: selected ? { start, end: start + replacement.length } : { start: start + marker.length, end: start + marker.length } }));
  };

  const removeEntry = async () => {
    setConfirmDelete(false);
    const clearDraft = () => {
      const blank: EntryBlock = { id: randomUUID(), type: 'paragraph', text: '' };
      setEntryId(null); setTitle(''); setBlocks([blank]); setMood(null); setTagsText(''); setSaveState(msg('uiNewEntry'));
      latestPayload.current = { notebookId, date, title: '', content: '', blocks: [blank], mood: null, tags: [] };
    };
    if (!entryId) { clearDraft(); return; }
    if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null; }
    try {
      await flushLatest();
      await deleteEntry(db, entryId);
      try { await pruneUnusedMedia(db); } catch { /* Removing the entry already committed; stale files can be cleaned later. */ }
      clearDraft();
    } catch (error) {
      Alert.alert(msg('uiCouldNotDeleteEntry'), error instanceof Error ? error.message : msg('uiTryAgain'));
    }
  };

  const theme = useNotebookTheme(themeId);
  const calendarButton = <TouchableOpacity accessibilityRole="button" accessibilityLabel={msg('uiOpenCalendar')} style={styles.iconButton} onPress={() => router.push({ pathname: '/calendar', params: { date } })}><CalendarDays size={19} color={palette.ink} /></TouchableOpacity>;
  if (!loaded) return <AppScreen title={t('journal')} subtitle={t('loading')} />;
  if (!notebookId) return <AppScreen right={calendarButton} title={t('journal')} subtitle={requestedNotebookId ? msg('uiJournalNotFound') : msg('uiCreateAJournalToAddEntries')}>
    <TextField label={msg('uiJournalName')} value={journalName} onChangeText={setJournalName} />
    <PrimaryButton title={msg('uiCreateJournal')} disabled={!journalName.trim()} onPress={async () => {
      if (creatingJournal.current) return;
      creatingJournal.current = true;
      try {
        const id = await createNotebook(db, journalName, themeId, 'journal');
        router.setParams({ notebookId: id });
      } catch (error) { Alert.alert(msg('uiCouldNotCreateJournal'), error instanceof Error ? error.message : msg('uiPleaseTryAgain')); }
      finally { creatingJournal.current = false; }
    }} />
  </AppScreen>;
  return <AppScreen title={t('journal')} subtitle={saveState} themeId={themeId} right={calendarButton} scroll={false} contentStyle={{ paddingHorizontal: 15, paddingBottom: 0 }}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={8}>
      <View style={styles.dateBar}>
        <TouchableOpacity onPress={() => void changeDate(addLocalDays(date, -1))} style={styles.dateArrow}><ArrowLeft size={18} color={palette.ink} /></TouchableOpacity>
        <TouchableOpacity onPress={() => router.push({ pathname: '/calendar', params: { date } })} style={styles.dateCenter}><Text style={styles.dateText}>{dateLabel}</Text><Text style={styles.dateSub}>{date === localDate() ? msg('uiTodaySPage') : msg('uiOpenTheCalendarToChangeTheDay')}</Text></TouchableOpacity>
        <TouchableOpacity onPress={() => void changeDate(addLocalDays(date, 1))} style={styles.dateArrow} accessibilityLabel={msg('uiNextDay')}><ArrowRight size={18} color={palette.ink} /></TouchableOpacity>
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
        <View style={[styles.paper, { backgroundColor: theme.page, borderColor: theme.line }]}><View style={styles.paperTop}><Text style={[styles.paperBrand, { color: theme.muted }]}>L U M I</Text><Text style={[styles.pageNo, { color: theme.accent }]}>✧</Text></View>
          <TextInput value={title} onChangeText={setTitle} placeholder={msg('uiGiveTodaySThoughtATitle')} placeholderTextColor={theme.muted} style={[styles.titleInput, { color: theme.ink, fontFamily: theme.serif }]} maxLength={120} accessibilityLabel={msg('uiEntryTitle')} />
          <View style={[styles.rule, { backgroundColor: theme.line }]} />
          {!loaded ? <Text style={{ color: theme.muted, paddingVertical: 28 }}>{msg('uiOpeningPage')}</Text> : blocks.map((block) => <View key={block.id} style={[styles.block, block.type === 'quote' ? [styles.quoteBlock, { borderLeftColor: theme.accent }] : null, block.type === 'code' ? [styles.codeBlock, { backgroundColor: theme.line }] : null]}>
            {block.type === 'image' && block.uri ? <View style={styles.imageWrap}><Image source={{ uri: mediaUri(block.uri) }} style={styles.entryImage} resizeMode="cover" /><TouchableOpacity style={styles.imageRemove} onPress={() => deleteBlock(block.id)} accessibilityLabel={msg('uiRemoveImage')}><Trash2 size={15} color="#FFF" /></TouchableOpacity></View> : <View style={styles.textBlockRow}>
              {block.type === 'checklist' ? <TouchableOpacity onPress={() => setBlocks((items) => items.map((b) => b.id === block.id ? { ...b, checked: !b.checked } : b))} style={[styles.checkbox, block.checked ? styles.checked : null]}><Text style={{ color: palette.onAccent, fontSize: 11 }}>{block.checked ? '✓' : ''}</Text></TouchableOpacity> : null}
              <TextInput ref={(ref) => { inputRefs.current[block.id] = ref; }} value={block.text ?? ''} onChangeText={(text) => updateBlock(block.id, text)} onSelectionChange={(e) => { selectionRef.current[block.id] = e.nativeEvent.selection; }} placeholder={block.type === 'heading' ? msg('uiSectionHeading') : block.type === 'quote' ? msg('uiAQuoteToRemember') : block.type === 'code' ? msg('uiCodeSnippet') : block.type === 'checklist' ? msg('uiTask') : block.type === 'list' ? msg('uiListItem') : msg('uiWriteYourThoughtsHere')} placeholderTextColor={theme.muted} multiline style={[styles.bodyInput, block.type === 'heading' ? styles.headingInput : null, block.type === 'quote' ? styles.quoteInput : null, block.type === 'code' ? styles.codeInput : null, block.type === 'list' ? styles.listInput : null, { color: block.checked ? theme.muted : theme.ink }]} accessibilityLabel={format('blockText', block.type)} />
              <TouchableOpacity onPress={() => deleteBlock(block.id)} style={styles.removeBlock} accessibilityLabel={msg('uiRemoveBlock')}><Text style={{ color: palette.secondaryText, fontSize: 18 }}>×</Text></TouchableOpacity>
            </View>}
            {['paragraph', 'list', 'checklist', 'quote'].includes(block.type) && block.type !== 'checklist' ? <View style={styles.formatRow}><TouchableOpacity onPress={() => formatSelection(block, '**')}><Bold size={14} color={palette.muted} /></TouchableOpacity><TouchableOpacity onPress={() => formatSelection(block, '_')}><Italic size={14} color={palette.muted} /></TouchableOpacity><Text style={styles.formatHint}>{t('formatText')}</Text></View> : null}
          </View>)}
          <TouchableOpacity onPress={addImage} style={styles.addImage}><ImagePlus size={17} color={palette.accent} /><Text style={styles.addImageText}>{t('addImage')}</Text></TouchableOpacity>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.blockToolbar}>{blockKinds.map((item) => { const Icon = item.icon; return <TouchableOpacity key={item.type} style={styles.toolChip} onPress={() => addBlock(item.type)}><Icon size={14} color={palette.accent} /><Text style={styles.toolText}>{item.label}</Text></TouchableOpacity>; })}</ScrollView>
          <View style={styles.moodRow}><Text style={styles.metaLabel}>{msg('uiMood')}</Text>{moods.map((item) => <TouchableOpacity key={item} onPress={() => setMood((current) => current === item ? null : item)} style={[styles.mood, mood === item ? styles.moodSelected : null]}><Text style={{ fontSize: 18 }}>{item}</Text></TouchableOpacity>)}</View>
          <TextField label={msg('uiTagsSeparatedByCommas')} value={tagsText} onChangeText={setTagsText} placeholder={msg('uiTravelThoughtsFamily')} containerStyle={{ marginTop: 18 }} autoCapitalize="none" />
          <View style={styles.saveRow}><Text style={styles.autosave}><Save size={12} color={palette.green} />  {"  " + msg('uiAutosaveIsOn')}</Text>{entryId ? <TouchableOpacity onPress={() => setConfirmDelete(true)} accessibilityLabel={msg('uiDeleteEntry')}><Trash2 size={17} color={palette.red} /></TouchableOpacity> : null}</View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
    <LumiConfirmDialog visible={confirmDelete} title={msg('uiDeleteThisEntry')} message={msg('uiThisActionCannotBeUndone')} confirmLabel={t('delete')} onClose={() => setConfirmDelete(false)} onConfirm={() => void removeEntry()} />
  </AppScreen>;
}

const createStyles = (palette: AppPalette) => StyleSheet.create({ iconButton: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.iconContainer }, dateBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10 }, dateArrow: { width: 48, height: 48, borderRadius: 13, backgroundColor: palette.iconContainer, alignItems: 'center', justifyContent: 'center' }, dateCenter: { alignItems: 'center', maxWidth: '74%' }, dateText: { color: palette.ink, fontSize: 14, fontWeight: '700', textTransform: 'capitalize' }, dateSub: { color: palette.muted, fontSize: 10, marginTop: 3, textTransform: 'capitalize' }, page: { paddingBottom: 22 }, paper: { minHeight: 500, backgroundColor: palette.surface, borderRadius: 18, padding: 20, borderWidth: 1, borderColor: palette.border, shadowColor: '#76604C', shadowOpacity: 0.09, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 2 }, paperTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, paperBrand: { color: palette.secondaryText, fontSize: 9, letterSpacing: 3, fontWeight: '700' }, pageNo: { color: palette.accentForeground, fontSize: 17 }, titleInput: { fontFamily: 'serif', fontSize: 23, color: palette.ink, paddingVertical: 16, fontWeight: '700' }, rule: { height: 1, backgroundColor: palette.divider, marginBottom: 10 }, block: { marginBottom: 11 }, textBlockRow: { flexDirection: 'row', alignItems: 'flex-start' }, bodyInput: { minHeight: 74, flex: 1, color: palette.primaryText, fontSize: 16, lineHeight: 25, paddingHorizontal: 1, paddingVertical: 8, textAlignVertical: 'top' }, headingInput: { fontFamily: 'serif', fontSize: 20, fontWeight: '700', color: palette.ink, minHeight: 52 }, quoteBlock: { borderLeftWidth: 3, borderLeftColor: palette.border, paddingLeft: 12 }, quoteInput: { fontFamily: 'serif', fontStyle: 'italic', color: palette.secondaryText }, codeBlock: { backgroundColor: palette.iconContainer, borderRadius: 11, paddingHorizontal: 10 }, codeInput: { fontFamily: 'monospace', fontSize: 13 }, listInput: { paddingLeft: 10 }, checkbox: { width: 18, height: 18, borderRadius: 5, borderWidth: 1.4, borderColor: palette.border, marginTop: 13, marginRight: 9, alignItems: 'center', justifyContent: 'center' }, checked: { backgroundColor: palette.green, borderColor: palette.green }, removeBlock: { paddingLeft: 5, paddingTop: 4 }, formatRow: { flexDirection: 'row', alignItems: 'center', gap: 15, paddingLeft: 3, paddingTop: 4 }, formatHint: { color: palette.secondaryText, fontSize: 10 }, imageWrap: { borderRadius: 13, overflow: 'hidden', height: 190, marginVertical: 3 }, entryImage: { width: '100%', height: '100%' }, imageRemove: { position: 'absolute', top: 9, right: 9, width: 30, height: 30, borderRadius: 10, backgroundColor: '#372D28B0', alignItems: 'center', justifyContent: 'center' }, addImage: { flexDirection: 'row', alignItems: 'center', gap: 8, borderStyle: 'dashed', borderWidth: 1, borderColor: palette.border, borderRadius: 12, padding: 11, justifyContent: 'center', marginTop: 8 }, addImageText: { color: palette.accent, fontWeight: '700', fontSize: 12 }, blockToolbar: { flexDirection: 'row', gap: 7, paddingVertical: 11 }, toolChip: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: palette.iconContainer, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 10 }, toolText: { fontSize: 11, color: palette.ink, fontWeight: '600' }, moodRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 15 }, metaLabel: { color: palette.muted, fontSize: 12, fontWeight: '700', marginRight: 'auto' }, mood: { padding: 5, borderRadius: 11 }, moodSelected: { backgroundColor: palette.iconContainer, borderWidth: 1, borderColor: palette.border }, saveRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16 }, autosave: { color: palette.green, fontSize: 11, flexDirection: 'row', alignItems: 'center' }, bottomHint: { color: palette.secondaryText, fontFamily: 'serif', fontSize: 12, fontStyle: 'italic', textAlign: 'center', marginTop: 14 }
});
