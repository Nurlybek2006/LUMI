import { currentMessage as msg, useTranslation } from '@/localization/useLanguage';
import { useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useAppAppearance } from './ui';

export function PinPad({ onSubmit, legacy = false, biometric }: { onSubmit: (pin: string) => Promise<void>; legacy?: boolean; biometric?: () => void }) {
  const t = useTranslation();
  const { palette } = useAppAppearance();
  const digits = useRef('');
  const busy = useRef(false);
  const [count, setCount] = useState(0);
  const [error, setError] = useState('');
  const submit = async () => {
    if (busy.current || digits.current.length < 4) return;
    busy.current = true;
    const candidate = digits.current;
    digits.current = ''; setCount(0);
    try { await onSubmit(candidate); }
    catch { setError(msg('uiCouldNotVerifyTryAgain')); }
    finally { busy.current = false; }
  };
  const press = (key: string) => {
    if (busy.current) return;
    setError('');
    if (key === '◎') { biometric?.(); return; }
    if (key === '✓') { void submit(); return; }
    digits.current = key === '⌫' ? digits.current.slice(0, -1) : (digits.current + key).slice(0, legacy ? 8 : 4);
    setCount(digits.current.length);
    if (!legacy && digits.current.length === 4) void submit();
  };
  return <View style={{ alignItems: 'center' }}>
    <Text accessible accessibilityLabel="PIN" style={{ color: palette.ink, fontSize: 24, letterSpacing: 5 }}>{'●'.repeat(count)}{'○'.repeat(Math.max(0,4-count))}</Text>
    {['123','456','789',(legacy ? '✓' : '◎')+'0⌫'].map(row => <View key={row} style={{ flexDirection: 'row', gap: 8, marginTop: 5 }}>{[...row].map(key => <Pressable key={key} disabled={key === '◎' && !biometric} accessibilityRole="button" accessibilityLabel={key === '⌫' ? t('delete') : key === '✓' ? t('confirm') : key === '◎' ? t('biometric') : key} onPress={() => press(key)} style={({pressed})=>({ width: 58, height: 48, borderRadius: 14, justifyContent: 'center', alignItems:'center', backgroundColor:palette.iconContainer, opacity:pressed ? 0.6 : 1 })}><Text style={{fontSize:22,color:palette.ink}}>{key === '◎' && !biometric ? '' : key}</Text></Pressable>)}</View>)}
    {error ? <Text accessibilityRole="alert" style={{color:palette.red}}>{error}</Text> : null}
  </View>;
}

export function NewPin({ onSave }: { onSave: (pin: string) => Promise<void> }) {
  const t = useTranslation();
  const { palette } = useAppAppearance();
  const [first, setFirst] = useState('');
  const [mismatch, setMismatch] = useState(false);
  return <View><Text style={{color: palette.ink}}>{mismatch ? t('mismatch') : first ? t('repeatPin') : t('newPin')}</Text>
    <PinPad onSubmit={async pin => {
      if (!first) { setMismatch(false); setFirst(pin); }
      else if (pin !== first) { setMismatch(true); setFirst(''); }
      else { await onSave(pin); setFirst(''); }
    }}/></View>;
}
