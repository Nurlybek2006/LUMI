import { noun, format, currentMessage as msg, useTranslation } from '@/localization/useLanguage';
import type { Palette as AppPalette } from '@/services/appearance';
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Text, View, Alert, FlatList, Keyboard, ScrollView, StyleSheet, TextInput, TouchableOpacity, useWindowDimensions } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { BookOpenCheck, Download, Heart, Languages, Pencil, Plus, Search, Sparkles, Trash2, Upload, X } from 'lucide-react-native';
import { AppScreen, Card, PrimaryButton, TextField, useAppAppearance, usePaletteStyles } from '@/components/ui';
import { deleteWord, listVocabularyLanguages, listWords, saveMultilingualWord, saveMultilingualWords, saveVocabularyLanguages, setWordFavorite, setWordLearningStatus, type VocabularySort } from '@/database/repository';
import { exportVocabulary, importVocabulary } from '@/services/vocabularyTransfer';
import { localDate } from '@/utils/core';
import type { VocabularyWord } from '@/types/models';
import { matchesVocabularySearch, normalizeVocabularyTranslations, parseBulkVocabulary, vocabularyLines } from '@/utils/vocabulary';
import { randomUUID } from 'expo-crypto';
import { LumiConfirmDialog } from '@/components/LumiModal';
import { KeyboardSheet } from '@/components/KeyboardSheet';
import { VocabularyLanguageButton, VocabularyLanguageChoices, VocabularyLanguageOrder } from '@/components/VocabularyLanguagePicker';
import { availableVocabularyLanguages, defaultVocabularyLanguages, isValidVocabularyLanguageOrder, isVocabularyLanguage, normalizeVocabularyLanguage, vocabularyLanguageName as languageName, type VocabularyLanguage } from '@/utils/vocabularyLanguages';
import { PronounceButton } from '@/components/SpeechButton';
import { useSpeechScope } from '@/services/speech';
import type { SpeechOwner } from '@/services/speechPlayback';


type TranslationDraft = { key: string; id?: string; languageCode: string; value: string };
type Styles = ReturnType<typeof createStyles>;
type CardCopy = { languageName: (code: string) => string; edit: string; learned: string; needsReview: string; markLearned: string; markLearning: string; addFavorite: string; removeFavorite: string; deleteWord: string; tags: string };
const BULK_PREVIEW_ROWS = 30;
const hasLegacyLanguage = (word: VocabularyWord) => vocabularyLines(word).some((line) => !isVocabularyLanguage(line.languageCode));

