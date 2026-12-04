import { currentMessage as msg } from '../localization/useLanguage.ts';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import * as LocalAuthentication from 'expo-local-authentication';

import { createPinCredentials } from './pinCredentials';

export const { legacyPin, hasPin, setPin, removePin, verifyPin, setBiometricEnabled, biometricEnabled } = createPinCredentials(
  SecureStore, Crypto.randomUUID, value => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value)
);

export async function authenticateBiometric(): Promise<boolean> {
  const available = await LocalAuthentication.hasHardwareAsync();
  const enrolled = await LocalAuthentication.isEnrolledAsync();
  if (!available || !enrolled) return false;
  const result = await LocalAuthentication.authenticateAsync({ promptMessage: msg('unlockApp'), cancelLabel: msg('cancel'), disableDeviceFallback: true, biometricsSecurityLevel: 'strong' });
  return result.success;
}
