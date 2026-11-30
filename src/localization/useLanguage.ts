import { formatMessage } from './format';
import { useCallback } from 'react';
import { create } from 'zustand';
import { translate, type Language, type MessageKey } from './catalog';

export const useLanguage = create<{ language:Language; select:(language:Language)=>void }>(set => ({
  language:'kk', select: language => set({language})
}));
export function useTranslation() {
  const language = useLanguage(s=>s.language);
  return useCallback((key:MessageKey) => translate(language,key),[language]);
}
export function currentMessage(key:MessageKey) { return translate(useLanguage.getState().language,key); }
export function format(key:Parameters<typeof formatMessage>[1],...values:(number|string)[]) { return formatMessage(useLanguage.getState().language,key,...values); }
