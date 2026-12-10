import { noun, format, currentMessage as msg, useTranslation, useLanguage } from '@/localization/useLanguage';
import { formatNumber } from '@/localization/format';
import type { Palette as AppPalette } from '@/services/appearance';
import { useCallback, useState } from 'react';
import { Text, View, StyleSheet } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { BookOpenText, CheckCircle2, Flame, Languages, PenLine, Star, Target } from 'lucide-react-native';
import { AppScreen, Card, useAppAppearance, usePaletteStyles } from '@/components/ui';
import { getStats, listEntries } from '@/database/repository';
import { addLocalDays, localDate, wordCount } from '@/utils/core';
import type { ReactNode } from 'react';
import { UsageActivity } from '@/components/UsageActivity';

export default function StatisticsScreen() {
  const t = useTranslation();
  const styles = usePaletteStyles(createStyles);
  const { palette } = useAppAppearance();
  const db = useSQLiteContext();
  const [stats, setStats] = useState({ entries: 0, words: 0, tasksDone: 0, tasksTotal: 0, wordsReviewedToday: 0, wordsLearned: 0, totalWords: 0, streak: 0, longest: 0, monthlyDays: [] as string[] });
  const [wordsWritten, setWordsWritten] = useState(0);
  const [monthDays, setMonthDays] = useState<string[]>([]);
  const refresh = useCallback(async () => {
    const [result, entries] = await Promise.all([getStats(db), listEntries(db)]);
    setStats(result); setWordsWritten(entries.reduce((sum, entry) => sum + wordCount(`${entry.title} ${entry.content}`), 0));
    const start = addLocalDays(localDate(), -29);
    const all = await db.getAllAsync<{ event_date: string }>(`SELECT event_date FROM activity_events WHERE event_date>=?
      UNION SELECT entry_date AS event_date FROM entries WHERE entry_date>=?
      UNION SELECT task_date AS event_date FROM tasks WHERE task_date>=?
      UNION SELECT reviewed_at AS event_date FROM vocabulary_reviews WHERE reviewed_at>=?`, start, start, start, start);
    setMonthDays(all.map((row) => row.event_date));
  }, [db]);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  const completion = stats.tasksTotal ? Math.round((stats.tasksDone / stats.tasksTotal) * 100) : 0;
  const activitySet = new Set(monthDays);
  const today = new Date(`${localDate()}T12:00:00`);
  const lastDays = Array.from({ length: 30 }, (_, index) => { const date = new Date(today); date.setDate(today.getDate() - (29 - index)); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; });

  return <AppScreen title={t('stats')} subtitle={format('activityTotals', stats.entries, stats.tasksTotal, stats.words)}>
    <View style={styles.streakRow}><Card style={styles.streakCard} color={palette.iconContainer}><Flame size={21} color={palette.accentForeground} /><Text style={styles.streakValue}>{stats.streak}</Text><Text style={styles.streakLabel}>{msg('uiDayStreak')}</Text></Card><Card style={styles.streakCard} color={palette.iconContainer}><Star size={20} color={palette.success} /><Text style={styles.streakValue}>{stats.longest}</Text><Text style={styles.streakLabel}>{msg('uiLongestStreak')}</Text></Card></View>
    <UsageActivity />
    <Text style={styles.heading}>{msg('uiJournalPages')}</Text><View style={styles.metrics}><Metric icon={<BookOpenText size={19} color={palette.accentForeground} />} value={stats.entries} label={msg('uiNote')} tint={palette.iconContainer} /><Metric icon={<PenLine size={19} color={palette.accentForeground} />} value={wordsWritten} label={msg('uiWordsWritten')} tint={palette.iconContainer} /></View>
    <Card style={styles.monthCard}><View style={styles.monthHead}><View style={{ flex: 1 }}><Text style={styles.cardTitle}>{msg('uiLast30Days')}</Text><Text style={styles.monthSub}>{t('contentActivity')}</Text></View><Text style={styles.monthSub}>{monthDays.length} {noun('days',monthDays.length)}</Text></View><View style={styles.activityGrid}>{lastDays.map((date) => <View key={date} style={[styles.activityCell, activitySet.has(date) ? styles.activityOn : null]} />)}</View><View style={styles.activityLegend}><Text style={styles.legendText}>{msg('uiNoActivity')}</Text>{[palette.iconContainer, palette.accent].map((color) => <View key={color} style={[styles.legendCell, { backgroundColor: color }]} />)}<Text style={styles.legendText}>{msg('uiActive')}</Text></View></Card>
    <Text style={styles.heading}>{msg('uiPlanning')}</Text><Card style={styles.metricWide}><View style={styles.metricIcon}><CheckCircle2 size={20} color={palette.success} /></View><View style={{ flex: 1 }}><Text style={styles.metricLabel}>{msg('uiCompletedTasksLabel')}</Text><Text style={styles.metricValue}>{stats.tasksDone} <Text style={styles.metricSmall}>/ {stats.tasksTotal}</Text></Text><View style={styles.track}><View style={[styles.fill, { width: `${completion}%`, backgroundColor: palette.success }]} /></View></View><Text style={styles.percent}>{completion}%</Text></Card>
    <Text style={styles.heading}>{msg('uiWordCollectionLabel')}</Text><View style={styles.metrics}><Metric icon={<Languages size={19} color={palette.accentForeground} />} value={stats.words} label={t('allWords')} tint={palette.iconContainer} /><Metric icon={<Target size={19} color={palette.success} />} value={stats.wordsLearned} label={t('learned')} tint={palette.iconContainer} /></View><Card style={styles.metricWide}><View style={[styles.metricIcon, { backgroundColor: palette.iconContainer }]}><Star size={19} color={palette.accentForeground} /></View><View style={{ flex: 1 }}><Text style={styles.metricLabel}>{msg('uiReviewedToday')}</Text><Text style={styles.metricValue}>{stats.wordsReviewedToday} <Text style={styles.metricSmall}>{msg('uiWords')}</Text></Text></View></Card>
    <Text style={styles.footer}>{msg('uiStatisticsUseDataSavedOnThisDevice')}</Text>
  </AppScreen>;
}

