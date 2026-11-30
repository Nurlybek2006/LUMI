import { useTranslation } from '@/localization/useLanguage';
import { useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View, Keyboard } from 'react-native';
import { useAppAppearance } from './ui';
import { parseTime, formatTime } from '@/utils/taskTime';
export function TimeControl({ value, change }: { value: string; change: (v:string)=>void }) {
  const t = useTranslation();
  const {palette} = useAppAppearance();
  const [draft,setDraft] = useState<ReturnType<typeof parseTime>>(null);
  const button = (label:string, press:()=>void, selected=false) => <TouchableOpacity key={label} accessibilityRole="button" accessibilityState={{selected}} onPress={press} style={{minHeight:48, justifyContent:'center', paddingHorizontal:10, borderRadius:8, backgroundColor:selected?palette.selectedBackground:palette.iconContainer}}><Text style={{color:selected?palette.selectedText:palette.ink}}>{label}</Text></TouchableOpacity>;
  if (!draft) return button('◷  '+(value || t('time')),()=>{ Keyboard.dismiss(); const now=new Date();setDraft(parseTime(value) ?? {hour:now.getHours(),minute:now.getMinutes()}); });
  return <View><View style={{flexDirection:'row',height:144,gap:8}}>{(['hour','minute'] as const).map(key=><ScrollView key={key} accessibilityLabel={key==='hour'?t('hour'):t('minute')} nestedScrollEnabled contentOffset={{x:0,y:48*draft[key]}}>{Array.from({length:key==='hour'?24:60},(_,n)=>button(String(n).padStart(2,'0'),()=>setDraft({...draft,[key]:n}),draft[key]===n))}</ScrollView>)}</View>
    <View style={{flexDirection:'row',flexWrap:'wrap',gap:4}}>{button(t('cancel'),()=>setDraft(null))}{button(t('noTime'),()=>{change('');setDraft(null);})}{button(formatTime(draft.hour,draft.minute)+' ✓',()=>{change(formatTime(draft.hour,draft.minute));setDraft(null);},true)}</View></View>;
}
