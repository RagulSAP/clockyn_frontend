import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Platform,
  Pressable,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { spacing, useTheme } from '@/theme';

import { IconButton } from '../Button';
import { nativeDriver } from '../internal/web';
import { useReduceMotion } from './useReduceMotion';

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Hints already shown in this app session (by `hintKey`): the nudge plays once per launch, not every time the screen is opened. */
const shownHints = new Set<string>();
/** Test helper: forget which hints were shown. */
export function resetSnapCarouselHints() {
  shownHints.clear();
}

/** Web only: CSS scroll snapping (RN-web has no snapToInterval). */
const webSnapScroller = (edgeInset: number) => Platform.select({ web: { scrollSnapType: 'x mandatory', scrollPaddingLeft: edgeInset } as object, default: {} });
const WEB_SNAP_ITEM = Platform.select({ web: { scrollSnapAlign: 'start' } as object, default: {} });

export type SnapCarouselItemInfo = {
  index: number;
  /** Distance (in items) from the focused item: 0 for the focused one. */
  depth: number;
  /** Scroll offset in px. Interpolate over `[(index - 1) * step, index * step, (index + 1) * step]` for focus effects. */
  scrollX: Animated.Value;
  /** Distance in px between two neighbouring item origins (item width minus overlap). */
  step: number;
};

export type SnapCarouselProps<T> = {
  data: readonly T[];
  keyExtractor: (item: T) => string;
  itemWidth: number;
  /** Px each item tucks under its neighbour (a deck look). Default 0. Keep it below the item's inner padding. */
  overlap?: number;
  /** Space between items when they do not overlap. Default 14. */
  gap?: number;
  renderItem: (item: T, info: SnapCarouselItemInfo) => React.ReactNode;
  /** Animated transform / opacity for an item (typically interpolated from `scrollX`). */
  itemStyle?: (info: SnapCarouselItemInfo) => Animated.WithAnimatedValue<StyleProp<ViewStyle>>;
  /** Accessibility label of a pagination dot, e.g. `Show Absent`. */
  dotLabel: (item: T) => string;
  /** Colour of the focused dot (a function receives the focused index). */
  accent: string | ((index: number) => string);
  /** Keep in line with the parent card's padding: the scroller bleeds to the card edges by this much. */
  edgeInset?: number;
  paddingTop?: number;
  paddingBottom?: number;
  /**
   * Shows once that there is more to the right: after `hintDelay` ms the list moves through every item, one every `hintStep` ms, until the
   * last one is in view, waits `hintHold` ms there and slides back to the start, then stays put. It plays once per app launch for each key,
   * never loops, is skipped when the system asks for reduced motion, and stops the moment the user touches, drags, or uses the arrows or dots.
   */
  hintKey?: string;
  /** Wait before the nudge in ms. Default 900. */
  hintDelay?: number;
  /** Time to bring each next item into view while the list moves through them, in ms. Default 650. */
  hintStep?: number;
  /** How long the last item stays in view before sliding back, in ms. Default 1100. */
  hintHold?: number;
  /**
   * `'steps'` (default): the item-by-item pass described above. `'sweep'`: one single smooth movement from the first item to the last and
   * straight back to the start, with no stop on the way (`hintStep` and `hintHold` are not used); `hintDuration` is how long the whole
   * out-and-back takes.
   */
  hintStyle?: 'steps' | 'sweep';
  /** `'sweep'` only: the whole out-and-back in ms. Default 1800. */
  hintDuration?: number;
  /** Hold the hint back while false (e.g. a dialog is on screen); the `hintDelay` starts counting once it becomes true. Default true. */
  hintEnabled?: boolean;
  testID?: string;
  dotsTestID?: string;
  prevTestID?: string;
  nextTestID?: string;
  prevLabel?: string;
  nextLabel?: string;
};