export default function VocabularyScreen() {
  const t = useTranslation();
  const styles = usePaletteStyles(createStyles);
  const extraStyles = usePaletteStyles(createExtraStyles);
  const { palette } = useAppAppearance();
  const { height: windowHeight } = useWindowDimensions();
  const db = useSQLiteContext();
  const { wordId, notebookId: selectedNotebookId } = useLocalSearchParams<{ wordId?: string; notebookId?: string }>();
  const vocabularyNotebookId = selectedNotebookId ?? 'vocabulary';
  const speechOwner = useSpeechScope(vocabularyNotebookId);
  const list = useRef<FlatList<VocabularyWord>>(null);
  const revealedWord = useRef<string | null>(null);
  const [words, setWords] = useState<VocabularyWord[]>([]);
  const [languages, setLanguages] = useState<string[]>([...defaultVocabularyLanguages]);
  const entryLanguages = useMemo(() => languages.filter(isVocabularyLanguage), [languages]);
  const [quickValues, setQuickValues] = useState<Record<string, string>>({});
  const [quickMessage, setQuickMessage] = useState('');
  const [languageModal, setLanguageModal] = useState(false);
  const [languageDraft, setLanguageDraft] = useState<string[]>([]);
  const [languageSaving, setLanguageSaving] = useState(false);
  const [bulkModal, setBulkModal] = useState(false);
  const [bulkLanguages, setBulkLanguages] = useState<string[]>([]);
  const [bulkLanguageDraft, setBulkLanguageDraft] = useState<string[]>([]);
  const [bulkLanguagePicker, setBulkLanguagePicker] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkSaving, setBulkSaving] = useState(false);
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState<VocabularyWord | null>(null);
  const [editTranslations, setEditTranslations] = useState<TranslationDraft[]>([]);
  const [wordLanguagePicker, setWordLanguagePicker] = useState<string | null>(null);
  const [example, setExample] = useState('');
  const [exampleTranslation, setExampleTranslation] = useState('');
  const [notes, setNotes] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [favoriteInput, setFavoriteInput] = useState(false);
  const [filter, setFilter] = useState<'all' | 'due' | 'learned' | 'favorite' | 'legacy'>('all');
  const [sort, setSort] = useState<VocabularySort>('due');
  const [initialWord, setInitialWord] = useState('');
  const [discard, setDiscard] = useState<'word' | 'languages' | 'bulk' | null>(null);
  const closeWord = () => {
    if (wordLanguagePicker !== null) { setWordLanguagePicker(null); return; }
    const draft = JSON.stringify([editTranslations, example, exampleTranslation, notes, tagsText, favoriteInput]);
    if (draft !== initialWord) setDiscard('word');
    else setModal(false);
  };
  const closeBulk = () => {
    if (bulkSaving) return;
    if (bulkLanguagePicker) { setBulkLanguagePicker(false); return; }
    if (bulkText.trim()) setDiscard('bulk'); else setBulkModal(false);
  };
  const openLanguages = () => { Keyboard.dismiss(); setLanguageDraft([...languages]); setLanguageModal(true); };
  const openBulkLanguagePicker = () => { Keyboard.dismiss(); setBulkLanguageDraft([...bulkLanguages]); setBulkLanguagePicker(true); };
  const closeLanguages = () => {
    if (languageSaving) return;
    if (JSON.stringify(languageDraft) === JSON.stringify(languages)) setLanguageModal(false);
    else setDiscard('languages');
  };
  const [deleteTarget, setDeleteTarget] = useState<VocabularyWord | null>(null);

  // All entries of the notebook are loaded once (translations in batches); search filters them in memory.
  const refresh = useCallback(async () => { const [items, configured] = await Promise.all([listWords(db, '', sort, vocabularyNotebookId), listVocabularyLanguages(db, vocabularyNotebookId)]); setWords(items); setLanguages(configured); }, [db, sort, vocabularyNotebookId]);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  const searchText = useDeferredValue(query);
  const today = localDate();
  const reviewable = useMemo(() => words.filter((word) => word.nextReview <= today && !word.learned), [words, today]);
  const legacyWords = useMemo(() => words.filter(hasLegacyLanguage), [words]);
  const activeFilter = filter === 'legacy' && !legacyWords.length ? 'all' : filter;
  const visible = useMemo(() => words.filter((word) => (activeFilter === 'all' || (activeFilter === 'due' && word.nextReview <= today && !word.learned) || (activeFilter === 'learned' && word.learned) || (activeFilter === 'favorite' && word.favorite) || (activeFilter === 'legacy' && hasLegacyLanguage(word))) && matchesVocabularySearch(word, searchText)), [words, activeFilter, searchText, today]);
  useEffect(() => {
    if (!wordId || revealedWord.current === wordId) return;
    const index = visible.findIndex((word) => word.id === wordId);
    if (index < 0) return;
    revealedWord.current = wordId;
    const frame = requestAnimationFrame(() => list.current?.scrollToIndex({ index, viewPosition: 0.15, animated: true }));
    return () => cancelAnimationFrame(frame);
  }, [wordId, visible]);

  const resetForm = useCallback((word?: VocabularyWord) => {
    const stored = word?.translations?.length ? word.translations : word ? [{ id: `${word.id}:source`, languageCode: word.sourceLanguage, value: word.source }, { id: `${word.id}:target`, languageCode: word.targetLanguage, value: word.translation }] : [];
    const configuredCodes = [...new Set([...stored.map((item) => item.languageCode), ...entryLanguages.filter((code) => !stored.some((item) => normalizeVocabularyLanguage(item.languageCode) === code))])];
    setEditing(word ?? null);
    const translations = configuredCodes.map((languageCode) => {
      const item = stored.find((candidate) => candidate.languageCode === languageCode);
      return { key: item?.id ?? randomUUID(), ...(item?.id ? { id: item.id } : {}), languageCode, value: item?.value ?? '' };
    });
    setEditTranslations(translations);
    setWordLanguagePicker(null);
    setInitialWord(JSON.stringify([translations, word?.example ?? '', word?.exampleTranslation ?? '', word?.notes ?? '', word?.tags?.join(', ') ?? '', word?.favorite ?? false]));
    setExample(word?.example ?? ''); setExampleTranslation(word?.exampleTranslation ?? ''); setNotes(word?.notes ?? ''); setTagsText(word?.tags?.join(', ') ?? ''); setFavoriteInput(word?.favorite ?? false); setModal(true);
  }, [entryLanguages]);
  const chooseWordLanguage = (key: string) => { Keyboard.dismiss(); setWordLanguagePicker((current) => current === key ? null : key); };
  const pickWordLanguage = (code: VocabularyLanguage) => {
    const key = wordLanguagePicker;
    setEditTranslations((items) => key === '' ? [...items, { key: randomUUID(), languageCode: code, value: '' }] :
      items.map((item) => item.key === key && item.languageCode !== code ? { key: item.key, value: item.value, languageCode: code } : item));
    setWordLanguagePicker(null);
  };
  const removeTranslation = (key: string) => setEditTranslations((items) => {
    if (items.length <= 2) { Alert.alert(msg('uiTwoLanguagesRequired'), msg('uiKeepAtLeastTwoLanguagesInThe')); return items; }
    return items.filter((item) => item.key !== key);
  });
  const moveTranslation = (index: number, direction: -1 | 1) => setEditTranslations((items) => {
    const target = index + direction; if (target < 0 || target >= items.length) return items;
    const next = [...items]; [next[index], next[target]] = [next[target]!, next[index]!]; return next;
  });
  const saveQuick = async () => {
    const translations = entryLanguages.map((languageCode) => ({ languageCode, value: quickValues[languageCode] ?? '' }));
    if (translations.filter((item) => item.value.trim()).length < 2) { Alert.alert(msg('uiEnterTheWords'), msg('uiEnterTheWordInAtLeastTwo')); return; }
    try { await saveMultilingualWord(db, { notebookId: vocabularyNotebookId, translations }); setQuickValues({}); setQuickMessage(msg('uiSavedEnterTheNextWord')); await refresh(); }
    catch (error) { Alert.alert(msg('uiSaveError'), error instanceof Error ? error.message : msg('uiPleaseTryAgain')); }
  };
  const saveLanguages = async () => {
    if (languageSaving || !isValidVocabularyLanguageOrder(languageDraft)) return;
    setLanguageSaving(true);
    try { await saveVocabularyLanguages(db, vocabularyNotebookId, languageDraft); setLanguages(languageDraft); setLanguageModal(false); }
    catch { Alert.alert(t('uiCouldNotSaveLanguages'), t('uiPleaseTryAgain')); }
    finally { setLanguageSaving(false); }
  };
  const bulkRows = useMemo(() => isValidVocabularyLanguageOrder(bulkLanguages) ? parseBulkVocabulary(bulkText, bulkLanguages) : [], [bulkText, bulkLanguages]);
  const bulkInvalid = bulkRows.filter((row) => row.error).length;
  const bulkValid = bulkRows.length - bulkInvalid;
  const bulkPreview = useMemo(() => { const shown = new Set(bulkRows.filter((row) => !row.error).slice(0, BULK_PREVIEW_ROWS).map((row) => row.line)); return bulkRows.filter((row) => row.error || shown.has(row.line)); }, [bulkRows]);
  const bulkHidden = bulkRows.length - bulkPreview.length;
  const importBulk = async () => {
    if (!bulkRows.length || bulkInvalid || bulkSaving) return;
    setBulkSaving(true);
    try {
      // One transaction: either every row is saved or none is.
      await saveMultilingualWords(db, bulkRows.map((row) => ({ notebookId: vocabularyNotebookId, translations: row.values.map((value, index) => ({ languageCode: bulkLanguages[index]!, value })) })));
      setBulkText(''); setBulkModal(false); await refresh(); Alert.alert(msg('uiImportComplete'), format('wordsAdded', bulkRows.length));
    } catch (error) { Alert.alert(msg('uiImportFailed'), error instanceof Error ? error.message : msg('uiPleaseTryAgain')); }
    finally { setBulkSaving(false); }
  };
  const save = async () => {
    try {
      const legacyCodes = new Set(editing ? vocabularyLines(editing).filter((line) => !isVocabularyLanguage(line.languageCode)).map((line) => line.languageCode) : []);
      const translations = normalizeVocabularyTranslations(editTranslations, legacyCodes);
      await saveMultilingualWord(db, { ...(editing ? { id: editing.id, learned: editing.learned, repetitions: editing.repetitions, nextReview: editing.nextReview, createdAt: editing.createdAt } : {}), notebookId: editing?.notebookId ?? vocabularyNotebookId, translations, example, exampleTranslation, notes, tags: tagsText.split(',').map((tag) => tag.trim()).filter(Boolean), favorite: favoriteInput });
      setModal(false); await refresh();
    }
    catch (error) { Alert.alert(msg('uiSaveError'), error instanceof Error ? error.message : msg('uiTryAgain')); }
  };
  const toggleFavorite = useCallback(async (word: VocabularyWord) => {
    try {
      await setWordFavorite(db, word.id, !word.favorite);
      await refresh();
    } catch (error) { Alert.alert(msg('uiSaveError'), error instanceof Error ? error.message : msg('uiPleaseTryAgain')); }
  }, [db, refresh]);
  const toggleLearned = useCallback((word: VocabularyWord) => {
    setWordLearningStatus(db, word.id, !word.learned).then(refresh).catch((error: unknown) => Alert.alert(msg('uiSaveError'), error instanceof Error ? error.message : msg('uiPleaseTryAgain')));
  }, [db, refresh]);
  const askDelete = useCallback((word: VocabularyWord) => setDeleteTarget(word), []);
  const transfer = async (type: 'export' | 'import') => {
    try { if (type === 'export') await exportVocabulary(db); else { const count = await importVocabulary(db); if (count) Alert.alert(msg('uiImportComplete'), format('wordsUpdated', count)); await refresh(); } }
    catch (error) { Alert.alert(type === 'export' ? msg('uiExportFailed') : msg('uiImportFailed'), error instanceof Error ? error.message : msg('uiTryAgain')); }
  };

  const copy = useMemo<CardCopy>(() => ({ languageName, edit: t('edit'), learned: msg('uiLearned'), needsReview: msg('uiNeedsReview'), markLearned: msg('uiMarkAsLearned'), markLearning: msg('uiMarkAsLearning'), addFavorite: msg('uiAddToFavorites'), removeFavorite: msg('uiRemoveFromFavorites'), deleteWord: msg('uiDeleteWord'), tags: msg('uiTags') }), [t]);
  const renderWord = useCallback(({ item }: { item: VocabularyWord }) => <WordCard word={item} speechOwner={speechOwner} highlighted={item.id === wordId} today={today} copy={copy} styles={styles} palette={palette} onEdit={resetForm} onFavorite={toggleFavorite} onDelete={askDelete} onToggleLearned={toggleLearned} />, [wordId, speechOwner, today, copy, styles, palette, resetForm, toggleFavorite, askDelete, toggleLearned]);

  const header = <>
    <Card style={styles.hero} color={palette.accentSurface}><View style={[styles.heroIcon, { backgroundColor: palette.iconContainer }]}><Languages size={21} color={palette.accent} /></View><View style={{ flex: 1 }}><Text style={styles.heroTitle}>{msg('uiReadyToReview')}</Text><Text style={styles.heroSub}>{reviewable.length} {" " + msg('uiWordsToReviewToday')}</Text></View><TouchableOpacity onPress={() => router.push('/review')} style={[styles.reviewButton, { backgroundColor: palette.selectedBackground }]}><BookOpenCheck size={18} color={palette.selectedText} /></TouchableOpacity></Card>
     <Card style={extraStyles.quickCard}>
       <View style={extraStyles.quickHeader}><Text style={styles.sectionTitle}>{t('quickAdd')}</Text><TouchableOpacity accessibilityRole="button" onPress={openLanguages}><Text style={extraStyles.configure}>{t('uiManageLanguages')}</Text></TouchableOpacity></View>
       {entryLanguages.length < languages.length ? <Text style={extraStyles.previewError}>{t('languagePickerLegacyOrder')}</Text> : null}
       <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={extraStyles.quickFields}>
         {entryLanguages.map((language) => <View key={language} style={extraStyles.quickField}>
           <Text style={extraStyles.quickLanguage}>{languageName(language)}</Text>
           <TextInput value={quickValues[language] ?? ''} onChangeText={(value) => { setQuickValues((current) => ({ ...current, [language]: value })); setQuickMessage(''); }} placeholder={t('uiWordOrPhrase')} placeholderTextColor={palette.placeholder} style={[extraStyles.quickInput, { backgroundColor: palette.inputBackground, color: palette.inputText, borderColor: palette.border }]} returnKeyType="next" />
         </View>)}
       </ScrollView>
       <View style={extraStyles.quickFooter}><Text style={extraStyles.quickMessage}>{quickMessage}</Text>
         <TouchableOpacity accessibilityRole="button" disabled={entryLanguages.length < 2} style={[extraStyles.quickSave, { backgroundColor: entryLanguages.length < 2 ? palette.disabledBackground : palette.selectedBackground }]} onPress={() => void saveQuick()}>
           <Plus size={15} color={entryLanguages.length < 2 ? palette.disabledText : palette.selectedText} />
           <Text style={[extraStyles.quickSaveText, { color: entryLanguages.length < 2 ? palette.disabledText : palette.selectedText }]}>{t('add')}</Text>
         </TouchableOpacity>
       </View>
     </Card>
     {legacyWords.length > 0 ? <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected: filter === 'legacy' }}
       onPress={() => { setQuery(''); setFilter(filter === 'legacy' ? 'all' : 'legacy'); }}>
       <Card color={filter === 'legacy' ? palette.accentSurface : palette.paper}><Text style={extraStyles.configure}>{t('languagePickerLegacyWords')} ({legacyWords.length})</Text></Card>
     </TouchableOpacity> : null}
    <View style={[styles.searchBox, { backgroundColor: palette.inputBackground, borderColor: searchFocused ? palette.accent : palette.line }]}>
      <Search size={18} color={searchFocused ? palette.accent : palette.muted} />
      <TextInput value={query} onChangeText={setQuery} placeholder={msg('uiSearchWordsOrTranslations')} placeholderTextColor={palette.placeholder} style={[styles.searchInput, { color: palette.inputText }]} inputMode="search" returnKeyType="search" autoCorrect={false} autoCapitalize="none" underlineColorAndroid="transparent" onFocus={() => setSearchFocused(true)} onBlur={() => setSearchFocused(false)} accessibilityLabel={msg('uiSearchWordsOrTranslations')} />
      {query ? <TouchableOpacity onPress={() => setQuery('')} hitSlop={10} style={styles.searchClear} accessibilityRole="button" accessibilityLabel={msg('uiClearSearch')}><X size={16} color={palette.muted} /></TouchableOpacity> : null}
    </View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>{([['all', msg('uiSeeAll')], ['due', msg('uiReview')], ['learned', msg('uiLearnedWords')], ['favorite', msg('uiFavorites')]] as const).map(([value, label]) => { const active = filter === value; return <TouchableOpacity key={value} onPress={() => setFilter(value)} style={[styles.filter, { backgroundColor: active ? palette.selectedBackground : palette.accentSurface }]}><Text style={[styles.filterText, { color: active ? palette.selectedText : palette.secondaryText }]}>{label}</Text></TouchableOpacity>; })}</ScrollView>
    <View style={styles.sortRow}><Text style={styles.sortLabel}>{msg('uiSort')}</Text>{([['due', msg('uiReviewDate')], ['alphabetical', msg('uiAlphabetical')], ['newest', msg('uiNewest')]] as const).map(([value, label]) => <TouchableOpacity key={value} onPress={() => setSort(value)} style={[styles.sortChip, sort === value ? styles.sortChipActive : null]}><Text style={[styles.sortText, sort === value ? styles.sortTextActive : null]}>{label}</Text></TouchableOpacity>)}</View>
    <View style={styles.countRow}><Text style={styles.sectionTitle}>{msg('uiYourDictionary')}</Text><Text style={styles.count}>{visible.length} {noun('words',visible.length)}</Text></View>
  </>;
  const empty = <Card style={styles.empty}><View style={styles.emptyIcon}><Sparkles size={21} color={palette.accent} /></View><Text style={styles.emptyTitle}>{query ? msg('uiWordNotFound') : msg('uiDictionaryIsEmpty')}</Text><Text style={styles.emptyText}>{query ? msg('uiTryAnotherSearchTerm') : msg('uiSaveANewWordHere')}</Text><PrimaryButton title={t('firstWord')} icon={<Plus size={16} color={palette.selectedText} />} onPress={() => resetForm()} style={{ marginTop: 14 }} /></Card>;
  const footer = <View style={styles.transferRow}><TouchableOpacity onPress={() => void transfer('export')} style={styles.transferButton}><Download size={15} color={palette.accent} /><Text style={styles.transferText}>{msg('uiExportJson')}</Text></TouchableOpacity><TouchableOpacity onPress={() => void transfer('import')} style={styles.transferButton}><Upload size={15} color={palette.accent} /><Text style={styles.transferText}>{msg('uiImportJson')}</Text></TouchableOpacity><TouchableOpacity onPress={() => { setBulkLanguages(entryLanguages); setBulkLanguageDraft(entryLanguages); setBulkLanguagePicker(entryLanguages.length < 2); setBulkModal(true); }} style={styles.transferButton}><Plus size={15} color={palette.accent} /><Text style={styles.transferText}>{msg('uiAddMultipleWords')}</Text></TouchableOpacity></View>;
  const wordChoices = wordLanguagePicker === null ? null : <VocabularyLanguageChoices
    selected={editTranslations.filter((item) => item.key !== wordLanguagePicker).map((item) => item.languageCode)}
    onSelect={pickWordLanguage} />;

  return <View style={{ flex: 1 }}><AppScreen scroll={false} title={t('dictionary')} subtitle={format('reviewQueue', words.length, reviewable.length)} right={<TouchableOpacity style={[styles.headerButton, { backgroundColor: palette.iconContainer }]} onPress={() => resetForm()} accessibilityRole="button" accessibilityLabel={msg('uiAddAWord')}><Plus size={20} color={palette.icon} /></TouchableOpacity>}>
    <FlatList ref={list} data={visible} keyExtractor={(word) => word.id} renderItem={renderWord} ListHeaderComponent={header} ListEmptyComponent={empty} ListFooterComponent={footer}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}
      initialNumToRender={12} maxToRenderPerBatch={12} windowSize={9}
      onScrollToIndexFailed={({ index, averageItemLength }) => { list.current?.scrollToOffset({ offset: averageItemLength * index, animated: false }); requestAnimationFrame(() => list.current?.scrollToIndex({ index, viewPosition: 0.15, animated: true })); }} />

    <LumiConfirmDialog visible={Boolean(deleteTarget)} title={msg('uiDeleteThisWord')} message={deleteTarget ? vocabularyLines(deleteTarget).map((item) => item.value).join(' — ') : ''} confirmLabel={t('delete')} onClose={() => setDeleteTarget(null)} onConfirm={() => { const target = deleteTarget; setDeleteTarget(null); if (target) void deleteWord(db, target.id).then(refresh); }} />
    <LumiConfirmDialog visible={discard !== null} title={msg('uiCloseWithoutSavingChanges')} message={msg('uiYourChangesWillBeLost')} onClose={() => setDiscard(null)} onConfirm={() => {
      if (discard === 'word') setModal(false);
      else if (discard === 'bulk') { setBulkModal(false); setBulkText(''); }
      else setLanguageModal(false);
      setDiscard(null);
    }} />
  </AppScreen>
    <KeyboardSheet visible={languageModal && discard !== 'languages'} size="tall" title={t('uiManageLanguagesAndColumnOrder')} onClose={closeLanguages} dismissible={!languageSaving}
      footer={<><PrimaryButton secondary title={t('cancel')} onPress={closeLanguages} disabled={languageSaving} style={{ flex: 1 }} /><PrimaryButton title={languageSaving ? t('saving') : t('save')} onPress={() => void saveLanguages()} disabled={languageSaving || !isValidVocabularyLanguageOrder(languageDraft)} style={{ flex: 1.4 }} /></>}>
      <Text style={extraStyles.quickHint}>{t('languagePickerFirst')}</Text>
      {languageDraft.some((code) => !isVocabularyLanguage(code)) ? <Text style={extraStyles.previewError}>{t('languagePickerLegacyOrder')}</Text> : null}
      <VocabularyLanguageOrder values={languageDraft} onChange={setLanguageDraft} />
      {languageDraft.length < 2 ? <Text style={extraStyles.previewError}>{t('languagePickerOrderInvalid')}</Text> : null}
    </KeyboardSheet>
    <KeyboardSheet visible={modal} size="tall" title={editing ? msg('uiEditWord') : msg('uiNewWord')} onClose={closeWord}
       footer={<><PrimaryButton secondary title={t('cancel')} onPress={closeWord} style={{ flex: 1 }} /><PrimaryButton title={t('save')} onPress={() => void save()} disabled={wordLanguagePicker !== null} style={{ flex: 1.4 }} /></>}>
      <Text style={styles.sectionTitle}>{t('translations')}</Text>
       {editTranslations.map((item, index) => <View key={item.key}>
        <View style={extraStyles.translationEditRow}>
        <View style={{ flex: 1 }}>
           <VocabularyLanguageButton code={item.languageCode} onPress={() => chooseWordLanguage(item.key)} />
          <TextField label={msg('uiWordOrPhraseInThisLanguage')} value={item.value} onChangeText={(value) => setEditTranslations((items) => items.map((candidate) => candidate.key === item.key ? { ...candidate, value } : candidate))} placeholder={msg('uiForExampleApple')} containerStyle={{ marginTop: 8 }} />
        </View>
        <View style={extraStyles.translationActions}>
          <TouchableOpacity onPress={() => moveTranslation(index, -1)} disabled={index === 0} hitSlop={6} accessibilityLabel={msg('uiMoveLanguageUp')}><Text style={[extraStyles.orderButton, index === 0 ? extraStyles.orderButtonDisabled : null]}>↑</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => moveTranslation(index, 1)} disabled={index === editTranslations.length - 1} hitSlop={6} accessibilityLabel={msg('uiMoveLanguageDown')}><Text style={[extraStyles.orderButton, index === editTranslations.length - 1 ? extraStyles.orderButtonDisabled : null]}>↓</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => removeTranslation(item.key)} hitSlop={6} accessibilityLabel={msg('uiRemoveLanguageRow')}><Trash2 size={16} color={palette.red} /></TouchableOpacity>
        </View>
        </View>
        {wordLanguagePicker === item.key ? wordChoices : null}
      </View>)}
       {availableVocabularyLanguages(editTranslations.map((item) => item.languageCode)).length ? <TouchableOpacity accessibilityRole="button" onPress={() => chooseWordLanguage('')} style={extraStyles.addTranslation}><Plus size={15} color={palette.accent} /><Text style={extraStyles.configure}>{t('uiAddLanguage')}</Text></TouchableOpacity> : null}
       {wordLanguagePicker === '' ? wordChoices : null}
      <TextField label={msg('uiExampleSentence')} value={example} onChangeText={setExample} placeholder={msg('uiUseTheWordInASentence')} />
      <TextField label={msg('uiExampleTranslation')} value={exampleTranslation} onChangeText={setExampleTranslation} placeholder={msg('uiSentenceTranslation')} />
      <TextField label={msg('uiNote')} value={notes} onChangeText={setNotes} placeholder={msg('uiNoteOrExplanation')} />
      <TextField label={msg('uiTagsSeparatedByCommas')} value={tagsText} onChangeText={setTagsText} placeholder={msg('uiDailyLearning')} />
      <TouchableOpacity style={extraStyles.favoriteToggle} onPress={() => setFavoriteInput((value) => !value)}><Heart size={17} color={favoriteInput ? palette.danger : palette.muted} fill={favoriteInput ? palette.danger : 'transparent'} /><Text style={styles.fieldLabel}>{favoriteInput ? msg('uiFavoriteWord') : msg('uiAddToFavorites')}</Text></TouchableOpacity>
    </KeyboardSheet>
    <KeyboardSheet visible={bulkModal} size="tall" title={msg('uiAddWordsInBulk')} dismissible={!bulkSaving} onClose={closeBulk}
       footer={<><PrimaryButton secondary title={t('cancel')} onPress={closeBulk} disabled={bulkSaving} style={{ flex: 1 }} />{bulkLanguagePicker ?
         <PrimaryButton title={t('done')} onPress={() => { setBulkLanguages(bulkLanguageDraft); setBulkLanguagePicker(false); }} disabled={!isValidVocabularyLanguageOrder(bulkLanguageDraft)} style={{ flex: 1.4 }} /> :
         <PrimaryButton title={bulkSaving ? t('saving') : format('previewSave', bulkValid)} onPress={() => void importBulk()} disabled={bulkSaving || !bulkRows.length || bulkInvalid > 0} style={{ flex: 1.4 }} />}</>}>
       {bulkLanguagePicker ? <VocabularyLanguageOrder values={bulkLanguageDraft} onChange={setBulkLanguageDraft} /> : <>
       <TouchableOpacity accessibilityRole="button" disabled={bulkSaving} onPress={openBulkLanguagePicker}><Text style={extraStyles.configure}>{t('uiManageLanguagesAndColumnOrder')}</Text></TouchableOpacity>
       <Text style={extraStyles.quickHint}>{t('uiOneWordPerLineSeparateColumnsWith') + ' '}<Text style={extraStyles.bulkColumns}>{bulkLanguages.map(languageName).join(' | ')}</Text></Text>
       <TextInput multiline value={bulkText} onChangeText={setBulkText} style={[extraStyles.bulkInput, { height: Math.round(Math.min(360, Math.max(170, windowHeight * 0.3))), backgroundColor: palette.inputBackground, color: palette.inputText }]} placeholderTextColor={palette.placeholder} placeholder={bulkLanguages.map(languageName).join(' | ')} textAlignVertical="top" autoCapitalize="none" autoCorrect={false} scrollEnabled />
      {bulkInvalid ? <Text accessibilityRole="alert" style={[extraStyles.previewRow, extraStyles.previewError]}>{format('bulkInvalidRows', bulkInvalid)}</Text> : null}
      {bulkPreview.length ? <View style={extraStyles.previewList}>{bulkPreview.map((row) => <Text key={row.line} style={[extraStyles.previewRow, row.error ? extraStyles.previewError : null]}>{row.error ? format('rowError', row.line, row.error) : `${row.line}. ${row.values.join('  ·  ')}`}</Text>)}{bulkHidden > 0 ? <Text style={extraStyles.previewRow}>{format('bulkMoreRows', bulkHidden)}</Text> : null}</View> : null}
       </>}
     </KeyboardSheet>
  </View>;
}

