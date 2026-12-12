import { format, currentMessage as msg, useTranslation, useLanguage } from '@/localization/useLanguage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, AccessibilityInfo, Image, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { BookOpen, Edit3, Languages, Palette, Plus, Search } from 'lucide-react-native';
import { coverTextColor, type Palette as AppPalette } from '@/services/appearance';
import { AppScreen, PrimaryButton, usePaletteStyles, useAppAppearance, useNotebookTheme } from '@/components/ui';
import { deleteNotebookPage, duplicateNotebookPage, getNotebook, listEntries, listNotebookPages, listNotebooks, listTasks, renameNotebookPage, updateNotebook, moveNotebookPage } from '@/database/repository';
import { readSetting, writeSetting } from '@/database/settings';
import { themes, themeIds } from '@/themes/registry';
import { mediaUri } from '@/services/media';
import { paginateEntry, type RenderedBookPage } from '@/utils/pagination';
import { localDate, wordCount } from '@/utils/core';
import type { Entry, Notebook, NotebookPage, PlannerTask, ThemeId } from '@/types/models';
import { VocabularyColumnsBlock } from '@/components/VocabularyColumnsBlock';
import { LumiActionSheet, LumiBottomSheet, LumiConfirmDialog, LumiDialog } from '@/components/LumiModal';
import { clampPageIndex, effectivePageAnimation, resolveNotebookPageIndex, resolvePageIndex, type PageAnimation } from '@/utils/pageTurn';
import { PageSurface } from '@/components/book/PageSurface';
import { BookPager } from '@/components/book/BookPager';
import { FormattedText } from '@/components/RichText';
import { NotebookSpeechControls } from '@/components/NotebookSpeechControls';
import { PronounceButton } from '@/components/SpeechButton';
import { speech, useSpeechScope } from '@/services/speech';
import { useVocabularyPages } from '@/components/useVocabularyPages';
import { vocabularyLines } from '@/utils/vocabulary';

