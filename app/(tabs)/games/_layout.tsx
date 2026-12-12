import { Stack } from 'expo-router';
import { useAppAppearance } from '@/components/ui';

export const unstable_settings = { initialRouteName: 'index' };

export default function GamesLayout() {
  const { palette } = useAppAppearance();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: palette.background } }} />;
}
