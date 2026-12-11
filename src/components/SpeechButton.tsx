import { Square, Volume2, VolumeX } from 'lucide-react-native';
import { Pressable, StyleSheet } from 'react-native';
import { useSyncExternalStore } from 'react';
import { useTranslation } from '@/localization/useLanguage';
import { showSpeechIssue, speech } from '@/services/speech';
import type { SpeechOwner } from '@/services/speechPlayback';
import { pronunciationText, speechLanguage, type SpeechLanguage } from '@/utils/speechText';
import { useAppAppearance } from './ui';

type Props = { owner: SpeechOwner; speechKey: string; language: SpeechLanguage | null; text: () => string; word?: string; onChooseLanguage?: () => void; disabled?: boolean };

export function SpeechButton({ owner, speechKey, language, text, word, onChooseLanguage, disabled }: Props) {
  const t = useTranslation();
  const { palette } = useAppAppearance();
  const state = useSyncExternalStore(speech.subscribe, () => language ? speech.buttonState(owner, speechKey, language) : 'idle');
  const languageName = language === 'ru' ? t('uiRussian') : t('uiEnglish');
  const active = state === 'active';
  const unavailable = state === 'unavailable';
  const Icon = active ? Square : unavailable ? VolumeX : Volume2;
  const label = active ? t('speechStop') : unavailable ? `${t('speechVoiceUnavailable')} · ${languageName}` : word ? t('speechPronounce') : t('speechReadPage');
  const detail = word ?? (language ? languageName : '');

  return <Pressable
    accessibilityRole="button"
    accessibilityLabel={[label, detail].filter(Boolean).join(' · ')}
    accessibilityHint={unavailable ? t('speechInstallVoice') : undefined}
    accessibilityState={{ disabled: Boolean(disabled) }}
    disabled={disabled}
    onPress={() => {
      if (language && speech.buttonState(owner, speechKey, language) === 'active') { speech.stop(owner, speechKey); return; }
      if (!language) { onChooseLanguage?.(); return; }
      void speech.toggle({ owner, key: speechKey, language, text: text(), onIssue: (issue) => showSpeechIssue(issue, languageName) });
    }}
    style={({ pressed }) => [styles.target, (pressed || active || !word) && { backgroundColor: palette.iconContainer }, pressed && styles.pressed]}
  ><Icon size={17} color={unavailable || disabled ? palette.muted : palette.accent} /></Pressable>;
}

export function PronounceButton({ owner, line, wordId }: { owner: SpeechOwner; wordId: string; line: { key: string; languageCode: string; value: string } }) {
  const language = speechLanguage(line.languageCode);
  const text = language ? pronunciationText(line.value) : '';
  if (!language || !text) return null;
  return <SpeechButton owner={owner} speechKey={JSON.stringify([wordId, line.key])} language={language} text={() => text} word={line.value} />;
}

const styles = StyleSheet.create({
  target: { width: 44, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  pressed: { opacity: 0.72, transform: [{ scale: 0.94 }] },
});
