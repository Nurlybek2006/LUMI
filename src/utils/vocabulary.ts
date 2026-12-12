import { format, currentMessage as msg } from '../localization/useLanguage.ts';
import { normalizeVocabularyLanguage } from './vocabularyLanguages.ts';
export interface BulkVocabularyRow { line: number; values: string[]; error?: string }

export interface VocabularyDraftTranslation { id?: string; languageCode: string; value: string }

export function normalizeVocabularyTranslations(translations: readonly VocabularyDraftTranslation[], legacyCodes: ReadonlySet<string> = new Set()): VocabularyDraftTranslation[] {
  const clean = translations.filter((item) => item.value.trim()).map((item) => {
    const languageCode = legacyCodes.has(item.languageCode) ? item.languageCode : normalizeVocabularyLanguage(item.languageCode);
    if (languageCode === undefined) throw new Error(msg('languagePickerChoose'));
    return { ...item, languageCode, value: item.value.trim() };
  });
  if (new Set(clean.map((item) => item.languageCode)).size !== clean.length) throw new Error(msg('duplicateLanguage'));
  if (clean.length < 2) throw new Error(msg('twoWords'));
  return clean;
}

/** The fields of a vocabulary entry that its displayed translations are built from. */
export interface VocabularyWordLike {
  id: string;
  source: string;
  translation: string;
  sourceLanguage: string;
  targetLanguage: string;
  translations?: readonly { id: string; languageCode: string; value: string; displayOrder: number }[];
}
export interface VocabularyLine { key: string; languageCode: string; value: string }

const comparable = (value: string): string => value.normalize('NFKC').trim().toLocaleLowerCase();

/**
 * Every translation of an entry, in the stored `display_order`, as the canonical source for the
 * dictionary card and the review flashcard. Entries saved before multilingual support have no
 * translation rows; they fall back to the legacy source/translation pair. Empty values and exact
 * repeats (same language and same text) are left out, so the source word is never shown twice.
 */
export function vocabularyLines(word: VocabularyWordLike): VocabularyLine[] {
  const stored = word.translations?.length
    ? [...word.translations].sort((a, b) => a.displayOrder - b.displayOrder).map((item) => ({ key: item.id, languageCode: item.languageCode, value: item.value }))
    : [{ key: `${word.id}:source`, languageCode: word.sourceLanguage, value: word.source }, { key: `${word.id}:target`, languageCode: word.targetLanguage, value: word.translation }];
  const seen = new Set<string>();
  const lines: VocabularyLine[] = [];
  for (const item of stored) {
    const value = item.value.trim();
    if (!value) continue;
    const identity = `${comparable(item.languageCode)}\u0000${comparable(value)}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    lines.push({ key: item.key, languageCode: item.languageCode, value });
  }
  return lines;
}

/** Front and back of a review flashcard: the first language asks, every other language answers. */
export function flashcardFaces(word: VocabularyWordLike): { front: VocabularyLine; back: VocabularyLine[] } {
  const lines = vocabularyLines(word);
  const front = lines[0] ?? { key: `${word.id}:source`, languageCode: word.sourceLanguage, value: word.source };
  const back = lines.slice(1).filter((item) => comparable(item.languageCode) !== comparable(front.languageCode));
  return { front, back };
}

/**
 * Case-insensitive search across every translation of an entry. SQLite `LIKE` only folds ASCII
 * letters, so "алма" never matched "Алма"; matching here folds Cyrillic, Kazakh and other scripts.
 */
export function matchesVocabularySearch(word: VocabularyWordLike, query: string): boolean {
  const needle = comparable(query);
  if (!needle) return true;
  return [word.source, word.translation, ...(word.translations ?? []).map((item) => item.value)].some((value) => comparable(value).includes(needle));
}

export function parseBulkVocabulary(text: string, languages: readonly string[]): BulkVocabularyRow[] {
  return text.split(/\r?\n/u).map((raw, index) => ({ raw, line: index + 1 })).filter(({ raw }) => raw.trim().length > 0).map(({ raw, line }) => {
    const values = raw.split('|').map((value) => value.trim());
    if (values.length !== languages.length) return { line, values, error: format('columnCount',languages.length,values.length) };
    if (values.some((value) => !value)) return { line, values, error: msg('emptyColumn') };
    return { line, values };
  });
}