type WordCardProps = { word: VocabularyWord; speechOwner: SpeechOwner; highlighted: boolean; today: string; copy: CardCopy; styles: Styles; palette: AppPalette; onEdit: (word: VocabularyWord) => void; onFavorite: (word: VocabularyWord) => Promise<void>; onDelete: (word: VocabularyWord) => void; onToggleLearned: (word: VocabularyWord) => void };

/** One dictionary entry with every stored translation visible, in display order. */
const WordCard = memo(function WordCard({ word, speechOwner, highlighted, today, copy, styles, palette, onEdit, onFavorite, onDelete, onToggleLearned }: WordCardProps) {
  const [primary, ...others] = vocabularyLines(word);
  return <Card style={[styles.wordCard, highlighted ? { borderColor: palette.accent, borderWidth: 1.5 } : null]}>
    <View style={styles.wordTop}>
      <View style={{ flex: 1 }}>
        <Text style={styles.primaryLanguage}>{copy.languageName(primary?.languageCode ?? word.sourceLanguage)}</Text>
        <Text style={styles.sourceWord} selectable>{primary?.value ?? word.source}</Text>
      </View>
      {primary ? <PronounceButton owner={speechOwner} wordId={word.id} line={primary} /> : null}
      <TouchableOpacity onPress={() => void onFavorite(word)} hitSlop={6} accessibilityRole="button" accessibilityLabel={word.favorite ? copy.removeFavorite : copy.addFavorite} style={styles.iconAction}>{word.favorite ? <Heart size={18} color={palette.danger} fill={palette.danger} /> : <Heart size={18} color={palette.muted} />}</TouchableOpacity>
      <TouchableOpacity onPress={() => onDelete(word)} hitSlop={6} accessibilityRole="button" accessibilityLabel={copy.deleteWord} style={styles.iconAction}><Trash2 size={16} color={palette.muted} /></TouchableOpacity>
    </View>
    {others.length ? <View style={styles.translationList}>{others.map((item) => <View key={item.key} style={styles.translationRow}>
      <Text style={styles.translationLanguage}>{copy.languageName(item.languageCode)}</Text>
      <Text style={styles.translationValue} selectable>{item.value}</Text>
      <PronounceButton owner={speechOwner} wordId={word.id} line={item} />
    </View>)}</View> : null}
    {word.example ? <Text style={styles.example}>“{word.example}”{word.exampleTranslation ? ` — ${word.exampleTranslation}` : ''}</Text> : null}
    {word.notes ? <Text style={styles.note}>{word.notes}</Text> : null}
    {word.tags?.length ? <Text style={styles.language}>{copy.tags + ' '}{word.tags.join(', ')}</Text> : null}
    <View style={styles.cardFooter}>
      {word.learned ? <Text style={styles.learned}>{copy.learned}</Text> : <Text style={styles.due}>{word.nextReview <= today ? copy.needsReview : format('nextDate', word.nextReview)}</Text>}
      <View style={styles.cardActions}>
        <TouchableOpacity onPress={() => onEdit(word)} style={styles.textAction} accessibilityRole="button"><Pencil size={13} color={palette.accent} /><Text style={styles.learningToggleText}>{copy.edit}</Text></TouchableOpacity>
        <TouchableOpacity onPress={() => onToggleLearned(word)} style={styles.textAction} accessibilityRole="button"><Text style={styles.learningToggleText}>{word.learned ? copy.markLearning : copy.markLearned}</Text></TouchableOpacity>
      </View>
    </View>
  </Card>;
});

