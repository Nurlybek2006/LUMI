import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { AppScreen, Card, PrimaryButton, useAppAppearance } from '@/components/ui';
import { GameOption, GameOverview, NotebookChoice, useGameNotebooks } from '@/components/GameDetails';
import { loadVoiceQuestionPools } from '@/database/voiceQuestionPools';
import { useTranslation } from '@/localization/useLanguage';
import { vocabularyLanguageName } from '@/utils/vocabularyLanguages';
import { availableVoiceAnswerLanguages, primaryVocabularyLanguage, type AnswerLanguage } from '@/utils/voiceVocabulary';

export default function VoiceDetails() {
  const t = useTranslation();
  const db = useSQLiteContext();
  const { palette } = useAppAppearance();
  const { notebooks, failed } = useGameNotebooks();
  const [requested, setRequested] = useState<string>();
  const [answer, setAnswer] = useState<AnswerLanguage>();
  const [retry, setRetry] = useState(0);
  const [configuration, setConfiguration] = useState<{
    notebookId: string; retry: number; order: string[]; available: AnswerLanguage[]; failed: boolean;
  }>();
  const notebook = notebooks?.find((item) => item.id === requested) ?? notebooks?.find((item) => item.id === 'vocabulary') ?? notebooks?.[0];
  const notebookId = notebook?.id;
  const config = configuration?.notebookId === notebookId && configuration?.retry === retry ? configuration : undefined;
  useFocusEffect(useCallback(() => {
    if (!notebookId) return;
    let active = true;
    const work = requestIdleCallback(() => {
      void loadVoiceQuestionPools(db, notebookId).then(({ order, pools }) => {
        if (active) setConfiguration({ notebookId, retry, order, available: availableVoiceAnswerLanguages(pools), failed: false });
      }).catch(() => { if (active) setConfiguration({ notebookId, retry, order: [], available: [], failed: true }); });
    }, { timeout: 800 });
    return () => { active = false; cancelIdleCallback(work); };
  }, [db, notebookId, retry]));

  const primary = config ? primaryVocabularyLanguage(config.order) : undefined;
  const available = config?.available ?? [];
  const selected = answer && available.includes(answer) ? answer : available[0];
  return <AppScreen title={t('games')}>
    <GameOverview game="voice" instructions="gameVoiceInstructions" />
    <Card style={styles.fields}>
      {notebook && notebooks && <NotebookChoice notebooks={notebooks} selected={notebook.id} onChange={setRequested} />}
      {failed || config?.failed ? <>
        <Text accessibilityRole="alert" style={{ color: palette.danger }}>{t('voiceLoadFailed')}</Text>
        {config?.failed && <PrimaryButton secondary title={t('voiceRetry')} onPress={() => setRetry((value) => value + 1)} />}
      </> : !notebooks || (notebook && !config) ? <ActivityIndicator accessibilityLabel={t('loading')} color={palette.accent} /> :
        !notebook ? <Text style={{ color: palette.muted }}>{t('voiceNoNotebooks')}</Text> : <>
          {primary && <View style={styles.fields}>
            <Text style={{ color: palette.muted }}>{t('voiceQuestionLanguage')}</Text>
            <Text style={[styles.title, { color: palette.ink }]}>{vocabularyLanguageName(primary)}</Text>
          </View>}
          {selected ? <>
            <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>{t('voiceAnswerLanguage')}</Text>
            {available.map((code) => <GameOption key={code} title={vocabularyLanguageName(code)} selected={code === selected} onPress={() => setAnswer(code)} />)}
            <PrimaryButton title={t('voiceStart')} onPress={() => router.push({
              pathname: '/(tabs)/games/voice-play', params: { notebookId: notebook.id, language: selected },
            })} />
          </> : <Text style={{ color: palette.muted }}>{t(primary ? 'voiceNoQuestions' : 'voiceMissingPrimary')}</Text>}
        </>}
    </Card>
  </AppScreen>;
}

const styles = StyleSheet.create({ fields: { gap: 10 }, title: { fontSize: 16, fontWeight: '700' } });
