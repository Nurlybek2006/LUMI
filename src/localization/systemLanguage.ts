import { languages, type Language } from './catalog.ts';

export const FALLBACK_LANGUAGE: Language = 'en';
export const LANGUAGE_SETTING_KEY = 'ui_language';

export function isSupportedLanguage(value: unknown): value is Language {
  return typeof value === 'string' && Object.hasOwn(languages, value);
}

const traditionalChinese = new Set(['hant', 'tw', 'hk', 'mo']);

/** Maps a BCP-47 or Android/Java locale (`en-US`, `kk_KZ`, `zh-Hans-CN`, `uz-Latn-UZ`) to a LUMI language. */
export function languageFromLocale(locale: string | null | undefined): Language | null {
  if (typeof locale !== 'string') return null;
  const parts = locale.trim().replace(/_/gu, '-').split(/[-@.]/u).filter(Boolean).map(part => part.toLowerCase());
  const base = parts[0];
  if (!base) return null;
  if (base === 'zh') {
    // Only Simplified Chinese is translated; Traditional Chinese users get the English fallback.
    if (parts.slice(1).some(part => traditionalChinese.has(part))) return null;
    return 'zh-Hans';
  }
  const aliases: Record<string, Language> = { kaz: 'kk', rus: 'ru', eng: 'en', ukr: 'uk', bel: 'be' };
  const candidate = aliases[base] ?? base;
  return candidate !== 'zh-Hans' && isSupportedLanguage(candidate) ? candidate : null;
}

/** Picks the first supported language among the device's preferred locales, otherwise English. */
export function resolveDeviceLanguage(locales: readonly (string | null | undefined)[]): Language {
  for (const locale of locales) {
    const language = languageFromLocale(locale);
    if (language) return language;
  }
  return FALLBACK_LANGUAGE;
}

/** A saved manual choice always wins; automatic detection is only used when nothing valid was saved. */
export function initialLanguage(saved: string | null | undefined, deviceLocales: readonly (string | null | undefined)[]): Language {
  return isSupportedLanguage(saved) ? saved : resolveDeviceLanguage(deviceLocales);
}
