import { currentMessage as msg, useTranslation } from '@/localization/useLanguage';
import type { Palette as AppPalette } from '@/services/appearance';
import { Text, View, StyleSheet, TouchableOpacity } from 'react-native';
import { router } from 'expo-router';
import { BarChart3, CalendarDays, CircleHelp, Search, Settings2 } from 'lucide-react-native';
import { AppScreen, Card, useAppAppearance, usePaletteStyles } from '@/components/ui';



export default function MoreScreen() {
  const links = [
  { title: msg('calendar'), subtitle: msg('uiJournalEntriesAndTasks'), icon: CalendarDays, route: '/calendar' },
  { title: msg('stats'), subtitle: msg('uiWritingHabitsAndLearningProgress'), icon: BarChart3, route: '/statistics' },
  { title: msg('uiSearchLibrary'), subtitle: msg('uiNotebooksAndSavedContent'), icon: Search, route: '/search' },
  { title: msg('settings'), subtitle: msg('uiPrivacyBackupsAndThemes'), icon: Settings2, route: '/settings' }
] as const;
  const t = useTranslation();
  const styles = usePaletteStyles(createStyles);
  const { palette } = useAppAppearance();
  return <AppScreen title={t('privateSpace')} subtitle={msg('uiLumiLocalLibrary')}>
    <Text style={styles.section}>{t('tools')}</Text>
    {links.map((link) => { const Icon = link.icon; return <TouchableOpacity key={link.route} onPress={() => router.push(link.route as never)} style={styles.link}><View style={[styles.linkIcon, { backgroundColor: palette.iconContainer }]}><Icon size={19} color={palette.accent} /></View><View style={{ flex: 1 }}><Text style={styles.linkTitle}>{link.title}</Text><Text style={styles.linkSubtitle}>{link.subtitle}</Text></View><Text style={styles.arrow}>›</Text></TouchableOpacity>; })}
    <Card style={styles.about}><View style={styles.aboutHead}><CircleHelp size={17} color={palette.muted} /><Text style={styles.aboutTitle}>{t('about')}</Text></View><Text style={styles.aboutText}>{msg('uiLumi100YourContentIs')}</Text></Card>
  </AppScreen>;
}

const createStyles = (palette: AppPalette) => StyleSheet.create({ section: { color: palette.ink, fontFamily: 'serif', fontSize: 18, fontWeight: '700', marginTop: 24, marginBottom: 9 }, link: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: palette.border }, linkIcon: { width: 41, height: 41, borderRadius: 14, alignItems: 'center', justifyContent: 'center' }, linkTitle: { color: palette.ink, fontSize: 14, fontWeight: '700' }, linkSubtitle: { color: palette.muted, fontSize: 10, marginTop: 4 }, arrow: { color: palette.secondaryText, fontSize: 26, paddingHorizontal: 5 }, about: { marginTop: 25, padding: 15 }, aboutHead: { flexDirection: 'row', alignItems: 'center', gap: 7 }, aboutTitle: { color: palette.ink, fontSize: 13, fontWeight: '700' }, aboutText: { color: palette.muted, fontSize: 11, lineHeight: 17, marginTop: 8 }
});
