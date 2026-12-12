import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { useSQLiteContext } from 'expo-sqlite';
import { Check, ChevronDown, Gamepad2, Mic, Trophy, X } from 'lucide-react-native';
import { AppScreen, Card, PrimaryButton, useAppAppearance } from '@/components/ui';
import { listNotebooks, listVocabularyLanguages, listWords } from '@/database/repository';
import { saveVoiceVocabularyResult } from '@/database/voiceVocabulary';
import { useTranslation } from '@/localization/useLanguage';
import { voiceRecognition } from '@/services/voiceRecognition';
import type { Notebook } from '@/types/models';
import { vocabularyLanguageName } from '@/utils/vocabularyLanguages';
import { beginVoiceRecognition, type VoiceRecognitionStatus } from '@/utils/voiceRecognition';
import {
  availableVoiceAnswerLanguages, completedVoiceResult, createVoiceSession, primaryVocabularyLanguage, recordVoiceRound,
  speechLocales, voiceQuestionPools, voiceScore, type AnswerLanguage, type VoiceQuestionPools, type VoiceSession,
} from '@/utils/voiceVocabulary';

type Library = { notebooks: Notebook[]; selected?: Notebook; order: string[]; pools: VoiceQuestionPools };
type Game = { session: VoiceSession; index: number; completedAt?: string };
type Attempt = { token: string; sessionId: string; index: number; awaitingPermission: boolean; interrupted: boolean };

const recognitionLabels = {
  idle: 'voiceTap', starting: 'voiceStarting', listening: 'voiceListening', processing: 'voiceProcessing',
  permissionDenied: 'voicePermissionDenied', offlineUnavailable: 'voiceOfflineUnavailable',
  noSpeech: 'voiceNoSpeech', recognitionFailed: 'voiceRecognitionFailed',
} as const;

