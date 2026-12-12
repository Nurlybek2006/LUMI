import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { AppScreen, useAppAppearance } from '@/components/ui';
import { GameIcon } from '@/components/GameDetails';
import { useTranslation } from '@/localization/useLanguage';
import { games } from '@/utils/gameRegistry';

export default function GamesHub() {
  const t = useTranslation();
  return <AppScreen title={t('games')}>
    <View style={styles.grid}>
      {Array.from({ length: Math.ceil(games.length / 2) }, (_, index) => {
        const row = games.slice(index * 2, index * 2 + 2);
        return <View key={row[0]!.id} style={styles.row}>
          {row.map((game) => <GameCard key={game.id} game={game} />)}
          {row.length === 1 && <View style={styles.spacer} />}
        </View>;
      })}
    </View>
  </AppScreen>;
}

function GameCard({ game }: { game: (typeof games)[number] }) {
  const t = useTranslation();
  const { palette } = useAppAppearance();
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 345 || fontScale > 1.15;
  return <Pressable accessibilityRole="button" accessibilityLabel={t(game.title)} accessibilityHint={t(game.description)}
    onPress={() => router.push(game.route)}
    style={({ pressed }) => [styles.card, {
      padding: compact ? 10 : 14, borderColor: palette.border,
      backgroundColor: pressed || game.id === 'voice' ? palette.accentSurface : palette.paper,
    }]}>
    <View style={[styles.icon, { backgroundColor: game.id === 'voice' ? palette.paper : palette.iconContainer }]}>
      <GameIcon game={game.id} size={compact ? 26 : 30} color={palette.accent} />
    </View>
    <Text style={[styles.title, { color: palette.ink, fontSize: compact ? 13 : 15 }]} numberOfLines={3}>{t(game.title)}</Text>
    {!compact && <Text style={[styles.description, { color: palette.muted }]} numberOfLines={2}>{t(game.description)}</Text>}
  </Pressable>;
}

const styles = StyleSheet.create({
  grid: { gap: 10 },
  row: { flexDirection: 'row', gap: 10 },
  spacer: { flex: 1 },
  card: { flex: 1, aspectRatio: 1, borderRadius: 18, borderWidth: 1, gap: 5, overflow: 'hidden', justifyContent: 'center' },
  icon: { width: 43, height: 43, borderRadius: 13, alignItems: 'center', justifyContent: 'center', marginBottom: 3 },
  title: { fontFamily: 'serif', fontWeight: '700' },
  description: { fontSize: 11, lineHeight: 14 },
});
