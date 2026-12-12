import { Fragment, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Plus, Trash2 } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useAppAppearance } from '@/components/ui';
import { useTranslation } from '@/localization/useLanguage';
import { availableVocabularyLanguages, isVocabularyLanguage, vocabularyLanguageName, type VocabularyLanguage } from '@/utils/vocabularyLanguages';

export function VocabularyLanguageChoices({ selected, onSelect }: { selected: readonly string[]; onSelect: (code: VocabularyLanguage) => void }) {
  const { palette } = useAppAppearance();
  const t = useTranslation();
  return <View style={styles.list}>
    <Text accessibilityRole="header" style={[styles.label, { color: palette.ink }]}>{t('languagePickerChoose')}</Text>
    <View style={styles.choices}>
      {availableVocabularyLanguages(selected).map((code) => (
        <Pressable accessibilityRole="button" key={code} onPress={() => onSelect(code)}
          style={({ pressed }) => [styles.choice, { backgroundColor: pressed ? palette.accentSoft : palette.paper, borderColor: palette.line }]}>
          <Text style={{ color: palette.ink, flexShrink: 1 }}>{vocabularyLanguageName(code)}</Text>
          <Text style={{ color: palette.muted }}>{code.toUpperCase()}</Text>
        </Pressable>
      ))}
    </View>
  </View>;
}

export function VocabularyLanguageButton({ code, onPress }: { code: string; onPress: () => void }) {
  const { palette } = useAppAppearance();
  const t = useTranslation();
  const known = isVocabularyLanguage(code);
  return <Pressable accessibilityRole="button" onPress={onPress}
    style={[styles.languageButton, { backgroundColor: palette.paper, borderColor: palette.line }]}>
    <View style={{ flex: 1 }}>
      <Text style={[styles.label, { color: palette.ink }]}>{known ? vocabularyLanguageName(code) : code.trim() ? code : t('languagePickerEmptyLegacy')}</Text>
      {!known && <Text style={{ color: palette.danger }}>{t('languagePickerLegacyLabel')}</Text>}
    </View>
    <ChevronDown size={16} color={palette.accent} />
  </Pressable>;
}

export function VocabularyLanguageOrder({ values, onChange }: { values: readonly string[]; onChange: (values: string[]) => void }) {
  const t = useTranslation();
  const { palette } = useAppAppearance();
  const [picking, setPicking] = useState<number | null>(null);
  const move = (index: number, direction: -1 | 1) => {
    const next = [...values];
    const target = index + direction;
    [next[index], next[target]] = [next[target]!, next[index]!];
    setPicking(null);
    onChange(next);
  };
  const choices = picking === null ? null : <VocabularyLanguageChoices
    selected={values.filter((_, index) => index !== picking)} onSelect={(code) => {
      const next = [...values];
      next[picking] = code;
      setPicking(null);
      onChange(next);
    }} />;

  return <View style={styles.list}>
    {values.map((code, index) => <Fragment key={code}><View style={styles.row}>
      <View style={{ flex: 1 }}><VocabularyLanguageButton code={code} onPress={() => setPicking(picking === index ? null : index)} /></View>
      <Pressable accessibilityRole="button" accessibilityLabel={t('uiMoveLanguageUp')} disabled={index === 0}
        onPress={() => move(index, -1)} style={styles.icon}><ArrowUp size={17} color={index === 0 ? palette.line : palette.accent} /></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={t('uiMoveLanguageDown')} disabled={index === values.length - 1}
        onPress={() => move(index, 1)} style={styles.icon}><ArrowDown size={17} color={index === values.length - 1 ? palette.line : palette.accent} /></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={t('uiRemoveLanguageRow')}
        onPress={() => { setPicking(null); onChange(values.filter((_, position) => position !== index)); }}
        style={styles.icon}><Trash2 size={16} color={palette.danger} /></Pressable>
    </View>{picking === index ? choices : null}</Fragment>)}
    <Pressable accessibilityRole="button" onPress={() => setPicking(picking === values.length ? null : values.length)}
      disabled={!availableVocabularyLanguages(values).length} style={styles.add}>
      <Plus size={17} color={palette.accent} /><Text style={[styles.label, { color: palette.accent }]}>{t('uiAddLanguage')}</Text>
    </Pressable>
    {picking === values.length ? choices : null}
  </View>;
}

const styles = StyleSheet.create({
  list: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  choice: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, minHeight: 44, borderRadius: 10, borderWidth: 1 },
  languageButton: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, minHeight: 46, borderRadius: 10, borderWidth: 1 },
  icon: { width: 39, height: 44, alignItems: 'center', justifyContent: 'center' },
  add: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start' },
  label: { fontWeight: '700', fontSize: 14 },
});