export default function GamesScreen() {
  const t = useTranslation();
  const { palette } = useAppAppearance();
  const db = useSQLiteContext();
  const [libraryRequest, setLibraryRequest] = useState<{ notebookId?: string }>({});
  const [chooseNotebook, setChooseNotebook] = useState(false);
  const [library, setLibrary] = useState<Library | 'error' | null>(null);
  const [answerLanguage, setAnswerLanguage] = useState<AnswerLanguage>();
  const [game, setGame] = useState<Game | null>(null);
  const [recognition, setRecognition] = useState<VoiceRecognitionStatus>('idle');
  const attempt = useRef<Attempt | null>(null);
  const [saveState, setSaveState] = useState<{ id: string; failed: boolean }>();
  const [saveRetry, setSaveRetry] = useState(0);

  useFocusEffect(useCallback(() => {
    let active = true;
    setLibrary(null);
    async function load() {
      const notebooks = (await listNotebooks(db)).filter((book) => book.type === 'vocabulary');
      const selected = notebooks.find((book) => book.id === libraryRequest.notebookId) ?? notebooks.find((book) => book.id === 'vocabulary') ?? notebooks[0];
      const [words, order] = selected ? await Promise.all([
        listWords(db, '', 'due', selected.id, selected.id === 'vocabulary'),
        listVocabularyLanguages(db, selected.id),
      ]) : [[], []];
      if (active) setLibrary({ notebooks, ...(selected ? { selected } : {}), order, pools: voiceQuestionPools(words, order) });
    }
    void load().catch(() => { if (active) setLibrary('error'); });
    return () => { active = false; };
  }, [db, libraryRequest]));

  const stopListening = useCallback(() => {
    const previous = attempt.current;
    attempt.current = null;
    if (previous) voiceRecognition.cancel(previous.token);
    setRecognition('idle');
  }, []);

  useFocusEffect(useCallback(() => {
    const native = voiceRecognition.listen((event) => {
      const current = attempt.current;
      if (!current || current.token !== event.token) return;
      if (event.status === 'listening' || event.status === 'processing') {
        setRecognition(event.status);
        return;
      }
      attempt.current = null;
      if (event.status === 'result') {
        setRecognition('idle');
        setGame((value) => value?.session.id === current.sessionId && value.index === current.index
          ? { ...value, session: recordVoiceRound(value.session, current.index, event.text) } : value);
      } else {
        setRecognition(event.status === 'interrupted' ? 'idle' : event.status);
      }
    });
    const state = AppState.addEventListener('change', (next) => {
      if (next === 'active') return;
      if (attempt.current?.awaitingPermission) {
        // Android's permission dialog can pause the activity. Keep its decision so a
        // denial is shown, and require a fresh tap before capturing after a pause.
        attempt.current.interrupted = true;
      } else {
        stopListening();
      }
    });
    return () => {
      stopListening();
      native?.remove();
      state.remove();
    };
  }, [stopListening]));

  const exit = useCallback(() => {
    stopListening();
    setGame(null);
  }, [stopListening]);
  const inGame = game !== null;
  useFocusEffect(useCallback(() => {
    if (!inGame) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { exit(); return true; });
    return () => back.remove();
  }, [exit, inGame]));

  const result = useMemo(() => game?.completedAt ? completedVoiceResult(game.session, game.completedAt) : null, [game]);
  useEffect(() => {
    if (!result) return;
    let active = true;
    void saveVoiceVocabularyResult(db, result).then(
      () => { if (active) setSaveState({ id: result.id, failed: false }); },
      () => { if (active) setSaveState({ id: result.id, failed: true }); },
    );
    return () => { active = false; };
  }, [db, result, saveRetry]);

  const startListening = () => {
    if (!game || game.session.rounds[game.index] || attempt.current || AppState.currentState !== 'active') return;
    const token = randomUUID();
    const current: Attempt = { token, sessionId: game.session.id, index: game.index, awaitingPermission: false, interrupted: false };
    attempt.current = current;
    setRecognition('starting');
    void beginVoiceRecognition({
      isAvailable: voiceRecognition.isAvailable,
      requestPermission: () => {
        current.awaitingPermission = true;
        return voiceRecognition.requestPermission();
      },
      start: async (id, locale) => {
        current.awaitingPermission = false;
        if (current.interrupted || AppState.currentState !== 'active') {
          stopListening();
          return;
        }
        await voiceRecognition.start(id, locale);
      },
    }, token, speechLocales[game.session.language],
      () => attempt.current?.token === token,
      (failure) => { attempt.current = null; voiceRecognition.cancel(token); setRecognition(failure); });
  };

  const advance = (skip: boolean) => {
    if (!game) return;
    stopListening();
    const completedAt = new Date().toISOString();
    setGame((current) => {
      if (current?.session.id !== game.session.id || current.index !== game.index || current.completedAt) return current;
      const session = skip && !current.session.rounds[current.index]
        ? recordVoiceRound(current.session, current.index, null) : current.session;
      if (session.rounds.length <= current.index) return current;
      return current.index + 1 === session.questions.length
        ? { ...current, session, completedAt }
        : { session, index: current.index + 1 };
    });
  };

  const setup = library && library !== 'error' ? library : null;
  const available = setup ? availableVoiceAnswerLanguages(setup.pools) : [];
  const selected = answerLanguage && available.includes(answerLanguage) ? answerLanguage : available[0];
  const primary = setup ? primaryVocabularyLanguage(setup.order) : undefined;
  const play = (language: AnswerLanguage) => {
    if (!setup) return;
    const session = createVoiceSession(randomUUID(), language, setup.pools[language]);
    if (session) { stopListening(); setGame({ session, index: 0 }); }
  };

  const exitButton = inGame ? <Pressable accessibilityRole="button" accessibilityLabel={t('voiceExit')} onPress={exit}
    style={[styles.exit, { backgroundColor: palette.iconContainer }]}><X size={20} color={palette.icon} /></Pressable> : undefined;
  const question = game?.session.questions[game.index];
  const round = game?.session.rounds[game.index];
  const busy = recognition === 'starting' || recognition === 'listening' || recognition === 'processing';

  const stage = result ? 'summary' : game ? `round-${game.session.id}-${game.index}` : 'setup';
  return <AppScreen key={stage} title={t('games')} {...(exitButton ? { right: exitButton } : {})}>
    {!game && <Card style={styles.hero} color={palette.accentSurface}>
      <View style={[styles.heroIcon, { backgroundColor: palette.paper }]}><Gamepad2 size={28} color={palette.accent} /></View>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>{t('voiceChallenge')}</Text>
      <Text style={[styles.body, { color: palette.muted }]}>{t('voiceChallengeIntro')}</Text>
    </Card>}

    {!game && library === null && <ActivityIndicator accessibilityLabel={t('loading')} color={palette.accent} />}
    {!game && library === 'error' && <Card style={styles.section}>
      <Text accessibilityRole="alert" style={{ color: palette.danger }}>{t('voiceLoadFailed')}</Text>
      <PrimaryButton secondary title={t('voiceRetry')} onPress={() => setLibraryRequest((value) => ({ ...value }))} />
    </Card>}
    {!game && setup && <Card style={styles.section}>
      {setup.selected ? <>
        <Text style={[styles.caption, { color: palette.muted }]}>{t('voiceNotebook')}</Text>
        {setup.notebooks.length > 1 ? <Pressable accessibilityRole="button" accessibilityState={{ expanded: chooseNotebook }}
          onPress={() => setChooseNotebook((value) => !value)} style={[styles.bookButton, { borderColor: palette.line }]}>
          <Text style={[styles.choiceText, { color: palette.ink }]}>{setup.selected.title}</Text><ChevronDown size={17} color={palette.accent} />
        </Pressable> : <Text style={[styles.choiceText, { color: palette.ink }]}>{setup.selected.title}</Text>}
        {chooseNotebook && setup.notebooks.length > 1 && setup.notebooks.map((book) => (
          <PrimaryButton key={book.id} secondary title={book.title} onPress={() => { setChooseNotebook(false); setLibraryRequest({ notebookId: book.id }); }} />
        ))}
        {primary ? <View style={[styles.questionLanguage, { borderColor: palette.line }]}>
          <Text style={[styles.caption, { color: palette.muted }]}>{t('voiceQuestionLanguage')}</Text>
          <Text style={[styles.choiceText, { color: palette.ink }]}>{vocabularyLanguageName(primary)}</Text>
        </View> : null}
        {selected ? <>
          <Text accessibilityRole="header" style={[styles.sectionTitle, { color: palette.ink }]}>{t('voiceAnswerLanguage')}</Text>
          <View style={styles.choices}>
            {available.map((language) => {
              const active = selected === language;
              return <Pressable key={language} accessibilityRole="radio" accessibilityState={{ checked: active }}
                onPress={() => setAnswerLanguage(language)}
                style={[styles.choice, { backgroundColor: active ? palette.accentSoft : palette.paper, borderColor: active ? palette.accent : palette.line }]}>
                <Text style={[styles.choiceText, { color: palette.ink }]}>{vocabularyLanguageName(language)}</Text>
                {active && <Check size={17} color={palette.accent} />}
              </Pressable>;
            })}
          </View>
          <PrimaryButton title={t('voiceStart')} onPress={() => play(selected)} />
        </> : <Text style={[styles.body, { color: palette.muted }]}>{t(primary ? 'voiceNoQuestions' : 'voiceMissingPrimary')}</Text>}
      </> : <Text style={[styles.body, { color: palette.muted }]}>{t('voiceNoNotebooks')}</Text>}
    </Card>}

    {game && question && !result && <>
      <View style={styles.progressLabels}>
        <Text style={[styles.caption, { color: palette.muted }]}>{t('progress')} {game.index + 1}/{game.session.questions.length}</Text>
        <Text style={[styles.caption, { color: palette.muted }]}>{t('voiceScore')} {voiceScore(game.session)}</Text>
      </View>
      <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, now: game.index + 1, max: game.session.questions.length }}
        style={[styles.progress, { backgroundColor: palette.line }]}>
        <View style={[styles.progressFill, { backgroundColor: palette.accent, flex: game.index + 1 }]} />
        <View style={{ flex: game.session.questions.length - game.index - 1 }} />
      </View>
      <Card style={styles.prompt} color={palette.accentSurface}>
        <Text style={[styles.caption, { color: palette.muted }]}>{t('voicePrompt')}</Text>
        <Text accessibilityRole="header" style={[styles.promptWord, { color: palette.ink }]}>{question.prompt}</Text>
        <Text style={[styles.caption, { color: palette.accentForeground }]}>{vocabularyLanguageName(game.session.language)}</Text>
      </Card>
      {round && round !== 'skipped' ? <Card style={styles.section}>
        <View accessibilityLiveRegion="polite" style={styles.section}>
          <Text style={[styles.sectionTitle, { color: round.correct ? palette.success : palette.danger }]}>{t(round.correct ? 'voiceCorrect' : 'voiceIncorrect')}</Text>
          <Text style={[styles.caption, { color: palette.muted }]}>{t('voiceHeard')}</Text>
          <Text style={[styles.body, { color: palette.ink }]}>{round.recognized}</Text>
          {!round.correct && <>
            <Text style={[styles.caption, { color: palette.muted }]}>{t('voiceExpected')}</Text>
            <Text style={[styles.body, { color: palette.ink }]}>{question.expected.join(' / ')}</Text>
          </>}
        </View>
      </Card> : <View style={styles.microphoneSection}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('voiceTap')} accessibilityState={{ busy, disabled: busy }}
          disabled={busy} onPress={startListening}
          style={({ pressed }) => [styles.microphone, { backgroundColor: busy ? palette.accentSoft : palette.selectedBackground, borderColor: palette.accent, opacity: pressed ? 0.82 : 1 }]}>
          {recognition === 'starting' || recognition === 'processing'
            ? <ActivityIndicator color={palette.accent} size="large" />
            : <Mic size={33} color={busy ? palette.accent : palette.selectedText} />}
        </Pressable>
        <Text accessibilityLiveRegion="polite" style={[styles.body, styles.center, { color: busy || recognition === 'idle' ? palette.muted : palette.danger }]}>
          {t(recognitionLabels[recognition])}
        </Text>
      </View>}
      <View style={styles.controls}>
        {!round && <PrimaryButton secondary title={t('voiceSkip')} onPress={() => advance(true)} style={styles.action} />}
        <PrimaryButton title={t(game.index + 1 === game.session.questions.length ? 'voiceFinish' : 'next')}
          disabled={!round} onPress={() => advance(false)} style={styles.action} />
      </View>
    </>}

    {result && <Card style={styles.summary}>
      <View style={[styles.heroIcon, { backgroundColor: palette.accentSoft }]}><Trophy size={29} color={palette.accent} /></View>
      <Text accessibilityRole="header" style={[styles.title, styles.center, { color: palette.ink }]}>{t('voiceSummary')}</Text>
      <Text style={[styles.score, { color: palette.accent }]}>{result.correctAnswers}/{result.totalQuestions}</Text>
      <Text style={[styles.caption, { color: palette.muted }]}>{t('voiceAccuracy')} · {Math.round(result.accuracy)}%</Text>
      {saveState?.id === result.id && saveState.failed && <>
        <Text accessibilityRole="alert" style={[styles.center, { color: palette.danger }]}>{t('voiceSaveFailed')}</Text>
        <PrimaryButton secondary title={t('voiceRetry')} onPress={() => {
          setSaveState(undefined);
          setSaveRetry((value) => value + 1);
        }} />
      </>}
      <View style={styles.controls}>
        <PrimaryButton secondary title={t('voiceExit')} onPress={exit} style={styles.action} />
        {available.includes(result.answerLanguage) && <PrimaryButton title={t('voiceReplay')} onPress={() => play(result.answerLanguage)} style={styles.action} />}
      </View>
    </Card>}
  </AppScreen>;
}