function Metric({ icon, value, label, tint }: { icon: ReactNode; value: number; label: string; tint: string }) {
  const metricLocale = useLanguage(state => state.language);
  const styles = usePaletteStyles(createStyles);

  return <Card style={styles.metricCard}><View style={[styles.metricIcon, { backgroundColor: tint }]}>{icon}</View><Text style={styles.metricValue}>{formatNumber(metricLocale, value)}</Text><Text style={styles.metricLabel}>{label}</Text></Card>;
}

const createStyles = (palette: AppPalette) => StyleSheet.create({ streakRow: { flexDirection: 'row', gap: 10 }, streakCard: { flex: 1, alignItems: 'center', paddingVertical: 16, borderWidth: 0 }, streakValue: { color: palette.ink, fontFamily: 'serif', fontSize: 27, fontWeight: '700', marginTop: 7 }, streakLabel: { color: palette.muted, fontSize: 10, marginTop: 2 }, heading: { color: palette.ink, fontFamily: 'serif', fontSize: 18, fontWeight: '700', marginTop: 22, marginBottom: 10 }, metrics: { flexDirection: 'row', gap: 10 }, metricCard: { flex: 1, padding: 13 }, metricIcon: { width: 37, height: 37, borderRadius: 13, alignItems: 'center', justifyContent: 'center' }, metricValue: { color: palette.ink, fontFamily: 'serif', fontSize: 23, fontWeight: '700', marginTop: 10 }, metricLabel: { color: palette.muted, fontSize: 11, marginTop: 3 }, monthCard: { padding: 15 }, monthHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 13 }, cardTitle: { color: palette.ink, fontWeight: '700', fontSize: 13 }, monthSub: { color: palette.muted, fontSize: 10 }, activityGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 }, activityCell: { width: '8.2%', aspectRatio: 1, borderRadius: 4, backgroundColor: palette.iconContainer }, activityOn: { backgroundColor: palette.accent }, activityLegend: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 5, marginTop: 11 }, legendText: { color: palette.muted, fontSize: 9 }, legendCell: { width: 10, height: 10, borderRadius: 3 }, metricWide: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }, metricSmall: { color: palette.muted, fontFamily: undefined, fontSize: 13, fontWeight: '400' }, track: { height: 5, backgroundColor: palette.divider, borderRadius: 4, overflow: 'hidden', marginTop: 9 }, fill: { height: '100%', borderRadius: 4 }, percent: { color: palette.green, fontSize: 12, fontWeight: '700' }, footer: { color: palette.secondaryText, fontSize: 10, textAlign: 'center', marginTop: 20, marginBottom: 14 }
});
