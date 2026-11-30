import { useState } from 'react';
import { Keyboard, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTranslation } from '@/localization/useLanguage';
import { formatTime, parseTime } from '@/utils/taskTime';
import { useAppAppearance } from './ui';

const itemHeight = 48;

export function TimeControl({ value, change }: { value: string; change: (value: string) => void }) {
  const t = useTranslation();
  const { palette } = useAppAppearance();
  const [draft, setDraft] = useState<ReturnType<typeof parseTime>>(null);

  function button(label: string, press: () => void, selected = false) {
    return <TouchableOpacity key={label} accessibilityRole="button" accessibilityState={{ selected }}
      onPress={press} style={[styles.button, {backgroundColor: selected ? palette.selectedBackground : palette.iconContainer}]}>
      <Text style={{ color: selected ? palette.selectedText : palette.ink }}>{label}</Text>
    </TouchableOpacity>;
  }

  if (!draft) {
    return button('◷  ' + (value || t('time')), () => {
      Keyboard.dismiss();
      const now = new Date();
      setDraft(parseTime(value) ?? { hour: now.getHours(), minute: now.getMinutes() });
    });
  }

  function apply(selected: string) {
    change(selected);
    setDraft(null);
  }

  const time = formatTime(draft.hour, draft.minute);
  return <View style={styles.picker}>
    <View style={styles.columns}>
      {(['hour', 'minute'] as const).map(unit => <View key={unit} style={styles.column}>
        <Text style={{color:palette.secondaryText}}>{t(unit)}</Text>
        <ScrollView accessibilityLabel={t(unit)} nestedScrollEnabled keyboardShouldPersistTaps="handled"
          style={styles.wheel} contentOffset={{x:0, y:itemHeight * draft[unit]}}>
          {Array.from({length:unit === 'hour' ? 24 : 60}, (_, number) =>
            button(String(number).padStart(2,'0'), () => setDraft({...draft, [unit]:number}), draft[unit] === number))}
        </ScrollView>
      </View>)}
    </View>
    <View style={styles.actions}>
      {button(t('cancel'), () => setDraft(null))}
      {button(t('noTime'), () => apply(''))}
      {button(time + ' ✓', () => apply(time), true)}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  picker: { gap: 6 },
  columns: { flexDirection:'row', gap:8 },
  column: { flex:1, gap:4 },
  wheel: { height:itemHeight * 3, flexGrow:0 },
  button: { minHeight:itemHeight, justifyContent:'center', alignItems:'center', paddingHorizontal:10, borderRadius:8 },
  actions: { flexDirection:'row', flexWrap:'wrap', gap:4 }
});
