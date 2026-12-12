import { format, currentMessage as msg, useTranslation } from '@/localization/useLanguage';
import type { Palette as AppPalette } from '@/services/appearance';
import { useEffect, useRef, useState } from 'react';
import { Text, View, Alert, Pressable, ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { ArrowLeft, ArrowRight, Check, RotateCcw, Sparkles, X } from 'lucide-react-native';
import { AppScreen, useAppAppearance, usePaletteStyles } from '@/components/ui';
import { getVocabularyWordsByIds, reviewWord } from '@/database/repository';
import { listReviewWordIds } from '@/database/vocabularyQueries';
import type { ReviewMode } from '@/utils/gameRegistry';
import { readSetting } from '@/database/settings';
import { addLocalDays, localDate, nextReview } from '@/utils/core';
import type { VocabularyWord } from '@/types/models';
import { flashcardFaces } from '@/utils/vocabulary';
import { PronounceButton } from '@/components/SpeechButton';
import { speech, useSpeechScope } from '@/services/speech';

export default function VocabularyReview({ mode = 'due', notebookId }: { mode?: ReviewMode; notebookId?: string }) {
  const t = useTranslation();
  const styles = usePaletteStyles(createStyles);
  const { palette } = useAppAppearance();
  const db = useSQLiteContext();
  const [queue, setQueue] = useState<string[]>([]);
  const [cards, setCards] = useState<ReadonlyMap<string, VocabularyWord>>(new Map());
  const cachedCards = useRef(new Map<string, VocabularyWord>());
  const answering = useRef(false);
  const [saving, setSaving] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [index, setIndex] = useState(0);
  const [showBack, setShowBack] = useState(false);
  const [reviewed, setReviewed] = useState(0);
  const [correct, setCorrect] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const offset = useSharedValue(0);
  const scale = useSharedValue(1);
  const card = cards.get(queue[index] ?? '');
  const faces = card ? flashcardFaces(card) : null;
  const speechOwner = useSpeechScope(JSON.stringify([card?.id, showBack]));
  const languageName = (code: string) => ({ en: msg('uiEnglish'), kk: msg('uiKazakh'), ru: msg('uiRussian') } as Record<string, string>)[code.trim().toLowerCase()] ?? code.trim().toUpperCase();
  // Fewer answers get the large flashcard type; many answers shrink so they stay readable in one card.
  const answerSize = !faces || faces.back.length <= 1 ? styles.answerLarge : faces.back.length <= 3 ? styles.answerMedium : styles.answerSmall;

  useEffect(() => {
    let active = true;
    const work = requestIdleCallback(() => {
      void Promise.all([
        listReviewWordIds(db, { filter: mode, today: localDate(), ...(notebookId ? { notebookId, includeUnassigned: notebookId === 'vocabulary' } : {}) }),
        readSetting(db, 'reduced_motion'),
      ]).then(([ids, motion]) => {
        if (!active) return;
        setReducedMotion(motion === 'true');
        setQueue(ids);
        setLoaded(true);
      }).catch(() => { if (active) { setLoadFailed(true); setLoaded(true); } });
    }, { timeout: 800 });
    return () => { active = false; cancelIdleCallback(work); };
  }, [db, mode, notebookId]);

  useEffect(() => {
    const ids = queue.slice(Math.max(0, index - 1), index + 4).filter((id) => !cachedCards.current.has(id));
    if (!ids.length) return;
    let active = true;
    void getVocabularyWordsByIds(db, ids).then((words) => {
      if (!active) return;
      const found = new Set(words.map((word) => word.id));
      for (const word of words) cachedCards.current.set(word.id, word);
      // Keep a small window even in reviews of thousands of entries.
      const keep = new Set(queue.slice(Math.max(0, index - 4), index + 8));
      for (const key of cachedCards.current.keys()) if (!keep.has(key)) cachedCards.current.delete(key);
      setCards(new Map(cachedCards.current));
      const removed = ids.filter((id) => !found.has(id));
      if (removed.length) {
        setQueue((previous) => previous.filter((id) => !removed.includes(id)));
        setIndex(0);
      }
    }).catch(() => { if (active) setLoadFailed(true); });
    return () => { active = false; };
  }, [db, index, queue]);

  useEffect(() => { offset.value = reducedMotion ? 0 : withSpring(0); scale.value = reducedMotion ? 1 : withSpring(1); }, [index, offset, scale, reducedMotion]);
  const advance = (direction: number) => {
    if (saving) return;
    speech.stop(speechOwner);
    setShowBack(false);
    if (direction < 0) setIndex((value) => Math.max(0, value - 1)); else setIndex((value) => Math.min(queue.length - 1, value + 1));
  };
  // Horizontal swipes change cards; vertical drags are left to the answer list when it scrolls.
  const pan = Gesture.Pan().activeOffsetX([-20, 20]).failOffsetY([-14, 14]).onEnd((event) => {
    if (event.translationX < -55) {
      // Reanimated shared values are intentionally mutable inside gesture callbacks.
      // eslint-disable-next-line react-hooks/immutability -- Reanimated gesture state is mutable by design.
      offset.value = withTiming(-65, { duration: reducedMotion ? 0 : 100 }, () => runOnJS(advance)(1));
    } else if (event.translationX > 55) {
      offset.value = withTiming(65, { duration: reducedMotion ? 0 : 100 }, () => runOnJS(advance)(-1));
    }
  });
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ translateX: offset.value }, { scale: scale.value }, { rotateZ: `${offset.value / 18}deg` }] }));
  const flipCard = () => {
    // Reanimated shared values are intentionally mutable inside animation callbacks.
    // eslint-disable-next-line react-hooks/immutability -- Reanimated animation state is mutable by design.
    scale.value = withTiming(0.97, { duration: reducedMotion ? 0 : 100 }, () => {
      runOnJS(setShowBack)(!showBack);
      scale.value = reducedMotion ? 1 : withSpring(1);
    });
  };

  const answer = async (remembered: boolean) => {
    if (!card || answering.current) return;
    answering.current = true;
    setSaving(true);
    speech.stop(speechOwner);
    const schedule = nextReview(localDate(), card.repetitions, remembered);
    try { await reviewWord(db, card, remembered, schedule.date, schedule.repetitions); setReviewed((value) => value + 1); setCorrect((value) => value + (remembered ? 1 : 0)); setQueue((items) => items.filter((id) => id !== card.id)); setIndex(0); setShowBack(false); }
    catch (error) { Alert.alert(msg('uiCouldNotSaveReview'), error instanceof Error ? error.message : msg('uiTryAgain')); }
    finally { answering.current = false; setSaving(false); }
  };

  return <AppScreen title={t('review')} subtitle={loaded && queue.length ? format('wordPosition', index + 1, queue.length) : msg('uiMemoryPractice')} scroll={false} contentStyle={styles.content} right={<TouchableOpacity style={[styles.close, { backgroundColor: palette.iconContainer }]} onPress={() => router.back()} accessibilityLabel={t('close')}><X size={20} color={palette.icon} /></TouchableOpacity>}>
    {loadFailed ? <Text accessibilityRole="alert" style={styles.loading}>{t('vocabularyLoadError')}</Text> : !loaded ? <Text style={styles.loading}>{msg('uiPreparingReview')}</Text> : !queue.length ? <View style={styles.doneWrap}><View style={styles.doneIcon}><Sparkles size={29} color={palette.accent} /></View><Text style={styles.doneTitle}>{reviewed ? msg('uiWellDone') : t('gameNoReviewWords')}</Text><Text style={styles.doneBody}>{reviewed ? format('reviewResult', reviewed, correct) : t('gameFlashcardDescription')}</Text><View style={styles.summary}><Text style={styles.summaryText}>{msg('uiScheduledByNextReviewDate')}</Text></View><TouchableOpacity style={styles.doneButton} onPress={() => router.back()}><Text style={styles.doneButtonText}>{t('done')}</Text></TouchableOpacity></View> : !card ? <Text style={styles.loading}>{msg('uiPreparingWord')}</Text> : <>
      <View style={styles.sessionProgress}><View style={[styles.progressBar, { width: `${Math.max(3, Math.round((reviewed / Math.max(1, reviewed + queue.length)) * 100))}%` }]} /></View>
      <View style={styles.cardArea}><GestureDetector gesture={pan}><Animated.View style={[styles.flashcard, { backgroundColor: palette.cardBackground, borderColor: palette.border }, animatedStyle]}>
        <View style={styles.cardTop}><Text style={styles.cardLabel}>{showBack ? msg('uiTranslation') : msg('uiWord')}</Text><Text style={styles.cardCount}>{index + 1} / {queue.length}</Text></View>
        <ScrollView style={styles.cardScroll} contentContainerStyle={styles.cardScrollContent} showsVerticalScrollIndicator={Boolean(showBack && faces && faces.back.length > 3)}>
          <View style={styles.cardFace}>
            <Pressable onPress={flipCard} style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel={msg('uiTapToFlip')} />
            <View pointerEvents="box-none" style={styles.speechRow}>
              <View pointerEvents="none" style={styles.speechText}>
                {showBack ? null : <Text style={styles.faceLanguage}>{languageName(faces?.front.languageCode ?? card.sourceLanguage)}</Text>}
                <Text style={showBack ? styles.question : styles.word}>{faces?.front.value ?? card.source}</Text>
              </View>
              {faces ? <PronounceButton owner={speechOwner} wordId={card.id} line={faces.front} /> : null}
            </View>
            {showBack ? <>
              {faces?.back.length ? faces.back.map((item) => <View key={item.key} pointerEvents="box-none" style={[styles.answerRow, styles.speechRow]}>
                <View pointerEvents="none" style={styles.speechText}>
                  <Text style={styles.faceLanguage}>{languageName(item.languageCode)}</Text>
                  <Text style={[styles.answer, answerSize]}>{item.value}</Text>
                </View>
                <PronounceButton owner={speechOwner} wordId={card.id} line={item} />
              </View>) : <Text pointerEvents="none" style={styles.notes}>{card.translation || msg('uiNoOtherTranslations')}</Text>}
              {card.example ? <Text pointerEvents="none" style={styles.example}>“{card.example}”{card.exampleTranslation ? `\n${card.exampleTranslation}` : ''}</Text> : null}
              {card.notes ? <Text pointerEvents="none" style={styles.notes}>{card.notes}</Text> : null}
            </> : null}
          </View>
        </ScrollView>
        <View style={styles.flipHint} pointerEvents="none"><RotateCcw size={14} color={palette.muted} /><Text style={styles.flipText}>{msg('uiTapToFlip')}</Text></View>
      </Animated.View></GestureDetector></View>
      <View style={styles.navRow}><TouchableOpacity onPress={() => advance(-1)} disabled={index === 0} style={styles.nav}><ArrowLeft size={18} color={index === 0 ? palette.disabledText : palette.ink} /><Text style={[styles.navText, index === 0 ? { color: palette.secondaryText } : null]}>{t('previous')}</Text></TouchableOpacity><TouchableOpacity onPress={() => advance(1)} disabled={index >= queue.length - 1} style={styles.nav}><Text style={[styles.navText, index >= queue.length - 1 ? { color: palette.secondaryText } : null]}>{t('next')}</Text><ArrowRight size={18} color={index >= queue.length - 1 ? palette.disabledText : palette.ink} /></TouchableOpacity></View>
      <View style={styles.answers}><TouchableOpacity onPress={() => void answer(false)} style={styles.again}><RotateCcw size={17} color={palette.accentForeground} /><Text style={styles.againText}>{msg('uiThatWasDifficult')}</Text><Text style={styles.interval}>{msg('ui1Day')}</Text></TouchableOpacity><TouchableOpacity onPress={() => void answer(true)} style={styles.remembered}><Check size={18} color={palette.onAccent} /><Text style={styles.rememberedText}>{msg('uiRemembered')}</Text><Text style={styles.intervalLight}>{addLocalDays(localDate(), Math.min(30, [1, 3, 7, 14, 30][Math.min(card.repetitions, 4)] ?? 30))}</Text></TouchableOpacity></View>
      <Text style={styles.tip}>{msg('uiSwipeLeftOrRightToChangeWords')}</Text>
    </>}
  </AppScreen>;
}

