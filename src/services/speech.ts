import * as ExpoSpeech from 'expo-speech';
import { Alert, AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useCallback, useLayoutEffect, useState } from 'react';
import { currentMessage as msg } from '@/localization/useLanguage';
import { createSpeechPlayback, type SpeechIssue } from './speechPlayback';

export const speech = createSpeechPlayback(ExpoSpeech);

export function useSpeechScope(location?: string, enabled = true) {
  const [owner] = useState(() => ({}));
  useLayoutEffect(() => () => speech.stop(owner), [owner, location]);
  useFocusEffect(useCallback(() => {
    if (!enabled) return;
    const refresh = () => { void speech.refreshVoices().catch(() => {}); };
    refresh();
    const state = AppState.addEventListener('change', (next) => {
      if (next === 'active') refresh();
      else speech.stop(owner);
    });
    return () => { state.remove(); speech.stop(owner); };
  }, [enabled, owner]));
  return owner;
}

export function showSpeechIssue(issue: SpeechIssue, languageName: string) {
  if (issue === 'empty') Alert.alert(msg('speechEmpty'));
  else Alert.alert(`${msg(issue === 'unavailable' ? 'speechVoiceUnavailable' : 'speechPlaybackFailed')} · ${languageName}`, msg('speechInstallVoice'));
}
