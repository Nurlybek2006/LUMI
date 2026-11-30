import { currentMessage as msg, useLanguage, useTranslation } from '@/localization/useLanguage';
import { languages, type Language } from '@/localization/catalog';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, AppState, Modal, useColorScheme } from 'react-native';
import * as Notifications from 'expo-notifications';
import { getTask } from '@/database/repository';
import { syncTaskReminders } from '@/services/notifications';
import { Stack, useRouter } from 'expo-router';
import { SQLiteProvider, useSQLiteContext } from 'expo-sqlite';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import { migrateDatabase } from '@/database/migrations';
import { readSetting, writeSetting } from '@/database/settings';
import { isExternalActivityActive, withExternalActivity } from '@/services/externalActivity';
import { DEFAULT_AUTO_LOCK_MINUTES, shouldAutoLockAfterBackground } from '@/services/lockPolicy';
import { legacyPin, setPin, authenticateBiometric, biometricEnabled, hasPin, verifyPin } from '@/services/security';
import { PinPad, NewPin } from '@/components/PinPad';
import { useSession } from '@/store/session';
import { AppAppearanceContext, setGlobalColorTokens, ThemedText as Text, ThemedView as View } from '@/components/ui';
import { paletteFor, resolveAppearance, type AppearanceMode } from '@/services/appearance';
import { LockKeyhole } from 'lucide-react-native';

