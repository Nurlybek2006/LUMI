import { syncTaskReminders } from '@/services/notifications';
import { format, currentMessage as msg, useTranslation, useLanguage } from '@/localization/useLanguage';
import { useCallback, useRef, useState } from 'react';
import { Alert, FlatList, StyleSheet, TouchableOpacity } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { BookHeart, BookOpen, BookOpenCheck, ChevronDown, ChevronLeft, ChevronRight, Flame, Plus, Search, Sunrise } from 'lucide-react-native';
import { AppScreen, Card, SectionTitle, usePaletteStyles, useAppAppearance, ThemedText as Text, ThemedView as View } from '@/components/ui';
import { getNotebookPageCounts, getStats, listNotebooks, listTaskPreview, deleteNotebook, reorderNotebook, updateNotebook } from '@/database/repository';
import { countVocabularyMatches } from '@/database/vocabularyQueries';
import { localDate, addLocalDays } from '@/utils/core';
import { pruneUnusedMedia } from '@/services/media';
import { exportNotebookJson, importNotebookJson } from '@/services/notebookTransfer';
import { NotebookJsonError } from '@/services/notebookJson';
import { darkPalette, type Palette } from '@/services/appearance';
import type { Notebook } from '@/types/models';
import { LumiActionSheet, LumiBottomSheet, LumiConfirmDialog } from '@/components/LumiModal';
import { NotebookCover, bookshelfCoverSize } from '@/components/NotebookCover';
import { themeIds, themes } from '@/themes/registry';

