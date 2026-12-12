import { normalizeLegacyLanguageOrder, normalizeLegacyTranslationCodes, normalizeVocabularyLanguage } from '../utils/vocabularyLanguages.ts';

interface VocabularyMigrationDatabase {
  execAsync(sql: string): Promise<unknown>;
  getAllAsync<T>(sql: string): Promise<T[]>;
  runAsync(sql: string, ...params: (string | number | null)[]): Promise<unknown>;
}

/** Run inside the migration or restore transaction. Translation text and row IDs are kept. */
export async function normalizeStoredVocabulary(db: VocabularyMigrationDatabase): Promise<void> {
  await db.execAsync(`
    INSERT OR IGNORE INTO vocabulary_entries(id,notebook_id,example,example_translation,notes,favorite,learned,repetitions,next_review,created_at,updated_at)
      SELECT id,NULL,example,example_translation,notes,favorite,learned,repetitions,next_review,created_at,created_at FROM vocabulary_words;
    UPDATE vocabulary_entries SET notebook_id='vocabulary'
      WHERE notebook_id IS NULL AND EXISTS(SELECT 1 FROM notebooks WHERE id='vocabulary' AND type='vocabulary');
  `);
  const translations = await db.getAllAsync<{ id: string; entry_id: string; language_code: string }>(
    'SELECT id,entry_id,language_code FROM vocabulary_translations ORDER BY entry_id,display_order,id');
  const groups = new Map<string, { id: string; languageCode: string }[]>();
  for (const row of translations) {
    const items = groups.get(row.entry_id) ?? [];
    items.push({ id: row.id, languageCode: row.language_code });
    groups.set(row.entry_id, items);
  }
  const words = await db.getAllAsync<{ id: string; source_language: string; target_language: string; source: string; translation: string }>(
    'SELECT id,source_language,target_language,source,translation FROM vocabulary_words');
  for (const word of words) {
    const items = groups.get(word.id) ?? [];
    if (!items.length) {
      items.push({ id: '', languageCode: word.source_language }, { id: '', languageCode: word.target_language });
    } else if (items.length === 1 && items[0]?.id === `${word.id}:source` &&
      word.source_language === word.target_language && word.source !== word.translation && word.translation.trim()) {
      // Migration 3 skipped the second row when both legacy codes were identical.
      items.push({ id: '', languageCode: word.target_language });
    }
    const normalized = normalizeLegacyTranslationCodes(items);
    for (const [index, item] of normalized.entries()) {
      if (!item.id) {
        await db.runAsync('INSERT INTO vocabulary_translations(id,entry_id,language_code,value,display_order) VALUES(lower(hex(randomblob(16))),?,?,?,?)',
          word.id, item.languageCode, index === 0 ? word.source : word.translation, index);
      } else if (item.languageCode !== items[index]?.languageCode) {
        await db.runAsync('UPDATE vocabulary_translations SET language_code=? WHERE id=?', item.languageCode, item.id);
      }
    }
    const source = normalized[0]?.languageCode ?? normalizeVocabularyLanguage(word.source_language) ?? word.source_language;
    const target = normalized[1]?.languageCode ?? normalizeVocabularyLanguage(word.target_language) ?? word.target_language;
    // Normalize the mirrored codes independently when their text comes from a different row.
    const sourceCode = items[0]?.languageCode === word.source_language ? source : normalizeVocabularyLanguage(word.source_language) ?? word.source_language;
    const targetCode = items[1]?.languageCode === word.target_language ? target : normalizeVocabularyLanguage(word.target_language) ?? word.target_language;
    if (sourceCode !== word.source_language || targetCode !== word.target_language) {
      await db.runAsync('UPDATE vocabulary_words SET source_language=?,target_language=? WHERE id=?', sourceCode, targetCode, word.id);
    }
  }
  const configured = await db.getAllAsync<{ notebook_id: string; language_code: string }>(
    'SELECT notebook_id,language_code FROM vocabulary_notebook_languages ORDER BY notebook_id,display_order,language_code');
  const orders = new Map<string, string[]>();
  for (const row of configured) {
    const order = orders.get(row.notebook_id) ?? [];
    order.push(row.language_code);
    orders.set(row.notebook_id, order);
  }
  for (const [notebookId, order] of orders) {
    const normalized = normalizeLegacyLanguageOrder(order);
    if (order.length === normalized.length && order.every((code, index) => code === normalized[index])) continue;
    await db.runAsync('DELETE FROM vocabulary_notebook_languages WHERE notebook_id=?', notebookId);
    for (const [index, code] of normalized.entries()) {
      await db.runAsync('INSERT INTO vocabulary_notebook_languages(notebook_id,language_code,display_order) VALUES(?,?,?)', notebookId, code, index);
    }
  }
}
