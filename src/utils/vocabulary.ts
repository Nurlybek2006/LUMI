import { format, currentMessage as msg } from '../localization/useLanguage.ts';
export interface BulkVocabularyRow { line: number; values: string[]; error?: string }

export interface VocabularyDraftTranslation { id?: string; languageCode: string; value: string }

export function normalizeVocabularyTranslations(translations: readonly VocabularyDraftTranslation[]): VocabularyDraftTranslation[] {
  const clean = translations.map((item) => ({ ...(item.id ? { id: item.id } : {}), languageCode: item.languageCode.trim().normalize('NFKC').toLocaleLowerCase(), value: item.value.trim() })).filter((item) => item.value.length > 0);
  if (clean.some((item) => !item.languageCode)) throw new Error(msg('translationCode'));
  if (new Set(clean.map((item) => item.languageCode)).size !== clean.length) throw new Error(msg('duplicateLanguage'));
  if (clean.length < 2) throw new Error(msg('twoWords'));
  return clean;
}

export function parseBulkVocabulary(text: string, languages: readonly string[]): BulkVocabularyRow[] {
  return text.split(/\r?\n/u).map((raw, index) => ({ raw, line: index + 1 })).filter(({ raw }) => raw.trim().length > 0).map(({ raw, line }) => {
    const values = raw.split('|').map((value) => value.trim());
    if (values.length !== languages.length) return { line, values, error: format('columnCount',languages.length,values.length) };
    if (values.some((value) => !value)) return { line, values, error: msg('emptyColumn') };
    return { line, values };
  });
}
