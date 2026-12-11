import { chooseSpeechVoice, chunkSpeech, type SpeechLanguage } from '../utils/speechText.ts';

type Voice = { identifier: string; language: string; quality?: string };
type SpeechBackend = {
  maxSpeechInputLength: number;
  getAvailableVoicesAsync: () => Promise<Voice[]>;
  stop: () => Promise<void>;
  speak: (text: string, options: { language: string; voice: string; onDone: () => void; onStopped: () => void; onError: () => void }) => void;
};

export type SpeechOwner = object;
export type SpeechIssue = 'empty' | 'unavailable' | 'failed';
type SpeechRequest = { owner: SpeechOwner; key: string; language: SpeechLanguage; text: string; onIssue: (issue: SpeechIssue) => void };
type ButtonState = 'idle' | 'active' | 'unavailable';

export function createSpeechPlayback(backend: SpeechBackend) {
  let active: SpeechRequest | undefined;
  let available: Record<SpeechLanguage, Voice | undefined> | undefined;
  let voiceQuery: Promise<Voice[]> | undefined;
  let stopping: Promise<void> | undefined;
  let nativePlayback = false;
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());

  function refreshVoices() {
    if (!voiceQuery) {
      voiceQuery = Promise.resolve().then(() => backend.getAvailableVoicesAsync()).then((voices) => {
        available = { ru: chooseSpeechVoice('ru', voices), en: chooseSpeechVoice('en', voices) };
        notify();
        return voices;
      }).finally(() => { voiceQuery = undefined; });
    }
    return voiceQuery;
  }

  function stopNative() {
    if (!stopping && nativePlayback) {
      stopping = Promise.resolve().then(() => backend.stop()).then(() => { nativePlayback = false; })
        .finally(() => { stopping = undefined; });
    }
    return stopping;
  }

  function finish(request: SpeechRequest, issue?: SpeechIssue) {
    if (active !== request) return;
    active = undefined;
    notify();
    if (issue) request.onIssue(issue);
  }

  function stop(owner?: SpeechOwner, key?: string) {
    if (owner && (active?.owner !== owner || (key !== undefined && active.key !== key))) return;
    if (active) finish(active);
    void stopNative()?.catch(() => {});
  }

  async function toggle(input: SpeechRequest) {
    if (active?.owner === input.owner && active.key === input.key) {
      stop(input.owner, input.key);
      return;
    }

    // Each invocation owns its callbacks, even if it restarts the same word or page.
    const request = { ...input };
    active = request;
    notify();

    try {
      await stopNative();
      if (active !== request) return;
      if (!request.text.trim()) { finish(request, 'empty'); return; }
      await refreshVoices();
      if (active !== request) return;
      const voice = available?.[request.language];
      if (!voice) { finish(request, 'unavailable'); return; }

      const chunks = chunkSpeech(request.text, Math.min(backend.maxSpeechInputLength, 3000));
      const speakChunk = (index: number) => {
        if (active !== request) return;
        const chunk = chunks[index];
        if (!chunk) { finish(request); return; }
        let settled = false;
        const complete = (reason: 'done' | 'stopped' | 'failed') => {
          if (settled || active !== request) return;
          settled = true;
          nativePlayback = false;
          if (reason === 'done') speakChunk(index + 1);
          else finish(request, reason === 'failed' ? 'failed' : undefined);
        };
        try {
          nativePlayback = true;
          backend.speak(chunk, {
            language: voice.language,
            voice: voice.identifier,
            onDone: () => complete('done'),
            onStopped: () => complete('stopped'),
            onError: () => complete('failed'),
          });
        } catch { complete('failed'); }
      };
      speakChunk(0);
    } catch { finish(request, 'failed'); }
  }

  return {
    toggle, stop, refreshVoices,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    buttonState(owner: SpeechOwner, key: string, language: SpeechLanguage): ButtonState {
      if (active?.owner === owner && active.key === key) return 'active';
      return available && !available[language] ? 'unavailable' : 'idle';
    },
  };
}