function AppGate() {
  const t = useTranslation();
  const db = useSQLiteContext();
  const router = useRouter();
  useEffect(() => {
    void readSetting(db,'ui_language').then(value => { if (value && Object.hasOwn(languages,value)) useLanguage.getState().select(value as Language); });
    const sync = () => { void syncTaskReminders(db).catch(() => {}); };
    sync();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') sync(); });
    return () => sub.remove();
  }, [db]);
  const locked = useSession((state) => state.locked);
  const unlock = useSession((state) => state.unlock);
  const [initialized, setInitialized] = useState(false);

  useEffect(() => {
    if (!initialized || locked) return;
    let live = true;
    const open = async (response: Notifications.NotificationResponse | null) => {
      const taskId = response?.notification.request.content.data?.taskId;
      if (typeof taskId !== 'string') return;
      const task = await getTask(db, taskId);
      if (!live || useSession.getState().locked) return;
      Notifications.clearLastNotificationResponse();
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
  const backgroundedAt = useRef<number | null>(null);
  const checkingLock = useRef(false);
  const [splashOpacity] = useState(() => new Animated.Value(0));
  const [splashScale] = useState(() => new Animated.Value(0.96));
  useEffect(() => {
    void readSetting(db, 'appearance_mode').then((value) => { if (value === 'light' || value === 'dark' || value === 'system') { setGlobalColorTokens(paletteFor(value, systemScheme === 'dark')); setAppearanceMode(value); } });
  }, [db, systemScheme]);

  useEffect(() => {
    if (initialized) return;
    const animation = Animated.parallel([
      Animated.timing(splashOpacity, { toValue: 1, duration: 360, useNativeDriver: true }),
      Animated.spring(splashScale, { toValue: 1, damping: 18, stiffness: 170, useNativeDriver: true })
    ]);
    animation.start();
    return () => animation.stop();
  }, [initialized, splashOpacity, splashScale]);

  useEffect(() => {
    void Promise.all([hasPin(), biometricEnabled()]).then(([exists, biometric]) => {
      setBiometricReady(biometric); setInitialized(true);
      if (exists) useSession.getState().lock();
    });
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        backgroundedAt.current = isExternalActivityActive() ? null : Date.now();
        return;
      }
      if (state !== 'active') return;
      const backgroundStarted = backgroundedAt.current;
      backgroundedAt.current = null;
      if (backgroundStarted === null || isExternalActivityActive() || checkingLock.current) return;
      checkingLock.current = true;
      void (async () => {
        try {
          const configured = await hasPin();
          const delay = Number(await readSetting(db, 'auto_lock_minutes') ?? DEFAULT_AUTO_LOCK_MINUTES);
          if (shouldAutoLockAfterBackground({ pinConfigured: configured, backgroundedAt: backgroundStarted, now: Date.now(), delayMinutes: delay, externalActivity: isExternalActivityActive() })) useSession.getState().lock();
        } finally {
          checkingLock.current = false;
        }
      })();
    });
    return () => subscription.remove();
  }, [db]);

  const [legacy, setLegacy] = useState(false);
  const [upgrade, setUpgrade] = useState(false);
  const authBusy = useRef(false);
  const unlockWithBiometrics = useCallback(async () => {
    if (authBusy.current || AppState.currentState !== 'active' || !useSession.getState().locked) return;
    authBusy.current = true;
    try {
      if (await biometricEnabled() && await withExternalActivity(() => authenticateBiometric())) {
        if (await legacyPin()) setUpgrade(true); else unlock();
      } else setError(t('enterPin'));
    } catch { setError(t('enterPin')); }
    finally { authBusy.current = false; }
  }, [unlock, t]);
  useEffect(() => {
    if (!locked) return;
    let live = true, offered = false;
    const ready = async () => {
      const [old, bio] = await Promise.all([legacyPin(), biometricEnabled()]);
      if (!live) return;
      setLegacy(old); setBiometricReady(bio);
      if (bio && !offered && AppState.currentState === 'active') {
        offered = true; await unlockWithBiometrics();
      }
    };
    void ready().catch(() => setError(t('enterPin')));
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void ready().catch(() => {}); });
    return () => { live = false; sub.remove(); };
  }, [locked, unlockWithBiometrics, t]);
  const submitPin = async (pin: string) => {
    if (authBusy.current) return;
    authBusy.current = true;
    try {
      const result = await verifyPin(pin);
      if (result.valid) {
        setError('');
        if (await legacyPin()) setUpgrade(true); else unlock();
      } else setError(result.waitSeconds ? String(result.waitSeconds) + " " + msg('uiSecondsRemaining') : t('badPin'));
    } finally { authBusy.current = false; }
  };
  const palette = useMemo(() => paletteFor(appearanceMode, systemScheme === 'dark'), [appearanceMode, systemScheme]); const isDark = resolveAppearance(appearanceMode, systemScheme === 'dark') === 'dark';
  useEffect(() => { setGlobalColorTokens(palette); }, [palette]);
  if (!initialized) return <View style={{ flex: 1, backgroundColor: palette.background, alignItems: 'center', justifyContent: 'center' }}><Animated.View style={{ opacity: splashOpacity, transform: [{ scale: splashScale }], alignItems: 'center' }}><Text style={{ fontFamily: 'serif', color: palette.accent, fontSize: 44 }}>LUMI</Text><Text style={{ color: palette.muted, marginTop: 8 }}>{t('tagline')}</Text></Animated.View></View>;
  return <AppAppearanceContext.Provider value={{ mode: appearanceMode, palette, setMode: (mode) => { setGlobalColorTokens(paletteFor(mode, systemScheme === 'dark')); setAppearanceMode(mode); void writeSetting(db, 'appearance_mode', mode); } }}>
    <StatusBar style={isDark ? 'light' : 'dark'} />
    <Stack screenOptions={{ headerShown: false, animation: 'fade_from_bottom', contentStyle: { backgroundColor: palette.background } }} />
    {locked ? <Modal visible onRequestClose={() => {}}><View accessibilityViewIsModal style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 100, elevation: 100, backgroundColor: palette.background, alignItems: 'center', justifyContent: 'center', padding: 28 }}>
      <View style={{ width: 78, height: 78, borderRadius: 26, backgroundColor: palette.accentSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 18 }}><LockKeyhole size={30} color={palette.accent} /></View>
      <Text style={{ fontFamily: 'serif', color: palette.ink, fontSize: 28 }}>{t('welcome')}</Text><Text style={{ color: palette.muted, fontSize: 14, marginTop: 8, marginBottom: 28 }}>{t('unlockHint')}</Text>
      {upgrade ? <NewPin onSave={async value => { await setPin(value); setUpgrade(false); setError(''); unlock(); }} /> : <PinPad legacy={legacy} onSubmit={submitPin} {...(biometricReady ? { biometric: unlockWithBiometrics } : {})} />}
      {error ? <Text style={{ color: palette.red, marginTop: 14 }}>{error}</Text> : null}
    </View></Modal> : null}
  </AppAppearanceContext.Provider>;
}

export default function RootLayout() {
  return <GestureHandlerRootView style={{ flex: 1 }}><SafeAreaProvider><SQLiteProvider databaseName="lumi.db" onInit={migrateDatabase} useSuspense><AppGate /></SQLiteProvider></SafeAreaProvider></GestureHandlerRootView>;
}
