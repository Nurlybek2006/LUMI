import { format, currentMessage as msg, useLanguage, useTranslation } from '@/localization/useLanguage';
import { languages, type Language } from '@/localization/catalog';
import { coverTextColor, type AppearanceMode, type Palette as AppPalette } from '@/services/appearance';
import { useCallback, useState } from 'react';
import { Text, View, Alert, ScrollView, StyleSheet, Switch, TouchableOpacity } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Notifications from 'expo-notifications';
import { Directory, Paths } from 'expo-file-system';
import { BellRing, BookOpen, Check, Fingerprint, Languages, LockKeyhole, Moon, Palette, ShieldCheck, Smartphone, Upload, Download } from 'lucide-react-native';
import { AppScreen, Card, PrimaryButton, useAppAppearance, usePaletteStyles } from '@/components/ui';
import { readSetting, writeSetting } from '@/database/settings';
import { themes, themeIds } from '@/themes/registry';
import type { ThemeId } from '@/types/models';
import { PinPad, NewPin } from '@/components/PinPad';
import { legacyPin, verifyPin, setPin, removePin, hasPin, setBiometricEnabled } from '@/services/security';
import { autoLockDelay, DEFAULT_AUTO_LOCK_MINUTES } from '@/services/lockPolicy';
import { useSession } from '@/store/session';
import { exportBackup, importBackup } from '@/services/backup';
import { scheduleDailyReminder, syncTaskReminders } from '@/services/notifications';
import type { ReactNode } from 'react';
import { LumiDialog } from '@/components/LumiModal';

