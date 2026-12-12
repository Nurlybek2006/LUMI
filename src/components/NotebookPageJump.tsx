import { useState } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';
import { KeyboardSheet } from '@/components/KeyboardSheet';
import { PrimaryButton, TextField, useAppAppearance } from '@/components/ui';
import { useLanguage, useTranslation } from '@/localization/useLanguage';
import { formatNumber } from '@/localization/format';
import { parsePageIndex } from '@/utils/pageTurn';

export function NotebookPageJump({ current, total, onSelect, onClose }: {
  current: number; total: number; onSelect: (index: number) => void; onClose: () => void;
}) {
  const t = useTranslation();
  const locale = useLanguage(state => state.language);
  const { palette } = useAppAppearance();
  const [input, setInput] = useState('');
  const [invalid, setInvalid] = useState(false);
  const number = (value: number) => formatNumber(locale, value);

  const go = () => {
    const index = parsePageIndex(input, total);
    if (index === null) { setInvalid(true); return; }
    onSelect(index);
    Keyboard.dismiss();
    onClose();
  };
  const close = () => { Keyboard.dismiss(); onClose(); };
  return <KeyboardSheet visible title={t('goToPage')} onClose={close}
    footer={<><PrimaryButton secondary title={t('cancel')} onPress={close} style={styles.action} />
      <PrimaryButton title={t('goPageGo')} onPress={go} style={styles.action} /></>}>
    <View style={[styles.status, { backgroundColor: palette.accentSurface }]}>
      <Text style={{ color: palette.ink }}>{t('goCurrentPage')} · {number(current + 1)}</Text>
      <Text style={{ color: palette.ink }}>{t('goTotalPages')} · {number(total)}</Text>
    </View>
    <TextField accessibilityLabel={t('goPageNumber')} label={t('goPageNumber')} value={input} keyboardType="number-pad"
      returnKeyType="go" maxLength={16} onSubmitEditing={go} onChangeText={value => { setInput(value); setInvalid(false); }} />
    <Text style={{ color: palette.muted }}>{t('goPageRange')} · {number(1)}–{number(total)}</Text>
    {invalid && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ color: palette.danger }}>{t('goPageInvalid')}</Text>}
  </KeyboardSheet>;
}

const styles = StyleSheet.create({
  status: { borderRadius: 13, padding: 12, gap: 5 },
  action: { flex: 1 },
});