export default function NotebookReaderScreen() {
  const t = useTranslation();
  const locale = useLanguage(state => state.language);
  const { palette } = useAppAppearance();
  const styles = usePaletteStyles(createStyles);
  const { id, pageId: requestedPageId, date: requestedDate } = useLocalSearchParams<{ id: string; pageId?: string; date?: string }>();
  const db = useSQLiteContext(); const { width, height, fontScale } = useWindowDimensions();
  const [book, setBook] = useState<Notebook | null>(null);
  const [bookLoaded, setBookLoaded] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [generalPages, setGeneralPages] = useState<NotebookPage[]>([]);
  const [pages, setPages] = useState<RenderedBookPage[]>([]);
  const [pageIndex, setPageIndex] = useState(0);
  const [themePicker, setThemePicker] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [pageAnimation, setPageAnimation] = useState<PageAnimation>('smooth');
  const refreshSession = useRef(0);
  const safePageIndex = clampPageIndex(pageIndex, pages.length);
  const activePage = pages[safePageIndex]; const theme = useNotebookTheme(book?.themeId ?? 'warm');
  const journalPageKey = activePage ? JSON.stringify([activePage.entry.id, activePage.segment]) : undefined;
  const showGeneralReader = book?.type === 'general' || Boolean(requestedPageId && generalPages.some((page) => page.id === requestedPageId));
  const speechOwner = useSpeechScope(journalPageKey, book?.type === 'journal' && Boolean(journalPageKey) && !showGeneralReader);
  const selectJournalPage = useCallback((target: number) => {
    speech.stop(speechOwner);
    setPageIndex(target);
  }, [speechOwner]);

  const refresh = useCallback(async () => {
    const session = ++refreshSession.current;
    try {
    const [notebook, allEntries, rememberedPage, systemReduce, motionSetting, allPages, animationSetting] = await Promise.all([
      getNotebook(db, id), listEntries(db, id), readSetting(db, `reading:${id}`), AccessibilityInfo.isReduceMotionEnabled(), readSetting(db, 'reduced_motion'), listNotebookPages(db, id), readSetting(db, 'page_animation')
    ]);
    if (session !== refreshSession.current) return;
    setBook(notebook); setBookLoaded(true); setEntries(allEntries); setGeneralPages(allPages); setReducedMotion(systemReduce || motionSetting === 'true'); setPageAnimation(animationSetting === 'realistic' || animationSetting === 'none' || animationSetting === 'slide' ? animationSetting : 'smooth');
    const calculated = allEntries.flatMap((entry) => paginateEntry(entry, Math.max(290, width - 76), Math.max(480, height - 245), notebook?.themeId ?? 'warm', fontScale));
    setPages(calculated);
    const restoredIndex = resolvePageIndex(rememberedPage, calculated.map((page) => ({ entryId: page.entry.id, segment: page.segment, date: page.entry.date })), requestedDate);
    setPageIndex(restoredIndex);
    } catch (error) {
      if (session !== refreshSession.current) return;
      if (__DEV__) console.error('[LUMI reader] Дәптер деректерін жүктеу қатесі', error);
      setBookLoaded(true);
      setPages([]);
      setPageIndex(0);
    }
  }, [db, fontScale, height, id, requestedDate, width]);
  useFocusEffect(useCallback(() => { void refresh(); return () => { refreshSession.current += 1; }; }, [refresh]));

  useEffect(() => {
    if (book?.id !== id || book.type !== 'journal' || !pages.length) return;
    const timer = setTimeout(() => {
      const page = pages[safePageIndex];
      const location = page ? JSON.stringify({ entryId: page.entry.id, segment: page.segment }) : String(safePageIndex);
      void writeSetting(db, `reading:${id}`, location);
    }, 150);
    return () => clearTimeout(timer);
  }, [book, db, id, safePageIndex, pages]);


  const chooseTheme = async (themeId: ThemeId) => {
    if (!book) return;
    await updateNotebook(db, book.id, { themeId }); setThemePicker(false); await refresh();
  };
  const createPage = () => book?.type !== 'journal'
    ? router.push({ pathname: '/notebook/[id]/edit', params: { id } })
    : router.push({ pathname: '/(tabs)/journal', params: { notebookId: id, date: localDate() } });
  const totalWords = useMemo(() => entries.reduce((sum, entry) => sum + wordCount(entry.content), 0), [entries]);

  if (!bookLoaded) return <AppScreen title={t('notebook')} subtitle={msg('uiOpeningNotebook')} />;
  if (!book) return <AppScreen title={msg('uiNotebookNotFound')} subtitle={msg('uiThisNotebookWasDeletedOrTheLink')} right={<TouchableOpacity style={styles.tool} onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)')}><Text style={{ color: palette.accent }}>{t('back')}</Text></TouchableOpacity>} />;
  if (showGeneralReader) return <GeneralNotebookReader key={JSON.stringify([book.id, requestedPageId])} mode={effectivePageAnimation(pageAnimation, reducedMotion)} book={book} pages={generalPages} {...(requestedPageId ? { requestedPageId } : {})} onAdd={createPage} onRefresh={refresh} />;
  if (book.type === 'vocabulary') return <VocabularyNotebookReader book={book} />;
  if (book.type === 'planner') return <PlannerNotebookReader book={book} />;
  return <AppScreen title={book.title} titleLines={2} subtitle={format('pageWords', entries.length, totalWords)} themeId={book.themeId} scroll={false} contentStyle={styles.content} right={<View style={styles.readerTools}>
    {activePage && journalPageKey ? <NotebookSpeechControls owner={speechOwner} pageKey={journalPageKey} page={{ title: activePage.segment === 0 ? activePage.entry.title : '', blocks: activePage.blocks, ...(!activePage.entry.blocks.length ? { content: activePage.entry.content } : {}) }} /> : null}
    <TouchableOpacity style={styles.tool} onPress={() => setThemePicker(true)} accessibilityLabel={msg('uiChangeNotebookTheme')}><Palette size={18} color={palette.ink} /></TouchableOpacity>
  </View>}>
    <View style={[styles.bookHeader, { backgroundColor: theme.cover }]}><View style={styles.headerSpine} /><Text style={styles.headerOrnament}>{theme.ornament}</Text><View style={{ flex: 1 }}><Text style={[styles.bookTitle, { color: coverTextColor(theme.cover) }]}>{book.title}</Text><Text style={[styles.bookSub, { color: coverTextColor(theme.cover) }]}>{theme.name} {" " + msg('uiPersonalNotebook')}</Text></View>{activePage ? <TouchableOpacity style={styles.newPage} onPress={() => router.push({ pathname: '/(tabs)/journal', params: { notebookId: id, date: activePage.entry.date } })} accessibilityRole="button" accessibilityLabel={msg('uiEditEntry')}><Edit3 size={16} color={palette.icon} /></TouchableOpacity> : null}<TouchableOpacity style={styles.newPage} onPress={createPage} accessibilityRole="button" accessibilityLabel={t('addPage')}><Plus size={18} color={palette.icon} /></TouchableOpacity></View>
    <View style={styles.readerMeta}><Text style={styles.metaText}>{activePage ? new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${activePage.entry.date}T12:00:00`)) : msg('uiOpenYourFirstPage')}</Text><TouchableOpacity style={styles.toc} onPress={() => router.push('/search')}><Search size={15} color={palette.muted} /><Text style={styles.tocText}>{t('search')}</Text></TouchableOpacity></View>
    {activePage ? <>
      <BookPager index={safePageIndex} pageIds={pages.map((page) => `${page.entry.id}:${page.segment}`)} mode={effectivePageAnimation(pageAnimation, reducedMotion)} paper={theme.page} onSelect={selectJournalPage} renderPage={(index) => <PageSurface page={pages[index]!} pageNumber={index + 1} themeId={book.themeId} />} />
    </> : <View style={styles.empty}><BookOpen size={37} color={theme.accent} /><Text style={[styles.emptyTitle, { color: theme.ink }]}>{msg('uiThisNotebookIsEmpty')}</Text><Text style={[styles.emptyText, { color: theme.muted }]}>{msg('uiStartYourFirstPageWithAThought')}</Text><TouchableOpacity onPress={createPage} style={[styles.startButton, { backgroundColor: theme.cover }]}><Plus size={17} color={coverTextColor(theme.cover)} /><Text style={[styles.startText, { color: coverTextColor(theme.cover) }]}>{msg('uiFirstPage')}</Text></TouchableOpacity></View>}
    <Text style={styles.gestureHint}>{msg('uiSwipeToTurnThePage')}</Text>
    <LumiBottomSheet visible={themePicker} title={msg('uiBookTheme')} onClose={() => setThemePicker(false)}>{themeIds.map((themeId) => { const value = themes[themeId]; return <TouchableOpacity key={themeId} onPress={() => void chooseTheme(themeId)} style={[styles.themeRow, book.themeId === themeId ? { backgroundColor: palette.accentSoft } : null]}><View style={[styles.themeDot, { backgroundColor: value.cover }]} /><View style={{ flex: 1 }}><Text style={styles.themeRowTitle}>{value.name}</Text><Text style={styles.themeRowSub}>{value.subtitle}</Text></View>{book.themeId === themeId ? <Text style={{ color: palette.accent }}>✓</Text> : null}</TouchableOpacity>; })}</LumiBottomSheet>
  </AppScreen>;
}

function GeneralNotebookReader({ book, pages, requestedPageId, onAdd, onRefresh, mode }: { mode: PageAnimation; book: Notebook; pages: NotebookPage[]; requestedPageId?: string; onAdd: () => void; onRefresh: () => Promise<void> }) {
  const t = useTranslation();
  const { palette } = useAppAppearance();
  const styles = usePaletteStyles(createStyles);
  const readerStyles = usePaletteStyles(createReaderStyles);
  const db = useSQLiteContext(); const theme = useNotebookTheme(book.themeId);
  const [rename, setRename] = useState(false); const [title, setTitle] = useState(''); const [books, setBooks] = useState<Notebook[]>([]);
  const [actionsOpen, setActionsOpen] = useState(false); const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmRenameDiscard, setConfirmRenameDiscard] = useState(false);
  const [bookmark, setBookmark] = useState<string | null>(null);
  const [useRequestedPage, setUseRequestedPage] = useState(true);
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    let active = true;
    void readSetting(db, `reading:${book.id}`).then(saved => {
      if (active) {
        setBookmark(saved);
        setRestored(true);
      }
    }).catch(() => { if (active) setRestored(true); });
    return () => { active = false; };
  }, [book.id, db, requestedPageId]);
  const index = resolveNotebookPageIndex(bookmark, pages, useRequestedPage ? requestedPageId : undefined);
  const active = pages[index];
  const speechOwner = useSpeechScope(active?.id, restored && Boolean(active));
  const setIndex = useCallback((target: number) => {
    const page = pages[target];
    if (!page) return;
    speech.stop(speechOwner);
    const location = JSON.stringify({ pageId: page.id, index: target });
    setUseRequestedPage(false);
    setBookmark(location);
    void writeSetting(db, `reading:${book.id}`, location).catch(error => { if (__DEV__) console.warn('[LUMI reader]', error); });
  }, [book.id, db, pages, speechOwner]);
  if (!restored) return <AppScreen title={book.title} subtitle={msg('uiOpeningPage')} />;
  const manage = async () => {
    if (!active) return;
    setActionsOpen(true);
  };
  return <AppScreen title={book.title} titleLines={2} subtitle={format('pageCount', pages.length)} themeId={book.themeId} scroll={false} contentStyle={readerStyles.generalReader} right={<View style={styles.readerTools}>
    {active ? <NotebookSpeechControls owner={speechOwner} pageKey={active.id} page={active} /> : null}
    <TouchableOpacity style={styles.tool} onPress={onAdd} accessibilityLabel={t('addPage')}><Plus size={19} color={palette.ink} /></TouchableOpacity>
  </View>}>
    <View style={[styles.bookHeader, { backgroundColor: theme.cover }]}><View style={styles.headerSpine} /><Text style={styles.headerOrnament}>{theme.ornament}</Text><View style={{ flex: 1 }}><Text style={[styles.bookTitle, { color: coverTextColor(theme.cover) }]}>{book.title}</Text><Text style={[styles.bookSub, { color: coverTextColor(theme.cover) }]}>{book.type === 'vocabulary' ? msg('uiLanguageLearningReading') : msg('uiGeneralNotebookReadOnly')}</Text></View><TouchableOpacity style={styles.newPage} onPress={onAdd} accessibilityRole="button"><Plus size={17} color={palette.icon} /></TouchableOpacity></View>
    {active ? <>
      <View style={styles.readerMeta}><Text style={styles.metaText}>{active.title || format('pageNumber', index + 1)}</Text><TouchableOpacity onPress={manage} style={styles.toc}><Text style={styles.tocText}>{msg('uiPageActions')}</Text></TouchableOpacity></View>
      <BookPager index={index} pageIds={pages.map((page) => page.id)} mode={mode} paper={theme.page} onSelect={setIndex} renderPage={(pageIndex) => { const page = pages[pageIndex]!; return <ScrollView style={readerStyles.generalPageScroll} contentContainerStyle={{ flexGrow: 1 }}><View style={[readerStyles.generalPage, { backgroundColor: theme.page, borderColor: theme.line }]}><View style={styles.pageTop}><Text style={[styles.pageBrand, { color: theme.muted }]}>L U M I</Text><Text style={[styles.pageCounter, { color: theme.muted }]}>{pageIndex + 1}</Text></View>{page.title ? <Text style={[readerStyles.generalTitle, { color: theme.ink, fontFamily: theme.serif }]}>{page.title}</Text> : null}{page.blocks.map((block) => block.type === 'image' && block.uri ? <Image key={block.id} source={{ uri: mediaUri(block.uri) }} style={styles.readerImage} resizeMode="contain" /> : block.type === 'vocabulary_columns' ? <VocabularyColumnsBlock key={block.id} block={block} editable={false} /> : <FormattedText key={block.id} linkColor={theme.accent} content={block.type === 'list' ? `${block.ordered ? '1.' : '•'} ${block.text ?? ''}` : block.type === 'checklist' ? `${block.checked ? '☑' : '☐'} ${block.text ?? ''}` : block.text ?? ''} style={[styles.readerText, { color: theme.ink, fontFamily: theme.serif }, block.type === 'heading' ? [styles.readerHeading, { fontSize: block.level === 1 ? 24 : block.level === 3 ? 16 : 20 }] : null, block.type === 'quote' ? [styles.readerQuote, { borderColor: theme.accent }] : null, block.type === 'code' ? styles.readerCode : null, block.type === 'checklist' && block.checked ? { textDecorationLine: 'line-through', opacity: 0.6 } : null]} />)}</View></ScrollView>; }} />
      <View style={readerStyles.generalActions}><TouchableOpacity style={readerStyles.readEdit} onPress={() => router.push({ pathname: '/notebook/[id]/edit', params: { id: book.id, pageId: active.id } })}><Edit3 size={16} color={palette.selectedText} /><Text style={readerStyles.readEditText}>{t('edit')}</Text></TouchableOpacity><TouchableOpacity onPress={onAdd} style={readerStyles.readAdd}><Plus size={16} color={palette.accent} /><Text style={readerStyles.readAddText}>{t('newPage')}</Text></TouchableOpacity></View>
    </> : <View style={styles.empty}><BookOpen size={36} color={theme.accent} /><Text style={[styles.emptyTitle, { color: theme.ink }]}>{msg('uiNotebookIsEmpty')}</Text><Text style={[styles.emptyText, { color: theme.muted }]}>{msg('uiWriteYourFirstEntry')}</Text><TouchableOpacity onPress={onAdd} style={[styles.startButton, { backgroundColor: theme.cover }]}><Plus size={17} color={coverTextColor(theme.cover)} /><Text style={[styles.startText, { color: coverTextColor(theme.cover) }]}>{msg('uiAddFirstPage')}</Text></TouchableOpacity></View>}
    <LumiDialog visible={rename && !confirmRenameDiscard} title={t('pageTitle')} onClose={() => { if (title !== active?.title) setConfirmRenameDiscard(true); else setRename(false); }} >
      <TextInput value={title} onChangeText={setTitle} style={readerStyles.renameInput} autoFocus placeholder={t('pageTitle')} returnKeyType="done" />
      <View style={readerStyles.renameActions}><TouchableOpacity accessibilityRole="button" onPress={() => { if (title !== active?.title) setConfirmRenameDiscard(true); else setRename(false); }}><Text style={styles.tocText}>{t('cancel')}</Text></TouchableOpacity><TouchableOpacity accessibilityRole="button" onPress={() => { if (active) void renameNotebookPage(db, active.id, title).then(async () => { setRename(false); await onRefresh(); }); }}><Text style={readerStyles.renameSave}>{t('save')}</Text></TouchableOpacity></View>
    </LumiDialog>
    <LumiConfirmDialog visible={confirmRenameDiscard} title={msg('uiDiscardUnsavedChanges')} message={msg('uiTheNewNameWillBeLost')} confirmLabel={msg('uiDiscardChange')} onClose={() => setConfirmRenameDiscard(false)} onConfirm={() => { setConfirmRenameDiscard(false); setRename(false); }} />
    <LumiBottomSheet visible={books.length > 0} title={msg('uiMoveToWhichNotebook')} onClose={() => setBooks([])}>{books.map((item) => <TouchableOpacity key={item.id} style={[readerStyles.moveRow, { borderColor: palette.line }]} onPress={() => { if (active) void moveNotebookPage(db, active.id, item.id).then(async () => { setBooks([]); setIndex(0); await onRefresh(); }); }}><Text style={styles.themeRowTitle}>{item.title}</Text><Text style={styles.themeRowSub}>{item.type}</Text></TouchableOpacity>)}</LumiBottomSheet>
    <LumiActionSheet visible={actionsOpen} title={active?.title || msg('uiPageActions')} onClose={() => setActionsOpen(false)} actions={[
      { label: msg('uiRenamePage'), onPress: () => { setActionsOpen(false); if (active) { setTitle(active.title); setRename(true); } } },
      { label: msg('uiDuplicatePage'), onPress: () => { setActionsOpen(false); if (active) void duplicateNotebookPage(db, active.id).then(onRefresh); } },
      { label: msg('uiMoveToAnotherNotebook'), onPress: () => { setActionsOpen(false); void listNotebooks(db).then((items) => setBooks(items.filter((item) => item.id !== book.id))); } },
      { label: msg('uiDeletePage'), destructive: true, onPress: () => { setActionsOpen(false); setConfirmDelete(true); } }
    ]} />
    <LumiConfirmDialog visible={confirmDelete} title={msg('uiDeleteThisPage')} message={msg('uiThisPageWillBePermanentlyDeletedThe')} confirmLabel={msg('uiDeletePage')} onClose={() => setConfirmDelete(false)} onConfirm={() => { setConfirmDelete(false); if (active) void deleteNotebookPage(db, active.id).then(async () => { setIndex(Math.max(0, index - 1)); await onRefresh(); }); }} />
  </AppScreen>;
}

function VocabularyNotebookReader({ book }: { book: Notebook }) {
  const t = useTranslation();
  const { palette } = useAppAppearance();
  const styles = usePaletteStyles(createStyles);
  const readerStyles = usePaletteStyles(createReaderStyles);
  const db = useSQLiteContext();
  const [pages, setPages] = useState<NotebookPage[]>([]);
  const today = localDate();
  const selection = useMemo(() => ({ notebookId: book.id, includeUnassigned: true, today }), [book.id, today]);
  const { rows, total, loading, failed, hasMore, refresh, loadMore } = useVocabularyPages(selection, false);
  const speechOwner = useSpeechScope(book.id);
  useFocusEffect(useCallback(() => {
    let active = true;
    void listNotebookPages(db, book.id).then((items) => { if (active) setPages(items); }).catch(() => {});
    return () => { active = false; };
  }, [book.id, db]));
  const openVocabulary = () => router.push({ pathname: '/(tabs)/vocabulary', params: { notebookId: book.id } });
  const addPage = () => router.push({ pathname: '/notebook/[id]/edit', params: { id: book.id } });
  return <AppScreen scroll={false} title={book.title} subtitle={format('dictionaryPages', total, pages.length)} themeId={book.themeId} right={<TouchableOpacity style={styles.tool} onPress={openVocabulary} accessibilityLabel={msg('uiOpenWordCollection')}><Languages size={17} color={palette.ink} /></TouchableOpacity>}>
    <FlatList data={rows ?? []} keyExtractor={(word) => word.id} initialNumToRender={10}
      ListHeaderComponent={<View style={readerStyles.vocabularySectionHeader}><Text style={readerStyles.archiveTitle}>{msg('uiWordCollection') + " "}{total}</Text><TouchableOpacity onPress={openVocabulary}><Text style={readerStyles.readAddText}>{msg('uiOpenWords')}</Text></TouchableOpacity></View>}
      renderItem={({ item: word }) => <View style={[readerStyles.notebookCard, { backgroundColor: palette.paper, borderColor: palette.line }]}>
      <View style={readerStyles.translationList}>{vocabularyLines(word).map((item) => <View key={item.key} style={readerStyles.translationRow}>
        <Text style={readerStyles.languageTag}>{item.languageCode.toUpperCase()}</Text>
        <Text style={readerStyles.translationValue}>{item.value}</Text>
        <PronounceButton owner={speechOwner} wordId={word.id} line={item} />
      </View>)}</View>
        {word.example ? <Text style={readerStyles.wordExample}>{word.example}</Text> : null}
        <Text style={readerStyles.wordStatus}>{word.favorite ? msg('uiFavoritesLabel') + ' ' : ''}{word.learned ? t('learned') : format('reviewDate', word.nextReview)}</Text>
        <TouchableOpacity onPress={() => router.push({ pathname: '/(tabs)/vocabulary', params: { notebookId: book.id, wordId: word.id } })} style={readerStyles.wordEdit}>
          <Text style={readerStyles.readAddText}>{t('readEdit')}</Text>
        </TouchableOpacity>
      </View>}
      ItemSeparatorComponent={WordSeparator}
      ListEmptyComponent={loading ? <ActivityIndicator color={palette.accent} accessibilityLabel={t('loading')} /> :
        failed ? <PrimaryButton secondary title={t('voiceRetry')} onPress={() => void refresh()} /> :
          <Text style={styles.emptyText}>{t('uiNoDictionaryEntriesYet')}</Text>}
      ListFooterComponent={<>
        {!!rows?.length && hasMore && (loading ?
          <ActivityIndicator color={palette.accent} accessibilityLabel={t('loading')} /> :
          <PrimaryButton secondary title={t(failed ? 'voiceRetry' : 'vocabularyLoadMore')} onPress={() => void loadMore()} />)}
    <View style={readerStyles.vocabularySectionHeader}><Text style={readerStyles.archiveTitle}>{msg('uiNotebookPages') + " "}{pages.length}</Text><TouchableOpacity onPress={addPage} style={readerStyles.pageAdd}><Plus size={15} color={palette.accent} /><Text style={readerStyles.readAddText}>{t('newPage')}</Text></TouchableOpacity></View>
    {pages.map((page, index) => <View key={page.id} style={[readerStyles.notebookCard, { backgroundColor: palette.paper, borderColor: palette.line }]}>
      <TouchableOpacity onPress={() => router.push({ pathname: '/notebook/[id]', params: { id: book.id, pageId: page.id } })} accessibilityRole="button" accessibilityLabel={format('openReader', page.title || `Бет ${index + 1}`)}>
        <Text style={readerStyles.translationValue}>{page.title || format('pageNumber', index + 1)}</Text>
        <Text numberOfLines={3} style={readerStyles.wordExample}>{page.content || page.blocks.map((block) => block.text ?? '').join(' ') || msg('uiThisPageContainsTextBlocks')}</Text>
      </TouchableOpacity>
      <View style={readerStyles.pageActions}>
        <TouchableOpacity onPress={() => router.push({ pathname: '/notebook/[id]', params: { id: book.id, pageId: page.id } })} style={readerStyles.wordEdit}><Text style={readerStyles.readAddText}>{t('read')}</Text></TouchableOpacity>
        <TouchableOpacity onPress={() => router.push({ pathname: '/notebook/[id]/edit', params: { id: book.id, pageId: page.id } })} style={readerStyles.wordEdit}><Text style={readerStyles.readAddText}>{t('edit')}</Text></TouchableOpacity>
      </View>
    </View>)}
    {!pages.length ? <View style={styles.empty}><Text style={styles.emptyText}>{msg('uiNoNotebookPagesYet')}</Text><TouchableOpacity style={[readerStyles.readAdd, { alignSelf: 'center', marginTop: 10 }]} onPress={addPage}><Plus size={15} color={palette.accent} /><Text style={readerStyles.readAddText}>{msg('uiAddFirstPage')}</Text></TouchableOpacity></View> : null}
      </>}
    />
  </AppScreen>;
}

function WordSeparator() {
  return <View style={{ height: 9 }} />;
}

function PlannerNotebookReader({ book }: { book: Notebook }) {
  const t = useTranslation();
  const { palette } = useAppAppearance();
  const styles = usePaletteStyles(createStyles);
  const readerStyles = usePaletteStyles(createReaderStyles);
  const db = useSQLiteContext(); const [tasks, setTasks] = useState<PlannerTask[]>([]); const [pages, setPages] = useState<NotebookPage[]>([]);
  useFocusEffect(useCallback(() => {
    let active = true;
    void Promise.all([listTasks(db, localDate(), book.id), listNotebookPages(db, book.id)]).then(([items, storedPages]) => {
      if (active) { setTasks(items); setPages(storedPages); }
    }).catch(error => { if (__DEV__) console.warn('[LUMI planner]', error); });
    return () => { active = false; };
  }, [book.id, db]));
  return <AppScreen title={book.title} subtitle={msg('uiTodaySPlanReading')} themeId={book.themeId} right={<TouchableOpacity style={styles.tool} onPress={() => router.push({ pathname: '/(tabs)/planner', params: { notebookId: book.id } })}><Edit3 size={17} color={palette.ink} /></TouchableOpacity>}>
    <View style={{ gap: 8 }}>{tasks.map((task) => <View key={task.id} style={readerStyles.taskReadRow}><Text style={{ color: task.completed ? palette.green : palette.accent }}>{task.completed ? '✓' : '○'}</Text><Text style={[readerStyles.taskReadText, task.completed ? { textDecorationLine: 'line-through' } : null]}>{task.title}</Text>{task.dueTime ? <Text style={readerStyles.taskReadTime}>{task.dueTime}</Text> : null}</View>)}</View>
    {!tasks.length ? <Text style={styles.emptyText}>{msg('uiNoTasksPlannedForToday')}</Text> : null}<TouchableOpacity style={[readerStyles.readEdit, { alignSelf: 'center', marginTop: 18 }]} onPress={() => router.push({ pathname: '/(tabs)/planner', params: { notebookId: book.id } })}><Edit3 size={16} color={palette.selectedText} /><Text style={readerStyles.readEditText}>{t('editPlan')}</Text></TouchableOpacity>
    {pages.length ? <><Text style={readerStyles.archiveTitle}>{t('pages')}</Text>{pages.map((page, index) => <View key={page.id} style={[readerStyles.notebookCard, { backgroundColor: palette.paper, borderColor: palette.line }]}><Text style={readerStyles.translationValue}>{page.title || format('pageNumber', index + 1)}</Text><Text style={readerStyles.wordExample}>{page.content || page.blocks.map((block) => block.text ?? '').join(' ')}</Text><TouchableOpacity onPress={() => router.push({ pathname: '/notebook/[id]/edit', params: { id: book.id, pageId: page.id } })} style={readerStyles.wordEdit}><Text style={readerStyles.readAddText}>{t('edit')}</Text></TouchableOpacity></View>)}</> : null}
  </AppScreen>;
}



const createReaderStyles = (palette: AppPalette) => StyleSheet.create({
  notebookCard: { borderRadius: 15, borderWidth: 1, padding: 13, marginBottom: 9 },
  generalReader: { paddingHorizontal: 16, paddingBottom: 8 },
  generalPageScroll: { flex: 1, marginBottom: 7 },
  generalPage: { flexGrow: 1, minHeight: 400, borderWidth: 1, borderRadius: 17, padding: 18 },
  generalTitle: { fontSize: 22, fontWeight: '700', marginVertical: 8 },
  generalActions: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 12, paddingVertical: 6 },
  readEdit: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: palette.ink, borderRadius: 12, paddingHorizontal: 15, paddingVertical: 11 },
  readEditText: { color: palette.selectedText, fontSize: 12, fontWeight: '700' },
  readAdd: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: palette.iconContainer, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11 },
  readAddText: { color: palette.accent, fontSize: 12, fontWeight: '700' },
  renameInput: { backgroundColor: palette.paper, borderWidth: 1, borderColor: palette.line, borderRadius: 11, padding: 12, color: palette.ink },
  renameActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 20, paddingTop: 7 },
  renameSave: { color: palette.accent, fontWeight: '700' },
  moveRow: { minHeight: 54, justifyContent: 'center', paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  archiveTitle: { color: palette.ink, fontFamily: 'serif', fontSize: 17, fontWeight: '700', marginTop: 20, marginBottom: 8 },
  vocabularySectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pageAdd: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingTop: 10 },
  pageActions: { flexDirection: 'row', gap: 20, borderTopWidth: StyleSheet.hairlineWidth, borderColor: palette.line, marginTop: 6 },
  translationList: { gap: 5 },
  translationRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  languageTag: { width: 32, color: palette.muted, fontSize: 9, fontWeight: '700' },
  translationValue: { color: palette.ink, fontSize: 15, flex: 1 },
  wordExample: { color: palette.muted, fontSize: 12, fontStyle: 'italic', marginTop: 8 },
  wordStatus: { color: palette.muted, fontSize: 10, marginTop: 7 },
  wordEdit: { alignSelf: 'flex-start', paddingTop: 9 },
  taskReadRow: { flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: palette.paper, borderRadius: 12, padding: 12 },
  taskReadText: { flex: 1, color: palette.ink, fontSize: 14 },
  taskReadTime: { color: palette.muted, fontSize: 11 }
});

const createStyles = (palette: AppPalette) => StyleSheet.create({
  content: { paddingHorizontal: 16, paddingBottom: 8 },
  tool: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.iconContainer },
  readerTools: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  bookHeader: { height: 80, borderRadius: 16, paddingHorizontal: 17, flexDirection: 'row', alignItems: 'center', gap: 12, overflow: 'hidden' },
  headerSpine: { position: 'absolute', left: 12, top: 0, bottom: 0, width: 1, backgroundColor: '#FFFFFF44' },
  headerOrnament: { color: '#EED7A5', fontSize: 25 },
  bookTitle: { color: '#FFF9F1', fontFamily: 'serif', fontSize: 19, fontWeight: '700' },
  bookSub: { color: '#FFFFFFB3', fontSize: 10, marginTop: 4, letterSpacing: 0.5 },
  newPage: { width: 48, height: 48, backgroundColor: palette.iconContainer, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  readerMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 11 },
  metaText: { color: palette.muted, fontSize: 11, textTransform: 'capitalize' },
  toc: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 5, padding: 5 },
  tocText: { color: palette.muted, fontSize: 11 },
  pageTop: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  pageBrand: { fontSize: 8, letterSpacing: 3, fontWeight: '700' },
  pageCounter: { fontSize: 10 },
  readerText: { fontSize: 16, lineHeight: 24, marginBottom: 10, paddingLeft: 20 },
  readerHeading: { fontSize: 19, fontWeight: '700', marginTop: 4, marginBottom: 8 },
  readerQuote: { fontStyle: 'italic', borderLeftWidth: 2, paddingLeft: 10, marginLeft: 18 },
  readerCode: { fontFamily: 'monospace', fontSize: 13, backgroundColor: '#0000000D', padding: 7, borderRadius: 5 },
  readerImage: { width: '100%', height: 195, marginVertical: 8, borderRadius: 11 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 25 },
  emptyTitle: { fontFamily: 'serif', fontSize: 20, fontWeight: '700', marginTop: 14 },
  emptyText: { color: palette.muted, fontSize: 13, marginTop: 6, textAlign: 'center' },
  startButton: { paddingVertical: 12, paddingHorizontal: 18, borderRadius: 13, flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 18 },
  startText: { color: '#FFF9F1', fontWeight: '700', fontSize: 12 },
  gestureHint: { color: palette.muted, fontSize: 10, textAlign: 'center', paddingBottom: 3 },
  themeRow: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 10, borderRadius: 12 },
  themeDot: { width: 30, height: 37, borderRadius: 7 },
  themeRowTitle: { color: palette.ink, fontWeight: '700', fontSize: 13 },
  themeRowSub: { color: palette.muted, fontSize: 10, marginTop: 2 }
});