export default function LibraryScreen() {
  const translate = useTranslation();
  const locale = useLanguage(state => state.language);
  const db = useSQLiteContext();
  const appearance = useAppAppearance();
  const { palette } = appearance;
  const styles = usePaletteStyles(createStyles);
  const openTomorrow = () => router.push({ pathname: '/planner-day', params: { date: addLocalDays(localDate(), 1) } });
  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [pagesByNotebook, setPagesByNotebook] = useState<Record<string, number>>({});
  const [tomorrowTasks, setTomorrowTasks] = useState<{ title: string; completed: boolean }[]>([]);
  const [dueWords, setDueWords] = useState(0);
  const [stats, setStats] = useState({ entries: 0, words: 0, tasksDone: 0, tasksTotal: 0, wordsReviewedToday: 0, wordsLearned: 0, totalWords: 0, streak: 0, longest: 0, monthlyDays: [] as string[] });
  const [target, setTarget] = useState<Notebook | null>(null);
  const [manageOpen, setManageOpen] = useState(false);
  const [paperOpen, setPaperOpen] = useState(false);
  const [createOptions, setCreateOptions] = useState(false);
  const transferInProgress = useRef(false);
  const [transferring, setTransferring] = useState(false);
  const [transferMessage, setTransferMessage] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState(false);

  const refresh = useCallback(async () => {
    const today = localDate();
    const [books, counts, tasks, progress, dueCount] = await Promise.all([
      listNotebooks(db), getStats(db, 'none'), listTaskPreview(db, addLocalDays(today, 1)),
      getNotebookPageCounts(db), countVocabularyMatches(db, { today, filter: 'due' }),
    ]);
    setNotebooks(books); setStats(counts); setTomorrowTasks(tasks);
    setPagesByNotebook(progress); setDueWords(dueCount);
  }, [db]);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  const openManage = (book: Notebook) => { if (!transferInProgress.current) { setTarget(book); setManageOpen(true); } };
  const transfer = async (book?: Notebook) => {
    if (transferInProgress.current) return;
    transferInProgress.current = true;
    setTransferring(true);
    setTransferMessage('');
    setManageOpen(false);
    setCreateOptions(false);
    try {
      if (book) {
        await exportNotebookJson(db, book.id, translate('notebookExportChoice'));
        setTransferMessage(translate('notebookExportReady'));
      } else {
        const id = await importNotebookJson(db);
        if (id) router.push({ pathname: '/notebook/[id]', params: { id } });
      }
    } catch (error) {
      const fallback = translate(book ? 'notebookExportError' : 'notebookImportError');
      if (!(error instanceof NotebookJsonError)) setTransferMessage(fallback);
      else {
        const labels = { invalid: 'notebookInvalidJson', version: 'notebookJsonVersion', size: 'notebookJsonLimit', image: 'notebookJsonImage' } as const;
        setTransferMessage([fallback, translate(labels[error.reason]), error.field].filter(Boolean).join(' '));
      }
    } finally {
      transferInProgress.current = false;
      setTransferring(false);
    }
  };
  return <AppScreen title={translate('library')} subtitle={msg('uiYourLibrary')} right={<View style={{ flexDirection: 'row', gap: 7 }}><TouchableOpacity onPress={() => appearance.setMode(palette === darkPalette ? 'light' : 'dark')} style={[styles.searchButton, { backgroundColor: appearance.palette.iconContainer }]} accessibilityRole="button" accessibilityLabel={msg('uiToggleLightOrDarkAppearance')}><Text style={{ fontSize: 18, color: appearance.palette.icon }}>{palette === darkPalette ? '☼' : '☾'}</Text></TouchableOpacity><TouchableOpacity onPress={() => router.push('/search')} style={[styles.searchButton, { backgroundColor: appearance.palette.iconContainer }]}><Search size={19} color={appearance.palette.icon} /></TouchableOpacity></View>}>
    <View style={styles.greeting}><View><Text style={styles.eyebrow}>{new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())}</Text><Text style={styles.greetTitle}>{msg('uiPersonalLibrary')}</Text></View></View>
    <Card style={styles.streakCard} color="#EDE3D5"><View style={styles.streakLeft}><View style={styles.flame}><Flame size={20} color="#A76843" /></View><View><Text style={styles.streakNum}>{stats.streak} {" " + msg('uiConsecutiveDaysOfWriting')}</Text><Text style={styles.streakSub}>{msg('uiTodaySEntryLabel') + " "}{stats.entries} {" " + msg('uiVocabulary') + " "}{stats.words}</Text></View></View><Text style={styles.streakMark}>✦</Text></Card>

    <View style={styles.quickRow}>
      <TouchableOpacity style={[styles.quickCard, { backgroundColor: appearance.palette.accentSurface }]} onPress={() => router.push({ pathname: '/(tabs)/journal', params: { date: localDate() } })} accessibilityRole="button" accessibilityLabel={msg('uiOpenTodaySJournalEntry')}>
        <BookHeart size={19} color={appearance.palette.accent} /><Text style={styles.quickTitle}>{msg('uiTodaySEntry')}</Text><Text style={styles.quickSubtitle}>{msg('uiGoToJournal')}</Text>
      </TouchableOpacity>
      <TouchableOpacity style={[styles.quickCard, { backgroundColor: appearance.palette.accentSurface }]} onPress={() => router.push(dueWords ? '/(tabs)/games/flashcards' : '/(tabs)/vocabulary')} accessibilityRole="button" accessibilityLabel={dueWords ? format('reviewWords', dueWords) : msg('uiGoToDictionary')}>
        <BookOpenCheck size={19} color={appearance.palette.green} /><Text style={styles.quickTitle}>{dueWords ? format('readyWords', dueWords) : translate('vocabulary')}</Text><Text style={styles.quickSubtitle}>{dueWords ? msg('uiStartReview') : msg('uiAddAWord')}</Text>
      </TouchableOpacity>
    </View>

    <SectionTitle title={translate('notebooks')} action={translate('search')} onAction={() => router.push('/search')} />
    {transferring || transferMessage ? <Text accessibilityLiveRegion="polite" style={{ color: palette.ink }}>{transferring ? translate('notebookTransferBusy') : transferMessage}</Text> : null}
    <FlatList horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelf} data={notebooks} keyExtractor={(book) => book.id}
      ListEmptyComponent={<TouchableOpacity onPress={() => setCreateOptions(true)} disabled={transferring} style={styles.emptyShelf}><BookOpen size={25} color={palette.accent} /><Text style={styles.emptyShelfTitle}>{msg('uiYourShelfIsEmpty')}</Text><Text style={styles.emptyShelfText}>{msg('uiCreateYourFirstNotebook')}</Text></TouchableOpacity>}
      renderItem={({ item: book, index }) => <View style={styles.bookWrap}>
        <TouchableOpacity onPress={() => router.push({ pathname: '/notebook/[id]', params: { id: book.id } })} onLongPress={() => openManage(book)} accessibilityRole="button" accessibilityLabel={book.title}>
          <NotebookCover title={book.title} type={book.type} cover={book.cover} count={pagesByNotebook[book.id] ?? 0} />
        </TouchableOpacity>
        <View style={styles.bookActions}><TouchableOpacity style={styles.bookAction} onPress={() => void reorderNotebook(db, book.id, -1).then(refresh)} disabled={index === 0} accessibilityLabel={msg('uiMoveNotebookLeft')}><ChevronLeft size={16} color={index === 0 ? palette.disabledText : palette.muted} /></TouchableOpacity><TouchableOpacity style={styles.bookAction} onPress={() => openManage(book)} accessibilityLabel={msg('uiNotebookSettings')}><ChevronDown size={16} color={palette.muted} /></TouchableOpacity><TouchableOpacity style={styles.bookAction} onPress={() => void reorderNotebook(db, book.id, 1).then(refresh)} disabled={index === notebooks.length - 1} accessibilityLabel={msg('uiMoveNotebookRight')}><ChevronRight size={16} color={index === notebooks.length - 1 ? palette.disabledText : palette.muted} /></TouchableOpacity></View>
      </View>}
      ListFooterComponent={<View style={styles.bookWrap}><TouchableOpacity onPress={() => setCreateOptions(true)} disabled={transferring} accessibilityRole="button" style={styles.addBook}><View style={styles.addBookIcon}><Plus size={25} color={palette.accent} /></View><Text style={styles.addBookText}>{translate('newNotebook')}</Text></TouchableOpacity></View>}
    />
    <View style={styles.shelfLine} />

    <SectionTitle title={msg('uiTomorrowSPlan')} action={msg('uiSeeAll')} onAction={openTomorrow} />
    <Card style={styles.planCard}>
      <TouchableOpacity accessibilityRole="button" style={styles.planHeader} onPress={openTomorrow}><View style={styles.sunrise}><Sunrise size={18} color="#B17850" /></View><View style={{ flex: 1 }}><Text style={styles.planTitle}>{msg('uiPrepareForTomorrow')}</Text><Text style={styles.planDate}>{new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(addLocalDaysToDate(1))}</Text></View><ChevronRight size={18} color={palette.muted} /></TouchableOpacity>
      {tomorrowTasks.length ? tomorrowTasks.map((task, index) => <View style={styles.taskPreview} key={`${task.title}-${index}`}><View style={[styles.taskDot, task.completed ? styles.taskComplete : null]} /><Text style={[styles.taskText, task.completed ? { textDecorationLine: 'line-through', color: palette.muted } : null]} numberOfLines={1}>{task.title}</Text></View>) : <Text style={styles.planEmpty}>{msg('uiNothingPlannedForTomorrow')}</Text>}
      <TouchableOpacity onPress={openTomorrow} style={styles.planAdd}><Plus size={15} color={palette.accent} /><Text style={styles.planAddText}>{translate('openPlan')}</Text></TouchableOpacity>
    </Card>
    <View style={styles.footerStats}><View style={styles.footerStat}><Text style={styles.statValue}>{stats.entries}</Text><Text style={styles.statLabel}>{msg('uiEntries')}</Text></View><View style={styles.statDivider} /><View style={styles.footerStat}><Text style={styles.statValue}>{stats.words}</Text><Text style={styles.statLabel}>{msg('uiWords')}</Text></View><View style={styles.statDivider} /><View style={styles.footerStat}><Text style={styles.statValue}>{stats.tasksDone}</Text><Text style={styles.statLabel}>{msg('uiCompletedTasks')}</Text></View></View>
    <Text style={styles.privacy}>{msg('uiPersonalSpaceStoredOnThisDevice')}</Text>

    <LumiActionSheet visible={createOptions} title={translate('newNotebook')} onClose={() => setCreateOptions(false)} actions={[
      { label: translate('notebookCreateChoice'), onPress: () => { setCreateOptions(false); router.push('/notebook-cover'); } },
      { label: translate('notebookImportChoice'), onPress: () => void transfer() },
    ]} />
    <LumiActionSheet visible={manageOpen} title={target?.title ?? msg('uiNotebookOptions')} onClose={() => setManageOpen(false)} actions={[
      { label: translate('editCover'), onPress: () => { setManageOpen(false); if (target) router.push({ pathname: '/notebook-cover', params: { id: target.id } }); } },
      { label: translate('coverReadingPaper'), onPress: () => { setManageOpen(false); setPaperOpen(true); } },
      { label: msg('uiDeleteNotebook'), destructive: true, onPress: () => { setManageOpen(false); setDeleteConfirm(true); } },
      { label: translate('notebookExportChoice'), onPress: () => { if (target) void transfer(target); } },
    ]} />
    <LumiBottomSheet visible={paperOpen} title={translate('coverReadingPaper')} onClose={() => setPaperOpen(false)}>
      {themeIds.map(themeId => <TouchableOpacity key={themeId} accessibilityRole="radio" accessibilityState={{ checked: target?.themeId === themeId }}
        style={paperStyles.choice} onPress={() => {
          setPaperOpen(false);
          if (target) void updateNotebook(db, target.id, { themeId }).then(refresh).catch(() => Alert.alert(translate('coverSaveError')));
        }}>
        <View style={[paperStyles.swatch, { backgroundColor: themes[themeId].page, borderColor: themes[themeId].line }]} />
        <Text style={{ color: palette.ink }}>{themes[themeId].name}</Text>
      </TouchableOpacity>)}
    </LumiBottomSheet>
    <LumiConfirmDialog visible={deleteConfirm} title={msg('uiDeleteThisNotebook')} message={msg('uiAllEntriesAndPagesInThisNotebook')} confirmLabel={msg('uiDeleteNotebook')} onClose={() => setDeleteConfirm(false)} onConfirm={() => { const book = target; setDeleteConfirm(false); if (book) void deleteNotebook(db, book.id).then(async () => { await syncTaskReminders(db).catch(() => {}); try { await pruneUnusedMedia(db); } catch { /* Дәптер өшірілді; медиа тазалау бөлек орындалады. */ } await refresh(); }); }} />
  </AppScreen>;
}

