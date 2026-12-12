import { currentMessage as msg, useLanguage as useInterfaceLanguage } from '@/localization/useLanguage';
/* eslint react-hooks/immutability: off, react-hooks/refs: off -- Gesture callbacks execute after render and use refs only as lifecycle guards. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, type HostInstance } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { makeImageFromView, type SkImage } from '@shopify/react-native-skia';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useAppAppearance } from '@/components/ui';
import { PageTurnGate, swipeDirection, type PageAnimation, type TurnDirection } from '@/utils/pageTurn';
import { curlEffect, RealisticPageCurl } from './RealisticPageCurl';

interface Turn {
  ticket: number; target: number; direction: TurnDirection; touchY: number;
  mode: PageAnimation; image: SkImage | null;
}

type Props = {
  index: number; pageIds: readonly string[]; mode: PageAnimation; paper: string;
  renderPage: (index: number) => ReactNode; onSelect: (index: number) => void;
  suspended?: boolean;
};

// The same controller owns arrows and completed swipes. Native code recognizes
// the gesture; JS validates the intent once. Only frame interpolation runs on UI.
export function BookPager({ index, pageIds, mode, paper, renderPage, onSelect, suspended = false }: Props) {
  useInterfaceLanguage(state => state.language);
  const { palette } = useAppAppearance();
  const gate = useMemo(() => new PageTurnGate(), []);
  const focused = useRef(false);
  const pageRef = useRef<HostInstance>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [turn, setTurn] = useState<Turn | null>(null);
  const progress = useSharedValue(0);
  const snapshotTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pageKey = useMemo(() => pageIds.join('\u001F'), [pageIds]);
  const invalidate = useCallback(() => {
    gate.cancel();
    if (snapshotTimer.current !== null) clearTimeout(snapshotTimer.current);
    cancelAnimation(progress);
    progress.value = 0;
    // A mounted snapshot may still be referenced by a queued Skia draw.
    // Drop our reference and let the native host object release it after drawing.
    setTurn(null);
  }, [gate, progress]);
  useFocusEffect(useCallback(() => {
    focused.current = true;
    return () => { focused.current = false; invalidate(); };
  }, [invalidate]));
  useLayoutEffect(() => invalidate, [pageKey, index, mode, size.width, size.height, suspended, invalidate]);

  const requestTurn = useCallback((direction: TurnDirection, touchY: number) => {
    if (!focused.current || suspended) return;
    const next = gate.begin(index, direction, pageIds.length);
    if (!next) return;
    if (mode === 'none') { onSelect(next.target); return; }
    const show = (effect: PageAnimation, image: SkImage | null) => {
      if (!gate.owns(next.ticket)) { image?.dispose(); return; }
      setTurn({ ...next, mode: effect, direction, touchY, image });
    };
    if (mode !== 'realistic' || !pageRef.current || !curlEffect || !size.width) {
      show(mode === 'realistic' ? 'smooth' : mode, null);
      return;
    }
    // A slow or unavailable snapshot still gets a dimensional turn. Late
    // results are never mounted, and mounted images follow Skia/JSI lifetimes.
    let resolved = false;
    const finishCapture = (image: SkImage | null) => {
      if (resolved || !gate.owns(next.ticket)) { image?.dispose(); return; }
      resolved = true;
      if (snapshotTimer.current !== null) clearTimeout(snapshotTimer.current);
      show(image ? 'realistic' : 'smooth', image);
    };
    snapshotTimer.current = setTimeout(() => finishCapture(null), 320);
    void makeImageFromView(pageRef as unknown as React.RefObject<React.Component | null>).then(finishCapture).catch((error: unknown) => {
      if (__DEV__ && gate.owns(next.ticket)) console.warn('[LUMI reader] Бетті суретке түсіру мүмкін болмады.', error);
      finishCapture(null);
    });
  }, [gate, index, mode, onSelect, pageIds.length, size.width, suspended]);

  const commit = useCallback((ticket: number, target: number) => {
    if (focused.current && !suspended && gate.owns(ticket)) onSelect(target);
  }, [gate, onSelect, suspended]);

  useEffect(() => {
    if (!turn) return;
    const { mode: effect, ticket, target } = turn;
    progress.value = withTiming(1, { duration: effect === 'realistic' ? 420 : effect === 'smooth' ? 275 : 165 }, finished => {
      'worklet';
      if (finished) scheduleOnRN(commit, ticket, target);
    });
    return () => cancelAnimation(progress);
  }, [turn, progress, commit]);

  const pan = useMemo(() => Gesture.Pan().runOnJS(true).maxPointers(1)
    .activeOffsetX([-22, 22]).failOffsetY([-13, 13])
    .onEnd((event, success) => {
      if (!success) return;
      const direction = swipeDirection(event.translationX, event.translationY, event.velocityX, size.width);
      if (direction) requestTurn(direction, event.y);
    }), [requestTurn, size.width]);

  // Capture only scalars in animated closures, never a SkImage, React node or page payload.
  const effect = turn?.mode;
  const direction = turn?.direction ?? 1;
  const width = size.width;
  const animatedPage = useAnimatedStyle(() => {
    const p = progress.value;
    if (effect === 'smooth') {
      const pivot = -direction * width / 2;
      return { opacity: 1, transform: [{ perspective: width * 2.2 + 1 }, { translateX: pivot }, { rotateY: `${-direction * 90 * p}deg` }, { translateX: -pivot }] };
    }
    return { opacity: effect === 'realistic' ? 0 : 1, transform: [{ translateX: effect === 'slide' ? -direction * p * width : 0 }] };
  });
  const shade = useAnimatedStyle(() => ({ opacity: effect === 'smooth' ? 0.32 * progress.value : 0 }));

  return <View style={styles.reader}>
    <GestureDetector gesture={pan}>
      <View collapsable={false} style={styles.stage} onLayout={({ nativeEvent: { layout } }) => setSize(prev => prev.width === layout.width && prev.height === layout.height ? prev : { width: layout.width, height: layout.height })}>
        {turn && pageIds[turn.target] ? <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={StyleSheet.absoluteFill}>{renderPage(turn.target)}</View> : null}
        <Animated.View style={[styles.reader, animatedPage]}>
          <View ref={pageRef} collapsable={false} style={[styles.reader, { backgroundColor: paper }]} key={pageIds[index]}>{renderPage(index)}</View>
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.shade, shade]} />
        </Animated.View>
        {turn?.image && size.width > 0 && size.height > 0 ? <RealisticPageCurl image={turn.image} width={size.width} height={size.height} progress={progress} direction={direction} touchY={turn.touchY} paperColor={paper} /> : null}
      </View>
    </GestureDetector>
    <View style={styles.controls}>
      {([-1, 1] as const).map(step => {
        const disabled = step < 0 ? index === 0 : index >= pageIds.length - 1;
        const Icon = step < 0 ? ChevronLeft : ChevronRight;
        return <TouchableOpacity key={step} disabled={disabled} accessibilityRole="button" accessibilityState={{ disabled }} accessibilityLabel={step < 0 ? msg('uiPreviousPage') : msg('uiNextPage')} onPress={() => requestTurn(step, size.height * 0.78)} style={[styles.arrow, { backgroundColor: palette.iconContainer }]}>
          <Icon size={22} color={disabled ? palette.disabledText : palette.icon} />
        </TouchableOpacity>;
      })}
      <View pointerEvents="none" style={styles.counter}><Text accessibilityLiveRegion="polite" style={{ color: palette.secondaryText }}>{index + 1} / {pageIds.length} {" " + msg('uiPages')}</Text></View>
    </View>
  </View>;
}
const styles = StyleSheet.create({
  reader: { flex: 1 }, stage: { flex: 1, overflow: 'hidden', borderRadius: 16 },
  shade: { backgroundColor: '#000' }, controls: { height: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  arrow: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  counter: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
});
