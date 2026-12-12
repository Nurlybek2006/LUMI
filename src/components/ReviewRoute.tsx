import { lazy, Suspense } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator } from 'react-native';
import { AppScreen, useAppAppearance } from '@/components/ui';
import { useTranslation } from '@/localization/useLanguage';
import { reviewMode } from '@/utils/gameRegistry';

const VocabularyReview = lazy(() => import('@/components/VocabularyReview'));

export default function ReviewRoute() {
  const t = useTranslation();
  const { palette } = useAppAppearance();
  const { notebookId, mode } = useLocalSearchParams<{ notebookId?: string; mode?: string }>();
  const filter = reviewMode(mode);
  return <Suspense fallback={<AppScreen title={t('gameFlashcards')}><ActivityIndicator accessibilityLabel={t('loading')} color={palette.accent} /></AppScreen>}>
    <VocabularyReview key={JSON.stringify([notebookId, filter])} mode={filter} {...(notebookId ? { notebookId } : {})} />
  </Suspense>;
}