const createStyles = (palette: AppPalette) => StyleSheet.create({ content: { paddingHorizontal: 18 }, close: { width: 40, height: 40, backgroundColor: palette.iconContainer, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }, loading: { color: palette.muted, marginTop: 25, textAlign: 'center' }, sessionProgress: { height: 5, backgroundColor: palette.iconContainer, borderRadius: 4, marginTop: 10, overflow: 'hidden' }, progressBar: { height: '100%', backgroundColor: palette.accent, borderRadius: 4 }, cardArea: { flex: 1, justifyContent: 'center', paddingVertical: 18 }, flashcard: { minHeight: 360, backgroundColor: palette.paper, borderRadius: 25, borderWidth: 1, borderColor: palette.border, padding: 22, shadowColor: '#594A3A', shadowOpacity: 0.13, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 4 }, cardTop: { flexDirection: 'row', justifyContent: 'space-between' }, cardLabel: { color: palette.secondaryText, letterSpacing: 2, fontSize: 10, fontWeight: '700' }, cardCount: { color: palette.muted, fontSize: 11 }, cardScroll: { flex: 1, marginTop: 8 }, cardScrollContent: { flexGrow: 1 }, cardFace: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, paddingTop: 8, paddingBottom: 30 }, faceLanguage: { color: palette.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase', textAlign: 'center', marginBottom: 6 }, question: { color: palette.secondaryText, fontFamily: 'serif', fontSize: 16, textAlign: 'center', marginBottom: 14 }, answerRow: { alignSelf: 'stretch', alignItems: 'center', paddingVertical: 9, borderTopWidth: StyleSheet.hairlineWidth, borderColor: palette.line }, answer: { color: palette.ink, fontFamily: 'serif', fontWeight: '700', textAlign: 'center' }, answerLarge: { fontSize: 29, lineHeight: 37 }, answerMedium: { fontSize: 23, lineHeight: 30 }, answerSmall: { fontSize: 18, lineHeight: 24 }, word: { color: palette.ink, fontFamily: 'serif', fontSize: 31, fontWeight: '700', textAlign: 'center' }, example: { color: palette.secondaryText, fontFamily: 'serif', fontStyle: 'italic', fontSize: 15, lineHeight: 24, textAlign: 'center', marginTop: 22 }, notes: { color: palette.muted, textAlign: 'center', fontSize: 12, marginTop: 14 }, flipHint: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingTop: 6 }, flipText: { color: palette.muted, fontSize: 11 }, navRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 14 }, nav: { flexDirection: 'row', alignItems: 'center', gap: 7, padding: 9 }, navText: { color: palette.ink, fontSize: 12, fontWeight: '700' }, answers: { flexDirection: 'row', gap: 10 }, again: { flex: 1, backgroundColor: palette.iconContainer, borderRadius: 15, paddingVertical: 13, alignItems: 'center', gap: 5 }, againText: { color: palette.accentForeground, fontWeight: '700', fontSize: 12 }, interval: { color: palette.accentForeground, fontSize: 10 }, remembered: { flex: 1, backgroundColor: palette.success, borderRadius: 15, paddingVertical: 13, alignItems: 'center', gap: 5 }, rememberedText: { color: palette.onAccent, fontWeight: '700', fontSize: 12 }, intervalLight: { color: palette.onAccent, fontSize: 10 }, tip: { color: palette.secondaryText, fontSize: 10, textAlign: 'center', marginTop: 12, marginBottom: 13 }, doneWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 }, doneIcon: { width: 67, height: 67, borderRadius: 24, backgroundColor: palette.iconContainer, alignItems: 'center', justifyContent: 'center' }, doneTitle: { color: palette.ink, fontFamily: 'serif', fontSize: 25, fontWeight: '700', marginTop: 18 }, doneBody: { color: palette.muted, fontSize: 14, textAlign: 'center', marginTop: 9, lineHeight: 21 }, summary: { backgroundColor: palette.iconContainer, borderRadius: 13, padding: 13, marginTop: 21 }, summaryText: { color: palette.muted, fontSize: 11 }, doneButton: { backgroundColor: palette.ink, paddingHorizontal: 24, paddingVertical: 14, borderRadius: 14, marginTop: 22 }, doneButtonText: { color: palette.selectedText, fontWeight: '700' },
  speechRow: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center' },
  speechText: { flex: 1, minWidth: 0 },
});
