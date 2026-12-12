import { currentMessage as msg, useLanguage, useTranslation } from '@/localization/useLanguage';
import { initialLanguage, LANGUAGE_SETTING_KEY, resolveDeviceLanguage } from '@/localization/systemLanguage';
import { deviceLocales } from '@/localization/deviceLocale';
import { startUsageTracking } from '@/services/usageTracking';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Modal, Platform, ScrollView, useColorScheme } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import * as Notifications from 'expo-notifications';
import { getTask } from '@/database/repository';
import { syncTaskReminders } from '@/services/notifications';
import { SplashScreen, Stack, useRouter } from 'expo-router';
import { SQLiteProvider, useSQLiteContext } from 'expo-sqlite';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import { migrateDatabase } from '@/database/migrations';
import { readSetting, writeSetting } from '@/database/settings';
import { isExternalActivityInProgress, withExternalActivity } from '@/services/externalActivity';
import { autoLockDelay, shouldAutoLockAfterBackground } from '@/services/lockPolicy';
import { legacyPin, setPin, authenticateBiometric, biometricEnabled, hasPin, verifyPin } from '@/services/security';
import { PinPad, NewPin } from '@/components/PinPad';
import { useSession } from '@/store/session';
import { AppAppearanceContext, setGlobalColorTokens, ThemedText as Text, ThemedView as View } from '@/components/ui';
import { paletteFor, resolveAppearance, type AppearanceMode } from '@/services/appearance';
import { LockKeyhole } from 'lucide-react-native';

void SplashScreen.preventAutoHideAsync();
// Show the device language from the first frame; a saved manual choice is applied before the UI is revealed.
useLanguage.getState().select(resolveDeviceLanguage(deviceLocales()));

type WindowAppearance = {
  configure(lightNavigation: boolean, protectRecents: boolean, delayMinutes: number, background: string): Promise<void>;
  clearResumeShield(): Promise<void>;
};

function windowAppearance() {
  return Platform.OS === 'android' ? requireOptionalNativeModule<WindowAppearance>('LumiWindowAppearance') : null;
}

function clearResumeShield() {
  void windowAppearance()?.clearResumeShield().catch(() => {});
}