/** Pagination dot: the focused one stretches into a pill and pulses gently. */
function Dot({ active, color, track, label, onPress }: { active: boolean; color: string; track: string; label: string; onPress: () => void }) {
  const [width] = useState(() => new Animated.Value(active ? 20 : 6));
  const [scale] = useState(() => new Animated.Value(1));

  useEffect(() => {
    // width is a layout prop → must stay on the JS driver
    Animated.timing(width, { toValue: active ? 20 : 6, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [active, width]);

  useEffect(() => {
    // scale lives on its own Animated.View so it can use the native driver independently
    // On web, nativeDriver is false to avoid the collapsable DOM-attribute warning
    if (!active) {
      scale.stopAnimation();
      Animated.timing(scale, { toValue: 1, duration: 150, useNativeDriver: nativeDriver }).start();
      return;
    }
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.35, duration: 700, easing: Easing.inOut(Easing.sin), useNativeDriver: nativeDriver }),
        Animated.timing(scale, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.sin), useNativeDriver: nativeDriver }),
      ]),
    );
    pulse.start();
    return () => pulse.stop();
  }, [active, scale]);

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={8} onPress={onPress}>
      {/* Two separate Animated.Views so width (JS driver) and scaleY (native driver) never share a node */}
      <Animated.View style={{ transform: [{ scaleY: scale }] }}>
        <Animated.View style={{ width, height: 6, borderRadius: 3, backgroundColor: active ? color : track }} />
      </Animated.View>
    </Pressable>
  );
}

/**
 * Horizontal swipe carousel that snaps item by item, left-aligned with the next item peeking in. Items can tuck under
 * each other (`overlap`) and react to the scroll position (`itemStyle`). Dots show the position; web also gets arrow
 * buttons (mouse users cannot swipe). Lay it out inside a padded Card / screen section: it bleeds to the section edges.
 */
