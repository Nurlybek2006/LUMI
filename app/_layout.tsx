import { currentMessage as msg, useLanguage, useTranslation } from '@/localization/useLanguage';
import { languages, type Language } from '@/localization/catalog';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, AppState, Modal, ScrollView, useColorScheme } from 'react-native';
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
import { isExternalActivityInProgress, withExternalActivity } from '@/services/externalActivity';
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
  const unlockSession = useSession((state) => state.unlock);
  const [initialized, setInitialized] = useState(false);
  const [checkingResume, setCheckingResume] = useState(false);
  const [lockVisible, setLockVisible] = useState(false);
  const [legacy, setLegacy] = useState<boolean|null>(null);
  const [upgrade, setUpgrade] = useState(false);
  const sessionEpoch = useRef(0);
  const biometricOffered = useRef(false);
  const handledResponse = useRef<string | null>(null);
  const unlock = useCallback(() => {
    biometricOffered.current = false;
    setLockVisible(false);
    setLegacy(null);
    setUpgrade(false);
    unlockSession();
  }, [unlockSession]);

  useEffect(() => {
    if (!initialized || locked || checkingResume) return;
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
  }, [db, initialized, locked, checkingResume, router]);
  const [error, setError] = useState('');
  const [biometricReady, setBiometricReady] = useState(false);
  const systemScheme = useColorScheme();
  const [appearanceMode, setAppearanceMode] = useState<AppearanceMode>('system');
  const backgroundedAt = useRef<number | null>(null);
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
      if (exists) useSession.getState().lock();
      setBiometricReady(biometric); setInitialized(true);
    }).catch(() => { useSession.getState().lock(); setInitialized(true); });
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        backgroundedAt.current = isExternalActivityInProgress() ? null : Date.now();
        if (backgroundedAt.current !== null) {
          sessionEpoch.current++;
          setCheckingResume(true);
          setUpgrade(false);
        }
        return;
      }
      if (state !== 'active') return;
      const backgroundStarted = backgroundedAt.current;
      backgroundedAt.current = null;
      if (backgroundStarted === null) return;
      const epoch = sessionEpoch.current;
      void (async () => {
        try {
          const configured = await hasPin();
          const delay = Number(await readSetting(db, 'auto_lock_minutes') ?? DEFAULT_AUTO_LOCK_MINUTES);
          if (epoch === sessionEpoch.current && shouldAutoLockAfterBackground({ pinConfigured: configured, backgroundedAt: backgroundStarted, now: Date.now(), delayMinutes: delay })) useSession.getState().lock();
        } catch { useSession.getState().lock(); }
        finally {
          if (AppState.currentState === 'active' && epoch === sessionEpoch.current) setCheckingResume(false);
        }
      })();
    });
    return () => subscription.remove();
  }, [db]);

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
  useEffect(() => { setGlobalColorTokens(palette); }, [palette]);
  if (!initialized) return <View style={{ flex: 1, backgroundColor: palette.background, alignItems: 'center', justifyContent: 'center' }}><Animated.View style={{ opacity: splashOpacity, transform: [{ scale: splashScale }], alignItems: 'center' }}><Text style={{ fontFamily: 'serif', color: palette.accent, fontSize: 44 }}>LUMI</Text><Text style={{ color: palette.muted, marginTop: 8 }}>{t('tagline')}</Text></Animated.View></View>;
  return <AppAppearanceContext.Provider value={{ mode: appearanceMode, palette, setMode: (mode) => { setGlobalColorTokens(paletteFor(mode, systemScheme === 'dark')); setAppearanceMode(mode); void writeSetting(db, 'appearance_mode', mode); } }}>
    <StatusBar style={isDark ? 'light' : 'dark'} />
    <Stack screenOptions={{ headerShown: false, animation: 'fade_from_bottom', contentStyle: { backgroundColor: palette.background } }} />
    {checkingResume && !locked ? <Modal visible onRequestClose={() => {}}><View style={{flex:1,backgroundColor:palette.background}} /></Modal> : null}
    {locked ? <Modal visible onShow={() => setLockVisible(true)} onRequestClose={() => {}}><ScrollView accessibilityViewIsModal style={{backgroundColor:palette.background}} contentContainerStyle={{flexGrow:1,alignItems:'center',justifyContent:'center',paddingHorizontal:24,paddingVertical:36}}>
      <View style={{ width: 78, height: 78, borderRadius: 26, backgroundColor: palette.accentSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 18 }}><LockKeyhole size={30} color={palette.accent} /></View>
      <Text accessibilityRole="header" style={{ fontFamily: 'serif', color: palette.ink, fontSize: 28 }}>{t('welcome')}</Text><Text style={{ color: palette.muted, fontSize: 14, marginTop: 8, marginBottom: 28 }}>{t('unlockHint')}</Text>
      {upgrade ? <NewPin onSave={async value => { await setPin(value); setUpgrade(false); setError(''); unlock(); }} /> : legacy !== null ? <PinPad legacy={legacy} onSubmit={submitPin} {...(biometricReady ? { biometric: unlockWithBiometrics } : {})} /> : null}
      {error ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ color: palette.red, marginTop: 14 }}>{error}</Text> : null}
    </ScrollView></Modal> : null}
  </AppAppearanceContext.Provider>;
}

export default function RootLayout() {
  return <GestureHandlerRootView style={{ flex: 1 }}><SafeAreaProvider><SQLiteProvider databaseName="lumi.db" onInit={migrateDatabase} useSuspense><AppGate /></SQLiteProvider></SafeAreaProvider></GestureHandlerRootView>;
}
