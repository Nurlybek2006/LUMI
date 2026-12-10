import { countLabel, formatMessage } from './format.ts';
import { useCallback } from 'react';
import { create } from 'zustand';
import { translate, type Language, type MessageKey } from './catalog.ts';
import { FALLBACK_LANGUAGE } from './systemLanguage.ts';

export const useLanguage = create<{ language:Language; select:(language:Language)=>void }>(set => ({
  // Replaced at startup by the saved choice or the device language (see app/_layout.tsx).
  language:FALLBACK_LANGUAGE, select: language => set({language})
}));
export function useTranslation() {
  const language = useLanguage(s=>s.language);
  return useCallback((key:MessageKey) => translate(language,key),[language]);
}
export function currentMessage(key:MessageKey) { return translate(useLanguage.getState().language,key); }
export function format(key:Parameters<typeof formatMessage>[1],...values:(number|string)[]) { return formatMessage(useLanguage.getState().language,key,...values); }
export function noun(key:Parameters<typeof countLabel>[1],count:number) { return countLabel(useLanguage.getState().language,key,count); }