const styles = StyleSheet.create({
  hero: { padding: 22, gap: 10, marginBottom: 12 },
  heroIcon: { width: 54, height: 54, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: 'serif', fontSize: 28, fontWeight: '700' },
  body: { fontSize: 15, lineHeight: 22 },
  section: { gap: 10 },
  sectionTitle: { fontSize: 17, fontWeight: '700' },
  caption: { fontSize: 13, fontWeight: '600' },
  bookButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: 10, borderWidth: 1, borderRadius: 12 },
  questionLanguage: { gap: 4, borderTopWidth: 1, borderBottomWidth: 1, paddingVertical: 12, marginBottom: 3 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { flexDirection: 'row', flexGrow: 1, alignItems: 'center', justifyContent: 'space-between', gap: 7, borderRadius: 12, minHeight: 48, borderWidth: 1, padding: 11 },
  choiceText: { flexShrink: 1, fontSize: 15, fontWeight: '700' },
  exit: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  progressLabels: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 6 },
  progress: { flexDirection: 'row', height: 5, borderRadius: 3, overflow: 'hidden', marginTop: 8, marginBottom: 14 },
  progressFill: { borderRadius: 3 },
  prompt: { alignItems: 'center', padding: 20, gap: 7, marginBottom: 12 },
  promptWord: { fontSize: 34, fontWeight: '700', fontFamily: 'serif', textAlign: 'center' },
  microphoneSection: { alignItems: 'center', paddingVertical: 8, gap: 11 },
  microphone: { width: 82, height: 82, borderRadius: 41, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  center: { textAlign: 'center' },
  controls: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  action: { flexGrow: 1, flexBasis: 125 },
  summary: { alignItems: 'center', gap: 12, padding: 20 },
  score: { fontSize: 54, fontFamily: 'serif', fontWeight: '700' },
});
