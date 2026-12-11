import { Check, Languages } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { readSetting, writeSetting } from '@/database/settings';
import { useTranslation } from '@/localization/useLanguage';
import { showSpeechIssue, speech } from '@/services/speech';
import type { SpeechOwner } from '@/services/speechPlayback';
import { extractPageSpeech, type SpeechLanguage } from '@/utils/speechText';
import { LumiBottomSheet } from './LumiModal';
import { SpeechButton } from './SpeechButton';
import { useAppAppearance } from './ui';

const setting = 'notebook_speech_language';
const languages = { ru: 'uiRussian', en: 'uiEnglish' } as const;

export function NotebookSpeechControls({ owner, pageKey, page }: { owner: SpeechOwner; pageKey: string; page: Parameters<typeof extractPageSpeech>[0] }) {
  const t = useTranslation();
  const { palette } = useAppAppearance();
  const db = useSQLiteContext();
  const [language, setLanguage] = useState<SpeechLanguage | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [picker, setPicker] = useState<{ pageKey: string; read: boolean } | null>(null);

  useEffect(() => {
    let mounted = true;
    void readSetting(db, setting).then((stored) => {
      if (mounted && (stored === 'ru' || stored === 'en')) setLanguage(stored);
    }).catch(() => {}).finally(() => { if (mounted) setLoaded(true); });
    return () => { mounted = false; };
  }, [db]);

  const select = (selection: SpeechLanguage) => {
    speech.stop(owner);
    setLanguage(selection);
    setPicker(null);
    void writeSetting(db, setting, selection).catch(() => {});
    if (picker?.read && picker.pageKey === pageKey) {
      void speech.toggle({ owner, key: pageKey, language: selection, text: extractPageSpeech(page, selection), onIssue: (issue) => showSpeechIssue(issue, t(languages[selection])) });
    }
  };

  return <View style={styles.controls}>
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={language ? `${t('speechLanguage')} · ${t(languages[language])}` : t('speechLanguage')}
      accessibilityState={{ disabled: !loaded }}
      disabled={!loaded}
      onPress={() => setPicker({ pageKey, read: false })}
      style={({ pressed }) => [styles.locale, { backgroundColor: palette.iconContainer, opacity: pressed ? 0.72 : 1 }]}
    >{language ? <Text style={[styles.code, { color: palette.accent }]}>{language.toUpperCase()}</Text> : <Languages size={17} color={palette.accent} />}</Pressable>
    <SpeechButton owner={owner} speechKey={pageKey} language={language} text={() => language ? extractPageSpeech(page, language) : ''} disabled={!loaded} onChooseLanguage={() => setPicker({ pageKey, read: true })} />
    <LumiBottomSheet visible={picker?.pageKey === pageKey} title={t('speechLanguage')} onClose={() => setPicker(null)}>
      <Text style={[styles.hint, { color: palette.muted }]}>{t('speechReadingHint')}</Text>
      {(['ru', 'en'] as const).map((choice) => <Pressable key={choice} onPress={() => select(choice)} accessibilityRole="button" accessibilityState={{ selected: language === choice }} style={[styles.option, { borderColor: palette.line }]}>
        <Text style={[styles.optionText, { color: palette.ink }]}>{t(languages[choice])}</Text>
        {language === choice ? <Check size={17} color={palette.accent} /> : null}
      </Pressable>)}
    </LumiBottomSheet>
  </View>;
}

const styles = StyleSheet.create({
  controls: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  locale: { width: 44, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  code: { fontSize: 12, fontWeight: '700' },
  hint: { fontSize: 13, lineHeight: 19 },
  option: { minHeight: 48, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  optionText: { fontSize: 16 },
});
