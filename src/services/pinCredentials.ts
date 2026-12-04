import { currentMessage as msg } from '../localization/useLanguage.ts';

const SALT_KEY = 'lumi.pin.salt';
const HASH_KEY = 'lumi.pin.hash';
const FAILURES_KEY = 'lumi.pin.failures';
const LOCKOUT_KEY = 'lumi.pin.lockout-until';
const BIO_KEY = 'lumi.biometric.enabled';

const CREDENTIAL = 'lumi.pin.credential.v2';
interface CredentialStore {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export function createPinCredentials(store: CredentialStore, saltGenerator: () => string, digest: (input: string) => Promise<string>, now = Date.now) {
  async function legacyPin() { return !(await store.getItemAsync(CREDENTIAL)) && !!(await store.getItemAsync(HASH_KEY)); }
  async function hasPin(): Promise<boolean> { return !!(await store.getItemAsync(CREDENTIAL)) || !!(await store.getItemAsync(HASH_KEY)); }
  async function setPin(pin: string): Promise<void> {
    if (!/^\d{4}$/u.test(pin)) throw new Error(msg('pinLength'));
    const salt = saltGenerator();
    const hash = await digest(`${salt}:${pin}`);
    await store.setItemAsync(FAILURES_KEY, '0');
    await store.deleteItemAsync(LOCKOUT_KEY);
    await store.setItemAsync(CREDENTIAL, JSON.stringify({ salt, hash }));
    // The new credential takes precedence even if cleanup of old keys fails.
    await Promise.allSettled([SALT_KEY, HASH_KEY].map(key => store.deleteItemAsync(key)));
  }
  async function removePin(): Promise<void> {
    await Promise.all([SALT_KEY, HASH_KEY, FAILURES_KEY, LOCKOUT_KEY, BIO_KEY].map((key) => store.deleteItemAsync(key)));
    await store.deleteItemAsync(CREDENTIAL);
  }
  async function check(pin: string): Promise<{ valid: boolean; waitSeconds: number }> {
    const lockUntil = Number(await store.getItemAsync(LOCKOUT_KEY) ?? 0);
    const waitSeconds = Math.max(0, Math.ceil((lockUntil - now()) / 1000));
    if (waitSeconds > 0) return { valid: false, waitSeconds };
    const stored = await store.getItemAsync(CREDENTIAL);
    const credential = stored ? JSON.parse(stored) as { salt: string; hash: string } : null;
    const [salt, expected] = credential ? [credential.salt, credential.hash] : await Promise.all([store.getItemAsync(SALT_KEY), store.getItemAsync(HASH_KEY)]);
    if (!salt || !expected) return { valid: false, waitSeconds: 0 };
    const actual = await digest(`${salt}:${pin}`);
    if (actual === expected) {
      await store.setItemAsync(FAILURES_KEY, '0');
      return { valid: true, waitSeconds: 0 };
    }
    const failures = Number(await store.getItemAsync(FAILURES_KEY) ?? 0) + 1;
    await store.setItemAsync(FAILURES_KEY, String(failures));
    if (failures >= 5) {
      const seconds = Math.min(300, 30 * 2 ** Math.min(failures - 5, 3));
      await store.setItemAsync(LOCKOUT_KEY, String(now() + seconds * 1000));
      return { valid: false, waitSeconds: seconds };
    }
    return { valid: false, waitSeconds: 0 };
  }
  async function setBiometricEnabled(enabled: boolean): Promise<void> { await store.setItemAsync(BIO_KEY, String(enabled)); }
  async function biometricEnabled(): Promise<boolean> { return (await store.getItemAsync(BIO_KEY)) === 'true'; }
  // Concurrent submissions must share a single attempt counter.
  let pending = Promise.resolve();
  function verifyPin(pin: string) {
    const result = pending.then(() => check(pin));
    pending = result.then(() => { }, () => { });
    return result;
  }
  return { legacyPin, hasPin, setPin, removePin, verifyPin, setBiometricEnabled, biometricEnabled };
}
