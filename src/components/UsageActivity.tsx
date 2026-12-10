import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TouchableOpacity, View, type LayoutChangeEvent } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { ChevronLeft, ChevronRight, Clock3 } from 'lucide-react-native';
import { Card, useAppAppearance, usePaletteStyles } from '@/components/ui';
import { darkPalette, type Palette } from '@/services/appearance';
import { format, useLanguage, useTranslation } from '@/localization/useLanguage';
import { readUsage, readUsageStartDate } from '@/database/appUsage';
import { flushUsageNow } from '@/services/usageTracking';
import { localDate } from '@/utils/core';
import { shiftMonth } from '@/utils/calendar';
import { daysInMonth, formatDuration, monthHeatmap, summarizeMonth, weekStartFor, type HeatCell, type HeatLevel } from '@/utils/usageCalendar';

// Warm brown ramp, lightest → darkest. In Dark mode the ramp brightens so strong days stand out.
const lightRamp = ['#EFE6DA', '#E3CBAA', '#C99A6B', '#9A6340', '#5A3420'] as const;
const darkRamp = ['#332E29', '#5B4433', '#8A6342', '#BD8B5D', '#EBC293'] as const;

function intlDate(locale: string, date: string, options: Intl.DateTimeFormatOptions): string {
  try { return new Intl.DateTimeFormat(locale, options).format(new Date(`${date}T12:00:00`)); } catch { return date; }
}

export function UsageActivity() {
  const t = useTranslation();
  const db = useSQLiteContext();
  const language = useLanguage(state => state.language);
  const { palette } = useAppAppearance();
  const styles = usePaletteStyles(createStyles);
  const ramp = palette === darkPalette ? darkRamp : lightRamp;
  const [month, setMonth] = useState(() => localDate().slice(0, 7));
  const [totals, setTotals] = useState<Record<string, number>>({});
  const [todayMs, setTodayMs] = useState(0);
  const [since, setSince] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  const request = useRef(0);
  const today = localDate();
  const currentMonth = today.slice(0, 7);

  const load = useCallback(async (monthKey: string) => {
    const ticket = ++request.current;
    await flushUsageNow().catch(() => undefined);
    const day = localDate();
    const [monthTotals, todayTotals, started] = await Promise.all([
      readUsage(db, `${monthKey}-01`, `${monthKey}-${String(daysInMonth(monthKey)).padStart(2, '0')}`),
      readUsage(db, day, day),
      readUsageStartDate(db)
    ]);
    if (ticket !== request.current) return;
    setTotals(monthTotals); setTodayMs(todayTotals[day] ?? 0); setSince(started);
  }, [db]);
  useFocusEffect(useCallback(() => { void load(month).catch(() => undefined); }, [load, month]));

  const weekStart = weekStartFor(language);
  const columns = useMemo(() => monthHeatmap(month, totals, today, weekStart), [month, totals, today, weekStart]);
  const summary = useMemo(() => summarizeMonth(month, totals, today, since), [month, totals, today, since]);
  const weekdays = useMemo(() => Array.from({ length: 7 }, (_, row) => {
    // 2023-01-01 was a Sunday; shift by the locale's first weekday.
    const date = `2023-01-${String(1 + ((row + weekStart) % 7)).padStart(2, '0')}`;
    return intlDate(language, date, { weekday: 'narrow' });
  }), [language, weekStart]);
  const earliestMonth = since ? since.slice(0, 7) : currentMonth;
  const canGoBack = month > earliestMonth || Object.keys(totals).some(date => date.slice(0, 7) < month);
  const canGoForward = month < currentMonth;
  const step = (delta: number) => { setSelected(null); setMonth(value => shiftMonth(value, delta)); };

  const labelWidth = 18; const gap = 5;
  const cell = width ? Math.max(18, Math.min(34, Math.floor((width - labelWidth - gap * columns.length) / Math.max(columns.length, 1)))) : 0;
  const selectedCell = selected ? columns.flat().find(item => item?.date === selected) ?? null : null;
  const monthTitle = intlDate(language, `${month}-01`, { month: 'long', year: 'numeric' });

  return <View>
    <Text style={styles.heading}>{t('appUsage')}</Text>
    <Card style={styles.card}>
      <View style={styles.summaryRow}>
        <Summary label={t('usageToday')} value={formatDuration(language, todayMs)} styles={styles} highlight />
        <Summary label={t('usageMonthTotal')} value={formatDuration(language, summary.total)} styles={styles} />
        <Summary label={t('usageAverage')} value={formatDuration(language, summary.average)} styles={styles} />
      </View>
      <View style={styles.monthNav}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('previousMonth')} disabled={!canGoBack} onPress={() => step(-1)} style={styles.navButton} hitSlop={6}><ChevronLeft size={18} color={canGoBack ? palette.ink : palette.disabledText} /></TouchableOpacity>
        <Text style={styles.monthTitle}>{monthTitle}</Text>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('nextMonth')} disabled={!canGoForward} onPress={() => step(1)} style={styles.navButton} hitSlop={6}><ChevronRight size={18} color={canGoForward ? palette.ink : palette.disabledText} /></TouchableOpacity>
      </View>
      <View onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)} style={styles.gridWrap}>
        {cell ? <View style={[styles.grid, { gap }]}>
          <View style={{ gap, width: labelWidth }}>{weekdays.map((label, row) => <Text key={row} style={[styles.weekday, { height: cell, lineHeight: cell }]}>{row % 2 === 0 ? label : ''}</Text>)}</View>
          {columns.map((column, index) => <View key={index} style={{ gap }}>{column.map((item, row) => <HeatSquare key={row} item={item} size={cell} ramp={ramp} selected={item?.date === selected} today={item?.date === today} palette={palette} onSelect={setSelected} language={language} />)}</View>)}
        </View> : null}
      </View>
      <View style={styles.legend}>
        <Text style={styles.legendText}>{t('usageLess')}</Text>
        {ramp.map(color => <View key={color} style={[styles.legendCell, { backgroundColor: color }]} />)}
        <Text style={styles.legendText}>{t('usageMore')}</Text>
      </View>
      {selectedCell ? <View style={styles.detail} accessibilityLiveRegion="polite">
        <Clock3 size={15} color={palette.accentForeground} />
        <Text style={styles.detailDate}>{intlDate(language, selectedCell.date, { day: 'numeric', month: 'long', weekday: 'short' })}</Text>
        <Text style={styles.detailValue}>{selectedCell.future ? t('usageFuture') : selectedCell.ms > 0 ? formatDuration(language, selectedCell.ms) : t('usageNoData')}</Text>
      </View> : null}
      <Text style={styles.hint}>{since ? format('usageSince', intlDate(language, since, { day: 'numeric', month: 'long', year: 'numeric' })) + ' · ' : ''}{t('usageHint')}</Text>
    </Card>
  </View>;
}

