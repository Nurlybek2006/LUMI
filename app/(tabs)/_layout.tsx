import { useTranslation } from '@/localization/useLanguage';
import { Tabs } from 'expo-router';
import { Pressable, View, useWindowDimensions, type PressableProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CalendarCheck, Gamepad2, Languages, Library, MoreHorizontal, PencilLine } from 'lucide-react-native';
import { useAppAppearance } from '@/components/ui';
import { useChrome } from '@/store/chrome';

export default function TabLayout() {
  const t = useTranslation();
  const { palette } = useAppAppearance();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  // A form sheet (e.g. the task editor) uses the full height; the tab bar returns when it closes.
  const sheetOpen = useChrome(state => state.sheets > 0);
  return <Tabs backBehavior="history" screenOptions={{ headerShown: false, tabBarActiveTintColor: palette.accent, tabBarInactiveTintColor: palette.muted, tabBarStyle: sheetOpen ? { display: 'none' } : { height: 60 + insets.bottom, paddingTop: 4, paddingBottom: insets.bottom, backgroundColor: palette.navigation, borderTopColor: palette.line, elevation: 0 }, tabBarLabelPosition: 'below-icon', tabBarLabelStyle: { fontSize: width <= 360 ? 9 : 10, fontWeight: '700', textAlign: 'center', lineHeight: 11 }, tabBarButton: (props) => <TabsButton {...props} /> }}>
    <Tabs.Screen name="index" options={{ title: t('shelf'), tabBarIcon: ({ color, size, focused }) => <TabIcon size={size} focused={focused}><Library color={color} size={size} /></TabIcon> }} />
    <Tabs.Screen name="editor" options={{ title: t('editor'), tabBarIcon: ({ color, size, focused }) => <TabIcon size={size} focused={focused}><PencilLine color={color} size={size} /></TabIcon> }} />
    <Tabs.Screen name="journal" options={{ href: null }} />
    <Tabs.Screen name="planner" options={{ title: t('planner'), tabBarIcon: ({ color, size, focused }) => <TabIcon size={size} focused={focused}><CalendarCheck color={color} size={size} /></TabIcon> }} />
    <Tabs.Screen name="vocabulary" options={{ title: t('vocabulary'), tabBarIcon: ({ color, size, focused }) => <TabIcon size={size} focused={focused}><Languages color={color} size={size} /></TabIcon> }} />
    <Tabs.Screen name="games" options={{ title: t('games'), tabBarIcon: ({ color, size, focused }) => <TabIcon size={size} focused={focused}><Gamepad2 color={color} size={size} /></TabIcon> }} />
    <Tabs.Screen name="more" options={{ title: t('more'), tabBarIcon: ({ color, size, focused }) => <TabIcon size={size} focused={focused}><MoreHorizontal color={color} size={size} /></TabIcon> }} />
  </Tabs>;
}

function TabsButton(props: PressableProps) {
  const { style, ...rest } = props;
  return <Pressable {...rest} style={(state) => [typeof style === 'function' ? style(state) : style, state.pressed ? { opacity: 0.7 } : null]} />;
}

function TabIcon({ size, focused, children }: { size: number; focused: boolean; children: React.ReactNode }) {
  const { palette } = useAppAppearance();
  return <View pointerEvents="none" style={{ minWidth: size + 18, height: 32, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: focused ? palette.iconContainer : 'transparent' }}>{children}</View>;
}
