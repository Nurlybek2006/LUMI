import { noun, format, currentMessage as msg, useTranslation } from '@/localization/useLanguage';
import type { Palette as AppPalette } from '@/services/appearance';
import { useCallback, useEffect, useState } from 'react';
import { Text, View, Alert, ScrollView, StyleSheet, TextInput, TouchableOpacity } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { BookOpenCheck, Download, Heart, Languages, Plus, Search, Sparkles, Trash2, Upload } from 'lucide-react-native';
import { AppScreen, Card, PrimaryButton, TextField, useAppAppearance, usePaletteStyles } from '@/components/ui';
import { deleteWord, listVocabularyLanguages, listWords, saveMultilingualWord, saveVocabularyLanguages, setWordLearningStatus, type VocabularySort } from '@/database/repository';
import { exportVocabulary, importVocabulary } from '@/services/vocabularyTransfer';
import { localDate } from '@/utils/core';
import type { VocabularyWord } from '@/types/models';
import { normalizeVocabularyTranslations, parseBulkVocabulary } from '@/utils/vocabulary';
import { randomUUID } from 'expo-crypto';
import { LumiConfirmDialog, LumiDialog } from '@/components/LumiModal';


type TranslationDraft = { key: string; id?: string; languageCode: string; value: string };

export default function VocabularyScreen() {
  const languageLabels: Record<string, string> = { en: msg('uiEnglish'), kk: msg('uiKazakh'), ru: msg('uiRussian') };
  const t = useTranslation();
  const styles = usePaletteStyles(createStyles);
  const extraStyles = usePaletteStyles(createExtraStyles);
  const { palette } = useAppAppearance();
  const db = useSQLiteContext();
  const { wordId, notebookId: selectedNotebookId } = useLocalSearchParams<{ wordId?: string; notebookId?: string }>();
  const vocabularyNotebookId = selectedNotebookId ?? 'vocabulary';
  const [words, setWords] = useState<VocabularyWord[]>([]);
  const [languages, setLanguages] = useState<string[]>(['kk', 'ru', 'en']);
  const [quickValues, setQuickValues] = useState<Record<string, string>>({});
  const [quickMessage, setQuickMessage] = useState('');
  const [expandedWord, setExpandedWord] = useState<string | null>(() => wordId ?? null);
  const [languageModal, setLanguageModal] = useState(false);
  const [languageText, setLanguageText] = useState('kk, ru, en');
  const [bulkModal, setBulkModal] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState<VocabularyWord | null>(null);
  const [editTranslations, setEditTranslations] = useState<TranslationDraft[]>([]);
  const [example, setExample] = useState('');
  const [exampleTranslation, setExampleTranslation] = useState('');
  const [notes, setNotes] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [favoriteInput, setFavoriteInput] = useState(false);
  const [filter, setFilter] = useState<'all' | 'due' | 'learned' | 'favorite'>('all');
  const [sort, setSort] = useState<VocabularySort>('due');
  const [initialWord, setInitialWord] = useState('');
  const [discard, setDiscard] = useState<'word' | 'languages' | null>(null);
  const closeWord = () => {
    const draft = JSON.stringify([editTranslations, example, exampleTranslation, notes, tagsText, favoriteInput]);
    if (draft !== initialWord) setDiscard('word');
    else setModal(false);
  };
  const [deleteTarget, setDeleteTarget] = useState<VocabularyWord | null>(null);

  const refresh = useCallback(async () => { const [items, configured] = await Promise.all([listWords(db, query, sort, vocabularyNotebookId), listVocabularyLanguages(db, vocabularyNotebookId)]); setWords(items); setLanguages(configured); }, [db, query, sort, vocabularyNotebookId]);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  useEffect(() => { const timer = setTimeout(() => void refresh(), 160); return () => clearTimeout(timer); }, [query, refresh]);
  useEffect(() => { if (!wordId) return; const frame = requestAnimationFrame(() => setExpandedWord(wordId)); return () => cancelAnimationFrame(frame); }, [wordId]);
  const reviewable = words.filter((word) => word.nextReview <= localDate() && !word.learned);
  const visible = words.filter((word) => filter === 'all' || (filter === 'due' && word.nextReview <= localDate() && !word.learned) || (filter === 'learned' && word.learned) || (filter === 'favorite' && word.favorite));

  const resetForm = (word?: VocabularyWord) => {
    const stored = word?.translations?.length ? word.translations : word ? [{ id: `${word.id}:source`, languageCode: word.sourceLanguage, value: word.source }, { id: `${word.id}:target`, languageCode: word.targetLanguage, value: word.translation }] : [];
    const configuredCodes = [...new Set([...stored.map((item) => item.languageCode), ...languages])];
    setEditing(word ?? null);
    const translations = configuredCodes.map((languageCode) => {
      const item = stored.find((candidate) => candidate.languageCode === languageCode);
      return { key: item?.id ?? randomUUID(), ...(item?.id ? { id: item.id } : {}), languageCode, value: item?.value ?? '' };
    });
    setEditTranslations(translations);
    setInitialWord(JSON.stringify([translations, word?.example ?? '', word?.exampleTranslation ?? '', word?.notes ?? '', word?.tags?.join(', ') ?? '', word?.favorite ?? false]));
    setExample(word?.example ?? ''); setExampleTranslation(word?.exampleTranslation ?? ''); setNotes(word?.notes ?? ''); setTagsText(word?.tags?.join(', ') ?? ''); setFavoriteInput(word?.favorite ?? false); setModal(true);
  };
  const addTranslation = () => setEditTranslations((items) => [...items, { key: randomUUID(), languageCode: '', value: '' }]);
  const removeTranslation = (key: string) => setEditTranslations((items) => {
    if (items.length <= 2) { Alert.alert(msg('uiTwoLanguagesRequired'), msg('uiKeepAtLeastTwoLanguagesInThe')); return items; }
    return items.filter((item) => item.key !== key);
  });
  const moveTranslation = (index: number, direction: -1 | 1) => setEditTranslations((items) => {
    const target = index + direction; if (target < 0 || target >= items.length) return items;
    const next = [...items]; [next[index], next[target]] = [next[target]!, next[index]!]; return next;
  });
  const saveQuick = async () => {
    const translations = languages.map((languageCode) => ({ languageCode, value: quickValues[languageCode] ?? '' }));
    if (translations.filter((item) => item.value.trim()).length < 2) { Alert.alert(msg('uiEnterTheWords'), msg('uiEnterTheWordInAtLeastTwo')); return; }
    try { await saveMultilingualWord(db, { notebookId: vocabularyNotebookId, translations }); setQuickValues({}); setQuickMessage(msg('uiSavedEnterTheNextWord')); await refresh(); }
    catch (error) { Alert.alert(msg('uiSaveError'), error instanceof Error ? error.message : msg('uiPleaseTryAgain')); }
  };
  const saveLanguages = async () => {
    try { const values = languageText.split(',').map((item) => item.trim()).filter(Boolean); await saveVocabularyLanguages(db, vocabularyNotebookId, values); setLanguages(values.map((value) => value.toLowerCase())); setLanguageModal(false); setQuickValues({}); }
    catch (error) { Alert.alert(msg('uiCouldNotSaveLanguages'), error instanceof Error ? error.message : msg('uiEnterAtLeastTwoValidLanguageCodes')); }
  };
  const bulkRows = parseBulkVocabulary(bulkText, languages);
  const importBulk = async () => {
    if (!bulkRows.length || bulkRows.some((row) => row.error)) return;
    try {
      for (const row of bulkRows) await saveMultilingualWord(db, { notebookId: vocabularyNotebookId, translations: row.values.map((value, index) => ({ languageCode: languages[index]!, value })) });
      setBulkText(''); setBulkModal(false); await refresh(); Alert.alert(msg('uiImportComplete'), format('wordsAdded', bulkRows.length));
    } catch (error) { Alert.alert(msg('uiImportFailed'), error instanceof Error ? error.message : msg('uiPleaseTryAgain')); }
  };
  const save = async () => {
    try {
      const translations = normalizeVocabularyTranslations(editTranslations.map(({ id, languageCode, value }) => ({ ...(id ? { id } : {}), languageCode, value })));
      await saveMultilingualWord(db, { ...(editing ? { id: editing.id, learned: editing.learned, repetitions: editing.repetitions, nextReview: editing.nextReview, createdAt: editing.createdAt } : {}), notebookId: editing?.notebookId ?? vocabularyNotebookId, translations, example, exampleTranslation, notes, tags: tagsText.split(',').map((tag) => tag.trim()).filter(Boolean), favorite: favoriteInput });
      setModal(false); await refresh();
    }
    catch (error) { Alert.alert(msg('uiSaveError'), error instanceof Error ? error.message : msg('uiTryAgain')); }
  };
  const toggleFavorite = async (word: VocabularyWord) => {
    const translations = word.translations?.length ? word.translations : [
      { languageCode: word.sourceLanguage, value: word.source },
      { languageCode: word.targetLanguage, value: word.translation }
    ];
    try {
      await saveMultilingualWord(db, { id: word.id, notebookId: word.notebookId ?? vocabularyNotebookId, translations,
        example: word.example, exampleTranslation: word.exampleTranslation, notes: word.notes, ...(word.tags ? { tags: word.tags } : {}),
        favorite: !word.favorite, learned: word.learned, repetitions: word.repetitions, nextReview: word.nextReview, createdAt: word.createdAt });
      await refresh();
    } catch (error) { Alert.alert(msg('uiSaveError'), error instanceof Error ? error.message : msg('uiPleaseTryAgain')); }
  };
  const askDelete = (word: VocabularyWord) => setDeleteTarget(word);
  const transfer = async (type: 'export' | 'import') => {
    try { if (type === 'export') await exportVocabulary(db); else { const count = await importVocabulary(db); if (count) Alert.alert(msg('uiImportComplete'), format('wordsUpdated', count)); await refresh(); } }
    catch (error) { Alert.alert(type === 'export' ? msg('uiExportFailed') : msg('uiImportFailed'), error instanceof Error ? error.message : msg('uiTryAgain')); }
  };

  return <AppScreen title={t('dictionary')} subtitle={format('reviewQueue', words.length, reviewable.length)} right={<TouchableOpacity style={[styles.headerButton, { backgroundColor: palette.iconContainer }]} onPress={() => resetForm()} accessibilityRole="button" accessibilityLabel={msg('uiAddAWord')}><Plus size={20} color={palette.icon} /></TouchableOpacity>}>
    <Card style={styles.hero} color={palette.accentSurface}><View style={[styles.heroIcon, { backgroundColor: palette.iconContainer }]}><Languages size={21} color={palette.accent} /></View><View style={{ flex: 1 }}><Text style={styles.heroTitle}>{msg('uiReadyToReview')}</Text><Text style={styles.heroSub}>{reviewable.length} {" " + msg('uiWordsToReviewToday')}</Text></View><TouchableOpacity onPress={() => router.push('/review')} style={[styles.reviewButton, { backgroundColor: palette.selectedBackground }]}><BookOpenCheck size={18} color={palette.selectedText} /></TouchableOpacity></Card>
    <Card style={extraStyles.quickCard}><View style={extraStyles.quickHeader}><Text style={styles.sectionTitle}>{t('quickAdd')}</Text><TouchableOpacity onPress={() => { setLanguageText(languages.join(', ')); setLanguageModal(true); }}><Text style={extraStyles.configure}>{msg('uiManageLanguages')}</Text></TouchableOpacity></View><ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={extraStyles.quickFields}>{languages.map((language) => <View key={language} style={extraStyles.quickField}><Text style={extraStyles.quickLanguage}>{languageLabels[language] ?? language.toUpperCase()}</Text><TextInput value={quickValues[language] ?? ''} onChangeText={(value) => { setQuickValues((current) => ({ ...current, [language]: value })); setQuickMessage(''); }} placeholder={msg('uiWordOrPhrase')} placeholderTextColor={palette.placeholder} style={[extraStyles.quickInput, { backgroundColor: palette.inputBackground, color: palette.inputText, borderColor: palette.border }]} returnKeyType="next" /></View>)}</ScrollView><View style={extraStyles.quickFooter}><Text style={extraStyles.quickMessage}>{quickMessage}</Text><TouchableOpacity style={[extraStyles.quickSave, { backgroundColor: palette.selectedBackground }]} onPress={() => void saveQuick()}><Plus size={15} color={palette.selectedText} /><Text style={[extraStyles.quickSaveText, { color: palette.selectedText }]}>{t('add')}</Text></TouchableOpacity></View></Card>
    <View style={styles.searchBox}><Search size={17} color={palette.muted} /><TextField value={query} onChangeText={setQuery} placeholder={msg('uiSearchWordsOrTranslations')} containerStyle={{ flex: 1 }} inputMode="search" /></View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>{([['all', msg('uiSeeAll')], ['due', msg('uiReview')], ['learned', msg('uiLearnedWords')], ['favorite', msg('uiFavorites')]] as const).map(([value, label]) => { const active = filter === value; return <TouchableOpacity key={value} onPress={() => setFilter(value)} style={[styles.filter, { backgroundColor: active ? palette.selectedBackground : palette.accentSurface }]}><Text style={[styles.filterText, { color: active ? palette.selectedText : palette.secondaryText }]}>{label}</Text></TouchableOpacity>; })}</ScrollView>
    <View style={styles.sortRow}><Text style={styles.sortLabel}>{msg('uiSort')}</Text>{([['due', msg('uiReviewDate')], ['alphabetical', msg('uiAlphabetical')], ['newest', msg('uiNewest')]] as const).map(([value, label]) => <TouchableOpacity key={value} onPress={() => setSort(value)} style={[styles.sortChip, sort === value ? styles.sortChipActive : null]}><Text style={[styles.sortText, sort === value ? styles.sortTextActive : null]}>{label}</Text></TouchableOpacity>)}</View>
    <View style={styles.countRow}><Text style={styles.sectionTitle}>{msg('uiYourDictionary')}</Text><Text style={styles.count}>{visible.length} {noun('words',visible.length)}</Text></View>
    {visible.length ? visible.map((word) => <Card key={word.id} style={styles.wordCard}>
      <View style={styles.wordTop}><TouchableOpacity onPress={() => setExpandedWord((current) => current === word.id ? null : word.id)} style={{ flex: 1 }}><Text style={styles.sourceWord}>{word.source}</Text><Text style={styles.translation}>{word.translation}</Text></TouchableOpacity><TouchableOpacity onPress={() => void toggleFavorite(word)} accessibilityLabel={word.favorite ? msg('uiRemoveFromFavorites') : msg('uiAddToFavorites')} style={styles.favorite}>{word.favorite ? <Heart size={18} color={palette.danger} fill={palette.danger} /> : <Heart size={18} color={palette.muted} />}</TouchableOpacity><TouchableOpacity onPress={() => askDelete(word)} style={{ padding: 5 }} accessibilityLabel={msg('uiDeleteWord')}><Trash2 size={16} color={palette.muted} /></TouchableOpacity></View>
      <View style={styles.wordMeta}><Text style={styles.language}>{(word.translations ?? []).map((item) => item.languageCode.toUpperCase()).join(' · ') || `${word.sourceLanguage} → ${word.targetLanguage}`}</Text>{word.learned ? <Text style={styles.learned}>{msg('uiLearned')}</Text> : <Text style={styles.due}>{word.nextReview <= localDate() ? msg('uiNeedsReview') : format('nextDate', word.nextReview)}</Text>}</View>
      {expandedWord === word.id ? <>{(word.translations ?? []).slice(2).map((item) => <View key={item.id} style={extraStyles.extraTranslation}><Text style={styles.language}>{item.languageCode.toUpperCase()}</Text><Text style={styles.translation}>{item.value}</Text></View>)}{word.example ? <Text style={styles.example}>“{word.example}”</Text> : null}{word.notes ? <Text style={styles.example}>{word.notes}</Text> : null}{word.tags?.length ? <Text style={styles.language}>{msg('uiTags') + " "}{word.tags.join(', ')}</Text> : null}</> : null}
      <View style={extraStyles.cardActions}><TouchableOpacity onPress={() => setExpandedWord((current) => current === word.id ? null : word.id)}><Text style={styles.learningToggleText}>{expandedWord === word.id ? msg('uiHide') : msg('uiView')}</Text></TouchableOpacity><TouchableOpacity onPress={() => resetForm(word)}><Text style={styles.learningToggleText}>{t('edit')}</Text></TouchableOpacity></View>
      <TouchableOpacity onPress={() => void setWordLearningStatus(db, word.id, !word.learned).then(refresh)} style={styles.learningToggle} accessibilityRole="button">
        <Text style={styles.learningToggleText}>{word.learned ? msg('uiMarkAsLearning') : msg('uiMarkAsLearned')}</Text>
      </TouchableOpacity>
    </Card>) : <Card style={styles.empty}><View style={styles.emptyIcon}><Sparkles size={21} color={palette.accent} /></View><Text style={styles.emptyTitle}>{query ? msg('uiWordNotFound') : msg('uiDictionaryIsEmpty')}</Text><Text style={styles.emptyText}>{query ? msg('uiTryAnotherSearchTerm') : msg('uiSaveANewWordHere')}</Text><PrimaryButton title={t('firstWord')} icon={<Plus size={16} color={palette.selectedText} />} onPress={() => resetForm()} style={{ marginTop: 14 }} /></Card>}
    <View style={styles.transferRow}><TouchableOpacity onPress={() => void transfer('export')} style={styles.transferButton}><Download size={15} color={palette.accent} /><Text style={styles.transferText}>{msg('uiExportJson')}</Text></TouchableOpacity><TouchableOpacity onPress={() => void transfer('import')} style={styles.transferButton}><Upload size={15} color={palette.accent} /><Text style={styles.transferText}>{msg('uiImportJson')}</Text></TouchableOpacity><TouchableOpacity onPress={() => setBulkModal(true)} style={styles.transferButton}><Plus size={15} color={palette.accent} /><Text style={styles.transferText}>{msg('uiAddMultipleWords')}</Text></TouchableOpacity></View>

    <LumiDialog visible={modal && !discard} title={editing ? msg('uiEditWord') : msg('uiNewWord')} onClose={closeWord}>
        <ScrollView style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
          <Text style={styles.sectionTitle}>{t('translations')}</Text>
          <Text style={extraStyles.quickHint}>{msg('uiEnterTheLanguageCodeAndTranslationOn')}</Text>
          {editTranslations.map((item, index) => <View key={item.key} style={extraStyles.translationEditRow}>
            <View style={{ flex: 1 }}>
              <Text style={extraStyles.translationLanguage}>{languageLabels[item.languageCode] || item.languageCode.toUpperCase() || msg('uiLanguageName')}</Text>
              <TextField label={msg('uiLanguageCode')} value={item.languageCode} onChangeText={(languageCode) => setEditTranslations((items) => items.map((candidate) => candidate.key === item.key ? { ...candidate, languageCode } : candidate))} placeholder="kk" autoCapitalize="none" maxLength={12} />
              <TextField label={msg('uiWordOrPhraseInThisLanguage')} value={item.value} onChangeText={(value) => setEditTranslations((items) => items.map((candidate) => candidate.key === item.key ? { ...candidate, value } : candidate))} placeholder={msg('uiForExampleApple')} />
            </View>
            <View style={extraStyles.translationActions}>
              <TouchableOpacity onPress={() => moveTranslation(index, -1)} disabled={index === 0} accessibilityLabel={msg('uiMoveLanguageUp')}><Text style={[extraStyles.orderButton, index === 0 ? extraStyles.orderButtonDisabled : null]}>↑</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => moveTranslation(index, 1)} disabled={index === editTranslations.length - 1} accessibilityLabel={msg('uiMoveLanguageDown')}><Text style={[extraStyles.orderButton, index === editTranslations.length - 1 ? extraStyles.orderButtonDisabled : null]}>↓</Text></TouchableOpacity>
              <TouchableOpacity onPress={() => removeTranslation(item.key)} accessibilityLabel={msg('uiRemoveLanguageRow')}><Trash2 size={16} color={palette.red} /></TouchableOpacity>
            </View>
          </View>)}
          <TouchableOpacity onPress={addTranslation} style={extraStyles.addTranslation}><Plus size={15} color={palette.accent} /><Text style={extraStyles.configure}>{msg('uiAddLanguage')}</Text></TouchableOpacity>
          <TextField label={msg('uiExampleSentence')} value={example} onChangeText={setExample} placeholder={msg('uiUseTheWordInASentence')} />
          <TextField label={msg('uiExampleTranslation')} value={exampleTranslation} onChangeText={setExampleTranslation} placeholder={msg('uiSentenceTranslation')} />
          <TextField label={msg('uiNote')} value={notes} onChangeText={setNotes} placeholder={msg('uiNoteOrExplanation')} />
          <TextField label={msg('uiTagsSeparatedByCommas')} value={tagsText} onChangeText={setTagsText} placeholder={msg('uiDailyLearning')} />
          <TouchableOpacity style={extraStyles.favoriteToggle} onPress={() => setFavoriteInput((value) => !value)}><Heart size={17} color={favoriteInput ? palette.danger : palette.muted} fill={favoriteInput ? palette.danger : 'transparent'} /><Text style={styles.fieldLabel}>{favoriteInput ? msg('uiFavoriteWord') : msg('uiAddToFavorites')}</Text></TouchableOpacity>
        </ScrollView>
        <PrimaryButton title={t('save')} onPress={() => void save()} style={{ marginTop: 14 }} />
    </LumiDialog>
    <LumiConfirmDialog visible={Boolean(deleteTarget)} title={msg('uiDeleteThisWord')} message={deleteTarget ? `${deleteTarget.source} — ${deleteTarget.translation}` : ''} confirmLabel={t('delete')} onClose={() => setDeleteTarget(null)} onConfirm={() => { const target = deleteTarget; setDeleteTarget(null); if (target) void deleteWord(db, target.id).then(refresh); }} />
    <LumiDialog visible={languageModal && !discard} title={msg('uiManageLanguagesAndColumnOrder')} onClose={() => languageText === languages.join(', ') ? setLanguageModal(false) : setDiscard('languages')}><Text style={extraStyles.quickHint}>{msg('uiSeparateLanguageCodesWithCommasExampleKk')}</Text><TextInput value={languageText} onChangeText={setLanguageText} autoCapitalize="none" style={extraStyles.languageInput} placeholderTextColor={palette.placeholder} placeholder="kk, ru, en" /><PrimaryButton title={t('save')} onPress={() => void saveLanguages()} /></LumiDialog>
    <LumiConfirmDialog visible={discard !== null} title={msg('uiCloseWithoutSavingChanges')} message={msg('uiYourChangesWillBeLost')} onClose={() => setDiscard(null)} onConfirm={() => {
      if (discard === 'word') setModal(false);
      else setLanguageModal(false);
      setDiscard(null);
    }} />
    <LumiDialog visible={bulkModal} title={msg('uiAddWordsInBulk')} onClose={() => setBulkModal(false)}><Text style={extraStyles.quickHint}>{msg('uiOneWordPerLineSeparateColumnsWith') + " "}{languages.join(' | ')}</Text><TextInput multiline value={bulkText} onChangeText={setBulkText} style={extraStyles.bulkInput} placeholderTextColor={palette.placeholder} placeholder="алма | яблоко | apple" textAlignVertical="top" autoCapitalize="none" /><ScrollView style={{ maxHeight: 190 }}>{bulkRows.map((row) => <Text key={row.line} style={[extraStyles.previewRow, row.error ? extraStyles.previewError : null]}>{row.error ? format('rowError', row.line, row.error) : `${row.line}. ${row.values.join('  ·  ')}`}</Text>)}</ScrollView><PrimaryButton title={format('previewSave', bulkRows.filter((row) => !row.error).length)} onPress={() => void importBulk()} disabled={!bulkRows.length || bulkRows.some((row) => row.error)} style={{ marginTop: 10 }} /></LumiDialog>
  </AppScreen>;
}

