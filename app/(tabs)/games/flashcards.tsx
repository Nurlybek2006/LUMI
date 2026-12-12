import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { AppScreen, Card, PrimaryButton, useAppAppearance } from '@/components/ui';
import { GameOption, GameOverview, NotebookChoice, useGameNotebooks } from '@/components/GameDetails';
import { countVocabularyMatches, vocabularyCounts } from '@/database/vocabularyQueries';
import { useTranslation } from '@/localization/useLanguage';
import { localDate } from '@/utils/core';
import { reviewModes, type ReviewMode } from '@/utils/gameRegistry';

export default function FlashcardsDetails() {
  const t = useTranslation();
  const db = useSQLiteContext();
  const { palette } = useAppAppearance();
  const { notebookId: initialNotebook } = useLocalSearchParams<{ notebookId?: string }>();
  const { notebooks, failed } = useGameNotebooks();
  const [requested, setRequested] = useState(initialNotebook);
  const [mode, setMode] = useState<ReviewMode>('due');
  const [counts, setCounts] = useState<{ key: string; total: number; due: number; matching: number }>();
  const [failureKey, setFailureKey] = useState<string>();
  const notebookId = notebooks?.some((book) => book.id === requested) ? requested : undefined;
  const today = localDate();
  const key = JSON.stringify([notebookId, mode, today]);
  const current = counts?.key === key ? counts : undefined;

  useFocusEffect(useCallback(() => {
    let active = true;
    const scope = { today, ...(notebookId ? { notebookId, includeUnassigned: notebookId === 'vocabulary' } : {}) };
    void Promise.all([
      vocabularyCounts(db, scope),
      mode === 'favorite' || mode === 'unlearned' ? countVocabularyMatches(db, { ...scope, filter: mode }) : null,
    ]).then(([summary, matching]) => {
      if (!active) return;
      setCounts({ ...summary, key, matching: matching ?? (mode === 'due' ? summary.due : summary.total) });
      setFailureKey(undefined);
    }).catch(() => { if (active) setFailureKey(key); });
    return () => { active = false; };
  }, [db, key, mode, notebookId, today]));

  return <AppScreen title={t('games')}>
    <GameOverview game="flashcards" instructions="gameFlashcardInstructions" />
    <Card style={styles.section}>
      {notebooks && <NotebookChoice notebooks={notebooks} selected={notebookId} onChange={setRequested} allowAll />}
      {failed || failureKey === key ? <Text accessibilityRole="alert" style={{ color: palette.danger }}>{t('voiceLoadFailed')}</Text> :
        current ? <View style={[styles.counts, { borderColor: palette.line }]}>
          <View style={styles.metric}><Text style={{ color: palette.muted }}>{t('gameAvailableWords')}</Text><Text style={[styles.count, { color: palette.ink }]}>{current.total}</Text></View>
          <View style={styles.metric}><Text style={{ color: palette.muted }}>{t('gameDueWords')}</Text><Text style={[styles.count, { color: palette.ink }]}>{current.due}</Text></View>
        </View> : <ActivityIndicator accessibilityLabel={t('loading')} color={palette.accent} />}
      <Text accessibilityRole="header" style={[styles.heading, { color: palette.ink }]}>{t('gameReviewMode')}</Text>
      {(Object.keys(reviewModes) as ReviewMode[]).map((value) => <GameOption key={value} title={t(reviewModes[value])} selected={value === mode} onPress={() => setMode(value)} />)}
      {current?.matching === 0 && <Text style={{ color: palette.muted }}>{t('gameNoReviewWords')}</Text>}
      <PrimaryButton title={t('voiceStart')} disabled={!notebooks || !current?.matching || failed || failureKey === key} onPress={() => router.push({
        pathname: '/(tabs)/games/flashcards-play', params: { mode, ...(notebookId ? { notebookId } : {}) },
      })} />
    </Card>
  </AppScreen>;
}

const styles = StyleSheet.create({
  section: { gap: 10 }, counts: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderBottomWidth: 1 },
  metric: { flex: 1, minWidth: 90, gap: 3 }, count: { fontSize: 22, fontWeight: '700' },
  heading: { fontSize: 16, fontWeight: '700' },
});
