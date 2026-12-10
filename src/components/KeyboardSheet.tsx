import { useEffect, useRef, useState, type ComponentRef, type PropsWithChildren, type ReactNode } from 'react';
import { BackHandler, Dimensions, Keyboard, LayoutAnimation, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type HostInstance, type KeyboardEvent, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from '@/localization/useLanguage';
import { useAppAppearance } from '@/components/ui';
import { useChrome } from '@/store/chrome';
import { keyboardOverlap, revealOffset, sheetHeight, type KeyboardFrame, type SheetFrame } from '@/utils/keyboardInset';

type Props = PropsWithChildren<{ visible: boolean; title: string; onClose: () => void; dismissible?: boolean; footer?: ReactNode; size?: 'regular' | 'tall' }>;

/**
 * Keyboard-aware form sheet rendered inside the screen (not in a native Modal window).
 * Android edge-to-edge dialog windows are neither resized for the keyboard nor reported to
 * KeyboardAvoidingView, which hid the old task form; the activity window reports the keyboard reliably.
 */
export function KeyboardSheet(props: Props) {
  return props.visible ? <OpenSheet {...props} /> : null;
}

function OpenSheet({ title, onClose, dismissible = true, footer, size = 'regular', children }: Props) {
  const t = useTranslation();
  const { palette } = useAppAppearance();
  const insets = useSafeAreaInsets();
  const container = useRef<HostInstance>(null);
  const [frame, setFrame] = useState<SheetFrame>({ y: 0, height: 0 });
  const [keyboard, setKeyboard] = useState<KeyboardFrame | null>(() => {
    const metrics = Keyboard.metrics();
    return metrics ? { screenY: metrics.screenY, height: metrics.height } : null;
  });
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollOffset = useRef(0);
  const close = useRef(onClose);
  const canDismiss = useRef(dismissible);
  useEffect(() => { close.current = onClose; canDismiss.current = dismissible; }, [onClose, dismissible]);

  useEffect(() => {
    const { openSheet, closeSheet } = useChrome.getState();
    openSheet();
    return closeSheet;
  }, []);

  useEffect(() => {
    const animate = () => LayoutAnimation.configureNext(LayoutAnimation.create(180, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
    const show = (event: KeyboardEvent) => { animate(); setKeyboard({ screenY: event.endCoordinates.screenY, height: event.endCoordinates.height }); };
    const hide = () => { animate(); setKeyboard(null); };
    const subs = Platform.OS === 'ios'
      ? [Keyboard.addListener('keyboardWillShow', show), Keyboard.addListener('keyboardWillHide', hide)]
      : [Keyboard.addListener('keyboardDidShow', show), Keyboard.addListener('keyboardDidHide', hide)];
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (Keyboard.isVisible()) { Keyboard.dismiss(); return true; }
      if (canDismiss.current) close.current();
      return true;
    });
    return () => { subs.forEach(sub => sub.remove()); back.remove(); };
  }, []);

  const measure = () => container.current?.measureInWindow((_x, y, _w, height) => {
    setFrame(current => current.y === y && current.height === height ? current : { y, height });
  });
  const overlap = keyboardOverlap(frame, keyboard, Dimensions.get('screen').height, insets.bottom, Platform.OS === 'android');
  const height = sheetHeight(frame.height, overlap, insets.top, size === 'tall' ? 0.9 : 0.72);
  // When the keyboard shrinks the sheet, keep the field being edited inside the visible scroll area.
  const revealFocused = (event: LayoutChangeEvent) => {
    const viewportHeight = event.nativeEvent.layout.height;
    const input = TextInput.State.currentlyFocusedInput();
    const content = scroll.current?.getInnerViewRef();
    if (!input || !content || !Keyboard.isVisible()) return;
    input.measureLayout(content, (_x, y, _w, fieldHeight) => {
      const target = revealOffset({ y, height: fieldHeight }, { offset: scrollOffset.current, height: viewportHeight });
      if (target !== null) scroll.current?.scrollTo({ y: target, animated: true });
    }, () => undefined);
  };
  const trackScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => { scrollOffset.current = event.nativeEvent.contentOffset.y; };
  const backdropPress = () => {
    if (Keyboard.isVisible()) { Keyboard.dismiss(); return; }
    if (dismissible) onClose();
  };

  return <View ref={container} onLayout={measure} style={[StyleSheet.absoluteFill, styles.root]} pointerEvents="box-none">
    <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: palette.overlay }]} onPress={backdropPress} accessibilityLabel={t('close')} accessibilityRole="button" />
    {frame.height > 0 ? <View accessibilityViewIsModal style={[styles.sheet, { height, marginBottom: overlap, backgroundColor: palette.paper, borderColor: palette.line }]}>
      <Pressable onPress={Keyboard.dismiss} accessible={false} style={styles.header}>
        <View style={[styles.handle, { backgroundColor: palette.line }]} />
        <Text accessibilityRole="header" style={[styles.title, { color: palette.ink }]}>{title}</Text>
      </Pressable>
      <ScrollView ref={scroll} onLayout={revealFocused} onScroll={trackScroll} scrollEventThrottle={32} style={styles.body} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator>
        {children}
      </ScrollView>
      {footer ? <View style={[styles.footer, { borderTopColor: palette.line, paddingBottom: overlap > 0 ? 12 : Math.max(12, insets.bottom + 10) }]}>{footer}</View> : null}
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
  root: { zIndex: 20, elevation: 20, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 26, borderTopRightRadius: 26, borderWidth: StyleSheet.hairlineWidth, borderBottomWidth: 0, overflow: 'hidden', elevation: 16 },
  header: { paddingHorizontal: 22, paddingTop: 10, paddingBottom: 6 },
  handle: { width: 40, height: 4, borderRadius: 3, alignSelf: 'center', marginBottom: 12 },
  title: { fontFamily: 'serif', fontSize: 21, fontWeight: '700' },
  body: { flex: 1 },
  content: { paddingHorizontal: 22, paddingTop: 8, paddingBottom: 20, gap: 14 },
  footer: { flexDirection: 'row', gap: 10, paddingHorizontal: 22, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth }
});