export function SnapCarousel<T>({
  data,
  keyExtractor,
  itemWidth,
  overlap = 0,
  gap = 14,
  renderItem,
  itemStyle,
  dotLabel,
  accent,
  edgeInset = spacing.lg,
  paddingTop = spacing.sm,
  paddingBottom = spacing.xs,
  hintKey,
  hintDelay = 900,
  hintStep = 650,
  hintHold = 1100,
  hintStyle = 'steps',
  hintDuration = 1800,
  hintEnabled = true,
  testID,
  dotsTestID,
  prevTestID,
  nextTestID,
  prevLabel = 'Previous',
  nextLabel = 'Next',
}: SnapCarouselProps<T>) {
  const { colors } = useTheme();
  const scroller = useRef<ScrollViewInstance>(null);
  const [scrollX] = useState(() => new Animated.Value(0));
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);

  // Space after each item: the gap, or minus the overlap when items tuck under each other.
  const after = overlap > 0 ? -overlap : gap;
  const step = itemWidth + after;
  const last = data.length - 1;
  // The trailing pad lets the last item scroll all the way to the left edge too, so every item can be the focused one.
  const endPad = Math.max(edgeInset, width - edgeInset - itemWidth - after);

  const onScroll = Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
    useNativeDriver: nativeDriver,
    listener: (e: NativeSyntheticEvent<NativeScrollEvent>) => setIndex(clamp(Math.round(e.nativeEvent.contentOffset.x / step), 0, last)),
  });

  // ── one-time hint ───────────────────────────────────────────────────────────
  const userTookOverRef = useRef(false);
  const stepRef = useRef(step);
  const lastRef = useRef(last);
  const reduceMotion = useReduceMotion();

  useEffect(() => { stepRef.current = step; lastRef.current = last; }, [step, last]);

  const takeOver = useCallback(() => { userTookOverRef.current = true; }, []);

  const hintReady = !!hintKey && hintEnabled && !reduceMotion && width > 0 && data.length > 1;
  useEffect(() => {
    if (!hintReady || !hintKey || shownHints.has(hintKey)) return;
    if (hintStyle === 'sweep') {
      // One continuous movement: the offset follows a smooth curve from the start to the last item and back to exactly where it began
      // (it eases in, turns round and eases out, so nothing jerks). Every frame checks that the person has not taken over.
      let frame: ReturnType<typeof requestAnimationFrame> | undefined;
      const begin = setTimeout(() => {
        if (userTookOverRef.current || lastRef.current <= 0) return;
        shownHints.add(hintKey);
        const distance = lastRef.current * stepRef.current;
        const started = Date.now();
        const tick = () => {
          if (userTookOverRef.current) return;
          const t = Math.min(1, (Date.now() - started) / Math.max(1, hintDuration));
          scroller.current?.scrollTo({ x: Math.round(distance * (0.5 - 0.5 * Math.cos(2 * Math.PI * t))), animated: false });
          if (t < 1) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      }, hintDelay);
      return () => {
        clearTimeout(begin);
        if (frame !== undefined) cancelAnimationFrame(frame);
      };
    }
    // One animated scroll per item (a long single scroll would be over in a blink and the cards in between would not be seen), then one
    // scroll back to the start. Every timer checks that the person has not taken over.
    const timers: ReturnType<typeof setTimeout>[] = [];
    const items = lastRef.current;
    for (let i = 1; i <= items; i++) {
      timers.push(setTimeout(() => {
        if (userTookOverRef.current) return;
        shownHints.add(hintKey);
        scroller.current?.scrollTo({ x: i * stepRef.current, animated: true });
      }, hintDelay + (i - 1) * hintStep));
    }
    timers.push(setTimeout(() => {
      if (userTookOverRef.current) return;
      scroller.current?.scrollTo({ x: 0, animated: true });
    }, hintDelay + (items - 1) * hintStep + hintHold));
    return () => timers.forEach(clearTimeout);
  }, [hintReady, hintKey, hintDelay, hintStep, hintHold, hintStyle, hintDuration]);

  const goTo = useCallback(
    (i: number) => {
      takeOver();
      const target = clamp(i, 0, last);
      scroller.current?.scrollTo({ x: target * step, animated: true });
      setIndex(target);
    },
    [last, step, takeOver],
  );

  const showArrows = Platform.OS === 'web' && width > 0;
  const activeColor = typeof accent === 'function' ? accent(index) : accent;

  return (
    <View testID={testID} onTouchStart={hintKey ? takeOver : undefined}>
      <View testID={testID ? `${testID}-viewport` : undefined} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} style={{ marginHorizontal: -edgeInset }}>
        <Animated.ScrollView
          ref={scroller}
          testID={testID ? `${testID}-scroller` : undefined}
          horizontal
          showsHorizontalScrollIndicator={false}
          snapToInterval={step}
          decelerationRate="fast"
          disableIntervalMomentum
          scrollEventThrottle={16}
          onScroll={onScroll}
          onScrollBeginDrag={takeOver}
          style={webSnapScroller(edgeInset)}
          contentContainerStyle={{ paddingLeft: edgeInset, paddingRight: endPad, paddingTop, paddingBottom }}
        >
          {data.map((item, i) => {
            const info: SnapCarouselItemInfo = { index: i, depth: Math.abs(i - index), scrollX, step };
            return (
              // The snap point sits on a plain wrapper: a scaled item changes its own box, and the browser would snap to the scaled box.
              <View key={keyExtractor(item)} style={[{ width: itemWidth, marginRight: after, zIndex: 20 - info.depth }, WEB_SNAP_ITEM]}>
                <Animated.View style={itemStyle?.(info)}>{renderItem(item, info)}</Animated.View>
              </View>
            );
          })}
        </Animated.ScrollView>
      </View>

      <View testID={dotsTestID} style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, marginTop: spacing.xs }}>
        {showArrows ? (
          <IconButton
            icon="chevron-left"
            variant="tonal"
            size="sm"
            accessibilityLabel={prevLabel}
            disabled={index <= 0}
            onPress={() => goTo(index - 1)}
            testID={prevTestID}
            style={{ marginRight: spacing.xs }}
          />
        ) : null}
        {data.map((item, i) => (
          <Dot key={keyExtractor(item)} active={i === index} color={activeColor} track={colors.borderStrong} label={dotLabel(item)} onPress={() => goTo(i)} />
        ))}
        {showArrows ? (
          <IconButton
            icon="chevron-right"
            variant="tonal"
            size="sm"
            accessibilityLabel={nextLabel}
            disabled={index >= last}
            onPress={() => goTo(index + 1)}
            testID={nextTestID}
            style={{ marginLeft: spacing.xs }}
          />
        ) : null}
      </View>
    </View>
  );
}
