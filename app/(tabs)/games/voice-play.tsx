import { lazy, Suspense } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator } from 'react-native';
import { AppScreen, useAppAppearance } from '@/components/ui';
import { useTranslation } from '@/localization/useLanguage';

const VoiceVocabularyGame = lazy(() => import('@/components/VoiceVocabularyGame'));

export default function VoicePlayRoute() {
  const t = useTranslation();
  const { palette } = useAppAppearance();
  const { notebookId, language } = useLocalSearchParams<{ notebookId?: string; language?: string }>();
  if (!notebookId || (language !== 'ru' && language !== 'en')) return <AppScreen title={t('voiceChallenge')} subtitle={t('voiceNoQuestions')} />;
  return <Suspense fallback={<AppScreen title={t('voiceChallenge')}><ActivityIndicator accessibilityLabel={t('loading')} color={palette.accent} /></AppScreen>}>
    <VoiceVocabularyGame notebookId={notebookId} language={language} />
  </Suspense>;
}
