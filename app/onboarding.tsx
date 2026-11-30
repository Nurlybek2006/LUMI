import { coverTextColor } from '@/services/appearance';
import type { Palette as AppPalette } from '@/services/appearance';
import { useState } from 'react';
import { Text, View, Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Switch, TouchableOpacity } from 'react-native';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { BookHeart, Check, Fingerprint, LockKeyhole, ShieldCheck, Sparkles } from 'lucide-react-native';
import { AppScreen, Card, PrimaryButton, TextField, useAppAppearance, usePaletteStyles } from '@/components/ui';
import { themes, themeIds } from '@/themes/registry';
import type { ThemeId } from '@/types/models';
import { setBiometricEnabled, setPin } from '@/services/security';
import * as LocalAuthentication from 'expo-local-authentication';
import { writeSetting } from '@/database/settings';

export default function OnboardingScreen() {
  const styles = usePaletteStyles(createStyles);
  const { palette } = useAppAppearance();
  const db = useSQLiteContext();
  const [theme, setTheme] = useState<ThemeId>('classic');
  const [pin, setPinValue] = useState('');
  const [pinAgain, setPinAgain] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [biometrics, setBiometrics] = useState(false);
  const [saving, setSaving] = useState(false);

  const finish = async () => {
    if (pin && (pin.length < 4 || pin !== pinAgain)) { Alert.alert('PIN тексеріңіз', 'Екі өріске бірдей, кемінде төрт сан енгізіңіз.'); return; }
    if (biometrics && !pin) { Alert.alert('Алдымен PIN орнатыңыз', 'Биометрия PIN қорғанысымен бірге жұмыс істейді.'); return; }
    setSaving(true);
    try {
      if (biometrics) {
        const [hardware, enrolled] = await Promise.all([LocalAuthentication.hasHardwareAsync(), LocalAuthentication.isEnrolledAsync()]);
        if (!hardware || !enrolled) { Alert.alert('Биометрия қолжетімсіз', 'Құрылғыда саусақ ізі немесе бет тану бапталуы керек.'); return; }
      }
      if (pin) await setPin(pin);
      await setBiometricEnabled(Boolean(pin && biometrics));
      await writeSetting(db, 'default_theme', theme);
      await writeSetting(db, 'onboarding_complete', 'true');
      router.replace('/(tabs)');
    } catch (error) { Alert.alert('Сақтау қатесі', error instanceof Error ? error.message : 'Қайта көріңіз.'); }
    finally { setSaving(false); }
  };

  return <AppScreen scroll={false} contentStyle={{ paddingHorizontal: 0, paddingBottom: 0 }}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={styles.logo}><Text style={styles.logoText}>L</Text><Sparkles size={21} color={palette.accent} style={{ position: 'absolute', right: 9, top: 8 }} /></View>
        <Text style={styles.title}>LUMI</Text><Text style={styles.subtitle}>Жеке әлемің</Text>
        <View style={styles.benefits}>
          <Card style={styles.benefit}><BookHeart size={20} color={palette.accent} /><View style={{ flex: 1 }}><Text style={styles.benefitTitle}>Кітаптай күнделік</Text><Text style={styles.benefitText}>Жазба, жоспар мен сөздік бір шаңырақта.</Text></View></Card>
          <Card style={styles.benefit}><ShieldCheck size={20} color={palette.green} /><View style={{ flex: 1 }}><Text style={styles.benefitTitle}>Жеке кеңістік</Text><Text style={styles.benefitText}>Мазмұн құрылғыңызда сақталады. Интернет қажет емес.</Text></View></Card>
          <Card style={styles.benefit}><LockKeyhole size={20} color={palette.accent} /><View style={{ flex: 1 }}><Text style={styles.benefitTitle}>Өзіңіз басқарасыз</Text><Text style={styles.benefitText}>Қосымшаны өшірмес бұрын сақтық көшірме жасаңыз.</Text></View></Card>
        </View>
        <Text style={styles.section}>Алғашқы дәптер стилі</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingBottom: 4 }}>
          {themeIds.map((id) => { const item = themes[id]; return <TouchableOpacity key={id} onPress={() => setTheme(id)} style={[styles.theme, { backgroundColor: item.cover, borderColor: theme === id ? item.accent : 'transparent' }]}><Text style={{ color: coverTextColor(item.cover), fontFamily: 'serif', fontSize: 21 }}>{item.ornament}</Text><Text style={[styles.themeName, { color: coverTextColor(item.cover) }]}>{item.name}</Text>{theme === id ? <Check size={14} color={coverTextColor(item.cover)} style={styles.selected} /> : null}</TouchableOpacity>; })}
        </ScrollView>
        <TouchableOpacity onPress={() => { if (showPin) setBiometrics(false); setShowPin(!showPin); }} style={styles.pinToggle}><Fingerprint size={19} color={palette.accent} /><Text style={styles.pinToggleText}>{showPin ? 'PIN-ді қазір орнатпау' : 'Қосымша PIN орнату (қалауыңызша)'}</Text></TouchableOpacity>
        {showPin ? <View style={styles.pinFields}><TextField label="4–8 сандық PIN" value={pin} onChangeText={(v) => setPinValue(v.replace(/\D/gu, '').slice(0, 8))} secureTextEntry keyboardType="number-pad" /><TextField label="PIN-ді қайталау" value={pinAgain} onChangeText={(v) => setPinAgain(v.replace(/\D/gu, '').slice(0, 8))} secureTextEntry keyboardType="number-pad" /><View style={styles.biometricRow}><View style={{ flex: 1 }}><Text style={styles.biometricsTitle}>Биометриямен ашу</Text><Text style={styles.biometricsHint}>Құрылғы қолдаса, PIN орнына саусақ ізі не бет тану</Text></View><Switch value={biometrics} onValueChange={setBiometrics} trackColor={{ true: palette.accent }} /></View></View> : null}
        <PrimaryButton title={saving ? 'Дайындалып жатыр…' : 'LUMI-ді бастау'} onPress={() => void finish()} disabled={saving} style={{ marginTop: 22 }} />
        <Text style={styles.footer}>Сақтық көшірме баптаулардан қолжетімді</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  </AppScreen>;
}

