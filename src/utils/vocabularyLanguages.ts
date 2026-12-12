const vocabularyLanguages = {
  kk: ['Қазақша', 'Kazakh'], ru: ['Русский', 'Russian'], en: ['English', 'English'],
  de: ['Deutsch', 'German'], fr: ['Français', 'French'], es: ['Español', 'Spanish'],
  it: ['Italiano', 'Italian'], pt: ['Português', 'Portuguese'], tr: ['Türkçe', 'Turkish'],
  ar: ['العربية', 'Arabic'], zh: ['中文', 'Chinese'], ja: ['日本語', 'Japanese'],
  ko: ['한국어', 'Korean'], hi: ['हिन्दी', 'Hindi'], bn: ['বাংলা', 'Bengali'],
  ur: ['اردو', 'Urdu'], fa: ['فارسی', 'Persian'], uk: ['Українська', 'Ukrainian'],
  pl: ['Polski', 'Polish'], nl: ['Nederlands', 'Dutch'], sv: ['Svenska', 'Swedish'],
  no: ['Norsk', 'Norwegian'], da: ['Dansk', 'Danish'], fi: ['Suomi', 'Finnish'],
  el: ['Ελληνικά', 'Greek'], he: ['עברית', 'Hebrew'], id: ['Bahasa Indonesia', 'Indonesian'],
  ms: ['Bahasa Melayu', 'Malay'], vi: ['Tiếng Việt', 'Vietnamese'], th: ['ไทย', 'Thai'],
  cs: ['Čeština', 'Czech'], sk: ['Slovenčina', 'Slovak'], hu: ['Magyar', 'Hungarian'],
  ro: ['Română', 'Romanian'], bg: ['Български', 'Bulgarian'], sr: ['Српски', 'Serbian'],
  hr: ['Hrvatski', 'Croatian'], sw: ['Kiswahili', 'Swahili'], uz: ['Oʻzbekcha', 'Uzbek'],
  ky: ['Кыргызча', 'Kyrgyz'],
} as const;

export type VocabularyLanguage = keyof typeof vocabularyLanguages;
export const vocabularyLanguageCodes = Object.keys(vocabularyLanguages) as VocabularyLanguage[];
export const defaultVocabularyLanguages = ['kk', 'ru', 'en'] as const;
export const isVocabularyLanguage = (code: string): code is VocabularyLanguage => Object.hasOwn(vocabularyLanguages, code);
export const vocabularyLanguageName = (code: string): string => isVocabularyLanguage(code) ? vocabularyLanguages[code][0] : code;

const fold = (value: string) => value.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu, ' ').replace(/[ʻ‘’ʼ]/gu, "'");
const aliases = new Map<string, VocabularyLanguage>();
for (const code of vocabularyLanguageCodes) {
  for (const name of [code, ...vocabularyLanguages[code]]) aliases.set(fold(name), code);
}
const extraAliases: Partial<Record<VocabularyLanguage, string[]>> = {
  kk: ['қазақ', 'қазақ тілі', 'казахский', 'казахский язык', 'kaz'],
  ru: ['русский язык', 'орыс', 'орысша', 'орыс тілі', 'rus'],
  en: ['ағылшын', 'ағылшынша', 'ағылшын тілі', 'английский', 'английский язык', 'eng'],
  de: ['неміс', 'немісше', 'неміс тілі', 'немецкий', 'немецкий язык', 'deu', 'ger'],
  ky: ['kg', 'kir', 'кыргыз тили', 'қырғыз тілі', 'киргизский', 'кыргызский'],
  uz: ['o‘zbek tili', 'узбекский', 'өзбек тілі'],
  zh: ['汉语', '普通话', 'китайский', 'қытай тілі'],
  he: ['iw'], id: ['in'], no: ['nb', 'nn'], fa: ['farsi'],
};
for (const code of vocabularyLanguageCodes) {
  for (const name of extraAliases[code] ?? []) aliases.set(fold(name), code);
}

export function normalizeVocabularyLanguage(value: string): VocabularyLanguage | undefined {
  const key = fold(value);
  const base = /^([a-z]{2})(?:[-_][a-z0-9]{2,8})+$/u.exec(key)?.[1];
  return aliases.get(key) ?? (base ? aliases.get(base) : undefined);
}

export function availableVocabularyLanguages(selected: readonly string[]): VocabularyLanguage[] {
  const used = new Set(selected.map((value) => normalizeVocabularyLanguage(value)));
  return vocabularyLanguageCodes.filter((code) => !used.has(code));
}

export function isValidVocabularyLanguageOrder(values: readonly string[]): values is readonly VocabularyLanguage[] {
  return values.length >= 2 && values.every(isVocabularyLanguage) && new Set(values).size === values.length;
}

export function normalizeLegacyLanguageOrder(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => normalizeVocabularyLanguage(value) ?? value))];
}

/**
 * A legacy word can have multiple rows that map to the same language. Keep each row and
 * let the user correct the extra labels. Prefer an existing canonical code when present.
 */
export function normalizeLegacyTranslationCodes<T extends { languageCode: string }>(items: readonly T[]): T[] {
  const occupied = new Set(items.filter((item) => isVocabularyLanguage(item.languageCode)).map((item) => item.languageCode));
  const seen = new Set<string>();
  return items.map((item) => {
    const raw = item.languageCode;
    const code = normalizeVocabularyLanguage(raw);
    let languageCode = code && !occupied.has(code) ? code : raw;
    if (seen.has(languageCode)) {
      let suffix = 2;
      const reserved = new Set(items.map((candidate) => candidate.languageCode));
      while (seen.has(`${raw} [${suffix}]`) || reserved.has(`${raw} [${suffix}]`)) suffix += 1;
      languageCode = `${raw} [${suffix}]`;
    }
    if (code) occupied.add(code);
    seen.add(languageCode);
    return languageCode === raw ? item : { ...item, languageCode };
  });
}