function AppGate() {
  const t = useTranslation();
  const db = useSQLiteContext();
  const router = useRouter();
  const locked = useSession((state) => state.locked);
  const unlockSession = useSession((state) => state.unlock);
  const [initialized, setInitialized] = useState(false);
  const [lockVisible, setLockVisible] = useState(false);
  const lockVisibleRef = useRef(false);
  const [legacy, setLegacy] = useState<boolean|null>(null);
  const [upgrade, setUpgrade] = useState(false);
  const sessionEpoch = useRef(0);
  const splashHidden = useRef(false);
  const hideSplash = useCallback(() => {
    if (splashHidden.current) return;
    splashHidden.current = true;
    SplashScreen.hide();
  }, []);
  const biometricOffered = useRef(false);
  const handledResponse = useRef<string | null>(null);
  const unlock = useCallback(() => {
    biometricOffered.current = false;
    lockVisibleRef.current = false;
    setLockVisible(false);
    setLegacy(null);
    setUpgrade(false);
    unlockSession();
    clearResumeShield();
  }, [unlockSession]);

  useEffect(() => {
    if (!initialized || locked) return;
    let live = true;
    const open = async (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const notification = response.notification;
      const taskId = notification.request.content.data?.taskId;
      const key = JSON.stringify([notification.request.identifier, notification.date]);
      const epoch = sessionEpoch.current;
      if (typeof taskId !== 'string' || handledResponse.current === key) return;
      const task = await getTask(db, taskId);
      if (!live || useSession.getState().locked || epoch !== sessionEpoch.current || handledResponse.current === key) return;
      handledResponse.current = key;
      const latest = Notifications.getLastNotificationResponse()?.notification;
      if (latest?.request.identifier === notification.request.identifier && latest.date === notification.date) Notifications.clearLastNotificationResponse();
      if (task) router.push({ pathname: '/planner-day', params: { date:task.date, taskId } });
    };
    void open(Notifications.getLastNotificationResponse()).catch(() => {});
    const listener = Notifications.addNotificationResponseReceivedListener(response => { void open(response).catch(() => {}); });
    return () => { live = false; listener.remove(); };
  }, [db, initialized, locked, router]);
  const [error, setError] = useState('');
  const [biometricReady, setBiometricReady] = useState(false);
  const systemScheme = useColorScheme();
  const [appearanceMode, setAppearanceMode] = useState<AppearanceMode>('system');
  const backgroundedAt = useRef<{ wallTime: number; monotonicTime: number } | null>(null);
  useEffect(() => startUsageTracking(db), [db]);

  useEffect(() => {
    let current = true;
    const language = readSetting(db, LANGUAGE_SETTING_KEY).then(saved => initialLanguage(saved, deviceLocales()), () => resolveDeviceLanguage(deviceLocales()));
    void Promise.all([
      hasPin().catch(() => true), biometricEnabled().catch(() => false), language,
      readSetting(db, 'appearance_mode').catch(() => null), readSetting(db, 'auto_lock_minutes').catch(() => '0'),
    ]).then(([exists, biometric, locale, appearance, delay]) => {
      if (!current) return;
      useLanguage.getState().select(locale);
      useSession.setState({ pinConfigured: exists, locked: exists, delayMinutes: autoLockDelay(delay) });
      if (appearance === 'light' || appearance === 'dark') setAppearanceMode(appearance);
      setBiometricReady(biometric);
      setInitialized(true);
    });
    return () => { current = false; };
  }, [db]);

  useEffect(() => {
    if (!initialized) return;
    // Reconcile on cold startup, after a time-zone change, or after a trip to Android
    // settings long enough to change reminder permissions. Edits and restores sync directly.
    let lastSync = 0;
    let timeZoneOffset = new Date().getTimezoneOffset();
    let pendingSync: number | undefined;
    const queueReminderSync = () => {
      if (pendingSync !== undefined) return;
      pendingSync = requestIdleCallback(() => {
        pendingSync = undefined;
        if (AppState.currentState !== 'active') return;
        lastSync = Date.now();
        timeZoneOffset = new Date().getTimezoneOffset();
        void syncTaskReminders(db).catch(() => { lastSync = 0; });
      }, { timeout: 1500 });
    };
    queueReminderSync();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        if (!isExternalActivityInProgress() && backgroundedAt.current === null) {
          const now = Date.now();
          backgroundedAt.current = { wallTime: now, monotonicTime: performance.now() };
          sessionEpoch.current += 1;
          const session = useSession.getState();
          if (session.locked) setUpgrade(false);
          if (session.pinConfigured && session.delayMinutes === 0) session.lock();
        }
        return;
      }
      if (state !== 'active') return;
      const backgroundStarted = backgroundedAt.current;
      backgroundedAt.current = null;
      const session = useSession.getState();
      const now = Date.now();
      const elapsed = backgroundStarted ? Math.max(now - backgroundStarted.wallTime, performance.now() - backgroundStarted.monotonicTime) : 0;
      if (shouldAutoLockAfterBackground({ pinConfigured: session.pinConfigured, backgroundedAt: backgroundStarted ? now - elapsed : null, now, delayMinutes: session.delayMinutes })) session.lock();
      if (!useSession.getState().locked || lockVisibleRef.current) clearResumeShield();
      if (!lastSync || timeZoneOffset !== new Date().getTimezoneOffset() || (backgroundStarted !== null && now - lastSync >= 60_000)) queueReminderSync();
    });
    return () => { subscription.remove(); if (pendingSync !== undefined) cancelIdleCallback(pendingSync); };
  }, [db, initialized]);

  const authBusy = useRef(false);
  const unlockWithBiometrics = useCallback(async () => {
    if (authBusy.current || AppState.currentState !== 'active' || !useSession.getState().locked) return;
    authBusy.current = true;
    const epoch = sessionEpoch.current;
    try {
      if (await biometricEnabled() && await withExternalActivity(() => authenticateBiometric())) {
        const old = await legacyPin();
        if (epoch !== sessionEpoch.current) return;
        if (old) setUpgrade(true); else unlock();
      } else setError(t('enterPin'));
    } catch { setError(t('enterPin')); }
    finally { authBusy.current = false; }
  }, [unlock, t]);
  useEffect(() => {
    if (!locked || !lockVisible) return;
    let live = true;
    const ready = async () => {
      const [old, bio] = await Promise.all([legacyPin(), biometricEnabled()]);
      if (!live) return;
      setLegacy(old); setBiometricReady(bio);
      if (bio && !biometricOffered.current && AppState.currentState === 'active') {
        biometricOffered.current = true; await unlockWithBiometrics();
      }
    };
    void ready().catch(() => { if (live) { setLegacy(true); setError(t('enterPin')); } });
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void ready().catch(() => {}); });
    return () => { live = false; sub.remove(); };
  }, [locked, lockVisible, unlockWithBiometrics, t]);
  const submitPin = async (pin: string) => {
    if (authBusy.current) return;
    authBusy.current = true;
    try {
      const epoch = sessionEpoch.current;
      const result = await verifyPin(pin);
      if (epoch !== sessionEpoch.current) return;
      if (result.valid) {
        setError('');
        const old = await legacyPin();
        if (epoch !== sessionEpoch.current) return;
        if (old) setUpgrade(true); else unlock();
      } else setError(result.waitSeconds ? String(result.waitSeconds) + " " + msg('uiSecondsRemaining') : t('badPin'));
    } finally { authBusy.current = false; }
  };
  const palette = useMemo(() => paletteFor(appearanceMode, systemScheme === 'dark'), [appearanceMode, systemScheme]); const isDark = resolveAppearance(appearanceMode, systemScheme === 'dark') === 'dark';
  useEffect(() => {
    if (!initialized || Platform.OS !== 'android') return;
    const native = windowAppearance();
    if (!native) return;
    const configure = (session: Pick<ReturnType<typeof useSession.getState>, 'pinConfigured' | 'delayMinutes'>) => {
      void native.configure(!isDark, session.pinConfigured, session.delayMinutes, palette.background).catch(() => {});
    };
    configure(useSession.getState());
    return useSession.subscribe((next, previous) => {
      if (next.pinConfigured !== previous.pinConfigured || next.delayMinutes !== previous.delayMinutes) configure(next);
    });
  }, [initialized, isDark, palette.background]);
  const appearance = useMemo(() => ({ mode: appearanceMode, palette, setMode: (mode: AppearanceMode) => {
    setGlobalColorTokens(paletteFor(mode, systemScheme === 'dark'));
    setAppearanceMode(mode);
    void writeSetting(db, 'appearance_mode', mode);
  } }), [appearanceMode, db, palette, systemScheme]);
  useEffect(() => { setGlobalColorTokens(palette); }, [palette]);
  if (!initialized) return null;
  return <AppAppearanceContext.Provider value={appearance}>
    <StatusBar style={isDark ? 'light' : 'dark'} />
    <View style={{ flex: 1, backgroundColor: palette.background }} onLayout={locked ? undefined : hideSplash}>
      <View style={{ flex: 1, opacity: locked ? 0 : 1 }} pointerEvents={locked ? 'none' : 'auto'} importantForAccessibility={locked ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={locked}>
        <Stack screenOptions={{ headerShown: false, animation: 'fade_from_bottom', contentStyle: { backgroundColor: palette.background }, navigationBarColor: palette.navigation }} />
      </View>
    </View>
    {locked ? <Modal visible animationType="none" statusBarTranslucent navigationBarTranslucent onShow={() => { lockVisibleRef.current = true; setLockVisible(true); hideSplash(); clearResumeShield(); }} onRequestClose={() => {}}>
      <SafeAreaView style={{ flex: 1, backgroundColor: palette.background }}><ScrollView accessibilityViewIsModal style={{backgroundColor:palette.background}} contentContainerStyle={{flexGrow:1,alignItems:'center',justifyContent:'center',paddingHorizontal:24,paddingVertical:36}}>
      <View style={{ width: 78, height: 78, borderRadius: 26, backgroundColor: palette.accentSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 18 }}><LockKeyhole size={30} color={palette.accent} /></View>
      <Text accessibilityRole="header" style={{ fontFamily: 'serif', color: palette.ink, fontSize: 28 }}>{t('welcome')}</Text><Text style={{ color: palette.muted, fontSize: 14, marginTop: 8, marginBottom: 28 }}>{t('unlockHint')}</Text>
      {upgrade ? <NewPin onSave={async value => { await setPin(value); setUpgrade(false); setError(''); unlock(); }} /> : legacy !== null ? <PinPad legacy={legacy} onSubmit={submitPin} {...(biometricReady ? { biometric: unlockWithBiometrics } : {})} /> : null}
      {error ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ color: palette.red, marginTop: 14 }}>{error}</Text> : null}
    </ScrollView></SafeAreaView></Modal> : null}
  </AppAppearanceContext.Provider>;
}

export default function RootLayout() {
  return <GestureHandlerRootView style={{ flex: 1 }}><SafeAreaProvider><SQLiteProvider databaseName="lumi.db" onInit={migrateDatabase} useSuspense><AppGate /></SQLiteProvider></SafeAreaProvider></GestureHandlerRootView>;
}
