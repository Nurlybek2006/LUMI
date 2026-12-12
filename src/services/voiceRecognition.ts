import { requireOptionalNativeModule } from 'expo';
import { PermissionsAndroid, Platform } from 'react-native';
import type { VoiceRecognitionEvent } from '@/utils/voiceRecognition';
import { withExternalActivity } from '@/services/externalActivity';

type NativeRecognition = {
  isAvailable(): Promise<boolean>;
  start(token: string, locale: string): Promise<void>;
  cancel(token: string): Promise<void>;
  addListener(event: 'onRecognition', listener: (value: VoiceRecognitionEvent) => void): { remove(): void };
};

let native: NativeRecognition | null | undefined;
function getNativeRecognition() {
  if (native === undefined) {
    native = Platform.OS === 'android' ? requireOptionalNativeModule<NativeRecognition>('LumiVoiceRecognition') : null;
  }
  return native;
}

export const voiceRecognition = {
  isAvailable: () => getNativeRecognition()?.isAvailable() ?? Promise.resolve(false),
  requestPermission: async () => {
    const permission = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
    return await PermissionsAndroid.check(permission) ||
      await withExternalActivity(() => PermissionsAndroid.request(permission)) === PermissionsAndroid.RESULTS.GRANTED;
  },
  start: async (token: string, locale: string) => { await native?.start(token, locale); },
  cancel: (token: string) => { void native?.cancel(token).catch(() => {}); },
  listen: (listener: (value: VoiceRecognitionEvent) => void) => native?.addListener('onRecognition', listener),
};