export default function SettingsScreen() {
  const t = useTranslation();
  const styles = usePaletteStyles(createStyles);
  const db = useSQLiteContext();
  const { language, select } = useLanguage();
  const [languageOpen, setLanguageOpen] = useState(false);
  const appearance = useAppAppearance();
  const { palette } = appearance;
  const [pageAnimation, setPageAnimation] = useState('smooth');
  const [pinOn, setPinOn] = useState(false);
  const [biometrics, setBiometrics] = useState(false);
  const [autoLock, setAutoLock] = useState(String(DEFAULT_AUTO_LOCK_MINUTES));
  const [defaultTheme, setDefaultTheme] = useState<ThemeId>('warm');
  const [reducedMotion, setReducedMotion] = useState(false);
  const [reminder, setReminder] = useState(false);
  const [pinModal, setPinModal] = useState(false);
  const [isLegacy, setLegacy] = useState(false);
  const [changeAuth, setChangeAuth] = useState(false);
  const [storageSize, setStorageSize] = useState(0);
  const [working, setWorking] = useState(false);
  const [removePinConfirm, setRemovePinConfirm] = useState(false);

  const refresh = useCallback(async () => {
    const [pinConfigured, lockDelay, selectedTheme, motion, reminderOn, bioEnabled, animation] = await Promise.all([
      hasPin(), readSetting(db, 'auto_lock_minutes'), readSetting(db, 'default_theme'), readSetting(db, 'reduced_motion'), readSetting(db, 'local_reminder'), import('@/services/security').then((module) => module.biometricEnabled()), readSetting(db, 'page_animation')
    ]);
    setLegacy(await legacyPin());
    useSession.setState({ delayMinutes: autoLockDelay(lockDelay) });
    setPinOn(pinConfigured); setAutoLock(lockDelay ?? String(DEFAULT_AUTO_LOCK_MINUTES)); setDefaultTheme((selectedTheme as ThemeId) || 'warm'); setReducedMotion(motion === 'true'); setReminder(reminderOn === 'true'); setBiometrics(bioEnabled); setPageAnimation(animation ?? 'smooth');
    const mediaDir = new Directory(Paths.document, 'media'); setStorageSize(mediaDir.size ?? 0);
  }, [db]);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  const saveAutoLock = async (value: string) => {
    const previous = autoLock;
    setAutoLock(value);
    useSession.setState({ delayMinutes: autoLockDelay(value) });
    try { await writeSetting(db, 'auto_lock_minutes', value); }
    catch {
      setAutoLock(previous);
      useSession.setState({ delayMinutes: autoLockDelay(previous) });
      Alert.alert(t('uiSaveError'), t('uiPleaseTryAgain'));
    }
  };

  const savePin = async (pin: string) => {
    setWorking(true);
    try { await setPin(pin); setPinOn(true); setLegacy(false); setPinModal(false); useSession.getState().lock(); }
    catch (error) { Alert.alert(msg('uiCouldNotSetPin'), error instanceof Error ? error.message : msg('uiTryAgain')); }
    finally { setWorking(false); }
  };
  const togglePin = (value: boolean) => {
    if (value) setPinModal(true);
    else setRemovePinConfirm(true);
  };
  const toggleBiometric = async (value: boolean) => {
    if (!pinOn) { Alert.alert(msg('uiSetAPinFirst'), msg('uiBiometricsRequiresPinProtection')); return; }
    if (value) {
      const [hardware, enrolled] = await Promise.all([LocalAuthentication.hasHardwareAsync(), LocalAuthentication.isEnrolledAsync()]);
      if (!hardware || !enrolled) { Alert.alert(msg('uiBiometricsUnavailable'), msg('uiSetUpFingerprintOrFaceRecognitionOn')); return; }
    }
    await setBiometricEnabled(value); setBiometrics(value);
  };
  const toggleReminder = async (value: boolean) => {
    if (!value) {
      const id = await readSetting(db, 'reminder_id'); if (id) await Notifications.cancelScheduledNotificationAsync(id);
      await writeSetting(db, 'local_reminder', 'false'); setReminder(false); return;
    }
    try { const id = await scheduleDailyReminder(); await writeSetting(db, 'reminder_id', id); await writeSetting(db, 'local_reminder', 'true'); setReminder(true); }
    catch (error) { Alert.alert(msg('uiCouldNotEnableReminder'), error instanceof Error ? error.message : msg('uiCheckPermissions')); }
  };
  const backup = async () => {
    setWorking(true);
    try { await exportBackup(db); Alert.alert(msg('uiBackupReady'), msg('uiYourLumiArchiveIsReadyToShare')); }
    catch (error) { Alert.alert(msg('uiBackupFailed'), error instanceof Error ? error.message : msg('uiPleaseTryAgain')); }
    finally { setWorking(false); }
  };
  const askImport = async () => {
    setWorking(true);
    try {
      const result = await importBackup(db, (counts) => new Promise((resolve) => Alert.alert(msg('uiReplaceExistingData'), format('restoreWarning', counts.notebookCount, counts.entryCount), [{ text: msg('cancel'), style: 'cancel', onPress: () => resolve(false) }, { text: msg('uiReplace'), style: 'destructive', onPress: () => resolve(true) }])));
      if (result.cancelled) return;
      await refresh();
      await syncTaskReminders(db);
      Alert.alert(msg('uiRestoreComplete'), format('restoreResult', result.notebookCount, result.entryCount));
    } catch (error) { Alert.alert(msg('uiCouldNotReadBackup'), error instanceof Error ? error.message : msg('uiInvalidFileFormatOrDamagedBackup')); }
    finally { setWorking(false); }
  };

  return <AppScreen title={t('settings')}>
    <Text style={[styles.section, { color: appearance.palette.ink }]}>{t('security')}</Text>
    <Card style={styles.settingsCard}>
      <SettingRow icon={<LockKeyhole size={18} color={palette.accent} />} title={t('pinLock')} subtitle={pinOn ? msg('uiEnabledLocksWhenReturningFromBackground') : msg('uiSetAnOptionalFourDigitPin')}><Switch value={pinOn} onValueChange={togglePin} trackColor={{ true: palette.accent }} /></SettingRow>
      {pinOn && <PrimaryButton secondary title={t('changePin')} onPress={() => setChangeAuth(true)} />}
      <SettingRow icon={<Fingerprint size={18} color={palette.success} />} title={t('biometricUnlock')} subtitle={pinOn ? msg('uiUseFingerprintOrFaceRecognitionOnSupported') : msg('uiEnablePinLockFirst')}><Switch value={biometrics} disabled={!pinOn} onValueChange={(value) => void toggleBiometric(value)} trackColor={{ true: palette.accent }} /></SettingRow>
      <View style={[styles.settingLine, { borderBottomColor: appearance.palette.divider }]}><View style={styles.settingIcon}><Smartphone size={18} color={appearance.palette.icon} /></View><View style={{ flex: 1 }}><Text style={styles.settingTitle}>{t('autoLock')}</Text><Text style={styles.settingSub}>{msg('uiWhenReturningFromTheBackground')}</Text><View style={styles.optionRow}>{([['0', msg('uiImmediately')], ['1', msg('ui1Min')], ['5', msg('ui5Min')], ['15', msg('ui15Min')]] as const).map(([value, label]) => { const active = autoLock === value; return <TouchableOpacity key={value} onPress={() => void saveAutoLock(value)} style={[styles.option, active ? styles.optionActive : null, { backgroundColor: active ? appearance.palette.selectedBackground : appearance.palette.accentSurface }]}><Text style={[styles.optionText, { color: active ? appearance.palette.selectedText : appearance.palette.secondaryText }]}>{label}</Text></TouchableOpacity>; })}</View></View></View>
      <SettingRow icon={<Moon size={18} color={palette.accentForeground} />} title={t('motion')} subtitle={msg('uiGentlerPageAndScreenTransitions')}><Switch value={reducedMotion} onValueChange={(value) => { setReducedMotion(value); void writeSetting(db, 'reduced_motion', String(value)); }} trackColor={{ true: palette.accent }} /></SettingRow>
    </Card>
    <Card style={styles.privacyNote}><ShieldCheck size={17} color={palette.green} /><Text style={styles.privacyCopy}>{msg('uiThePinVerifierIsKeptInDevice')}</Text></Card>

    <Text style={[styles.section, { color: appearance.palette.ink }]}>{t('appearance')}</Text><Card style={styles.settingsCard}>
      <Text style={[styles.settingTitle, { color: appearance.palette.ink }]}>{t('appAppearance')}</Text><Text style={[styles.settingSub, { color: appearance.palette.muted }]}>{msg('uiEachNotebookKeepsItsOwnTheme')}</Text><View style={styles.optionRow}>{([['light', msg('light')], ['dark', msg('dark')], ['system', msg('system')]] as [AppearanceMode, string][]).map(([value, label]) => { const active = value === appearance.mode; return <TouchableOpacity key={value} onPress={() => appearance.setMode(value)} style={[styles.option, active ? styles.optionActive : null, { backgroundColor: active ? appearance.palette.selectedBackground : appearance.palette.accentSurface }]}><Text style={[styles.optionText, { color: active ? appearance.palette.selectedText : appearance.palette.secondaryText }]}>{label}</Text></TouchableOpacity>; })}</View>
      <View style={[styles.settingLine, { borderBottomColor: appearance.palette.divider }]}><View style={styles.settingIcon}><BookOpen size={18} color={appearance.palette.icon} /></View><View style={{ flex: 1 }}><Text style={styles.settingTitle}>{t('animation')}</Text><Text style={styles.settingSub}>{msg('uiChooseAPageTransition')}</Text><View style={styles.optionRow}>{([['realistic', msg('uiPageCurl')], ['smooth', msg('uiSmoothTurn')], ['slide', msg('uiSlide')], ['none', msg('uiOff')]] as const).map(([value, label]) => { const active = pageAnimation === value; return <TouchableOpacity key={value} onPress={() => { setPageAnimation(value); void writeSetting(db, 'page_animation', value); }} style={[styles.option, active ? styles.optionActive : null, { backgroundColor: active ? appearance.palette.selectedBackground : appearance.palette.accentSurface }]}><Text style={[styles.optionText, { color: active ? appearance.palette.selectedText : appearance.palette.secondaryText }]}>{label}</Text></TouchableOpacity>; })}</View><Text style={styles.settingSub}>{msg('uiPageCurlTakesASnapshotOfThe')}</Text></View></View>
      <View style={styles.settingLine}><View style={styles.settingIcon}><Palette size={18} color={palette.accent} /></View><View style={{ flex: 1 }}><Text style={styles.settingTitle}>{msg('uiNewNotebookTheme')}</Text><Text style={styles.settingSub}>{msg('uiYouCanChooseAThemeForEach')}</Text><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.themeList}>{themeIds.map((id) => <TouchableOpacity key={id} onPress={() => { setDefaultTheme(id); void writeSetting(db, 'default_theme', id); }} style={[styles.themeChoice, { backgroundColor: themes[id].cover, borderColor: defaultTheme === id ? themes[id].accent : 'transparent' }]}><Text style={[styles.themeChoiceName, { color: coverTextColor(themes[id].cover) }]}>{themes[id].name}</Text>{defaultTheme === id ? <Check size={14} color={coverTextColor(themes[id].cover)} /> : null}</TouchableOpacity>)}</ScrollView></View></View>
      <View style={styles.settingLine}><View style={styles.settingIcon}><Moon size={18} color={palette.accentForeground} /></View><View style={{ flex: 1 }}><Text style={styles.settingTitle}>{msg('uiReaderAppearance')}</Text><Text style={styles.settingSub}>{msg('uiChooseALightOrDarkThemeFor')}</Text></View></View>
      <View style={styles.settingLine}><View style={styles.settingIcon}><Languages size={18} color={palette.accentForeground} /></View><View style={{ flex: 1 }}><Text style={styles.settingTitle}>{t('language')}</Text><TouchableOpacity accessibilityRole="button" onPress={() => setLanguageOpen(true)} style={{minHeight:48,justifyContent:'center'}}><Text style={styles.settingSub}>{languages[language]} ▾</Text></TouchableOpacity><LumiDialog visible={languageOpen} title={t('language')} onClose={() => setLanguageOpen(false)}><ScrollView keyboardShouldPersistTaps="handled" style={{flexShrink:1}}><Text style={{color:palette.muted}}>{t('partialLanguage')}</Text>{(Object.entries(languages) as [Language,string][]).map(([code,name]) => <TouchableOpacity key={code} accessibilityRole="radio" accessibilityState={{checked:language===code}} onPress={async () => { await writeSetting(db,'ui_language',code); select(code); setLanguageOpen(false); }} style={{minHeight:48,justifyContent:'center'}}><Text style={{color:palette.ink}}>{name}{code===language?' ✓':''}</Text></TouchableOpacity>)}</ScrollView></LumiDialog></View></View>
    </Card>

    <Text style={styles.section}>{t('reminders')}</Text><Card style={styles.settingsCard}><SettingRow icon={<BellRing size={18} color={palette.accentForeground} />} title={t('daily')} subtitle={msg('uiDailyAt2030OnThisDevice')}><Switch value={reminder} onValueChange={(value) => void toggleReminder(value)} trackColor={{ true: palette.accent }} /></SettingRow></Card>

    <Text style={styles.section}>{t('backup')}</Text><Card style={styles.settingsCard}><Text style={styles.backupInfo}>{msg('uiNotebooksEntriesPlansWordsAndImagesAre')}</Text><PrimaryButton title={working ? msg('uiPreparing') : msg('uiExportBackup')} icon={<Download size={17} color={palette.selectedText} />} onPress={() => void backup()} disabled={working} /><PrimaryButton title={msg('uiRestoreFromArchive')} icon={<Upload size={17} color={palette.ink} />} secondary onPress={() => void askImport()} disabled={working} style={{ marginTop: 9 }} /><Text style={styles.backupWarn}>{msg('uiRestoringReplacesTheCurrentLibraryYouCan')}</Text></Card>

    <Text style={styles.section}>{msg('uiDeviceStorage')}</Text><Card style={styles.storage}><View style={styles.storageIcon}><BookOpen size={18} color={palette.accent} /></View><View style={{ flex: 1 }}><Text style={styles.settingTitle}>{msg('uiLumiMediaFiles')}</Text><Text style={styles.settingSub}>{storageSize > 0 ? format('megabytes', (storageSize / (1024 * 1024)).toFixed(1)) : msg('uiNoImagesYet')}</Text></View><TouchableOpacity onPress={() => void refresh()}><Text style={styles.refresh}>{msg('uiRefresh')}</Text></TouchableOpacity></Card>
    <Text style={styles.about}>{msg('uiLumi100OfflineJournalAnd')}</Text>

    {pinModal && <LumiDialog visible title={msg('uiSetAPersonalPin')} onClose={() => setPinModal(false)}><NewPin onSave={savePin} /></LumiDialog>}
    {(removePinConfirm || changeAuth) && <LumiDialog visible title={t('currentPin')} onClose={() => {setRemovePinConfirm(false);setChangeAuth(false);}}><PinPad legacy={isLegacy} onSubmit={async value => {
      const result = await verifyPin(value);
      if (!result.valid) { Alert.alert(msg('uiIncorrectPin'), result.waitSeconds ? String(result.waitSeconds)+" " + msg('uiSecondsRemaining') : msg('uiPleaseTryAgain')); return; }
      if (changeAuth) { setChangeAuth(false); setPinModal(true); }
      else { await removePin(); setRemovePinConfirm(false); setPinOn(false); setBiometrics(false); }
    }} /></LumiDialog>}

  </AppScreen>;
}