function Summary({ label, value, styles, highlight = false }: { label: string; value: string; styles: ReturnType<typeof createStyles>; highlight?: boolean }) {
  return <View style={[styles.summary, highlight ? styles.summaryHighlight : null]}><Text style={styles.summaryValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text><Text style={styles.summaryLabel} numberOfLines={2}>{label}</Text></View>;
}

const HeatSquare = memo(function HeatSquare({ item, size, ramp, selected, today, palette, onSelect, language }: { item: HeatCell; size: number; ramp: readonly string[]; selected: boolean; today: boolean; palette: Palette; onSelect: (date: string) => void; language: string }) {
  if (!item) return <View style={{ width: size, height: size }} />;
  const level: HeatLevel = item.level;
  const label = `${item.date}: ${item.future ? '' : formatDuration(language, item.ms)}`;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }} onPress={() => onSelect(item.date)} hitSlop={2}
    style={{ width: size, height: size, borderRadius: Math.max(4, size / 5), backgroundColor: item.future ? 'transparent' : ramp[level],
      borderWidth: item.future || selected || today ? 1.5 : 0, borderStyle: item.future ? 'dashed' : 'solid',
      borderColor: selected ? palette.ink : today ? palette.accent : palette.line }} />;
});

const createStyles = (palette: Palette) => StyleSheet.create({
  heading: { color: palette.ink, fontFamily: 'serif', fontSize: 18, fontWeight: '700', marginTop: 22, marginBottom: 10 },
  card: { padding: 15 },
  summaryRow: { flexDirection: 'row', gap: 8 },
  summary: { flex: 1, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 9, backgroundColor: palette.iconContainer },
  summaryHighlight: { backgroundColor: palette.accentSoft, borderWidth: 1, borderColor: palette.accent },
  summaryValue: { color: palette.ink, fontFamily: 'serif', fontSize: 16, fontWeight: '700' },
  summaryLabel: { color: palette.muted, fontSize: 10, marginTop: 3 },
  monthNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14, marginBottom: 8 },
  navButton: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.iconContainer },
  monthTitle: { color: palette.ink, fontWeight: '700', fontSize: 14, textTransform: 'capitalize' },
  gridWrap: { width: '100%', alignItems: 'center' },
  grid: { flexDirection: 'row' },
  weekday: { color: palette.muted, fontSize: 10, textAlign: 'center' },
  legend: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 5, marginTop: 12 },
  legendText: { color: palette.muted, fontSize: 10 },
  legendCell: { width: 12, height: 12, borderRadius: 3 },
  detail: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 13, backgroundColor: palette.accentSoft },
  detailDate: { color: palette.ink, fontSize: 13, flex: 1, textTransform: 'capitalize' },
  detailValue: { color: palette.accentForeground, fontSize: 13, fontWeight: '700' },
  hint: { color: palette.secondaryText, fontSize: 10, marginTop: 12, lineHeight: 14 }
});
