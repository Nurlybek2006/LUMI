export type VoiceRecognitionFailure = 'permissionDenied' | 'offlineUnavailable' | 'noSpeech' | 'recognitionFailed';
export type VoiceRecognitionStatus = 'idle' | 'starting' | 'listening' | 'processing' | VoiceRecognitionFailure;

export type VoiceRecognitionEvent = { token: string } & (
  { status: 'result'; text: string } |
  { status: 'listening' | 'processing' | 'interrupted' | VoiceRecognitionFailure }
);

type RecognitionPort = {
  isAvailable(): Promise<boolean>;
  requestPermission(): Promise<boolean>;
  start(token: string, locale: string): Promise<void>;
};

/** Checks pending work after each await so leaving the game cannot turn on the microphone. */
export async function beginVoiceRecognition(
  port: RecognitionPort, token: string, locale: string,
  isCurrent: () => boolean, fail: (failure: VoiceRecognitionFailure) => void,
): Promise<void> {
  try {
    const available = await port.isAvailable();
    if (!isCurrent()) return;
    if (!available) { fail('offlineUnavailable'); return; }
    const permitted = await port.requestPermission();
    if (!isCurrent()) return;
    if (!permitted) { fail('permissionDenied'); return; }
    await port.start(token, locale);
  } catch {
    if (isCurrent()) fail('recognitionFailed');
  }
}