const paperStyles = StyleSheet.create({
  choice: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 },
  swatch: { width: 29, height: 34, borderRadius: 5, borderWidth: 1 },
});

const addLocalDaysToDate = (days: number) => { const date = new Date(); date.setDate(date.getDate() + days); return date; };
const createStyles = (palette: Palette) => StyleSheet.create({ searchButton: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.iconContainer }, greeting: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 7, marginBottom: 18 }, eyebrow: { color: palette.muted, fontSize: 12, textTransform: 'capitalize' }, greetTitle: { color: palette.ink, fontFamily: 'serif', fontWeight: '700', fontSize: 24, marginTop: 4 }, moon: { width: 47, height: 47, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.iconContainer, borderRadius: 17 }, streakCard: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 13, paddingHorizontal: 15, borderWidth: 0 }, streakLeft: { flexDirection: 'row', alignItems: 'center', gap: 11 }, flame: { width: 40, height: 40, borderRadius: 14, backgroundColor: palette.iconContainer, alignItems: 'center', justifyContent: 'center' }, streakNum: { color: palette.ink, fontWeight: '700', fontSize: 14 }, streakSub: { color: palette.secondaryText, fontSize: 11, marginTop: 3 }, streakMark: { color: '#BD935A', fontSize: 23 }, quickRow: { flexDirection: 'row', gap: 10, marginTop: 11 }, quickCard: { flex: 1, borderRadius: 15, padding: 13, minHeight: 92, justifyContent: 'space-between' }, quickTitle: { color: palette.ink, fontSize: 13, fontWeight: '700', marginTop: 8 }, quickSubtitle: { color: palette.muted, fontSize: 10, marginTop: 2 }, emptyShelf: { width: 230, height: 172, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: '#D9CABB', backgroundColor: palette.iconContainer, gap: 7 }, emptyShelfTitle: { color: palette.ink, fontWeight: '700', fontFamily: 'serif', fontSize: 16 }, emptyShelfText: { color: palette.muted, fontSize: 11 }, shelf: { gap: 13, paddingTop: 4, paddingBottom: 5, alignItems: 'flex-start' }, bookWrap: { width: 124, alignItems: 'center' }, bookAction: { flex: 1, height: 48, alignItems: 'center', justifyContent: 'center' }, bookActions: { flexDirection: 'row', width: 124, justifyContent: 'space-around', marginTop: 7 }, addBook: { ...bookshelfCoverSize, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderStyle: 'dashed', borderColor: '#D9CABB', borderRadius: 12, gap: 10, backgroundColor: palette.iconContainer }, addBookIcon: { width: 44, height: 44, borderRadius: 16, backgroundColor: palette.iconContainer, alignItems: 'center', justifyContent: 'center' }, addBookText: { color: palette.accent, fontWeight: '700', fontSize: 12 }, shelfLine: { height: 5, backgroundColor: '#DDD0C1', borderRadius: 5, marginTop: 0, opacity: 0.75 }, planCard: { padding: 15 }, planHeader: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 }, sunrise: { width: 38, height: 38, borderRadius: 13, backgroundColor: palette.iconContainer, alignItems: 'center', justifyContent: 'center' }, planTitle: { color: palette.ink, fontWeight: '700', fontSize: 15 }, planDate: { color: palette.muted, fontSize: 11, marginTop: 3, textTransform: 'capitalize' }, planEmpty: { color: palette.muted, fontSize: 13, marginTop: 16, marginLeft: 4 }, taskPreview: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#F2ECE3', marginTop: 5 }, taskDot: { width: 13, height: 13, borderRadius: 5, borderWidth: 1.5, borderColor: '#D5C6B5' }, taskComplete: { backgroundColor: palette.green, borderColor: palette.green }, taskText: { color: palette.ink, fontSize: 13, flex: 1 }, planAdd: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 10 }, planAddText: { color: palette.accent, fontSize: 12, fontWeight: '700' }, footerStats: { marginTop: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', backgroundColor: palette.iconContainer, borderRadius: 16, paddingVertical: 13 }, footerStat: { alignItems: 'center', gap: 2 }, statValue: { color: palette.ink, fontFamily: 'serif', fontSize: 19, fontWeight: '700' }, statLabel: { color: palette.muted, fontSize: 10 }, statDivider: { width: 1, height: 29, backgroundColor: '#D9CFC1' }, privacy: { color: '#9E9387', fontSize: 10, textAlign: 'center', marginTop: 14 },
});