const createExtraStyles = (palette: AppPalette) => StyleSheet.create({ quickCard: { marginTop: 12, padding: 12 }, quickHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, configure: { color: palette.accent, fontSize: 10, fontWeight: '700' }, quickFields: { gap: 8, paddingVertical: 9 }, quickField: { width: 136 }, quickLanguage: { color: palette.muted, fontSize: 10, fontWeight: '700', marginBottom: 5 }, quickInput: { height: 42, borderWidth: 1, borderColor: palette.line, borderRadius: 10, paddingHorizontal: 9, color: palette.ink, backgroundColor: palette.inputBackground, fontSize: 13 }, quickFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 34 }, quickMessage: { color: palette.green, fontSize: 10, flex: 1 }, quickSave: { backgroundColor: palette.ink, borderRadius: 10, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 8 }, quickSaveText: { color: palette.selectedText, fontSize: 11, fontWeight: '700' }, extraTranslation: { flexDirection: 'row', gap: 9, paddingVertical: 5, borderTopWidth: StyleSheet.hairlineWidth, borderColor: palette.line }, translationEditRow: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: palette.line }, translationLanguage: { color: palette.accent, fontSize: 11, fontWeight: '700', marginBottom: 5 }, translationActions: { alignItems: 'center', justifyContent: 'center', gap: 9, paddingHorizontal: 4 }, orderButton: { color: palette.accent, fontSize: 21, fontWeight: '700', minWidth: 22, textAlign: 'center' }, orderButtonDisabled: { color: palette.disabledText }, addTranslation: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', padding: 8 }, cardActions: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 7, marginTop: 3, borderTopWidth: StyleSheet.hairlineWidth, borderColor: palette.line }, quickHint: { color: palette.muted, fontSize: 12, lineHeight: 18, marginTop: 7 }, favoriteToggle: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 }, languageInput: { height: 48, borderWidth: 1, borderColor: palette.line, borderRadius: 12, paddingHorizontal: 12, color: palette.ink, marginVertical: 12 }, bulkInput: { minHeight: 105, maxHeight: 190, borderWidth: 1, borderColor: palette.line, borderRadius: 12, padding: 11, color: palette.ink, marginTop: 10 }, previewRow: { color: palette.muted, fontSize: 11, paddingVertical: 4 }, previewError: { color: palette.red, fontWeight: '700' } });

