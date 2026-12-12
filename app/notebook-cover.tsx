import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { router, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Check, ChevronRight } from 'lucide-react-native';
import { AppScreen, PrimaryButton, TextField, useAppAppearance } from '@/components/ui';
import { KeyboardSheet } from '@/components/KeyboardSheet';
import { LumiConfirmDialog } from '@/components/LumiModal';
import { NotebookCover, NotebookCoverIcon, notebookTypeLabels } from '@/components/NotebookCover';
import { createNotebook, getNotebook, getNotebookPageCounts, updateNotebook } from '@/database/repository';
import { readSetting } from '@/database/settings';
import { useLanguage, useTranslation } from '@/localization/useLanguage';
import { coverColorName, coverIconName } from '@/localization/notebookCoverLabels';
import { formatNumber } from '@/localization/format';
import type { NotebookType } from '@/types/models';
import { coverColorIds, coverColors, coverIconIds, defaultNotebookCover, limitNotebookTitleInput, NOTEBOOK_TITLE_LIMIT, notebookCoverInk, notebookTitleLength, notebookTitleProblem, type NotebookCover as Cover } from '@/utils/notebookCover';

type Draft = { title: string; cover: Cover; type: NotebookType };
const types = Object.keys(notebookTypeLabels) as NotebookType[];

export default function NotebookCoverRoute() {
  const { id, type, from } = useLocalSearchParams<{ id?: string; type?: NotebookType; from?: string }>();
  return <CoverEditor key={JSON.stringify([id, type, from])} {...(id ? { id } : {})} initialType={type && types.includes(type) ? type : 'general'} fromJournal={from === 'journal'} />;
}