const createStyles = (palette: AppPalette) => StyleSheet.create({ body: { padding: 24, paddingTop: 28, paddingBottom: 32 }, logo: { width: 72, height: 72, borderRadius: 24, backgroundColor: palette.iconContainer, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginBottom: 12 }, logoText: { fontFamily: 'serif', fontSize: 48, color: palette.accentForeground, lineHeight: 56 }, title: { fontFamily: 'serif', color: palette.ink, fontSize: 31, textAlign: 'center', letterSpacing: 5 }, subtitle: { color: palette.accent, textAlign: 'center', fontSize: 13, letterSpacing: 2, marginTop: 2 }, lead: { color: palette.muted, fontSize: 16, textAlign: 'center', marginTop: 18, marginBottom: 20 }, benefits: { gap: 9 }, benefit: { flexDirection: 'row', gap: 13, padding: 14 }, benefitTitle: { color: palette.ink, fontWeight: '700', fontSize: 14 }, benefitText: { color: palette.muted, fontSize: 12, marginTop: 3, lineHeight: 17 }, section: { color: palette.ink, fontFamily: 'serif', fontWeight: '700', marginTop: 24, marginBottom: 10, fontSize: 16 }, theme: { width: 114, height: 84, borderRadius: 13, padding: 12, borderWidth: 2, justifyContent: 'space-between' }, themeName: { color: palette.selectedText, fontSize: 12, fontWeight: '700' }, selected: { position: 'absolute', right: 8, top: 8 }, pinToggle: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 18, paddingVertical: 8 }, pinToggleText: { color: palette.accent, fontSize: 13, fontWeight: '700' }, pinFields: { gap: 12, marginTop: 8 }, biometricRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4, paddingVertical: 7 }, biometricsTitle: { color: palette.ink, fontWeight: '700', fontSize: 13 }, biometricsHint: { color: palette.muted, fontSize: 10, marginTop: 3, lineHeight: 15 }, footer: { color: palette.secondaryText, textAlign: 'center', fontSize: 11, marginTop: 14 }
});
