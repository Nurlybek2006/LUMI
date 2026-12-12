import type { SQLiteDatabase } from 'expo-sqlite';
import { listVocabularyLanguages } from '@/database/repository';
import { voiceQuestionPools } from '@/utils/voiceVocabulary';
import type { VocabularyWordLike } from '@/utils/vocabulary';

type QuestionRow = {
  word_id: string; source: string; translation: string; source_language: string; target_language: string;
  id: string | null; language_code: string; value: string; display_order: number;
};

export async function loadVoiceQuestionPools(db: SQLiteDatabase, notebookId: string) {
  const [order, rows] = await Promise.all([
    listVocabularyLanguages(db, notebookId),
    db.getAllAsync<QuestionRow>(`SELECT w.id AS word_id,
      CASE WHEN vt.id IS NULL THEN w.source ELSE '' END AS source,
      CASE WHEN vt.id IS NULL THEN w.translation ELSE '' END AS translation,
      w.source_language, w.target_language, vt.id, vt.language_code, vt.value, vt.display_order
      FROM vocabulary_words w LEFT JOIN vocabulary_entries ve ON ve.id=w.id
      LEFT JOIN vocabulary_translations vt ON vt.entry_id=w.id
      WHERE ve.notebook_id=? ${notebookId === 'vocabulary' ? 'OR ve.notebook_id IS NULL' : ''}
      ORDER BY w.id,vt.display_order,vt.id`, notebookId),
  ]);
  const words = new Map<string, VocabularyWordLike & { translations: NonNullable<VocabularyWordLike['translations']>[number][] }>();
  for (const row of rows) {
    let word = words.get(row.word_id);
    if (!word) {
      word = { id: row.word_id, source: row.source, translation: row.translation, sourceLanguage: row.source_language,
        targetLanguage: row.target_language, translations: [] };
      words.set(row.word_id, word);
    }
    if (row.id) word.translations.push({ id: row.id, languageCode: row.language_code, value: row.value, displayOrder: row.display_order });
  }
  return { order, pools: voiceQuestionPools([...words.values()], order) };
}