const createExtraStyles = (palette: AppPalette) => StyleSheet.create({ quickCard: { marginTop: 12, padding: 12 }, quickHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, configure: { color: palette.accent, fontSize: 10, fontWeight: '700' }, quickFields: { gap: 8, paddingVertical: 9 }, quickField: { width: 136 }, quickLanguage: { color: palette.muted, fontSize: 10, fontWeight: '700', marginBottom: 5 }, quickInput: { height: 42, borderWidth: 1, borderColor: palette.line, borderRadius: 10, paddingHorizontal: 9, color: palette.ink, backgroundColor: palette.inputBackground, fontSize: 13 }, quickFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 34 }, quickMessage: { color: palette.green, fontSize: 10, flex: 1 }, quickSave: { backgroundColor: palette.ink, borderRadius: 10, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 8 }, quickSaveText: { color: palette.selectedText, fontSize: 11, fontWeight: '700' }, translationEditRow: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: palette.line }, translationLanguage: { color: palette.accent, fontSize: 11, fontWeight: '700', marginBottom: 5 }, translationActions: { alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 4 }, orderButton: { color: palette.accent, fontSize: 21, fontWeight: '700', minWidth: 22, textAlign: 'center' }, orderButtonDisabled: { color: palette.disabledText }, addTranslation: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', padding: 8 }, quickHint: { color: palette.muted, fontSize: 12, lineHeight: 18 }, favoriteToggle: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 }, languageInput: { height: 48, borderWidth: 1, borderColor: palette.line, borderRadius: 12, paddingHorizontal: 12, color: palette.ink, marginVertical: 12 }, bulkColumns: { color: palette.accent, fontWeight: '700' }, bulkInput: { borderWidth: 1, borderColor: palette.line, borderRadius: 14, padding: 12, fontSize: 14, lineHeight: 21 }, previewList: { gap: 2 }, previewRow: { color: palette.muted, fontSize: 12, lineHeight: 17, paddingVertical: 3 }, previewError: { color: palette.red, fontWeight: '700' } });

