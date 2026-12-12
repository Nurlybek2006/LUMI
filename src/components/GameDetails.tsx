import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { ChevronDown, Layers, Mic } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Card, useAppAppearance } from '@/components/ui';
import { listNotebooks } from '@/database/repository';
import { useTranslation } from '@/localization/useLanguage';
import type { MessageKey } from '@/localization/catalog';
import type { Notebook } from '@/types/models';
import { games, type GameId } from '@/utils/gameRegistry';

const icons = { voice: Mic, flashcards: Layers };

export function GameIcon({ game, color, size }: { game: GameId; color: string; size: number }) {
  const Icon = icons[game];
  return <Icon size={size} color={color} strokeWidth={1.7} />;
}

export function GameOverview({ game, instructions }: { game: GameId; instructions: MessageKey }) {
  const t = useTranslation();
  const { palette } = useAppAppearance();
  const info = games.find((entry) => entry.id === game)!;
  return <Card color={palette.accentSurface} style={styles.overview}>
    <View style={[styles.icon, { backgroundColor: palette.paper }]}><GameIcon game={game} color={palette.accent} size={29} /></View>
    <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>{t(info.title)}</Text>
    <Text style={[styles.body, { color: palette.muted }]}>{t(info.description)}</Text>
    <Text style={[styles.body, { color: palette.muted }]}>{t(instructions)}</Text>
  </Card>;
}

export function useGameNotebooks() {
  const db = useSQLiteContext();
  const [notebooks, setNotebooks] = useState<Notebook[]>();
  const [failed, setFailed] = useState(false);
  useFocusEffect(useCallback(() => {
    let current = true;
    void listNotebooks(db, 'vocabulary').then((rows) => {
      if (current) { setNotebooks(rows); setFailed(false); }
    }).catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [db]));
  return { notebooks, failed };
}

export function NotebookChoice({ notebooks, selected, onChange, allowAll = false }: {
  notebooks: readonly Notebook[]; selected: string | undefined; onChange: (id: string | undefined) => void; allowAll?: boolean;
}) {
  const t = useTranslation();
  const { palette } = useAppAppearance();
  const [expanded, setExpanded] = useState(false);
  const name = notebooks.find((item) => item.id === selected)?.title ?? t('gameAllNotebooks');
  const selectable = notebooks.length > 1 || (allowAll && notebooks.length > 0);
  return <View style={styles.fields}>
    <Text style={[styles.label, { color: palette.muted }]}>{t('voiceNotebook')}</Text>
    {selectable ? <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
      onPress={() => setExpanded((value) => !value)} style={[styles.choice, { borderColor: palette.border }]}>
      <Text style={[styles.choiceText, { color: palette.ink }]}>{name}</Text><ChevronDown size={18} color={palette.accent} />
    </Pressable> : <Text style={[styles.choiceText, { color: palette.ink }]}>{name}</Text>}
    {expanded && selectable && <>
      {allowAll && <GameOption title={t('gameAllNotebooks')} selected={!selected} onPress={() => { onChange(undefined); setExpanded(false); }} />}
      {notebooks.map((item) => <GameOption key={item.id} title={item.title} selected={selected === item.id}
        onPress={() => { onChange(item.id); setExpanded(false); }} />)}
    </>}
  </View>;
}

export function GameOption({ title, selected, onPress }: { title: string; selected: boolean; onPress: () => void }) {
  const { palette } = useAppAppearance();
  return <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={onPress}
    style={[styles.choice, { backgroundColor: selected ? palette.accentSoft : palette.paper, borderColor: selected ? palette.accent : palette.line }]}>
    <Text style={[styles.choiceText, { color: palette.ink }]}>{title}</Text>
    <View style={[styles.radio, { borderColor: selected ? palette.accent : palette.muted, backgroundColor: selected ? palette.accent : palette.paper }]} />
  </Pressable>;
}

const styles = StyleSheet.create({
  overview: { padding: 20, gap: 8, marginBottom: 12 },
  icon: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: 'serif', fontWeight: '700', fontSize: 25 },
  body: { fontSize: 14, lineHeight: 20 },
  fields: { gap: 8 },
  label: { fontSize: 13, fontWeight: '700' },
  choice: { minHeight: 46, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 12, padding: 11 },
  choiceText: { fontSize: 14, fontWeight: '700', flexShrink: 1 },
  radio: { width: 12, height: 12, borderRadius: 6, borderWidth: 1 },
});
