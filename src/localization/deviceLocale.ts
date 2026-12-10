import { I18nManager, NativeModules, Platform } from 'react-native';

/** Reads the device's preferred locales with built-in React Native APIs (no extra dependency). Never throws. */
export function deviceLocales(): string[] {
  const found: string[] = [];
  const add = (value: unknown) => { if (typeof value === 'string' && value.trim()) found.push(value); };
  try { add(I18nManager.getConstants().localeIdentifier); } catch { /* unavailable */ }
  if (Platform.OS === 'ios') {
    try {
      const settings = (NativeModules.SettingsManager as { settings?: { AppleLanguages?: unknown[]; AppleLocale?: unknown } } | undefined)?.settings;
      settings?.AppleLanguages?.forEach(add); add(settings?.AppleLocale);
    } catch { /* unavailable */ }
  }
  try { add(Intl.DateTimeFormat().resolvedOptions().locale); } catch { /* Intl unavailable */ }
  return found;
}