const createStyles = (palette: AppPalette) => StyleSheet.create({ headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.iconContainer, borderRadius: 14 }, hero: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 13, borderWidth: 0 }, heroIcon: { width: 41, height: 41, borderRadius: 14, backgroundColor: palette.iconContainer, alignItems: 'center', justifyContent: 'center' }, heroTitle: { color: palette.ink, fontWeight: '700', fontSize: 14 }, heroSub: { color: palette.muted, fontSize: 11, marginTop: 3 }, reviewButton: { width: 41, height: 41, borderRadius: 14, backgroundColor: palette.ink, alignItems: 'center', justifyContent: 'center' }, searchBox: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: palette.paper, borderColor: palette.line, borderWidth: 1, borderRadius: 14, paddingHorizontal: 12, marginTop: 15 }, filters: { gap: 7, paddingVertical: 13 }, filter: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 11, backgroundColor: palette.iconContainer }, filterActive: { backgroundColor: palette.ink }, filterText: { color: palette.muted, fontSize: 11, fontWeight: '700' }, filterTextActive: { color: palette.selectedText }, sortRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 10 }, sortLabel: { color: palette.muted, fontSize: 10, fontWeight: '700', marginRight: 2 }, sortChip: { borderRadius: 9, backgroundColor: palette.iconContainer, paddingHorizontal: 8, paddingVertical: 6 }, sortChipActive: { backgroundColor: palette.selectedBackground }, sortText: { color: palette.muted, fontSize: 9, fontWeight: '600' }, sortTextActive: { color: palette.selectedText }, countRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 5 }, sectionTitle: { color: palette.ink, fontFamily: 'serif', fontSize: 18, fontWeight: '700' }, count: { color: palette.muted, fontSize: 11 }, wordCard: { padding: 14, marginTop: 9 }, wordTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 }, sourceWord: { color: palette.ink, fontFamily: 'serif', fontSize: 17, fontWeight: '700' }, translation: { color: palette.accent, fontSize: 13, marginTop: 3 }, favorite: { padding: 5 }, wordMeta: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 }, language: { color: palette.muted, fontSize: 10, textTransform: 'uppercase' }, due: { color: palette.accentForeground, fontSize: 10 }, learned: { color: palette.green, fontSize: 10 }, example: { color: palette.secondaryText, fontFamily: 'serif', fontSize: 12, fontStyle: 'italic', marginTop: 9 }, learningToggle: { alignSelf: 'flex-start', paddingVertical: 7, paddingHorizontal: 8, marginTop: 5 }, learningToggleText: { color: palette.accent, fontSize: 10, fontWeight: '700' }, empty: { alignItems: 'center', paddingVertical: 28, paddingHorizontal: 20, marginTop: 10 }, emptyIcon: { width: 48, height: 48, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.iconContainer }, emptyTitle: { color: palette.ink, fontFamily: 'serif', fontWeight: '700', fontSize: 17, marginTop: 12 }, emptyText: { color: palette.muted, fontSize: 12, marginTop: 5, textAlign: 'center' }, transferRow: { flexDirection: 'row', justifyContent: 'center', gap: 24, paddingVertical: 17 }, transferButton: { flexDirection: 'row', alignItems: 'center', gap: 6 }, transferText: { color: palette.accent, fontSize: 11, fontWeight: '700' }, modalShade: { flex: 1, backgroundColor: palette.overlay, justifyContent: 'flex-end', padding: 9 }, modal: { maxHeight: '92%', backgroundColor: palette.background, borderRadius: 23, padding: 19 }, modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }, modalTitle: { color: palette.ink, fontFamily: 'serif', fontSize: 20, fontWeight: '700' }, langRow: { flexDirection: 'row', gap: 9 }, fieldLabel: { color: palette.muted, fontSize: 11, fontWeight: '700', marginBottom: 6 }, langOptions: { gap: 4 }, langChip: { paddingHorizontal: 7, paddingVertical: 5, borderRadius: 8, backgroundColor: palette.iconContainer, marginBottom: 3, alignItems: 'center' }, langChipActive: { backgroundColor: palette.iconContainer }, langText: { color: palette.muted, fontSize: 10 }, langTextActive: { color: palette.accent, fontWeight: '700' }
});
