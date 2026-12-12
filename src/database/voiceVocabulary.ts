import type { completedVoiceResult } from '../utils/voiceVocabulary.ts';

type VoiceResult = NonNullable<ReturnType<typeof completedVoiceResult>>;
type ResultDatabase = { runAsync(sql: string, ...params: (string | number)[]): Promise<unknown> };

export async function saveVoiceVocabularyResult(db: ResultDatabase, result: VoiceResult): Promise<void> {
  await db.runAsync(`INSERT INTO voice_vocabulary_results(id,completed_at,answer_language,total_questions,correct_answers,accuracy)
    VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING`,
    result.id, result.completedAt, result.answerLanguage, result.totalQuestions, result.correctAnswers, result.accuracy);
}