function SettingRow({ icon, title, subtitle, children }: { icon: ReactNode; title: string; subtitle: string; children: ReactNode }) {
  const styles = usePaletteStyles(createStyles);
  const { palette } = useAppAppearance();
  return <View style={[styles.settingLine, { borderBottomColor: palette.divider }]}><View style={[styles.settingIcon, { backgroundColor: palette.iconContainer }]}>{icon}</View><View style={{ flex: 1 }}><Text style={styles.settingTitle}>{title}</Text><Text style={styles.settingSub}>{subtitle}</Text></View>{children}</View>;
}

const createStyles = (palette: AppPalette) => StyleSheet.create({ section: { color: palette.ink, fontFamily: 'serif', fontSize: 18, fontWeight: '700', marginTop: 24, marginBottom: 10 }, settingsCard: { paddingHorizontal: 14, paddingVertical: 4 }, settingLine: { minHeight: 65, flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: palette.border }, settingIcon: { width: 36, height: 36, borderRadius: 13, backgroundColor: palette.iconContainer, alignItems: 'center', justifyContent: 'center' }, settingTitle: { color: palette.ink, fontSize: 13, fontWeight: '700' }, settingSub: { color: palette.muted, fontSize: 10, marginTop: 3, lineHeight: 15 }, optionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 9 }, option: { paddingHorizontal: 9, paddingVertical: 7, backgroundColor: palette.iconContainer, borderRadius: 9 }, optionActive: { backgroundColor: palette.selectedBackground }, optionText: { color: palette.muted, fontSize: 10, fontWeight: '600' }, optionTextActive: { color: palette.selectedText }, privacyNote: { flexDirection: 'row', alignItems: 'flex-start', gap: 9, marginTop: 10, padding: 12, backgroundColor: palette.iconContainer, borderColor: palette.border }, privacyCopy: { flex: 1, color: palette.secondaryText, fontSize: 10, lineHeight: 15 }, themeList: { gap: 6, paddingTop: 8, paddingBottom: 2 }, themeChoice: { minWidth: 79, borderRadius: 10, borderWidth: 2, paddingVertical: 7, paddingHorizontal: 8, gap: 5, alignItems: 'center' }, themeChoiceName: { color: palette.selectedText, fontSize: 9, fontWeight: '700' }, backupInfo: { color: palette.muted, fontSize: 11, lineHeight: 16, paddingVertical: 11 }, backupWarn: { color: palette.accentForeground, fontSize: 10, lineHeight: 15, marginTop: 9 }, storage: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 14 }, storageIcon: { width: 38, height: 38, borderRadius: 13, backgroundColor: palette.iconContainer, alignItems: 'center', justifyContent: 'center' }, refresh: { color: palette.accent, fontSize: 11, fontWeight: '700' }, about: { textAlign: 'center', color: palette.secondaryText, fontSize: 10, marginTop: 21, marginBottom: 12 }, pinHint: { color: palette.muted, fontSize: 11, lineHeight: 16 }
});