function CoverEditor({ id, initialType, fromJournal }: { id?: string; initialType: NotebookType; fromJournal: boolean }) {
  const t = useTranslation();
  const locale = useLanguage(state => state.language);
  const { palette } = useAppAppearance();
  const { width } = useWindowDimensions();
  const db = useSQLiteContext();
  const [initial, setInitial] = useState<Draft>(() => ({ title: '', cover: defaultNotebookCover, type: initialType }));
  const [draft, setDraft] = useState(initial);
  const [pageCount, setPageCount] = useState(0);
  const [loaded, setLoaded] = useState(!id);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showTitleError, setShowTitleError] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [colorPicker, setColorPicker] = useState(false);
  const [discard, setDiscard] = useState<{ repeat: () => void }>();
  const [iconRowWidth, setIconRowWidth] = useState(0);
  const savingRef = useRef(false);

  useEffect(() => {
    if (!id) return;
    let active = true;
    void Promise.all([getNotebook(db, id), getNotebookPageCounts(db, id)]).then(([book, counts]) => {
      if (!active) return;
      if (!book) { setFailed(true); return; }
      const current = { title: book.title, cover: book.cover, type: book.type };
      setInitial(current);
      setDraft(current);
      setPageCount(counts[id] ?? 0);
      setLoaded(true);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [db, id]);

  const titleChanged = draft.title !== initial.title;
  const dirty = titleChanged || draft.type !== initial.type || draft.cover.color !== initial.cover.color || draft.cover.icon !== initial.cover.icon;
  const problem = notebookTitleProblem(draft.title, id ? initial.title : undefined);
  const disablePrevention = usePreventRemove(saving || (loaded && dirty), ({ repeat }) => {
    if (!savingRef.current) setDiscard({ repeat });
  });
  const submit = async () => {
    setShowTitleError(true);
    if (problem || !loaded || savingRef.current) return;
    if (id && !dirty) { router.back(); return; }
    savingRef.current = true;
    setSaving(true);
    setSaveError(false);
    Keyboard.dismiss();
    try {
      if (id) {
        await updateNotebook(db, id, { cover: draft.cover, ...(titleChanged ? { title: draft.title } : {}) });
        setInitial(draft);
        disablePrevention();
        router.back();
      } else {
        const theme = await readSetting(db, 'default_theme');
        const notebookId = await createNotebook(db, draft.title, theme ?? 'warm', draft.type, draft.cover);
        setInitial(draft);
        disablePrevention();
        if (fromJournal && draft.type === 'journal') router.dismissTo({ pathname: '/(tabs)/journal', params: { notebookId } });
        else router.replace({ pathname: '/notebook/[id]', params: { id: notebookId } });
      }
    } catch { setSaveError(true); }
    finally { savingRef.current = false; setSaving(false); }
  };

  const count = notebookTitleLength(draft.title);
  const rowCell = iconRowWidth / 6;
  const changeCover = (updates: Partial<Cover>) => setDraft(value => ({ ...value, cover: { ...value.cover, ...updates } }));
  return <View style={styles.screen}>
    <AppScreen title={t('coverEditor')} titleLines={2} right={loaded ? <Pressable accessibilityRole="button" disabled={saving} onPress={() => void submit()}
      style={[styles.save, { backgroundColor: palette.selectedBackground }]}><Text style={{ color: palette.selectedText, fontWeight: '700' }}>{t(saving ? 'saving' : 'save')}</Text></Pressable> : null}>
      {!loaded ? failed ? <Text accessibilityRole="alert" style={{ color: palette.danger }}>{t('coverLoadError')}</Text> :
        <ActivityIndicator accessibilityLabel={t('loading')} color={palette.accent} /> : <View style={styles.form} pointerEvents={saving ? 'none' : 'auto'}>
        {!id && <View style={styles.section}>
          <Text style={[styles.heading, { color: palette.ink }]}>{t('coverType')}</Text>
          <View style={styles.types}>{types.map(type => <Pressable key={type} accessibilityRole="radio" accessibilityState={{ checked: draft.type === type }}
            onPress={() => setDraft(value => ({ ...value, type }))}
            style={[styles.type, { borderColor: draft.type === type ? palette.accent : palette.line, backgroundColor: draft.type === type ? palette.accentSurface : palette.paper }]}>
            <Text style={{ color: palette.ink }}>{t(notebookTypeLabels[type])}</Text>
          </Pressable>)}</View>
        </View>}

        <View style={[styles.preview, { backgroundColor: palette.accentSurface, borderColor: palette.line }]}>
          <NotebookCover cover={draft.cover} title={draft.title.trim()} type={draft.type} count={pageCount} width={Math.max(125, Math.min(202, width * 0.52))} />
        </View>

        <View style={styles.section}>
          <Text style={[styles.heading, { color: palette.ink }]}>{t('coverColor')}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`${t('coverColor')}, ${coverColorName(locale, draft.cover.color)}`}
            onPress={() => { Keyboard.dismiss(); setColorPicker(true); }} style={[styles.colorButton, { backgroundColor: palette.paper, borderColor: palette.line }]}>
            <View style={[styles.swatch, { backgroundColor: coverColors[draft.cover.color], borderColor: palette.border }]} />
            <Text style={[styles.colorName, { color: palette.ink }]}>{coverColorName(locale, draft.cover.color)}</Text>
            <ChevronRight size={17} color={palette.accent} />
          </Pressable>
        </View>

        <View style={styles.section}>
          <Text style={[styles.heading, { color: palette.ink }]}>{t('coverIcon')}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator keyboardShouldPersistTaps="handled" onLayout={event => setIconRowWidth(event.nativeEvent.layout.width)}>
            {coverIconIds.map(icon => <View key={icon} style={[styles.iconCell, { width: rowCell || 46 }]}>
              <Pressable accessibilityRole="radio" accessibilityState={{ checked: draft.cover.icon === icon }} accessibilityLabel={coverIconName(locale, icon)}
                onPress={() => changeCover({ icon })} style={[styles.iconButton, { borderColor: draft.cover.icon === icon ? palette.accent : palette.line,
                  backgroundColor: draft.cover.icon === icon ? palette.accentSurface : palette.paper }]}>
                <NotebookCoverIcon icon={icon} size={21} color={draft.cover.icon === icon ? palette.accentForeground : palette.ink} />
              </Pressable>
            </View>)}
          </ScrollView>
          <Pressable accessibilityRole="button" accessibilityState={{ selected: draft.cover.icon === 'none' }} onPress={() => changeCover({ icon: 'none' })}
            style={styles.clearIcon}>
            {draft.cover.icon === 'none' && <Check size={16} color={palette.accent} />}
            <Text style={{ color: palette.accent, fontWeight: '600' }}>{t('coverNoIcon')}</Text>
          </Pressable>
        </View>

        <View style={styles.section}>
          <Text style={[styles.heading, { color: palette.ink }]}>{t('coverTitle')}</Text>
          <TextField value={draft.title} accessibilityLabel={t('coverTitle')} editable={!saving} returnKeyType="done" onSubmitEditing={() => void submit()}
            onChangeText={title => setDraft(value => ({ ...value, title: limitNotebookTitleInput(title, value.title, id ? initial.title : undefined) }))} />
          <Text style={{ alignSelf: 'flex-end', color: palette.muted }}>{formatNumber(locale, count)}/{formatNumber(locale, NOTEBOOK_TITLE_LIMIT)}</Text>
          {problem && (showTitleError || (titleChanged && count > NOTEBOOK_TITLE_LIMIT)) && <Text accessibilityRole="alert" style={{ color: palette.danger }}>{t(problem)}</Text>}
          {saveError && <Text accessibilityRole="alert" style={{ color: palette.danger }}>{t('coverSaveError')}</Text>}
        </View>
      </View>}
    </AppScreen>
    <KeyboardSheet visible={colorPicker} size="tall" title={t('coverColor')} onClose={() => setColorPicker(false)}
      footer={<PrimaryButton secondary title={t('cancel')} onPress={() => setColorPicker(false)} style={{ flex: 1 }} />}>
      <View style={styles.colorGrid}>{coverColorIds.map(color => <View key={color} style={[styles.colorCell, { width: width < 360 ? '25%' : '16.6666%' }]}>
        <Pressable accessibilityRole="radio" accessibilityState={{ checked: draft.cover.color === color }} accessibilityLabel={coverColorName(locale, color)}
          onPress={() => { changeCover({ color }); setColorPicker(false); }}
          style={[styles.colorTile, { backgroundColor: coverColors[color], borderColor: draft.cover.color === color ? palette.accent : palette.border,
            borderWidth: draft.cover.color === color ? 3 : 1 }]}>
          {draft.cover.color === color && <Check size={18} color={notebookCoverInk(coverColors[color])} />}
        </Pressable>
      </View>)}</View>
      <Text style={{ color: palette.ink, textAlign: 'center' }}>{coverColorName(locale, draft.cover.color)}</Text>
    </KeyboardSheet>
    <LumiConfirmDialog visible={Boolean(discard)} title={t('coverDiscard')} message={t('coverDiscardBody')} confirmLabel={t('coverDiscardAction')} onClose={() => setDiscard(undefined)}
      onConfirm={() => { const action = discard; setDiscard(undefined); setInitial(draft); disablePrevention(); action?.repeat(); }} />
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 }, form: { gap: 15 }, section: { gap: 7 },
  heading: { fontFamily: 'serif', fontSize: 17, fontWeight: '700' },
  save: { minHeight: 44, justifyContent: 'center', borderRadius: 12, paddingHorizontal: 13 },
  types: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  type: { borderWidth: 1, borderRadius: 11, paddingHorizontal: 10, minHeight: 44, justifyContent: 'center' },
  preview: { paddingVertical: 20, borderRadius: 23, borderWidth: 1, alignItems: 'center' },
  colorButton: { minHeight: 49, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, borderWidth: 1, borderRadius: 12 },
  swatch: { width: 24, height: 24, borderWidth: 1, borderRadius: 6 },
  colorName: { flex: 1, fontWeight: '600' },
  iconCell: { paddingHorizontal: 2, paddingVertical: 2 },
  iconButton: { minHeight: 44, borderRadius: 11, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  clearIcon: { flexDirection: 'row', gap: 5, alignItems: 'center', alignSelf: 'flex-start', minHeight: 44, paddingHorizontal: 4 },
  colorGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  colorCell: { aspectRatio: 1, padding: 3 },
  colorTile: { flex: 1, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
});
