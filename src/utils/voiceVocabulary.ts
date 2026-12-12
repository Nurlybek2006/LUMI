import { vocabularyLines, type VocabularyWordLike } from './vocabulary.ts';
import { normalizeVocabularyLanguage } from './vocabularyLanguages.ts';

export const speechLocales = { ru: 'ru-RU', en: 'en-US' } as const;
export type AnswerLanguage = keyof typeof speechLocales;
export type VoiceQuestion = { prompt: string; expected: string[] };
export type VoiceQuestionPools = Record<AnswerLanguage, VoiceQuestion[]>;
export const primaryVocabularyLanguage = (order: readonly string[]) => normalizeVocabularyLanguage(order[0] ?? '');

export function normalizeSpokenAnswer(text: string): string {
  return text.normalize('NFKC').toLowerCase()
    .replace(/[’‘ʼ]/gu, "'")
    .replace(/(?<!\p{L})'|'(?!\p{L})|[^\p{L}\p{M}\p{N}']/gu, ' ')
    .trim().replace(/\s+/gu, ' ');
}

export function translationVariants(text: string): string[] {
  return text.split('/').map((item) => item.trim()).filter((item) => normalizeSpokenAnswer(item).length > 0);
}

export function isCorrectSpokenAnswer(answer: string, expected: readonly string[]): boolean {
  const normalized = normalizeSpokenAnswer(answer);
  return normalized.length > 0 && expected.some((variant) => normalized === normalizeSpokenAnswer(variant));
}

export function voiceQuestionPools(words: readonly VocabularyWordLike[], order: readonly string[]): VoiceQuestionPools {
  const primary = primaryVocabularyLanguage(order);
  const grouped = { ru: new Map<string, VoiceQuestion>(), en: new Map<string, VoiceQuestion>() };
  if (!primary) return { ru: [], en: [] };
  for (const word of words) {
    const lines = vocabularyLines(word);
    const prompt = lines.find((line) => normalizeVocabularyLanguage(line.languageCode) === primary)?.value;
    if (!prompt) continue;
    for (const language of ['ru', 'en'] as const) {
      if (language === primary) continue;
      const expected = lines.filter((line) => normalizeVocabularyLanguage(line.languageCode) === language)
        .flatMap((line) => translationVariants(line.value));
      if (!expected.length) continue;
      const key = prompt.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ');
      const previous = grouped[language].get(key);
      grouped[language].set(key, { prompt: previous?.prompt ?? prompt, expected: [...new Set([...(previous?.expected ?? []), ...expected])] });
    }
  }
  return { ru: [...grouped.ru.values()], en: [...grouped.en.values()] };
}

export function availableVoiceAnswerLanguages(pools: VoiceQuestionPools): AnswerLanguage[] {
  return (['ru', 'en'] as const).filter((language) => pools[language].length > 0);
}

type VoiceRound = { recognized: string; correct: boolean } | 'skipped';
export type VoiceSession = {
  id: string;
  language: AnswerLanguage;
  questions: readonly VoiceQuestion[];
  rounds: readonly VoiceRound[];
};

export function createVoiceSession(id: string, language: AnswerLanguage, pool: readonly VoiceQuestion[], random = Math.random): VoiceSession | null {
  const questions = [...pool];
  for (let i = questions.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [questions[i], questions[j]] = [questions[j]!, questions[i]!];
  }
  return questions.length ? { id, language, questions: questions.slice(0, 10), rounds: [] } : null;
}

export function recordVoiceRound(session: VoiceSession, index: number, answer: string | null): VoiceSession {
  const question = session.questions[index];
  if (!question || session.rounds.length !== index) return session;
  const round = answer === null ? 'skipped' : { recognized: answer, correct: isCorrectSpokenAnswer(answer, question.expected) };
  return { ...session, rounds: [...session.rounds, round] };
}

export function voiceScore(session: VoiceSession): number {
  return session.rounds.filter((round) => round !== 'skipped' && round.correct).length;
}

export function completedVoiceResult(session: VoiceSession, completedAt: string) {
  if (session.rounds.length !== session.questions.length || !session.questions.length) return null;
  const totalQuestions = session.questions.length;
  const correctAnswers = voiceScore(session);
  return { id: session.id, completedAt, answerLanguage: session.language, totalQuestions, correctAnswers, accuracy: 100 * correctAnswers / totalQuestions };
}
