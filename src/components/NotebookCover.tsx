import { memo } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { Book, CalendarDays, Code2, Heart, Languages, Lightbulb, Moon, Snowflake, Star, Sun, Target } from 'lucide-react-native';
import { useLanguage, useTranslation } from '@/localization/useLanguage';
import { formatNumber } from '@/localization/format';
import type { NotebookType } from '@/types/models';
import { coverColors, notebookCoverInk, type CoverIcon, type NotebookCover as Cover } from '@/utils/notebookCover';

export const notebookTypeLabels = { general: 'coverGeneral', journal: 'coverJournal', vocabulary: 'coverVocabulary', planner: 'coverPlanner' } as const;
export const bookshelfCoverSize = { width: 118, height: 172 };
const icons = { snowflake: Snowflake, moon: Moon, sun: Sun, star: Star, lightbulb: Lightbulb, code: Code2, book: Book, calendar: CalendarDays, languages: Languages, heart: Heart, target: Target };
const cloth = require('../../assets/images/notebook-weave.png');

export function NotebookCoverIcon({ icon, color, size }: { icon: CoverIcon; color: string; size: number }) {
  if (icon === 'none') return null;
  if (icon === 'dot') return <View style={{ width: size * 0.32, height: size * 0.32, borderRadius: size, backgroundColor: color }} />;
  const Glyph = icons[icon];
  return <Glyph size={size} color={color} strokeWidth={1.55} />;
}

/** One composition for the editor and the shelf, scaled from the same physical proportions. */
export const NotebookCover = memo(function NotebookCover({ cover, title, type, count, width = bookshelfCoverSize.width }: {
  cover: Cover; title: string; type: NotebookType; count: number; width?: number;
}) {
  const t = useTranslation();
  const locale = useLanguage(state => state.language);
  const scale = width / bookshelfCoverSize.width;
  const backgroundColor = coverColors[cover.color];
  const color = notebookCoverInk(backgroundColor);
  const radius = 8 * scale;
  const binding = 11 * scale;
  const typeLabel = t(notebookTypeLabels[type]);
  const pagesLabel = `${t('coverPages')} · ${formatNumber(locale, count)}`;
  return <View style={[styles.shadow, { width, height: bookshelfCoverSize.height * scale, borderRadius: radius, backgroundColor }]} accessible accessibilityLabel={[title, typeLabel, pagesLabel].filter(Boolean).join(', ')}>
    <View style={[styles.cover, { borderRadius: radius, borderTopLeftRadius: radius * 0.62, borderBottomLeftRadius: radius * 0.62, backgroundColor }]}>
      <Image source={cloth} resizeMode="repeat" fadeDuration={0} accessible={false} style={styles.texture} />
      <View style={[styles.topEdge, { height: 2 * scale }]} />
      <View style={[styles.spine, { width: binding }]}><View style={[styles.ridge, { width: 2.6 * scale }]} /><View style={styles.spineEdge} /></View>
      <View style={[styles.frameShade, { top: 5 * scale, right: 5 * scale, bottom: 5 * scale, left: binding + 4 * scale, borderRadius: 4 * scale }]} />
      <View style={[styles.frameLight, { top: 6 * scale, right: 4 * scale, bottom: 4 * scale, left: binding + 5 * scale, borderRadius: 4 * scale }]} />
      <View style={[styles.composition, { left: binding + 10 * scale, right: 9 * scale }]}>
        <View style={styles.mark}><NotebookCoverIcon icon={cover.icon} color={color} size={22 * scale} /></View>
        <View style={styles.titleZone}>
          <Text numberOfLines={2} maxFontSizeMultiplier={1.15} style={[styles.title, { color, fontSize: 14 * scale, lineHeight: 17 * scale }]}>{title}</Text>
        </View>
        <View style={styles.metadata}>
          <Text numberOfLines={2} maxFontSizeMultiplier={1.08} style={[styles.type, { color, fontSize: 9.3 * scale, lineHeight: 11 * scale }]}>{typeLabel}</Text>
          <Text numberOfLines={1} maxFontSizeMultiplier={1.08} style={[styles.pages, { color, fontSize: 9.8 * scale, lineHeight: 12 * scale }]}>{pagesLabel}</Text>
        </View>
      </View>
    </View>
  </View>;
}, (previous, next) => previous.cover.color === next.cover.color && previous.cover.icon === next.cover.icon &&
  previous.title === next.title && previous.type === next.type && previous.count === next.count && previous.width === next.width);

const styles = StyleSheet.create({
  shadow: { elevation: 4, shadowColor: '#262021', shadowOpacity: 0.24, shadowRadius: 9, shadowOffset: { width: 2, height: 5 } },
  cover: { flex: 1, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: '#00000032' },
  texture: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  topEdge: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: '#FFFFFF23' },
  spine: { position: 'absolute', top: 0, bottom: 0, left: 0, backgroundColor: '#00000019' },
  ridge: { position: 'absolute', top: 0, bottom: 0, left: 1, backgroundColor: '#FFFFFF2A' },
  spineEdge: { position: 'absolute', top: 0, bottom: 0, right: 0, width: 2, backgroundColor: '#00000037', borderRightWidth: 1, borderRightColor: '#FFFFFF26' },
  frameShade: { position: 'absolute', borderWidth: 1, borderColor: '#00000040' },
  frameLight: { position: 'absolute', borderWidth: 1, borderColor: '#FFFFFF36' },
  composition: { position: 'absolute', top: '8%', bottom: '8%' },
  mark: { position: 'absolute', top: '5%', height: '25%', width: '100%', alignItems: 'center', justifyContent: 'center' },
  titleZone: { position: 'absolute', top: '32%', height: '34%', width: '100%', justifyContent: 'center' },
  title: { fontFamily: 'serif', fontWeight: '700', textAlign: 'center', includeFontPadding: false },
  metadata: { position: 'absolute', bottom: '4%', height: '27%', width: '100%', justifyContent: 'flex-end', gap: 3 },
  type: { fontWeight: '600', textAlign: 'center', includeFontPadding: false },
  pages: { fontWeight: '600', textAlign: 'center', includeFontPadding: false },
});