const createStyles = (palette: AppPalette) => StyleSheet.create({ headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.iconContainer, borderRadius: 14 }, listContent: { paddingBottom: 34 }, hero: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 13, borderWidth: 0 }, heroIcon: { width: 41, height: 41, borderRadius: 14, backgroundColor: palette.iconContainer, alignItems: 'center', justifyContent: 'center' }, heroTitle: { color: palette.ink, fontWeight: '700', fontSize: 14 }, heroSub: { color: palette.muted, fontSize: 11, marginTop: 3 }, reviewButton: { width: 41, height: 41, borderRadius: 14, backgroundColor: palette.ink, alignItems: 'center', justifyContent: 'center' }, searchBox: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, borderWidth: 1, borderRadius: 16, paddingLeft: 14, paddingRight: 8, marginTop: 15 }, searchInput: { flex: 1, minHeight: 48, fontSize: 15, paddingVertical: 0, paddingHorizontal: 0, borderWidth: 0, backgroundColor: 'transparent' }, searchClear: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.iconContainer }, filters: { gap: 7, paddingVertical: 13 }, filter: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 11, backgroundColor: palette.iconContainer }, filterText: { color: palette.muted, fontSize: 11, fontWeight: '700' }, sortRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 10 }, sortLabel: { color: palette.muted, fontSize: 10, fontWeight: '700', marginRight: 2 }, sortChip: { borderRadius: 9, backgroundColor: palette.iconContainer, paddingHorizontal: 8, paddingVertical: 6 }, sortChipActive: { backgroundColor: palette.selectedBackground }, sortText: { color: palette.muted, fontSize: 9, fontWeight: '600' }, sortTextActive: { color: palette.selectedText }, countRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 5 }, sectionTitle: { color: palette.ink, fontFamily: 'serif', fontSize: 18, fontWeight: '700' }, count: { color: palette.muted, fontSize: 11 }, wordCard: { padding: 14, marginTop: 9 }, wordTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 4 }, primaryLanguage: { color: palette.muted, fontSize: 10, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase', marginBottom: 2 }, sourceWord: { color: palette.ink, fontFamily: 'serif', fontSize: 18, fontWeight: '700', lineHeight: 24 }, iconAction: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }, translationList: { marginTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderColor: palette.line }, translationRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 2, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: palette.line }, translationLanguage: { width: 84, color: palette.muted, fontSize: 11, fontWeight: '700', lineHeight: 20 }, translationValue: { flex: 1, color: palette.accent, fontSize: 15, lineHeight: 20 }, language: { color: palette.muted, fontSize: 10, textTransform: 'uppercase', marginTop: 8 }, due: { color: palette.accentForeground, fontSize: 10, flexShrink: 1 }, learned: { color: palette.green, fontSize: 10, flexShrink: 1 }, example: { color: palette.secondaryText, fontFamily: 'serif', fontSize: 12, fontStyle: 'italic', lineHeight: 18, marginTop: 9 }, note: { color: palette.secondaryText, fontSize: 12, lineHeight: 18, marginTop: 6 }, cardFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, marginTop: 9 }, cardActions: { flexDirection: 'row', alignItems: 'center', gap: 4 }, textAction: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, paddingHorizontal: 8 }, learningToggleText: { color: palette.accent, fontSize: 11, fontWeight: '700' }, empty: { alignItems: 'center', paddingVertical: 28, paddingHorizontal: 20, marginTop: 10 }, emptyIcon: { width: 48, height: 48, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.iconContainer }, emptyTitle: { color: palette.ink, fontFamily: 'serif', fontWeight: '700', fontSize: 17, marginTop: 12 }, emptyText: { color: palette.muted, fontSize: 12, marginTop: 5, textAlign: 'center' }, transferRow: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 24, paddingVertical: 17 }, transferButton: { flexDirection: 'row', alignItems: 'center', gap: 6 }, transferText: { color: palette.accent, fontSize: 11, fontWeight: '700' }, fieldLabel: { color: palette.muted, fontSize: 11, fontWeight: '700', marginBottom: 6 }
});
