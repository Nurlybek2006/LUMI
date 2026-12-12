import { currentMessage as msg } from '../localization/useLanguage.ts';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import * as LocalAuthentication from 'expo-local-authentication';

import { createPinCredentials } from './pinCredentials';
import { useSession } from '@/store/session';

const credentials = createPinCredentials(
  SecureStore, Crypto.randomUUID, value => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value)
);
export const { legacyPin, hasPin, verifyPin, setBiometricEnabled, biometricEnabled } = credentials;

export async function setPin(pin: string) {
  await credentials.setPin(pin);
  useSession.setState({ pinConfigured: true });
}

export async function removePin() {
  await credentials.removePin();
  useSession.setState({ pinConfigured: false });
}

export async function authenticateBiometric(): Promise<boolean> {
  const available = await LocalAuthentication.hasHardwareAsync();
  const enrolled = await LocalAuthentication.isEnrolledAsync();
  if (!available || !enrolled) return false;
  const result = await LocalAuthentication.authenticateAsync({ promptMessage: msg('unlockApp'), cancelLabel: msg('cancel'), disableDeviceFallback: true, biometricsSecurityLevel: 'strong' });
  return result.success;
}
